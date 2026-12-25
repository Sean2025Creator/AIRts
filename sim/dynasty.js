import {BLUEPRINT,STOCK,atBuildingLimit} from '../common.js'
import {tile} from '../atlas.js'
import {randomHome} from './terrain.js'
import {recordLife,rules,chronicle} from './standings.js'
import {resetFront} from './front.js'
import {award} from './economy.js'

export function resetArmy(team,tick){
  Object.assign(team,{units:[],buildings:[],memory:{},failures:0,lastTick:null,last:'',
    food:0,wood:0,stone:0,ore:0,coin:0,population:0,hunger:0,starved:0,debt:false,flow:{},
    harvested:0,mined:0,kills:0,trained:0,runs:0,eliminated:true,maintenance:0,defenseCost:0,
    shieldUntil:0,peak:0,born:tick,arrears:0})
  delete team.lastHitBy
  delete team.annexed
  delete team.beast
  delete team.intel
  delete team.strategyState
  delete team.eliminatedBy
  delete team.waiting
  delete team.siteCache
}

export function deploy(world,team){
  if(world.entryClosed||team.inactive||!team.eliminated||team.round.entered)return false
  const choice=randomHome(world,team.spawnPreference)
  if(!choice)return false
  const {home,mine}=choice
  if(mine)world.mines.push({id:world.mines.length+1,...mine,rich:false})
  resetArmy(team,world.tick)
  Object.assign(team,{spawn:home,food:72,wood:150,stone:20,ore:8,coin:110,population:10,
    eliminated:false,shieldUntil:world.tick+rules.shield})
  team.round.entered=true
  team.life++
  const hq={id:world.next++,owner:team.id,kind:'hq',...home,hp:BLUEPRINT.hq.hp,left:0,queue:0,ready:0}
  team.buildings.push(hq)
  world.recruit(team,'worker',hq)
  world.recruit(team,'worker',hq)
  if(world.teams.some(other=>other!==team&&!other.eliminated)){
    world.era.contested=true
    if(world.era.leader){
      world.era.leader=0
      delete world.era.since
      chronicle(world,team.name+' 加入战局，统一中断')
    }
  }
  world.reindex()
  world.refresh()
  world.revision++
  world.record(team,'第 '+world.era.number+' 局起兵，本局淘汰后下局再战')
  return true
}

export function login(world,team,now=Date.now()){
  team.lastSeenAt=now
  if(!team.inactive)return
  delete team.inactive
  if(!team.round.entered)team.waiting=world.tick
  world.record(team,team.round.entered?'本局已退场，下局再战':'已重新登录，等待入场')
  world.revision++
}

export function expirePlayers(world,now=Date.now()){
  let changed=false
  for(const team of world.teams){
    if(team.bot||team.inactive||now-team.lastSeenAt<=rules.offlineMs)continue
    if(!team.eliminated){
      recordLife(world,team,'离线退场')
      team.round.kills+=team.kills
      resetArmy(team,world.tick)
      world.projectiles=world.projectiles.filter(shot=>shot.owner!==team.id)
    }
    delete team.waiting
    team.inactive=true
    world.record(team,'离线超过 24 小时，已退出战局')
    world.revision++
    changed=true
  }
  return changed
}

const survives=team=>team.buildings.some(item=>item.hp&&!item.left&&BLUEPRINT[item.kind].root)

function annex(world,team,victor,breach){
  const count=world.domain.annex(team,victor)
  const {x,z}=breach
  victor.buildings.push({id:world.next++,kind:'camp',owner:victor.id,x,z,hp:BLUEPRINT.camp.hp,left:0,queue:0,ready:0})
  const civilian=[]
  for(const item of team.buildings){
    if(!item.hp||item.left)continue
    const spec=BLUEPRINT[item.kind]
    if(item.kind==='camp'||item.kind==='outpost'||item.kind==='fort'){
      if(item.kind!=='camp'&&atBuildingLimit(victor))world.abandon(item)
      else victor.buildings.push({id:item.id,kind:item.kind,owner:victor.id,x:item.x,z:item.z,hp:item.hp,left:0,queue:0,ready:0})
    }else if(spec.resource||spec.beds||spec.power>0) civilian.push(item)
    else world.abandon(item)
  }
  for(const item of civilian){
    if(atBuildingLimit(victor))world.abandon(item)
    else victor.buildings.push({id:item.id,kind:item.kind,owner:victor.id,x:item.x,z:item.z,hp:item.hp,left:0,queue:0,ready:0,
      recoverAt:world.tick+rules.recovery})
  }
  const message=victor.name+' 攻灭 '+team.name+'，尽收其疆土，新增领土 '+count+' 格'
  chronicle(world,message,{victor:victor.id,loser:team.id,center:tile(breach),count})
  world.record(victor,message)
}

function eliminate(world,team){
  recordLife(world,team,'失去全部补给中心')
  team.round.kills+=team.kills
  team.kills=0
  team.eliminated=true
  const breach=world.breaches.get(team.id)
  team.eliminatedBy=breach?.owner
  const victor=world.teams[team.eliminatedBy-1]
  if(victor){
    victor.round.conquests=(victor.round.conquests??0)+1
  }
  if(victor&&!victor.eliminated&&survives(victor)){
    award(victor,'conquest')
    annex(world,team,victor,breach)
  }else{
    chronicle(world,victor?victor.name+' 淘汰了 '+team.name:team.name+' 已淘汰')
    for(const item of team.buildings)world.abandon(item)
  }
  team.shieldUntil=0
  delete team.annexed
  team.buildings=[]
  team.units=[]
  delete team.beast
  team.memory={}
  delete team.intel
  delete team.strategyState
  team.flow={}
  team.population=team.maintenance=0
  team.debt=false
  team.hunger=0
  team.starved=0
  team.last=''
  for(const key of STOCK)team[key]=0
  world.projectiles=world.projectiles.filter(shot=>shot.owner!==team.id)
  world.record(team,'本局已淘汰，战绩已保留。下局自动入场')
  world.revision++
  world.dirty=true
}

export function advanceLives(world){
  const {tick}=world
  const ruins=world.ruins.filter(item=>item.hp&&item.expires>tick)
  if(ruins.length!==world.ruins.length){
    world.ruins=ruins
    world.dirty=true
  }
  for(const team of world.teams){
    if(team.eliminated)continue
    if(team.beast?.expires<=tick&&!team.beast.fallen){
      team.units=team.units.filter(unit=>unit.id!==team.beast.id)
      team.beast.fallen=true
      world.record(team,'提前觉醒的撼岳兽耗尽寿命')
      chronicle(world,team.name+' 的撼岳兽耗尽寿命')
    }
    if(!survives(team))eliminate(world,team)
  }
  world.breaches.clear()
}

export function nextInLine(world){
  const queue=world.teams.filter(team=>team.eliminated&&!team.round.entered&&!team.inactive&&team.waiting<=world.tick)
    .sort((first,last)=>first.waiting-last.waiting||first.id-last.id)
  if(queue.length)deploy(world,queue[0])
}

export function newEra(world){
  const {tick}=world
  world.era={number:world.era.number+1,start:tick,leader:0,events:[]}
  world.ruins=[]
  world.mines=[]
  world.shots=[]
  world.projectiles=[]
  world.battle=null
  world.order=null
  for(const key of Object.keys(world.stats))world.stats[key]=0
  world.balanceBots()
  const order=world.teams.slice().sort((first,last)=>(first.waiting??Infinity)-(last.waiting??Infinity))
  const returning=order.findIndex(team=>team.waiting==null)
  if(returning>=0&&order.some(team=>!team.inactive&&team.spawnPreference!=null)){
    for(let index=order.length-1;index>returning;index--){
      const pick=returning+Math.floor(world.random()*(index-returning+1))
      const team=order[index]
      order[index]=order[pick]
      order[pick]=team
    }
  }
  for(const team of order){
    resetArmy(team,tick)
    team.round={entered:false,peak:0,kills:0}
    if(!team.inactive)team.waiting=tick
  }
  world.reindex()
  world.refresh()
  order.sort((left,right)=>Number(left.bot)-Number(right.bot))
  for(const team of order)if(!team.inactive)deploy(world,team)
  world.scatterOre()
  resetFront(world)
  world.revision++
}
