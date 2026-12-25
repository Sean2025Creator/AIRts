import {BLUEPRINT,BUILDINGS,STATS,TYPES,STOCK,LIMIT,STEP,HARVEST_STAGES,BEAST,square} from '../common.js'
import {remaining} from './domain.js'

export const alertTicks=8000/STEP
export const recent=(at,tick)=>at!=null&&tick-at<=alertTicks
export function besiegedCore(team,tick){
  const alarm=team.intel?.core
  if(!recent(alarm?.at,tick))return
  let core
  for(const item of team.buildings){
    if(!item.hp||item.left||!BLUEPRINT[item.kind].root)continue
    if(core)return
    core=item
  }
  if(core&&core.id===alarm.id&&core.hp*2<=BLUEPRINT[core.kind].hp)return core
}
export const homeOf=team=>team.buildings.find(item=>BLUEPRINT[item.kind].root)??team.buildings[0]??team.spawn
export const alarmOf=(team,tick)=>{
  const intel=team.intel
  if(recent(intel?.core?.at,tick))return intel.core
  if(recent(intel?.alarm?.at,tick))return intel.alarm
}
export const eligible=(other,team,tick)=>other&&other!==team&&!other.eliminated&&!other.inactive&&!(other.shieldUntil>tick)
export function enemyOf(world,team,choice,state=team.strategyState,vars=team.program?.vars){
  if(!world||!choice)return
  if(choice==='attacker')choice=alarmOf(team,world.tick)?.owner??team.intel?.lastEnemy
  if(typeof choice==='string'&&choice.startsWith('var.'))choice=(state?.vars??vars)?.[choice.slice(4)]
  if(typeof choice!=='string'){
    const target=world.teams[choice-1]
    return eligible(target,team,world.tick)?target:undefined
  }
  let best,score=Infinity
  for(const other of world.teams){
    if(!eligible(other,team,world.tick))continue
    const target=other.buildings[0]??other.units[0]
    if(!target)continue
    let value
    if(choice==='weakest')value=other.units.length
    else if(choice==='strongest')value=-other.units.length
    else if(choice==='vulnerable'){
      value=0
      for(const item of other.buildings)if(!item.left&&BLUEPRINT[item.kind].root)value+=item.hp
    }else value=square(team.spawn,target)
    if(value<score){best=other;score=value}
  }
  return best
}

function units(team){
  const result=Object.create(null)
  let troops=0,wounded=0,strength=0
  for(const unit of team.units){
    result[unit.kind]=(result[unit.kind]??0)+1
    if(!STATS[unit.kind].damage)continue
    troops++
    if(unit.hp<STATS[unit.kind].hp)wounded++
    strength+=unit.hp
  }
  return Object.assign(result,{troops,wounded,strength,workers:result.worker??0,units:team.units.length})
}
function buildings(team,world){
  const result=Object.create(null)
  let capacity=0,queued=0,damaged=0,disconnected=0,depleted=0,projects=0,centers=0,coreHp=100
  let resources=100
  for(const item of team.buildings){
    if(item.left){projects++;continue}
    const spec=BLUEPRINT[item.kind]
    const hp=Math.floor(100*item.hp/spec.hp)
    const key='hp.'+item.kind
    result[key]=Math.min(result[key]??100,hp)
    result[item.kind]=(result[item.kind]??0)+1
    if(item.hp<spec.hp)damaged++
    if(spec.root){centers++;coreHp=Math.min(coreHp,hp)}
    if(item.queue)queued++
    if(!item.connected)disconnected++
    else if(spec.beds)capacity+=spec.beds
    if(item.depleted)depleted++
    if(spec.resource&&world){
      if(item.depleted)resources=0
      for(const source of world.domain.sources.get(item)??[])resources=Math.min(resources,remaining(world,source)*100/HARVEST_STAGES)
    }
  }
  capacity=Math.min(LIMIT,capacity)
  const beast=team.beast?.id&&!team.beast.fallen?1:0
  return Object.assign(result,{capacity,queued,damaged,disconnected,depleted,projects,centers,resources,
    coreHp:centers?coreHp:0,free:Math.max(0,Math.min(team.population+beast,capacity+beast,LIMIT)-queued-team.units.length)})
}
export function nearbyThreats(world,team,point,radius=40){
  const result=Object.create(null)
  let count=0,closest,distance=Infinity
  world?.grid.visit(point,radius,(item,range)=>{
    if(!item.hp||!STATS[item.kind]?.damage||!eligible(world.teams[item.owner-1],team,world.tick))return
    count++
    result[item.kind]=(result[item.kind]??0)+1
    if(range<distance){closest=item;distance=range}
  },team.id)
  return Object.assign(result,{count,closest,distance:closest?Math.sqrt(distance):9999})
}

const flags={
  beastOpen:ctx=>!!ctx.world?.era.beastOpen,
  canAwaken:ctx=>!!(ctx.world?.era.beastOpen&&ctx.team.beast?.progress>=BEAST.mature&&ctx.team.beast.progress<100&&!ctx.team.beast.id&&
    besiegedCore(ctx.team,ctx.tick)&&ctx.team.units.length+ctx.base.queued<LIMIT),
  beastLost:ctx=>!!ctx.team.beast?.fallen,
  underAttack:ctx=>recent(ctx.team.intel?.alarm?.at,ctx.tick),
  coreUnderAttack:ctx=>recent(ctx.team.intel?.core?.at,ctx.tick),
  fighting:ctx=>recent(ctx.team.intel?.fightAt,ctx.tick),
  lostUnit:ctx=>recent(ctx.team.intel?.lossAt,ctx.tick),
  lostBuilding:ctx=>recent(ctx.team.intel?.razedAt,ctx.tick),
  scoredKill:ctx=>recent(ctx.team.intel?.winAt,ctx.tick),
  siegeBonus:ctx=>ctx.team.round?.siegeUntil>ctx.tick,
  hungry:ctx=>ctx.team.hunger>0,debt:ctx=>!!ctx.team.debt,
  enemyNear:ctx=>ctx.near.count>0,hasEnemy:ctx=>!!ctx.enemy,
  draftOrder:ctx=>ctx.world?.order==='draft',marchOrder:ctx=>ctx.world?.order==='march',
  siegeOrder:ctx=>ctx.world?.order==='siege'
}
const stats={
  beastProgress:ctx=>ctx.team.beast?.progress,
  'enemy.beastProgress':ctx=>ctx.enemy?.beast?.progress,
  age:ctx=>ctx.tick-ctx.team.born,tick:ctx=>ctx.tick,units:ctx=>ctx.team.units.length,
  planTicks:ctx=>ctx.state?ctx.tick-ctx.state.since:0,
  power:ctx=>(ctx.team.power?.supply??0)-(ctx.team.power?.demand??0),
  enemyId:ctx=>ctx.enemy?.id,enemyX:ctx=>ctx.enemy&&homeOf(ctx.enemy).x,enemyZ:ctx=>ctx.enemy&&homeOf(ctx.enemy).z,
  enemyDistance:ctx=>ctx.enemy?Math.sqrt(square(homeOf(ctx.team),homeOf(ctx.enemy))):9999,
  attackerId:ctx=>ctx.alarm?.owner??ctx.team.intel?.lastEnemy,
  sinceHit:ctx=>ctx.team.intel?ctx.tick-(ctx.team.intel.hitAt??-1e9):1e9,
  alarmHp:ctx=>ctx.alarm&&Math.floor(100*ctx.alarm.hp/BLUEPRINT[ctx.alarm.kind].hp),
  alarmX:ctx=>ctx.alarm?.x,alarmZ:ctx=>ctx.alarm?.z,alarmId:ctx=>ctx.alarm?.id,
  threats:ctx=>ctx.near.count,threatDistance:ctx=>ctx.near.distance,
  threatX:ctx=>ctx.near.closest?.x,threatZ:ctx=>ctx.near.closest?.z,
  threatOwner:ctx=>ctx.near.closest?.owner,
  enemies:ctx=>ctx.world?.teams.reduce((count,other)=>count+Number(eligible(other,ctx.team,ctx.tick)),0)
}
for(const [index,key] of ['west','east'].entries()){
  const point=ctx=>ctx.world?.front.points[index]
  flags[key+'Owned']=ctx=>point(ctx)?.owner===ctx.team.id
  flags[key+'Contested']=ctx=>!!point(ctx)?.contested
  stats[key+'Owner']=ctx=>point(ctx)?.owner
  stats[key+'Progress']=ctx=>point(ctx)?.challenger===ctx.team.id?point(ctx).progress:0
}
for(const key of [...STOCK,'population','hunger','kills','maintenance','area','linked'])stats[key]=ctx=>ctx.team[key]
for(const key of STOCK)stats['flow.'+key]=ctx=>ctx.team.flow?.[key]
for(const key of ['workers','troops','strength','wounded','units',...TYPES]){
  if(key!=='units')stats[TYPES.includes(key)?'own.'+key:key]=ctx=>ctx.army[key]
  stats['enemy.'+key]=ctx=>ctx.enemyArmy?.[key]
  if(TYPES.includes(key))stats['near.'+key]=ctx=>ctx.near[key]
}
for(const key of ['capacity','queued','free','damaged','disconnected','depleted','projects','centers','coreHp',
  'resources',...BUILDINGS,...BUILDINGS.map(kind=>'hp.'+kind)]){
  stats[BUILDINGS.includes(key)?'built.'+key:key]=ctx=>ctx.base[key]
  stats['enemy.'+key]=ctx=>ctx.enemyBase?.[key]
}
for(const kind of BUILDINGS)flags['attacked.'+kind]=ctx=>ctx.alarm?.kind===kind

export function booleanReader(name,names){
  if(Object.hasOwn(flags,name))return flags[name]
  if(name.startsWith('plan.')&&names.includes(name.slice(5))){
    const slot=names.indexOf(name.slice(5))
    return ctx=>ctx.state?.slot===slot
  }
}
export function statReader(name,vars){
  if(typeof name==='string'&&Object.hasOwn(stats,name))return stats[name]
  if(typeof name==='string'&&name.startsWith('var.')&&Object.hasOwn(vars,name.slice(4))){
    const key=name.slice(4)
    return ctx=>ctx.state?.vars[key]??vars[key]
  }
  throw Error('未知数值条件 '+String(name).slice(0,40))
}

export class Intelligence {
  constructor(compiled,team,tick,world){
    this.team=team
    this.world=world
    this.tick=tick
    this.state=team.program===compiled?team.strategyState:null
    this.vars=compiled.vars
    this.focus=compiled.focus
    this.alarm=alarmOf(team,tick)
  }
  get army(){return this.ownUnits??=units(this.team)}
  get base(){return this.ownBuildings??=buildings(this.team,this.world)}
  get near(){return this.neighbors??=nearbyThreats(this.world,this.team,homeOf(this.team))}
  get enemy(){
    if(this.opponent===undefined)this.opponent=enemyOf(this.world,this.team,this.focus,this.state,this.vars)??null
    return this.opponent
  }
  get enemyArmy(){return this.enemy&&(this.otherUnits??=units(this.enemy))}
  get enemyBase(){return this.enemy&&(this.otherBuildings??=buildings(this.enemy,this.world))}
}
