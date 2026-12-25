import assert from 'node:assert/strict'
import {World} from '../sim/world.js'
import {advanceSupplies,supplySchedule} from '../sim/supplies.js'
import {statistics} from '../sim/network.js'
import {combat,march} from '../sim/combat.js'
import {economy} from '../sim/economy.js'
import {newEra} from '../sim/dynasty.js'
import {STATS,SUPPLIES,square} from '../common.js'

function start(seed=731){
  const world=new World({seed})
  world.join({name:'先锋',flag:'青龙'},true)
  assert.equal(supplySchedule(world),null)
  world.join({name:'后军',flag:'玄武'},true)
  return world
}
const restore=world=>new World(JSON.parse(JSON.stringify(world.serialize())))
const world=start()
const [first,second]=world.teams
assert.deepEqual([first.wood,first.stone,first.coin,first.shieldUntil],[150,20,110,300])
const schedule=supplySchedule(world)
assert.equal(schedule.start,300)
assert.equal(schedule.end,650)
assert.deepEqual(statistics(world,{}).supply,schedule)
world.tick=299
world.step({})
assert.equal(world.order,null)
const before=restore(world)
for(const test of [world,before]){
  test.step({})
  const team=test.teams[0]
  const {wood,coin,ore}=SUPPLIES[schedule.kind]
  assert.equal(test.order,schedule.kind)
  assert.deepEqual([team.wood,team.coin,team.ore],[150+wood,110+coin,8+ore])
  assert.equal(test.era.events.length,1)
}
const after=restore(world)
after.step({})
assert.equal(after.order,world.order)
assert.deepEqual(after.era.events,world.era.events)
assert.equal(after.teams[0].wood,first.wood)
assert.equal(after.teams[0].coin,first.coin)
world.tick=649
advanceSupplies(world)
assert.equal(world.order,schedule.kind)
world.tick++
advanceSupplies(world)
assert.equal(world.order,null)
assert.equal(supplySchedule(world).start,900)
world.tick=900
first.wood=9998
second.eliminated=true
const previous=second.coin
advanceSupplies(world)
assert.equal(first.wood,9999)
assert.equal(second.coin,previous)
newEra(world)
assert.equal(supplySchedule(world).start,world.tick+300)
assert.equal(world.order,null)
const orders=new Set()
for(const seed of [731,732,733,734,735,736]){
  const test=start(seed)
  for(let block=0;block<3;block++){
    const group=[]
    for(let draw=0;draw<3;draw++){
      test.tick=300+600*(block*3+draw)
      const event=supplySchedule(test)
      assert.equal(event.start,test.tick)
      group.push(event.kind)
    }
    orders.add(group.join())
    assert.deepEqual(group.sort(),Object.keys(SUPPLIES).sort())
  }
}
assert.ok(orders.size>1)

const drill=start()
const [home,enemy]=drill.teams
drill.tick=500
drill.order='draft'
const hq=home.buildings[0]
const barracks={...hq,kind:'barracks',id:drill.next++}
home.buildings.push(barracks)
economy(drill,home,{train:['worker','guard']})
assert.equal(hq.queue,STATS.worker.train-1)
assert.equal(barracks.queue,STATS.guard.train-2)
barracks.queue=1
economy(drill,home,{})
assert.equal(barracks.queue,0)
const guard=home.units.at(-1)
assert.equal(guard.kind,'guard')
const origin={x:guard.x,z:guard.z}
drill.reindex()
drill.order=null
march(drill,home,{attack:'nearest'})
const distance=Math.sqrt(square(guard,origin))
assert.ok(distance>0)
Object.assign(guard,origin)
drill.order='march'
march(drill,home,{attack:'nearest'})
assert.ok(Math.abs(Math.sqrt(square(guard,origin))-distance*1.75)<.001)
const target=enemy.buildings[0]
target.kind='farm'
const town={...target,kind:'town',id:drill.next++}
enemy.buildings.push(town)
drill.reindex()
march(drill,home,{attack:'nearest',priority:'hq'})
assert.equal(guard.target,town.id)
Object.assign(guard,{x:town.x,z:town.z})
drill.reindex()
function hit(victim,order){
  drill.order=order
  guard.ready=0
  guard.windup={id:victim.id,at:drill.tick}
  const hp=victim.hp
  combat(drill)
  return hp-victim.hp
}
assert.equal(hit(town,'siege'),STATS.guard.damage*3)
assert.equal(hit(town,'draft'),STATS.guard.damage*1.5)
assert.equal(hit(town,null),STATS.guard.damage)
assert.equal(hit(enemy.units[0],'siege'),STATS.guard.damage)
console.log('军需顺序、跨局、发放与读档、征兵、行军和攻城效果通过')
