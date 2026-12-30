import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createEvents} from '../events.mjs'

const start={version:1,type:'combat-start'}
const end={version:1,type:'combat-end'}
function fixture() {
  const scene={id:'scene',active:true,tokens:new Map()}
  const token={id:'secret-id',parent:scene,hidden:false,disposition:1}
  scene.tokens.set(token.id,token)
  const row={id:'row',hidden:false,token}
  const combat={id:'encounter',round:0,active:true,visible:true,scene,combatants:new Map([[row.id,row]])}
  const g={world:{id:'world'},scenes:{active:scene},combats:new Map([[combat.id,combat]]),
    user:{id:'gm',isGM:true,isActiveGM:true},socket:{connected:true},messages:Object.assign(new Map(),{contents:[]})}
  const m=createEvents(g)
  const music=m.api.music
  const events=[],rolls=[],chat=[]
  m.api.onCue(c=>rolls.push(c))
  m.api.subscribe(e=>chat.push(e))
  const off=music.subscribe(c=>events.push(c))
  const round=n=>{combat.round=n;m.observeCombat(combat,'update',{round:n})}
  const remove=()=>{g.combats.delete(combat.id);m.observeCombat(combat,'delete')}
  m.sync()
  return {m,g,music,combat,row,token,scene,round,remove,events,rolls,chat,off}
}

test('music is a separate frozen API, with no identities, outcome, replay or Chat cross-talk',()=>{
  const {m,g,music,combat,round,remove,events,rolls,chat}=fixture()
  assert.ok(Object.isFrozen(music))
  assert.deepEqual(Object.keys(music).sort(),['difficulty','onDifficulty','onEvent','onMoment','onPrivateRoll','onScene','scene','subscribe','version'])
  assert.equal(music.version,1)
  assert.equal(m.api.version,1)
  assert.throws(()=>music.subscribe(null),TypeError)
  Object.defineProperty(combat,'outcome',{get(){throw Error('outcome accessed')}})
  round(1);round(1);round(2)
  const later=[]
  const off=music.subscribe(c=>later.push(c),{replay:true})
  const doc={id:'roll',visible:true,isContentVisible:true,whisper:[],isRoll:true,
    flags:{pf2e:{context:{type:'attack-roll'}}}}
  g.messages.set(doc.id,doc)
  m.observe(doc,'create')
  round(0);round(0)
  assert.deepEqual(later,[end])
  off()
  round(1);remove();remove()
  assert.deepEqual(events,[start,end,start,end])
  assert.ok(events.every(Object.isFrozen))
  assert.equal(chat.length,1)
  assert.deepEqual(rolls,[{version:1,type:'roll'}])
  assert.deepEqual(later,[end])
})

test('only public active-table encounters qualify, including scene-less encounters with public placements',()=>{
  for(const obscure of [
    x=>x.g.user.isGM=false,x=>x.g.user.isActiveGM=false,x=>x.g.socket.connected=false,
    x=>x.g.world.id='another',x=>x.combat.hidden=true,x=>x.combat.secret=true,x=>x.combat.visible=false,
    x=>x.combat.active=false,x=>x.combat.scene={},x=>x.scene.active=false,
    x=>x.combat._source={scene:'other'},x=>x.combat.combatants.clear(),x=>x.row.hidden=true,
    x=>x.row.isSecret=true,x=>x.row.token=null,x=>x.token.hidden=true,x=>x.token.isSecret=true,
    x=>x.token.disposition=-2,x=>delete x.token.disposition,
    x=>x.token.flags={'kars-3d-support':{ghost:true}},
    x=>{const hidden={...x.token,id:'troop',hidden:true}
        x.scene.tokens.set(hidden.id,hidden);x.row.tokens=[x.token,hidden]},
    x=>x.token.parent={},x=>x.scene.tokens.delete(x.token.id),
    x=>x.combat.combatants.set('other',{hidden:true,get token(){throw Error('hidden')}}),
    x=>{x.row.group='group';x.combat.groups=new Map([['group',{hidden:true}]])}
  ]){
    const x=fixture()
    obscure(x);x.round(1);x.round(2);x.remove()
    assert.deepEqual(x.events,[],String(obscure))
    const y=fixture()
    y.round(1);obscure(y);y.remove()
    assert.deepEqual(y.events,[start],String(obscure))
  }
  const x=fixture()
  x.combat.scene=null
  x.round(1);x.remove()
  assert.deepEqual(x.events,[start,end])
})

test('prepared group and raw group ID must resolve to the same current public row',()=>{
  const {combat,row,round,events}=fixture()
  const group={id:'group',hidden:false}
  combat.groups=new Map([[group.id,group]])
  row.group=group.id
  round(1);round(0)
  row.group=group
  round(1);round(0)
  group.hidden=true
  round(1);round(0)
  combat.groups.set(group.id,{...group,hidden:false})
  round(1);round(0)
  row.group=null
  row._source={group:'missing'}
  round(1);round(0)
  assert.deepEqual(events,[start,end,start,end])
})

test('hidden start, role transfer, late notices, creation and document replacement cannot fabricate a start',()=>{
  const {m,g,row,combat,round,events}=fixture()
  row.hidden=true
  round(1)
  row.hidden=false
  round(2);round(0)
  g.user.isActiveGM=false
  round(1)
  g.user.isActiveGM=true
  round(2);round(0)
  assert.deepEqual(events,[])
  const fresh={...combat,round:1}
  g.combats.set(combat.id,fresh)
  m.observeCombat(fresh,'create')
  m.observeCombat(fresh,'create')
  round(1)
  m.observeCombat(combat,'delete')
  m.observeCombat(fresh,'delete')
  m.observeCombat(fresh,'update',{round:1})
  assert.deepEqual(events,[])
  fresh.round=0
  m.observeCombat(fresh,'update',{round:0})
  assert.deepEqual(events,[end])
})

test('startup, late subscription and reconnect silently seed state, stopped world never delivers',()=>{
  const {m,combat,music,events,round,remove}=fixture()
  combat.round=2
  m.sync()
  round(3)
  m.resetMusic()
  round(0);round(1)
  m.syncMusic()
  round(2)
  assert.deepEqual(events,[])
  round(0);round(1)
  assert.deepEqual(events,[end,start])
  m.stop();remove()
  assert.deepEqual(events,[end,start])
  assert.throws(()=>music.subscribe(()=>{}),TypeError)
})

test('listener failure, unsubscribe during dispatch and loss of GM authority are isolated',()=>{
  const {music,g,events,round,off}=fixture()
  const calls=[]
  off()
  const bad=music.subscribe(()=>{throw Error('private observer')})
  const first=music.subscribe(()=>{removeLater();calls.push('A')})
  const removeLater=music.subscribe(()=>calls.push('B'))
  music.subscribe(()=>{g.user.isActiveGM=false})
  music.subscribe(()=>calls.push('C'))
  round(1)
  bad();first();round(0)
  assert.deepEqual(calls,['A'])
  assert.deepEqual(events,[])
})
