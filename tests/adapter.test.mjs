import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {adapter as a} from '../adapter.mjs'

const makeGame = (generation, version, id = 'pf2e') => ({release:{generation}, system:{id,version}})
test('manifest and runtime accept v14 patches and PF2e 8+ only', () => {
  const manifest = JSON.parse(readFileSync(new URL('../module.json', import.meta.url)))
  assert.deepEqual(manifest.compatibility, {minimum:'14', maximum:'14', verified:'14.371'})
  assert.deepEqual(manifest.relationships.systems[0].compatibility, {minimum:'8',verified:'8.7.2'})
  for (const version of ['8','8.0.0','8.7.2','8.99.1','9.1.0','10.2']) assert.ok(a.supported(makeGame(14,version)))
  for (const core of ['14.1','14.371','14.999']) assert.ok(a.supported({version:core,system:{id:'pf2e',version:'8.7.2'}}))
  for (const game of [makeGame(13,'8'),makeGame(15,'8'),makeGame(14,'7.9'),makeGame(14,'9','other'),makeGame(14,'unknown'),{}]) assert.equal(a.supported(game),false)
})

function token(id='a') {
  return {id,isOwner:true,document:{width:1,parent:{},getFlag:()=>null},actor:{
    type:'character',isOfType: (...types)=>types.includes('creature')||types.includes('character'),
    hasCondition:s=>s==='hidden',getReach:({action})=>action==='attack'?10:5,
    items:[{slug:'reactive-strike'}],canAttack:true,canAct:true,alliance:'party',
    isEnemyOf:other=>other.alliance!=='party',isAllyOf:other=>other.alliance==='party',
    itemTypes:{condition:[{system:{},active:true},{system:{},isExpired:true}],effect:[{system:{unidentified:true}}]},
    system:{movement:{speeds:{land:{value:25},fly:{value:35}}},attributes:{hp:{value:10,max:20},ac:{modifiers:[{slug:'cover',enabled:true}]}}}
  }}
}

test('native statistics, alliances, concealment, statuses and reaction eligibility', ctx => {
  const t=token(),u=token('b')
  assert.ok(a.mobile(t)&&a.creature(t)&&a.character(t)&&!a.mobile(null))
  assert.equal(a.speed(null,'fly'),0)
  assert.equal(a.speed(t,'stride'),25)
  assert.equal(a.speed(t,'fly'),35)
  assert.equal(a.hp(t).value,10)
  assert.equal(a.cover(t).slug,'cover')
  assert.equal(a.state(t,true),'Hidden')
  assert.equal(a.unknown(t),false)
  t.actor.hasCondition=s=>s==='undetected'
  assert.ok(a.unknown(t))
  assert.equal(a.state(t,true),'Undetected')
  assert.ok(a.ally(t,u))
  u.actor.alliance='opposition'
  assert.ok(a.enemy(t,u))
  globalThis.canvas={ready:true,scene:t.document.parent}
  t.document.parent.id='here'
  globalThis.game={combat:{started:true,active:true,scene:t.document.parent}}
  ctx.after(()=>{delete globalThis.canvas;delete globalThis.game})
  assert.ok(a.reactive(t))
  t.actor.canAttack=false
  assert.ok(!a.reactive(t))
  assert.equal(a.icons(t,'condition').length,1)
  assert.equal(a.icons(t,'effect').length,0)
  t.actor.itemTypes.effect[0].system = {tokenIcon:{show:false}}
  assert.equal(a.icons(t,'effect').length,1)
  t.isOwner=false
  assert.deepEqual(a.icons(t,'effect'),[])
})

test('movement policy, action debit, reaction and turn recovery are pure', () => {
  assert.equal(a.limit('step',5),0)
  assert.equal(a.limit('step',10),5)
  assert.equal(a.limit('stride',25),25)
  assert.equal(a.limit('fly',25,35),35)
  assert.deepEqual([a.rate('fly',true,false),a.rate('fly',false,true),a.rate('stride',true,false)],[2,0.5,1])
  assert.ok(!a.repeatable('step')&&!a.provokes('step')&&!a.provokes('stride'))
  const fresh=a.budget(null,'1')
  const spent=a.changeBudget(fresh,-1,true)
  assert.deepEqual(spent,{turn:'1',actions:2,reaction:false})
  assert.equal(a.budget(spent,'1'),spent)
  assert.deepEqual(a.budget(spent,'2'),{...fresh,turn:'2'})
  assert.equal(a.changeBudget(fresh,1).actions,3)
})

test('reaction checks follow the live encounter and stop on end, deletion and scene changes', t => {
  const guard = token()
  const scene = guard.document.parent = {id:'here'}
  const away = {id:'elsewhere'}
  const game = globalThis.game = {}
  const canvas = globalThis.canvas = {ready:true, scene}
  t.after(() => {delete globalThis.game; delete globalThis.canvas})
  const battle = {active:true, started:true, isActive:true, scene, turns:[{sceneId:scene.id}]}
  const check = expected => {
    assert.equal(a.reactive(guard),expected)
    assert.equal(a.provokes('stride'),expected)
    assert.equal(a.provokes('fly'),expected)
    assert.equal(a.provokes('step'),false)
    assert.equal(a.reach(guard),10)
  }
  check(false)
  for(const change of [{started:false},{active:false},{isActive:false},{scene:away},
    {scene:null,turns:[]},{scene:null,turns:[{sceneId:away.id}]},
    {scene:null,_source:{scene:away.id}}]){
    game.combat=battle
    check(true)
    game.combat={...battle,...change}
    check(false)
  }
  game.combat={...battle,scene:null}
  check(true)
  canvas.scene=away
  check(false)
  canvas.scene=scene
  canvas.ready=false
  check(false)
  canvas.ready=true
  check(true)
  guard.document.parent=away
  assert.equal(a.reactive(guard),false)
  guard.document.parent=scene
  game.combat=null
  check(false)
})

test('delegates native eligibility with tolerance once and restores only owned overrides', () => {
  const t=token(),u=token('u')
  const original=function(other,ctx){assert.equal(this,t);return ctx.reach===10.25}
  Object.assign(t,{canFlank:original,isFlanking:()=>false,distanceTo:()=>12,onOppositeSides:()=>false})
  const deps={body:x=>x,allowed:x=>!x.hidden,clear:()=>true,center:x=>x,distance:()=>10,flankGeometry:()=>true,tolerance:()=>.25,id:'test'}
  const restore=a.attach(t,deps)
  assert.equal(restore,a.attach(t,deps))
  assert.ok(a.canFlank(t,u))
  assert.equal(t.distanceTo(u),10)
  assert.ok(t.onOppositeSides(t,u,u))
  u.document.width=.5
  assert.equal(t.distanceTo(u),12)
  assert.equal(t.onOppositeSides(t,u,u),false)
  u.document.getFlag=()=>({a:true})
  assert.ok(a.flanking(t,u))
  u.hidden=true
  assert.ok(!a.flanking(t,u)&&!a.canFlank(t,u))
  const external=t.distanceTo=()=>30
  restore();restore()
  assert.equal(t.canFlank,original)
  assert.equal(t.distanceTo,external)
})

test('whole feet only while attached, exact half up, including delegated tiny measurements',()=>{
  const t=token(),u=token('u')
  let raw=13.2
  const native=t.distanceTo=()=>13.7
  const detach=a.attach(t,{body:x=>x,distance:()=>raw})
  for(const [feet,expected] of [[13.2,13],[13.49999999,13],[13.499999999999998,14],[13.5,14],[13.7,14],[14,14],[30.499,30],[30.5,31],[Infinity,Infinity],[-1,-1],[NaN,NaN],[null,null]]){
    raw=feet
    assert.equal(t.distanceTo(u),expected)
  }
  for(let i=0;i<360;i++){
    const r=i*Math.PI/180
    raw=Math.hypot(13.5*Math.sin(r),13.5*Math.cos(r))
    assert.equal(t.distanceTo(u),14)
  }
  const scene=t.document.parent=u.document.parent={}
  globalThis.canvas={ready:false,scene:null}
  try {
    assert.equal(t.distanceTo(u),13.7)
    globalThis.canvas={ready:true,scene:{}}
    assert.equal(t.distanceTo(u),13.7)
    globalThis.canvas.scene=scene
    assert.equal(t.distanceTo(u),14)
  } finally { delete globalThis.canvas }
  u.document.width=.5
  assert.equal(t.distanceTo(u),14)
  assert.equal(t.distanceTo({x:0,y:0}),13.7)
  detach()
  assert.equal(t.distanceTo,native)
  assert.equal(t.distanceTo(u),13.7)
})

test('native HP delegation and guarded template fields', async () => {
  const calls=[],t=token()
  globalThis.game={...makeGame(14,'8.7.2'),users:[{id:'owner'},{id:'other'}]}
  globalThis.ChatMessage={create:async x=>calls.push(x)}
  t.actor.testUserPermission=u=>u.id==='owner'
  t.actor.applyDamage=async x=>calls.push(x)
  t.actor.update=async x=>calls.push(x)
  await a.editHP(t,-3,true)
  await a.editHP(t,2,false)
  t.isOwner=false
  await a.editHP(t,-4,true)
  assert.deepEqual(calls,[{token:t,damage:3,final:true},{'system.attributes.hp.value':12},{content:'HP 10 → 12',whisper:['owner']}])
  const msg={visible:true,isContentVisible:true,item:{system:{area:{type:'burst',value:20},range:{value:'500 feet'}},actor:{id:'c'}}}
  assert.deepEqual(a.template(msg),{kind:'burst',size:20,range:500,actorId:'c'})
  msg.isContentVisible=false
  assert.equal(a.template(msg),null)
})

test('Ghost excludes only this placement, including live overrides and stale reaction checks',()=>{
  const t=token(),u=token('u')
  const scene=t.document.parent=u.document.parent={id:'s'}
  Object.assign(t,{canFlank:()=>true,isFlanking:()=>true,distanceTo:()=>12,onOppositeSides:()=>true})
  const deps={body:x=>x,allowed:()=>true,clear:()=>true,center:x=>x,distance:()=>5,flankGeometry:()=>true,tolerance:()=>0,id:'test'}
  const detach=a.attach(t,deps)
  globalThis.canvas={ready:true,scene}
  globalThis.game={combat:{started:true,active:true,scene}}
  try {
    const sameActor={...u,actor:t.actor}
    assert.equal(a.reactive(t),true)
    for (const target of [t,u]) {
      target.document.flags={'kars-3d-support':{ghost:true}}
      target.document.hidden=true
      assert.equal(a.reactive(target),false)
      assert.equal(a.mobile(target),false)
      assert.equal(a.canAct(target),false)
      assert.equal(a.reach(target),0)
      assert.equal(a.canAttack(target),false)
      assert.equal(a.canFlank(t,u),false)
      assert.equal(a.flanking(t,u),false)
      assert.equal(t.distanceTo(u),Infinity)
      assert.equal(t.onOppositeSides(t,u,u),false)
      if(target===t) assert.equal(a.mobile(sameActor),true)
      target.document.flags={}
      assert.equal(a.mobile(target),true)
      target.document.hidden=false
      assert.equal(t.distanceTo(u),5)
    }
  } finally {detach();delete globalThis.canvas;delete globalThis.game}
})

test('Ghost blocks permissions, detection, cover and targeting even while a client still sees the old native state', async()=>{
  const {answer,access}=await import('../access.mjs')
  const {currentPair}=await import('../detection.mjs')
  const {tokenAt,placement}=await import('../fear-native.mjs')
  const {requestCover}=await import('../cover.mjs')
  const t=token(),u=token('u')
  const docs=[t,u].map(x=>{
    x.isVisible=true
    x.actor.testUserPermission=()=>true
    return Object.assign(x.document,{id:x.id,uuid:'Token.'+x.id,actor:x.actor})
  })
  const scene={id:'s',active:true,tokens:new Map(docs.map(d=>[d.id,d]))}
  for(const d of docs)d.parent=scene
  const board={ready:true,scene,tokens:new Map([[t.id,t],[u.id,u]])}
  const user={id:'owner',active:true}
  const provider={version:1,visible:true,cover(){throw Error('geometry called')}}
  const g={user,users:new Map([[user.id,user]]),scenes:new Map([[scene.id,scene]]),
    modules:new Map([['kars-3d-support',{active:true,api:provider}]])}
  const packet={type:'ask',nonce:'1234567890abcdef',generation:'test',observer:t.id,subjects:[u.id],scene:scene.id}
  const store={active:()=>true,head:()=>packet.generation,current:()=>({pairs:{}})}
  const mask=access(g,{head:()=>null},()=>provider)
  assert.equal(answer(g,store,packet,user.id).bits,'1')
  assert.ok(currentPair(board,t,u))
  globalThis.canvas=board;globalThis.game=g
  try {
    for(const x of [u,t]){
      x.document.flags={'kars-3d-support':{ghost:true}}
      assert.equal(currentPair(board,t,u),false)
      assert.equal(mask.permission(t,u),'0')
      assert.equal(answer(g,store,packet,user.id)?.bits,x===u?'0':undefined)
      assert.throws(()=>tokenAt(board,placement(x)))
      assert.equal(requestCover(provider,t,u),null)
      x.document.flags={}
      assert.equal(mask.permission(t,u),'1')
      assert.equal(tokenAt(board,placement(x)),x)
    }
  } finally {delete globalThis.canvas;delete globalThis.game}
})
