// v1. Optional Plus provider. No imports, listeners, or initialization.
function supported(game = globalThis.game) {
  const generation = game?.release?.generation ?? Number(game?.version?.split('.')[0])
  const system = game?.system
  const major = /^(\d+)(?:\.|$)/.exec(system?.version ?? '')?.[1]
  return generation === 14 && system?.id === 'pf2e' && Number(major) >= 8
}

const condition = (t, slug) => !!t?.actor?.hasCondition?.(slug)
const hp = t => t.actor.system.attributes?.hp

function icons(t, type) {
  return (t.actor.itemTypes[type] ?? []).filter(item =>
    item.active !== false && !item.isExpired &&
    (t.isOwner || (item.isIdentified !== false && !item.system.unidentified && item.system.tokenIcon?.show !== false)))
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
  if (!supported() || !t?.isOwner || !t.document?.parent || !Number.isSafeInteger(delta) || !delta) return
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
  if (!msg?.isContentVisible || !msg.visible) return null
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
      if (this === other || !other?.document || !adapter.creature(other) ||
          this.document.width < 1 || other.document.width < 1) return distanceTo.call(this, other, opts)
      return distance(body(this), body(other))
    },
    canFlank(other, ctx = {}) {
      if (!allowed(this) || !allowed(other)) return false
      const reach = (ctx.reach ?? adapter.reach(this)) + tolerance()
      return canFlank.call(this, other, {...ctx, reach}) && clear(center(body(this)), center(body(other)))
    },
    onOppositeSides(a, b, foe) {
      if (![a, b, foe].every(allowed)) return false
      if ([a, b, foe].some(x => x.document.width < 1)) return onOppositeSides.call(this, a, b, foe)
      return flankGeometry(body(a), body(b), body(foe))
    },
    isFlanking(other, ctx = {}) {
      if (!allowed(this) || !allowed(other)) return false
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

export const adapter = Object.freeze({
  attach, maxActions: 3, reactionLabel: 'Reactive Strike',
  templateSelector: '[data-action="spell-template"]',
  modeLabels: Object.freeze({stride: 'Stride', step: 'Step', fly: 'Fly'}),
  repeatable: mode => mode !== 'step',
  canFlank: (t, other, ctx) => t.canFlank(other, ctx),
  flanking: (t, other) => t.isFlanking(other),
  iconRank: item => item.value ?? item.badge?.value,
  iconImage: item => item.img,
  version: 1, supported, hp, icons, iconTitle, editHP, template, limit, condition,
  creature: t => !!t?.actor?.isOfType('creature'),
  character: t => t?.actor?.type === 'character',
  mobile: t => !!t?.actor?.isOfType('character', 'npc'),
  unknown: t => condition(t, 'undetected') || condition(t, 'unnoticed'),
  state: (t, sees) => condition(t, 'undetected') ? 'Undetected' : condition(t, 'hidden') ? 'Hidden' : sees ? '' : 'Unseen',
  reach: t => t.actor.getReach?.({action: 'attack'}) ?? 0,
  enemy: (t, other) => t.actor.isEnemyOf(other.actor),
  ally: (t, other) => t.actor.isAllyOf(other.actor),
  alliance: t => t.actor.alliance,
  canAttack: t => t.actor.canAttack,
  canAct: t => !!t.actor.canAct,
  native: (fn, self, ...args) => Reflect.apply(fn, self, args),
  reactive: t => t.actor.canAttack && t.actor.items.some(i => ['reactive-strike', 'attack-of-opportunity'].includes(i.slug)),
  provokes: mode => mode !== 'step',
  triggerFeet: 5,
  speed: (t, mode) => t?.actor?.system.movement?.speeds?.[mode === 'fly' ? 'fly' : 'land']?.value ?? 0,
  rate: (mode, ascending, verticalDescent) => mode !== 'fly' ? 1 : ascending ? 2 : verticalDescent ? 0.5 : 1,
  cover: t => t.actor.system.attributes?.ac?.modifiers?.find(m => m.enabled && /cover/.test(m.slug)),
  signature: t => ['condition','effect'].flatMap(type => (t.actor.itemTypes[type] ?? [])
    .map(i => [i.id, i._stats?.modifiedTime, i.active, i.isExpired, i.badge?.value])),
  budget: (stored, turn) => stored?.turn === turn ? stored : {turn, actions: 3, reaction: true},
  changeBudget: (old, actions = 0, reaction = false) => ({
    ...old, actions: Math.max(0, Math.min(3, old.actions + actions)), reaction: reaction ? !old.reaction : old.reaction
  })
})
