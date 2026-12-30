import {musicCues} from './music.mjs'

// Materialized view over local, authorized Chat documents. Never infer a decision
// from elapsed time, text, a dice outcome, a target count or a nearby card.
const terminal = new Set(['resolved', 'completed', 'cancelled', 'failed', 'reverted'])
const priority = ['unknown', 'pending', 'in-progress', 'failed', 'cancelled', 'reverted', 'resolved', 'completed']
const checks = new Set(['skill-check', 'perception-check', 'flat-check', 'counteract-check', 'check'])
const attacks = new Set(['attack-roll', 'spell-attack-roll'])
const rolls = new Set(['save', 'attack', 'check', 'damage-roll'])
const activity = Object.freeze({version: 1, type: 'roll'})

function visible(message, user) {
  if (!user?.id || !message?.visible || !message.isContentVisible || (message.blind && !user.isGM)) return false
  const recipients = message.whisper
  return Array.isArray(recipients) && (!recipients.length || recipients.includes(user.id) || message.isAuthor)
}

function classify(message) {
  const pf = message.flags?.pf2e
  const type = pf?.context?.type
  if (pf?.appliedDamage || type === 'damage-taken') {
    return ['application', pf?.appliedDamage?.isReverted ? 'reverted' : 'completed']
  }
  if (type === 'damage-roll') return ['damage-roll', 'pending']
  if (type === 'saving-throw') return ['save', message.isRoll ? 'resolved' : 'pending']
  if (attacks.has(type)) return ['attack', 'pending']
  if (checks.has(type)) return ['check', message.isRoll ? 'resolved' : 'pending']
  if (type === 'spell-cast' || pf?.casting || pf?.origin?.type === 'spell') return ['spell', 'pending']
  if (type === 'self-effect' || pf?.origin) return ['action', 'pending']
  return ['chat', 'unknown']
}

// Readers return the current authoritative decision(s) for this card, or null
// when unrelated. Preserve every active decision, even alongside terminal ones.
function stateOf(message, initial, readers) {
  const decisions = new Set()
  for (const read of readers) {
    try {
      const result = read(message)
      if (result === null) continue
      const list = Array.isArray(result) ? result : [result]
      if (!list.length) return 'unknown'
      for (const state of list) {
        if (!priority.includes(state)) return 'unknown'
        decisions.add(state)
      }
    } catch { return 'unknown' }
  }
  return priority.find(state => decisions.has(state)) ?? initial
}

function deliver(fn, event) {
  try {
    const result = fn(event)
    if (result?.then) Promise.resolve(result).catch(warn)
  } catch { warn() }
}
function warn() { console.warn('Kars PF2e Plus | Observer failed') }

export function createEvents(game, onPublicAttack) {
  const records = new Map(), listeners = new Set(), cues = new Set(), readers = new Set()
  const world = game.world.id
  let running = true
  const current = () => running && game.world?.id === world
  function project(id) {
    if (!current()) return null
    const doc = game.messages.get(id)
    if (!visible(doc, game.user)) return null
    const [kind, initial] = classify(doc)
    const state = stateOf(doc, initial, readers)
    const key = JSON.stringify([world, id, kind, state])
    return Object.freeze({version: 1, messageId: id, kind, state, key})
  }

  function observe(doc, operation, authorId) {
    if (!current() || !doc?.id) return
    const id = doc.id
    const existing = game.messages.get(id)
    // Hooks are invalidation notices. A late payload cannot overwrite the collection.
    if (operation === 'delete' ? existing && existing !== doc : existing !== doc) return
    const before = records.get(id)
    if (operation === 'delete') {
      records.delete(id)
      if (before && visible(doc, game.user)) {
        const state = ['pending', 'in-progress'].includes(before.state) ? 'cancelled' : 'deleted'
        const event = Object.freeze({...before, state, key: JSON.stringify([world, id, before.kind, state])})
        for (const fn of [...listeners]) if (visible(doc, game.user)) deliver(fn, event)
      }
      return
    }
    const blind = doc.blind === true
    const emitMusic = music.prepareChat(doc,operation === 'create' && !before,authorId)
    const event = project(id)
    if (!event) { records.delete(id); return }
    if (before?.key === event.key) return
    records.set(id, event)
    if (operation === 'sync') return
    for (const fn of [...listeners]) if (visible(doc, game.user)) deliver(fn, event)
    if (operation !== 'create' || before || !rolls.has(event.kind) || !doc.isRoll ||
        blind || doc.blind || doc.whisper.length || doc.flags?.pf2e?.context?.options?.includes?.('secret')) return emitMusic?.()
    if (event.kind === 'attack' && onPublicAttack && visible(doc, game.user)) deliver(onPublicAttack, doc)
    for (const fn of [...cues]) {
      if (game.user?.isActiveGM && visible(doc, game.user)) deliver(fn, activity)
    }
    emitMusic?.()
  }

  function indexChat() {
    records.clear()
    if (current()) for (const doc of game.messages.contents) observe(doc, 'sync')
  }
  function snapshot() {
    if (!current()) return []
    return game.messages.contents.map(doc => project(doc.id)).filter(Boolean)
  }
  function subscribe(set, fn) {
    if (!running || typeof fn !== 'function') throw new TypeError('Expected a live observer function')
    set.add(fn)
    return () => set.delete(fn)
  }
  const music = musicCues(game,current,deliver,subscribe,visible)
  const api = Object.freeze({
    version: 1, get: project, snapshot, music:music.api,
    subscribe(fn, {replay = false} = {}) {
      const off = subscribe(listeners, fn)
      if (replay) for (const doc of game.messages.contents) {
        const event = project(doc.id)
        if (event && listeners.has(fn)) deliver(fn, event)
      }
      return off
    },
    onCue: fn => subscribe(cues, fn),
    registerDecisionSource(fn) {
      const off = subscribe(readers, fn)
      indexChat()
      return () => { if (off()) indexChat() }
    },
    canArchive(id) {
      if (!current() || !game.user?.isGM || game.socket?.connected === false) return false
      const doc = game.messages.get(id)
      const event = project(id)
      return !!event && terminal.has(event.state) && doc.canUserModify?.(game.user, 'delete') === true
    }
  })
  function stop() {
    running = false
    music.stop()
    for (const bag of [records, listeners, cues, readers]) bag.clear()
  }
  function sync() { indexChat(); music.sync() }
  return {api, observe, sync, stop, observeScore:music.contextChanged,observeCombat:music.observe, resetMusic:music.reset, syncMusic:music.sync,
    observeHealth:music.observeHealth,refreshDifficulty:music.refreshDifficulty}
}
