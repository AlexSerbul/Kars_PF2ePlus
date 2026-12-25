// Private prototype. Do not put the payload in scene flags, Chat or world settings.
// Every commit is staged in a new slot. A failed write leaves the previous one readable.
export const moduleId = 'kars-pf2e-plus'

export function createVault(game, changed, stage, generation = 'reviewGeneration', discardEmpty = false) {
  const key = () => JSON.stringify([moduleId, generation, 1, game.world.id, game.user.id])
  const head = () => game.settings?.get(moduleId, generation) ?? ''
  const active = () => !!game.user?.isActiveGM && game.socket?.connected !== false
  const read = (id) => {
    if (!id) return {pairs:{}, actions:{}}
    const data = JSON.parse(localStorage.getItem(key()+id))
    if (!data || data.id !== id || !data.pairs || !data.actions) throw Error('Missing private generation')
    return data
  }
  let warned = false, busy = false
  function warn() {
    if (!warned) globalThis.ui?.notifications?.warn(
      'Kars PF2e Plus cannot access the current private review in this GM browser. Use the original GM profile. Changes are disabled.',
      {permanent:true})
    warned = true
  }
  let cache = null, cachedHead = null, owner = null
  function current() {
    if (!active()) return null
    try {
      const id = head()
      if (cachedHead !== id || owner !== key()) {
        cache = read(id)
        cachedHead = id
        owner = key()
      }
      return cache
    } catch { warn(); return null }
  }
  async function commit(transform) {
    if (!active() || busy) throw Error('Review requires the available active GM')
    const base = head(), profile = key()
    const previous = current()
    if (!previous) throw Error('Private review unavailable')
    const next = transform(previous)
    if (previous === next) return
    const id = foundry.utils.randomID()
    busy = true
    try {
      if (!active() || base !== head() || key() !== profile) throw Error('Stale review authority')
      if (base) read(base)
      // Turn receipts are only valid while the encounter exists. Retire the
      // final pointer only from the profile that verified the previous data.
      if(discardEmpty && !Object.keys(next.actions).length && !Object.keys(next.pairs).length){
        await game.settings.set(moduleId,generation,'')
        if(head() || !active() || key()!==profile)throw Error('Authority changed')
        if(base)localStorage.removeItem(profile+base)
        return
      }
      localStorage.setItem(profile+id, JSON.stringify({...next,id}))
      read(id)
      stage?.(id,previous,next)
      await game.settings.set(moduleId, generation, id)
      if (head() !== id || !active() || key() !== profile) throw Error('Review changed during save')
      if (base) localStorage.removeItem(profile+base)
    } catch (error) {
      warn()
      throw error
    } finally { busy = false }
  }
  game.settings?.register(moduleId,generation,{scope:'world',config:false,type:String,default:'',
    onChange:() => { cachedHead = null; changed() }})
  function accept(snapshot) {
    if (!game.user?.isGM || !snapshot?.id || snapshot.id !== head() || !snapshot.pairs || !snapshot.actions) return
    if (localStorage.getItem(key()+snapshot.id)) return
    localStorage.setItem(key()+snapshot.id,JSON.stringify(snapshot))
    cachedHead = null
  }
  return {head, current, commit, active, accept}
}
