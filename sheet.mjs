import {ghost} from './ghost.mjs'
// PF2e 8 expands summaries lazily. Reuse its existing controls without rendering
// a second button or changing the sheet, spell, native Region or Chat handlers.
const kinds = new Set(['burst','cone','cube','cylinder','emanation','line','ring','square'])
const positive = n => Number.isFinite(n) && n > 0
const bound = new WeakSet()

export function dimensions({type, distance, width, height}, grid) {
  const size = Number(distance)
  if (!kinds.has(type) || !positive(size)) return null
  const spec = {kind:type, size}
  if (type === 'line') {
    const feet = Number(width ?? 5)
    if (!positive(feet)) return null
    spec.width = Math.max(5, feet)
  }
  if (type === 'ring') {
    // PF2e measures to the center of the band and rounds each half in pixels.
    if (!positive(grid)) return null
    const half = Math.floor(grid / 2) * 5 / grid
    spec.size = size + half
    spec.innerRadius = Math.max(0, size - half)
  }
  if (height != null && ['ring','cylinder','square'].includes(type)) {
    if (!positive(Number(height))) return null
    spec.height = Number(height)
  }
  return spec
}

function range(spec, spell) {
  const text = spell.system?.range?.value ?? ''
  const feet = spell.range?.max ?? Number(/^\s*(\d+(?:\.\d+)?)\s*(?:ft\.?|feet)?\s*$/i.exec(text)?.[1])
  if (Number.isFinite(feet) && feet >= 0) spec.range = feet
  return spec
}

const spellRow = '.spell-list li.spell[data-entry-id][data-item-id][data-cast-rank]'

function rowCast(actor, row) {
  const {entryId, itemId, slotId, groupId} = row
  const castRank = Number(row.castRank)
  if (!Number.isInteger(castRank) || castRank < 1 || castRank > 10) return null
  const book = actor?.spellcasting?.collections?.get(entryId)
  const spell = book?.get(itemId)
  if (!spell?.isOfType('spell') || spell.actor !== actor || spell.isOwner === false ||
      castRank < spell.baseRank) return null
  // Prepared spells may occupy several rows or be reassigned before confirmation.
  if (book.entry?.isPrepared && !book.entry.isFlexible && slotId != null) {
    const group = groupId === 'cantrips' ? 0 : Number(groupId ?? castRank)
    const slot = book.entry.system.slots['slot' + group]?.prepared?.[slotId]
    if (slot?.id !== itemId) return null
  }
  return {spell, item:spell.loadVariant({castRank, entryId}) ?? spell}
}

export function rowSpell(actor, row) {
  const cast = rowCast(actor, row)
  if (!cast || cast.spell.hasVariants || cast.spell.system.traits?.value?.includes('aura')) return null
  const {item,spell} = cast
  const area = item.system.area
  if (!area || item.system.traits?.value?.includes('aura')) return null
  const spec = dimensions({...area, distance:area.value}, canvas.dimensions?.size)
  return spec && {item:spell, spec:range(spec,item)}
}

function appAt(el) {
  const v2 = el.closest('.application')
  return v2 ? foundry.applications.instances.get(v2.id) :
    ui.windows?.[Number(el.closest('.app.sheet')?.dataset.appid)]
}

function resolveItem(uuid) {
  return (globalThis.foundry?.utils?.fromUuidSync ?? globalThis.fromUuidSync)(uuid, {strict:false})
}

function source(actor, doc) {
  const owns = t => t?.isOwner && !ghost(t.document) && t.actor?.isOwner && (!actor || t.actor === actor) &&
    t.document.parent === canvas.scene && canvas.tokens.get(t.id) === t
  if (doc) {
    const t = doc.object ?? doc
    return owns(t) ? t : null
  }
  // A tokenless link needs an explicit selection. A bound actor may also have
  // exactly one live representation. Never guess between linked duplicates.
  const matching = canvas.tokens.controlled.filter(owns)
  if (matching.length) return matching.length === 1 ? matching[0] : null
  if (!actor) return null
  const available = canvas.tokens.placeables.filter(owns)
  return available.length === 1 ? available[0] : null
}

function sheetRequest(button, app) {
  const row = button.closest(spellRow)
  const actor = app?.actor
  if (!row || !actor?.isOwner || app.isEditable === false) return null
  const data = {...row.dataset}
  const read = () => rowSpell(actor, data)
  const first = read()
  if (!first) return null
  const {item, spec} = first
  const value = JSON.stringify(spec)
  return {actor, doc:app.token ?? actor.token, item, spec, current() {
    const next = read()
    return next?.item === item && JSON.stringify(next.spec) === value
  }}
}

function inlineRequest(link, app) {
  const spec = dimensions(link.dataset, canvas.dimensions?.size)
  if (!spec) return null
  const mid = link.closest('[data-message-id]')?.dataset.messageId
  const msg = mid ? game.messages.get(mid) : null
  const readable = () => !mid || (msg && game.messages.get(mid) === msg && msg.visible && msg.isContentVisible)
  if (!readable()) return null
  const sheet = app?.document ?? app?.actor
  const owner = sheet?.documentName === 'Actor' ? sheet : null
  const row = owner && link.closest(spellRow)
  const data = row && {...row.dataset}
  const iid = data?.itemId ?? link.closest('[data-item-id]')?.dataset.itemId
  const uuid = link.dataset.itemUuid
  const item = uuid ? resolveItem(uuid) :
    sheet?.documentName === 'Item' ? sheet : owner?.items.get(iid) ?? msg?.item
  if (uuid && item?.documentName !== 'Item') return null
  const actor = item?.actor ?? msg?.actor ?? owner
  if ((owner && actor !== owner) || (msg?.actor && actor !== msg.actor)) return null
  // An enriched link can carry the base UUID even when its spell was heightened
  // or a variant was selected. Only inherit range from the same native source.
  const readRange = () => {
    if (data) {
      const cast = rowCast(owner,data)
      if (!cast || (item && cast.spell !== item)) return null
      return range({},cast.item)
    }
    if (!item?.isOfType?.('spell')) return {}
    const cast = msg?.item
    const same = cast && (cast === item || cast.original === item ||
      (cast.actor === item.actor && cast.uuid && cast.uuid === item.uuid))
    return range({},same ? cast : item)
  }
  const limit = readRange()
  if (!limit) return null
  Object.assign(spec,limit)
  const sameRange = () => {
    const now = readRange()
    return now !== null && now.range === limit.range
  }
  const token = msg?.token ?? app?.token ?? actor?.token
  if ((msg?.speaker?.token && !msg.token) || (msg?.speaker?.actor && !msg.actor)) return null
  const visible = () => sheet?.visible !== false && item?.visible !== false
  if (!visible()) return null
  const version = msg?._stats?.modifiedTime
  const parent = item && item.actor?.items?.get(item.id) === item ? item.actor : null
  return {actor, doc:token, item, spec, current:() => readable() && visible() &&
    msg?._stats?.modifiedTime === version && (!uuid || resolveItem(uuid) === item) &&
    (!parent || parent.items.get(item.id) === item) &&
    (!owner || !iid || uuid || owner.items.get(iid) === item) && sameRange()}
}

export function startArea(api, request) {
  if (!request || !api?.playing || !canvas.ready || game.socket?.connected === false) return false
  const {spec, actor, doc, item, current} = request
  if (api.supportsArea && !api.supportsArea(spec)) return false
  const t = source(actor, doc)
  if (!t) return false
  const scene = canvas.scene, identity = t.actor, user = game.user.id
  const version = item?._stats?.modifiedTime
  const valid = () => {
    try {
      return !!(api.playing && canvas.ready && game.socket?.connected !== false &&
        canvas.scene === scene && game.user.id === user && t.actor === identity &&
        source(identity,t.document) === t && item?._stats?.modifiedTime === version && current())
    } catch { return false }
  }
  return api.beginArea(t, spec, valid) === true
}

export function bindAreas(doc, api) {
  if (!api || bound.has(doc)) return
  bound.add(doc)
  doc.addEventListener('click', event => {
    if (!api.playing || typeof api.beginArea !== 'function' || event.defaultPrevented || event.button !== 0) return
    const el = event.target
    const button = el.closest?.('.item-summary .button-group button[data-action="spellTemplate"]')
    const link = el.closest?.('a.effect-area[data-effect-area]')
    if ((!button && !link) || el.closest('[data-pf2-repost], [disabled], [inert], [hidden], [contenteditable="true"]')) return
    try {
      const app = appAt(el)
      const request = button ? sheetRequest(button,app) : inlineRequest(link,app)
      if (!startArea(api,request)) return
      event.preventDefault()
      event.stopImmediatePropagation()
    } catch { /* Missing optional source or capability leaves PF2e in control. */ }
  }, true)
}
