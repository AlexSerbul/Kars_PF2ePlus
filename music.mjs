import {scoreSource} from './score.mjs'
import {moments} from './moments.mjs'
import {difficultySource} from './difficulty.mjs'
import {ghost} from './ghost.mjs'

const blind = Object.freeze({version:1, type:'blind-roll'})
const start = Object.freeze({version:1, type:'combat-start'})
const end = Object.freeze({version:1, type:'combat-end'})

// The GM's visible/isSecret getters alone do not establish player visibility.
// Use only explicit public tracker rows and their current placements.
function concealed(doc) {
  return !doc || doc.hidden || doc.secret || doc.isSecret || doc.visible === false
}
function publicToken(scene, token) {
  return !concealed(token) && token.hidden === false && !ghost(token) &&
    token.parent === scene && [-1,0,1].includes(token.disposition) &&
    (!scene.tokens || scene.tokens.get(token.id) === token)
}
function publicScene(game, combat) {
  const scene = game.scenes?.active
  if (scene?.active !== true || combat.active !== true || concealed(combat) ||
      (combat.scene != null && combat.scene !== scene) ||
      (combat._source?.scene != null && combat._source.scene !== scene.id)) return null
  let any = false
  for (const row of combat.combatants?.values?.() ?? []) {
    if (concealed(row) || row.hidden !== false) return null
    // Foundry prepares the group ID into a CombatantGroup document.
    const group = row.group ?? row._source?.group
    if (group != null) {
      const live = combat.groups?.get(group.id ?? group)
      if (concealed(live) || live.hidden !== false ||
          (typeof group === 'object' && live !== group)) return null
    }
    const token = row.token
    if (!publicToken(scene,token)) return null
    // A PF2e troop can have additional placements behind a single row.
    for (const member of row.tokens ?? []) {
      if (member !== token && !publicToken(scene,member)) return null
    }
    any = true
  }
  return any ? scene : null
}

export function musicCues(game, current, deliver, subscribe, visible) {
  const listeners = new Set(), privateRolls = new Set(), seen = new WeakSet()
  const threat = difficultySource(game,()=>ready && active(),publicScene,deliver,subscribe)
  const accents=moments(game,()=>ready&&active(),publicScene,publicToken,visible,subscribe,deliver)
  const score=scoreSource(game,()=>ready&&active(),publicScene,publicToken,visible,subscribe,deliver)
  const api = Object.freeze({
    ...score.api,
    onMoment:accents.onMoment,
    version:1,
    difficulty:threat.difficulty,
    onDifficulty:threat.onDifficulty,
    subscribe:fn => subscribe(listeners,fn),
    onPrivateRoll:fn => subscribe(privateRolls,fn)
  })
  const active = () => current() && game.socket?.connected === true &&
    game.user?.isGM === true && game.user.isActiveGM === true && !!game.user.id
  let states = new WeakMap(), ready = false

  // Even an inaccessible or disconnected first sighting consumes freshness.
  // Keep only weak references, never a log of private message IDs or contents.
  function prepareChat(doc, fresh, authorId) {
    if (seen.has(doc)) return
    seen.add(doc)
    if (!fresh) return
    if (doc.blind !== true) return score.prepare(doc,authorId) ?? accents.prepare(doc,authorId)
    if (!privateRolls.size) return
    const user = game.user
    const allowed = () => ready && active() && game.user === user &&
      game.messages.get(doc.id) === doc && doc.blind === true &&
      doc.isRoll === true && visible(doc,user)
    if (!allowed()) return
    const receivers = [...privateRolls]
    return () => {
      for (const fn of receivers) {
        if (!allowed()) break
        if (privateRolls.has(fn)) deliver(fn,blind)
      }
    }
  }

  function clearBaseline() {
    accents.reset()
    states = new WeakMap()
    ready = false
    threat.refresh()
  }
  function reset() { clearBaseline(); score.contextChanged() }
  function sync() {
    clearBaseline()
    ready = current() && game.socket?.connected === true
    score.contextChanged()
    if (!ready) return
    for (const combat of game.combats?.values?.() ?? []) observe(combat,'sync')
  }
  function observe(combat, op, change) {
    if (!ready || !current() || !combat?.id) return
    score.refresh(op+'Combat',combat,change)
    if (op !== 'sync' && (op !== 'update' || !change ||
        Object.keys(change).some(k=>!['turn','initiative'].includes(k)))) threat.refresh()
    const before = states.get(combat)
    const deleted = op === 'delete'
    const live = game.combats?.get(combat.id)
    if (deleted ? live || !before : live !== combat) return
    if (op!=='sync' && (deleted||change?.round!=null||change?.active!=null)) accents.boundary(combat)
    const started = !deleted && combat.round > 0
    if (deleted) states.delete(combat)
    else {
      if (before && op === 'create') return
      if (before && before.started === started) return
      states.set(combat,{started})
    }
    if (!active()) return
    const user = game.user
    if (op === 'update' && change && change.round !== combat.round) return
    if (!started && !before?.scene) return
    const scene = publicScene(game,combat)
    if (!scene) return
    if (started) Object.assign(states.get(combat),{scene,user})
    // Created, imported, reloaded and replaced documents are silent baselines.
    if (!before || !['update','delete'].includes(op)) return
    if (!started && (before.scene !== scene || before.user !== user)) return
    for (const fn of [...listeners]) {
      if (!ready || !active() || game.user !== user || game.scenes.active !== scene) break
      if (listeners.has(fn)) deliver(fn,started ? start : end)
    }
  }
  function stop() { score.stop(); accents.stop(); threat.stop(); reset(); listeners.clear(); privateRolls.clear() }
  return {api,contextChanged:score.contextChanged,observe,sync,reset,stop,prepareChat,observeHealth:accents.health,refreshDifficulty:threat.refresh}
}
