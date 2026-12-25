import {adapter} from './adapter.mjs'
import {currentPair} from './detection.mjs'
import {actionBlocked} from './compatibility.mjs'
import {tr,label,icon,esc,owned,panel,select,warn} from './panels.mjs'
import {read} from './settings.mjs'

const outcomes=['criticalSuccess','success','failure','criticalFailure']
const guidance={
  trip:['tripDamage','tripProne','unchanged','tripActor'],
  grapple:['grappleRestrain','grappleGrab','grappleRelease','grappleChoice'],
  escape:['escapeStride','escapeRelease','unchanged','escapeWait']
}
function grantedBy(i){return i.system.references?.parent?.id??i.flags?.pf2e?.grantedBy?.id}

// Project only items that already passed the ring's visibility policy. Never
// resolve a spell origin, another actor's sheet or an unavailable grant.
export function effects(t){
  if(!owned(t)||!t.controlled||canvas.tokens.controlled.length!==1)return []
  const items=['effect','condition'].flatMap(kind=>adapter.icons(t,kind))
  const visible=new Map(items.map(i=>[i.id,i]))
  return items.map(i=>{
    const parent=visible.get(grantedBy(i))
    const raw=i.remainingDuration?.remaining
    const seconds=Number.isFinite(raw)&&raw>=0?Math.ceil(raw):null
    const value=adapter.iconRank(i)
    const doc=parent??i
    return {name:i.name,value:Number.isFinite(value)?value:null,seconds,
      grant:parent?.name??null,doc:!doc.inMemoryOnly&&t.actor.items.get(doc.id)===doc?doc:null}
  })
}
export async function inspectEffects(t=canvas.tokens.controlled[0]){
  const rows=effects(t)
  if(!rows.length)return ui.notifications.info(tr(owned(t)&&t.controlled&&canvas.tokens.controlled.length===1?'emptyEffects':'actorRequired'))
  const choices=new Map()
  const body=rows.map(r=>{
    if(r.doc)choices.set(r.doc.id,r.doc)
    const value=r.value==null?'':' '+r.value
    const time=r.seconds==null?'':' · '+r.seconds+' '+label('seconds')
    return '<li><strong>'+esc(r.name)+value+'</strong>'+time+
      (r.grant?'<small>'+label('fromEffect')+' '+esc(r.grant)+'</small>':'')+'</li>'
  }).join('')
  const options=[...choices].map(([id,doc])=>[id,doc.name])
  const form=await panel(tr('myEffects'),'<ul class="kpp-sources">'+body+'</ul>'+
    (options.length?select('source','inspectSource',options,options[0][0]):''),options.length?'openNative':'closeRolls')
  if(!form?.source)return
  const doc=choices.get(form.source)
  if(!doc||!effects(t).some(r=>r.doc===doc)||!doc.sheet)return warn()
  await doc.sheet.render(true)
}

// Native degree only. No recalculation, active target fallback or inspection
// of the opponent's defenses. Current selection is irrelevant to an old roll.
export function athleticReview(g,api,doc,board=globalThis.canvas){
  const ctx=doc?.flags?.pf2e?.context
  if(!ctx||!['attack-roll','skill-check'].includes(ctx.type)||!doc.isCheckRoll||!doc.isRoll||
      doc.author?.id!==g.user.id||!doc.visible||!doc.isContentVisible||doc.blind||doc.whisper?.length!==0||
      ctx.messageMode!=='public'||ctx.secret||ctx.options?.includes?.('secret')||ctx.traits?.includes?.('secret')||
      !Array.isArray(ctx.options)||(!g.user.isGM&&g.pf2e.settings?.metagame?.results!==true)||
      g.socket?.connected===false||g.messages.get(doc.id)!==doc||!read(g,'actionReview'))return null
  const matches=Object.keys(guidance).filter(k=>ctx.options.includes('action:'+k))
  if(matches.length!==1)return null
  const action=matches[0],degree=outcomes.indexOf(ctx.outcome),roll=doc.rolls?.[0]
  if(degree<0||ctx.action&&ctx.action!==action||doc.rolls?.length!==1||!roll?._evaluated||
    roll.options?.type!==ctx.type||roll.options.rollerId!==g.user.id||
    !Number.isFinite(roll.total)||!Number.isFinite(ctx.dc?.value)||actionBlocked(g,action))return null
  if(action!=='escape'&&ctx.type!=='skill-check')return null
  const from=doc.token?.object,to=doc.target?.token?.object
  if(!currentPair(board,from,to)||!from.isOwner||!from.actor.isOwner||
    from.actor.uuid===to.actor.uuid||!from.isVisible||!to.isVisible||
    [from,to].some(t=>t.document.isSecret||t.document.disposition===CONST.TOKEN_DISPOSITIONS.SECRET)||
    doc.speaker?.scene!==board.scene.id||doc.speaker.token!==from.id||doc.speaker.actor!==from.actor.id||
    ctx.token!==from.id||ctx.actor!==from.actor.id||ctx.origin?.token!==from.document.uuid||
    ctx.origin.actor!==from.actor.uuid||ctx.target?.token!==to.document.uuid||ctx.target.actor!==to.actor.uuid||
    (!g.user.isGM&&!api.adapter.identifiable(from,to)))return null
  return {action,outcome:ctx.outcome,note:guidance[action][degree],from,to,reroll:!!ctx.isReroll}
}
export async function reviewAthletics(g,api,msg,initial){
  const live=()=>{const r=athleticReview(g,api,msg)
    return r&&['action','outcome','from','to','reroll'].every(k=>r[k]===initial[k])}
  if(!live())return warn()
  const {action,outcome,note,from,to,reroll}=initial
  const body='<header class="kpp-heading">'+icon('person-running')+'<strong>'+label(action)+' · '+label(outcome)+
    (reroll?' · '+label('keptRoll'):'')+'</strong></header><p>'+label(note)+'</p>'+
    '<p class="kpp-note">'+label('manualReview')+'</p>'
  const answer=await panel(tr('athleticReview'),body+select('open','inspectSource',[
    ['self',tr('mySheet')],...(to.isOwner&&to.actor.isOwner?[['other',tr('targetSheet')]]:[])
  ],'self'),'openNative')
  if(!answer)return
  const t=answer.open==='self'?from:answer.open==='other'?to:null
  if(!live()||!t?.isOwner||!t.actor.isOwner)return warn()
  await t.actor.sheet.render(true)
}
