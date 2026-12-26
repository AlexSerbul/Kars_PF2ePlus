import {excluded} from './ghost.mjs'
import {actions,scare,feat,degrees,requireThat} from './fear-policy.mjs'
export const tag=nonce=>'kpp:fear:'+nonce
export const marked=(doc,nonce)=>!!doc?.flags?.pf2e?.context?.options?.includes?.(tag(nonce))
export function placement(t) {
  return {actor:t.actor.uuid,actorId:t.actor.id,id:t.id,uuid:t.document.uuid}
}
export function tokenAt(board,ref) {
  const t=board?.tokens.get(ref.id)
  requireThat(board.ready && t?.document.parent===board.scene && !excluded(t.document) &&
    t.document.uuid===ref.uuid && t.actor?.uuid===ref.actor && t.actor.id===ref.actorId)
  return t
}
const skill=r=>r.stage==='save'?'fortitude':actions[r.action].skill
function options(r) {
  const out=[tag(r.nonce),'action:'+r.action,...r.traits.map(t=>'item:trait:'+t)]
  if (r.stage==='check' && r.menace) out.push('target:physically-menaced')
  if (r.stage==='check' && r.penalty) out.push('action:'+r.action+':unintelligible')
  return out
}
function penalty(r) {
  return r.penalty && r.stage==='check'?[new game.pf2e.Modifier({slug:'unintelligible',
    label:'PF2E.Actions.Demoralize.Unintelligible',type:'circumstance',modifier:-4})]:[]
}
export function readRoll(doc,r,t,author) {
  const ctx=doc?.flags?.pf2e?.context, roll=doc?.rolls?.[0], save=r.stage==='save'
  requireThat(doc?.speaker?.scene===t.document.parent.id && doc.speaker.token===t.id && doc.speaker.actor===t.actor.id &&
    (!author || doc.author?.id===author && doc.isRoll && doc.visible && doc.isContentVisible && !doc.blind && !doc.whisper.length) &&
    ctx?.action===r.action && ctx.type===(save?'saving-throw':'skill-check') &&
    ctx.options.includes('check:statistic:'+skill(r)) && options(r).every(k=>ctx.options.includes(k)) &&
    !ctx.dc && !ctx.outcome && !ctx[save?'origin':'target'] && roll?.options?.rollerId &&
    (!author || roll.options.rollerId===author) && doc.rolls.length===1,'evidence')
  const die=roll.dice?.find(d=>d.faces===20)
  const substitution=ctx.substitutions?.find(s=>s.selected)
  return {natural:roll.naturalResult,formula:roll.options.dice,modifier:roll.options.totalModifier,
    results:die?.results.map(d=>d.result)??[],substitute:die?null:substitution?.slug,
    reroll:!!ctx.isReroll,total:roll.total}
}
// No opponent or DC is supplied to the user's statistic. Core PF2e would
// otherwise serialize both defenses and outcome, including on hidden cards.
export async function rollNative(r,t,valid) {
  requireThat(t.actor.isOwner && valid())
  let draft
  const result=await t.actor.getStatistic(skill(r)).check.roll({
    action:r.action,token:t.document,traits:r.traits,modifiers:penalty(r),
    item:r.stage==='check'?feat(t.actor,r.action):undefined,extraRollOptions:options(r),
    messageMode:r.public?'public':'blind',skipDialog:false,createMessage:false,
    callback:(_roll,_outcome,doc)=>{draft=doc}
  })
  if (!result && !draft) return null
  requireThat(valid() && draft && t.actor.isOwner && canvas.tokens.get(t.id)===t)
  const proof=readRoll(draft,r,t,game.user.id===draft.author?.id && r.public && !draft.blind && !draft.whisper.length?game.user.id:null)
  if (!r.public || draft.blind || draft.whisper.length || draft.flags.pf2e.context.messageMode!=='public') return {proof}
  const data=draft.toObject()
  // PF2e enriches a feat's generated notes with a second inline check and
  // the source DC. Strip those notes before sharing, including reroll input.
  const template=document.createElement('template')
  template.innerHTML=data.flavor
  for (const el of template.content.querySelectorAll('ul.notes,.roll-note')) el.remove()
  requireThat(!template.content.querySelector('.inline-check,.target-dc-result,[data-pf2-dc],[data-against]'),'privacy')
  data.flavor=template.innerHTML
  data.flags.pf2e.context.notes=[]
  const doc=await ChatMessage.create(data)
  requireThat(doc?.id && marked(doc,r.nonce))
  return {message:doc.id}
}
export function verifyDie(proof,base,substitutions=[],twice=null) {
  const {natural:n,results:ds,formula,modifier,total,substitute}=proof
  requireThat(Number.isInteger(n) && n>=1 && n<=20 && Array.isArray(ds) && ds.length<=2 &&
    ds.every(d=>Number.isInteger(d)&&d>=1&&d<=20) && Number.isInteger(base) &&
    modifier===base && total===n+base,'evidence')
  const sub=substitutions.find(s=>s.slug===substitute && s.value===n)
  if (substitute) requireThat(sub && !ds.length && formula===String(n),'substitution')
  else if (formula==='1d20') requireThat(ds.length===1 && ds[0]===n && !twice,'evidence')
  else requireThat(ds.length===2 && (formula==='2d20kh' && twice==='keep-higher' && n===Math.max(...ds) ||
    formula==='2d20kl' && twice==='keep-lower' && n===Math.min(...ds)),'evidence')
  requireThat(!substitutions.some(s=>s.required && s.slug!==substitute),'substitution')
  return n
}
export function compare(n,total,dc,adjustments={},incap=0) {
  requireThat([n,total,dc].every(Number.isFinite))
  const clamp=x=>Math.max(0,Math.min(3,x))
  const d=total-dc
  const unadjusted=clamp((d>=10?3:d>=0?2:d<=-10?0:1)+(n===20?1:n===1?-1:0))
  let score=unadjusted
  for (const key of ['all',degrees[unadjusted]]) {
    // PF2e appends incapacitation to the "all" bucket, replacing a prior
    // modifier on that key. A native outcome is never adjusted a second time.
    const change=key==='all' && incap?incap:adjustments[key]?.amount
    if (!change || change===1 && score===3 || change===-1 && score===0) continue
    score=Number.isInteger(change)?clamp(score+change):degrees.indexOf(change)
    requireThat(score>=0,'degree')
    break
  }
  return {degree:degrees[score],unadjusted:degrees[unadjusted],total,dc}
}
const extract=(map,domains)=>[...new Set(domains)].flatMap(k=>map?.[k]??[])
function modifiers(actor,r,extra) {
  const stat=actor.getStatistic(skill(r))
  const domains=stat.check.domains
  const opts=new Set([...stat.check.createRollOptions({extraRollOptions:options(r),
    item:r.stage==='check'?feat(actor,r.action):undefined}),...extra,...options(r),
    ...r.traits,...r.traits.map(k=>'self:action:trait:'+k),'self:action:slug:'+r.action,
    'check:statistic:'+skill(r),'check:type:'+(r.stage==='save'?'saving-throw':'skill')])
  for (const rule of actor.rules??[]) if (!rule.ignored) rule.beforeRoll?.(domains,opts)
  const check=new game.pf2e.CheckModifier(stat.slug,stat.check,penalty(r),opts)
  check.calculateTotal(opts)
  const active=s=>!s.predicate || s.predicate.test(opts)
  const subs=extract(actor.synthetics.rollSubstitutions,domains).filter(active)
  const twice=extract(actor.synthetics.rollTwice,domains).filter(active)
  const choices=new Set(twice.map(t=>t.keep))
  return {mod:check.totalModifier,opts,domains,subs,twice:choices.size===1?'keep-'+[...choices][0]:null}
}
function contextual(t,other,role,r,distance) {
  const user=t.actor, opposite=other.actor
  const relation=user.alliance?(user.alliance===opposite.alliance?'ally':'enemy'):null
  const extra=[...options(r),role,...opposite.getSelfRollOptions(role)]
  if (relation) extra.push(role+':'+relation)
  if (Number.isInteger(distance)) extra.push(role+':distance:'+distance)
  for (const mark of user.synthetics.tokenMarks?.get(other.document.uuid)??[]) extra.push('self:mark:'+mark)
  for (const mark of opposite.synthetics.tokenMarks?.get(t.document.uuid)??[]) extra.push(role+':mark:'+mark)
  return user.getContextualClone(extra,[])
}
export function resolveNative(r,a,b,proof) {
  const save=r.stage==='save', self=save?b:a, other=save?a:b
  const original=modifiers(self.actor,r,[])
  const n=verifyDie(proof,original.mod,original.subs,original.twice)
  const role=save?'origin':'target', distance=a.distanceTo(b)
  const user=contextual(self,other,role,r,distance)
  const opp=contextual(other,{actor:user,document:self.document},save?'target':'origin',r,distance)
  const dc=opp.getStatistic(save?'intimidation':'will').dc.value
  const m=modifiers(user,r,[role,...opp.getSelfRollOptions(role),role+':distance:'+distance])
  // Do not silently treat an altered fortune choice as an ordinary die.
  requireThat(m.twice===original.twice && JSON.stringify(m.subs.map(s=>[s.slug,s.value,s.required]))===
    JSON.stringify(original.subs.map(s=>[s.slug,s.value,s.required])),'substitution')
  const total=n+m.mod, post=['check:total:'+total,'check:total:natural:'+n,'check:roll:total:natural:'+n,'check:total:delta:'+(total-dc)]
  const adjustments={}
  const collect=(rows,opts)=>{
    const test=new Set([...post,...opts])
    for (const rule of rows) if (!rule.predicate || rule.predicate.test(test)) Object.assign(adjustments,rule.adjustments)
  }
  collect(extract(user.synthetics.degreeOfSuccessAdjustments,m.domains),m.opts)
  collect(extract(opp.synthetics.opposingDegreeOfSuccessAdjustments?.[save?'target':'origin'],m.domains),
    [...opp.getRollOptions(m.domains),...[...m.opts].filter(x=>/^(item|check):/.test(x))])
  const incap=r.action===scare && b.actor.level>a.actor.level ? (save?1:-1) : 0
  return compare(n,total,dc,adjustments,incap)
}
