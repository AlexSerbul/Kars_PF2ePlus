// Inspect only registered metadata and supported public settings. Never enable,
// edit or wrap an outside module. No actor data is needed for this check.
const auto='pf2e-automations',workbench='xdy-pf2e-workbench',tools='pf2e-toolbelt'
const active=(g,id)=>g.modules?.get(id)?.active===true
function setting(g,id,key){
  if(!active(g,id))return false
  try {
    if(!g.settings?.settings?.has(id+'.'+key))return null
    return g.settings.get(id,key)??null
  }catch{return null}
}
const known={
  demoralize:['Demoralize','Agonizing Rebuke','Antagonize'],
  trip:['Trip'],grapple:['Grapple'],escape:['Escape']
}
function inspectRules(g,action){
  if(!active(g,auto)||!Object.hasOwn(known,action))return []
  const unknown=['rulesV3']
  if(g.modules.get(auto).version!=='1.4.13')return unknown
  const groups=setting(g,auto,'rulesV3')
  if(!groups||typeof groups!=='object'||Array.isArray(groups))return unknown
  const names=known[action],found=new Set(),blocked=new Set()
  for(const group of Object.values(groups)){
    if(typeof group?.name!=='string'||typeof group.isActive!=='boolean')return unknown
    const name=names.find(n=>n.toLowerCase()===group.name.toLowerCase())
    if(name)found.add(name)
    if(!group.isActive)continue
    if(name)blocked.add(name)
    // Detect renamed and custom groups with the same action predicate.
    else for(const key of ['baseRules','handlerRules','complexRules']){
      const rules=group[key]
      if(rules==null)continue
      if(!Array.isArray(rules))return unknown
      try{
        if(rules.some(r=>r?.value===action||JSON.stringify(r?.predicate??[]).includes('"action:'+action+'"'))){
          blocked.add('rulesV3')
          break
        }
      }catch{return unknown}
    }
  }
  if(!found.has(names[0]))blocked.add('rulesV3')
  return [...blocked]
}
const initial=new WeakMap(),priorReduction=new WeakMap()
export function baseline(g){
  priorReduction.set(g,reducers(g))
  if(!active(g,auto))return
  initial.set(g,Object.fromEntries(Object.keys(known).map(k=>[k,inspectRules(g,k)])))
}
export function conflicts(g,action){
  if(!active(g,auto)||!Object.hasOwn(known,action))return []
  const live=inspectRules(g,action)
  return live.length?live:initial.get(g)?.[action]?.length?['reloadRules']:[]
}
// A mounted competing handler is a veto until reload. Only reuse denials.
// Do not cache permission to act or suppress fresh GM diagnostics.
export function actionBlocked(g,action){
  if(!active(g,auto)||!Object.hasOwn(known,action))return false
  return !!initial.get(g)?.[action]?.length||inspectRules(g,action).length>0
}
export function allowAction(g,action){
  const blocked=conflicts(g,action)
  if(!blocked.length)return true
  const key=g.user.isGM?'conflictGM':'conflictPlayer'
  const reason=blocked.map(name=>['rulesV3','reloadRules'].includes(name)?g.i18n.localize('KPP.'+name):name)
  globalThis.ui?.notifications?.warn(g.i18n.localize('KPP.'+key)+(g.user.isGM?' '+reason.join(', '):''))
  return false
}
function reducers(g){
  const issues=[]
  if(setting(g,auto,'decreaseFrightened')!==false)issues.push('pf2e-automations.decreaseFrightened')
  if(setting(g,workbench,'decreaseFrightenedConditionEachTurn')!==false)issues.push('xdy-pf2e-workbench.decreaseFrightenedConditionEachTurn')
  return issues
}
export function turnConflicts(g){
  return [...new Set([...reducers(g),...(priorReduction.get(g)??[])])]
}
export function targetHelper(g){return setting(g,tools,'targetHelper.enabled')!==false}
export function diagnostics(g){
  if(!g.user?.isGM)return []
  const result=turnConflicts(g)
  for(const k of Object.keys(known))for(const name of conflicts(g,k))result.push('pf2e-automations · '+k+' · '+name)
  if(setting(g,tools,'autoCover.coverEnabled')!=='disabled'&&active(g,tools))result.push('pf2e-toolbelt.autoCover.coverEnabled')
  if(targetHelper(g))result.push('pf2e-toolbelt.targetHelper.enabled')
  return result
}
