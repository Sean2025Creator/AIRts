import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {World} from '../sim/world.js'
import {deploy,login,newEra,nextInLine} from '../sim/dynasty.js'
import {program,Strategies} from '../sim/program.js'
import {checkVictory,scoreOf,rules} from '../sim/standings.js'
import {statistics} from '../sim/network.js'
import {combat} from '../sim/combat.js'
import {STATS} from '../common.js'

const start=count=>{
  const world=new World({seed:1334})
  for(let index=1;index<=count;index++)world.join({name:'玩家'+index,flag:'青龙'},true)
  world.tick=500
  return world
}
const restore=world=>new World(JSON.parse(JSON.stringify(world.serialize())))
const single=start(1)
single.tick=rules.eraLimit-1
assert.equal(checkVictory(single),false)
single.tick++
assert.equal(checkVictory(single),true)
assert.equal(single.results[0].reason,'霸业未竟')
assert.equal(single.teams[0].career.wins,0)

const legacy=start(3).serialize()
Object.assign(legacy.era,{nations:[{id:1,name:'旧国'}],leader:1,since:1})
for(const team of legacy.teams)Object.assign(team,{nation:1,autoDiplomacy:true,exileUntil:0})
const world=new World(legacy)
const [first,second,third]=world.teams
assert.equal(world.era.leader,0)
assert.equal(world.era.nations,undefined)
assert.ok(world.teams.every(team=>!team.nation&&!team.autoDiplomacy))
function shoot(game,owner,victim,damage=10000){
  game.projectiles.push({owner:owner.id,id:victim.id,at:game.tick,x:victim.x,z:victim.z,damage})
}
const victim=second.units[0]
shoot(world,second,victim)
combat(world)
assert.equal(victim.hp,STATS.worker.hp)
const score=scoreOf(first)
shoot(world,third,victim,10)
shoot(world,first,victim,40)
shoot(world,third,victim)
world.step({})
assert.equal(world.stats.kills,1)
assert.equal(first.kills,1)
assert.equal(third.kills,0)
assert.equal(first.round.bounty,40)
assert.deepEqual([first.coin,first.wood,first.ore,first.food],[150,170,16,72])
assert.equal(scoreOf(first)-score,5)
assert.equal(first.round.siegeUntil,world.tick+200)
const copy=restore(world)
assert.equal(copy.teams[0].round.siegeUntil,first.round.siegeUntil)
assert.equal(copy.teams[0].round.bounty,40)
const enemy=second.buildings[0]
world.recruit(first,'guard',enemy)
world.reindex()
const guard=first.units.at(-1)
function hit(item,order=null){
  const hp=item.hp
  Object.assign(guard,{x:item.x,z:item.z,ready:0,windup:{id:item.id,at:world.tick}})
  world.order=order
  combat(world)
  return hp-item.hp
}
assert.equal(hit(enemy),STATS.guard.damage*2.5)
assert.equal(hit(enemy,'siege'),STATS.guard.damage*4.5)
assert.equal(hit(second.units[0]),STATS.guard.damage)
world.tick=first.round.siegeUntil
assert.equal(hit(enemy),STATS.guard.damage)
first.coin=9990
shoot(world,first,second.units[0])
world.step({})
assert.equal(first.round.bounty,49)
assert.equal(first.coin,9999)
assert.equal(first.round.siegeUntil,world.tick+200)
const farm={...enemy,id:world.next++,kind:'farm'}
second.buildings.push(farm)
world.reindex()
shoot(world,first,farm)
world.step({})
assert.equal(first.kills,2)
assert.equal(first.round.conquests,undefined)
first.coin=0
shoot(world,first,enemy)
world.step({})
assert.equal(first.round.conquests,1)
assert.equal(first.coin,400)
assert.equal(first.wood,390)
assert.equal(first.ore,104)
assert.equal(first.stone,100)
assert.equal(first.food,84)
assert.equal(first.round.bounty,449)
assert.equal(scoreOf(first),first.linked+160)
assert.equal(statistics(world,{own:first}).focus.bounty,449)
assert.ok(second.eliminated)
assert.equal(second.eliminatedBy,first.id)
assert.equal(second.history.length,1)
assert.equal(deploy(world,second),false)
assert.equal(hit(third.units[0]),STATS.guard.damage)
const saved=world.serialize()
Object.assign(saved.teams[1],{revive:true,waiting:1,nation:1,inactive:true})
const again=new World(saved)
const lost=again.teams[1]
login(again,lost)
again.tick+=5000
nextInLine(again)
again.step({})
assert.ok(lost.eliminated&&!lost.revive&&lost.waiting==null)
assert.equal(lost.life,1)
assert.equal(again.teams[0].round.bounty,449)
assert.equal(again.teams[0].round.conquests,1)
newEra(again)
assert.ok(!lost.eliminated)
assert.equal(lost.life,2)
assert.equal(again.teams[0].round.bounty,undefined)
assert.equal(again.teams[0].round.siegeUntil,undefined)
assert.equal(again.teams[0].round.conquests,undefined)
const skirmish=start(2)
const [hunter,prey]=skirmish.teams
const target=prey.units[0]
for(let index=0;index<4;index++)skirmish.recruit(hunter,'guard',target)
const [nearby,full,dead,distant]=hunter.units.slice(-4)
for(const unit of [nearby,dead,distant])unit.hp=50
Object.assign(distant,hunter.spawn)
Object.assign(hunter.units[0],{x:target.x,z:target.z,hp:10})
const survivor=prey.units[1]
survivor.hp=10
skirmish.reindex()
shoot(skirmish,hunter,target)
shoot(skirmish,prey,dead)
combat(skirmish)
assert.equal(nearby.hp,70)
assert.equal(full.hp,STATS.guard.hp)
assert.equal(dead.hp,0)
assert.equal(distant.hp,50)
assert.equal(hunter.units[0].hp,10)
assert.equal(survivor.hp,10)
const draw=start(2)
for(const team of draw.teams)shoot(draw,team,draw.teams[2-team.id].buildings[0])
draw.step({})
assert.equal(draw.results[0].winner,null)
assert.equal(draw.results[0].reason,'同归于尽')
assert.ok(draw.teams.every(team=>!team.career.wins&&team.career.games===1))
console.log('各自为战、集火赏金、攻城时效、淘汰奖励、读档、换局与同归于尽通过')

const sdk=program({kind:'rules',code:readFileSync(new URL('../sdk/strategy.json',import.meta.url),'utf8')})
const load=world=>new World(JSON.parse(JSON.stringify(world.serialize())),sdk)
const humans=world=>world.teams.filter(person=>!person.bot&&!person.inactive)
const bots=world=>world.teams.filter(person=>person.bot&&!person.inactive)
function checkRoster(world,count){
  assert.equal(humans(world).length,count)
  assert.equal(bots(world).length,Math.max(0,15-count))
  assert.equal(world.teams.filter(person=>!person.eliminated).length,Math.max(count,15))
  for(const bot of bots(world)){
    assert.equal(bot.key,null)
    assert.equal(bot.program.code,sdk.code)
  }
}
for(const count of [0,1,4,14,15,16]){
  const original=new World({seed:909})
  for(let index=0;index<count;index++)original.join({name:index?'玩家'+index:'机器人01',flag:'青龙'})
  original.tick=500
  const filled=load(original)
  assert.equal(filled.tick,original.tick)
  assert.deepEqual(humans(filled).map(person=>person.key),humans(original).map(person=>person.key))
  checkRoster(filled,count)
  filled.step(new Strategies())
  assert.ok(bots(filled).every(person=>person.runs===1))
  checkRoster(load(filled),count)
}
const open=load(start(0))
open.join({name:'甲',flag:'青龙'})
open.join({name:'乙',flag:'青龙'})
const fixedPlan=program({kind:'rules',code:'{"version":1,"plans":{"rest":{}},"rules":[],"default":"rest"}'})
bots(open)[0].program=humans(open)[0].program=fixedPlan
const resumed=load(open)
assert.equal(bots(resumed).length,15)
assert.equal(bots(resumed)[0].program.code,sdk.code)
assert.equal(humans(resumed)[0].program.code,fixedPlan.code)
const fixed=load(resumed)
newEra(fixed)
checkRoster(fixed,2)
for(let index=0;index<13;index++)fixed.join({name:'新人'+index,flag:'青龙'})
newEra(fixed)
checkRoster(fixed,15)
humans(fixed)[0].inactive=true
newEra(fixed)
checkRoster(fixed,14)
assert.equal(fixed.teams.length,30)
console.log('默认机器人补位、换局和重启去重通过')
