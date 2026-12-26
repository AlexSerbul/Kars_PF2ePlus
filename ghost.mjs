// Ghost belongs to a token placement. Its actor may also have live tokens.
// Read persisted data directly so removal of optional Support cannot unghost it.
const support = 'kars-3d-support'
export const ghost = doc => doc?.flags?.[support]?.ghost === true
export const excluded = doc => !!doc?.hidden || ghost(doc)
export function ghostChange(change) {
  const flags = change.flags?.[support]
  return (flags != null && typeof flags === 'object' && ('ghost' in flags || '-=ghost' in flags)) ||
    Object.hasOwn(change.flags ?? {}, '-=' + support)
}

// A hidden combatant can still process turn effects and persistent damage.
// Suspend just this placement's PF2e callbacks. Do not change the turn list,
// actor, other linked placements or the system prototype.
export function guardTurns(game,hooks) {
  const held = new WeakMap()
  const inactive = c => ghost(c.token) && (!c.tokens?.length || c.tokens.every(ghost))
  function reconcile(c) {
    if (!inactive(c)) {
      for (const {key,guard,prior} of held.get(c) ?? []) {
        if (c[key] !== guard) continue
        if (prior) Object.defineProperty(c,key,prior)
        else delete c[key]
      }
      held.delete(c)
      return
    }
    if (held.has(c) || !Object.isExtensible(c)) return
    const changes = []
    for (const key of ['onStartTurn','onEndTurn']) {
      const original=c[key], prior=Object.getOwnPropertyDescriptor(c,key)
      if (typeof original !== 'function' || prior?.configurable === false) continue
      const guard=async function(...args) {
        if (!inactive(this)) return original.apply(this,args)
      }
      Object.defineProperty(c,key,{value:guard,configurable:true,writable:true})
      changes.push({key,guard,prior})
    }
    held.set(c,changes)
  }
  const scan = () => {
    for (const combat of game.combats ?? []) for (const c of combat.combatants) reconcile(c)
  }
  // PF2e also creates a condition reminder independently of onStartTurn.
  // Check the exact speaker and card immediately before it could replicate.
  hooks.on('preCreateChatMessage',doc=>{
    if (!game.user?.isGM || doc.style !== globalThis.CONST?.CHAT_MESSAGE_STYLES?.OTHER ||
        doc.isRoll || !doc.content?.trimStart().startsWith('<div class="participant-conditions">')) return
    const speaker=doc.speaker
    if (speaker?.token && ghost(game.scenes?.get(speaker.scene)?.tokens.get(speaker.token))) return false
  })
  hooks.on('updateToken',(_doc,change)=>{if (ghostChange(change)) scan()})
  hooks.on('createCombatant',reconcile)
  hooks.on('updateCombatant',(c,change)=>{if ('tokenId' in change || 'sceneId' in change) reconcile(c)})
  hooks.on('createCombat',combat=>{for (const c of combat.combatants) reconcile(c)})
  scan()
}
