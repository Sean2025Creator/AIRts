import assert from 'node:assert/strict'
import {World} from '../sim/world.js'
import {program,publish,Strategies,validateProgram} from '../sim/program.js'
import {selectPlan} from '../sim/execute.js'
import {alertTicks} from '../sim/intelligence.js'
import {dispatch} from '../sim/orders.js'
import {march,combat} from '../sim/combat.js'
import {economy} from '../sim/economy.js'
import {resetArmy} from '../sim/dynasty.js'
import {BLUEPRINT} from '../common.js'
import {example} from './roster.js'

const runtime=new Strategies()
const input=spec=>({kind:'rules',code:JSON.stringify({version:1,plans:{yes:{send:1},no:{}},rules:[],default:'no',...spec})})
const compile=spec=>program(input(spec))
const plan=value=>compile({plans:{no:value}}).plans[0]
const world=new World({seed:731})
const own=world.join({name:'守方',flag:'青龙'})
const invader=world.join({name:'攻方',flag:'朱雀'},true)
const third=world.join({name:'侧翼',flag:'玄武'},true)
const hq=own.buildings[0]
const at=()=>world.sites(own).sites[0]
const build=kind=>{
  const item={...hq,...at(),id:world.next++,kind,hp:BLUEPRINT[kind].hp,queue:0,left:0}
  own.buildings.push(item)
  world.reindex()
  world.refresh()
  return item
}
const recruit=(team,kind,where=hq)=>{
  world.recruit(team,kind,where)
  return team.units.at(-1)
}
const matches=(when,options={})=>{
  const compiled=compile({...options,rules:[{when,then:'yes'}]})
  return selectPlan(compiled,own,world.tick,world).send===1
}
const clone=()=>new World(JSON.parse(JSON.stringify(world.serialize())))
const farm=build('farm')
const guard=recruit(own,'guard'),engineer=recruit(own,'engineer',farm)
const rider=recruit(own,'rider'),archer=recruit(own,'archer')
const attacker=recruit(invader,'siege',farm)
Object.assign(attacker,{x:farm.x,z:farm.z})
world.tick=500
world.reindex()
world.refresh()
const playerProgram=compile({
  plans:{
    defend:{groups:[{mode:'repair',to:'alarm'},{mode:'defend',to:'alarm'}]},
    reinforce:{groups:[{mode:'repair',to:'alarm'},{mode:'defend',to:'alarm',count:4}],attack:'nearest'},
    no:{}
  },
  rules:[{when:{coreUnderAttack:true},then:'defend'},{when:{underAttack:true},then:'reinforce'}]
})
publish(own,playerProgram)
const hit=(target,damage,source=attacker)=>{
  world.projectiles.push({id:target.id,owner:source.owner,source:source.id,x:target.x,z:target.z,at:world.tick,damage})
  combat(world)
  world.tick++
}
assert.ok(matches({underAttack:false,coreUnderAttack:false,enemyNear:true,'near.siege':{gte:1},
  threats:{gte:1},troops:{eq:4},workers:{eq:2},'own.guard':{eq:1},'built.hq':{eq:1},centers:{eq:1},
  'enemy.siege':{eq:1},'enemy.hq':{eq:1},enemyId:{eq:invader.id},enemies:{eq:2},
  strength:{gt:{stat:'enemy.strength',factor:1.2}},free:{eq:4},capacity:{eq:12}},{focus:invader.id}))
assert.equal(matches({units:{gt:6}}),false)
assert.equal(matches({units:{gte:5,lt:7},food:{gt:10,lte:72}}),true)
world.front.points[0].owner=own.id
world.front.points[1].contested=true
world.order='siege'
own.flow.food=-1
assert.ok(matches({westOwned:true,eastContested:true,siegeOrder:true,'flow.food':{lt:0},debt:false}))
own.shieldUntil=world.tick+2
hit(farm,40)
assert.ok(matches({underAttack:false}))
own.shieldUntil=0
hit(farm,40)
assert.ok(matches({underAttack:true,coreUnderAttack:false,'attacked.farm':true,attackerId:{eq:invader.id},
  alarmHp:{lt:100},'hp.farm':{lt:100},damaged:{gte:1},sinceHit:{eq:1}}))
let selected=runtime.decide(own,world.tick,world)
assert.equal(selected,own.program.plans[1])
const orders=dispatch(world,own,selected,hq)
assert.equal(orders.get(guard.id).target,attacker.id)
assert.equal(orders.get(engineer.id).target,farm.id)
assert.equal(orders.get(engineer.id).mode,'repair')
world.tick=510
march(world,own,selected)
assert.equal(guard.target,attacker.id)
assert.equal(farm.hp,BLUEPRINT.farm.hp-5)
hit(hq,200)
hit(farm,999)
const defaultBot=program(example)
const baseline=selectPlan(defaultBot,own,world.tick,world)
assert.equal(baseline,selectPlan(defaultBot,{...own,intel:undefined},world.tick,world))
assert.equal(baseline.groups,undefined)
assert.equal(defaultBot.table.length,1024)
assert.ok(matches({coreUnderAttack:true,lostBuilding:true,'attacked.hq':true,coreHp:{lt:90}}))
selected=runtime.decide(own,world.tick,world)
assert.equal(selected,own.program.plans[0])
const restored=clone()
assert.equal(runtime.decide(restored.teams[0],restored.tick,restored).slot,selected.slot)
hit(guard,10)
assert.ok(matches({fighting:true,wounded:{gte:1}}))
world.tick+=alertTicks
assert.ok(matches({underAttack:false,coreUnderAttack:false,fighting:false}))
assert.ok(matches({enemyId:{eq:invader.id}},{focus:'attacker'}))

const main=invader.buildings[0]
const other=third.buildings[0]
guard.hp=5
const split=plan({retreatHp:20,attack:third.id,groups:[
  {mode:'raid',kinds:['rider'],enemy:invader.id,to:'enemy.hq'},
  {mode:'attack',ids:[archer.id],to:main.id},
  {mode:'hold',to:'west',percent:100}
]})
let assigned=dispatch(world,own,split,hq)
assert.equal(assigned.get(guard.id).mode,'move')
assert.equal(assigned.get(archer.id).target,main.id)
assert.equal(assigned.get(rider.id).target,main.id)
assert.equal(assigned.get(engineer.id).x,world.front.points[0].x)
march(world,own,split)
assert.equal(guard.target,0)
assert.equal(rider.target,main.id)
third.shieldUntil=world.tick+100
assert.equal(dispatch(world,own,plan({groups:[{mode:'raid',to:other.id}]}),hq).size,0)
march(world,own,plan({attack:third.id}))
assert.equal(rider.target,0)
third.shieldUntil=0
hq.hp=BLUEPRINT.hq.hp
march(world,own,plan({attack:third.id,sendPercent:75,reserve:2}))
assert.equal(own.units.filter(unit=>unit.target===other.id).length,2)
const ruin={...hq,id:world.next++,kind:'tower',hp:150,owner:0,abandoned:true}
world.ruins.push(ruin)
world.reindex()
Object.assign(engineer,{x:hq.x,z:hq.z})
march(world,own,plan({groups:[{mode:'capture',to:'abandoned'}]}))
assert.equal(ruin.owner,own.id)
assert.ok(own.buildings.includes(ruin))

const stateful=input({vars:{target:0,rounds:0},plans:{
  mark:{set:{target:{stat:'attackerId'},rounds:{stat:'var.rounds',add:1}}},
  pursue:{attack:'var.target'},no:{}},
  rules:[{when:{'plan.mark':true,planTicks:{gte:2},'var.rounds':{eq:2}},then:'pursue'},
    {when:{'var.rounds':{lt:2}},then:'mark'}]})
publish(own,program(stateful))
const start=world.tick
for(let index=0;index<2;index++){
  const before=JSON.stringify(world.serialize())
  validateProgram(runtime,world,own,stateful)
  assert.equal(JSON.stringify(world.serialize()),before)
  assert.equal(runtime.decide(own,world.tick++,world).slot,0)
}
assert.deepEqual(own.strategyState,{slot:0,since:start,vars:{target:invader.id,rounds:2}})
const saved=clone(),player=saved.teams[0]
const pursue=runtime.decide(player,saved.tick,saved)
assert.equal(pursue.slot,1)
march(saved,player,pursue)
assert.equal(player.units.find(unit=>unit.id===rider.id).target,main.id)
publish(player,null,true)
assert.equal(player.strategyState,undefined)
resetArmy(player,saved.tick)
assert.equal(player.intel,undefined)

const position=at()
const site={x:position.x,z:position.z}
economy(world,own,plan({build:['barracks'],place:{barracks:{at:site}}}))
const camp=own.buildings.at(-1)
assert.equal(camp.x,site.x)
assert.equal(camp.z,site.z)
camp.left=0
camp.connected=true
economy(world,own,plan({train:['guard','archer'],caps:{guard:1}}))
assert.equal(camp.queue,0)
economy(world,own,plan({train:['guard'],caps:{guard:2}}))
assert.equal(camp.training,'guard')
const food=build('farm'),wood=build('lumber'),ore=build('depot')
for(const item of [food,wood,ore])item.output=10
economy(world,own,plan({gather:['depot','lumber']}))
assert.ok(own.units.some(unit=>unit.job===ore.id))
assert.ok(own.units.some(unit=>unit.job===wood.id))

for(const when of [{troops:true},{units:1},{age:{}},{units:{equals:1}},{enemyNear:1},{'var.missing':{eq:1}},
  {'plan.missing':true},{'built.worker':{gt:1}},{units:{lt:{stat:'unknown'}}}])assert.throws(()=>matches(when))
for(const invalid of [{set:{missing:1}},{caps:{guard:-1}},{groups:Array(13).fill({mode:'move',to:'home'})},
  {gather:['hq']},{place:{hq:{}}},{place:{farm:{at:{x:-1,z:2}}}},{reserve:-1},{retreatHp:101},
  {attack:'var.missing'},{groups:[{mode:'hold',to:'enemy.unknown'}]},{rally:{x:10000,z:20}}])assert.throws(()=>plan(invalid))
console.log('战况、预警、敌情、分兵、回防、工程、选址、兵种上限、策略记忆与读档通过')
