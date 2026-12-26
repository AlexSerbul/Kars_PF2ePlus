import {ghost,excluded} from './ghost.mjs'
import {coverAdvice, nativeCover} from './cover.mjs'
function supported(game = globalThis.game) {
  const generation = game?.release?.generation ?? Number(game?.version?.split('.')[0])
  const system = game?.system
  const major = /^(\d+)(?:\.|$)/.exec(system?.version ?? '')?.[1]
  return generation === 14 && system?.id === 'pf2e' && Number(major) >= 8
}

const condition = (t, slug) => !!t?.actor?.hasCondition?.(slug)
const available = t => !ghost(t?.document)
const hp = t => available(t) ? t.actor.system.attributes?.hp : undefined

// PF2e keeps temporary granted conditions outside the embedded item collection.
// Follow their grants locally so a private parent cannot disclose its child.
function displayable(t, item) {
  const gm = globalThis.game?.user?.isGM
  const {actor} = t
  let seen
  while (item) {
    if (item.active === false || item.isExpired) return false
    if (!gm && (item.isIdentified === false || item.system.unidentified)) return false
    if (!t.isOwner && (item.visible === false || item.system.tokenIcon?.show === false)) return false
    const id = item.system.references?.parent?.id ?? item.flags?.pf2e?.grantedBy?.id
    if (!id) return true
    seen ??= new Set()
    if (seen.has(id)) return false
    seen.add(id)
    item = actor.items?.get?.(id) ?? actor.conditions?.get?.(id)
  }
  return false
}

function icons(t, type) {
  if (!available(t)) return []
  const active = type === 'condition' ? t.actor.conditions?.active : null
  return (active ?? t.actor.itemTypes[type] ?? []).filter(item => displayable(t,item))
}

// 3D has already picked the pawn. Replaying dropCanvasData would pick again
// in the native projection and may dispatch to an overlapping token instead.
async function dropItem(t, data, modifiers, valid) {
  if (!supported() || data?.type !== 'Item' || typeof data.uuid !== 'string' ||
      !data.uuid || data.data != null || typeof valid !== 'function') return false
  const actor = t?.actor, scene = canvas.scene, user = game.user
  const current = () => canvas.ready && scene && scene === canvas.scene &&
    t?.document?.parent === scene && canvas.tokens.get(t.id) === t &&
    t.actor === actor && t.isOwner && actor?.isOwner && !excluded(t.document) &&
    t.isVisible !== false && game.user === user && game.socket?.connected !== false &&
    actor.canUserModify(user,'update') && valid() === true
  if (!current()) return false
  const payload = JSON.stringify(data)
  const item = await foundry.utils.fromUuid(data.uuid, {strict:false})
  if (item?.documentName !== 'Item' || !['condition','effect'].includes(item.type) ||
      item.visible === false || !current()) return false
  const sheet = actor.sheet
  if (!sheet || sheet.actor !== actor) return false
  const dataTransfer = new DataTransfer()
  dataTransfer.setData('text/plain',payload)
  const event = new DragEvent('drop',{dataTransfer,
    altKey:!!modifiers?.altKey,shiftKey:!!modifiers?.shiftKey})
  if (typeof sheet.handleDrop === 'function') await sheet.handleDrop(JSON.parse(payload),event)
  else if (typeof sheet._onDrop === 'function') await sheet._onDrop(event)
  else return false
  return true
}

// The event manager only calls this for a new public roll. Resolve the
// particular tokens recorded by PF2e, independent of each viewer's targets.
function faceAttack(doc, provider) {
  if (!provider?.playing || typeof provider.faceTarget !== 'function' ||
      !doc.isCheckRoll || doc.isReroll || doc.rolls?.length !== 1) return
  const context = doc.flags.pf2e.context, roll = doc.rolls[0]
  if (context.messageMode !== 'public' || context.secret || context.isReroll ||
      context.traits?.includes?.('secret') || !roll._evaluated ||
      roll.options?.isReroll || roll.options?.type !== context.type) return
  const from = doc.token, to = doc.target?.token
  if (!canvas.ready || !canvas.scene || !from || !to || from === to ||
      from.parent !== canvas.scene || to.parent !== canvas.scene ||
      excluded(from) || excluded(to) || from.isSecret || to.isSecret ||
      from.disposition === CONST.TOKEN_DISPOSITIONS.SECRET || to.disposition === CONST.TOKEN_DISPOSITIONS.SECRET ||
      !from.object?.isVisible || !to.object?.isVisible ||
      (context.token && context.token !== from.id) ||
      (context.origin?.token && context.origin.token !== from.uuid) ||
      context.target?.token !== to.uuid || context.target.actor !== to.actor?.uuid ||
      !doc.author || !from.actor?.testUserPermission(doc.author,'OWNER')) return
  provider.faceTarget(from.object,to.object)
}

function iconTitle(item) {
  const text = new DOMParser().parseFromString(item.system.description?.value ?? '', 'text/html').body.textContent
  const remaining = item.remainingDuration?.remaining
  const uuid = item.system.context?.origin?.actor
  return [item.name, remaining != null ? remaining + ' s' : '', uuid ? fromUuidSync(uuid)?.name : '', text]
    .filter(Boolean).join('\n')
}

// Invoked only on an explicit edit in Support. No automatic application on message creation.
async function editHP(t, delta, relative) {
  if (!supported() || !available(t) || !t?.isOwner || !t.document?.parent || !Number.isSafeInteger(delta) || !delta) return
  const actor = t.actor
  if (relative) return actor.applyDamage({damage: -delta, token: t, final: true})
  const before = hp(t).value
  const after = before + delta
  if (after < 0 || after > hp(t).max) return
  const whisper = game.users.filter(u => actor.testUserPermission(u, 'OWNER')).map(u => u.id)
  if (!whisper.length) throw new Error('Missing HP recipients')
  await actor.update({'system.attributes.hp.value': after})
  return ChatMessage.create({content: 'HP ' + before + ' → ' + after, whisper})
}

function template(msg) {
  if (!msg?.isContentVisible || !msg.visible || ghost(msg.token)) return null
  const item = msg.item
  const area = item?.system.area
  if (!['burst', 'cone', 'line', 'emanation'].includes(area?.type)) return null
  const feet = parseFloat(item.system.range?.value)
  return {kind: area.type, size: area.value ?? 15, range: Number.isFinite(feet) ? feet : Infinity, actorId: item.actor?.id}
}

function limit(mode, speed, fly = 0) {
  const max = mode === 'step' ? (speed < 10 ? 0 : 5) : mode === 'stride' ? speed : mode === 'fly' ? fly : 0
  return Number.isFinite(max) && max > 0 ? max : 0
}

// Native team, feat and modifier evaluation stays in PF2e. M1 supplies all spatial tests.
const attached = new WeakMap()
function attach(t, {body, allowed, clear, center, distance, flankGeometry, tolerance, id}) {
  if (!adapter.creature(t)) return () => {}
  if (attached.has(t)) return attached.get(t)
  const {canFlank, distanceTo, onOppositeSides, isFlanking} = t
  const overrides = {
    distanceTo(other, opts) {
      const board = globalThis.canvas
      if (this === other || !other?.document || (board && (!board.ready || !board.scene ||
          this.document.parent !== board.scene || other.document.parent !== board.scene))) {
        return distanceTo.call(this, other, opts)
      }
      if (!available(this) || !available(other)) return Infinity
      // Keep native tiny-token measurement. Round only the final 3D pair
      // result, including with older providers returning fractional feet.
      const feet = !adapter.creature(other) || this.document.width < 1 || other.document.width < 1
        ? distanceTo.call(this, other, opts) : distance(body(this), body(other))
      // A diagonal half-foot tie can land a few ulps below the boundary.
      return Number.isFinite(feet) && feet >= 0 ? Math.round(feet + 1e-9) : feet
    },
    canFlank(other, ctx = {}) {
      if (!available(this) || !available(other) || !allowed(this) || !allowed(other)) return false
      const reach = (ctx.reach ?? adapter.reach(this)) + tolerance()
      return canFlank.call(this, other, {...ctx, reach}) && clear(center(body(this)), center(body(other)))
    },
    onOppositeSides(a, b, foe) {
      if (!available(this) || ![a, b, foe].every(t => available(t) && allowed(t))) return false
      if ([a, b, foe].some(x => x.document.width < 1)) return onOppositeSides.call(this, a, b, foe)
      return flankGeometry(body(a), body(b), body(foe))
    },
    isFlanking(other, ctx = {}) {
      if (!available(this) || !available(other) || !allowed(this) || !allowed(other)) return false
      const ruling = other.document.getFlag(id, 'flank')?.[this.id]
      return typeof ruling === 'boolean' ? ruling : isFlanking.call(this, other, ctx)
    }
  }
  const previous = new Map()
  function restore() {
    if (attached.get(t) !== restore) return
    attached.delete(t)
    for (const [key, prior] of previous) {
      if (t[key] !== overrides[key]) continue
      if (prior) Object.defineProperty(t, key, prior)
      else delete t[key]
    }
  }
  attached.set(t, restore)
  try {
    for (const [key, fn] of Object.entries(overrides)) {
      previous.set(key, Object.getOwnPropertyDescriptor(t, key))
      t[key] = fn
    }
  } catch (error) { restore(); throw error }
  return restore
}

// The tracker can show a different encounter. Resolve at each query so an
// ended, switched or detached combat cannot leave a cached threat behind.
function activeEncounter() {
  const board = globalThis.canvas, combat = globalThis.game?.combat
  if (!board?.ready || !board.scene?.id || !combat?.started || !combat.active || combat.isActive === false) return false
  const id = board.scene.id
  const bound = combat.scene?.id ?? combat._source?.scene
  if (bound != null) return bound === id
  // Foundry permits encounters unlinked to a scene.
  return combat.turns?.some(turn => (turn.sceneId ?? turn.token?.parent?.id) === id) === true
}

export const adapter = Object.freeze({
  attach, maxActions: 3, reactionLabel: 'Reactive Strike',
  templateSelector: '[data-action="spell-template"]',
  modeLabels: Object.freeze({stride: 'Stride', step: 'Step', fly: 'Fly'}),
  repeatable: mode => mode !== 'step',
  canFlank: (t, other, ctx) => available(t) && available(other) && t.canFlank(other, ctx),
  flanking: (t, other) => available(t) && available(other) && t.isFlanking(other),
  iconRank: item => item.value ?? item.badge?.value,
  iconImage: item => item.img,
  version: 1, supported, hp, icons, iconTitle, editHP, template, limit, condition, dropItem, faceAttack,
  creature: t => available(t) && !!t?.actor?.isOfType('creature'),
  character: t => available(t) && t?.actor?.type === 'character',
  mobile: t => available(t) && !!t?.actor?.isOfType('character', 'npc'),
  unknown: t => !available(t) || condition(t, 'undetected') || condition(t, 'unnoticed'),
  state: (t, sees) => condition(t, 'undetected') ? 'Undetected' : condition(t, 'hidden') ? 'Hidden' : sees ? '' : 'Unseen',
  reach: t => available(t) ? t.actor.getReach?.({action: 'attack'}) ?? 0 : 0,
  enemy: (t, other) => available(t) && available(other) && t.actor.isEnemyOf(other.actor),
  ally: (t, other) => available(t) && available(other) && t.actor.isAllyOf(other.actor),
  alliance: t => t.actor.alliance,
  canAttack: t => available(t) && t.actor.canAttack,
  canAct: t => available(t) && !!t.actor.canAct,
  native: (fn, self, ...args) => Reflect.apply(fn, self, args),
  reactive: t => available(t) && activeEncounter() && t?.document?.parent === globalThis.canvas.scene && !!t.actor?.canAttack &&
    t.actor.items.some(i => ['reactive-strike', 'attack-of-opportunity'].includes(i.slug)),
  provokes: mode => mode !== 'step' && activeEncounter(),
  triggerFeet: 5,
  speed: (t, mode) => available(t) ? t?.actor?.system.movement?.speeds?.[mode === 'fly' ? 'fly' : 'land']?.value ?? 0 : 0,
  rate: (mode, ascending, verticalDescent) => mode !== 'fly' ? 1 : ascending ? 2 : verticalDescent ? 0.5 : 1,
  cover: nativeCover, coverAdvice,
  signature: t => ['condition','effect'].flatMap(type => icons(t,type)
    .map(i => [i.id, i._stats?.modifiedTime, i.active, i.isExpired, i.badge?.value])),
  budget: (stored, turn) => stored?.turn === turn ? stored : {turn, actions: 3, reaction: true},
  changeBudget: (old, actions = 0, reaction = false) => ({
    ...old, actions: Math.max(0, Math.min(3, old.actions + actions)), reaction: reaction ? !old.reaction : old.reaction
  })
})
