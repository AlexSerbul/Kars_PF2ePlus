import {ghost,excluded,ghostChange} from './ghost.mjs'
import {moduleId} from './vault.mjs'
import {absence} from './absence.mjs'
import {restriction, empty, pairKey} from './detection.mjs'

const channel = 'module.' + moduleId
const live = t => !!(t?.actor && !excluded(t.document))
const owner = (t,u) => live(t) && t.actor.testUserPermission(u,'OWNER')
const code = state => state === 'observed' ? '1' : state === 'hidden' ? '2' : '0'

// Respond only to a specific connected owner, using Foundry's authenticated
// callback sender. Return ordered permission bits, never private records or IDs.
export function answer(game, store, packet, sender) {
  if (packet?.type !== 'ask' || !store.active() || packet.generation !== store.head() ||
      !/^[a-zA-Z0-9]{16}$/.test(packet.nonce) ||
      !Array.isArray(packet.subjects) || packet.subjects.length > 256) return null
  const user = game.users.get(sender), scene = game.scenes.get(packet.scene)
  if (!user?.active || user.isGM || !scene?.active) return null
  const a = scene.tokens.get(packet.observer)
  if (!a || excluded(a) || !a.actor?.testUserPermission(user,'OWNER')) return null
  const data = store.current()
  if (!data) return null
  const bits = packet.subjects.map(id => {
    const b = scene.tokens.get(id)
    if (!b || excluded(b) || a === b || !b.actor) return '0'
    return code(restriction(data.pairs[JSON.stringify([a.uuid,b.uuid])] ?? empty))
  }).join('')
  return {type:'permit', nonce:packet.nonce, generation:packet.generation, bits}
}

export function access(game, store, support, onAccessChange) {
  const pending = new Map(), grants = new Map(), receipts = new Map(), subscriptions = new Map()
  let stamp, staged, queued = false
  const refresh = () => {
    onAccessChange?.()
    support()?.refresh?.()
  }
  const display = absence(game,store,refresh)
  let authority
  const snapshot = (gm = game.users?.activeGM?.id) => JSON.stringify([game.world.id,game.user.id,game.user.role,gm,
    globalThis.canvas?.scene?.id,store.head()])
  const post = (id, packet) => game.socket.emit(channel,packet,{recipients:[id]})
  function invalidate() {
    display.reconcile(authority && stamp===snapshot(authority) ? grants : null)
    authority = null
    pending.clear()
    receipts.clear()
    staged = null
    grants.clear()
    stamp = null
    if (queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      refresh()
      const board = globalThis.canvas, gm = game.users?.activeGM
      if (game.user.isGM) { store.current(); return }
      if (!gm || !board?.ready || !game.socket?.connected) return
      authority = gm.id
      stamp = snapshot()
      const all = board.tokens.placeables.filter(t => live(t) && t.isVisible)
      for (const a of all.filter(t => owner(t,game.user))) {
        const list = all.filter(t => t !== a)
        for (let i=0;i<list.length;i+=256) {
          const targets = list.slice(i,i+256)
          const nonce = foundry.utils.randomID()
          pending.set(nonce,{a,targets})
          post(gm.id,{type:'ask',nonce,generation:store.head(),scene:board.scene.id,
            offset:i,observer:a.id,subjects:targets.map(t => t.id)})
        }
      }
    })
  }
  function receive(packet, sender) {
    if (game.user.isGM) {
      const reply = answer(game,store,packet,sender)
      if (reply) {
        // Retain one bounded subscription per current owner, observer and page.
        const address = JSON.stringify([sender,packet.scene,packet.observer,packet.offset ?? 0])
        if (subscriptions.size >= 512) subscriptions.delete(subscriptions.keys().next().value)
        subscriptions.set(address,{sender,packet})
        post(sender,reply)
      }
      return
    }
    if (packet?.type === 'stage' && sender && sender === game.users.activeGM?.id &&
        stamp === snapshot() && packet.base === store.head() && Array.isArray(packet.pages)) {
      const pages = packet.pages
      if (pending.size || !receipts.size || pages.length !== receipts.size ||
          new Set(pages.map(p => p?.nonce)).size !== pages.length) return
      const changes = []
      for (const page of pages) {
        const request = receipts.get(page?.nonce)
        if (!request || !owner(request.a,game.user) || !Array.isArray(page.delta)) return
        for (const entry of page.delta) {
          if (!Array.isArray(entry) || !Number.isInteger(entry[0]) ||
              !request.targets[entry[0]] || !['0','1','2'].includes(entry[1])) return
          changes.push([request.a,request.targets[entry[0]],entry[1]])
        }
      }
      staged = {id:packet.id,changes,sender}
      return
    }
    if (packet?.type === 'ready' && sender && sender === game.users.activeGM?.id && packet.generation === store.head()) return invalidate()
    if (packet?.type !== 'permit' || !sender || sender !== game.users.activeGM?.id ||
        stamp !== snapshot() || packet.generation !== store.head() || !game.socket.connected) return
    const request = pending.get(packet.nonce)
    if (!request || typeof packet.bits !== 'string' || packet.bits.length !== request.targets.length ||
        !/^[012]+$/.test(packet.bits) || !owner(request.a,game.user)) return
    pending.delete(packet.nonce)
    receipts.set(packet.nonce,request)
    const row = grants.get(request.a) ?? new Map()
    request.targets.forEach((t,i) => row.set(t,packet.bits[i]))
    grants.set(request.a,row)
    refresh()
  }
  function permission(a,b) {
    if (ghost(a?.document) || ghost(b?.document)) return '0'
    if (!store.head()) return '1'
    if (!a || !live(a) || !live(b)) return '0'
    if (game.user.isGM) {
      const data = store.current()
      return data ? code(restriction(data.pairs[pairKey(a,b)] ?? empty)) : '0'
    }
    if (!game.socket.connected || !a.isOwner || !b.isVisible) return '0'
    if (!game.users.activeGM) return display.display(a,b)
    if (stamp !== snapshot()) return '0'
    return grants.get(a)?.get(b) ?? '0'
  }
  function install() {
    game.socket?.on?.(channel,receive)
    game.socket?.on?.('disconnect',()=>{display.reset();invalidate()})
    game.socket?.on?.('connect',invalidate)
    if (store.active() && game.users) for (const u of game.users) {
      if (u.active && !u.isGM) post(u.id,{type:'ready',generation:store.head()})
    }
    for (const event of ['canvasReady','userConnected','createToken']) Hooks.on(event,invalidate)
    Hooks.on('canvasTearDown',()=>{display.reset();invalidate()})
    Hooks.on('deleteToken',doc=>{display.revoke(doc);invalidate()})
    Hooks.on('updateActor',(doc,change) => { if ('ownership' in change) {display.revoke(doc);invalidate()} })
    Hooks.on('updateToken',(doc,change) => {
      if (ghostChange(change)) { display.revoke(doc); invalidate(); return }
      if (['actorId','actorLink','hidden'].some(k => k in change) || change.delta?.ownership) display.revoke(doc)
      if (['actorId','actorLink','hidden','delta'].some(k => k in change)) invalidate()
    })
    Hooks.on('updateUser',(_doc,change) => {if ('role' in change || 'active' in change) invalidate()})
    invalidate()
  }
  function stage(id,previous,next) {
    const batches = new Map()
    for (const [address,{sender,packet}] of subscriptions) {
      const user = game.users.get(sender), scene = game.scenes.get(packet.scene)
      const a = scene?.tokens.get(packet.observer)
      if (!scene?.active || !user?.active || user.isGM || !a || excluded(a) || !a.actor?.testUserPermission(user,'OWNER')) {
        subscriptions.delete(address)
        continue
      }
      const delta = []
      packet.subjects.forEach((subject,i) => {
        const b = scene.tokens.get(subject)
        if (!b || excluded(b) || !b.actor || b === a) return
        const key = JSON.stringify([a.uuid,b.uuid])
        if (previous.pairs[key] === next.pairs[key]) return
        const old = code(restriction(previous.pairs[key] ?? empty))
        const value = code(restriction(next.pairs[key] ?? empty))
        if (value !== old) delta.push([i,value])
      })
      const pages = batches.get(sender) ?? []
      pages.push({nonce:packet.nonce,delta})
      batches.set(sender,pages)
    }
    for (const [sender,pages] of batches) post(sender,{type:'stage',base:store.head(),id,pages})
  }
  function changed() {
    if (staged && staged.id === store.head() && staged.sender === game.users.activeGM?.id) {
      for (const [a,b,bit] of staged.changes) grants.get(a)?.set(b,bit)
      stamp = snapshot()
      staged = null
      refresh()
    } else invalidate()
  }
  return {permission, invalidate, install, receive, stage, changed}
}
