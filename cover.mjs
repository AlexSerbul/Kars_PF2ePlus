import {excluded} from './ghost.mjs'
// PF2e advice is deliberately read on each request. Only Support caches geometry.
const supportId = 'kars-3d-support'
const bonuses = Object.freeze({'': 0, Lesser: 1, Standard: 2, Greater: 4, Blocked: null})

export function gradeCover(visible, total, creature) {
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(visible) ||
      visible < 0 || visible > total || typeof creature !== 'boolean') return null
  if (visible * 10 < total) return 'Blocked'
  if (visible * 5 <= total) return 'Greater'
  if (visible * 5 <= total * 3) return 'Standard'
  return visible * 5 <= total * 4 || creature ? 'Lesser' : ''
}

function permitted(from, to) {
  const board = globalThis.canvas, user = globalThis.game?.user
  if (!board?.ready || !board.scene || !user?.id || from === to || !(user.isGM || from?.isOwner)) return false
  return [from, to].every(t => !!t?.id && board.tokens.get(t.id) === t && t.document?.parent === board.scene &&
    !excluded(t.document) && (user.isGM || t.isVisible) && t.actor?.isOfType?.('creature'))
}

function canInspect(t) {
  return !!(globalThis.game?.user?.isGM || t?.isOwner)
}

// PF2e prepares the enabled circumstance modifier. Do not use the AC total,
// synthesize a second modifier, or infer eligibility from an inactive effect.
export function nativeCover(t) {
  if (!canInspect(t)) return undefined
  return t?.actor?.system?.attributes?.ac?.modifiers?.find(m =>
    m.enabled && !m.ignored && (!m.type || m.type === 'circumstance') &&
    /^(?:(?:effect|lesser|standard|greater)-)?cover(?:-(?:lesser|standard|greater))?$/.test(m.slug))
}

export function coverAdvice(from, to, record) {
  if (!record || !permitted(from, to)) return null
  const {visible, total, creature, effect, sees} = record
  const suggested = gradeCover(visible, total, creature)
  if (suggested === null || sees !== (suggested !== 'Blocked') ||
      !Number.isSafeInteger(effect) || effect < 0 || effect > total) return null
  const flag = to.document.getFlag(supportId, 'cover')?.[from.id]
  // The empty string is a deliberate GM choice of no cover.
  const ruling = typeof flag === 'string' && flag !== 'Blocked' && Object.hasOwn(bonuses, flag) ? flag : null
  const grade = ruling ?? suggested
  const bonus = bonuses[grade]
  const applied = nativeCover(to)?.modifier
  const nativeBonus = [1, 2, 4].includes(applied) ? applied : null
  const detail = [
    grade === 'Blocked' ? 'Geometric sight blocked' : grade ? grade + ' cover (+' + bonus + ')' : 'No cover',
    ruling === null ? '' : 'GM ruling (geometry suggests ' + (suggested || 'none') + ')',
    'Best eye ' + visible + '/' + total + ' visible',
    'Physical line of effect ' + effect + '/' + total,
    creature ? 'Intervening creature' : '',
    !canInspect(to) ? 'Confirm native cover with GM' : nativeBonus === null ?
      'No active native cover modifier detected' : 'PF2e includes cover +' + nativeBonus,
    'Kars adds no modifier'
  ].filter(Boolean).join(' · ')
  return Object.freeze({suggested, grade, bonus, ruling, nativeBonus, sees, visible, total, effect, creature, detail})
}

// Only accept the registered active provider. Never fall back to local ray casts.
export function requestCover(provider, from, to) {
  const support = globalThis.game?.modules?.get(supportId)
  if (!support?.active || !provider || support.api !== provider || provider.version !== 1 ||
      !provider.visible || typeof provider.cover !== 'function' || !permitted(from, to)) return null
  const record = provider.cover(from, to)
  return coverAdvice(from, to, record)
}
