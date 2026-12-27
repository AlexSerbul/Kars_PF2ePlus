// Only these immutable values may cross the music API.
const tiers = new Map(['trivial','low','moderate','severe','extreme','unknown'].map(tier =>
  [tier,Object.freeze({version:1,type:'combat',tier})]))
const unknown = tiers.get('unknown')

// Encounter.analyze includes defeated participants and can fall back to the
// whole party. Restrict the native XP calculator to this table's live roster.
function rate(game, combat) {
  const party = [], enemies = [], hazards = [], actors = new Set()
  for (const row of combat.combatants.values()) {
    if (row.defeated || row.isDefeated) continue
    const actor = row.actor
    if (!actor || (row.token.actor && row.token.actor !== actor)) return unknown
    if (actor.isDead || actors.has(actor)) continue
    actors.add(actor)
    if (actor.type === 'hazard') {
      if (!Number.isInteger(actor.level) || typeof actor.isComplex !== 'boolean') return unknown
      hazards.push(actor)
    } else if (actor.type === 'character' && actor.alliance === 'party') {
      const traits = actor.system?.traits?.value ?? []
      if (traits.includes('minion') || traits.includes('eidolon')) continue
      party.push(actor.level)
    } else if (actor.alliance === 'opposition') {
      if (!['npc','character'].includes(actor.type)) return unknown
      enemies.push(actor.level)
    }
  }
  const pwol = game.pf2e?.settings?.variants?.pwol?.enabled
  if (!party.length || (!enemies.length && !hazards.length) ||
      !party.every(Number.isInteger) || !enemies.every(Number.isInteger) ||
      typeof pwol !== 'boolean' || typeof game.pf2e?.gm?.calculateXP !== 'function') return unknown
  const level = Math.round(party.reduce((a,b)=>a+b,0) / party.length)
  const result = game.pf2e.gm.calculateXP(level,party.length,enemies,hazards,{pwol})
  return tiers.get(result?.rating) ?? unknown
}

export function difficultySource(game, authorized, publicScene, deliver, subscribe) {
  const listeners = new Set(), prior = new Map()
  let queued = false
  function difficulty() {
    if (!authorized()) return null
    try {
      const scene = game.scenes?.active
      if (scene?.active !== true) return null
      let selected
      for (const combat of game.combats?.values?.() ?? []) {
        if (!combat.active || !(combat.round > 0) || (combat.scene && combat.scene !== scene)) continue
        // Never guess between two active encounters on the same table.
        if (selected || game.combats.get(combat.id) !== combat || !publicScene(game,combat)) return null
        selected = combat
      }
      if (!selected) return null
      try { return rate(game,selected) } catch { return unknown }
    } catch { return null }
  }
  function onDifficulty(fn) {
    const off = subscribe(listeners,fn)
    if (!prior.has(fn)) prior.set(fn,difficulty())
    return () => { prior.delete(fn); return off() }
  }
  function refresh() {
    if (queued || !listeners.size) return
    queued = true
    queueMicrotask(() => {
      queued = false
      if (!listeners.size) return
      let value = difficulty()
      for (const fn of [...listeners]) {
        if (!listeners.has(fn) || prior.get(fn) === value) continue
        if (!authorized()) value = null
        prior.set(fn,value)
        deliver(fn,value)
        // A subscriber can synchronously revoke access or change the scene.
        if (listeners.size > 1) value = difficulty()
      }
    })
  }
  function stop() { listeners.clear(); prior.clear() }
  return {difficulty,onDifficulty,refresh,stop}
}

// Post-update notifications invalidate a value only. The live document
// collection, never an old hook payload, supplies the next snapshot.
export function watchDifficulty(hooks,refresh) {
  const filtered = {
    Token:['actorId','actorLink','delta','hidden','disposition','flags'],
    Scene:['active'],
    Combatant:['actorId','sceneId','tokenId','hidden','defeated','group','flags'],
    Actor:['system','type','statuses','flags','items','effects'],
    User:['role','active']
  }
  for (const name of ['Combatant','CombatantGroup','Scene','Token','Actor','ActorDelta','ActiveEffect','Item','User']) {
    hooks.on('create'+name,refresh)
    hooks.on('delete'+name,refresh)
    hooks.on('update'+name,(_doc,change)=>{
      const fields = filtered[name]
      if (!fields || !change || Object.keys(change).some(k=>fields.includes(k.split('.')[0]))) refresh()
    })
  }
  hooks.on('userConnected',refresh)
  hooks.on('updateSetting',doc=>{ if (doc.key?.startsWith('pf2e.')) refresh() })
}
