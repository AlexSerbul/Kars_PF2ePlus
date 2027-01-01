import {ghost,ghostChange,guardTurns} from './ghost.mjs'
import {baseline,diagnostics} from './compatibility.mjs'
import {configure,read} from './settings.mjs'
import {turns} from './turns.mjs'
import {inspectEffects} from './inspect.mjs'
import {history} from './history.mjs'
import {createFear} from './fear.mjs'
import {fearUI} from './fear-ui.mjs'
import {actions,doorMenu,dismissPanels,tr,warn} from './panels.mjs'
import {chatUI} from './cards.mjs'
import {decisions} from './decisions.mjs'
import {createStealth} from './stealth.mjs'
import {requestCover} from './cover.mjs'
import {adapter as base} from './adapter.mjs'
import {watchScore} from './score.mjs'
import {createEvents} from './events.mjs'
import {watchDifficulty} from './difficulty.mjs'
import {createReview} from './review.mjs'
import {bindAreas} from './sheet.mjs'

const id = 'kars-pf2e-plus'
Hooks.once('init', () => {
  const mod = game.modules.get(id)
  if (!mod?.active || mod.api?.version === 1) return
  if (!base.supported()) {
    console.warn('Kars PF2e Plus | Requires Foundry 14 and PF2e 8 or newer')
    return
  }
  let provider = null
  const manager = createEvents(game, doc => {if(provider && read(game,'attackFacing'))base.faceAttack(doc,provider)})
  const turn = turns(game,(key,c,before,after)=>{
    if (!game.user.isActiveGM) return
    if (key==='turnApplied'){
      if(read(game,'turnNotices'))ui.notifications.info(tr(key)+' '+before+' → '+after)
    } else ui.notifications.warn(tr(key))
  })
  let cards
  configure(game,turn.api,()=>cards?.refreshPortraits())
  const invalidate = id => queueMicrotask(() => cards?.refresh(id))
  const prompts = decisions(game,manager,invalidate)
  const refreshPortraits=()=>{
    if(game.settings?.get?.(id,'actorPortraits')===true) cards?.refreshPortraits()
  }
  const {adapter:review,mask,store,record,api:detection} = createReview(game,() => provider,base,invalidate,refreshPortraits)
  const cover = (from,to) => game.user.isGM || adapter.identifiable(from,to) ? requestCover(provider,from,to) : null
  const stealth = createStealth(game,detection,store,base,cover,id => manager.observe(game.messages.get(id),'update'),record)
  const fearPanel=fearUI(()=>mod.api.fear)
  const fear=createFear(game,manager,detection,invalidate,fearPanel)
  const adapter = Object.freeze({...review,doorMenu,initialAllowance:stealth.allowance})
  mod.api = Object.freeze({version:1, adapter, turns:turn.api, events:Object.freeze({...manager.api,decisions:prompts.api}), cover, detection, actions, fear:Object.freeze({...fear.api,menu:fearPanel.menu}), stealth:stealth.api})
  cards=chatUI(game,mod.api,store,prompts,{...fear,panel:fearPanel})
  game.keybindings?.register(id,'myEffects',{name:'KPP.myEffects',editable:[],
    onDown:()=>{void inspectEffects().catch(warn);return true}})
  game.keybindings?.register(id,'recentRolls',{name:'KPP.recentRolls',editable:[],
    onDown:()=>{void history(game,manager.api).catch(warn);return true}})
  game.keybindings?.register(id,'fear',{name:'KPP.fear',editable:[],
    onDown:()=>{void fearPanel.menu().catch(fearPanel.error);return true}})
  Hooks.on('renderChatMessageHTML',cards.attach)
  game.keybindings?.register(id,'stealthActions',{name:'KPP.actions',editable:[],
    onDown:()=>{void actions().catch(warn);return true}})
  game.keybindings?.register(id,'manage',{name:'KPP.manage',restricted:true,editable:[],
    onDown:() => {
      if (!game.user.isActiveGM) return false
      if (canvas.tokens.controlled.length !== 1 || game.user.targets.size !== 1) {
        ui.notifications.info(tr('pairRequired'))
      } else detection.manage().catch(warn)
      return true
    }})
  Hooks.once('setup', () => {
    const support = game.modules.get('kars-3d-support')
    if (support?.active && support.api?.version === 1 && support.api.registerRules?.(adapter) === true) {
      provider = support.api
    }
  })
  Hooks.once('ready', () => {
    if (provider && globalThis.document) {
      bindAreas(document,provider)
      Hooks.on('openDetachedWindow',(_app,win) => bindAreas(win.document,provider))
    }
    baseline(game)
    guardTurns(game,Hooks)
    turn.install()
    if(game.user?.isGM&&read(game,'reportOverlap')&&diagnostics(game).length)
      ui.notifications.warn(tr('overlapReady'))
    manager.sync()
    watchScore(Hooks,manager.observeScore)
    watchDifficulty(Hooks,manager.refreshDifficulty)
    for (const op of ['create','update','delete']) {
      Hooks.on(op + 'Combat', (doc,change) => {
        if (op!=='update' || change?.active!==undefined) refreshPortraits()
        return manager.observeCombat(doc,op,change)
      })
      Hooks.on(op+'Combatant',refreshPortraits)
    }
    game.socket?.on?.('disconnect',manager.resetMusic)
    game.socket?.on?.('connect',manager.syncMusic)
    mask.install()
    prompts.install()
    fear.install()
    cards.refresh()
    for (const hook of ['canvasReady','canvasTearDown','userConnected','deleteToken']) Hooks.on(hook,()=>invalidate())
    Hooks.on('updateToken',(doc,change) => {
      const changed = ghostChange(change)
      if (changed && ghost(doc)) dismissPanels(doc)
      if (changed || ['hidden','actorId','actorLink','name','displayName','disposition'].some(k=>k in change)) invalidate()
    })
    Hooks.on('updateActor',(doc,change,options,userId) => {
      manager.observeHealth(doc,change,options,userId)
      if ('ownership' in change) invalidate()
      else if ('img' in change || 'name' in change || 'prototypeToken' in change) refreshPortraits()
    })
    Hooks.on('canvasTearDown',()=>{dismissPanels();cards.clearNotes()})
    Hooks.on('userConnected',()=>{if (!game.user.isActiveGM) dismissPanels()})
    game.socket?.on?.('disconnect',()=>{dismissPanels(); cards.clearNotes(); invalidate()})
    manager.api.registerDecisionSource(doc => {
      if (!game.user.isGM || !store.head()) return null
      const data = store.current()
      if (!data) return 'unknown'
      return Object.values(data.moves ?? {}).some(plan => plan.id === doc.id) ? 'pending' : null
    })
    Hooks.on('moveToken',(doc,move) => stealth.moved(doc,move).catch(() =>
      ui.notifications.warn('Sneak movement needs GM review.')))
    for (const op of ['create', 'update', 'delete']) {
      Hooks.on(op + 'ChatMessage', (doc,_options,userId) => {
        if(op!=='create') cards.refreshPortraits(doc.id)
        return manager.observe(doc, op, userId)
      })
    }
    Hooks.on('deleteActor',refreshPortraits)
    Hooks.on('updateUser', user => { if (user.id === game.user.id) {dismissPanels(); manager.sync(); invalidate()} })
    game.socket?.io?.on('reconnect', () => {manager.sync(); mask.invalidate(); invalidate()})
  })
})
