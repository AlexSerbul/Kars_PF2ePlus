import {moduleId} from './vault.mjs'
import {tr,esc,label,icon} from './panels.mjs'
import {diagnostics} from './compatibility.mjs'

const groups={
  encounter:{gm:true,icon:'hourglass-end',fields:['reduceFrightened']},
  overlaps:{gm:true,icon:'code-branch',fields:['reportOverlap']},
  personal:{gm:false,icon:'user-gear',fields:['attackFacing','turnNotices','rollTotals','actionReview','saveReview']}
}
const fieldsFor=(g,section)=>section.fields.filter(id=>g.user.isGM||id!=='turnNotices')
export const read=(g,key)=>g.settings?.get(moduleId,key)!==false
const mark=(text,html)=>'<div class="form-group" data-filter="'+esc(text)+'">'+html+'</div>'
export function renderGroup(g,key,undo=[]){
  const section=groups[key]
  if(!section||section.gm&&!g.user.isGM)throw Error('Access')
  const fields=fieldsFor(g,section).map(id=>{
    const name=tr(id),hint=tr(id+'Hint')
    return mark(name+' '+hint,'<label for="kpp-'+id+'">'+esc(name)+'</label><div class="form-fields">'+
      '<input id="kpp-'+id+'" type="checkbox" name="'+id+'" '+(read(g,id)?'checked':'')+'></div><p class="hint">'+esc(hint)+'</p>')
  })
  if(key==='overlaps'){
    const issues=diagnostics(g)
    fields.push(mark(tr('reviewRules'),'<strong>'+label('reviewRules')+'</strong><p class="hint">'+label('noEdits')+'</p>'))
    for(const text of issues)fields.push(mark(text,'<code>'+esc(text)+'</code>'))
    if(!issues.length)fields.push(mark(tr('noOverlap'),'<p>'+label('noOverlap')+'</p>'))
  }
  if(key==='encounter'){
    fields.push(mark(tr('undoTurn'),'<strong>'+label('undoTurn')+'</strong><p class="hint">'+label('undoTurnHint')+'</p>'))
    for(const [i,item] of undo.entries()){
      const text=item.name+' · '+tr('frightened')+' '+item.from+' → '+item.to
      fields.push(mark(text,'<span>'+esc(text)+'</span><button type="button" data-undo="'+i+'">'+icon('rotate-left')+label('undoTurn')+'</button>'))
    }
    if(!undo.length)fields.push(mark(tr('noUndo'),'<p class="hint">'+label('noUndo')+'</p>'))
  }
  const scope=section.gm?'worldScope':'clientScope'
  return '<section class="kpp kpp-settings"><header>'+icon(section.icon)+' '+label(scope)+'</header>'+
    '<input type="search" autocomplete="off" aria-label="'+label('searchOptions')+'" placeholder="'+label('searchOptions')+'">'+
    '<fieldset aria-label="'+label(key)+'">'+fields.join('')+'</fieldset><p hidden data-empty>'+label('noResults')+'</p></section>'
}
export function bindSearch(el){
  const search=el.querySelector('input[type="search"]')
  search.oninput=()=>{
    let count=0
    const term=search.value.trim().toLocaleLowerCase()
    for(const row of el.querySelectorAll('[data-filter]')){
      row.hidden=!row.dataset.filter.toLocaleLowerCase().includes(term)
      if(!row.hidden)count++
    }
    el.querySelector('[data-empty]').hidden=count>0
  }
  search.onkeydown=e=>{if(e.key==='Enter')e.preventDefault()}
}
function Menu(g,key,turns){
  return class Workflow extends foundry.applications.api.DialogV2{
    constructor(){
      const user=g.user,section=groups[key]
      const rows=key==='encounter'?turns.list():[]
      const content=document.createElement('div')
      content.innerHTML=renderGroup(g,key,rows)
      const fields=fieldsFor(g,section)
      const before=fields.map(name=>read(g,name))
      const authorized=()=>g.user===user&&(!section.gm||g.user.isGM)&&g.socket?.connected!==false
      const save=async(_event,button)=>{
        for(const [i,name] of fields.entries()){
          const control=button.form.elements.namedItem(name)
          if(!control||control.checked===before[i])continue
          if(!authorized()||!fieldsFor(g,section).includes(name)||read(g,name)!==before[i])return ui.notifications.warn(tr('settingsChanged'))
          await g.settings.set(moduleId,name,control.checked)
        }
      }
      super({window:{title:tr(key)},position:{width:Math.min(innerWidth-32,510)},content,
        buttons:[{action:'cancel',type:'button',label:tr('cancel')},{action:'save',label:tr('saveOptions'),default:true,callback:save}]})
      this.addEventListener('render',()=>{
          const dialog=this
          bindSearch(dialog.element)
          for(const el of dialog.element.querySelectorAll('[data-undo]'))el.onclick=async()=>{
            const row=rows[Number(el.dataset.undo)]
            if(!row||!authorized()||!g.user.isActiveGM)return
            el.disabled=true
            try{
              const ok=await turns.undo(row.id,row.round)
              ui.notifications[ok?'info':'warn'](tr(ok?'turnUndone':'turnChanged'))
            }catch{ui.notifications.warn(tr('uncertain'))}
          }
        })
    }
  }
}
export function configure(g,turns,onPortraitChange){
  g.settings?.register?.(moduleId,'actorPortraits',{
    name:'KPP.actorPortraits',hint:'KPP.actorPortraitsHint',scope:'world',
    restricted:true,config:true,type:Boolean,default:false,onChange:onPortraitChange
  })
  if(!g.settings?.registerMenu||!globalThis.foundry?.applications?.api?.DialogV2)return
  for(const [key,section] of Object.entries(groups)){
    for(const id of section.fields)g.settings.register(moduleId,id,{
      name:'KPP.'+id,hint:'KPP.'+id+'Hint',scope:section.gm?'world':'client',
      config:false,type:Boolean,default:true
    })
    g.settings.registerMenu(moduleId,key,{name:'KPP.'+key,label:'KPP.'+key,hint:'KPP.'+key+'Hint',
      restricted:section.gm,icon:'fa-solid fa-'+section.icon,type:Menu(g,key,turns)})
  }
}
