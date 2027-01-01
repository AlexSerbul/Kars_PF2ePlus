import {excluded} from './ghost.mjs'
import {moduleId} from './vault.mjs'

const applied=new WeakMap()

function portrait(game,message,header,canIdentify){
  if(!message?.visible || !message.isContentVisible || message.blind ||
     message.whisper?.length!==0 || game.settings.get(moduleId,'actorPortraits')!==true) return
  const {speaker,token,speakerActor:actor}=message
  if(!actor || !speaker?.actor || actor.id!==speaker.actor) return
  if(speaker.token && (!token || token.id!==speaker.token || token.parent?.id!==speaker.scene ||
      token.actor!==actor || excluded(token) || token.isSecret || token.disposition===-2)) return
  const sender=header.querySelector('.message-sender')
  if(!sender || sender.textContent.trim()!==message.alias?.trim() || sender.hidden) return
  if(!game.user.isGM){
    if(sender.dataset.visibility==='gm' || token?.combatant?.hidden || token?.combatant?.group?.hidden ||
       ![actor.name,token?.name].includes(message.alias) || !canIdentify(actor,token)) return
    if(game.pf2e?.settings?.tokens?.nameVisibility){
      const modes=globalThis.CONST?.TOKEN_DISPLAY_MODES
      const publicName=token ? token.playersCanSeeName :
        modes && [modes.ALWAYS,modes.HOVER].includes(actor.prototypeToken?.displayName)
      if(!publicName) return
    }
  }
  const src=actor.img
  if(typeof src!=='string' || !src.trim() || src==='icons/svg/mystery-man.svg' ||
     globalThis.foundry?.helpers?.media?.ImageHelper?.hasImageExtension(src)===false) return
  return src
}

// Only change the image PF2e supplied. Keep its exact token framing for
// settings changes, visibility changes and failed image loads.
export function paintPortrait(game,message,root,canIdentify=()=>true){
  const header=root.querySelector(':scope > header.message-header')
  const img=header?.querySelector(':scope > .portrait > img')
  if(!img) return
  const frame=img.parentElement, prior=applied.get(img)
  if(!prior && !frame.classList.contains('token')) return
  let src
  try{src=portrait(game,message,header,canIdentify)}catch{/* A removed speaker can no longer resolve. */}
  if(prior && prior.src===src) return
  prior?.restore()
  if(!src || !img.getAttribute('src') || img.hasAttribute('srcset')) return
  const original=img.getAttribute('src')
  const {transform,maskImage,objectFit}=img.style
  function restore(){
    img.removeEventListener('error',restore)
    applied.delete(img)
    if(img.getAttribute('src')!==src) return
    frame.classList.replace('actor-image','token')
    Object.assign(img.style,{transform,maskImage,objectFit})
    img.setAttribute('src',original)
  }
  applied.set(img,{src,restore})
  img.addEventListener('error',restore,{once:true})
  frame.classList.replace('token','actor-image')
  Object.assign(img.style,{transform:'',maskImage:'',objectFit:'contain'})
  img.setAttribute('src',src)
}
