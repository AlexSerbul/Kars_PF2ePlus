import {simulation} from './moment-fixture.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'

test('Plus alone binds post-commit Combat hooks exactly once, with no pre-commit or player cue',async t=>{
  const hooks=new Map(), sockets=new Map()
  const listen=map=>(k,fn)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(fn)}
  const emit=(map,k,...args)=>{for(const fn of map.get(k)??[])fn(...args)}
  const on=listen(hooks)
  globalThis.Hooks={on,once(k,fn){
    const one=()=>{hooks.get(k).splice(hooks.get(k).indexOf(one),1);fn()}
    on(k,one)
  }}
  const plus={active:true},scene={id:'here',active:true}
  const g=globalThis.game={world:{id:'w'},user:{id:'gm',isGM:true,isActiveGM:true},
    release:{generation:14},system:{id:'pf2e',version:'8.7.2'},modules:new Map([['kars-pf2e-plus',plus]]),
    scenes:{active:scene},combats:new Map(),messages:Object.assign(new Map(),{contents:[]}),
    socket:{connected:true,on:listen(sockets),io:{on:listen(sockets)}}}
  t.after(()=>{delete globalThis.game;delete globalThis.Hooks})
  const c={id:'private',scene,active:true,visible:true,round:0,combatants:[
    {hidden:false,token:{parent:scene,hidden:false,disposition:1}}
  ]}
  await import('../main.mjs?music-test')
  await import('../main.mjs?music-duplicate')
  for(const phase of ['init','setup','ready']) emit(hooks,phase)
  for(const k of ['createCombat','updateCombat','deleteCombat']){
    // The ghost guard listens for creation and turn cleanup listens for deletion.
    assert.equal(hooks.get(k).length,k==='updateCombat'?1:2)
  }
  assert.equal(hooks.has('combatStart'),false)
  const mock=simulation(), prior=g.scenes.active, moments=[]
  g.scenes.active=mock.game.scenes.active
  g.pf2e={settings:{metagame:{results:true}}}
  const unlisten=plus.api.events.music.onMoment(c=>moments.push(c.type))
  const receipt=mock.receipt(60),crit=mock.check(3),recovery=mock.check(2,true)
  emit(hooks,'updateActor',mock.token.actor,{system:{attributes:{hp:{value:40}}}},{damageTaken:60},g.user.id)
  for(const doc of [receipt,crit,recovery]){
    g.messages.set(doc.id,doc)
    emit(hooks,'createChatMessage',doc,{},g.user.id)
    emit(hooks,'createChatMessage',doc,{},g.user.id)
  }
  assert.deepEqual(moments,['damage','critical-success','recovery-check'])
  unlisten()
  g.scenes.active=prior
  const privateCues=[]
  const stopBlind=plus.api.events.music.onPrivateRoll(c=>privateCues.push(c))
  const blind={visible:true,isContentVisible:true,whisper:['gm'],id:'blind',blind:true,isRoll:true}
  function createRoll(doc){
    g.messages.set(doc.id,doc)
    g.messages.contents.push(doc)
    emit(hooks,'createChatMessage',doc)
  }
  createRoll(blind)
  emit(hooks,'createChatMessage',blind)
  const results=[],changes=[]
  const music=plus.api.events.music
  const stopDifficulty=music.onDifficulty(value=>changes.push(value?.tier??null))
  assert.equal(music.difficulty(),null)
  g.pf2e={gm:{calculateXP:(_level,_size,enemies)=>({rating:enemies.length===1?'low':'severe'})},
    settings:{variants:{pwol:{enabled:false}}}}
  c.combatants[0].actor={type:'character',alliance:'party',level:4}
  const opponent=()=>({hidden:false,actor:{type:'npc',alliance:'opposition',level:5},
    token:{parent:scene,hidden:false,disposition:-1}})
  c.combatants.push(opponent())
  const off=plus.api.events.music.subscribe(cue=>results.push(cue.type))
  g.combats.set(c.id,c)
  emit(hooks,'createCombat',c,{})
  emit(hooks,'combatStart',c,{round:1})
  assert.deepEqual(results,[])
  c.round=1
  emit(hooks,'updateCombat',c,{round:1})
  emit(hooks,'updateCombat',c,{round:1})
  await Promise.resolve()
  assert.deepEqual(changes,['low'])
  const extra=opponent()
  c.combatants.push(extra)
  emit(hooks,'createCombatant',extra)
  emit(hooks,'updateCombatant',extra,{defeated:false})
  await Promise.resolve()
  assert.deepEqual(changes,['low','severe'])
  extra.defeated=true
  emit(hooks,'updateCombatant',extra,{defeated:true})
  await Promise.resolve()
  assert.deepEqual(changes,['low','severe','low'])
  g.socket.connected=false
  emit(sockets,'disconnect')
  await Promise.resolve()
  assert.equal(music.difficulty(),null)
  assert.equal(changes.at(-1),null)
  createRoll({...blind,id:'offline'})
  c.round=0
  emit(hooks,'updateCombat',c,{round:0})
  emit(sockets,'reconnect')
  c.round=1
  g.socket.connected=true
  emit(sockets,'connect')
  emit(hooks,'createChatMessage',blind)
  emit(hooks,'updateCombat',c,{round:1})
  await Promise.resolve()
  assert.deepEqual(changes,['low','severe','low',null,'low'])
  assert.deepEqual(results,['combat-start'])
  g.combats.delete(c.id)
  emit(hooks,'deleteCombat',c)
  emit(hooks,'deleteCombat',c)
  assert.deepEqual(results,['combat-start','combat-end'])
  await Promise.resolve()
  assert.equal(changes.at(-1),null)
  g.user.isActiveGM=false
  g.user.isGM=false
  createRoll({...blind,id:'player'})
  assert.deepEqual(privateCues,[{version:1,type:'blind-roll'}])
  stopBlind()
  c.round=0
  g.combats.set(c.id,c)
  emit(hooks,'createCombat',c)
  c.round=1
  emit(hooks,'updateCombat',c,{round:1})
  assert.deepEqual(results,['combat-start','combat-end'])
  await Promise.resolve()
  assert.equal(music.difficulty(),null)
  assert.deepEqual(changes,['low','severe','low',null,'low',null])
  stopDifficulty()
  off()
})
