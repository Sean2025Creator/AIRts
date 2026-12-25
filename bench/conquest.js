import assert from 'node:assert/strict'
import {World} from '../sim/world.js'
import {newEra} from '../sim/dynasty.js'
import {rules} from '../sim/standings.js'
import {Projection,statistics} from '../sim/network.js'
import {FrameReader} from '../replication.js'
import {BLUEPRINT,CONSTRUCTIBLE} from '../common.js'
import {tile,adjacent,centers,walk} from '../atlas.js'
import {TerritoryWash} from '../client/render/territory.js'

function match(){
  const world=new World({seed:1334})
  for(const name of ['秦','楚','齐'])world.join({name,flag:'青龙'},true)
  world.tick=500
  return world
}
function shoot(world,team,target,damage=2000){
  world.projectiles.push({owner:team.id,source:team.units[0].id,id:target.id,x:target.x,z:target.z,damage,at:world.tick})
}
function place(world,team,kind,key,extra={}){
  const item={id:world.next++,owner:team.id,kind,...centers[key],hp:BLUEPRINT[kind].hp,left:0,queue:0,ready:0,...extra}
  team.buildings.push(item)
  return item
}
const territory=(world,team)=>Array.from(world.domain.claims.keys()).filter(key=>world.domain.claims[key]===team.id)
const reload=world=>new World(JSON.parse(JSON.stringify(world.serialize())))
const world=match()
const [winner,loser,rival]=world.teams
const center=tile(loser.spawn)
const sites=adjacent[center]
const farm=place(world,loser,'farm',sites[0],{staffed:true})
const tower=place(world,loser,'tower',sites[1])
const fort=place(world,loser,'fort',sites[2],{windup:{at:1000,id:winner.units[0].id}})
const post=place(world,loser,'outpost',sites[3])
const house=place(world,loser,'house',sites[4])
const site=place(world,loser,'town',sites[5],{left:1})
const mill=place(world,loser,'mill',sites[6])
const barracks=place(world,loser,'barracks',sites[7],{training:'guard',queue:23})
const distant=walk.findIndex((passable,key)=>passable&&!world.domain.owner[key])
world.recruit(loser,'guard',centers[distant])
world.reindex()
world.refresh()
const former=territory(world,loser)
const neutral=territory(world,rival)
const before=winner.area
assert.ok(farm.output>0)
assert.equal(world.domain.owner[distant],loser.id)
const projection=new Projection(),reader=new FrameReader()
let frame
const socket={own:winner,selected:winner,send(packet){frame=reader.decode(packet)}}
projection.frame(world,socket)
shoot(world,rival,loser.buildings[0],500)
shoot(world,winner,loser.buildings[0])
shoot(world,rival,loser.buildings[0])
world.step({})
const takenAt=world.tick
assert.equal(loser.eliminatedBy,winner.id)
assert.equal(winner.round.conquests,1)
assert.equal(rival.round.conquests,undefined)
assert.equal(winner.area,before+former.length)
assert.deepEqual(territory(world,rival),neutral)
assert.ok(former.every(key=>world.domain.owner[key]===winner.id))
assert.equal(world.domain.owner[distant],0)
assert.equal(loser.units.length,0)
assert.equal(world.byId.has(site.id),false)
assert.equal(world.byId.get(fort.id).windup,undefined)
assert.equal(world.byId.get(post.id).owner,winner.id)
assert.equal(world.byId.get(farm.id).output,0)
assert.ok(!world.byId.get(farm.id).staffed)
assert.equal(world.byId.get(mill.id).recoverAt,takenAt+rules.recovery)
assert.equal(world.byId.get(house.id).recoverAt,takenAt+rules.recovery)
assert.ok([tower,barracks].every(item=>world.ruins.some(ruin=>ruin.id===item.id&&!ruin.owner&&!ruin.queue)))
assert.ok(!CONSTRUCTIBLE.includes('camp'))
const camp=winner.buildings.find(item=>item.kind==='camp')
assert.equal(tile(camp),center)
assert.ok(world.domain.connected(winner,center)&&world.domain.connected(winner,sites[0]))
world.step({})
projection.frame(world,socket)
assert.equal(frame.stats.conquests.length,1)
const [report]=frame.stats.conquests
assert.deepEqual(report.conquest,{victor:winner.id,loser:loser.id,center,count:former.length})
assert.match(report.message,new RegExp('秦 攻灭 楚.*'+former.length+' 格'))
assert.ok(frame.add.some(([,id,owner,kind])=>id===camp.id&&owner===winner.id&&kind==='camp'))
assert.ok(frame.add.some(([,id,,,,flags])=>id===farm.id&&(flags&256)))
assert.ok(frame.land.every((value,index)=>index%2===0||!former.includes(frame.land[index-1])||Math.abs(value)===winner.id))
const saved=reload(world)
assert.deepEqual(saved.domain.claims,world.domain.claims)
assert.deepEqual(saved.domain.supplied,world.domain.supplied)
saved.tick=takenAt+rules.recovery-1
saved.refresh()
assert.equal(saved.byId.get(farm.id).output,0)
saved.step({})
assert.ok(saved.byId.get(farm.id).output>0)
assert.equal(saved.byId.get(mill.id).recoverAt,undefined)
assert.equal(saved.byId.get(house.id).recoverAt,undefined)
shoot(saved,saved.teams[2],saved.byId.get(camp.id))
saved.step({})
assert.equal(saved.domain.claims[center],winner.id)
assert.equal(saved.domain.supplied[center],0)
saved.tick+=205
saved.refresh()
saved.refresh()
assert.ok(former.every(key=>saved.domain.claims[key]===winner.id))
const competing=place(saved,saved.teams[2],'outpost',center)
saved.refresh()
assert.equal(saved.domain.claims[center],rival.id)
saved.teams[2].buildings=saved.teams[2].buildings.filter(item=>item!==competing)
saved.refresh()
assert.equal(saved.domain.claims[center],0)
shoot(world,rival,winner.buildings[0])
world.step({})
assert.ok(winner.eliminated)
assert.ok(former.every(key=>world.domain.claims[key]===rival.id))
assert.equal(world.byId.get(camp.id).owner,rival.id)
assert.equal(statistics(world,{}).conquests.length,2)
assert.match(world.era.events[0].message,/独占天下/)
newEra(world)
assert.ok(world.teams.every(team=>!team.annexed&&!team.buildings.some(item=>item.kind==='camp')))

const siege=match()
const [first,second,third]=siege.teams
const town=place(siege,second,'town',adjacent[tile(second.spawn)][0])
siege.reindex()
siege.refresh()
shoot(siege,third,town,100)
shoot(siege,third,second.buildings[0])
shoot(siege,first,town)
siege.step({})
assert.equal(second.eliminatedBy,first.id)
assert.equal(tile(first.buildings.find(item=>item.kind==='camp')),tile(town))

const simultaneous=match()
const [east,west]=simultaneous.teams
shoot(simultaneous,east,west.buildings[0])
shoot(simultaneous,west,east.buildings[0])
simultaneous.step({})
assert.ok(east.eliminated&&west.eliminated)
assert.ok(!simultaneous.buildings.some(item=>item.kind==='camp'))
assert.equal(statistics(simultaneous,{}).conquests.length,0)

const wash=new TerritoryWash()
const owners=new Int32Array(walk.length),colors=new Float32Array(walk.length*4)
owners[300]=1
const changes=[]
for(let key=301;key<=311;key++){
  owners[key]=colors[key*4+3]=2
  changes.push(key,1)
}
wash.expand(changes,owners,colors,[{victor:1,loser:2,center:308}])
assert.equal(wash.depth[301],0)
assert.equal(wash.depth[308],0)
assert.equal(wash.depth[305],3)
assert.equal(wash.depth[311],3)
for(let key=301;key<=311;key++){
  assert.equal(wash.wet[key*4+3],3)
  assert.equal(wash.old[key*4+3],2)
}
console.log('灭国吞并、围攻归属、行营补给、休整、易主、读档、战报与双向浸染通过')
