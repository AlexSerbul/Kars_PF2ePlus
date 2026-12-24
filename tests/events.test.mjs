import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createEvents} from '../events.mjs'

function client(isGM = true, active = isGM) {
  const messages = new Map()
  Object.defineProperty(messages, 'contents', {get: () => Array.from(messages.values())})
  const game = {world: {id: 'fixture'}, socket: {connected: true}, messages, user: {id: isGM ? 'g' : 'p', isGM, isActiveGM: active}}
  const manager = createEvents(game), events = [], cues = []
  manager.api.subscribe(e => events.push(e))
  manager.api.onCue(c => cues.push(c))
  function send(doc, operation = 'create') {
    if (operation === 'delete') messages.delete(doc.id)
    else messages.set(doc.id, doc)
    manager.observe(doc, operation)
    manager.observe(doc, operation)
  }
  return {...manager, events, cues, game, send}
}
const card = (id, type, extra = {}) => ({id, flags: {pf2e: {context: {type}}}, isRoll: true,
  visible: true, isContentVisible: true, blind: false, whisper: [], canUserModify: () => true, ...extra})

test('multi-client projection, active GM cue only, duplicates, reconnect, silent startup, late notices', () => {
  const clients = [client(), client(true, false), client(false)]
  for (const c of clients) {
    const doc = card('a','saving-throw')
    c.send(doc)
    c.sync()
    c.send(doc)
    c.observe({...doc, isRoll: false}, 'update')
    c.observe({...doc}, 'delete')
    assert.equal(c.events.length, 1)
    assert.equal(c.api.get('a').state, 'resolved')
    assert.equal(c.api.get('a').key, clients[0].events[0].key)
    const replay = []
    c.api.subscribe(e => replay.push(e), {replay: true})()
    assert.deepEqual(replay, c.events)
    assert.ok(Object.isFrozen(replay[0]))
  }
  assert.deepEqual(clients.flatMap(c => c.cues), [{version: 1, type: 'roll'}])
})

test('never touch inaccessible flags, no blind, secret or whisper cue, permission changes and stopped world', () => {
  const p = client(false)
  for (const overrides of [{visible:false}, {isContentVisible:false}, {whisper:['x']}, {blind:true,isAuthor:true}]) {
    const doc = card('private','damage-roll',overrides)
    Object.defineProperty(doc,'flags',{get(){throw Error('redacted')}})
    p.send(doc)
    assert.equal(p.api.canArchive(doc.id), false)
  }
  assert.deepEqual(p.api.snapshot(), [])
  assert.deepEqual(p.events, [])
  const gm = client()
  gm.send(card('blind','saving-throw',{blind:true,whisper:['g']}))
  gm.send(card('whisper','saving-throw',{whisper:['g']}))
  const secret = card('secret','saving-throw')
  secret.flags.pf2e.context.options = ['secret']
  gm.send(secret)
  assert.deepEqual(gm.cues, [])
  assert.equal(gm.api.snapshot().length,3)
  secret.isContentVisible = false
  assert.equal(gm.api.get('secret'),null)
  assert.equal(gm.api.canArchive('secret'),false)
  gm.game.world.id = 'different'
  assert.deepEqual(gm.api.snapshot(),[])
  gm.stop()
  assert.equal(gm.api.get('whisper'),null)
})

test('Archive All excludes unknown and unresolved decisions, accepts explicit terminal states only for authorized GM', () => {
  const c = client()
  const doc = card('decision','spell-cast')
  c.send(doc)
  c.send(card('unknown',null))
  const eligible = () => c.api.snapshot().filter(e => c.api.canArchive(e.messageId)).map(e => e.messageId)
  assert.deepEqual(eligible(), [])
  const unregister = c.api.registerDecisionSource(m => m.decisions ?? null)
  for (const state of ['pending','in-progress','unknown','invalid',[],['pending','resolved']]) {
    doc.decisions = state
    c.send(doc,'update')
    c.sync()
    assert.deepEqual(eligible(), [])
  }
  for (const state of ['resolved','completed','reverted','cancelled','failed']) {
    doc.decisions = state
    c.send(doc,'update')
    assert.deepEqual(eligible(), ['decision'])
    assert.equal(c.events.at(-1).state,state)
  }
  c.game.socket.connected = false
  assert.deepEqual(eligible(), [])
  c.game.socket.connected = true
  c.game.user.isGM = false
  assert.deepEqual(eligible(), [])
  c.game.user.isGM = true
  doc.canUserModify = () => false
  assert.deepEqual(eligible(), [])
  doc.canUserModify = () => true
  const off = c.api.registerDecisionSource(() => {throw Error('unknown')})
  assert.deepEqual(eligible(), [])
  off()
  unregister()
  assert.deepEqual(eligible(), [])
  c.send(doc,'delete')
  assert.equal(c.events.at(-1).state,'cancelled')
  assert.equal(c.api.get(doc.id),null)
  assert.equal(c.events.filter(e => e.state === 'cancelled').length,2)
})

test('Fireball reference 4/5 occupants, retarget, five saves, one roll, four applications and four reversals', () => {
  const c = client()
  const spell = card('cast','spell-cast',{isRoll:false})
  c.send(spell)
  for (const count of [4,5,4,5]) {
    spell.flags['kars-3d-support'] = {area:{targets:Array(count).fill('private')}}
    c.send(spell,'update')
  }
  for (let i=0;i<5;i++) c.send(card('save'+i,'saving-throw'))
  c.send(card('damage','damage-roll'))
  const applications = [21,21,10,10].map((amount,i) => {
    const doc = card('apply'+i,'damage-taken',{isRoll:false})
    doc.flags.pf2e.appliedDamage = {amount, uuid:'private'}
    c.send(doc)
    return doc
  })
  c.sync()
  for (const doc of applications.reverse()) {
    doc.flags.pf2e.appliedDamage.isReverted = true
    c.send(doc,'update')
  }
  assert.equal(c.events.length,15)
  assert.equal(c.cues.length,6)
  assert.equal(c.api.snapshot().filter(e=>e.state==='reverted').length,4)
  assert.deepEqual(c.api.snapshot().filter(e=>!c.api.canArchive(e.messageId)).map(e=>e.messageId),['cast','damage'])
  assert.doesNotMatch(JSON.stringify(c.events),/private|targets|amount|uuid/)
})

test('observer isolation, unsubscribe and disposal', () => {
  const c = client()
  const off = c.api.subscribe(() => {throw Error('consumer')})
  const seen = []
  const remove = c.api.subscribe(e => seen.push(e))
  c.send(card('a','attack-roll'))
  off(); remove()
  c.send(card('b','attack-roll'))
  c.stop()
  c.send(card('c','attack-roll'))
  assert.equal(seen.length,1)
  assert.equal(c.events.length,2)
  assert.deepEqual(c.api.snapshot(),[])
})
