import {currentPair} from './detection.mjs'
import {targetHelper} from './compatibility.mjs'
import {read} from './settings.mjs'
import {esc,tr,label,panel,warn} from './panels.mjs'

const degrees=['criticalFailure','failure','success','criticalSuccess']
const saves=['reflex','fortitude','will']
const context=d=>d?.flags?.pf2e?.context
const origin=d=>d?.flags?.pf2e?.origin
const publicDoc=(g,d)=>!!(g.socket?.connected!==false&&d?.id&&g.messages.get(d.id)===d&&d.visible&&
  d.isContentVisible&&!d.blind&&d.whisper?.length===0&&!context(d)?.secret&&
  !context(d)?.options?.includes?.('secret')&&!context(d)?.traits?.includes?.('secret')&&
  !origin(d)?.rollOptions?.includes?.('origin:item:trait:secret'))
const signature=o=>{
  if(o?.type!=='spell'||!o.uuid||!o.actor||!Number.isInteger(o.castRank)||o.castRank<1||o.castRank>10)return null
  if(o.variant!=null&&(!Array.isArray(o.variant.overlays)||!o.variant.overlays.every(id=>typeof id==='string')))return null
  return JSON.stringify([o.uuid,o.actor,o.castRank,o.variant?.overlays??[]])
}
const placed=(d,t)=>t&&d.speaker?.token===t.id&&d.speaker.actor===t.actor?.id&&
  d.speaker.scene===t.document.parent?.id&&t.isVisible&&!t.document.hidden&&
  !t.document.isSecret&&t.document.disposition!==CONST.TOKEN_DISPOSITIONS.SECRET
const rev=d=>d._stats?.modifiedTime??d.timestamp

// Only annotate an already public, native spell-save control. No spell lookup,
// selection inspection, private DC or target list is needed at render time.
export function canReviewSpell(g,d){
  const c=context(d),o=origin(d)
  return c?.type==='spell-cast'&&(!c.messageMode||c.messageMode==='public')&&publicDoc(g,d)&&
    !!signature(o)&&o.rollOptions?.includes?.('origin:action:slug:cast-a-spell')===true&&
    (g.user.isGM||g.pf2e.settings?.metagame?.results===true)&&read(g,'saveReview')&&!targetHelper(g)
}

// PF2e 8 supplies an origin item but no cast message ID to a spell save.
// A match only makes a result eligible for the author's explicit selection.
export function eligibleSave(g,api,cast,stat,d,board=globalThis.canvas){
  const c=context(d),o=origin(d),r=d?.rolls?.[0]
  if(!saves.includes(stat)||c?.type!=='saving-throw'||!canReviewSpell(g,cast)||!publicDoc(g,d)||
    !d.isCheckRoll||!d.isRoll||c.messageMode!=='public'||d.author?.id!==g.user.id||
    !Number.isFinite(cast.timestamp)||!Number.isFinite(d.timestamp)||d.timestamp<cast.timestamp||
    !Array.isArray(c.domains)||!c.domains.includes(stat)||saves.some(s=>s!==stat&&c.domains.includes(s))||
    signature(o)!==signature(origin(cast))||o.messageId&&o.messageId!==cast.id||
    !degrees.includes(c.outcome)||!Number.isFinite(c.dc?.value)||d.rolls?.length!==1||!r?._evaluated||
    r.options?.type!==c.type||r.options.rollerId!==g.user.id||!Number.isFinite(r.total)||
    r.options.degreeOfSuccess!==degrees.indexOf(c.outcome))return null
  const source=cast.token?.object,t=d.token?.object
  if(!currentPair(board,source,t)||!placed(cast,source)||!placed(d,t)||!t.actor.isOwner||!t.isOwner||
    source.actor.uuid!==o.actor||c.origin?.actor!==source.actor.uuid||c.origin.token!==source.document.uuid||
    c.actor!==t.actor.id||c.token!==t.id||c.target?.actor!==t.actor.uuid||c.target.token!==t.document.uuid||
    source.actor.uuid===t.actor.uuid||!g.user.isGM&&!api.adapter.identifiable(t,source))return null
  return {source,t,cast,d,actor:t.actor.uuid,outcome:c.outcome,reroll:!!c.isReroll,
    stamp:JSON.stringify([g.world.id,g.user.id,cast.id,rev(cast),signature(o),stat,source.document.uuid,
      d.id,rev(d),t.document.uuid,t.actor.uuid,c.outcome,!!c.isReroll,r.total])}
}

// Session-local, bounded bookmarks. A deleted native roll (including a
// replacement reroll) can never transfer its link to the new Chat message.
export function saveNotes(g,api){
  const links=new Map()
  function entries(cast,stat){
    const result=[]
    if(!canReviewSpell(g,cast))return result
    for(const [id,v] of links){
      const roll=g.messages.get(id),card=g.messages.get(v.cast)
      if(!roll||!card||rev(roll)!==v.rollRev||rev(card)!==v.castRev)links.delete(id)
    }
    const docs=g.messages.contents.slice(-200).reverse()
    for(const id of links.keys())if(!docs.includes(g.messages.get(id)))docs.push(g.messages.get(id))
    for(const d of docs){
      if(context(d)?.type!=='saving-throw'||d.author?.id!==g.user.id)continue
      const r=eligibleSave(g,api,cast,stat,d)
      if(!r)continue
      const old=links.get(d.id)
      if(old&&old.stamp!==r.stamp)continue
      if(!old&&[...links.values()].some(v=>v.cast===cast.id&&v.actor===r.actor))continue
      result.push({...r,linked:!!old})
    }
    return result
  }
  function toggle(cast,stat,prior){
    const now=entries(cast,stat).find(x=>x.stamp===prior?.stamp)
    if(!now||now.d!==prior.d||cast!==prior.cast||now.t!==prior.t||now.source!==prior.source||now.linked!==prior.linked)return false
    if(now.linked)return links.delete(now.d.id)
    if(links.size>=64)return false
    links.set(now.d.id,{stamp:now.stamp,cast:cast.id,actor:now.actor,castRev:rev(cast),rollRev:rev(now.d)})
    return true
  }
  async function open(cast,button){
    const stat=button.dataset.save
    const valid=()=>button.isConnected&&button.dataset.save===stat&&
      button.closest('[data-message-id]')?.dataset.messageId===cast.id&&canReviewSpell(g,cast)
    if(!valid())return warn()
    const rows=entries(cast,stat)
    if(!rows.length)return ui.notifications.info(tr('noSaves'))
    const list=rows.map((r,i)=>'<label><input type="radio" name="choice" value="'+i+'" required>'+
      '<span><strong>'+label(r.linked?'unlinkSave':'linkSave')+' · '+esc(r.t.name)+'</strong>'+
      '<small>'+label(r.outcome)+(r.reroll?' · '+label('keptRoll'):'')+' · '+
      esc(new Date(r.d.timestamp).toLocaleTimeString())+' · '+esc(r.d.id.slice(-5))+'</small></span></label>').join('')
    const form=await panel(tr('mySaves'),'<strong>'+label('castTime')+' '+esc(new Date(cast.timestamp).toLocaleTimeString())+
      ' · '+esc(cast.id.slice(-5))+'</strong><p>'+label('saveHint')+'</p>'+
      '<fieldset class="kpp-saves"><legend>'+label('saveChoice')+'</legend>'+list+'</fieldset>','confirm',520)
    if(!form)return
    if(!valid()||!form.choice||!toggle(cast,stat,rows[Number(form.choice)]))return warn()
    ui.notifications.info(tr(rows[Number(form.choice)].linked?'saveRemoved':'saveAdded'))
  }
  return {entries,toggle,open,clear:()=>links.clear()}
}
