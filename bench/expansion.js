import assert from 'node:assert/strict'
import {World} from '../sim/world.js'
import {program,Strategies} from '../sim/program.js'
import {tile} from '../atlas.js'
import {example} from './roster.js'

const strategies=new Strategies()
const compile=plan=>program({kind:'rules',code:JSON.stringify({version:1,plans:{plan},rules:[],default:'plan'})})
function start(strategy){
  const world=new World({seed:731})
  const team=world.join({name:'开拓',flag:'青龙'})
  team.program=strategy
  return world
}
const fixed=compile({build:['house','hut'],expand:[]})
const old=start(fixed)
for(let tick=0;tick<300;tick++){
  old.step(strategies)
  assert.ok(old.teams[0].buildings.filter(item=>item.left).length<=1)
}
assert.deepEqual(old.teams[0].buildings.map(item=>item.kind),['hq','house','hut'])

const loop=start(compile({build:['house'],expand:['hut','house','hut']}))
const team=loop.teams[0]
loop.recruit(team,'worker',team.spawn)
let parallel=0
while(team.buildings.length<8&&loop.tick<500){
  loop.step(strategies)
  const projects=team.buildings.filter(item=>item.left)
  parallel=Math.max(parallel,projects.length)
  assert.equal(new Set(projects.map(item=>item.builder)).size,projects.length)
  assert.equal(team.units.filter(unit=>unit.task===3).length>=projects.length,true)
}
assert.equal(parallel,3)
assert.deepEqual(team.buildings.map(item=>item.kind),['hq','house','hut','house','hut','hut','house','hut'])
assert.equal(team.wood,105-3*16-4*9)
assert.equal(team.stone,16-3*4)
assert.equal(new Set(team.buildings.map(tile)).size,team.buildings.length)
const resumed=new World(JSON.parse(JSON.stringify(loop.serialize())))
resumed.teams[0].program=fixed
for(let tick=0;tick<200;tick++)resumed.step(strategies)
assert.equal(resumed.teams[0].buildings.length,8)
assert.ok(resumed.teams[0].buildings.every(item=>!item.left))

const world=start(program(example))
const player=world.teams[0]
const milestones=[]
for(const tick of [600,1800,3000,6000]){
  while(world.tick<tick)world.step(strategies)
  const built=player.buildings.filter(item=>!item.left)
  const previous=milestones.at(-1)
  if(previous){
    assert.ok(built.length>previous.built+10)
    assert.ok(player.linked>previous.linked+40)
  }
  milestones.push({seconds:tick/10,built:built.length,linked:player.linked})
}
assert.ok(milestones.at(-1).built>=100)
assert.ok(player.buildings.filter(item=>!item.left&&item.kind==='town'&&item.connected).length>=3)
assert.ok(player.units.some(unit=>unit.kind==='guard'))
assert.equal(player.hunger,0)
assert.equal(player.debt,false)
console.log('固定目标、循环补建、多工地、读档与资源枯竭后扩张通过',milestones)
