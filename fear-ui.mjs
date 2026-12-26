import {excluded} from './ghost.mjs'
import {panel,select,icon,esc,tr,label} from './panels.mjs'
import {scare,demoralize,knowledge,actions,permitted,feat,requireThat,understands} from './fear-policy.mjs'

const note=k=>'<p class="kpp-note">'+label(k)+'</p>'
const block=html=>'<div class="kpp-row">'+html+'</div>'
const yesNo=(name,k)=>select(name,k,['yes','no'])
const check=k=>'<label class="kpp-check"><input name="'+k+'" type="checkbox" required>'+label(k)+'</label>'
const effect=r=>[r.dead?'dead':r.blocked?'blockedDeath':null,r.timed].filter(Boolean).map(label)
  .concat(r.frightened?[label('frightened')+' '+r.frightened]:[],r.self?[label('selfFear')]:[]).join(' · ')||label('unaffected')
const notice=k=>ui.notifications.info(tr(k))
const error=()=>ui.notifications.warn(tr('unavailable'))
const labels={apply:'apply',cancel:'cancelRequest',undo:'undoFear',retry:'retryFear',replace:'replacement',recover:'bindFear'}
const name=r=>r.role==='save'?tr('fortitude'):tr(r.action)
function details(r) {
  return '<div class="kpp-title">'+icon('ghost')+'<strong>'+esc(name(r))+'</strong><small>'+label(r.status==='review'?'yourDecision':r.status)+'</small></div>'+
    (r.total!=null?block(label('total')+' '+esc(r.total)):'')+
    (r.effects??[]).map((result,i)=>block((r.effects.length>1?(i+1)+' · ':'')+
      '<strong>'+label(r.degrees[i])+'</strong> · '+effect(result))).join('')
}
export function fearUI(api) {
  async function start(a,targets,action) {
    const modes=['voice']
    if (action===demoralize && feat(a.actor,'intimidating-glare')) modes.push('glare')
    if (action===demoralize && feat(a.actor,'intimidating-prowess')) modes.push('menace')
    const languages=[...a.actor.languages??a.actor.system.details?.languages?.value??[]]
    const heading=block('<strong>'+esc(a.name)+' → '+targets.map(t=>esc(t.name)).join(', ')+'</strong>')
    const opts=await panel(tr(action),heading+block(label('cost')+' '+actions[action].cost+' · '+label('immunity')+' '+actions[action].seconds+' s')+
      (modes.length>1?select('mode','mode',modes,'voice'):'')+
      (action!==knowledge?select('speech','speech',languages.map(k=>[k,game.i18n.localize(CONFIG.PF2E.languages?.[k]??k)])
        .concat([['-',tr('noSpeech')]]),languages.length===1?languages[0]:null,false):'')+
      (game.user.isGM?note('secretHint'):select('sharing','sharing',['publicRoll','privateRoll'],'publicRoll')+note('publicHint')),'next')
    if (!opts) return
    const mode=opts.mode??'voice',speech=opts.speech||undefined
    const answers=[]
    if (action!==knowledge) {
      const b=targets[0]
      const facts={aware:true,menace:mode==='menace'}
      const keys=[]
      if (action===scare) keys.push('perceived')
      if (mode==='glare') keys.push('visual')
      else keys.push('hears')
      if (mode==='voice' && (!speech || understands(a.actor,b.actor,speech)===null)) keys.push('understands')
      const input=await panel(tr(action),heading+note('senseHint')+
        keys.map(k=>yesNo(k,'fact'+k)).join('')+note('penaltyHint'),'rollCheck')
      if (!input) return
      for (const k of keys) facts[k]=input[k]==='yes'
      answers.push(facts)
    }
    requireThat(a===canvas.tokens.controlled[0] && a.isOwner && targets.length===game.user.targets.size &&
      targets.every(t=>game.user.targets.has(t)))
    await api().request(action,{answers,mode,speech,public:opts.sharing==='publicRoll'})
  }
  async function open(id) {
    const r=api().list().find(entry=>entry.id===id)
    requireThat(r)
    const options=r.controls.map(k=>[k,tr(labels[k]??(r.role==='save'?'rollSave':'rollCheck'))])
    const input=await panel(name(r),details(r)+(options.length?select('command','decision',options,options.length===1?options[0][0]:null):''),options.length?'next':'close')
    if (!input || !r.controls.includes(input.command)) return
    const cmd=input.command, death=cmd==='apply' && r.effects?.some(e=>e.dead)
    if (['apply','undo','retry','replace','cancel'].includes(cmd)) {
      const message=cmd==='apply'?note('grantHint')+(death?check('deathConsent'):''):
        cmd==='retry'?check('noEvidence'):cmd==='undo'?check('undoHint'):cmd==='replace'?note('replaceHint'):note('cancelHint')
      const confirmation=await panel(tr(labels[cmd]),details(r)+message,'confirm')
      if (!confirmation || death && !confirmation.deathConsent || cmd==='retry' && !confirmation.noEvidence) return
    }
    await api().command(r,cmd,{confirmed:cmd==='retry',death})
  }
  async function menu() {
    const a=canvas.tokens.controlled[0]
    const options=a?.isOwner && !excluded(a.document) && canvas.tokens.controlled.length===1 ?
      Object.keys(actions).filter(k=>permitted(a.actor,k)).map(k=>[k,tr(k)]):[]
    for (const r of api().list().reverse()) {
      const t=canvas.tokens.get(r.actor)
      options.push(['id-'+r.id,t.name+' · '+name(r)+' · '+tr(r.status)])
    }
    if (!options.length) return notice('actorRequired')
    const targets=[...game.user.targets]
    const input=await panel(tr('fear'),note('fearHelp')+select('key','decision',options),'next')
    if (!input) return
    if (input.key.startsWith('id-')) return open(input.key.slice(3))
    requireThat(targets.length && targets.every(t=>!excluded(t.document) && (game.user.isGM || t.isVisible)))
    return start(a,targets,input.key)
  }
  const summary=r=>block(details(r)+(r.controls.length?'<button class="kpp-button" type="button" data-kpp="fear">'+
    icon('ghost')+label('show')+'</button>':''))
  // The local queue holds private and pre-roll prompts without a replicated
  // whisper. Public submissions use the existing native message.
  function draw() {
    const form=globalThis.ui?.chat?.element?.querySelector?.('.chat-form')
    if (!form) return
    form.querySelector('.kpp-local')?.remove()
    const entries=api().list().filter(r=>!r.card && r.controls.length)
    if (!entries.length) return
    const area=document.createElement('section')
    area.className='kpp kpp-card kpp-local'
    for (const r of entries) {
      const row=document.createElement('div')
      row.innerHTML=summary(r)
      row.querySelector('button').onclick=()=>open(r.id).catch(error)
      area.append(row)
    }
    form.prepend(area)
  }
  Hooks.on('renderChatLog',()=>queueMicrotask(draw))
  return {menu,open,notice,error,draw,summary}
}
