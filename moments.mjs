const hpPath='system.attributes.hp.value'
const degrees=['criticalFailure','failure','success','criticalSuccess']
const checks=new Set(['attack-roll','spell-attack-roll','saving-throw','check','flat-check',
  'skill-check','perception-check','counteract-check'])
const safeList=list=>Array.isArray(list)&&list.every(x=>typeof x==='string'&&!/(^|:)secret(:|$)/.test(x))

function checkType(game,doc,actor) {
  const pf=doc.flags.pf2e,c=pf.context,roll=doc.rolls?.[0],r=roll?.options
  if(!checks.has(c.type)||!doc.isRoll||!doc.isCheckRoll||doc.rolls?.length!==1||
     !roll?._evaluated||!Number.isFinite(roll.total)||!Number.isFinite(c.dc?.value)||
     c.messageMode!=='public'||r?.type!==c.type||r.rollerId!==doc.author.id||
     doc.isReroll||c.isReroll||r.isReroll||c.actor!==doc.speaker.actor||c.token!==doc.speaker.token||
     !Number.isInteger(r.degreeOfSuccess)||!degrees.includes(c.outcome)||
     degrees[r.degreeOfSuccess]!==c.outcome)return
  if(c.type==='flat-check'&&pf.modifierName==='dying-recovery'){
    if(Array.isArray(c.domains)&&c.domains.includes('dying-recovery-check')&&c.domains.includes('flat-check')&&
       (actor.hasPlayerOwner||game.settings.get('pf2e','metagame_secretCondition')===false))return 'recovery-check'
    return
  }
  if(game.pf2e?.settings?.metagame?.results!==true||
     typeof doc.flavor!=='string')return
  const result=doc.flavor.split('<div class="result degree-of-success">')
  if(result.length!==2)return
  const markup=result[1].split('</div>')[0]
  if(!markup.includes('<span class="'+c.outcome+'"')&&!markup.includes('<span class="'+c.outcome+' adjusted"'))return
  if(c.outcome==='criticalSuccess')return 'critical-success'
  if(c.outcome==='criticalFailure')return 'critical-failure'
}

function amount(doc,actor) {
  const a=doc.flags.pf2e.appliedDamage
  if(!a||a.isReverted||a.uuid!==actor.uuid||!Array.isArray(a.updates))return
  const changes=a.updates.filter(x=>x.path===hpPath)
  const value=changes[0]?.value
  if(changes.length===1&&Number.isSafeInteger(value)&&value!==0&&a.isHealing===(value<0))return value
}

// Keep transient evidence on this GM only. No history query, timer, flag or socket.
export function moments(game,active,publicScene,publicToken,visible,subscribe,deliver) {
  const listeners=new Set()
  let pending,groups,scene,combat,round,user
  function reset(){
    pending=new WeakMap()
    groups=new WeakMap()
    user=scene=combat=round=null
  }
  reset()
  function scope(){
    const s=game.scenes?.active
    if(!listeners.size||!active()||!s?.active||!s.tokens){reset();return false}
    let live=null
    for(const c of game.combats.values()){
      if(!c.active||!(c.round>0)||(c.scene&&c.scene!==s))continue
      if(live||game.combats.get(c.id)!==c||!Number.isSafeInteger(c.round)||publicScene(game,c)!==s){reset();return false}
      live=c
    }
    if(user!==game.user||scene!==s||combat!==live||round!==live?.round){
      reset()
      user=game.user;scene=s;combat=live;round=live?.round
    }
    return true
  }
  function boundary(changed){
    if(scene&&(combat===changed||(!changed.scene||changed.scene===scene)&&changed.active&&changed.round>0)){
      try{scope()}catch{reset()}
    }
  }
  function placed(t){
    if(!publicToken(scene,t))return false
    if(!combat)return true
    for(const row of combat.combatants.values())if(row.token===t||row.tokens?.includes?.(t))return true
    return false
  }
  function allowed(doc,t,authorId){
    const pf=doc.flags?.pf2e,c=pf?.context,a=doc.author
    if(!c||!a?.id||a.id!==authorId||doc.blind!==false||!visible(doc,user)||doc.whisper.length||
       game.messages.get(doc.id)!==doc||c.secret||(c.messageMode&&c.messageMode!=='public')||
       !safeList(c.options)||!safeList(c.traits??[])||!safeList(pf.origin?.rollOptions??[])||
       !placed(t)||doc.speaker.token!==t.id||doc.speaker.scene!==scene.id||doc.speaker.actor!==t.actor?.id||
       (!a.isGM&&t.actor?.testUserPermission?.(a,'OWNER')!==true))return false
    for(const ref of [c.origin,c.target]){
      if(ref==null)continue
      const other=scene.tokens.get(ref.token?.split('.').at(-1))
      if(!placed(other)||other.uuid!==ref.token||other.actor?.uuid!==ref.actor)return false
    }
    const source=pf.origin?.actor
    if(source&&source!==t.actor.uuid&&source!==c.origin?.actor&&source!==c.target?.actor){
      // Damage item origin can be an actor UUID with no placement. Never pick
      // between linked copies or infer an off-scene attacker's visibility.
      let found=false
      for(const token of scene.tokens.values())if(token.actor?.uuid===source){
        if(found||!placed(token))return false
        found=true
      }
      if(!found)return false
    }
    return true
  }
  function health(actor,change,options,authorId){
    try{
      if(!listeners.size)return
      const after=change.system?.attributes?.hp?.value??change[hpPath]
      if(after==null)return
      pending.delete(actor)
      const hp=actor.system?.attributes?.hp,delta=options?.damageTaken
      if(!scope()||!authorId||options?.damageUndo||!Number.isSafeInteger(delta)||!delta||
         !Number.isSafeInteger(after)||after!==hp?.value||!Number.isSafeInteger(hp.max)||
         hp.max<=0||after<0||after>hp.max)return
      pending.set(actor,{authorId,after,delta,max:hp.max,time:performance.now()})
    }catch{reset()}
  }
  function application(doc,t,authorId,proof){
    const actor=t.actor,hp=actor.system.attributes.hp,now=performance.now()
    if(!proof||proof.authorId!==authorId||now-proof.time>5000||hp.value!==proof.after||
       hp.max!==proof.max||(!actor.hasPlayerOwner&&game.settings.get('pf2e','metagame_secretDamage')!==false))return
    const delta=amount(doc,actor)
    if(!delta||hp.value+delta<0||hp.value+delta>hp.max)return
    let total=delta
    for(const path of ['system.attributes.hp.temp','system.attributes.hp.sp.value']){
      const parts=doc.flags.pf2e.appliedDamage.updates.filter(x=>x.path===path)
      if(!parts.length)continue
      if(parts.length!==1||delta<0||!Number.isSafeInteger(parts[0].value)||parts[0].value<0)return
      total+=parts[0].value
    }
    // PF2e reports pre-clamp totals. Count the actual signed HP change only.
    if(total!==proof.delta&&!(hp.value===0&&proof.delta>total&&delta>0)&&
       !(hp.value===hp.max&&proof.delta<total&&delta<0))return
    const kind=delta>0?'damage':'healing'
    let buckets=groups.get(actor)
    if(!buckets||buckets.max!==hp.max)groups.set(actor,buckets={max:hp.max})
    const hits=(buckets[kind]??[]).filter(x=>(combat||now-x.time<15000)&&x.token.actor===actor&&
      allowed(x.doc,x.token,x.authorId)&&amount(x.doc,actor)===x.delta)
    hits.push({doc,token:t,authorId,delta,time:now})
    buckets[kind]=hits.slice(-256)
    if(hits.reduce((sum,h)=>sum+Math.abs(h.delta),0)*2<hp.max)return
    buckets[kind]=[]
    return kind
  }
  function prepare(doc,authorId){
    try{
      if(!listeners.size||!scope())return
      const c=doc.flags?.pf2e?.context
      if(!c)return
      const t=scene.tokens.get(doc.speaker?.token),actor=t?.actor
      if(!actor)return
      const applied=c.type==='damage-taken'
      const proof=applied&&pending.get(actor)
      if(applied)pending.delete(actor)
      if(!allowed(doc,t,authorId))return
      const type=applied?application(doc,t,authorId,proof):checkType(game,doc,actor)
      if(!type)return
      const verified=applied&&amount(doc,actor)
      const generation=groups,receivers=[...listeners],cue=Object.freeze({version:1,type})
      return ()=>{
        try{
          for(const fn of receivers){
            if(!scope()||generation!==groups||!allowed(doc,t,authorId)||t.actor!==actor||
              (applied?amount(doc,actor)!==verified:checkType(game,doc,actor)!==type))break
            if(listeners.has(fn))deliver(fn,cue)
          }
        }catch{reset()}
      }
    }catch{reset()}
  }
  function onMoment(fn){
    const off=subscribe(listeners,fn)
    return ()=>{const removed=off();if(!listeners.size)reset();return removed}
  }
  function stop(){listeners.clear();reset()}
  return {health,prepare,onMoment,reset,stop,boundary}
}
