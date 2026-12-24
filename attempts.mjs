// A row is one requested decision for one target. Its permanent action ID
// can be shared by its siblings. Effects and resource changes are not performed.
export const retained = row => ['pending','claimed','failed','review'].includes(row.status)

export function controller(users,actor,initiator,gm,eligible=()=>true) {
  const pool=[...users].filter(u=>u.active && !u.isGM && eligible(u) && actor.testUserPermission(u,'OWNER'))
  const preference=u=>u.id===initiator?0:u.character?.uuid===actor.uuid?1:2
  pool.sort((a,b)=>preference(a)-preference(b)||a.id.localeCompare(b.id))
  return pool[0]?.id??gm
}

export function chooseOwner(users,actor,preferred,gm,card) {
  const canSee = u => !card.blind && (!card.whisper?.length || card.whisper.includes(u.id))
  const initiator=card.author && !card.author.isGM && actor.testUserPermission(card.author,'OWNER') ? card.author.id : preferred
  return controller(users,actor,initiator,gm,canSee)
}

export function openAttempt({actionId,attemptId,cardId,actorId,target,preferred,owner}) {
  return {actionId,attemptId,cardId,actorId,target,preferred,owner,revision:1,status:'pending',
    messageId:null,history:[],sources:[]}
}

export function step(row,command,{owner,sender,gm,attemptId,checked=false}) {
  if (!row || command.revision !== row.revision || command.attemptId !== row.attemptId) throw Error('Stale request')
  if (!gm && (sender !== owner || sender !== row.owner || command.type !== 'claim')) throw Error('Not authorized')
  const next = {...row,revision:row.revision+1}
  const requireState = (...states) => {
    if (!states.includes(row.status)) throw Error('Invalid request state')
  }
  const replace = reason => {
    if (!attemptId || attemptId === row.attemptId || row.sources.length) throw Error('Review prior sources before replacement')
    const {history,...prior} = row
    next.history = [...history,{...prior,reason}]
    next.attemptId = attemptId
    next.owner = owner
    next.messageId = null
  }
  const bind = () => {
    if (!checked || !command.messageId || row.messageId === command.messageId ||
        row.history.some(h => h.messageId === command.messageId)) throw Error('Check native evidence')
    next.messageId = command.messageId
    next.status = 'resolved'
  }
  switch (command.type) {
    case 'claim':
      requireState('pending')
      if (owner !== row.owner || sender !== owner) throw Error('Reassign request')
      next.status = 'claimed'
      break
    case 'route':
      requireState('claimed','pending','review','failed')
      if (row.owner === owner) return row
      next.owner = owner
      if (row.status === 'claimed') next.status = 'review'
      break
    case 'fail':
      requireState('claimed','pending')
      next.status = 'failed'
      break
    case 'retry':
      requireState('failed','review')
      if (!checked) throw Error('Check for existing native evidence')
      replace('retry')
      next.status = 'pending'
      break
    case 'resolve':
      requireState('pending','claimed','failed','review')
      bind()
      break
    case 'reroll':
      requireState('resolved','completed','reverted')
      replace('superseded')
      bind()
      break
    case 'complete':
      requireState('resolved')
      next.status = 'completed'
      next.sources = [...new Set(command.sources ?? [])]
      if (next.sources.some(s=>typeof s !== 'string' || !s)) throw Error('Invalid source')
      break
    case 'undo':
      requireState('completed')
      if (!row.sources.includes(command.source)) throw Error('Unknown source')
      next.sources = row.sources.filter(id => id !== command.source)
      if (!next.sources.length) next.status = 'reverted'
      break
    case 'cancel':
      requireState('pending','claimed','failed','review')
      next.status = 'cancelled'
      break
    default: throw Error('Unknown action')
  }
  return next
}

// Expire at the specified combatant's completed turn, independent of tracker index.
export function turnEnded(due,event) {
  if (due.encounter !== event.encounter) return false
  if (event.type === 'end') return true
  if (event.combatant !== due.combatant) return false
  return event.type === 'remove' || event.type === 'completed' && event.sequence > due.after
}
