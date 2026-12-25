import assert from 'node:assert/strict'
import {World} from '../sim/world.js'
import {advanceFront} from '../sim/front.js'
import {economy} from '../sim/economy.js'
import {statistics,Projection} from '../sim/network.js'
import {FrameReader} from '../replication.js'
import {Influence} from '../client/influence.js'
import {newEra} from '../sim/dynasty.js'
import {checkVictory,standings,rules} from '../sim/standings.js'
import {FLAGS,STEP,CYCLE} from '../common.js'
import {tile} from '../atlas.js'

const passive={decide:()=>({})}
const reload=world=>new World(JSON.parse(JSON.stringify(world.serialize())))
function start(count){
  const world=new World({seed:731})
  for(let index=0;index<count;index++){
    const team=world.join({name:'守军'+index,flag:FLAGS[index].name},true)
    team.shieldUntil=0
    team.program={kind:'rules',code:'{"version":1,"plans":{"rest":{}},"rules":[],"default":"rest"}'}
  }
  return world
}

const oldBattle=start(2)
oldBattle.tick=1800
oldBattle.front.points[0].owner=1
oldBattle.front.points.push({...oldBattle.front.points[0],owner:2})
oldBattle.front.troops=[{id:oldBattle.next++,owner:1,kind:'guard',hp:112,expedition:true}]
oldBattle.front.ends=3000
oldBattle.front.lastBattle=0
const idle=reload(oldBattle)
assert.deepEqual(Object.keys(idle.front),['points'])
assert.equal(idle.front.points.length,2)
assert.equal(idle.front.points[0].owner,1)
assert.equal(idle.entities.length,6)
for(const turn of [1800,3000,6001]){
  idle.tick=turn
  advanceFront(idle)
  assert.equal(idle.front.points.length,2)
  assert.equal(idle.entities.length,6)
}

const hungry=start(1)
const army=hungry.teams[0]
hungry.recruit(army,'engineer',army.spawn)
for(let index=0;index<20;index++)hungry.recruit(army,'guard',army.spawn)
const wounded=army.units.at(-1)
wounded.hp=1
hungry.reindex()
army.food=0
army.population=army.units.length
hungry.tick=48
await hungry.step(passive)
assert.equal(army.units.length,23)
await hungry.step(passive)
assert.equal(army.hunger,1)
assert.equal(army.starved,2)
assert.equal(army.units.length,21)
assert.equal(army.population,21)
assert.equal(hungry.byId.has(wounded.id),false)
assert.equal(hungry.stats.kills,0)
assert.equal(army.kills,0)
assert.equal(statistics(hungry,{own:army}).focus.starved,2)
army.food=11
hungry.tick=99
await hungry.step(passive)
assert.equal(army.hunger,0)
assert.equal(army.starved,0)
assert.equal(army.units.length,21)
army.food=10
hungry.tick=149
await hungry.step(passive)
assert.equal(army.starved,1)
assert.equal(army.population,20)
assert.equal(reload(hungry).stats.starved,3)
for(let index=0;index<20;index++){
  hungry.tick+=49
  await hungry.step(passive)
}
assert.deepEqual(army.units.map(unit=>unit.kind),['worker','worker','engineer'])
assert.equal(hungry.stats.starved,20)
assert.equal(army.population,3)
assert.equal(army.eliminated,false)
assert.equal(hungry.stats.kills,0)
const duel=start(2)
const [west,east]=duel.teams
const point=duel.front.points[0]
duel.recruit(west,'guard',point)
duel.reindex()
const station={decide:()=>({rally:point})}
for(let turn=0;turn<100;turn++)await duel.step(station)
assert.equal(point.owner,west.id)
assert.equal(west.round.points,1)
assert.equal(west.flow.ore,6)
assert.ok(west.flow.food>0)
duel.recruit(east,'guard',point)
duel.reindex()
duel.tick=149
advanceFront(duel)
assert.equal(point.contested,true)
assert.equal(west.round.points,1)
east.units.pop()
duel.reindex()
duel.tick=rules.eraLimit-51
advanceFront(duel)
assert.equal(west.round.points,2)
west.units.pop()
duel.reindex()
advanceFront(duel)
assert.equal(point.owner,0)
west.round.points=1000
duel.tick=rules.eraLimit-1
assert.equal(standings(duel).current[0],west.id)
assert.equal(checkVictory(duel),false)
assert.equal(duel.results.length,0)
duel.tick++
assert.ok(checkVictory(duel))
assert.equal(duel.results[0].winner,null)
assert.equal(duel.results[0].survivors[0].name,west.name)

const harvest=start(1)
const farmer=harvest.teams[0]
const site=harvest.sites(farmer).sites.find(item=>item.farm>=5)
const farm={id:harvest.next++,kind:'farm',owner:1,x:site.x,z:site.z,hp:220,left:0}
farmer.buildings.push(farm)
Object.assign(farmer.units[0],{x:site.x,z:site.z})
harvest.reindex()
harvest.refresh()
const initial=farm.output
const sources=harvest.domain.sources.get(farm)
assert.ok(sources.length)
const projection=new Projection(),reader=new FrameReader(),layer=new Influence()
const viewer={send(packet){
  const {roster}=reader.decode(packet)
  if(roster)layer.setYields(roster.yields)
}}
for(const [count,ratio] of [[14,1],[15,.75],[30,.5],[45,.25],[59,.25],[60,0]]){
  while(harvest.tick<count*CYCLE)harvest.step(passive)
  projection.frame(harvest,viewer)
  assert.equal(layer.yieldPercent(sources[0]),ratio*100)
  assert.ok(sources.every(key=>harvest.wear[key]===count))
  assert.equal(farm.output,Math.ceil(initial*ratio))
}
assert.equal(harvest.tick*STEP,300000)
assert.equal(farm.depleted,true)
assert.equal(harvest.domain.sources.get(farm).length,0)
harvest.step(passive)
assert.equal(farm.staffed,false)
const restored=reload(harvest)
assert.equal(restored.wear[sources[0]],60)
assert.equal(restored.byId.get(farm.id).output,0)
const legacy=harvest.serialize()
legacy.wear={...legacy.wear,[sources[0]]:480}
assert.equal(new World(legacy).wear[sources[0]],60)
projection.reset()
projection.frame(restored,viewer)
assert.equal(layer.yieldPercent(sources[0]),0)
while(restored.tick<3600)restored.step(passive)
assert.equal(restored.wear[sources[0]],48)
projection.frame(restored,viewer)
assert.equal(layer.yieldPercent(sources[0]),25)
assert.equal(restored.byId.get(farm.id).output,Math.ceil(initial*.25))
while(restored.tick<6000)restored.step({decide:()=>({farm:0})})
projection.frame(restored,viewer)
assert.equal(layer.yieldPercent(sources[0]),100)
assert.equal(restored.wear[sources[0]],undefined)
farmer.buildings.pop()
harvest.reindex()
harvest.refresh()
assert.equal(harvest.validateSite(farmer,farm),'没有可利用的资源地块')
assert.ok(!harvest.sites(farmer).sites.find(point=>tile(point)===tile(farm))?.farm)
const mine=harvest.mines[0]
harvest.wear[tile(mine)]=60
harvest.refresh()
assert.equal(mine.ore,0)
assert.equal(harvest.domain.yieldAt(harvest,farmer,{...mine,kind:'depot'}),0)
const wallSites=harvest.sites(farmer).sites.filter(item=>tile(item)!==tile(farm)).slice(0,8)
for(const wall of wallSites)farmer.buildings.push({...wall,id:harvest.next++,owner:1,kind:'wall',left:0,connected:true,hp:240})
harvest.tick=3049
economy(harvest,farmer,{})
assert.equal(farmer.defenseCost,2)
newEra(harvest)
assert.deepEqual(harvest.wear,{})
assert.equal(farmer.round.points,undefined)
const old=harvest.serialize()
delete old.front
delete old.wear
assert.equal(new World(old).front.points.length,2)
console.log('旧战局迁移、粮仓争夺、资源枯竭、即时饿死、补粮恢复及跨纪元存档通过')
