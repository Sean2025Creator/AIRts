import assert from 'node:assert/strict'
import {World} from '../sim/world.js'
import {program,Strategies} from '../sim/program.js'
import {BEAST,STATS,CYCLE} from '../common.js'
import {combat} from '../sim/combat.js'
import {newEra} from '../sim/dynasty.js'
import {census} from '../sim/economy.js'
import {statistics,snapshot} from '../sim/network.js'

const compile=plan=>program({kind:'rules',code:JSON.stringify({version:1,plans:{plan},rules:[],default:'plan'})})
const auto=compile({beast:'auto'})
const raise=compile({beast:'raise'})
const idle=compile({})
const strategies=new Strategies()
const clone=world=>new World(JSON.parse(JSON.stringify(world.serialize())))
const unit=team=>team.units.find(item=>item.kind==='beast')
function step(world,count=1){
  for(let tick=0;tick<count;tick++)world.step(strategies)
}
function fire(world,target,damage){
  world.projectiles.push({id:target.id,x:target.x,z:target.z,at:world.tick,damage,owner:2})
}
for(const plan of [{beast:true},{beast:'instant'},{train:['beast']},{caps:{beast:1}}])assert.throws(()=>compile(plan))
compile({beast:'auto',groups:[{mode:'attack',to:'enemy.beast',kinds:['beast']}]})
const training=new World({seed:732})
const breeder=training.join({name:'供养',flag:'青龙'},true)
breeder.program=raise
breeder.coin=3000
breeder.ore=600
const baseline=clone(training)
const untrained=baseline.teams[0]
untrained.program=idle
let spentFood=0
step(training,2999)
step(baseline,2999)
assert.equal(training.era.beastAt,3000)
assert.equal(breeder.beast,undefined)
assert.equal(statistics(training,{own:breeder}).beastOpen,false)
assert.deepEqual([breeder.food,breeder.ore,breeder.coin],[untrained.food,untrained.ore,untrained.coin])
const checkpoint=clone(training)
step(checkpoint)
step(training)
step(baseline)
assert.equal(training.era.beastOpen,true)
assert.equal(statistics(training,{own:breeder}).beastOpen,true)
assert.deepEqual(checkpoint.era,training.era)
assert.match(training.era.events[0].message,/山海异动/)
assert.equal(breeder.beast,undefined)
for(let cycle=1;cycle<=156;cycle++){
  breeder.food=untrained.food=80
  step(training,CYCLE-1)
  assert.equal(breeder.beast.cycles,cycle-1)
  assert.equal(unit(breeder),undefined)
  step(training)
  step(baseline,CYCLE)
  spentFood+=untrained.food-breeder.food
  assert.equal(breeder.beast.cycles,cycle)
  assert.equal(breeder.beast.progress>=70,training.tick>=9000)
  assert.equal(!!unit(breeder),training.tick>=10800)
  const spent=[spentFood,untrained.ore-breeder.ore,untrained.coin-breeder.coin]
  if(training.tick===9000)assert.deepEqual(spent,[1440,360,1920])
  if(training.tick===10800)assert.deepEqual(spent,[1872,468,2496])
}
assert.equal(training.tick,10800)
assert.equal(training.era.events.filter(event=>event.message.includes('山海异动')).length,1)
const world=new World({seed:731})
const team=world.join({name:'守城',flag:'青龙'},true)
const enemy=world.join({name:'围城',flag:'白鹤'},true)
step(world,3100)
assert.ok(world.era.beastAt>3000&&world.era.beastAt<3300)
assert.equal(world.era.beastAt,3120)
step(world,50)
assert.ok(world.era.beastOpen)
team.program=auto
enemy.program=idle
team.coin=3500
team.ore=2
step(world,CYCLE)
assert.equal(team.beast.progress,0)
assert.equal(team.ore,2)
assert.equal(team.food,67)
team.ore=600
team.program=idle
step(world,CYCLE)
assert.equal(team.beast.progress,0)
team.program=auto
const before=clone(world)
before.teams[0].program=idle
step(before,CYCLE)
step(world,CYCLE-1)
assert.equal(team.beast.progress,0)
step(world)
assert.deepEqual(team.beast,{cycles:1,progress:0})
for(const [key,cost] of Object.entries(BEAST.ration))assert.equal(team[key],before.teams[0][key]-cost)
function feed(game,cycles){
  for(let index=0;index<cycles;index++){
    game.teams[0].food=80
    step(game,CYCLE)
  }
}
const legacy=world.serialize()
legacy.teams[0].beast={progress:70}
const migrated=new World(JSON.parse(JSON.stringify(legacy)))
assert.deepEqual(migrated.teams[0].beast,{cycles:14,progress:8})
assert.deepEqual(clone(migrated).teams[0].beast,migrated.teams[0].beast)
feed(world,118)
assert.deepEqual(team.beast,{cycles:119,progress:69})
fire(world,team.buildings[0],700)
step(world,2)
assert.equal(team.beast.progress,69)
assert.equal(unit(team),undefined)
team.food=80
step(world,CYCLE-3)
const normal=clone(world)
normal.teams[0].program=raise
const safe=clone(world)
safe.teams[0].buildings[0].hp=676
step(safe)
assert.equal(unit(safe.teams[0]),undefined)
const extra=clone(world)
extra.teams[0].buildings.push({...extra.teams[0].buildings[0],kind:'town',id:extra.next++})
step(extra)
assert.equal(unit(extra.teams[0]),undefined)
step(world)
assert.ok(world.tick>=9000)
assert.equal(team.beast.progress,70)
assert.equal(team.beast.exhaustAt-world.tick,199)
assert.equal(team.beast.expires-team.beast.exhaustAt,100)
assert.equal(unit(team).hp,4200)
assert.equal(census(team).upkeep,Math.ceil(team.population/2)+6)
assert.equal(snapshot(world).map.get(team.beast.id).kind,'beast')
assert.deepEqual(statistics(world,{own:team}).focus.beast,team.beast)
const saved=clone(world)
const guard=saved.teams[0]
const core=guard.buildings[0]
fire(saved,core,1000)
step(saved)
assert.equal(core.hp,650)
assert.equal(unit(guard).hp,3200)
assert.equal(guard.beast.expires,team.beast.expires)
step(saved,guard.beast.expires-saved.tick)
assert.ok(guard.beast.fallen)
assert.equal(unit(guard),undefined)
assert.equal(saved.teams[1].kills,0)
feed(saved,8)
assert.equal(unit(guard),undefined)
newEra(saved)
assert.equal(guard.beast,undefined)
assert.ok(!saved.era.beastOpen)
step(saved)
assert.ok(saved.era.beastAt>=saved.era.start+3000&&saved.era.beastAt<saved.era.start+3300)

step(normal)
assert.equal(unit(normal.teams[0]),undefined)
feed(normal,35)
const country=normal.teams[0]
assert.deepEqual(country.beast,{cycles:155,progress:99})
assert.equal(unit(country),undefined)
country.food=80
step(normal,CYCLE-1)
assert.equal(unit(country),undefined)
step(normal)
assert.equal(country.beast.cycles,156)
assert.equal(country.beast.progress,100)
assert.equal(country.beast.expires,undefined)
feed(normal,12)
assert.equal(country.units.filter(item=>item.kind==='beast').length,1)
const beast=unit(country),invader=normal.teams[1]
for(let index=0;index<4;index++)normal.recruit(invader,'guard',beast)
normal.reindex()
beast.windup={at:normal.tick,id:invader.units.at(-1).id}
combat(normal)
assert.equal(invader.kills,0)
assert.equal(country.kills,1)
assert.equal(invader.units.filter(item=>item.stunnedUntil>normal.tick).length,3)
const population=country.population
fire(normal,beast,STATS.beast.hp)
combat(normal)
assert.equal(country.population,population)
assert.equal(invader.kills,1)
assert.ok(country.beast.fallen)
normal.reindex()
feed(normal,2)
assert.equal(unit(country),undefined)
const duel=new World({seed:733})
const defender=duel.join({name:'养兽',flag:'青龙'},true)
const nearby=Math.floor(defender.spawn.z/8)*128+Math.floor(defender.spawn.x/8)+12
const attacker=duel.join({name:'囤兵',flag:'白鹤',spawnPreference:nearby},true)
const build=['farm','depot','farm','lumber','house','quarry','farm','barracks','house','house','barracks','farm']
const grow={build,train:['worker'],workers:8}
const push={...grow,train:['worker','guard'],attack:'nearest',priority:'hq'}
const scenario=(plans,rules)=>program({kind:'rules',code:JSON.stringify({version:1,plans,rules,default:'grow'})})
const prepare=beast=>scenario({grow:{...grow,beast},push:{...push,beast}},
  [{when:{'own.beast':{gte:1}},then:'push'},{when:{beastLost:true},then:'push'}])
step(duel,3050)
defender.program=auto
defender.coin=3000
defender.ore=500
feed(duel,102)
const start=duel.tick
defender.program=prepare('auto')
attacker.program=scenario({grow:{...grow,train:['worker','guard']},push},[{when:{age:{gte:start+800}},then:'push'}])
while(duel.tick<start+1100&&defender.buildings[0]?.hp>675)duel.step(strategies)
assert.ok(defender.units.length<attacker.units.length)
assert.equal(defender.beast.progress,70)
const control=clone(duel)
control.teams[0].program=prepare('raise')
for(const match of [duel,control]){
  while(!match.results.length&&match.tick<start+3200)match.step(strategies)
}
assert.equal(duel.results[0]?.winner,'养兽')
assert.equal(control.results[0]?.winner,'囤兵')
console.log('撼岳兽通过 · 逐期扣费、国难门槛、护城、读档、寿命、完全体、践踏、阵亡、换局和弱国反攻')
