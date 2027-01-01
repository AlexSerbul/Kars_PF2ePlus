import {test} from 'node:test'
import assert from 'node:assert/strict'
import {turns,reduction} from '../turns.mjs'
import {actionBlocked,conflicts,baseline,diagnostics,allowAction,turnConflicts} from '../compatibility.mjs'
import {personalRolls} from '../history.mjs'
import {renderGroup,configure} from '../settings.mjs'

function fixture(n=2){
  const g={socket:{connected:true},user:{id:'gm',isGM:true,isActiveGM:true},modules:new Map(),
    settings:{settings:new Map(),get(id,key){return this.settings.has(id+'.'+key)?this.settings.get(id+'.'+key):true}}}
  const actor={uuid:'Actor.a',_stats:{modifiedTime:3},items:new Map(),isImmuneTo:()=>false,
    conditions:new Map(),system:{attributes:{immunities:[]}},isOfType:()=>true,async createEmbeddedDocuments(k,[data],options){
      assert.equal(options.keepId,true);assert.equal(data._id,'old');add(data._id,data.system.value.value)
    }}
  function add(id,n){
    const i={slug:'frightened',id,_stats:{modifiedTime:4},value:n,active:true,
      system:{},_source:{system:{value:{value:n}}},type:'condition',
      toObject(){return {_id:id,system:structuredClone(this._source.system)}}}
    actor.items.set(id,i);actor.conditions.set(id,i)
    return i
  }
  const item=add('old',n),scene={id:'s'},t={parent:scene,actor,uuid:'Scene.s.Token.t'}
  scene.tokens=[t]
  const c={id:'c',actor,flags:{pf2e:{roundOfLastTurnEnd:1}},tokens:[t],name:'Hero'}
  const b=g.combat={id:'b',started:true,scene,combatant:c,round:1,previous:{round:1,combatantId:'c'},combatants:new Map([['c',c]])}
  const writes=[],notices=[]
  g.pf2e={ConditionManager:{async updateConditionValue(id,a,value){
    const doc=a.items.get(id);assert.equal(a,actor)
    writes.push(value)
    if(!value){a.items.delete(id);a.conditions.delete(id)}
    else {doc.value=value;doc._source.system.value.value=value;doc._stats.modifiedTime++}
  }}}
  let data={actions:{}}
  const store={active:()=>g.user.isActiveGM&&g.socket.connected,current:()=>data,
    async commit(transform){data=structuredClone(transform(data));store.during?.()}}
  const bind=()=>turns(g,k=>notices.push(k),store)
  const service=bind(),start=()=>service.start(c,b,'gm'),end=()=>service.end(c,b,'gm')
  const undo=()=>service.api.undo(JSON.stringify(['b','c']),1)
  const ext=(id,key,v)=>{g.modules.set(id,{active:true,version:'1.4.13'});g.settings.settings.set(id+'.'+key,v)}
  return {g,c,b,t,ext,scene,add,item,actor,start,end,undo,service,bind,store,writes,notices}
}
test('single active GM change and undo across duplicates, reload, rewind and manual edits',async()=>{
  for(const n of [1,2,3]){
    const x=fixture(n)
    x.start()
    await Promise.all([x.end(),x.end()])
    assert.deepEqual(x.writes,[n-1])
    const again=x.bind()
    again.start(x.c,x.b,'gm');await again.end(x.c,x.b,'gm')
    assert.deepEqual(x.writes,[n-1])
    assert.equal(again.api.list().length,1)
    assert.deepEqual(await Promise.all([x.undo(),x.undo()]),[true,false])
    assert.equal(x.actor.items.get('old').value,n)
    assert.equal(x.service.api.list().length,0)
  }
  const x=fixture();x.start();await x.end();x.item._stats.modifiedTime++
  assert.equal(await x.undo(),false)
  const y=fixture(1);y.start();await y.end();y.add('new',1)
  assert.equal(await y.undo(),false)
})
test('locked, aura, fear immunity, secondary source, ambiguous, competing or changed records skip',async()=>{
  for(const change of [x=>x.item.isLocked=true,x=>x.item.inMemoryOnly=true,x=>x.item.flags={pf2e:{grantedBy:{id:'grant'}}},
    x=>x.actor.isImmuneTo=()=>true,x=>x.actor.system.attributes.immunities.push({type:'fear-effects'}),
    x=>x.actor.items.set('other',{type:'effect',slug:'effect-bogeyman-breath'}),
    x=>x.actor.items.set('feat',{type:'feat',slug:'antagonize'}),
    x=>x.actor.items.set('armor',{type:'armor',isEquipped:true,system:{runes:{property:['greaterDread']}}}),
    x=>x.scene.tokens.push({actor:{isOfType:()=>true,items:new Map(),auras:new Map([['a',{slug:'aura-of-despair'}]])}}),
    x=>x.add('new',2),x=>x.c.defeated=true,x=>x.b.previous.combatantId='other',
    x=>x.g.user.isActiveGM=false,x=>x.g.socket.connected=false,x=>x.item._stats.modifiedTime++,
    x=>x.ext('pf2e-automations','decreaseFrightened',true),
    x=>x.ext('xdy-pf2e-workbench','decreaseFrightenedConditionEachTurn',true),
    x=>x.ext('kars-pf2e-plus','reduceFrightened',false),
    x=>x.store.during=()=>x.item._stats.modifiedTime++]){
    const x=fixture()
    x.start();change(x);await x.end()
    assert.equal(x.writes.length,0,String(change));assert.equal(await x.undo(),false)
  }
})
test('specific reductions replace the standard amount once, no double-dipping',async()=>{
  const x=fixture(3)
  for(const slug of ['calm-and-centered','dwarven-doughtiness']){
    x.actor.items.set(slug,{type:'feat',slug})
    assert.equal(reduction(x.actor,[x.actor]).after,1)
  }
  x.start();await x.end()
  assert.deepEqual(x.writes,[1])
})
test('GM overlap warning with named groups and reload guard, client receives no custom data',()=>{
  const x=fixture(),id='pf2e-automations',groups={a:{name:'Demoralize',isActive:true},b:{name:'Antagonize',isActive:true}}
  const log=[]
  globalThis.ui={notifications:{warn:m=>log.push(m)}}
  x.g.i18n={localize:k=>k}
  assert.ok(allowAction(x.g,'demoralize'))
  x.ext(id,'rulesV3',groups)
  baseline(x.g)
  assert.equal(allowAction(x.g,'demoralize'),false)
  assert.match(log[0],/Demoralize, Antagonize/)
  assert.equal(allowAction(x.g,'scare-to-death'),true)
  assert.equal(turnConflicts(x.g).length,1)
  x.ext(id,'decreaseFrightened',false);assert.equal(turnConflicts(x.g).length,1)
  baseline(x.g);assert.deepEqual(turnConflicts(x.g),[])
  x.g.user.isGM=false
  assert.deepEqual(diagnostics(x.g),[])
  assert.equal(allowAction(x.g,'demoralize'),false)
  assert.equal(log.at(-1),'KPP.conflictPlayer')
  groups.a.isActive=groups.b.isActive=false
  assert.deepEqual(conflicts(x.g,'demoralize'),['reloadRules'])
  baseline(x.g)
  assert.deepEqual(conflicts(x.g,'demoralize'),[])
  groups.custom={name:'Custom',isActive:true,handlerRules:[{predicate:['action:demoralize']}]}
  assert.deepEqual(conflicts(x.g,'demoralize'),['rulesV3'])
  assert.ok(groups.custom.isActive)
})

test('a known conflict is an immediate veto on redraw, an old pass never bypasses a new rule',()=>{
  const x=fixture(),id='pf2e-automations',rules={trip:{name:'Trip',isActive:true}}
  x.ext(id,'rulesV3',rules)
  baseline(x.g)
  let reads=0
  const get=x.g.settings.get.bind(x.g.settings)
  x.g.settings.get=(m,k)=>{reads++;return get(m,k)}
  for(let i=0;i<100;i++)assert.ok(actionBlocked(x.g,'trip'))
  assert.equal(reads,0)
  rules.trip.isActive=false
  assert.ok(actionBlocked(x.g,'trip'))
  assert.deepEqual(conflicts(x.g,'trip'),['reloadRules'])
  baseline(x.g)
  assert.equal(actionBlocked(x.g,'trip'),false)
  rules.custom={name:'New rule',isActive:true,handlerRules:[{predicate:['action:trip']}]}
  assert.ok(actionBlocked(x.g,'trip'))
  rules.custom.handlerRules={}
  assert.ok(actionBlocked(x.g,'trip'))
  rules.custom.handlerRules=[]
  assert.equal(actionBlocked(x.g,'trip'),false)
})

test('registered world menus, per-device controls and escaped turn rows',()=>{
  const {g}=fixture(),menus={},registered={}
  globalThis.game=g
  globalThis.foundry={applications:{api:{DialogV2:class{}}}}
  g.i18n={localize:k=>k}
  g.settings.register=(id,k,v)=>registered[k]=v
  g.settings.registerMenu=(id,k,v)=>menus[k]=v
  configure(g,{list:()=>[]})
  assert.equal(menus.personal.restricted,false)
  assert.equal(menus.encounter.restricted,true)
  assert.equal(menus.overlaps.restricted,true)
  assert.equal(registered.reduceFrightened.scope,'world')
  assert.equal(registered.attackFacing.scope,'client')
  const portraits=registered.actorPortraits
  assert.equal(portraits.type,Boolean)
  assert.equal(portraits.scope,'world')
  assert.equal(portraits.restricted,true)
  assert.equal(portraits.config,true)
  assert.equal(portraits.default,false)
  const html=renderGroup(g,'encounter',[{id:'secret',round:1,name:'<img src=x>',from:2,to:1}])
  assert.match(html,/data-undo="0"/)
  assert.doesNotMatch(html,/secret|<img/)
  g.user.isGM=false
  assert.throws(()=>renderGroup(g,'encounter'))
  assert.throws(()=>renderGroup(g,'overlaps'))
  assert.doesNotMatch(renderGroup(g,'personal'),/turnNotices|reduceFrightened/)
})
test('personal history reads only own kept public checks and never returns raw context or private data',()=>{
  const {g}=fixture()
  const base={id:'a',author:g.user,isCheckRoll:true,visible:true,isContentVisible:true,blind:false,whisper:[],
    flags:{pf2e:{context:{type:'attack-roll',messageMode:'public',target:{name:'secret'},dc:27}}},
    rolls:[{options:{rollerId:g.user.id,type:'attack-roll'},naturalResult:15,total:20}]}
  const docs=[base]
  for(const change of [x=>x.blind=true,x=>x.author={id:'other'},x=>x.whisper=['gm'],x=>x.isContentVisible=false,
     x=>x.flags.pf2e.context.options=['secret'],x=>x.rolls[0].options.rollerId='other',x=>x.visible=false]){
    const doc=structuredClone(base);doc.id=String(docs.length);change(doc);docs.push(doc)
  }
  g.messages=new Map(docs.map(d=>[d.id,d]));g.messages.contents=docs
  const events={get:id=>g.messages.get(id)}
  assert.deepEqual(personalRolls(g,events),[{kind:'attackRoll',n:15,total:20,reroll:false}])
  g.settings.settings.set('kars-pf2e-plus.rollTotals',false)
  assert.deepEqual(personalRolls(g,events),[{kind:'attackRoll',n:15,reroll:false}])
  g.messages.delete('a')
  assert.deepEqual(personalRolls(g,events),[])
})

test('only the original GM profile can retire the last private combat receipt',async()=>{
  const {createVault}=await import('../vault.mjs')
  const map=new Map(),published=[]
  globalThis.localStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}
  globalThis.foundry={utils:{randomID:()=>String(published.length+1).padStart(16,'0')}}
  const g={world:{id:'test'},user:{isGM:true,isActiveGM:true,id:'one'},socket:{connected:true},
    settings:{get:()=>published.at(-1)??'',register(){},async set(id,key,v){published.push(v)}}}
  const vault=()=>createVault(g,()=>{},null,'turnGeneration',true)
  const a=vault(),empty=data=>({...data,actions:{}})
  await a.commit(data=>({...data,actions:{private:{target:'sensitive'}}}))
  assert.equal(map.size,1);assert.doesNotMatch(JSON.stringify(published),/sensitive/)
  g.user.id='two'
  const prev=globalThis.ui
  try{
    globalThis.ui={notifications:{warn(){}}}
    await assert.rejects(vault().commit(empty))
    assert.equal(published.length,1);assert.equal(map.size,1)
  }finally{globalThis.ui=prev}
  g.user.id='one'
  await a.commit(empty)
  assert.equal(published.at(-1),'');assert.equal(map.size,0)
  g.user.id='two'
  assert.deepEqual(vault().current().actions,{})
})

test('Ghost excludes the combatant and its aura, preserving normal hidden combatants and undo',async()=>{
  const flags={'kars-3d-support':{ghost:true}}
  const x=fixture()
  x.start();x.t.hidden=true;x.t.flags=flags;await x.end()
  assert.deepEqual(x.writes,[])
  assert.deepEqual(x.notices,[])
  const y=fixture()
  y.t.hidden=true
  y.scene.tokens.push({hidden:true,flags,actor:{isOfType:()=>true,items:new Map(),auras:new Map([['a',{slug:'aura-of-despair'}]])}})
  y.start();await y.end()
  assert.deepEqual(y.writes,[1])
  y.t.flags=flags
  assert.equal(await y.undo(),false)
  y.t.flags={}
  assert.equal(await y.undo(),true)
  const z=fixture()
  z.store.during=()=>{z.t.flags=flags}
  z.start();await z.end()
  assert.deepEqual(z.writes,[])
})

test('Ghost suspends only PF2e callbacks on that combatant and releases them on restore',async()=>{
  const {guardTurns}=await import('../ghost.mjs')
  const log=[]
  class Turn {
    constructor(token){this.token=token;this.tokens=[token]}
    async onStartTurn(){log.push([this.token.id,'start'])}
    async onEndTurn({round}){log.push([this.token.id,round])}
  }
  const a={id:'a',flags:{'kars-3d-support':{ghost:true}}},b={id:'b',hidden:true}
  const x=new Turn(a),y=new Turn(b)
  const combatants=[x,y]
  const handlers={}
  guardTurns({combats:[{combatants}]},{on:(name,fn)=>handlers[name]=fn})
  await x.onStartTurn();await y.onStartTurn()
  await x.onEndTurn({round:1});await y.onEndTurn({round:1})
  assert.deepEqual(log,[['b','start'],['b',1]])
  a.flags={}
  handlers.updateToken(a,{flags:{'kars-3d-support':{ghost:{}}}})
  assert.equal(x.onStartTurn,Turn.prototype.onStartTurn)
  await x.onStartTurn();await x.onEndTurn({round:2})
  assert.deepEqual(log.slice(-2),[['a','start'],['a',2]])
  a.flags={'kars-3d-support':{ghost:true}}
  handlers.updateToken(a,{flags:a.flags})
  const z=new Turn(a)
  handlers.createCombatant(z)
  await z.onStartTurn();await x.onStartTurn()
  assert.equal(log.length,4)
  const external=x.onStartTurn=()=>true
  a.flags={}
  handlers.updateToken(a,{flags:{'kars-3d-support':{'-=ghost':null}}})
  assert.equal(x.onStartTurn,external)
})

test('Ghost cancels the native participant reminder before replication only for its exact speaker',async t=>{
  const {guardTurns}=await import('../ghost.mjs')
  globalThis.CONST={CHAT_MESSAGE_STYLES:{OTHER:0}}
  t.after(()=>delete globalThis.CONST)
  const doc={flags:{'kars-3d-support':{ghost:true}}}
  const g={user:{isGM:true},scenes:new Map([['s',{tokens:new Map([['a',doc],['b',{}]])}]])}
  const handlers={}
  guardTurns(g,{on:(k,v)=>handlers[k]=v})
  const check=handlers.preCreateChatMessage
  const card={style:0,speaker:{scene:'s',token:'a'},content:'<div class="participant-conditions">...'}
  assert.equal(check(card),false)
  for (const change of [{speaker:{scene:'s',token:'b'}},{speaker:{scene:'s2',token:'a'}},
    {content:'A normal message'},{isRoll:true},{style:2}])assert.equal(check({...card,...change}),undefined)
  doc.flags={}
  assert.equal(check(card),undefined)
})
