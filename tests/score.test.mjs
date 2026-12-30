import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createEvents} from '../events.mjs'
import {watchScore} from '../score.mjs'

function make(){
  const user={id:'gm',active:true,isGM:true,isActiveGM:true}
  const u={id:'u',active:true,isGM:false}
  const s={id:'s',active:true,navName:'  Village  ',tokens:new Map(),get name(){throw Error('GM only')}}
  const a={id:'a',uuid:'Actor.a',items:new Map(),hasCondition:()=>false,testUserPermission:user=>user===u}
  const t={id:'t',actor:a,parent:s,hidden:false,disposition:1,testUserPermission:a.testUserPermission}
  s.tokens.set(t.id,t)
  const c={id:'c',scene:s,active:true,combatants:new Map(),round:1}
  const r={id:'r',parent:c,token:t,hidden:false,defeated:false}
  c.combatants.set(r.id,r)
  const g={world:{id:'world'},user,users:new Map([[u.id,u],[user.id,user]]),socket:{connected:true},
    scenes:Object.assign(new Map([[s.id,s]]),{active:s}),combats:new Map([[c.id,c]]),
    messages:Object.assign(new Map(),{contents:[]})}
  const m=createEvents(g),music=m.api.music,events=[],places=[],hooks=new Map()
  watchScore({on:(k,f)=>hooks.set(k,f)},m.observeScore)
  const change=(key,doc,patch)=>{Object.assign(doc,patch);hooks.get('update'+key)(doc,patch)}
  const round=n=>{c.round=n;m.observeCombat(c,'update',{round:n})}
  const down=()=>change('Combatant',r,{defeated:true})
  const entry={id:'e',statistic:{},tradition:'arcane'}
  const item={type:'spell',id:'spell',uuid:'Actor.a.Item.spell',actor:a,rank:4,traits:new Set(),spellcasting:entry}
  a.items.set(item.id,item);a.items.set(entry.id,entry)
  const origin={uuid:item.uuid,actor:a.uuid,type:'spell',castRank:4,rollOptions:['origin:action:slug:cast-a-spell',
    'origin:item:type:spell','origin:item:level:4','origin:item:rank:4','origin:item:id:spell','spellcasting:tradition:arcane']}
  const p={origin,casting:{id:entry.id,tradition:'arcane'},context:{type:'spell-cast',options:[],messageMode:'public'}}
  const d={timestamp:Date.now(),id:'card',visible:true,isContentVisible:true,isRoll:false,rolls:[],author:u,whisper:[],blind:false,
    token:t,item,speaker:{actor:a.id,token:t.id,scene:s.id},flags:{pf2e:p}}
  function post(op='create',id=u.id){g.messages.set(d.id,d);m.observe(d,op,id)}
  m.sync()
  const off=music.onEvent(event=>events.push(event)),unsub=music.onScene(place=>places.push(place))
  return {m,music,events,places,g,s,c,t,r,a,u,user,p,d,post,change,round,down,off,unsub}
}
test('only explicit active navigation labels are exposed, including null on loss',()=>{
  const {g,s,places,music,change,unsub,m}=make()
  m.sync();m.syncMusic()
  assert.deepEqual(places,[])
  assert.deepEqual(music.scene(),{version:1,type:'scene',label:'Village'})
  assert.ok(Object.isFrozen(music.scene()))
  for(const navName of ['Village','Tower','Tower',null,'','   ','<b>Title</b>','a\nb','x'.repeat(129),'Forest'])
    change('Scene',s,{navName})
  assert.deepEqual(places.map(p=>p?.label??null),['Tower',null,'Forest'])
  change('User',g.user,{isActiveGM:false})
  assert.equal(places.at(-1),null)
  change('User',g.user,{isActiveGM:true})
  assert.equal(places.at(-1).label,'Forest')
  g.socket.connected=false;m.resetMusic()
  assert.equal(places.at(-1),null)
  g.socket.connected=true;m.syncMusic()
  assert.equal(places.at(-1).label,'Forest')
  unsub();change('Scene',s,{active:false})
  assert.equal(music.scene(),null)
  assert.equal(places.length,7)
})
test('a step forward, public tracker defeat and native cast each fire once',()=>{
  const {events,round,post,down,off,m}=make()
  round(2);round(2);round(1);m.sync();round(2);down();down();post();post('update');post();m.sync();down();round(2)
  assert.deepEqual(events,['round','defeat','spell'].map(type=>({version:1,type})))
  assert.ok(events.every(Object.isFrozen))
  off();round(3)
  assert.equal(events.length,3)
})
test('combat start, replacement, skips, stale callbacks, state sync and manual reveals stay silent',()=>{
  const {events,c,r,change,m,round,down}=make()
  round(0);round(1);round(5);m.observeCombat(c,'update',{round:6})
  change('Combatant',r,{hidden:true});down();change('Combatant',r,{hidden:false});down()
  c.combatants.set(r.id,{...r});down();m.resetMusic();round(6);m.syncMusic();round(6)
  assert.deepEqual(events,[])
})
for(const [i,obscure] of [
  x=>x.s.active=false,x=>x.g.scenes.delete(x.s.id),x=>x.g.user.isGM=false,x=>x.g.user.isActiveGM=false,
  x=>x.g.socket.connected=false,x=>x.r.hidden=true,x=>x.r.parent={...x.c},x=>x.t.hidden=true,x=>x.t.disposition=-2,
  x=>x.t._source={disposition:-2},x=>x.t.flags={'kars-3d-support':{ghost:true}},
  x=>x.c.combatants.set('extra',{hidden:true}),x=>x.r.group='unknown',x=>x.r.tokens=[x.t,{hidden:true}],
  x=>x.s.tokens.clear(),x=>x.g.combats.set('other',{...x.c,id:'other'}),x=>x.m.stop()
].entries())test('unsafe table suppresses all events '+i,()=>{
  const x=make();obscure(x);x.round(2);x.down();x.post();assert.deepEqual(x.events,[])
})
for(const [i,alter] of [
  x=>x.p.origin.rollOptions.splice(1),x=>x.p.origin.rollOptions.push('origin:item:type:weapon'),
  x=>x.p.origin.rollOptions.push('origin:item:level:1'),x=>x.p.origin.rollOptions.push('spellcasting:tradition:occult'),
  x=>x.d._source={whisper:['gm']},x=>x.d._source={blind:true},
  x=>x.m.api.subscribe(()=>x.d._stats={modifiedTime:9}),
  x=>x.p.origin.rollOptions=[],x=>x.p.origin.rollOptions.push('origin:item:trait:secret'),
  x=>x.p.context.options.push('secret'),x=>x.p.context.messageMode='gmroll',
  x=>x.d.whisper=['gm'],x=>x.d.blind=true,x=>x.d.isContentVisible=false,
  x=>x.p.casting.embeddedSpell={},x=>x.p.casting.id='alt',x=>x.d.item.traits.add('secret'),
  x=>x.d.speaker.token='other',x=>x.d.speaker.scene='other',x=>x.u.active=false,
  x=>x.a.testUserPermission=()=>false,x=>x.t.testUserPermission=()=>false,x=>x.a.hasCondition=()=>true,
  x=>x.a.items.clear(),x=>x.p.origin.castRank=5,x=>x.p.context.type='attack-roll',
  x=>x.post('sync'),x=>x.post('create','gm'),x=>x.m.api.subscribe(()=>x.d.blind=true)
].entries())test('private, informational or stale spell '+i,()=>{
  const x=make();alter(x);x.post();assert.deepEqual(x.events,[])
})
test('context-free native cast outside combat and revocation during dispatch',()=>{
  const x=make();x.g.combats.clear();delete x.p.context
  x.music.onEvent(()=>x.user.isActiveGM=false)
  x.music.onEvent(()=>x.events.push('leak'))
  x.post()
  assert.deepEqual(x.events,[{version:1,type:'spell'}])
})
