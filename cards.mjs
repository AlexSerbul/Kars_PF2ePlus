import {excluded} from './ghost.mjs'
import {paintPortrait} from './portraits.mjs'
import {saveNotes,canReviewSpell} from './saves.mjs'
import {athleticReview,reviewAthletics} from './inspect.mjs'
import {currentPair, pairKey, states} from './detection.mjs'
import {nativeAction} from './stealth.mjs'
import {esc, tr, label, icon, panel, pairHeader, select, value, warn} from './panels.mjs'

const degrees = ['criticalSuccess','success','failure','criticalFailure']
const symbols = {hide:'user-ninja',seek:'magnifying-glass',sneak:'shoe-prints'}
const direction = (action,t,other) => action === 'seek' ? [t,other] : [other,t]
const heading = (action,t) => '<header class="kpp-title">'+icon(symbols[action])+'<strong>'+label(action)+
  ' — '+esc(t.name)+'</strong><small>'+label('private')+'</small></header>'
const button = (action,text,symbol) => '<button type="button" class="kpp-button" data-kpp="'+action+'">'+
  icon(symbol)+'<span>'+label(text)+'</span></button>'
const tag = text => '<span class="kpp-tag">'+label(text)+'</span>'
const note = key => '<p class="kpp-note">'+label(key)+'</p>'

export function resultsHTML({action,token,rows,plan,used}) {
  const body=rows.map(({other,entry,current},index)=>{
    const degree=degrees.includes(entry.degree)?entry.degree:'unknown'
    const newer=current.revision!==entry.revision
    return '<div class="kpp-row"><div class="kpp-target"><span>'+label(action==='seek'?'subject':'observer')+'</span> '+
      '<button type="button" class="kpp-link" data-kpp="pair-'+index+'" title="'+label('details')+'">'+esc(other.name)+'</button></div>'+
      '<div class="kpp-result"><span class="kpp-'+degree+'">'+label(degree)+'</span> · '+value(entry.state)+'</div>'+
      (current.override?tag('override'):'')+(newer?'<small> '+label('live')+' · '+value(current.applied)+'</small>':'')+'</div>'
  }).join('')
  const waiting=action==='sneak' && !plan
  return heading(action,token)+body+
    (plan&&!plan.moved?note('move'):'')+
    '<div class="kpp-buttons">'+
      (waiting && !used?button('prepare','prepare','shoe-prints'):'')+
      (!waiting && (!plan || plan.moved)?button('review',rows.length?'another':'reviewCheck','clipboard-check'):'')+
      (plan?button('close','finish','check'):'')+'</div>'
}

// Resolve the current placed token only. No scene scans or geometry at Chat render.
export function checkModel(message,board,store,detection) {
  if (!store.active() || !board?.ready || !message?.speaker?.token || !message.isContentVisible ||
      !message.visible || message.speaker.scene !== board.scene?.id) return null
  const token=board.tokens.get(message.speaker.token)
  if (!token?.actor?.isOfType?.('creature') || excluded(token.document) || token.document.parent !== board.scene ||
      message.speaker.actor && token.actor.id !== message.speaker.actor) return null
  const action=nativeAction(message,token)
  if (!action) return null
  const data=store.current()
  if (!data) return null
  const rows=[]
  for (const [key,entry] of Object.entries(data.results?.[message.id] ?? {})) {
    const ids=JSON.parse(key)
    const other=board.tokens.get(ids[action==='seek'?1:0].split('.').at(-1))
    const [a,b]=direction(action,token,other)
    if (!currentPair(board,a,b) || pairKey(a,b)!==key) continue
    const current=detection.get(a,b)
    if (current) rows.push({other,entry,current})
  }
  const plan=data.moves?.[token.document.uuid]
  const active=plan?.id===message.id ? plan : null
  const used=!!data.used?.includes(message.id)
  if (action==='sneak' && !active && (plan || used) && !rows.length) return null
  return {token,action,rows,plan:active,used}
}

async function reviewCheck(api,message,model,guard) {
  const {token,action,rows}=model
  const candidates=canvas.tokens.placeables.filter(t=>currentPair(canvas,t,token) && !rows.some(r=>r.other===t))
  if (!candidates.length) return ui.notifications.info(tr('noOthers'))
  const title=tr('review')+' · '+tr(action)
  const selected=candidates.findIndex(t=>game.user.targets.has(t))
  const pick=await panel(title,heading(action,token)+select('idx',action==='seek'?'subject':'observer',
    candidates.map((t,i)=>[String(i),t.name]),selected>=0?String(selected):undefined),'next')
  if (!pick) return
  const [a,b]=direction(action,token,candidates[pick.idx])
  if (!guard() || !currentPair(canvas,a,b)) return warn()
  const seek=action==='seek', sneak=action==='sneak'
  const cover = action==='hide' ? api.cover(a,b) : null
  const r=api.detection.get(a,b)
  if (!r) return warn()
  const ctx=message.flags.pf2e.context
  const outcome=ctx.target?.token===(seek?b:a).document.uuid?ctx.outcome:null
  const coverChoices=[['none',tr('noCover')],'Lesser','Standard','Greater','Blocked']
  const form=await panel(title,pairHeader(a,b,r)+note('adjudicate')+
    select('prior','prior',states,sneak?null:r.calculated)+select('degree','degree',degrees,outcome)+
    (seek?(r.sight===null?select('sight','sight',['yes','no']):''):
      select('grade',sneak?'endCover':'cover',coverChoices,cover?(cover.grade||'none'):null)+
      '<label class="kpp-check"><input type="checkbox" name="concealed">'+label('concealed')+'</label>')+
    (sneak?select('maintained','maintained',['yes','no'])+
      '<label class="kpp-check"><input type="checkbox" name="endpoint" required>'+label('endpoint')+'</label>':''),'next')
  if (!form) return
  if (!guard() || r.stamp!==api.detection.get(a,b)?.stamp) return warn()
  const proposal=api.stealth.review(a,b,message.id,{prior:form.prior,degree:form.degree,
    sees:form.sight==='yes',cover:form.grade==='none'?'':form.grade,concealed:!!form.concealed,
    maintained:form.maintained?form.maintained==='yes':undefined,endpointConfirmed:!!form.endpoint})
  if (!proposal?.state) return ui.notifications.info(tr('more'))
  const accept=await panel(title,pairHeader(a,b,r)+'<div class="kpp-row"><strong>'+label('proposal')+
    '</strong><div>'+value(proposal.prior)+' → '+value(proposal.state)+' · '+value(proposal.degree)+'</div></div>'+note('local'))
  if (!accept) return
  if (!guard()) return warn()
  await proposal.apply()
}

async function act(api,message,model,action,guard) {
  const {token,rows}=model
  if (action==='review') return reviewCheck(api,message,model,guard)
  if (action==='prepare') {
    const feet=api.adapter.speed(token,'land')/2
    const input=await panel(tr('prepare'),heading('sneak',token)+
      '<label class="kpp-field"><span>'+label('allowance')+'</span><input type="number" step="any" min="0.01" name="feet" required value="'+
      esc(feet)+'"></label>'+note('preview'),'prepare')
    if (input && guard()) await api.stealth.prepare(token,message.id,Number(input.feet))
  } else if (action==='close') {
    if (await panel(tr('finish'),heading('sneak',token)+note('finishHint'),'finish') && guard())
      await api.stealth.close(token,message.id)
  } else if (action.startsWith('pair-')) {
    const row=rows[Number(action.slice(5))]
    if (row) await api.detection.manage(...direction(model.action,token,row.other))
  }
}

// Only the active GM can associate the private request with a placed token.
function requestName(row,i) {
  const board=globalThis.canvas
  const fallback=label('request')+' '+(i+1)
  if (!game.user.isActiveGM || !board?.ready || !row.target.startsWith('Scene.'+board.scene.id+'.Token.')) return fallback
  const t=board.tokens.get(row.target.split('.').at(-1))
  if (!t || excluded(t.document) || t.document.uuid!==row.target) return fallback
  const doc=game.messages.get(row.messageId || row.cardId)
  const ctx=doc?.flags?.pf2e?.context
  const verified=doc?.visible && doc.isContentVisible && doc.isRoll && doc.speaker?.actor===row.actorId &&
    ctx?.target?.token===row.target && degrees.includes(ctx.outcome)
  return esc(t.name)+(verified?' · <span class="kpp-'+ctx.outcome+'">'+value(ctx.outcome)+'</span>':'')
}

function decisionHTML(rows,inbox) {
  if (!rows.length && !inbox.length) return ''
  const controls=inbox.map((_,i)=>button('claim-'+i,'claim','hand')).join('')
  return '<div class="kpp-decisions"><strong>'+label('decisions')+'</strong>'+
    rows.map((row,i)=>'<div class="kpp-row"><strong>'+requestName(row,i)+'</strong> · '+
      value(row.status)+'<small>'+label('owner')+' · '+esc(game.users.get(row.owner)?.name ?? tr('unknown'))+'</small>'+
      (['pending','claimed','failed','review','resolved'].includes(row.status)?
        button('inspect-'+i,'show','list-check'):'')+'</div>').join('')+controls+'</div>'
}

async function requestAction(decisions,row,guard,owner) {
  const choices=[]
  if (row.status==='pending' && row.owner===owner) choices.push(row.owner===game.user.id?'claim':'offer')
  if (row.status==='resolved') choices.push('finishRequest')
  else {
    if (row.owner!==owner) choices.push('route')
    choices.push('cancelRequest')
  }
  const input=await panel(tr('decisions'),'<strong>'+value(row.status)+'</strong> · '+
    esc(game.users.get(row.owner)?.name)+note('decisionHint')+select('type','decision',choices)+
    (['failed','review'].includes(row.status)?note('retryHint'):''),'confirm')
  if (!input) return
  if (!guard() || !choices.includes(input.type)) return warn()
  if (input.type==='offer') return decisions.offer(row)?ui.notifications.info(tr('sent')):warn()
  await decisions.change(row,{type:({finishRequest:'complete',cancelRequest:'cancel'})[input.type] ?? input.type})
}

export function chatUI(game,api,store,prompts,fear) {
  const roots=new Map()
  const notes=saveNotes(game,api)
  const busy=new WeakSet()
  const decisions=api.events.decisions
  function canIdentify(actor,token){
    if(actor.isOwner || !store.head()) return true
    const target=token?.object
    return !!target && globalThis.canvas?.tokens?.placeables?.some(t=>
      t.isOwner && api.adapter.identifiable(t,target))
  }
  function draw(message,root) {
    root.querySelectorAll('.kpp-card').forEach(node=>node.remove())
    const content=root.querySelector('.message-content')
    const guard=()=>game.messages.get(message.id)===message && !!api.events.get(message.id)
    if (!content || !guard()) return
    const model=checkModel(message,globalThis.canvas,store,api.detection)
    const requests=game.user.isActiveGM?prompts.forCard(message.id):[]
    const inbox=game.user.isGM?[]:decisions.inbox().filter(p=>p.cardId===message.id)
    const fearRow=fear?.forCard(message)
    const athletic=athleticReview(game,api,message)
    const saveButton=canReviewSpell(game,message)?content.querySelector('button[data-action="spell-save"][data-save]'):null
    if (!saveButton && !athletic && !model && !requests.length && !inbox.length && !fearRow) return
    const card=document.createElement('section')
    card.className='kpp kpp-card'
    card.innerHTML=(model?resultsHTML(model):'')+decisionHTML(requests,inbox)+(fearRow?fear.panel.summary(fearRow):'')+
      (saveButton?button('saveNotes','mySaves','bookmark'):'')+
      (athletic?button('athletics','athleticReview','person-running'):'')
    const dice=content.querySelector('.dice-roll')
    if (dice) dice.before(card)
    else content.append(card)
    card.addEventListener('click',async event=>{
      const el=event.target.closest('button[data-kpp]')
      if (!el) return
      event.preventDefault()
      event.stopPropagation()
      if (busy.has(message) || !card.isConnected || !guard()) return
      const key=el.dataset.kpp
      busy.add(message)
      el.disabled=true
      try {
        if(key==='saveNotes'&&saveButton)await notes.open(message,saveButton)
        else if(key==='athletics'&&athletic)await reviewAthletics(game,api,message,athletic)
        else if (key==='fear' && fearRow) {
          await fear.panel.open(fearRow.id).catch(fear.panel.error)
        } else if (key.startsWith('claim-')) {
          const ticket=inbox[Number(key.slice(6))]
          if (!ticket || !decisions.claim(ticket.attemptId)) warn()
          else ui.notifications.info(tr('sent'))
        } else if (game.user.isActiveGM && key.startsWith('inspect-')) {
          await requestAction(decisions,requests[Number(key.slice(8))],guard,prompts.owner(requests[Number(key.slice(8))]))
        } else if (model && game.user.isActiveGM) await act(api,message,model,key,guard)
      } catch { warn() }
      finally {busy.delete(message);refresh(message.id)}
    })
  }
  function attach(message,root) {
    if (!message?.id || !root?.querySelector) return
    for (const [ref] of roots) if (!ref.deref() || ref.deref()===root) roots.delete(ref)
    roots.set(new WeakRef(root),message.id)
    draw(message,root)
    // PF2e prepends its portrait after Foundry fires renderChatMessageHTML.
    setTimeout(()=>paintPortrait(game,game.messages.get(message.id),root,canIdentify),0)
  }
  function refresh(id,portraitsOnly=false) {
    for (const [ref,key] of roots) {
      const root=ref.deref()
      if (!root) {roots.delete(ref);continue}
      if (id && key!==id) continue
      const message=game.messages.get(key)
      paintPortrait(game,message,root,canIdentify)
      if (portraitsOnly) continue
      if (message) draw(message,root)
      else root.querySelectorAll('.kpp-card').forEach(node=>node.remove())
    }
  }
  return {attach,refresh,refreshPortraits:id=>refresh(id,true),clearNotes:notes.clear}
}
