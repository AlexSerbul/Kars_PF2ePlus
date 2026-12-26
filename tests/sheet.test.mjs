import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bindAreas,dimensions,rowSpell,startArea} from '../sheet.mjs'

function fixture() {
  const actor={documentName:'Actor',isOwner:true}, scene={}
  const spell={id:'s',documentName:'Item',actor,isOwner:true,isOfType:k=>k==='spell',
    baseRank:3,rank:3,system:{area:{type:'burst',value:20},range:{value:'500 feet'}},
    loadVariant:({castRank,entryId})=>{
      assert.equal(entryId,'book')
      if (castRank===5) return {system:{area:{type:'burst',value:30}},range:{max:750}}
      return null
    }}
  const book=new Map([['s',spell]])
  const slot={id:'s',expended:false}
  book.entry={isPrepared:true,system:{slots:{slot3:{prepared:[slot]}}}}
  actor.items=book
  actor.spellcasting={collections:new Map([['book',book]])}
  const row={entryId:'book',itemId:'s',castRank:'3',slotId:'0'}
  const t={isOwner:true,actor,id:'A',document:{parent:scene}}
  t.document.object=t
  const other={...t,id:'B',document:{parent:scene}}
  other.document.object=other
  const tokens={controlled:[t],placeables:[t,other],get:id=>tokens.placeables.find(x=>x.id===id)}
  globalThis.game={user:{id:'me'},socket:{connected:true},messages:new Map()}
  globalThis.canvas={ready:true,scene,tokens,dimensions:{size:100}}
  const app={actor,token:t.document,isEditable:true}
  globalThis.ui={windows:{42:app}}
  const calls=[]
  const api={playing:true,beginArea(token,spec,validate){
    if(!validate()) return false
    calls.push({token,spec,validate})
    return true
  }}
  let handle
  const doc={addEventListener(event,listener,capture){
    assert.equal(event,'click'); assert.ok(capture); assert.ok(!handle); handle=listener
  }}
  bindAreas(doc,api);bindAreas(doc,api)
  const click=(inline=null,mid=null,extra={})=>{
    const target={dataset:inline??{},closest(s){
      if(s.startsWith('.item-summary'))return inline?null:this
      if(s.startsWith('a.effect-area'))return inline?this:null
      if(s.startsWith('.spell-list'))return {dataset:row}
      if(s==='.app.sheet' && !mid)return {dataset:{appid:42}}
      if(s==='[data-message-id]'&&mid)return {dataset:{messageId:mid}}
      return null
    }}
    let prevented=0,stopped=0
    handle({target,button:0,preventDefault(){prevented++},stopImmediatePropagation(){stopped++},...extra})
    assert.equal(prevented,stopped)
    return stopped
  }
  return {actor,scene,spell,slot,book,row,t,other,tokens,app,calls,api,click}
}

test('summary uses live prepared row, heightening, entry and variant without spending or posting',()=>{
  const {actor,spell,book,row,click,calls,slot}=fixture()
  assert.equal(click(),1)
  assert.equal(calls.length,1)
  assert.deepEqual(calls[0].spec,{kind:'burst',size:20,range:500})
  assert.equal(game.messages.size,0)
  assert.equal(slot.expended,false)
  slot.id='replaced'
  assert.equal(calls[0].validate(),false)
  assert.equal(click(),0)
  book.entry.isPrepared=false
  row.castRank='5'
  assert.equal(click(),1)
  assert.deepEqual(calls[1].spec,{kind:'burst',size:30,range:750})
  for (const castRank of ['NaN',0,2,3.5,11])assert.equal(rowSpell(actor,{...row,castRank}),null)
  spell.hasVariants=true
  assert.equal(click(),0)
  spell.hasVariants=false
  spell.system.traits={value:['aura']}
  assert.equal(click(),0)
  assert.equal(calls[1].validate(),false)
})

test('a specific placed caster wins over selection, linked ambiguity requires selection',()=>{
  const {actor,t,other,tokens,click,calls,app}=fixture()
  tokens.controlled=[other]
  assert.equal(click(),1)
  assert.equal(calls[0].token,t)
  app.token=null
  assert.equal(click(),1)
  assert.equal(calls[1].token,other)
  tokens.controlled=[t,other]
  assert.equal(click(),0)
  tokens.controlled=[]
  assert.equal(click(),0)
  tokens.placeables=[t]
  assert.equal(click(),1)
  actor.isOwner=false
  assert.equal(click(),0)
  assert.equal(calls[2].validate(),false)
})

test('commit validates source, identity, role, scene, connection and data after preview',()=>{
  for (const change of [
    f=>f.t.isOwner=false,f=>f.t.actor={...f.actor},f=>f.t.document.parent={},
    f=>f.tokens.placeables=[f.other],f=>f.api.playing=false,()=>game.user.id='second',
    ()=>game.socket.connected=false,()=>canvas.ready=false,()=>canvas.scene={},
    f=>f.book.delete('s'),f=>f.spell.system.area.value=5,
    f=>f.spell.system.range.value='40 feet',f=>f.spell._stats={modifiedTime:25},
    f=>f.spell.loadVariant=()=>{throw Error('stale')}
  ]){
    const f=fixture()
    assert.equal(f.click(),1)
    assert.equal(f.calls[0].validate(),true)
    change(f)
    assert.equal(f.calls[0].validate(),false,String(change))
    assert.equal(f.calls.length,1)
  }
})

test('native fallback for legacy provider, 2D, read-only, unsupported or rejected, no duplicate',()=>{
  for(const change of [f=>delete f.api.beginArea,f=>f.api.playing=false,f=>f.app.isEditable=false,
    f=>f.api.supportsArea=()=>false,f=>f.api.beginArea=()=>false,f=>f.spell.isOwner=false,
    f=>f.spell.system.area.type='unsupported',f=>f.actor.isOwner=false]){
    const f=fixture();change(f)
    assert.equal(f.click(),0)
    assert.equal(f.calls.length,0)
  }
  const f=fixture()
  assert.equal(f.click(null,null,{defaultPrevented:true}),0)
  assert.equal(f.click(null,null,{button:2}),0)
  assert.equal(startArea(null,null),false)
})

test('resolved inline dimensions including omitted height, line minimum and ring pixel rounding',()=>{
  for(const type of ['burst','cone','emanation','square','cube','cylinder'])
    assert.deepEqual(dimensions({type,distance:'20'},100),{kind:type,size:20})
  for(const [width,expected] of [[undefined,5],['2',5],['10',10]])
    assert.deepEqual(dimensions({type:'line',distance:30,width},100),{kind:'line',size:30,width:expected})
  assert.deepEqual(dimensions({type:'ring',distance:'20'},100),{kind:'ring',size:22.5,innerRadius:17.5})
  assert.equal(dimensions({type:'ring',distance:20},101).innerRadius,20-250/101)
  assert.deepEqual(dimensions({type:'cylinder',distance:15,height:'10'},100),{kind:'cylinder',size:15,height:10})
  for (const distance of ['',-1,0,'resolve(@x)','NaN','Infinity','15ft'])
    assert.equal(dimensions({type:'burst',distance},100),null)
  assert.equal(dimensions({type:'line',distance:20,width:'NaN'},100),null)
  assert.equal(dimensions({type:'ring',distance:20},0),null)
  assert.equal(dimensions({type:'triangle',distance:15},100),null)
})

test('inline Chat binds the speaker, rejects revoked, hidden, removed or stale messages',()=>{
  const {t,other,tokens,actor,click,calls}=fixture()
  const link={type:'cone',distance:'30'}
  const msg={actor,token:t.document,isContentVisible:true,visible:true,speaker:{token:'A'}}
  game.messages.set('m',msg)
  tokens.controlled=[other]
  assert.equal(click(link,'m'),1)
  assert.equal(calls[0].token,t)
  msg.isContentVisible=false
  assert.equal(calls[0].validate(),false)
  assert.equal(click(link,'m'),0)
  msg.isContentVisible=true
  msg.token=null
  assert.equal(click(link,'m'),0)
  msg.speaker={actor:'deleted'}
  msg.actor=null
  assert.equal(click(link,'m'),0)
  game.messages.clear()
  assert.equal(click(link,'m'),0)
})

test('inline item descriptions require the original visible item, no guessed units',()=>{
  const {app,actor,spell,click,calls}=fixture()
  const link={type:'burst',distance:'10'}
  delete app.actor
  app.document=spell
  spell.system.range.value='1 mile'
  assert.equal(click(link),1)
  assert.deepEqual(calls[0].spec,{kind:'burst',size:10})
  spell.visible=false
  assert.equal(calls[0].validate(),false)
  assert.equal(click(link),0)
  spell.visible=true
  actor.items.delete(spell.id)
  assert.equal(calls[0].validate(),false)
})

test('inline journal needs exactly one selected owner, item UUID resolves before capture',()=>{
  const {click,calls,app,t,other,tokens,spell}=fixture()
  const link={type:'burst',distance:'20'}
  delete app.actor;delete app.token
  app.document={documentName:'JournalEntry',visible:true}
  tokens.controlled=[]
  assert.equal(click(link),0)
  tokens.controlled=[t,other]
  assert.equal(click(link),0)
  tokens.controlled=[t]
  assert.equal(click(link),1)
  app.document.visible=false
  assert.equal(calls[0].validate(),false)
  app.document.visible=true
  globalThis.fromUuidSync=()=>spell
  assert.equal(click({...link,itemUuid:'Actor.a.Item.s'}),1)
  assert.deepEqual(calls[1].spec,{kind:'burst',size:20,range:500})
  globalThis.fromUuidSync=()=>null
  assert.equal(calls[1].validate(),false)
  assert.equal(click({...link,itemUuid:'Actor.a.Item.s'}),0)
})

test('inline spell row keeps the resolved link size and the heightened range, then rechecks its slot',()=>{
  const {spell,slot,book,row,click,calls}=fixture()
  const link={type:'burst',distance:'10',itemUuid:'Actor.a.Item.s'}
  globalThis.fromUuidSync=()=>spell
  book.entry.system.slots.slot5={prepared:[slot]}
  row.castRank='5'
  assert.equal(click(link),1)
  assert.deepEqual(calls[0].spec,{kind:'burst',size:10,range:750})
  slot.id='different-spell'
  assert.equal(calls[0].validate(),false)
  assert.equal(click(link),0)
})

test('inline Chat keeps native cast variant range when UUID points at original spell',()=>{
  const {spell,t,actor,click,calls}=fixture()
  const link={type:'line',width:'10',distance:'30',itemUuid:'Actor.a.Item.s'}
  globalThis.fromUuidSync=()=>spell
  const msg={actor,token:t.document,visible:true,isContentVisible:true,
    get item(){return {...spell,original:spell,range:{max:120}}}}
  game.messages.set('cast',msg)
  assert.equal(click(link,'cast'),1)
  assert.deepEqual(calls[0].spec,{kind:'line',size:30,width:10,range:120})
  assert.equal(calls[0].validate(),true)
  game.messages.delete('cast')
  assert.equal(calls[0].validate(),false)
})

test('Ghost removes a bound template source and cancels an existing preview even with a linked duplicate',()=>{
  const {actor,t,other,calls,api}=fixture()
  const start=doc=>startArea(api,{actor,doc,spec:{kind:'burst',size:20},current:()=>true})
  assert.equal(start(t.document),true)
  t.document.flags={'kars-3d-support':{ghost:true}}
  t.document.hidden=true
  assert.equal(calls[0].validate(),false)
  assert.equal(start(t.document),false)
  assert.equal(calls.length,1)
  assert.equal(start(other.document),true)
  t.document.flags={}
  assert.equal(start(t.document),true)
})
