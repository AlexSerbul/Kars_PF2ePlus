import {test} from 'node:test'
import assert from 'node:assert/strict'
import {saveNotes,canReviewSpell} from '../saves.mjs'

function fixture(){
  const scene={id:'home'},tokens=new Map(),messages=new Map()
  Object.defineProperty(messages,'contents',{get(){return [...messages.values()]}})
  globalThis.canvas={ready:true,scene,tokens}
  globalThis.CONST={TOKEN_DISPOSITIONS:{SECRET:-2}}
  const g={messages,world:{id:'world'},user:{id:'me'},modules:new Map(),socket:{connected:true},
    pf2e:{settings:{metagame:{results:true}}},settings:{get:()=>true,settings:new Map()}}
  const api={adapter:{identifiable:()=>true}},notes=saveNotes(g,api)
  function token(id){
    const t={id,isVisible:true,isOwner:true,document:{parent:scene,uuid:'Scene.home.Token.'+id},
      actor:{id,isOwner:true,uuid:'Actor.'+id,isOfType:()=>true}}
    tokens.set(id,t);t.document.object=t
    return t
  }
  const source=token('caster'),a=token('a'),b=token('b')
  const ref=t=>({actor:t.actor.uuid,token:t.document.uuid})
  function put(id,t,c,r){
    const d={id,timestamp:r?20:10,visible:true,isContentVisible:true,blind:false,whisper:[],author:{id:r?'me':'caster'},
      token:t.document,speaker:{scene:scene.id,token:t.id,actor:t.actor.id},flags:{pf2e:{context:c,origin:{
        type:'spell',actor:source.actor.uuid,uuid:'Actor.caster.Item.spell',castRank:3,
        variant:null,rollOptions:r?[]:['origin:action:slug:cast-a-spell']}}},
      ...r?{isRoll:true,isCheckRoll:true,rolls:[r]}:{}}
    messages.set(id,d)
    return d
  }
  const cast=id=>put(id,source,{type:'spell-cast',messageMode:'public'})
  const x=cast('first'),y=cast('second')
  const roll=(id,t,reroll=false)=>put(id,t,{type:'saving-throw',isReroll:reroll,actor:t.actor.id,token:t.id,
    messageMode:'public',domains:['saving-throw','reflex'],dc:{value:18},outcome:'success',origin:ref(source),target:ref(t)},
    {_evaluated:true,total:20,options:{type:'saving-throw',rollerId:'me',degreeOfSuccess:2}})
  const d=roll('a1',a),read=(c=x)=>notes.entries(c,'reflex'),change=(v,c=x)=>notes.toggle(c,'reflex',v)
  return {notes,x,y,a,b,g,api,read,change,d,roll,source,c:d.flags.pf2e.context,o:d.flags.pf2e.origin}
}
test('two identical casts and out-of-order saves stay independent until explicit local confirmation',()=>{
  const {g,x,y,a,b,read,roll,change,notes}=fixture()
  const other=roll('b1',b),second=roll('a2',a)
  const before=[...g.messages.keys()]
  const list=read(),another=read(y)
  assert.equal(list.length,3)
  assert.ok(list.every(r=>!r.linked))
  assert.equal(change(list[1]),true)
  assert.equal(change(list[1]),false)
  assert.equal(change(another[1],y),false)
  assert.equal(change(another[0],y),true)
  assert.equal(change(list[2]),true)
  assert.deepEqual(read().map(r=>[r.d.id,r.linked]),[[other.id,true],['a1',true]])
  assert.deepEqual(read(y).map(r=>r.d.id),[second.id])
  assert.equal(change(read()[0]),true)
  assert.equal(read(y).length,2)
  notes.clear()
  assert.equal(read(x).some(r=>r.linked),false)
  assert.deepEqual([...g.messages.keys()],before)
})
test('replacement never inherits a bookmark, stale screens cannot change a new result',()=>{
  const {g,d,roll,a,read,change}=fixture()
  assert.ok(change(read()[0]))
  const stale=read()[0]
  g.messages.delete(d.id)
  const fresh=roll('replacement',a,true)
  assert.equal(change(stale),false)
  assert.deepEqual(read().map(r=>[r.d.id,r.linked,r.reroll]),[[fresh.id,false,true]])
  assert.ok(change(read()[0]))
})
test('no linking unknown, inaccessible, private or conflicting results, even after opening',()=>{
  for(const block of [
    z=>z.g.user.id='other',z=>z.d.author.id='other',z=>z.d.visible=false,
    z=>z.c.messageMode='blind',z=>z.x.blind=true,z=>z.d.whisper=['me'],z=>z.c.secret=true,
    z=>z.c.options=['secret'],z=>z.c.target.token='other',z=>z.c.origin.actor='other',
    z=>z.o.uuid='other',z=>z.o.castRank=4,z=>z.o.variant={overlays:['other']},
    z=>z.o.messageId='second',z=>z.d.timestamp=9,z=>z.x.flags.pf2e.origin.rollOptions=[],
    z=>z.c.domains.push('will'),z=>z.c.outcome='criticalSuccess',z=>z.d.rolls[0].options.rollerId='other',
    z=>z.a.actor.isOwner=false,z=>z.d.speaker.scene='other',z=>z.source.isVisible=false,
    z=>z.source.document.disposition=-2,z=>z.api.adapter.identifiable=()=>false,
    z=>z.g.pf2e.settings.metagame.results=false,z=>z.g.settings.get=()=>false,z=>z.g.socket.connected=false,
    z=>z.g.modules.set('pf2e-toolbelt',{active:true}),z=>z.x.flags.pf2e.context.messageMode='gm'
  ]){
    const z=fixture(),row=z.read()[0]
    assert.ok(canReviewSpell(z.g,z.x))
    block(z)
    assert.deepEqual(z.read(),[],String(block))
    assert.equal(z.change(row),false)
  }
})

test('changed document versions retire a link without assigning a different result',()=>{
  for(const key of ['d','x']){
    const z=fixture()
    assert.ok(z.change(z.read()[0]))
    const old=z.read()[0]
    z[key]._stats={modifiedTime:25}
    assert.equal(z.change(old),false)
    assert.equal(z.read()[0].linked,false)
    assert.ok(z.change(z.read()[0]))
  }
})
test('a known explicit cast identity wins, and linked results survive the local scan window',()=>{
  const z=fixture()
  z.o.messageId=z.x.id
  assert.deepEqual(z.read(z.y),[])
  assert.ok(z.change(z.read()[0]))
  for(let i=0;i<205;i++)z.g.messages.set('other'+i,{id:'other'+i})
  assert.equal(z.read()[0].linked,true)
  z.g.messages.delete(z.x.id)
  assert.deepEqual(z.read(),[])
})
