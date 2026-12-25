import {icon,tr,label,esc,panel} from './panels.mjs'
import {read} from './settings.mjs'

const kinds=new Map([['skill-check','skillRoll'],['attack-roll','attackRoll'],['spell-attack-roll','attackRoll'],
  ['saving-throw','savingRoll'],['perception-check','perceptionRoll'],['flat-check','flatRoll']])
// No snapshot storage. The author's own public results only, with no names,
// DCs, comparisons, targets, die tooltips or private substitution details.
export function personalRolls(g,events){
  if(!g.user?.id||g.socket?.connected===false)return []
  const rows=[],totals=read(g,'rollTotals')
  for(const doc of g.messages.contents.slice(-200).reverse()){
    const c=doc.flags?.pf2e?.context,kind=kinds.get(c?.type)
    if(!kind||doc.author?.id!==g.user.id||!doc.visible||!doc.isContentVisible||doc.blind||doc.whisper?.length!==0||
       c.messageMode!=='public'||c.secret||c.options?.includes?.('secret')||c.traits?.includes?.('secret')||
       !doc.isCheckRoll||doc.rolls?.length!==1||g.messages.get(doc.id)!==doc||!events.get(doc.id))continue
    const roll=doc.rolls[0],n=roll.naturalResult
    if(roll.options?.type!==c.type||roll.options?.rollerId!==g.user.id||
      !Number.isInteger(n)||n<1||n>20||!Number.isFinite(roll.total))continue
    rows.push({kind,n,reroll:!!c.isReroll,...totals?{total:roll.total}:{}})
    if(rows.length===20)break
  }
  return rows
}
export function history(g,events){
  const rolls=personalRolls(g,events),title=tr('recentRolls')
  const value=n=>rolls.filter(r=>r.n===n).length
  const summary=rolls.length?'<dl class="kpp-metrics">'+[[tr('meanDie'),(rolls.reduce((s,r)=>s+r.n,0)/rolls.length).toFixed(1)],['1',value(1)],['20',value(20)]]
    .map(([label,n])=>'<div><dt>'+esc(label)+'</dt><dd>'+n+'</dd></div>').join('')+'</dl>':''
  const list=rolls.map(r=>'<li class="kpp-row">'+label(r.kind)+(r.reroll?' · '+label('keptRoll'):'')+
    ' <strong>d20 '+r.n+'</strong>'+(r.total!==undefined?' · '+label('total')+' '+r.total:'')+'</li>').join('')
  return panel(title,'<header class="kpp-heading">'+icon('dice-d20')+label('historyLimit')+'</header>'+summary+
    (list?'<ol>'+list+'</ol>':label('emptyHistory')),'closeRolls')
}
