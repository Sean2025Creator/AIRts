import assert from 'node:assert/strict'
import {World} from '../sim/world.js'
import {program,publish} from '../sim/program.js'
import {BenchStrategies,seedWorld,example} from './roster.js'
import {Projection} from '../sim/network.js'
import {FrameReader} from '../replication.js'

const world=new World({seed:731})
const strategies=new BenchStrategies()

function spectator(){
  const projection=new Projection(),reader=new FrameReader(),slots=new Map()
  return {projection,send(packet){
    const frame=reader.decode(packet)
    if(frame.full)slots.clear()
    for(const slot of frame.remove)slots.delete(slot)
    for(const [slot,id] of frame.add)slots.set(slot,id)
    assert.equal(slots.size,world.entities.length)
    for(const [slot,id] of slots){
      const item=world.byId.get(id)
      assert.equal(frame.positions[2*slot],Math.round(item.x*32))
      assert.equal(frame.positions[2*slot+1],Math.round(item.z*32))
    }
    assert.equal(frame.stats?.focus?.log,undefined)
  }}
}

await seedWorld(world)
const first=world.teams[0]
assert.equal(strategies.commander({...first,bot:false}),undefined)
assert.equal(strategies.commander({...first,program:{...first.program,code:first.program.code+' '}}),undefined)
assert.ok(strategies.commander(first))
for(const team of world.teams){
  team.bot=false
  team.lastSeenAt=Date.now()
  publish(team,program(example))
}
world.observation=()=>assert.fail('玩家决策不应生成战场观察对象')
{
  const sockets=[spectator()]
  let decisions=0
  for(let tick=0;tick<=650;tick++){
    if(tick===7||tick===102)sockets.push(spectator())
    if(tick===163)sockets[1].projection.reset()
    if(tick===235||tick===290){
      sockets[2].selected=first
      sockets[2].refresh=true
    }
    for(const socket of sockets)socket.projection.frame(world,socket)
    decisions+=world.teams.filter(team=>!team.eliminated&&team.program).length
    world.step(strategies)
    assert.ok(world.teams.every(team=>!team.failures))
  }
  assert.equal(strategies.metrics.completed,decisions)
  assert.ok(strategies.metrics.completed>10000)
  assert.ok(world.stats.built>0)
  assert.ok(world.stats.trained>0)
  console.log('20 方规则策略、建造征兵与错峰同步通过')
}
