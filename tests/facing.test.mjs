import {test} from 'node:test'
import assert from 'node:assert/strict'
import {adapter} from '../adapter.mjs'
import {createEvents} from '../events.mjs'

function fixture(isGM=false,type='attack-roll'){
  const scene={},author={id:'owner'}
  globalThis.canvas={ready:true,scene}
  globalThis.CONST={TOKEN_DISPOSITIONS:{SECRET:-2}}
  const token=id=>({id,parent:scene,uuid:'Scene.s.Token.'+id,actor:{uuid:'Actor.'+id,
    testUserPermission:(u,p)=>u===author&&p==='OWNER'},object:{isVisible:true}})
  const from=token('from'),to=token('to')
  const context={token:from.id,origin:{token:from.uuid},target:{actor:to.actor.uuid,token:to.uuid},
    type,messageMode:'public',outcome:'failure'}
  const roll={options:{type},_evaluated:true}
  const doc={id:'m',isRoll:true,isCheckRoll:true,author,token:from,target:{token:to},rolls:[roll],
    flags:{pf2e:{context}},visible:true,isContentVisible:true,blind:false,whisper:[]}
  const calls=[],provider={playing:true,faceTarget:(...args)=>calls.push(args)}
  const messages=new Map([[doc.id,doc]])
  messages.contents=[doc]
  const game={world:{id:'world'},socket:{connected:true},user:{id:isGM?'gm':'player',isGM},messages}
  const manager=createEvents(game,d=>adapter.faceAttack(d,provider))
  const send=()=>manager.observe(doc,'create')
  return {send,manager,doc,calls,context,roll,provider,from,to}
}

test('one local facing per visible, public native attack, including a miss, silent edits and replay',()=>{
  for(const gm of [false,true])for(const type of ['attack-roll','spell-attack-roll']){
    const x=fixture(gm,type)
    x.send();x.send()
    x.manager.observe(x.doc,'update')
    x.manager.sync();x.send()
    assert.deepEqual(x.calls,[[x.from.object,x.to.object]])
    const loaded=fixture(gm,type)
    loaded.manager.sync();loaded.send()
    assert.deepEqual(loaded.calls,[])
  }
})
test('no movement on damage, check, blind, private, stale, unidentified or ambiguous roll',()=>{
  for(const type of ['damage-roll','skill-check','saving-throw','spell-cast']){
    const x=fixture(false,type)
    x.send();assert.deepEqual(x.calls,[])
  }
  for(const change of [
    x=>x.doc.whisper=['gm'],x=>x.doc.blind=true,x=>x.doc.visible=false,x=>x.doc.isContentVisible=false,
    x=>x.doc.isCheckRoll=false,x=>x.doc.isReroll=true,x=>x.doc.isRoll=false,x=>x.doc.author={},
    x=>x.roll._evaluated=false,x=>x.roll.options.type='damage-roll',x=>x.doc.rolls.push(x.roll),
    x=>x.context.options=['secret'],x=>x.context.traits=['secret'],x=>x.context.secret=true,
    x=>x.context.token='other',x=>x.context.origin.token='other',x=>x.context.target.actor='other',
    x=>x.context.messageMode='blind',x=>x.doc.target=null,x=>x.doc.target.token=x.from,
    x=>x.to.object.isVisible=false,x=>x.to.disposition=-2,x=>x.from.hidden=true,x=>x.to.isSecret=true,
    x=>x.from.parent={},x=>x.to.parent={},x=>x.provider.playing=false,x=>delete x.provider.faceTarget,
    ()=>canvas.ready=false
  ]){
    const x=fixture(true)
    change(x);x.send();assert.deepEqual(x.calls,[],String(change))
  }
})
