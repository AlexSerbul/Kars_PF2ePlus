import {test} from 'node:test'
import assert from 'node:assert/strict'
import {simulation} from './moment-fixture.mjs'

function setup(){
  const s=simulation(),got=[],rolls=[],blind=[]
  const off=s.events.music.onMoment(c=>got.push(c))
  s.events.onCue(c=>rolls.push(c))
  s.events.music.onPrivateRoll(c=>blind.push(c))
  return {...s,got,off,rolls,blind,types:()=>got.map(x=>x.type)}
}

test('one immutable projection per verified event, retaining public and blind roll contracts',()=>{
  const {check,publish,receipt,got,types,rolls,blind,off,events}=setup()
  for(const delta of [20,20,20,-50])publish(receipt(delta))
  for(const index of [3,1,2,0])publish(check(index))
  for(const index of [3,0,1,2])publish(check(index,true))
  publish({...check(3),blind:true,whisper:['gm']})
  assert.deepEqual(types(),['damage','healing','critical-success','critical-failure',...Array(4).fill('recovery-check')])
  assert.equal(rolls.length,8)
  assert.deepEqual(blind,[{version:1,type:'blind-roll'}])
  for(const c of got){
    assert.ok(Object.isFrozen(c))
    assert.deepEqual(Reflect.ownKeys(c).sort(),['type','version'])
    assert.equal(c.version,1)
  }
  assert.throws(()=>events.music.onMoment('no'),TypeError)
  off();publish(check());assert.equal(got.length,8)
})

test('reject private, hidden, inactive, mixed, secret, fabricated and rerolled outcomes',()=>{
  const changes=[
    (d,s)=>s.game.user.isGM=false,(d,s)=>s.game.socket.connected=false,(d,s)=>s.game.user.isActiveGM=false,
    (d,s)=>s.token.hidden=true,(d,s)=>s.token.flags={'kars-3d-support':{ghost:true}},
    (d,s)=>s.add('enemy').hidden=true,(d,s)=>s.combat.combatants.get('hero').hidden=true,
    (d,s)=>s.game.pf2e.settings.metagame.results=false,
    d=>d.speaker.scene='away',d=>d.whisper=['gm'],d=>d.visible=false,d=>d.isContentVisible=false,
    d=>d.isCheckRoll=false,d=>d.isReroll=true,d=>d.rolls[0]._evaluated=false,
    d=>d.rolls[0].options.degreeOfSuccess=0,d=>d.rolls[0].options.rollerId='fake',
    d=>d.flags.pf2e.context.options=['secret'],d=>d.flags.pf2e.context.traits=['secret'],
    d=>d.flags.pf2e.context.secret=true,d=>d.flags.pf2e.context.messageMode='gm',
    d=>d.flags.pf2e.context.origin.token='unknown',d=>d.flags.pf2e.context.target={actor:'gm-only'},
    d=>d.flags.pf2e.origin={rollOptions:['origin:item:trait:secret']},
    d=>d.flags.pf2e.context.dc=null,d=>d.flavor=d.flavor.replace('criticalSuccess','success'),
    d=>d.flavor=d.flavor.replace('degree-of-success"','degree-of-success" data-visibility="gm"'),
    d=>d.author={id:'wrong',isGM:true}
  ]
  for(const change of changes){
    const s=setup(),d=s.check()
    change(d,s);s.publish(d)
    assert.deepEqual(s.got,[],String(change))
  }
})

test('a public owner check is eligible, a forged author or nonowner is not',()=>{
  const s=setup(),user={id:'player',isGM:false}
  const run=()=>{
    const d=s.check()
    d.author=user;d.rolls[0].options.rollerId=user.id
    s.game.messages.set(d.id,d)
    s.manager.observe(d,'create',user.id)
  }
  run()
  assert.deepEqual(s.got,[])
  s.token.actor.testUserPermission=(u,level)=>u===user&&level==='OWNER'
  run()
  assert.deepEqual(s.types(),['critical-success'])
  s.token.actor.hasPlayerOwner=false
  s.game.settings.get=()=>true
  s.publish(s.check(3,true));s.publish(s.receipt(60))
  assert.deepEqual(s.types(),['critical-success'])
})

test('only new native documents count, including across sync and authority loss',()=>{
  const {manager,game,check,publish,types,events}=setup()
  const d=check()
  publish(d,'sync');publish(d)
  const fresh=publish(check())
  publish(fresh);publish(fresh,'update')
  game.messages.contents.push(fresh)
  manager.sync()
  publish(fresh)
  game.user.isActiveGM=false
  const ignored=publish(check())
  game.user.isActiveGM=true;publish(ignored)
  const alternate=check()
  game.messages.set(alternate.id,{...alternate})
  manager.observe(alternate,'create',game.user.id)
  const off=events.onCue(()=>game.user.isActiveGM=false)
  publish(check())
  off()
  assert.deepEqual(types(),['critical-success'])
  manager.stop()
  assert.throws(()=>events.music.onMoment(()=>{}),TypeError)
})

test('per-actor, per-round and per-direction windows with consumed thresholds',()=>{
  const {publish,receipt,combat,add,types}=setup(),second=add('second')
  publish(receipt(30));publish(receipt(25,second));publish(receipt(-25))
  assert.deepEqual(types(),[])
  publish(receipt(20));publish(receipt(25,second));publish(receipt(10))
  assert.deepEqual(types(),['damage','damage'])
  publish(receipt(-25))
  assert.deepEqual(types(),['damage','damage','healing'])
  combat.round++;publish(receipt(40))
  assert.equal(types().length,3)
  publish(receipt(10))
  assert.equal(types().length,4)
})

test('exploration is a rolling 15s and stale actor evidence expires',t=>{
  let time=0
  t.mock.method(performance,'now',()=>time)
  const {publish,receipt,combat,types}=setup()
  combat.round=0
  publish(receipt(30));time=15000;publish(receipt(20))
  assert.deepEqual(types(),[])
  time+=14999;publish(receipt(30))
  assert.deepEqual(types(),['damage'])
  const old=receipt(-70);time+=5001;publish(old)
  assert.deepEqual(types(),['damage'])
})

test('no naked HP edit, copied card, unrelated update, private or mismatched application',()=>{
  for(const change of [
    d=>d.whisper=['gm'],d=>d.blind=true,d=>d.flags.pf2e.appliedDamage.isReverted=true,
    d=>d.flags.pf2e.appliedDamage.uuid='other',d=>d.flags.pf2e.appliedDamage.isHealing=true,
    d=>d.flags.pf2e.appliedDamage.updates[0].value=55,
    d=>d.flags.pf2e.appliedDamage.updates[0].path='system.attributes.hp.temp',
    d=>d.flags.pf2e.origin={actor:'Actor.hidden'},(d,s)=>s.token.actor.system.attributes.hp.value++,
    (d,s)=>s.manager.resetMusic(),(d,s)=>s.manager.sync(),(d,s)=>s.combat.round++,
    (d,s)=>s.manager.observeHealth(s.token.actor,{'system.attributes.hp.value':40},{damageTaken:60,damageUndo:true},'gm')
  ]){
    const s=setup(),d=s.receipt(60)
    change(d,s);s.publish(d)
    assert.deepEqual(s.got,[],String(change))
  }
  const s=setup(),d=s.receipt(60)
  assert.deepEqual(s.got,[])
  s.publish(d);s.publish({...d,id:'copy'})
  assert.deepEqual(s.types(),['damage'])
})

test('public evidence must stay valid until crossing and unsubscribe discards partial windows',()=>{
  for(const action of [
    d=>d.flags.pf2e.appliedDamage.isReverted=true,d=>d.whisper=['gm'],
    (d,s)=>s.game.messages.delete(d.id),(d,s)=>s.manager.sync(),
    (d,s)=>{s.off();s.events.music.onMoment(c=>s.got.push(c))}
  ]){
    const s=setup(),d=s.publish(s.receipt(25))
    action(d,s);s.publish(s.receipt(25))
    assert.deepEqual(s.got,[],String(action))
  }
})

test('temporary HP is excluded and overkill contributes only actual HP',()=>{
  const s=setup(),d=s.receipt(20)
  s.manager.observeHealth(s.token.actor,{'system.attributes.hp.value':80},{damageTaken:70},'gm')
  d.flags.pf2e.appliedDamage.updates.push({path:'system.attributes.hp.temp',value:50})
  s.publish(d)
  assert.deepEqual(s.got,[])
  s.publish(s.receipt(30));s.combat.round++
  const last=s.receipt(50)
  s.manager.observeHealth(s.token.actor,{'system.attributes.hp.value':0},{damageTaken:100},'gm')
  s.publish(last)
  assert.deepEqual(s.types(),['damage','damage'])
})

test('a round rewind cannot revive a spent window and other scenes are independent',()=>{
  const {publish,receipt,combat,manager,game,types}=setup()
  publish(receipt(25))
  const other={...combat,id:'other',scene:{id:'elsewhere'}}
  game.combats.set(other.id,other)
  manager.observeCombat(other,'update',{round:1})
  publish(receipt(25))
  assert.deepEqual(types(),['damage'])
  publish(receipt(25))
  for(const round of [2,1]){
    combat.round=round
    manager.observeCombat(combat,'update',{round})
  }
  publish(receipt(25))
  assert.deepEqual(types(),['damage'])
})
