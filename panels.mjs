import {excluded} from './ghost.mjs'
import {states} from './detection.mjs'

export const esc = x => String(x ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
export const tr = key => game.i18n.localize('KPP.'+key)
export const label = key => esc(tr(key))
export const icon = name => '<i class="fa-solid fa-'+name+'" aria-hidden="true"></i>'
export const value = k => label(k ?? 'unknown')
const note = key => '<p class="kpp-note">'+label(key)+'</p>'
export function warn() { ui.notifications.warn(tr('unavailable')) }

export function select(name,title,choices,initial,required=true) {
  const options = choices.map(opt => {
    const [id,text] = Array.isArray(opt) ? opt : [opt,tr(opt)]
    return '<option value="'+esc(id)+'"'+(initial === id?' selected':'')+'>'+esc(text)+'</option>'
  })
  return '<label class="kpp-field"><span>'+label(title)+'</span><select name="'+name+'"'+
    (required?' required':'')+'><option value="">'+label('choose')+'</option>'+options.join('')+'</select></label>'
}

const openPanels=new Map()
export function dismissPanels(doc) {
  for (const [dialog,subjects] of openPanels) if (!doc || subjects.has(doc)) void dialog.close()
}
async function waitPanel(config) {
  const user=game.user, scene=globalThis.canvas?.scene
  const subjects=new Set([...(globalThis.canvas?.tokens?.controlled ?? []),...(user.targets ?? [])].map(t=>t.document))
  let current
  try {
    const result=await foundry.applications.api.DialogV2.wait({...config,render:(event,dialog)=>{
      current=dialog
      openPanels.set(dialog,subjects)
      config.render?.(event,dialog)
    }})
    return game.socket?.connected!==false && game.user===user && globalThis.canvas?.scene===scene ? result : null
  } finally {openPanels.delete(current)}
}

// DialogV2 accepts an attribute-free div. Dynamic values always go through esc.
export async function panel(title,html,ok='apply',width=435) {
  const content=document.createElement('div')
  content.innerHTML='<section class="kpp kpp-panel">'+html+'</section>'
  return waitPanel({
    window:{title},position:{width:Math.min(width,innerWidth-30)},content,rejectClose:false,
    buttons:[
      {action:'cancel',label:tr('cancel'),type:'button',callback:()=>false},
      {action:'accept',label:tr(ok),icon:'fa-solid fa-check',default:true,
        callback:(_e,button)=>Object.fromEntries(new FormData(button.form))}
    ]
  })
}

export function pairHeader(a,b,r) {
  const metric = (key,val) => '<div><dt>'+label(key)+'</dt><dd>'+val+'</dd></div>'
  return '<header class="kpp-heading">'+icon('eye')+'<div><strong>'+esc(a.name)+' → '+esc(b.name)+'</strong>'+
    '<small>'+label('observer')+' → '+label('subject')+' · '+label('revision')+' '+r.revision+'</small></div></header>'+
    '<dl class="kpp-metrics">'+metric('calculated',value(r.calculated))+metric('applied',value(r.applied))+
    metric('sight',value(r.sight === null?'unknown':r.sight?'visible':'blocked'))+
    metric('native',value(r.native ?? 'none'))+'</dl>'+
    (r.override?'<div class="kpp-ruling">'+icon('thumbtack')+label('override')+' · '+value(r.override)+'</div>':'')+
    (r.correction?'<div class="kpp-note">'+label('corrected')+' · '+value(r.correction)+'</div>':'')+
    (r.source?'<div class="kpp-note">'+label('source')+' · '+value(r.source)+'</div>':'')
}

export async function managePair(a,b,r,apply) {
  const choices=['correct','override',...(r.override?['clear']:[]),'discover']
  const form=await panel(tr('manage'),pairHeader(a,b,r)+select('type','decision',choices)+
    select('state','awareness',states,r.applied,false)+note('permanent')+note('discovery')+note('local'))
  if (!form) return null
  if (!choices.includes(form.type) || (['correct','override'].includes(form.type) && !states.includes(form.state))) return warn()
  return apply(form)
}

export async function menu(title,heading,subtitle,symbol,items) {
  const content=document.createElement('div')
  const button = ([key,glyph,detail],i) => '<button type="button" class="kpp-action" data-kpp-choice="'+i+'">'+
    icon(glyph)+'<span><strong>'+label(key)+'</strong><small>'+label(detail)+'</small></span>'+icon('chevron-right')+'</button>'
  content.innerHTML='<section class="kpp kpp-panel"><header class="kpp-heading">'+icon(symbol)+
    '<div><strong>'+esc(heading)+'</strong><small>'+esc(subtitle)+'</small></div></header>'+
    '<div class="kpp-menu">'+items.map(button).join('')+'</div></section>'
  let chosen=null
  await waitPanel({
    window:{title},position:{width:Math.min(375,innerWidth-30)},content,rejectClose:false,
    buttons:[{action:'cancel',label:tr('cancel'),type:'button',callback:()=>false}],
    render:(_event,dialog) => {
      for (const el of dialog.element.querySelectorAll('[data-kpp-choice]')) el.onclick=()=>{
        if (chosen !== null) return
        chosen=items[Number(el.dataset.kppChoice)]?.[0]
        void dialog.close()
      }
    }
  })
  return chosen
}

export function owned(t) {
  return !!(globalThis.canvas?.ready && t?.id && canvas.tokens.get(t.id) === t &&
    t.document.parent === canvas.scene && !excluded(t.document) && t.isOwner && t.actor?.isOwner &&
    t.actor?.isOfType?.('creature') && game.socket?.connected !== false)
}

export function doorMenu({open,token,confirm}) {
  if (!owned(token) || typeof open !== 'boolean' || typeof confirm !== 'function') return false
  const action = open?'close':'open'
  menu(tr('door'),tr('door'),token.name+' · '+tr(open?'opened':'closed'),open?'door-open':'door-closed',
    [[action,open?'door-closed':'door-open',open?'closeDoor':'openDoor']]).then(async choice=>{
    if (choice !== action) return
    if (!owned(token) || !await confirm()) ui.notifications.warn(tr('staleDoor'))
  }).catch(warn)
  return true
}

const actionList=[['hide','user-ninja','rollHide'],['seek','magnifying-glass','rollSeek'],['sneak','shoe-prints','rollSneak']]
const rolling = new WeakSet()
export async function actions(t=canvas.tokens.controlled[0]) {
  if (!owned(t) || canvas.tokens.controlled.length!==1 || !t.controlled) return ui.notifications.info(tr('actorRequired'))
  if (rolling.has(t)) return
  rolling.add(t)
  try {
    const skill = action => t.actor.getStatistic?.(action==='seek'?'perception':'stealth')
    const available=actionList.filter(([action]) => typeof skill(action)?.check?.roll === 'function')
    if (!available.length) return warn()
    const choice=await menu(tr('actions'),t.name,tr('actions'),'user-ninja',available)
    if (!choice) return
    if (!owned(t) || !t.controlled || canvas.tokens.controlled.length!==1 || !available.some(([k])=>k===choice)) return warn()
    const traits = choice==='seek'?['concentrate','secret']:choice==='sneak'?['move','secret']:['secret']
    return await skill(choice).check.roll({action:choice,token:t.document,extraRollOptions:['action:'+choice,'secret'],
      traits,messageMode:'blind',skipDialog:false})
  } finally {rolling.delete(t)}
}
