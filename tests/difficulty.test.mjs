import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createEvents} from '../events.mjs'
import {watchDifficulty} from '../difficulty.mjs'

const value=tier=>({version:1,type:'combat',tier})
function table() {
  const scene={id:'home',active:true,tokens:new Map()}
  const combat={id:'id',round:2,active:true,scene,combatants:new Map()}
  const calls=[]
  const game={world:{id:'world'},user:{id:'gm',isGM:true,isActiveGM:true},socket:{connected:true},
    pf2e:{settings:{variants:{pwol:{enabled:false}}},gm:{calculateXP(...args) {
      calls.push(args)
      return {rating:['','low','moderate','severe','extreme'][args[2].length]||'trivial',totalXP:111}
    }}},messages:Object.assign(new Map(),{contents:[]}),scenes:{active:scene},combats:new Map([[combat.id,combat]])}
  let id=0
  function add(actor={type:'npc',alliance:'opposition',level:3}){
    const token={id:String(++id),parent:scene,hidden:false,disposition:1,actor}
    const row={id:token.id,token,hidden:false,actor}
    scene.tokens.set(token.id,token)
    combat.combatants.set(row.id,row)
    return row
  }
  const hero=add({type:'character',alliance:'party',level:3})
  const foe=add()
  const manager=createEvents(game)
  const music=manager.api.music
  const hooks=new Map()
  watchDifficulty({on:(k,f)=>hooks.set(k,f)},manager.refreshDifficulty)
  const emit=(k,...a)=>hooks.get(k)(...a)
  manager.sync()
  return {manager,music,game,combat,scene,hero,foe,calls,add,emit}
}

test('mid-fight active scene read is frozen, exact and independent of the GM sidebar',()=>{
  const {music,game,combat,calls}=table()
  Object.defineProperty(combat,'metrics',{get(){throw Error('private roster')}})
  Object.defineProperty(game,'combat',{get(){throw Error('GM sidebar')}})
  const snapshot=music.difficulty()
  assert.ok(Object.isFrozen(snapshot))
  assert.deepEqual(snapshot,value('low'))
  assert.deepEqual(Reflect.ownKeys(snapshot),['version','type','tier'])
  assert.deepEqual(calls,[[3,1,[3],[],{pwol:false}]])
  combat.scene=null
  assert.deepEqual(music.difficulty(),snapshot)
  assert.throws(()=>music.onDifficulty(null),TypeError)
})

test('native calculator receives only remaining unique actors, effective levels, hazards and PWOL',()=>{
  const {add,foe,music,calls,game}=table()
  add(foe.actor)
  add({type:'character',alliance:'party',level:4})
  for(const trait of ['minion','eidolon'])add({type:'character',alliance:'party',level:5,system:{traits:{value:[trait]}}})
  const hazard=add({type:'hazard',level:5,isComplex:true})
  add({type:'npc',alliance:null,level:1})
  add({type:'npc',alliance:'opposition',level:4,isDead:true})
  add().defeated=true
  add().isDefeated=true
  game.pf2e.settings.variants.pwol.enabled=true
  const last=add({type:'character',alliance:'opposition',level:6})
  assert.deepEqual(music.difficulty(),value('moderate'))
  assert.deepEqual(calls.at(-1),[4,2,[3,6],[hazard.actor],{pwol:true}])
  last.isDefeated=true
  assert.deepEqual(music.difficulty(),value('low'))
})

test('unsafe rosters never reach calculation, including secret, ghost, hidden troop or multiple current fights',()=>{
  for(const deny of [
    x=>x.game.user.isGM=false,x=>x.game.user.isActiveGM=false,x=>x.game.socket.connected=false,
    x=>x.game.world.id='another',x=>x.combat.active=false,x=>x.combat.round=0,
    x=>x.combat.scene={},x=>x.scene.active=false,x=>x.combat.hidden=true,x=>x.combat.secret=true,
    x=>x.foe.hidden=true,x=>x.foe.token.hidden=true,x=>x.foe.token.disposition=-2,
    x=>x.foe.token.flags={'kars-3d-support':{ghost:true}},x=>x.foe.token.parent={},
    x=>x.foe.tokens=[x.foe.token,{...x.foe.token,hidden:true}],
    x=>x.foe.token=null,x=>x.scene.tokens.clear(),x=>x.combat.combatants.clear(),
    x=>x.game.combats.set('other',{...x.combat,id:'other'}),x=>x.add().hidden=true,
    x=>{x.foe.defeated=true;x.foe.hidden=true},x=>x.foe.group='missing',
    x=>x.manager.stop()
  ]){
    const x=table()
    deny(x)
    assert.equal(x.music.difficulty(),null,String(deny))
    assert.equal(x.calls.length,0)
  }
})

test('unknown is reserved for public encounters without a reliable rating',()=>{
  for(const alter of [
    x=>x.game.pf2e.gm.calculateXP=()=>({rating:'name and XP'}),
    x=>x.game.pf2e.gm.calculateXP=()=>{throw Error('private')},
    x=>delete x.game.pf2e.gm,x=>delete x.game.pf2e.settings,
    x=>x.hero.actor.level=NaN,x=>x.foe.defeated=true,x=>x.hero.defeated=true,
    x=>x.foe.actor=undefined,x=>x.foe.actor.type='other'
  ]){
    const x=table()
    alter(x)
    assert.deepEqual(x.music.difficulty(),value('unknown'),String(alter))
  }
})

test('remaining participants refresh after reinforcement, defeat, revival and removal; no replay or movement work',async()=>{
  const {music,calls,add,combat,emit,manager,foe}=table()
  const results=[]
  const off=music.onDifficulty(v=>results.push(v?.tier??null))
  for(let i=0;i<100;i++){
    emit('updateToken',foe.token,{x:i,elevation:i})
    manager.observeCombat(combat,'update',{turn:i})
  }
  await Promise.resolve()
  assert.deepEqual(results,[])
  assert.equal(calls.length,1)
  const second=add()
  emit('createCombatant',second);emit('updateCombatant',second,{hidden:false})
  await Promise.resolve()
  assert.equal(calls.length,2)
  second.isDefeated=true
  emit('updateCombatant',second,{defeated:true})
  await Promise.resolve()
  second.isDefeated=false
  emit('deleteActiveEffect',{})
  await Promise.resolve()
  combat.combatants.delete(second.id)
  emit('deleteCombatant',second)
  await Promise.resolve()
  foe.token.hidden=true;emit('updateToken',foe.token,{hidden:true})
  await Promise.resolve()
  foe.token.hidden=false;emit('updateToken',foe.token,{hidden:false})
  await Promise.resolve()
  foe.actor.isDead=true;emit('updateActor',foe.actor,{'system.attributes.hp.value':0})
  await Promise.resolve()
  combat.round=0
  manager.observeCombat(combat,'update',{round:0})
  await Promise.resolve()
  off()
  combat.round=1;manager.observeCombat(combat,'update',{round:1})
  await Promise.resolve()
  assert.deepEqual(results,['moderate','low','moderate','low',null,'low','unknown',null])
})

test('reconnect, active GM handoff, scene change and deletion clear old values without replaying start',async()=>{
  const {music,manager,game,combat,scene,emit}=table()
  const results=[],cues=[]
  music.subscribe(c=>cues.push(c.type))
  music.onDifficulty(v=>results.push(v?.tier??null))
  game.socket.connected=false;manager.resetMusic()
  assert.equal(music.difficulty(),null)
  await Promise.resolve()
  game.socket.connected=true;manager.syncMusic();manager.sync()
  await Promise.resolve()
  game.user.isActiveGM=false;emit('userConnected')
  await Promise.resolve()
  game.user.isActiveGM=true;emit('userConnected')
  await Promise.resolve()
  game.scenes.active={id:'other',active:true};emit('updateScene',scene,{active:false})
  await Promise.resolve()
  game.scenes.active=scene;emit('updateScene',scene,{active:true})
  await Promise.resolve()
  game.combats.delete(combat.id);manager.observeCombat(combat,'delete')
  await Promise.resolve()
  assert.deepEqual(results,[null,'low',null,'low',null,'low',null])
  assert.deepEqual(cues,['combat-end'])
})

test('authority and roster are rechecked before the next listener, including queued work',async()=>{
  const {music,manager,game,add}=table()
  const results=[]
  music.onDifficulty(()=>{game.user.isActiveGM=false})
  music.onDifficulty(v=>results.push(v))
  add();manager.refreshDifficulty()
  await Promise.resolve()
  assert.deepEqual(results,[null])
  game.user.isActiveGM=true;manager.refreshDifficulty();manager.stop()
  await Promise.resolve()
  assert.deepEqual(results,[null])
})
