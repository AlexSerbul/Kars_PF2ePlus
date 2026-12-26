import {excluded,ghostChange} from './ghost.mjs'
import {allowAction,conflicts} from './compatibility.mjs'
import {createVault,moduleId} from './vault.mjs'
import {controller} from './attempts.mjs'
import {currentPair} from './detection.mjs'
import {actions,scare,knowledge,inspect,adjudicate,immune,immuneKey,immuneUntil,outcome,requireThat} from './fear-policy.mjs'
import {rollNative,placement,tokenAt,readRoll,resolveNative,marked} from './fear-native.mjs'
import {grants,grant,canUndo,undo} from './fear-effects.mjs'

const channel='module.'+moduleId
const random=()=>foundry.utils.randomID()
const terminal=r=>['applied','cancelled','reverted'].includes(r.status)
const cardIds=r=>[r.check?.message,r.save?.message,...r.history.map(h=>h.message)].filter(Boolean)
const participants=r=>[tokenAt(canvas,r.source),...r.targets.map(t=>tokenAt(canvas,t))]
const stamp=ts=>JSON.stringify(ts.map(t=>[t.document.uuid,t.actor.uuid,t.document._stats?.modifiedTime,t.actor._stats?.modifiedTime]))
const usable=(user,t)=>user?.active && (user.isGM || t?.actor?.testUserPermission(user,'OWNER'))
const own=(r,index=0)=>participants(r)[index].actor
const activeRole=r=>['ready','rolling','interrupted'].includes(r.status)?r.stage:'check'
const ownToken=(r,role)=>role==='check'?r.source:r.targets[0]
const findRolls=(game,nonce)=>game.messages.contents.filter(m=>marked(m,nonce))
function authorized(game,r,role=activeRole(r)) {
  return controller(game.users,own(r,role==='save'?1:0),r.initiator,game.users.activeGM?.id)
}
function replacement(game,r) {
  for (const stage of ['check','save']) {
    const prev=r[stage]
    if (!prev?.message || game.messages.has(prev.message)) continue
    const docs=findRolls(game,prev.nonce)
    if (docs.length===1 && docs[0].flags.pf2e.context.isReroll && !r.history.some(h=>h.message===docs[0].id)) return stage
  }
  return null
}
function evidence(game,r) {
  for (const result of [r.check,r.save]) {
    if (!result?.message) continue
    const doc=game.messages.get(result.message)
    requireThat(doc?.isContentVisible && marked(doc,result.nonce) && doc._stats?.modifiedTime===result.stamp &&
      doc.rolls[0].total===result.proof.total && doc.author?.id===result.author,'changed')
  }
}
function results(r,ts) {
  return r.check.comparisons.map(({degree},i)=>{
    const actor=ts[i+1].actor
    return outcome(r.action,degree,{fortitude:r.save?.comparisons[0].degree,retreat:r.retreat,deathImmune:immune(actor,['death'])})
  })
}
export function createFear(game,events,detection,invalidate,ui,native=rollNative,resolve=resolveNative) {
  const owned=id=>{const t=canvas.tokens.get(id);return t?.actor?.isOwner && !excluded(t.document)}
  const tickets=new Map(), local=new Map(), used=new Set()
  const vault=createVault(game,()=>{invalidate();schedule()},null,'fearGeneration')
  const rows=()=>Object.values(vault.current()?.actions??{}).filter(r=>r.scene===globalThis.canvas?.scene?.id)
  const get=id=>vault.current()?.actions[id]
  const ready=()=>game.socket?.connected && globalThis.canvas?.ready && !!game.users.activeGM
  const connected=id=>game.users.get(id)?.active
  let queue=Promise.resolve(), timer
  const enqueue=f=>{const task=queue.then(f);queue=task.catch(()=>{});return task}
  const notify=r=>{
    for (const id of cardIds(r)) if (game.messages.has(id)) events.observe(game.messages.get(id),'update')
    invalidate()
  }
  async function update(ref,mutate) {
    await vault.commit(data=>{
      const prev=data.actions[ref.id]
      requireThat(prev && prev.revision===ref.revision && prev.scene===canvas.scene.id)
      const next=structuredClone(prev)
      mutate(next)
      next.revision++
      return {...data,actions:{...data.actions,[prev.id]:next}}
    })
    const next=get(ref.id)
    notify(next)
    return next
  }
  function address(r) {
    const stage=replacement(game,r)??activeRole(r)
    return {stage,to:authorized(game,r,stage)}
  }
  function view(r,to) {
    const replaced=replacement(game,r), {stage,to:owner}=address(r)
    const source=authorized(game,r,'check')
    if (owner!==to && (source!==to || terminal(r) && !replaced)) return null
    const mine=owner===to, role=mine?stage:'check', who=ownToken(r,role)
    const controls=[]
    if (!mine && replaced==='save' && r.status==='applied') controls.push('undo')
    if (mine) {
      if (replaced==='save' && source!==to && r.status==='applied') {
        // The acting user withdraws their grants before the save can be replaced.
      } else if (replaced && ['ready','review','reverted','applied'].includes(r.status)) controls.push('replace')
      else if (r.status==='ready') controls.push('roll','cancel')
      else if (r.status==='review') controls.push('apply','cancel')
      else if (r.status==='applied') controls.push('undo')
      else if (['rolling','interrupted'].includes(r.status)) {
        if (findRolls(game,r.nonce).length) controls.push('recover')
        else controls.push('retry')
      }
    }
    const card=(mine && replaced?findRolls(game,r[replaced].nonce)[0]?.id:null) ??
      (role==='save'?r.save?.message:null)??r.check?.message
    const entry={id:r.id,revision:r.revision,ticket:r.nonce,role,actor:who.id,action:r.action,
      status:mine || replaced?r.status:'waitingSave',controls,card,scene:r.scene}
    if (r[role] && r[role].author===to) entry.total=r[role].proof.total
    if (role==='check' && r.check && ['review','applied','reverted'].includes(r.status)) {
      entry.effects=r.results
      entry.degrees=r.check.comparisons.map(x=>x.degree)
    }
    return entry
  }
  function deliver(to,payload) {
    const data={...payload,fear:2,to}
    if (to===game.user.id) return client(data,game.user.id)
    if (connected(to)) game.socket.emit(channel,data,{recipients:[to]})
  }
  function sync(to) {
    if (!vault.active() || !ready()) return
    const groups=new Map()
    for (const r of rows()) {
      try {
        const recipients=to?[to]:[...new Set([address(r).to,authorized(game,r,'check')])]
        for (const id of recipients) {
          const entry=view(r,id)
          if (entry) {
            if (!groups.has(id)) groups.set(id,[])
            groups.get(id).push(entry)
          }
        }
      } catch { /* Unavailable or deleted placements never become another user's control. */ }
    }
    for (const id of to?[to]:new Set([...groups.keys(),...previous])) {
      if (id) deliver(id,{op:'state',scene:canvas.scene.id,generation:vault.head(),rows:groups.get(id)??[]})
    }
    if (!to) previous=new Set(groups.keys())
  }
  let previous=new Set()
  function schedule() {
    clearTimeout(timer)
    timer=setTimeout(()=>{if (ready()) vault.active()?sync():send({op:'sync'})},100)
  }
  function send(payload) {
    requireThat(ready())
    const packet={...payload,fear:2,scene:canvas.scene.id}
    if (vault.active()) return dispatch(packet,game.user.id)
    game.socket.emit(channel,packet,{recipients:[game.users.activeGM.id]})
  }
  async function begin(p,sender) {
    const user=game.users.get(sender), a=canvas.tokens.get(p.source)
    requireThat(Object.hasOwn(actions,p.action) && a && usable(user,a) && Array.isArray(p.targets) &&
      p.targets.length && p.targets.length<=100 && typeof p.id==='string' && /^[a-zA-Z0-9]{16}$/.test(p.id))
    if (get(p.id)) return
    if (!allowAction(game,p.action))return deliver(sender,{op:'denied',overlap:true})
    const bs=p.targets.map(id=>canvas.tokens.get(id))
    requireThat(bs.every(t=>currentPair(canvas,a,t)) && new Set(bs.map(t=>t.actor.uuid)).size===bs.length &&
      (bs.length===1 || p.action===knowledge && a.actor.getStatistic('occultism').rank>=4))
    const mode=['voice','glare','menace'].includes(p.mode)?p.mode:'voice'
    const speech=typeof p.speech==='string'?p.speech.slice(0,75):undefined
    const facts=bs.map((b,i)=>{
      const perception=detection.get(a,b)
      requireThat(perception && (user.isGM || !['unnoticed','undetected'].includes(perception.applied)))
      const check=inspect(a,b,p.action,detection.get,mode,speech)
      return adjudicate(p.action,check,p.answers?.[i])
    })
    const keys=bs.map(b=>immuneKey(p.action,a.actor.uuid,b.actor.uuid))
    const r={id:p.id,nonce:random(),revision:1,scene:p.scene,action:p.action,stage:'check',source:placement(a),
      targets:bs.map(placement),initiator:sender,status:'ready',keys,until:0,history:[],receipts:[],
      public:p.public===true && !user.isGM,penalty:facts[0].penalty,traits:facts[0].traits,
      menace:facts[0].facts.menace===true,retreat:facts[0].retreat,stamp:stamp([a,...bs]),facts}
    await vault.commit(data=>{
      const prior=Object.values(data.actions)
      requireThat(!prior.some(x=>!terminal(x) && x.keys.some(k=>keys.includes(k))) &&
        !keys.some(k=>immuneUntil(prior,k,game.time.worldTime)),'temporary')
      return {...data,actions:{...data.actions,[r.id]:r}}
    })
    if (authorized(game,r)===sender) await permit(r,sender)
  }
  async function permit(ref,sender) {
    if (!allowAction(game,ref.action))return deliver(sender,{op:'denied',overlap:true})
    const row=await update(ref,r=>{
      requireThat(r.status==='ready' && authorized(game,r)===sender && !findRolls(game,r.nonce).length)
      if (r.stage==='check') requireThat(stamp(participants(r))===r.stamp)
      evidence(game,r)
      r.status='rolling';r.roller=sender;r.permit=random()
    })
    const {id,revision,stage,action,nonce,traits,permit}=row
    deliver(sender,{op:'permit',id,revision,stage,action,nonce,traits,permit,scene:row.scene,
      public:row.public && !game.users.get(sender).isGM,actor:ownToken(row,stage).id,
      penalty:stage==='check'?row.penalty:0,menace:stage==='check' && row.menace})
  }
  function attach(r,stage,author,nonce,doc,proof,reroll=false) {
    const ts=participants(r), t=stage==='save'?ts[1]:ts[0]
    const spec={...r,nonce,stage}
    if (doc) {
      requireThat(findRolls(game,nonce).length===1 && !r.history.some(h=>h.message===doc.id))
      proof=readRoll(doc,spec,t,author)
    } else requireThat(!reroll && !findRolls(game,nonce).length && proof && JSON.stringify(proof).length<1024)
    requireThat(proof.reroll===reroll)
    const comparisons=(stage==='check'?ts.slice(1):[ts[1]]).map(b=>resolve(spec,ts[0],b,proof))
    r[stage]={author,nonce,proof,comparisons,message:doc?.id,stamp:doc?._stats?.modifiedTime}
    if (stage==='check' && !r.until) {
      r.start=game.time.worldTime
      r.until=r.start+actions[r.action].seconds
    }
    r.nonce=random();r.permit=null;r.roller=null
    r.stage=stage
    r.results=results(r,ts)
    if (r.results[0].save) {r.stage='save';r.status='ready'}
    else r.status='review'
  }
  function acknowledge(ref,p,sender) {
    return update(ref,r=>{
      requireThat(r.status==='rolling' && r.roller===sender && r.permit===p.permit && authorized(game,r)===sender)
      if (p.cancelled) {r.status='interrupted';return}
      const doc=p.message?game.messages.get(p.message):null
      requireThat(!p.message || doc)
      if (r.stage==='check') requireThat(stamp(participants(r))===r.stamp)
      evidence(game,r)
      attach(r,r.stage,sender,r.nonce,doc,p.proof)
    })
  }
  const target=(r,c)=>participants(r).find(t=>t.actor.uuid===c.actor)?.actor
  async function apply(ref,death) {
    const ts=participants(ref)
    const commands=grants(ts[0].actor,ref.results.map((result,i)=>({target:ts[i+1].actor,result})))
    let row=await update(ref,r=>{
      requireThat(r.status==='review' && !r.receipts.length && ts.slice(1).every(t=>!t.actor.isDead && !immune(t.actor,r.traits)))
      requireThat(JSON.stringify(r.results)===JSON.stringify(results(r,ts)))
      evidence(game,r)
      requireThat(!commands.some(c=>c.slug==='dead') || death===true)
      r.status='applying'
    })
    for (const cmd of commands) {
      row=await update(row,r=>{r.intent=cmd})
      evidence(game,row)
      requireThat(vault.active() && get(row.id).revision===row.revision)
      const receipt=await grant(target(row,cmd),cmd,death===true)
      row=await update(row,r=>{r.receipts.push(receipt);delete r.intent})
    }
    return update(row,r=>{r.status='applied'})
  }
  async function revert(ref) {
    let row=await update(ref,r=>{
      requireThat(r.status==='applied' && !r.intent && r.receipts.every(c=>canUndo(target(r,c),c)),'manual')
      r.status='undoing'
    })
    while (row.receipts.length) {
      const receipt=row.receipts.at(-1)
      requireThat(vault.active() && get(row.id).revision===row.revision)
      await undo(target(row,receipt),receipt)
      row=await update(row,r=>{r.receipts.pop()})
    }
    return update(row,r=>{r.status='reverted'})
  }
  async function replace(ref,sender) {
    const stage=replacement(game,ref), prev=ref[stage]
    requireThat(stage && prev && authorized(game,ref,stage)===sender && sender===prev.author)
    const [doc]=findRolls(game,prev.nonce)
    const test=structuredClone(ref)
    attach(test,stage,sender,prev.nonce,doc,null,true)
    if (ref.status==='applied') {
      // An opponent cannot silently undo an activated effect. The initiating
      // controller has to withdraw those grants before accepting a new save.
      requireThat(authorized(game,ref,'check')===sender,'undoFirst')
      ref=await revert(ref)
    }
    await update(ref,r=>{
      requireThat(!r.receipts.length && !r.intent && replacement(game,r)===stage)
      r.history.push({...prev,reason:'superseded'})
      if (stage==='check' && r.save) {r.history.push({...r.save,reason:'retired'});delete r.save}
      attach(r,stage,sender,prev.nonce,doc,null,true)
    })
  }
  async function act(p,sender) {
    const current=ready() && vault.active() && p.scene===canvas.scene.id && connected(sender)
    // Background refreshes may outlive their scene while queued. No user prompt was attempted.
    if (p.op==='sync') {
      if (current) sync(sender)
      return
    }
    requireThat(current)
    if (p.op==='begin') return begin(p,sender)
    const r=get(p.id)
    requireThat(r && r.scene===p.scene && r.revision===p.revision)
    if (p.op==='result') return acknowledge(r,p,sender)
    const ticket=view(r,sender)
    requireThat(p.op==='command' && ticket?.controls.includes(p.command) && ticket.ticket===p.ticket)
    switch(p.command) {
      case 'roll':return permit(r,sender)
      case 'apply':return allowAction(game,r.action)?apply(r,p.death):deliver(sender,{op:'denied',overlap:true})
      case 'undo':return revert(r)
      case 'replace':return replace(r,sender)
      case 'cancel':return update(r,n=>{n.status='cancelled';n.nonce=random()})
      case 'recover':return update(r,n=>{
        const found=findRolls(game,n.nonce)
        requireThat(found.length===1)
        evidence(game,n)
        attach(n,n.stage,n.roller,n.nonce,found[0])
      })
      case 'retry':return update(r,n=>{
        requireThat(p.confirmed===true && !findRolls(game,n.nonce).length && !local.has(n.nonce))
        n.history.push({nonce:n.nonce,reason:'revoked'})
        n.nonce=random();n.permit=null;n.roller=null;n.status='ready'
      })
      default:throw Error('stale')
    }
  }
  function dispatch(p,sender) {
    return enqueue(async()=>{
      try {await act(p,sender)}
      catch (e) {
        if (sender===game.user.id) throw e
        deliver(sender,{op:'denied'})
      } finally {if (p.op!=='sync') sync()}
    })
  }
  async function client(p,sender) {
    if (!ready() || sender!==game.users.activeGM.id || p.to!==game.user.id) return
    if (p.op==='denied') return ui.notice(p.overlap?'conflictPlayer':'stale')
    if (p.scene!==canvas.scene.id) return
    if (p.op==='state') {
      if (p.generation!==vault.head()) return
      tickets.clear()
      for (const r of p.rows) if (owned(r.actor)) tickets.set(r.id,{...r,user:game.user.id,gm:sender})
      for (const [nonce,entry] of local) if (!p.rows.some(r=>r.ticket===nonce && r.status==='rolling')) local.delete(nonce)
      invalidate()
      ui.draw()
      return
    }
    if (p.op!=='permit' || used.has(p.nonce)) return
    const t=canvas.tokens.get(p.actor), user=game.user.id
    if (!t?.actor?.isOwner || excluded(t.document)) return
    used.add(p.nonce)
    local.set(p.nonce,p)
    const valid=()=>ready() && sender===game.users.activeGM.id && user===game.user.id &&
      local.get(p.nonce)===p && canvas.tokens.get(p.actor)===t && owned(p.actor) && !conflicts(game,p.action).length
    try {
      const result=await native(p,t,valid)
      if (valid()) await send({op:'result',id:p.id,revision:p.revision,permit:p.permit,...result,cancelled:!result})
    } catch {ui.notice('stale')}
    finally {local.delete(p.nonce)}
  }
  const list=()=>[...tickets.values()].filter(r=>ready() && r.gm===game.users.activeGM.id && r.scene===canvas.scene.id &&
    game.user.id===r.user && owned(r.actor)).map(r=>structuredClone(r))
  function command(ref,cmd,opts={}) {
    const live=list().find(r=>r.id===ref.id && r.revision===ref.revision && r.ticket===ref.ticket)
    requireThat(live?.controls.includes(cmd) && !local.has(ref.ticket))
    return send({op:'command',id:ref.id,ticket:ref.ticket,revision:ref.revision,command:cmd,
      confirmed:opts.confirmed===true,death:opts.death===true})
  }
  function request(action,opts={}) {
    const a=canvas.tokens.controlled[0], targets=[...game.user.targets]
    requireThat(a?.actor.isOwner && canvas.tokens.controlled.length===1 && targets.length &&
      targets.every(t=>currentPair(canvas,a,t) && (game.user.isGM || t.isVisible)))
    return send({op:'begin',id:random(),source:a.id,targets:targets.map(t=>t.id),action,
      public:opts.public===true,answers:opts.answers,mode:opts.mode,speech:opts.speech})
  }
  function clear() {tickets.clear();local.clear();invalidate();ui.draw()}
  function install() {
    game.socket?.on?.(channel,(p,sender)=>{
      if (p?.fear!==2 || !sender || !ready()) return
      if (p.to) void client(p,sender).catch(()=>ui.notice('stale'))
      else if (vault.active()) void dispatch(p,sender).catch(()=>{})
    })
    game.socket?.on?.('disconnect',clear)
    game.socket?.on?.('connect',schedule)
    for (const hook of ['canvasReady','userConnected','updateUser','deleteToken']) Hooks.on(hook,schedule)
    Hooks.on('updateActor',(_doc,change)=>{if ('ownership' in change) schedule()})
    Hooks.on('updateToken',(_doc,change)=>{if (ghostChange(change) || 'hidden' in change) schedule()})
    Hooks.on('canvasTearDown',clear)
    events.api.registerDecisionSource(doc=>{
      if (!game.user.isGM || !vault.head()) return null
      if (!vault.current()) return 'unknown'
      const row=Object.values(vault.current().actions).find(r=>cardIds(r).includes(doc.id) ||
        [r,r.check,r.save].some(x=>x && marked(doc,x.nonce)))
      if (!row) return null
      return !terminal(row) || !cardIds(row).includes(doc.id)?'pending':row.status==='applied'?'completed':row.status
    })
    events.api.subscribe(e=>{
      const doc=game.messages.get(e.messageId)
      if (doc?.flags?.pf2e?.context?.options?.some?.(v=>v.startsWith('kpp:fear:'))) schedule()
    })
    schedule()
  }
  return {install,forCard:doc=>list().find(r=>r.card===doc.id),
    api:Object.freeze({version:1,request,list,command,sync:()=>send({op:'sync'})})}
}
