import {test} from 'node:test'
import assert from 'node:assert/strict'

async function boot(mode, version='8.7.2') {
  const hooks=new Map()
  function on(name,fn) {
    if (!hooks.has(name)) hooks.set(name,[])
    hooks.get(name).push(fn)
  }
  const emit=(name,...args)=>hooks.get(name)?.slice().forEach(fn=>fn(...args))
  globalThis.Hooks={on,once(name,fn){
    const call=(...args)=>{hooks.get(name).splice(hooks.get(name).indexOf(call),1);fn(...args)}
    on(name,call)
  }}
  const plus={active:mode!=='disabled'}
  const support={active:mode!=='alone'}
  let registrations=0
  const initSupport=()=>{support.api={version:1,registerRules(adapter){registrations++;return adapter.version===1}}}
  const messages=new Map()
  Object.defineProperty(messages,'contents',{get(){return [...this.values()]}})
  globalThis.game={world:{id:'world'},modules:new Map([['kars-pf2e-plus',plus],['kars-3d-support',support]]),
    release:{generation:14},system:{id:'pf2e',version},messages,user:{id:'gm',isGM:true,isActiveGM:true},socket:{io:{on}}}
  if(mode==='before') Hooks.once('init',initSupport)
  await import('../main.mjs?'+mode)
  await import('../main.mjs?duplicate-'+mode)
  if(mode==='after') Hooks.once('init',initSupport)
  for(const phase of ['init','setup','ready','ready'])emit(phase)
  return {api:plus.api,registrations,hooks,emit,messages}
}
test('either load order, standalone, unsupported, disabled and legacy Support without registration',async()=>{
  for(const mode of ['before','after','alone','unsupported','disabled','legacy']){
    const {api,registrations,hooks,emit,messages}=await boot(mode,mode==='unsupported'?'7.9.0':'8.7.2')
    assert.equal(registrations,['before','after'].includes(mode)?1:0)
    if(['disabled','unsupported'].includes(mode)){
      assert.ok(!api&&!hooks.has('createChatMessage'))
      continue
    }
    assert.equal(api.version,1)
    assert.equal(api.events.version,1)
    for(const hook of ['createChatMessage','updateChatMessage','deleteChatMessage','reconnect']) assert.equal(hooks.get(hook).length,1)
    const received=[]
    api.events.subscribe(event=>received.push(event))
    const doc={id:'test',visible:true,isContentVisible:true,whisper:[],flags:{pf2e:{casting:{id:'test'}}}}
    messages.set('test',doc)
    emit('createChatMessage',doc)
    emit('reconnect')
    emit('createChatMessage',doc)
    assert.equal(received.length,1)
    assert.equal(received[0].state,'pending')
  }
})
