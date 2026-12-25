import {test} from 'node:test'
import assert from 'node:assert/strict'
import {adapter as rules} from '../adapter.mjs'

const gm = isGM => { globalThis.game = {user:{isGM,id:'u'},socket:{connected:true},system:{id:'pf2e',version:'8.7.2'},release:{generation:14}} }
function fixture() {
  gm(false)
  const parent = {id:'grant',type:'effect',system:{tokenIcon:{show:false}}}
  const synthetic = {id:'q',type:'condition',slug:'quickened',active:true,system:{references:{parent:{id:'grant'}}},inMemoryOnly:true}
  const items = new Map([[parent.id,parent]])
  const actor = {items,conditions:{active:[synthetic]},itemTypes:{effect:[parent],condition:[]},isOwner:true}
  return {parent,synthetic,items,t:{actor,isOwner:true}}
}
test('owner sees native active grants, signature follows parent expiry and re-preparation',()=>{
  const {t,synthetic,parent} = fixture()
  assert.deepEqual(rules.icons(t,'condition'),[synthetic])
  const a = rules.signature(t)
  parent.isExpired = true
  assert.deepEqual(rules.icons(t,'condition'),[])
  assert.notDeepEqual(rules.signature(t),a)
  parent.isExpired = false
  t.actor.conditions.active = []
  assert.notDeepEqual(rules.signature(t),a)
  assert.deepEqual(t.actor.itemTypes.condition,[])
})
test('hidden, unidentified, missing and cyclic grant chains cannot disclose a condition',()=>{
  const {t,parent,synthetic,items} = fixture()
  t.isOwner = false
  assert.deepEqual(rules.icons(t,'condition'),[])
  parent.system.tokenIcon.show = true
  assert.deepEqual(rules.icons(t,'condition'),[synthetic])
  parent.system.unidentified = true
  for(const owner of [false,true]){
    t.isOwner = owner
    assert.deepEqual(rules.icons(t,'condition'),[])
    assert.deepEqual(rules.icons(t,'effect'),[])
    assert.deepEqual(rules.signature(t),[])
  }
  gm(true)
  assert.deepEqual(rules.icons(t,'condition'),[synthetic])
  gm(false)
  items.clear()
  assert.deepEqual(rules.icons(t,'condition'),[])
  items.set('grant',synthetic)
  assert.deepEqual(rules.icons(t,'condition'),[])
})
test('manual and independent grant survive removal according to the prepared collection',()=>{
  const {t,synthetic,parent,items} = fixture()
  const manual = {id:'m',slug:'quickened',active:true,system:{}}
  t.actor.itemTypes.condition.push(manual)
  t.actor.conditions.active = [manual]
  assert.deepEqual(rules.icons(t,'condition'),[manual])
  const other={...parent,id:'other'}
  items.set(other.id,other);items.delete(parent.id)
  assert.deepEqual(rules.icons(t,'condition'),[manual])
  const q={...synthetic,system:{references:{parent:{id:'other'}}}}
  t.actor.conditions.active=[q]
  assert.deepEqual(rules.icons(t,'condition'),[q])
})
function setup(){
  const {t}=fixture(),calls=[]
  const scene={}
  t.id='t';t.document={parent:scene};t.isVisible=true
  const item={documentName:'Item',type:'effect',uuid:'Item.example'}
  t.actor.canUserModify=()=>true
  t.actor.sheet={actor:t.actor,_onDrop:async e=>calls.push(e)}
  globalThis.canvas={ready:true,scene,tokens:new Map([['t',t]])}
  globalThis.DataTransfer=class{setData(type,data){this.data=data}}
  globalThis.DragEvent=class{constructor(type,options){this.type=type;Object.assign(this,options)}}
  globalThis.foundry={utils:{fromUuid:async()=>item}}
  const data={type:'Item',uuid:item.uuid,context:{origin:{actor:'Actor.src'}},level:3}
  const drop=(valid=()=>true)=>rules.dropItem(t,data,{altKey:true,shiftKey:true},valid)
  return {t,item,data,calls,drop}
}
test('one native sheet dispatch per explicit drop, same context and modifiers, V1 and V2',async()=>{
  const {t,item,data,calls,drop}=setup()
  assert.equal(await drop(),true)
  assert.equal(calls.length,1)
  assert.deepEqual(JSON.parse(calls[0].dataTransfer.data),data)
  assert.ok(calls[0].altKey&&calls[0].shiftKey)
  t.actor.sheet.handleDrop=async(d,e)=>{assert.deepEqual(d,data);calls.push(e)}
  item.type='condition'
  assert.equal(await drop(),true)
  assert.equal(calls.length,2)
  t.actor.sheet.handleDrop=async()=>{throw Error('native failure')}
  await assert.rejects(drop(),/native failure/)
  assert.equal(calls.length,2)
})
test('stale, hidden, denied, disconnected, non-effect and embedded data never fall back to selection',async()=>{
  for(const change of [o=>o.t.isOwner=false,o=>o.t.actor.isOwner=false,o=>o.t.document.hidden=true,
    o=>o.t.isVisible=false,o=>o.item.type='weapon',o=>o.item.visible=false,o=>o.data.data={},
    o=>o.t.actor.canUserModify=()=>false,o=>game.socket.connected=false,o=>canvas.scene={}]) {
    const o=setup()
    change(o)
    assert.equal(await o.drop(),false)
    assert.equal(o.calls.length,0)
  }
  const o=setup()
  let valid=true
  foundry.utils.fromUuid=async()=>{valid=false;return o.item}
  assert.equal(await o.drop(()=>valid),false)
  assert.equal(o.calls.length,0)
})
