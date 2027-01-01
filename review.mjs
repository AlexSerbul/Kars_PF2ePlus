import {managePair} from './panels.mjs'
import {createVault} from './vault.mjs'
import {access} from './access.mjs'
import {decide, empty, currentPair, states, view, pairKey, nativeState} from './detection.mjs'

export function createReview(game, support, base, invalidate = () => {}, onAccessChange) {
  const store = createVault(game,() => {mask.changed(); invalidate()},(...args) => mask.stage(...args))
  const mask = access(game,store,support,onAccessChange)
  function read(a,b) {
    if (!store.active() || !currentPair(globalThis.canvas,a,b)) return null
    const data = store.current()
    if (!data) return null
    const key = pairKey(a,b), row = data.pairs[key] ?? empty
    const sight = support()?.sight?.(a,b)?.sees
    const result = view(row,sight,nativeState(b))
    const stamp = JSON.stringify([key,row.revision,result.sight,result.native,
      a.document._stats?.modifiedTime,b.document._stats?.modifiedTime,canvas.scene._stats?.modifiedTime])
    return Object.freeze({...result,stamp})
  }
  async function apply(a,b,review,command,report) {
    await store.commit(data => {
      const current = read(a,b)
      if (!current || current.stamp !== review?.stamp) throw Error('Stale detection review')
      const key = pairKey(a,b), row = data.pairs[key] ?? empty
      if (report && data.results?.[report.id]?.[key]) throw Error('Already reviewed')
      const next = command ? decide(row,command,review.revision) : row
      if (report) {
        const entry = {degree:report.degree,state:report.state,revision:next.revision}
        const results = {...data.results,[report.id]:{...data.results?.[report.id],[key]:entry}}
        return {...data,results,pairs:{...data.pairs,[key]:next}}
      }
      return row === next ? data : {...data,pairs:{...data.pairs,[key]:next}}
    })
    return read(a,b)
  }
  async function manage(a = canvas.tokens.controlled[0], b = [...game.user.targets][0]) {
    const review = read(a,b)
    if (!review) return null
    return managePair(a,b,review,choice => apply(a,b,review,choice))
  }
  const adapter = Object.freeze({...base,
    identifiable:(a,b) => mask.permission(a,b) === '1',
    located:(a,b) => mask.permission(a,b) === '2',
    state(b,sees,a) {
      if (game.user.isGM && a && store.head() && currentPair(globalThis.canvas,a,b)) {
        const record = store.current()?.pairs[pairKey(a,b)]
        if (record && (record.override || record.correction || record.action)) {
          const state = view(record,sees,nativeState(b)).applied
          return state === 'observed' ? '' : state ? state[0].toUpperCase()+state.slice(1) : ''
        }
      }
      return base.state(b,sees)
    }
  })
  return {adapter,store,mask,record:apply,api:Object.freeze({version:1,get:read,apply:(a,b,r,c) => apply(a,b,r,c),manage})}
}
