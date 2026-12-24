// Player Core actions. Raw DCs and actor identities stay in the GM profile.
export const scare='scare-to-death', demoralize='demoralize', knowledge='disturbing-knowledge'
export const degrees=['criticalFailure','failure','success','criticalSuccess']
export const actions=Object.freeze({
  [scare]:{skill:'intimidation',rank:4,level:15,cost:1,seconds:60,traits:['emotion','fear','mental','incapacitation']},
  [demoralize]:{skill:'intimidation',rank:0,level:0,cost:1,seconds:600,traits:['auditory','concentrate','emotion','fear','mental']},
  [knowledge]:{skill:'occultism',rank:3,level:7,cost:2,seconds:86400,traits:['emotion','fear','mental']}
})
export function requireThat(ok,key='stale') {if (!ok) throw Error(key)}
export function feat(actor,slug) {
  const items=actor.itemTypes
  return [...items.feat??[],...actor.isOfType('npc')?items.action??[]:[]].find(i=>i.slug===slug && !i.suppressed)
}
const has=(actor,k)=>!!actor.hasCondition?.(k)
export function permitted(actor,action) {
  if (!Object.hasOwn(actions,action) || !actor?.isOfType?.('creature') || !actor.canAct || actor.isDead) return false
  const {skill,rank,level}=actions[action], stat=actor.getStatistic(skill)
  if (!stat?.check?.roll || action!==demoralize && !feat(actor,action)) return false
  if (has(actor,'fleeing') || actor.itemTypes.effect?.some(e=>e.slug==='effect-rage' && !e.isExpired) &&
      action===demoralize && !feat(actor,'raging-intimidation')) return false
  return action===demoralize || actor.isOfType('npc') || stat.rank>=rank && actor.level>=level
}
export function immune(actor,traits) {
  const options=new Set(['item:type:effect',...traits.flatMap(k=>['item:trait:'+k,'origin:action:trait:'+k])])
  return (actor.system.attributes?.immunities??[]).some(i=>{
    const key=({ 'death-effects':'death','fear-effects':'fear'})[i.type]??i.type
    return traits.includes(key) && !i.exceptions?.length || !!i.test?.(options)
  })
}
export function immuneKey(action,source,target) {
  return JSON.stringify([action,action===demoralize?source:null,target])
}
export function immuneUntil(records,key,now) {
  return records.some(r=>r.until>now && r.keys.includes(key))
}
export function outcome(action,degree,{fortitude,retreat=false,deathImmune=false}={}) {
  requireThat(degrees.includes(degree) && Object.hasOwn(actions,action))
  const d=degrees.indexOf(degree)
  if (action===scare) {
    if (d!==3) return {frightened:d}
    if (fortitude==null) return {save:true}
    requireThat(degrees.includes(fortitude))
    if (fortitude==='criticalFailure') return deathImmune?{blocked:true}:{dead:true}
    return {frightened:2,timed:'fleeing'}
  }
  if (action===demoralize) return {frightened:Math.max(0,d-1),...(d===3 && retreat?{timed:'fleeing'}:{})}
  return {frightened:d>=2?1:0,...d===3?{timed:'confused'}:d===0?{self:1}:{}}
}
function languages(actor) {
  const list=actor.languages??actor.system.details?.languages?.value
  return list ? [...list].filter(x=>typeof x==='string' && x) : null
}
export function understands(source,target,spoken) {
  const src=languages(source), dst=languages(target)
  if (spoken==='-') return false
  if (!src || !dst || !spoken && src.length!==1) return null
  const speech=spoken??src[0]
  requireThat(src.includes(speech)||src.includes('all'),'speech')
  if (speech==='all') return null
  return dst.includes('all') || dst.includes(speech)
}
export function senses(a,b,read) {
  const state=read?.(a,b)
  const sees=state?.sight===true && state.applied==='observed' && !has(a.actor,'blinded') && !has(b.actor,'invisible')
  return {sees,aware:sees || state?.applied==='hidden',deaf:has(a.actor,'deafened')}
}
// A missing sight sample is not evidence of hearing, nor does blocked sight
// rule out nonvisual perception. Ask the GM for unresolved facts only.
export function inspect(a,b,action,read,mode='voice',speech) {
  const source=a.actor, target=b.actor
  requireThat(permitted(source,action) && !target.isDead && source.uuid!==target.uuid,'eligible')
  const distance=a.distanceTo(b)
  requireThat(Number.isFinite(distance) && distance>=0 && distance<=30,'range')
  if (action===knowledge) requireThat(source.isEnemyOf?.(target)===true,'enemy')
  if (action===scare) requireThat(target.modeOfBeing==='living','living')
  const glare=action===demoralize && mode==='glare'
  const menace=action===demoralize && mode==='menace'
  if (glare) requireThat(feat(source,'intimidating-glare'))
  if (menace) requireThat(feat(source,'intimidating-prowess'))
  const traits=actions[action].traits.map(t=>glare && t==='auditory'?'visual':t)
  if (action!==knowledge && feat(source,'raging-intimidation') &&
      source.itemTypes.effect?.some(i=>i.slug==='effect-rage'&&!i.isExpired)) traits.push('rage')
  requireThat(!immune(target,traits),'immune')
  const forward=senses(a,b,read), back=senses(b,a,read)
  const facts={}
  if (action!==knowledge && !forward.aware) facts.aware=null
  if (action===scare && !back.aware) facts.perceived=null
  if (glare) {
    requireThat(!has(target,'blinded'),'visual')
    if (!back.sees) facts.visual=null
  } else if (action!==knowledge) {
    requireThat(!back.deaf || action===scare,'hearing')
    facts.hears=back.deaf?false:null
    if (!menace && !back.deaf) facts.understands=understands(source,target,speech)
    if (menace) facts.menace=null
  }
  return {traits,facts,distance,retreat:action===demoralize && !!feat(source,'terrified-retreat') && source.level>target.level}
}
export function adjudicate(action,inspection,answers={}) {
  const facts={...inspection.facts}
  for (const [k,v] of Object.entries(facts)) {
    const result=v??answers[k]
    requireThat(typeof result==='boolean','missing')
    if (k!=='understands' && !(action===scare && k==='hears')) requireThat(result,k)
    facts[k]=result
  }
  const penalty=facts.hears===false || facts.understands===false ? -4 : 0
  return {...inspection,facts,penalty}
}
