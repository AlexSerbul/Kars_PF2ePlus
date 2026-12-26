import {excluded} from './ghost.mjs'
// Presentation fallback only. A server disconnect, a new authority, or a
// generation change invalidates it. It never answers a permission request.
const key = 'kars-pf2e-plus.presentation.v1'
const limit = 4096
const endpoint = t => [t.id,t.document._stats?.createdTime,t.document.actorId,
  t.document.actorLink,t.actor.uuid,t.actor._stats?.createdTime]
const hash = async value => {
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,'0')).join('')
}
const fingerprint = (scope,a,b,value) => hash(JSON.stringify([scope,endpoint(a),endpoint(b),value]))
const current = (board,t) => !!(t?.actor && t.document.parent===board.scene &&
  !excluded(t.document) && board.tokens.get(t.id)===t)
const permitted = (board,user,t) => current(board,t) && t.isOwner && t.actor.testUserPermission(user,'OWNER')

export function absence(game,store,refresh) {
  const rows=new Map()
  let serial=0, active=null, first=true
  // Foundry pushes a new null history entry after init and before ready.
  // Capture the reloaded entry at init, never search older history entries.
  let loadedMark
  try { loadedMark=history.state?.[key] } catch {}
  function context() {
    const board=globalThis.canvas, u=game.user
    if(!board?.ready || !board.scene?.active || !game.socket?.connected || u.isGM ||
       game.users.activeGM || !store.head())return null
    return JSON.stringify([game.world.id,u.id,u.role,board.scene.id,store.head()])
  }
  // Keep only opaque fingerprints of positive display hints. Bind the exact
  // set to this navigation entry, so an edited or copied storage list is inert.
  function forget() {
    try { sessionStorage.removeItem(key) } catch {}
    try {
      if(history.state?.[key]){
        const state={...history.state}
        delete state[key]
        history.replaceState(state,'')
      }
    } catch {}
  }
  function reset() {
    serial++
    rows.clear()
    active=null
    first=false
    forget()
  }
  function remember(a,b,value) {
    const row=rows.get(a)??new Map()
    row.set(b,{value,from:a.actor,to:b.actor})
    rows.set(a,row)
  }
  async function persist() {
    const n=++serial, scope=active
    forget()
    if(!scope || !globalThis.crypto?.subtle || !rows.size)return
    try {
      const hints=[]
      for(const [a,row] of rows)for(const [b,{value}] of row){
        if(hints.length===limit)return
        hints.push(fingerprint(scope,a,b,value))
      }
      const data=JSON.stringify(await Promise.all(hints)), mark=await hash(data)
      if(n!==serial || scope!==context())return
      const state=history.state
      if(state!=null && Object.getPrototypeOf(state)!==Object.prototype)return
      sessionStorage.setItem(key,data)
      history.replaceState({...state,[key]:mark},'')
    } catch { if(n===serial)forget() }
  }
  async function restore(board) {
    const n=++serial, scope=active
    try {
      if(performance.getEntriesByType('navigation')[0]?.type!=='reload')return forget()
      const mark=loadedMark, data=sessionStorage.getItem(key)
      loadedMark=null
      if(!mark || !data || data.length>limit*68 || await hash(data)!==mark)return
      const list=JSON.parse(data)
      if(!Array.isArray(list)||list.length>limit||list.some(x=>typeof x!=='string'||!/^[a-f0-9]{64}$/.test(x)))return
      const set=new Set(list), checks=[]
      const all=board.tokens.placeables.filter(t=>current(board,t))
      for(const a of all.filter(t=>permitted(board,game.user,t)))for(const b of all){
        if(a===b||b.isOwner)continue
        if(checks.length>=limit*2)return
        for(const value of ['1','2'])checks.push(fingerprint(scope,a,b,value).then(h=>set.has(h)?[a,b,value]:null))
      }
      const matches=await Promise.all(checks)
      if(n!==serial||scope!==context())return
      for(const match of matches)if(match)remember(...match)
      // Retain only current matches on Foundry's new entry for the next reload.
      void persist()
      refresh()
    } catch {} // No storage or invalid state: keep unknown pairs masked.
  }
  function reconcile(grants) {
    const scope=context()
    if(!scope){
      if(active || first && !game.user.isGM && game.users?.activeGM)reset()
      return
    }
    if(scope===active)return
    const reload=first
    resetMemory()
    active=scope
    const board=globalThis.canvas
    if(grants){
      for(const [a,row] of grants){
        if(!permitted(board,game.user,a))continue
        for(const [b,value] of row)if(a!==b && !b.isOwner && current(board,b) &&
          (value==='1'||value==='2'))remember(a,b,value)
      }
      void persist()
    }else if(reload)void restore(board)
    else forget()
  }
  function resetMemory(){
    first=false
    rows.clear()
    serial++
  }
  function revoke(doc) {
    if(!active)return
    const matches=t=>t.document===doc||t.actor===doc||t.actor.id===doc.id||t.document.id===doc.id
    for(const [a,row] of rows){
      if(matches(a)){rows.delete(a);continue}
      for(const b of row.keys())if(matches(b))row.delete(b)
    }
    void persist()
  }
  function display(a,b) {
    const state=rows.get(a)?.get(b)
    if(!state || active!==context() || state.from!==a.actor || state.to!==b.actor)return '0'
    return permitted(canvas,game.user,a)&&current(canvas,b)&&a.isVisible&&b.isVisible?state.value:'0'
  }
  return {reconcile,display,revoke,reset}
}
