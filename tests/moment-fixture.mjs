import {createEvents} from '../events.mjs'
export function simulation() {
  const user={id:'gm',isGM:true,isActiveGM:true}
  const scene={id:'scene',active:true,tokens:new Map()}
  const combat={id:'combat',scene,active:true,round:1,combatants:new Map()}
  const game={user,world:{id:'world'},socket:{connected:true},scenes:{active:scene},
    combats:new Map([[combat.id,combat]]),messages:Object.assign(new Map(),{contents:[]}),
    pf2e:{settings:{metagame:{results:true}}},settings:{get:()=>false}}
  const manager=createEvents(game)
  function add(id) {
    const actor={id,uuid:'Actor.'+id,hasPlayerOwner:true,system:{attributes:{hp:{max:100,value:100}}}}
    const token={id,actor,uuid:'Scene.scene.Token.'+id,parent:scene,hidden:false,disposition:1}
    scene.tokens.set(id,token)
    combat.combatants.set(id,{id,token,hidden:false})
    return token
  }
  const token=add('hero')
  let seq=0
  const publish=(d,op='create')=>{
    game.messages.set(d.id,d)
    manager.observe(d,op,user.id)
    return d
  }
  const card=(t,flags)=>({id:'m'+ ++seq,visible:true,isContentVisible:true,whisper:[],blind:false,
    author:user,speaker:{actor:t.actor.id,token:t.id,scene:scene.id},flags:{pf2e:flags}})
  function receipt(delta,t=token){
    const actor=t.actor,hp=actor.system.attributes.hp
    hp.value-=delta
    manager.observeHealth(actor,{system:{attributes:{hp:{value:hp.value}}}},{damageTaken:delta},user.id)
    return card(t,{context:{type:'damage-taken',options:[]},appliedDamage:{uuid:actor.uuid,isHealing:delta<0,
      updates:[{path:'system.attributes.hp.value',value:delta}]}})
  }
  function check(index=3,recovery=false,t=token){
    const type=recovery?'flat-check':'attack-roll'
    return {...card(t,{context:{type,origin:{actor:t.actor.uuid,token:t.uuid},messageMode:'public',
      token:t.id,actor:t.actor.id,options:[],traits:[],isReroll:false,dc:{value:15},
      domains:recovery?['flat-check','dying-recovery-check']:['attack-roll'],
      outcome:['criticalFailure','failure','success','criticalSuccess'][index]},
      modifierName:recovery?'dying-recovery':'strike'}),isRoll:true,isCheckRoll:true,
      rolls:[{_evaluated:true,total:[4,11,19,26][index],options:{type,rollerId:user.id,isReroll:false,degreeOfSuccess:index}}],
      flavor:'<div class="result degree-of-success"><span class="'+['criticalFailure','failure','success','criticalSuccess'][index]+'">Result</span></div>'}
  }
  manager.sync()
  return {manager,events:manager.api,game,combat,token,add,publish,receipt,check}
}
