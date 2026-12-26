import {excluded} from './ghost.mjs'
import {states, currentPair} from './detection.mjs'

const success = new Set(['success','criticalSuccess'])
const grades = new Set([...success,'failure','criticalFailure'])
const options = ['hide','seek','sneak']

// Review one native result against one observer. No dice, HP, modifiers or movement.
export function proposal({action,prior,degree,sees,cover,concealed,maintained}) {
  if (!options.includes(action) || !states.includes(prior) || !grades.has(degree)) return null
  const eligible = concealed === true || ['Standard','Greater','Blocked'].includes(cover)
  const pass = success.has(degree)
  if (action === 'seek') {
    if (!pass || prior === 'observed') return prior
    if (sees && (prior === 'hidden' || degree === 'criticalSuccess')) return 'observed'
    return 'hidden'
  }
  if (!eligible || action === 'sneak' && prior === 'observed') return null
  if (action === 'hide') return pass && prior === 'observed' ? 'hidden' : prior
  if (typeof maintained !== 'boolean') return null
  if (pass) return prior === 'unnoticed' ? prior : 'undetected'
  return degree === 'failure' || !sees ? 'hidden' : 'observed'
}

export function nativeAction(message,token) {
  const ctx = message?.flags?.pf2e?.context
  if (!ctx || !message?.visible || !message.isContentVisible || !message.isRoll ||
      message.speaker?.scene !== token.document.parent.id || message.speaker.token !== token.id) return null
  const actions = options.filter(key => ctx.action === key || ctx.options?.includes?.('action:'+key))
  if (actions.length !== 1) return null
  const action = actions[0]
  if (action === 'seek' ? ctx.type !== 'perception-check' : ctx.type !== 'skill-check') return null
  // PF2e uses GM-only mode for a GM initiating a secret check and blind for a player.
  if (action === 'sneak') {
    const gmRoll = message.author?.isGM && ctx.messageMode === 'gm'
    if (!(gmRoll || message.blind) || !message.whisper?.length ||
        !message.whisper.every(id => globalThis.game?.users?.get(id)?.isGM)) return null
  }
  return action
}

export function createStealth(game, detection, vault, adapter, cover, changed = () => {}, record = detection?.apply) {
  const pending = t => vault.current()?.moves?.[t?.document?.uuid] ?? null
  const current = t => globalThis.canvas?.ready && t?.id && canvas.tokens.get(t.id) === t &&
    t.document.parent === canvas.scene && !excluded(t.document) && adapter.creature(t)
  function allowance(t,mode) {
    if (mode !== 'stride' || !current(t) || !vault.active()) return null
    const plan = pending(t)
    if (!plan || plan.moved || !game.messages.get(plan.id) ||
        plan.stamp !== t.document._stats?.modifiedTime) return null
    return Object.freeze({label:'Sneak',allowance:plan.allowance})
  }
  async function prepare(t,id,limit) {
    await vault.commit(data => {
      if (!current(t) || nativeAction(game.messages.get(id),t) !== 'sneak') throw Error('Select a native secret Sneak check for this token')
      const uuid = t.document.uuid
      if (data.moves?.[uuid]?.id === id) return data
      if (data.moves?.[uuid] || data.used?.includes(id)) throw Error('Sneak already bound')
      const allowance = limit ?? adapter.speed(t,'land')/2
      if (!Number.isFinite(allowance) || allowance <= 0) throw Error('Invalid Sneak allowance')
      const plan = {id, allowance, moved:false, stamp:t.document._stats?.modifiedTime}
      return {...data,moves:{...data.moves,[uuid]:plan},used:[...data.used??[],id]}
    })
    changed(id)
    return allowance(t,'stride')
  }
  async function close(t,id) {
    await vault.commit(data => {
      const uuid=t?.document?.uuid
      if (!current(t) || !id || data.moves?.[uuid]?.id !== id) throw Error('Stale Sneak')
      const moves = {...data.moves}
      delete moves[uuid]
      return {...data,moves}
    })
    changed(id)
  }
  async function moved(doc,move) {
    if (excluded(doc) || !vault.active() || !move?.passed?.waypoints?.length) return
    const plan = vault.current()?.moves?.[doc.uuid]
    if (!plan || plan.moved) return
    await vault.commit(data => ({...data,moves:{...data.moves,[doc.uuid]:{...plan,moved:true}}}))
  }
  function review(a,b,id,context={}) {
    if (!vault.active() || !currentPair(globalThis.canvas,a,b)) return null
    const message = game.messages.get(id)
    const action = nativeAction(message,a) === 'seek' ? 'seek' : nativeAction(message,b)
    if (!action || action === 'seek' && nativeAction(message,a) !== action) return null
    if (action === 'sneak' && (pending(b)?.id !== id || !pending(b)?.moved || !context.endpointConfirmed)) return null
    const revision = message._stats?.modifiedTime
    const ctx = message.flags.pf2e.context
    const suggestion = action === 'hide' ? cover(a,b) : null
    const before = detection.get(a,b)
    if (!before) return null
    const prior = context.prior ?? before.calculated
    const degree = context.degree ?? (ctx.target?.token === (action === 'seek' ? b : a).document.uuid ? ctx.outcome : null)
    const grade = context.cover ?? suggestion?.grade
    const sees = before.sight ?? context.sees
    const state = proposal({action,prior,degree,sees,cover:grade,concealed:context.concealed,maintained:context.maintained})
    const apply = async () => {
      if (!state || message._stats?.modifiedTime !== revision || before.stamp !== detection.get(a,b)?.stamp ||
          message !== game.messages.get(id) || nativeAction(message,action === 'seek'?a:b) !== action ||
          action === 'sneak' && pending(b)?.id !== id) throw Error('Review the native check again')
      const command = prior === state && action !== 'sneak' ? null : {type:'action',id,state}
      return record(a,b,before,command,{id,degree,state})
    }
    return Object.freeze({action,prior,degree,grade,sees,state,apply})
  }
  return {allowance,moved,api:Object.freeze({version:1,prepare,close,review})}
}
