// Read-only table context. Never consult the GM's viewed scene or the private
// scene name. Foundry shows the active scene's navigation label to all seats.
const cast='origin:action:slug:cast-a-spell'
const safe=list=>list==null||Array.isArray(list)&&list.every(s=>typeof s==='string'&&!/(^|:)secret(:|$)/i.test(s))
function tagged(options,key,value){
  const matches=options.filter(v=>v.startsWith(key+':'))
  return matches.length===1&&matches[0]===key+':'+value
}
const cue=type=>Object.freeze({version:1,type})
const round=cue('round'), defeat=cue('defeat'), spell=cue('spell')

export function scoreSource(game,active,publicScene,publicToken,visible,subscribe,deliver){
  const listeners=new Set(),locations=new Set(),prior=new Map()
  let baseline=null
  function table(){
    const s=game.scenes?.active
    if(!active()||game.user.active===false||!s?.id||s.active!==true||s.hidden||s.isSecret||s.secret||
       s.visible===false||game.scenes.get&&game.scenes.get(s.id)!==s)return null
    return s
  }
  function scene(){
    try{
      const label=table()?.navName
      if(typeof label!=='string'||label.length>128||!label.trim()||
         /[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(label))return null
      return Object.freeze({version:1,type:'scene',label:label.trim()})
    }catch{return null}
  }
  function onScene(fn){
    const off=subscribe(locations,fn)
    prior.set(fn,scene()?.label)
    return ()=>{prior.delete(fn);return off()}
  }
  function locationsChanged(){
    for(const fn of [...locations]){
      if(!locations.has(fn))continue
      const value=scene()
      if(prior.get(fn)===value?.label)continue
      prior.set(fn,value?.label)
      deliver(fn,value)
    }
  }
  function unsafe(t){
    const raw=t?._source
    return !t||raw?.hidden||raw?.disposition===-2||raw?.flags?.['kars-3d-support']?.ghost||
      t.actorId!=null&&t.actorId!==t.actor?.id||t.combatant?.hidden||t.combatant?.group?.hidden
  }
  function scope(){
    const s=table()
    if(!s?.tokens)return null
    let combat=null
    for(const c of game.combats.values()){
      if(!c.active||!(c.round>0)||c.scene&&c.scene!==s)continue
      if(combat||!Number.isSafeInteger(c.round)||game.combats.get(c.id)!==c||publicScene(game,c)!==s)return null
      for(const row of c.combatants.values()){
        if(row.parent!==c||c.combatants.get(row.id)!==row||
           row._source?.hidden||row.group?._source?.hidden||unsafe(row.token))return null
        for(const t of row.tokens??[])if(unsafe(t))return null
      }
      combat=c
    }
    return {s,combat,user:game.user,n:combat?.round}
  }
  function same(a,b){return !!a&&!!b&&a.s===b.s&&a.user===b.user&&a.combat===b.combat}
  function send(receivers,value,valid){
    for(const fn of receivers){
      if(!valid())break
      if(listeners.has(fn))deliver(fn,value)
    }
  }
  // Advance the baseline even when output is suppressed. Only an exact
  // post-update can emit. A reveal, reconnect, import or turn edit cannot.
  function refresh(kind,doc,change){
    try{
      const old=baseline
      baseline=null
      const now=listeners.size&&scope(),c=now?.combat
      if(!c)return
      const rows=new Map()
      for(const row of c.combatants.values())rows.set(row,{token:row.token,down:row.defeated})
      const known=same(old,now)
      const next=baseline={...now,rows,high:known?Math.max(old.high,now.n):now.n}
      if(!known)return
      const check=()=>{
        const live=scope()
        return baseline===next&&same(live,next)&&live.n===next.n
      }
      if(kind==='updateCombat'&&doc===c&&change?.round===now.n&&now.n===old.n+1&&now.n>old.high)
        send([...listeners],round,check)
      if(kind==='updateCombatant'&&old.n===now.n&&change?.defeated===true&&
         old.rows.get(doc)?.down===false&&old.rows.get(doc).token===doc.token&&rows.get(doc)?.down===true)
        send([...listeners],defeat,()=>check()&&doc.defeated===true&&doc.token===rows.get(doc).token&&
          c.combatants.get(doc.id)===doc&&doc.parent===c)
    }catch{baseline=null}
  }
  function contextChanged(...args){locationsChanged();refresh(...args)}
  function onEvent(fn){
    const first=!listeners.size,off=subscribe(listeners,fn)
    if(first)refresh()
    return ()=>{const removed=off();if(!listeners.size)baseline=null;return removed}
  }
  function verified(d,id){
    const p=d.flags?.pf2e,o=p?.origin,c=p?.context,a=d.author
    const now=game.time?.serverTime??Date.now()
    const raw=d._source
    if(raw?.blind||raw?.whisper?.length||raw?.speaker&&['scene','token','actor'].some(k=>raw.speaker[k]!==d.speaker?.[k])||
       !Number.isFinite(d.timestamp)||!Number.isFinite(now)||Math.abs(now-d.timestamp)>30000||
       !id||a?.id!==id||a.active!==true||game.users.get(id)!==a||d.blind!==false||!visible(d,game.user)||
       d.whisper.length||d.isRoll!==false||d.rolls?.length!==0||game.messages.get(d.id)!==d||
       !p.casting?.id||p.casting.embeddedSpell||p.flatCheck||p.appliedDamage||p.secret||
       c!=null&&(c.type!=='spell-cast'||c.messageMode!=null&&c.messageMode!=='public'||c.secret||
         c.origin||c.target||!safe(c.options)||!safe(c.traits)||!safe(c.domains))||
       o?.type!=='spell'||o.secret||!Number.isInteger(o.castRank)||o.castRank<1||o.castRank>10||
       !Array.isArray(o.rollOptions)||!safe(o.rollOptions)||o.rollOptions.filter(v=>v===cast).length!==1||!safe(o.traits)||
       d.target)return
    const frame=scope(),s=frame?.s,t=d.token,actor=t?.actor
    if(!s||!actor||!publicToken(s,t)||unsafe(t)||
       d.speaker?.token!==t.id||d.speaker.scene!==s.id||d.speaker.actor!==actor.id||o.actor!==actor.uuid||
       !a.isGM&&(!actor.testUserPermission(a,'OWNER')||!t.testUserPermission(a,'OWNER'))||
       actor.hasCondition('hidden','undetected','unnoticed','invisible')||
       frame.combat&&![...frame.combat.combatants.values()].some(row=>row.token===t||row.tokens?.includes?.(t)))return
    const item=d.item,base=item?.original??item,entry=item?.spellcasting?.original??item?.spellcasting
    if(item?.type!=='spell'||item.actor!==actor||base.actor!==actor||base.uuid!==o.uuid||item.uuid!==o.uuid||
       item.rank!==o.castRank||item.traits.has('secret')||base.traits.has('secret')||
       !tagged(o.rollOptions,'origin:item:rank',o.castRank)||!tagged(o.rollOptions,'origin:item:level',o.castRank)||
       !tagged(o.rollOptions,'origin:item:type','spell')||!tagged(o.rollOptions,'origin:item:id',base.id)||
       !p.casting.tradition||p.casting.tradition!==item.spellcasting?.tradition||
       !tagged(o.rollOptions,'spellcasting:tradition',p.casting.tradition)||
       actor.items.get(base.id)!==base||!entry?.statistic||actor.items.get(p.casting.id)!==entry)return
    return {...frame,t,actor,base,entry,rank:o.castRank,a,time:d.timestamp,rev:d._stats?.modifiedTime}
  }
  function prepare(d,id){
    if(!listeners.size||d.flags?.pf2e?.origin?.type!=='spell')return
    try{
      const before=verified(d,id)
      if(!before)return
      const receivers=[...listeners]
      return ()=>{
        try{
          send(receivers,spell,()=>{
            const after=verified(d,id)
            return same(before,after)&&['n','t','actor','base','entry','rank','a','time','rev'].every(k=>before[k]===after[k])
          })
        }catch{}
      }
    }catch{}
  }
  function stop(){baseline=null;listeners.clear();locations.clear();prior.clear()}
  return {api:{scene,onScene,onEvent},prepare,refresh,contextChanged,stop}
}

export function watchScore(hooks,changed){
  for(const name of ['Scene','User','Combatant','CombatantGroup','Token']){
    for(const op of ['create','update','delete']){
      const kind=op+name
      hooks.on(kind,(doc,change)=>{
        if(kind==='updateToken'&&change&&!Object.keys(change).some(k=>
          ['hidden','disposition','flags','actorId','actorLink'].includes(k.split('.')[0])))return
        changed(kind,doc,change)
      })
    }
  }
  hooks.on('userConnected',()=>changed())
}
