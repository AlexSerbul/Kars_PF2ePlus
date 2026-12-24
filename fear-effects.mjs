import {immune,requireThat} from './fear-policy.mjs'

export function grants(a,rows) {
  const result=[]
  const add=(actor,slug,value=1)=>result.push({actor:actor.uuid,slug,value})
  for (const {target:b,result:r} of rows) {
    if (r.dead) {
      requireThat(!b.isDead && !immune(b,['death']),'death')
      add(b,'dead')
    }
    if (r.frightened && !b.isImmuneTo?.('frightened')) add(b,'frightened',r.frightened)
    if (r.timed && !b.isImmuneTo?.(r.timed)) add(b,r.timed)
  }
  if (rows.some(row=>row.result.self) && !a.isImmuneTo?.('frightened')) add(a,'frightened',1)
  return result
}
const stamp=doc=>doc?._stats?.modifiedTime??doc?._source?._stats?.modifiedTime
const matches=(doc,r)=>doc?.id===r.id && doc.uuid===r.uuid && stamp(doc)===r.stamp &&
  (r.slug!=='frightened' || doc.value===r.value)
export async function grant(actor,command,approved) {
  const {slug,value}=command
  requireThat(actor.uuid===command.actor)
  let doc
  if (slug==='dead') {
    requireThat(approved===true && !actor.isDead && !actor.statuses?.has('dead') && !immune(actor,['death']),'death')
    const prior=new Set(actor.effects.keys())
    await actor.toggleStatusEffect('dead',{active:true,overlay:true})
    const added=[...actor.effects.values()].filter(e=>!prior.has(e.id) && e.statuses?.has('dead'))
    requireThat(added.length===1,'manual')
    doc=added[0]
  } else {
    const manager=game.pf2e.ConditionManager
    const condition=manager.getCondition(slug)
    requireThat(condition && !actor.isImmuneTo?.(slug),'immune')
    let data
    if (slug==='frightened') {
      // A separate native instance preserves pre-existing sources and their values.
      data=condition.toObject()
      delete data._id
      data.system.value.value=value
    } else {
      requireThat(['fleeing','confused'].includes(slug))
      const uuid=manager.conditions?.get(slug)?.uuid??condition.sourceId
      requireThat(uuid,'condition')
      data={type:'effect',name:condition.name,img:condition.img,system:{
        duration:{value:1,unit:'rounds',expiry:'turn-start',sustained:false},
        rules:[{key:'GrantItem',uuid,inMemoryOnly:true}]}}
    }
    const prior=new Set(actor.items.keys())
    ;[doc]=await actor.createEmbeddedDocuments('Item',[data])
    requireThat(doc?.id && !prior.has(doc.id),'manual')
  }
  requireThat(doc?.uuid && Number.isFinite(stamp(doc)),'manual')
  return {...command,id:doc.id,uuid:doc.uuid,stamp:stamp(doc)}
}
export function canUndo(actor,receipt) {
  requireThat(actor.uuid===receipt.actor)
  const doc=(receipt.slug==='dead'?actor.effects:actor.items).get(receipt.id)
  return !doc || matches(doc,receipt)
}
export async function undo(actor,receipt) {
  requireThat(canUndo(actor,receipt),'manual')
  const effect=receipt.slug==='dead'
  if (!(effect?actor.effects:actor.items).has(receipt.id)) return
  await actor.deleteEmbeddedDocuments(effect?'ActiveEffect':'Item',[receipt.id])
  requireThat(!(effect?actor.effects:actor.items).has(receipt.id),'manual')
}
