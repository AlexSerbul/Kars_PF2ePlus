import {ghost} from './ghost.mjs'
import {immune} from './fear-policy.mjs'
import {moduleId,createVault} from './vault.mjs'
import {turnConflicts} from './compatibility.mjs'

const stamp=x=>x?._stats?.modifiedTime
const slug='frightened'
const values=x=>x?.contents??Array.from(x?.values?.()??x??[])
const own=a=>values(a.items)
const all=a=>values(a.conditions).filter(i=>i.slug===slug)
const same=(a,b)=>!!a&&!!b&&a.id===b.id&&a.value===b.value&&a.stamp===b.stamp
const snapshot=i=>i&&({id:i.id,value:i.value,stamp:stamp(i)})
const special=new Set(['antagonize','remorseless-lash','aura-of-despair','dirge-of-doom','spiral-of-horrors',
  'effect-despair','effect-aura-of-disquietude','effect-utter-despair','effect-bogeyman-breath',
  'effect-terrifying-mien','effect-press-on','effect-remorseless-lash','spell-effect-spiral-of-horrors'])
function exception(actor,subject){
  if(!actor)return true
  if(values(actor.auras).some(a=>/fear|fright|dread|despair|terror|horror|doom|disquiet/.test(a.slug??'')))return true
  return own(actor).some(i=>{
    if(i.isExpired||i.type==='spell'||i.type==='condition')return false
    if(i.type==='armor'&&i.isEquipped&&i.system.runes?.property?.some(x=>/dread/i.test(x)))return true
    if(special.has(i.slug))return true
    if(i.type==='effect'||i.type==='affliction'){
      if(/frightened|antagonize|despair|dirge-of-doom|bogeyman-breath|remorseless-lash|spiral-of-horrors/.test(i.slug??''))return true
      if((subject||i.system.rules?.some(r=>r.key==='Aura'))&&/frightened/i.test(JSON.stringify([i.system.rules,i.system.description?.value])))return true
    }
    return i.system?.rules?.some(r=>r.key==='Aura'&&/frightened|dread|despair|fear|terror/i.test(JSON.stringify(r)))
  })
}

// Only the actual combatant. No range guesses, virtual turns for minions,
// global condition sweeps or implicit checks to resolve a special rule.
export function reduction(actor,participants){
  const entries=all(actor)
  if(!entries.length)return {skip:'absent'}
  if(entries.length!==1)return {skip:'multiple'}
  const [i]=entries
  if(!i.active||i.isExpired||i.inMemoryOnly||i.isLocked||i.system.references?.parent?.id||
    i.flags?.pf2e?.grantedBy||Object.keys(i.flags?.pf2e?.itemGrants??{}).length||
    i.system.references?.children?.length||actor.items.get(i.id)!==i||
    !Number.isFinite(stamp(i))||!Number.isSafeInteger(i.value)||i.value<1||
    i._source?.system?.value?.value!==i.value)return {skip:'locked'}
  if(actor.isDead||!actor.isOfType?.('creature')||typeof actor.isImmuneTo!=='function'||
    immune(actor,['fear','mental',slug])||['fear','mental',slug].some(s=>actor.isImmuneTo(s)))return {skip:'immuneTurn'}
  if(actor.flags?.['xdy-pf2e-workbench']?.condition?.frightened?.min||
    participants.some(a=>exception(a,a===actor)))return {skip:'exception'}
  const amount=own(actor).some(i=>i.type==='feat'&&['dwarven-doughtiness','calm-and-centered'].includes(i.slug))?2:1
  return {before:snapshot(i),after:Math.max(0,i.value-amount)}
}

const safe=(c,b)=>b?.started&&c?.actor&&b.combatants.get(c.id)===c&&!c.defeated&&!c.isDefeated&&!c.isGroup&&
  c.tokens?.length===1&&!ghost(c.tokens[0])&&c.tokens[0].actor?.uuid===c.actor.uuid&&c.tokens[0].parent===b.scene
const key=(b,c)=>JSON.stringify([b.id,c.id])
const identity=(c,b)=>[b.scene?.id,c.tokens[0].uuid,c.actor.uuid].join('|')
function peers(c,b){
  const actors=new Set([c.actor])
  for(const t of values(b.scene.tokens))if(!ghost(t)&&t.actor?.isOfType?.('creature'))actors.add(t.actor)
  return [...actors]
}

export function turns(g,notice,store=createVault(g,()=>{},null,'turnGeneration',true)){
  const starts=new Map()
  let pending=Promise.resolve()
  const authority=()=>store.active()&&g.user.isGM&&g.socket?.connected!==false
  const active=(c,b)=>authority()&&g.combat===b&&safe(c,b)&&g.settings.get(moduleId,'reduceFrightened')===true
  const queue=fn=>{
    const result=pending.then(fn)
    pending=result.catch(()=>{if(authority())notice('uncertain')})
    return result
  }
  function start(c,b,user){
    if(user!==g.user.id||!active(c,b)||!Number.isSafeInteger(b.round)||b.combatant!==c)return
    const id=key(b,c)
    if(starts.get(id)?.round===b.round)return
    const items=all(c.actor)
    starts.set(id,{round:b.round,identity:identity(c,b),before:snapshot(items[0]),count:items.length})
  }
  const status=id=>store.current()?.actions[id]
  const persist=(id,row,old)=>store.commit(data=>{
    if(data.actions[id]!==old)throw Error('Stale turn')
    return {...data,actions:{...data.actions,[id]:row}}
  })
  function end(c,b,user){
    if(user!==g.user.id||!authority()||!c?.actor||!b)return
    const id=key(b,c),initial=starts.get(id),round=c.flags?.pf2e?.roundOfLastTurnEnd
    if(initial&&initial.round!==round)return
    starts.delete(id)
    if(c.tokens?.some(ghost)||!all(c.actor).length||!g.settings.get(moduleId,'reduceFrightened'))return
    const old=status(id)
    if(!Number.isSafeInteger(round)||old?.round>=round)return
    if(!initial||!active(c,b)||initial.identity!==identity(c,b)||initial.count!==1||
       b.previous?.combatantId!==c.id||b.previous.round!==round)return notice('turnChanged')
    const plan=()=>{
      if(!active(c,b)||initial.identity!==identity(c,b)||b.previous.combatantId!==c.id||
        b.previous.round!==round||c.flags.pf2e.roundOfLastTurnEnd!==round)return {skip:'turnChanged'}
      if(turnConflicts(g).length)return {skip:'turnOverlap'}
      const value=reduction(c.actor,peers(c,b))
      return value.skip||same(value.before,initial.before)?value:{skip:'turnChanged'}
    }
    const first=plan()
    if(first.skip)return notice(first.skip)
    return queue(async()=>{
      const check=plan()
      if(check.skip||check.after!==first.after||status(id)!==old)return notice(check.skip??'turnChanged')
      const row={combat:b.id,combatant:c.id,identity:initial.identity,round,before:first.before,after:first.after,state:'reserved'}
      await persist(id,row,old)
      const live=status(id),last=plan()
      if(last.skip||last.after!==first.after||live?.state!=='reserved'||live.round!==round)return notice(last.skip??'turnChanged')
      const actor=c.actor,item=actor.items.get(first.before.id)
      const removed=first.after===0?item.toObject():null
      await g.pf2e.ConditionManager.updateConditionValue(item.id,actor,first.after)
      const items=all(actor),post=snapshot(items[0])
      if(!authority()||!safe(c,b)||c.actor!==actor||identity(c,b)!==initial.identity||
        (removed?items.length!==0||actor.items.has(item.id):
        items.length!==1||post.id!==item.id||post.value!==first.after||!Number.isFinite(post.stamp)))throw Error('Review change')
      await persist(id,{...row,state:'applied',post,removed,actorStamp:stamp(actor)},live)
      notice('turnApplied',c,first.before.value,first.after)
    })
  }
  function eligible(row){
    const b=g.combat,c=b?.combatants?.get(row.combatant)
    if(!authority()||row.state!=='applied'||!safe(c,b)||row.combat!==b.id||identity(c,b)!==row.identity||
       c.flags.pf2e.roundOfLastTurnEnd!==row.round||b.previous?.combatantId!==c.id||b.previous.round!==row.round)return false
    const items=all(c.actor)
    if(row.removed)return items.length===0&&!c.actor.items.has(row.before.id)&&
      Number.isFinite(row.actorStamp)&&row.actorStamp===stamp(c.actor)
    return items.length===1&&same(snapshot(items[0]),row.post)&&!items[0].isLocked
  }
  function list(){
    if(!authority())return []
    return Object.entries(store.current()?.actions??{}).filter(([,r])=>eligible(r))
      .map(([id,r])=>({id,round:r.round,name:g.combat.combatants.get(r.combatant).name,from:r.before.value,to:r.after}))
  }
  const undo=(id,round)=>queue(async()=>{
    if(!authority())return false
    const row=status(id)
    if(!row||row.round!==round||!eligible(row))return false
    await persist(id,{...row,state:'reversing'},row)
    const live=status(id)
    if(!eligible(row)||live?.state!=='reversing'||live.round!==row.round)return false
    const actor=g.combat.combatants.get(row.combatant).actor
    if(row.removed)await actor.createEmbeddedDocuments('Item',[structuredClone(row.removed)],{keepId:true})
    else await g.pf2e.ConditionManager.updateConditionValue(row.before.id,actor,row.before.value)
    const restored=all(actor)
    if(restored.length!==1||restored[0].id!==row.before.id||restored[0].value!==row.before.value)throw Error('Review undo')
    await persist(id,{...row,state:'undone',removed:null},live)
    return true
  })
  function install(){
    Hooks.on('pf2e.startTurn',start)
    Hooks.on('pf2e.endTurn',(c,b,user)=>{
      try{void end(c,b,user)?.catch?.(()=>{})}catch{if(authority())notice('uncertain')}
    })
    Hooks.on('deleteCombat',b=>{
      for(const [id] of starts)if(JSON.parse(id)[0]===b.id)starts.delete(id)
      if(authority())void queue(()=>store.commit(data=>{
        const actions=Object.fromEntries(Object.entries(data.actions).filter(([,r])=>r.combat!==b.id))
        return Object.keys(actions).length===Object.keys(data.actions).length?data:{...data,actions}
      })).catch(()=>{})
    })
    g.socket?.on?.('disconnect',()=>starts.clear())
  }
  return {start,end,install,api:Object.freeze({list,undo})}
}
