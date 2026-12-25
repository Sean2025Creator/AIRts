import assert from 'node:assert/strict'
import {World} from '../sim/world.js'
import {newEra} from '../sim/dynasty.js'
import {Projection,statistics} from '../sim/network.js'
import {FrameReader} from '../replication.js'
import {BLUEPRINT,DISASTERS,STEP} from '../common.js'

const second=1000/STEP
const reload=world=>new World(JSON.parse(JSON.stringify(world.serialize())))
function start(seed){
  const world=new World({seed})
  world.join({name:'震中',flag:'青龙'},true)
  world.join({name:'远方',flag:'玄武'},true)
  return world
}
function build(world,team,kind,point,extra={}){
  const item={id:world.next++,owner:team.id,kind,x:point.x,z:point.z,hp:BLUEPRINT[kind].hp,left:0,queue:0,ready:0,...extra}
  team.buildings.push(item)
  return item
}
for(const [seed,kind] of [[731,'quake'],[732,'meteor']]){
  const world=start(seed)
  const [home,other]=world.teams
  const fort=build(world,home,'fort',home.spawn,{x:home.spawn.x+8})
  world.reindex()
  world.step({})
  const at=world.era.disasterAt
  assert.ok(at>=100*second&&at<=140*second)
  while(world.tick<at-8*second-1)world.step({})
  assert.equal(statistics(world,{}).disaster,null)
  const before=reload(world)
  world.step({})
  before.step({})
  const forecast={kind,at,x:fort.x,z:fort.z}
  assert.deepEqual(statistics(world,{}).disaster,forecast)
  assert.deepEqual(before.era.disaster,forecast)
  const {radius,cap,limit,name}=DISASTERS[kind]
  const excluded=[home.buildings[0],...home.units,
    build(world,home,'town',fort),build(world,home,'farm',fort,{left:2}),
    build(world,home,'farm',fort,{hp:1}),build(world,home,'farm',fort,{hp:110}),
    build(world,home,'farm',fort,{x:fort.x+radius+1}),
    build(world,other,'farm',fort)]
  other.shieldUntil=at+1
  const weak=build(world,home,'farm',fort,{hp:111,x:fort.x+radius})
  const health=excluded.map(item=>item.hp)
  world.reindex()
  while(world.tick<at-1)world.step({})
  assert.equal(fort.hp,BLUEPRINT.fort.hp)
  const saved=reload(world)
  const reader=new FrameReader(),projection=new Projection()
  const viewer={send:bytes=>reader.decode(bytes)}
  projection.frame(world,viewer)
  assert.deepEqual(reader.stats.disaster,forecast)
  for(const match of [world,saved]){
    match.step({})
    assert.equal(match.byId.get(fort.id).hp,BLUEPRINT.fort.hp-cap)
    assert.equal(match.byId.get(weak.id).hp,110)
    assert.deepEqual(excluded.map(item=>match.byId.get(item.id).hp),health)
    assert.deepEqual(match.era.disaster,{...forecast,affected:2})
    assert.ok(match.era.disasterAt-at>=120*second&&match.era.disasterAt-at<=180*second)
    assert.match(match.teams[0].log[0].message,new RegExp(name))
    assert.ok(!match.teams[1].log[0].message.includes(name))
    assert.equal(match.teams[0].intel?.alarm,undefined)
    assert.equal(match.stats.razed+match.stats.kills,0)
  }
  projection.frame(world,viewer)
  assert.equal(reader.stats.disaster.affected,2)
  assert.deepEqual(saved.era,world.era)
  const restored=reload(world)
  for(let tick=0;tick<4*second;tick++)restored.step({})
  assert.equal(statistics(restored,{}).disaster,null)
  assert.equal(restored.byId.get(fort.id).hp,fort.hp)
  assert.equal(restored.era.events.filter(event=>event.message.includes(name)).length,1)
  for(let tick=0;tick<4*second;tick++)world.step({})
  projection.frame(world,viewer)
  assert.equal(reader.stats.disaster,null)
  newEra(world)
  assert.equal(world.era.disaster,undefined)
  world.step({})
  assert.ok(world.era.disasterAt>=world.era.start+100*second)

  const dense=start(seed)
  const team=dense.teams[0]
  const farms=Array.from({length:9},()=>build(dense,team,'farm',team.spawn))
  dense.reindex()
  dense.tick=at-8*second-1
  while(dense.tick<at)dense.step({})
  assert.equal(farms.filter(item=>item.hp<BLUEPRINT.farm.hp).length,limit)
  assert.equal(farms[0].hp,kind==='quake'?214:207)
}
console.log('地震和流星通过 · 预警同步、读档、半血保护、受损数量、伤害上限与换局')
