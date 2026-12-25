import {test} from 'node:test'
import assert from 'node:assert/strict'
import {effects,athleticReview} from '../inspect.mjs'

function pair(action='trip',outcome='success'){
  const scene={id:'s'}
  const token=id=>{
    const t={id,controlled:id==='a',document:{parent:scene,uuid:'Scene.s.Token.'+id},isOwner:true,isVisible:true,
      actor:{id,isOwner:true,uuid:'Actor.'+id,items:new Map(),isOfType:t=>t==='creature'}}
    t.document.object=t
    return t
  }
  const a=token('a'),b=token('b'),board=globalThis.canvas={ready:true,scene,tokens:new Map([['a',a],['b',b]])}
  board.tokens.controlled=[a]
  globalThis.CONST={TOKEN_DISPOSITIONS:{SECRET:-2}}
  const ref=t=>({actor:t.actor.uuid,token:t.document.uuid}),user={id:'acting'}
  const context={options:['action:'+action],type:'skill-check',outcome,dc:{value:15},messageMode:'public',
    token:a.id,actor:a.actor.id,origin:ref(a),target:ref(b)}
  const doc={id:'card',author:user,isCheckRoll:true,isRoll:true,visible:true,isContentVisible:true,token:a.document,
    target:{token:b.document},speaker:{token:a.id,scene:scene.id,actor:a.actor.id},flags:{pf2e:{context}},whisper:[],
    rolls:[{_evaluated:true,total:22,options:{type:context.type,rollerId:user.id}}]}
  const api={adapter:{identifiable:()=>true}}
  const g=globalThis.game={user,messages:new Map([[doc.id,doc]]),settings:{get:()=>true},socket:{connected:true},
    pf2e:{settings:{metagame:{results:true}}},modules:new Map()}
  return {a,b,api,board,doc,context,g,view:()=>athleticReview(g,api,doc,board)}
}
test('12 native outcome reminders follow exact token references and the kept message only',()=>{
  for(const [action,notes] of Object.entries({
    trip:['tripDamage','tripProne','unchanged','tripActor'],grapple:['grappleRestrain','grappleGrab','grappleRelease','grappleChoice'],
    escape:['escapeStride','escapeRelease','unchanged','escapeWait']
  }))for(const [index,outcome] of ['criticalSuccess','success','failure','criticalFailure'].entries()){
    const x=pair(action,outcome)
    assert.equal(x.view().note,notes[index])
    x.g.user.targets=new Set([x.a])
    x.context.isReroll=true
    assert.equal(x.view().to,x.b)
    assert.ok(x.view().reroll)
    x.g.messages.set(x.doc.id,{...x.doc})
    assert.equal(x.view(),null)
  }
})
test('private result, unavailable pair, stale placement, other user or outside writer does not get a review',()=>{
  for(const edit of [x=>x.doc.blind=true,x=>x.doc.whisper.push('acting'),x=>x.context.options.push('secret'),
    x=>x.context.options.push('action:escape'),x=>x.context.target.actor='bad',x=>x.context.origin.token='bad',
    x=>x.doc.speaker.scene='other',x=>x.b.document.hidden=true,x=>x.a.isOwner=false,x=>x.b.document.disposition=-2,
    x=>x.g.pf2e.settings.metagame.results=false,x=>x.g.settings.get=()=>false,x=>x.g.user={id:'someone'},
    x=>x.board.tokens.delete('b'),x=>x.api.adapter.identifiable=()=>false,x=>x.doc.author={id:'other'},
    x=>x.g.modules.set('pf2e-automations',{active:true}),x=>x.context.dc=null,x=>x.context.outcome=null]){
    const x=pair()
    edit(x);assert.equal(x.view(),null,String(edit))
  }
})
test('conditions panel reuses grant filters, reports time and opens only current embedded parents',()=>{
  const {a,b,board}=pair()
  const e={id:'grant',name:'Haste',system:{},remainingDuration:{remaining:6.1}}
  const c={id:'quick',name:'Quickened',system:{},flags:{pf2e:{grantedBy:{id:'grant'}}},active:true,inMemoryOnly:true}
  a.actor.conditions={active:[c]};a.actor.itemTypes={effect:[e]};a.actor.items.set(e.id,e)
  const result=effects(a)
  assert.equal(result.length,2)
  assert.equal(result[0].seconds,7)
  assert.equal(result[1].grant,'Haste')
  assert.equal(result[1].doc,e)
  e.system.unidentified=true;assert.deepEqual(effects(a),[])
  e.system.unidentified=false;board.tokens.controlled.push(b);assert.deepEqual(effects(a),[])
  board.tokens.controlled.pop();a.actor.isOwner=false;assert.deepEqual(effects(a),[])
})
