import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createEvents} from '../events.mjs'

const blind={version:1,type:'blind-roll'}
function fixture() {
  const game={world:{id:'here'},socket:{connected:true},user:{id:'gm',isGM:true,isActiveGM:true},
    messages:Object.assign(new Map(),{contents:[]})}
  const publicCues=[],privateCues=[],attacks=[]
  const m=createEvents(game,doc=>attacks.push(doc))
  m.sync()
  const events=m.api
  events.onCue(c=>publicCues.push(c))
  events.music.subscribe(c=>publicCues.push(c))
  const off=events.music.onPrivateRoll(c=>privateCues.push(c))
  function insert(extra={}) {
    const doc={id:'card'+game.messages.size,visible:true,isContentVisible:true,
      isRoll:true,blind:true,whisper:['gm'],flags:{pf2e:{context:{type:'attack-roll',options:['secret']}}},
      ...extra}
    game.messages.set(doc.id,doc)
    game.messages.contents.push(doc)
    return doc
  }
  const create=doc=>m.observe(doc,'create')
  return {game,m,events,publicCues,privateCues,attacks,insert,create,off}
}

test('blind GM rolls including native dice and secret checks emit only a frozen private signal',()=>{
  const {insert,create,publicCues,privateCues,attacks}=fixture()
  const doc=insert()
  for(const key of ['rolls','outcome','speaker','content','author']){
    Object.defineProperty(doc,key,{get(){throw Error('read private '+key)}})
  }
  create(doc)
  create(insert({flags:{},whisper:[]}))
  create(insert({flags:{},whisper:['other'],isAuthor:true}))
  assert.deepEqual(privateCues,[blind,blind,blind])
  assert.ok(privateCues.every(c=>Object.isFrozen(c) && Reflect.ownKeys(c).length===2))
  assert.deepEqual(publicCues,[])
  assert.deepEqual(attacks,[])
  const pub=insert({blind:false,whisper:[],flags:{pf2e:{context:{type:'attack-roll'}}}})
  create(pub)
  assert.deepEqual(publicCues,[{version:1,type:'roll'}])
  assert.deepEqual(attacks,[pub])
  assert.equal(privateCues.length,3)
})

test('ordinary whispers, secret nonblind rolls, non-rolls and unauthorized clients stay silent',()=>{
  for(const fields of [
    {blind:false,flags:{}},{blind:false,whisper:[]},{blind:'true',whisper:[]},
    {isRoll:false},{isContentVisible:false},{visible:false},{whisper:['other']},
    {whisper:null},{isAuthor:true,isContentVisible:false}
  ]){
    const x=fixture()
    x.create(x.insert(fields))
    assert.deepEqual([...x.privateCues,...x.publicCues,...x.attacks],[])
  }
  for(const deny of [
    x=>x.game.user.isGM=false,x=>x.game.user.isActiveGM=false,
    x=>x.game.socket.connected=false,x=>x.game.world.id='elsewhere',
    x=>x.m.resetMusic(),x=>x.m.stop()
  ]){
    const x=fixture()
    deny(x)
    x.create(x.insert())
    assert.deepEqual([...x.privateCues,...x.publicCues,...x.attacks],[])
  }
})

test('no private replay on historical load, duplicate create, edit, replacement, reconnect or late access',()=>{
  const {m,game,events,insert,create,privateCues,off}=fixture()
  const loaded=insert()
  m.sync()
  create(loaded)
  const doc=insert()
  create(doc)
  create(doc)
  doc.flags={}
  m.observe(doc,'update')
  game.socket.connected=false
  m.resetMusic()
  const offline=insert()
  create(offline)
  game.socket.connected=true
  m.syncMusic()
  create(offline)
  const hidden=insert({isContentVisible:false})
  create(hidden)
  hidden.isContentVisible=true
  create(hidden)
  const edited=insert()
  m.observe(edited,'update')
  create(edited)
  const replaced=insert()
  game.messages.set(replaced.id,{...replaced})
  create(replaced)
  const late=[]
  events.music.onPrivateRoll(c=>late.push(c),{replay:true})
  m.sync()
  create(doc)
  game.messages.delete(doc.id)
  m.observe(doc,'delete')
  assert.deepEqual(privateCues,[blind])
  assert.deepEqual(late,[])
  off()
  create(insert())
  assert.deepEqual(privateCues,[blind])
  assert.deepEqual(late,[blind])
})

test('private delivery rechecks authority, document identity and permission between observers',()=>{
  for(const invalidate of [
    x=>x.game.user.isActiveGM=false,x=>x.game.socket.connected=false,
    x=>x.doc.isContentVisible=false,x=>x.doc.blind=false,x=>x.game.messages.delete(x.doc.id),
    x=>x.game.user={...x.game.user,id:'other'},x=>x.m.stop()
  ]){
    const x=fixture()
    x.doc=x.insert()
    x.events.music.onPrivateRoll(()=>invalidate(x))
    const later=[]
    x.events.music.onPrivateRoll(c=>later.push(c))
    x.create(x.doc)
    assert.deepEqual(x.privateCues,[blind])
    assert.deepEqual(later,[])
  }
  const x=fixture()
  assert.throws(()=>x.events.music.onPrivateRoll(null),TypeError)
  x.events.subscribe(()=>{x.game.user.isActiveGM=false})
  x.create(x.insert())
  assert.deepEqual(x.privateCues,[])
  x.m.stop()
  assert.throws(()=>x.events.music.onPrivateRoll(()=>{}),TypeError)
})
