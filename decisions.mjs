import {chooseOwner,openAttempt,step} from './attempts.mjs'
import {createVault, moduleId} from './vault.mjs'

const channel = 'module.' + moduleId
const random = () => foundry.utils.randomID()
const key = (action,target) => JSON.stringify([action,target])
const copy = row => row ? structuredClone(row) : null
const visible = doc => !!(doc?.visible && doc.isContentVisible)

export function decisions(game,manager,invalidate = () => {}) {
  const inbox = new Map()
  const store = createVault(game,() => {inbox.clear();invalidate()},null,'decisionGeneration')
  const send = (id,data) => game.socket.emit(channel,{decision:1,...data},{recipients:[id]})
  const rows = () => Object.values(store.current()?.actions ?? {})
  const actor = id => game.actors.get(id)
  function notify(...ids) {
    for (const id of new Set(ids)) {
      const doc = game.messages.get(id)
      if (doc) manager.observe(doc,'update')
    }
  }
  function owner(row) {
    const a=actor(row.actorId), card=game.messages.get(row.cardId)
    if (!a || !visible(card)) return game.user.id
    return chooseOwner(game.users,a,row.preferred,game.user.id,card)
  }
  function inspect(action,target) {
    return copy(store.current()?.actions[key(action,target)])
  }
  function open({actionId,actorId,cardId,target,preferred}) {
    return store.commit(data => {
      if (![actionId,target,actorId,cardId].every(id => typeof id === 'string' && id.length && id.length<=160) ||
          !visible(game.messages.get(cardId)) || !actor(actorId)) throw Error('Unavailable source')
      const k = key(actionId,target), existing = data.actions[k]
      if (existing) {
        if (existing.actorId !== actorId || existing.cardId !== cardId) throw Error('Conflicting action')
        return data
      }
      const user=game.messages.get(cardId).author
      const actual=user && !user.isGM && actor(actorId).testUserPermission(user,'OWNER') ? user.id : preferred
      const row = openAttempt({actionId,actorId,cardId,target,preferred:actual,attemptId:random()})
      row.owner = owner(row)
      return {...data,actions:{...data.actions,[k]:row}}
    }).then(() => { notify(cardId); return inspect(actionId,target) })
  }
  async function edit(ref,command,sender=game.user.id) {
    await store.commit(data => {
      const k = key(ref.actionId,ref.target), row = data.actions[k]
      if (!row || !store.active()) throw Error('Unknown request')
      const gm = sender === game.user.id
      let checked = false
      if (gm && ['resolve','reroll'].includes(command.type)) {
        const doc = game.messages.get(command.messageId)
        checked = visible(doc) && doc.isRoll && doc.speaker?.actor === row.actorId &&
          (command.type !== 'reroll' || doc.flags?.pf2e?.context?.isReroll === true)
      }
      if (gm && command.type === 'retry') {
        // Require a synchronous native evidence probe from the initiating integration.
        // Any ambiguous response leaves the request live for GM reconciliation.
        const doc = game.messages.get(row.cardId)
        checked = visible(doc) && !!actor(row.actorId) && typeof command.hasNativeRoll === 'function' &&
          command.hasNativeRoll(copy(row),doc) === false
      }
      const next = step(row,{...command,revision:ref.revision,attemptId:ref.attemptId},
        {owner:owner(row),sender,gm,attemptId:random(),checked})
      if (next === row) return data
      return {...data,actions:{...data.actions,[k]:next}}
    })
    const updated = inspect(ref.actionId,ref.target)
    notify(ref.cardId,ref.messageId,updated?.messageId)
    return updated
  }
  function offer(ref) {
    const row = inspect(ref.actionId,ref.target)
    if (!row || row.revision !== ref.revision || row.status !== 'pending' || row.owner !== owner(row)) return false
    if (row.owner !== game.user.id) send(row.owner,{op:'offer',attemptId:row.attemptId,
      actorId:row.actorId,cardId:row.cardId,generation:store.head()})
    return true
  }
  function valid(p) {
    const doc = game.messages.get(p.cardId)
    if (p.recipient && (p.recipient !== game.user.id || p.sender !== game.users.activeGM?.id)) return false
    return p.generation === store.head() && game.socket.connected && !!actor(p.actorId)?.isOwner &&
      visible(doc) && !doc.blind && (!doc.whisper?.length || doc.whisper.includes(game.user.id))
  }
  function receive(packet,sender) {
    if (packet?.decision !== 1 || !sender || packet.generation !== store.head()) return
    if (packet.op === 'transfer' && sender === game.users.activeGM?.id && game.user.isGM && !store.active()) {
      store.accept(packet.snapshot)
      return
    }
    if (packet.op === 'offer' && !game.user.isGM && sender === game.users.activeGM?.id && valid(packet)) {
      inbox.set(packet.attemptId,{attemptId:packet.attemptId,cardId:packet.cardId,actorId:packet.actorId,
        generation:packet.generation,recipient:game.user.id,sender})
      invalidate(packet.cardId)
    }
    if (packet.op === 'claim' && store.active()) {
      const row = rows().find(r => r.attemptId === packet.attemptId)
      if (row?.owner === sender && row.status === 'pending') edit(row,{type:'claim'},sender).catch(()=>{})
    }
  }
  function claim(attemptId) {
    const packet = inbox.get(attemptId), id = game.users.activeGM?.id
    if (!packet || !id || !valid(packet)) return false
    send(id,{op:'claim',attemptId,generation:packet.generation})
    inbox.delete(attemptId)
    invalidate(packet.cardId)
    return true
  }
  function handoff(id) {
    const snapshot = store.current(), dest = game.users.get(id)
    if (!snapshot?.id || !dest?.active || !dest.isGM || id === game.user.id) return false
    send(id,{op:'transfer',generation:snapshot.id,snapshot})
    return true
  }
  function install() {
    game.socket?.on?.(channel,receive)
    game.socket?.on?.('disconnect',()=>inbox.clear())
    manager.api.registerDecisionSource(doc => {
      if (!game.user.isGM || !store.head()) return null
      if (!store.current()) return 'unknown'
      const relevant = rows().filter(row => row.cardId === doc.id || row.messageId === doc.id)
      return relevant.length ? relevant.map(row =>
        ['completed','cancelled','reverted'].includes(row.status) ? row.status : 'pending') : null
    })
  }
  const forCard = id => rows().filter(row => row.cardId === id || row.messageId === id).map(copy)
  return {install,forCard,owner,api:Object.freeze({version:1,open,get:inspect,offer,claim,handoff,
    change:(ref,cmd)=>edit(ref,cmd), inbox:()=>[...inbox.values()].filter(valid).map(({recipient,sender,...packet})=>copy(packet))})}
}
