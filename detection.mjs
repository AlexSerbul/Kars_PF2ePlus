import {excluded} from './ghost.mjs'
// One row per directed pair of placed tokens. The row contains decisions only.
// Neither camera state nor a geometric refresh writes a row.
export const states = Object.freeze(['observed', 'hidden', 'undetected', 'unnoticed'])
export const empty = Object.freeze({revision:0, override:null, correction:null, action:null,
  retired:[], source:null})

export function pairKey(a, b) {
  return JSON.stringify([a.document.uuid, b.document.uuid])
}

export function view(row, sees, native = null) {
  const sight = typeof sees === 'boolean' ? sees : null
  const basis = row.correction ?? row.action?.state ?? native ?? 'observed'
  const calculated = sight === false && states.indexOf(basis) < 2 ? 'undetected' :
    sight === null && basis === 'observed' ? null : basis
  return Object.freeze({
    revision:row.revision, sight, native, calculated, override:row.override,
    correction:row.correction, applied:row.override ?? calculated,
    action:row.action && Object.freeze({...row.action}), source:row.source
  })
}

export function restriction(row) {
  // Geometry, native visibility, ownership and scene checks remain independent.
  return row.override ?? row.correction ?? row.action?.state ?? 'observed'
}

export function decide(before, command, revision) {
  if (!Number.isSafeInteger(revision) || revision !== before.revision) throw Error('Stale detection review')
  const {type, state, id} = command
  if (['override','correct','action'].includes(type) && !states.includes(state)) throw Error('Invalid awareness')
  const next = {...before, revision:revision + 1}
  if (type === 'override' || type === 'clear') {
    next.override = type === 'override' ? state : null
    return next.override === before.override ? before : next
  }
  if (!['action','discover','correct'].includes(type)) throw Error('Unsupported review')
  if (type === 'action') {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw Error('Invalid action identity')
    if (before.action?.id === id || before.retired.includes(id)) throw Error('Action already reviewed')
  }
  if (before.action) next.retired = [...before.retired, before.action.id]
  next.action = type === 'action' ? {id,state} : null
  next.correction = type === 'correct' ? state : null
  next.source = type
  if (type === 'discover' && !before.action && !before.correction) return before
  return next
}

export function currentPair(board, a, b) {
  return !!(board?.ready && board.scene && a && b && a !== b &&
    [a,b].every(t => t.id && board.tokens.get(t.id) === t && t.document?.parent === board.scene &&
      t.document.uuid && !excluded(t.document) && t.actor?.isOfType?.('creature')))
}

export function nativeState(t) {
  return ['unnoticed','undetected','hidden'].find(key => t.actor.hasCondition?.(key)) ?? null
}
