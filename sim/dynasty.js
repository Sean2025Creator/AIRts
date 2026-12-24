import {BLUEPRINT,STOCK,square} from '../common.js'
import {centers,nearby,terrain,tile,walk} from '../atlas.js'
import {randomHome} from './terrain.js'
import {recordLife,rules} from './standings.js'
import {resetFront} from './front.js'
import {arrival,cores,country,enlist,fallNations,found,members,chronicle,coreDelay} from './nations.js'

export function resetArmy(team,tick){
  Object.assign(team,{units:[],buildings:[],memory:{},failures:0,lastTick:null,last:'',
    food:0,wood:0,stone:0,ore:0,coin:0,population:0,hunger:0,starved:0,debt:false,flow:{},
    harvested:0,mined:0,kills:0,trained:0,runs:0,eliminated:true,maintenance:0,defenseCost:0,
    exileUntil:0,shieldUntil:0,peak:0,born:tick,arrears:0})
  delete team.lastHitBy
  delete team.eliminatedBy
  delete team.waiting
  delete team.revive
  delete team.bid
  delete team.vote
  delete team.support
  delete team.siteCache
}

export function deploy(world,team,destination=team.nation){
  if(team.inactive||!team.eliminated)return false
  const returning=team.round.entered&&(destination===team.nation||world.era.nations.some(nation=>!nation.fallen&&nation.id!==destination))
  if(team.round.entered&&(!country(world,destination)||country(world,destination).fallen))return false
  const nation=returning?country(world,destination):arrival(world,team)
  const anchors=nation?cores(world,nation.id,true):[]
  if(returning&&(!nation||nation.fallen||!anchors.length))return false
  if(nation&&!returning&&!anchors.length)anchors.push(...members(world,nation.id).map(other=>other.spawn))
  const choice=randomHome(world,team.spawnPreference,anchors,returning)
  if(!choice)return false
  const {home,mine}=choice
  if(mine)world.mines.push({id:world.mines.length+1,...mine,rich:false})
  resetArmy(team,world.tick)
  if(!returning||destination!==team.nation)enlist(world,team,nation??found(world,team))
  Object.assign(team,{spawn:home,food:72,wood:105,stone:16,ore:8,coin:65,population:10,
    eliminated:false,shieldUntil:world.tick+rules.shield})
  team.round.entered=true
  team.life++
  const hq={id:world.next++,owner:team.id,kind:'hq',...home,hp:BLUEPRINT.hq.hp,left:0,queue:0,ready:0}
  if(returning)hq.camp=true
  else if(nation&&world.tick-world.era.start>rules.shield)hq.coreAt=world.tick+coreDelay
  team.buildings.push(hq)
  world.recruit(team,'worker',hq)
  world.recruit(team,'worker',hq)
  fallNations(world)
  world.reindex()
  world.refresh()
  world.revision++
  world.record(team,country(world,team.nation).name+'国 · 第 '+team.life+' 代起兵')
  return true
}

export function login(world,team,now=Date.now()){
  team.lastSeenAt=now
  if(!team.inactive)return
  delete team.inactive
  if(!team.round.entered)team.waiting=world.tick
  else if(!country(world,team.nation)?.fallen)team.revive=true
  world.record(team,team.round.entered?'正在寻找本国城池，可在列国中投奔':'已重新登录，等待入场')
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
    delete team.revive
    team.inactive=true
    world.record(team,'离线超过 24 小时，已退出战局')
    world.revision++
    changed=true
  }
  return changed
}

function eliminate(world,team,reason){
  recordLife(world,team,reason??(team.exileUntil?'流亡失败':'全军覆没'))
  team.round.kills+=team.kills
  team.kills=0
  team.revive=true
  delete team.bid
  delete team.vote
  delete team.support
  team.eliminated=true
  team.eliminatedBy=team.lastHitBy
  const victor=world.teams[team.lastHitBy-1]
  if(victor)victor.round.conquests=(victor.round.conquests??0)+1
  team.shieldUntil=team.exileUntil=0
  for(const item of team.buildings)world.abandon(item)
  team.buildings=[]
  team.units=[]
  team.memory={}
  team.flow={}
  team.population=team.maintenance=0
  team.debt=false
  team.hunger=0
  team.starved=0
  team.last=''
  for(const key of STOCK)team[key]=0
  world.projectiles=world.projectiles.filter(shot=>shot.owner!==team.id)
  world.record(team,'此代战绩已保留，正在寻找重生据点')
  world.revision++
  world.dirty=true
}

export function surrender(world,team){
  if(!team.exileUntil)throw Error('只有流亡时可放弃残部')
  eliminate(world,team,'放弃残部')
  world.reindex()
  world.refresh()
  recover(world,true)
}

export function recover(world,immediate){
  fallNations(world)
  if(world.dirty)world.refresh()
  if(!immediate&&world.tick%50)return
  for(const team of world.teams){
    if(team.revive&&deploy(world,team))chronicle(world,team.name+' 在'+country(world,team.nation).name+'国重整旗鼓')
  }
}

export function refugeSites(world,team){
  const crew=team.units.find(unit=>unit.kind==='worker'||unit.kind==='engineer')
  if(!crew)return []
  const busy=new Set([...world.buildings,...world.mines].map(tile))
  const candidates=nearby(crew,110).filter(key=>walk[key]&&terrain[key]!=='bridge'&&!busy.has(key)&&
    !world.domain.owner[key]&&!world.domain.claims[key])
  candidates.sort((first,last)=>square(centers[first],crew)-square(centers[last],crew))
  const result=[]
  const reachable=world.routes.field(crew,team.id)
  for(const key of candidates){
    const point=centers[key]
    if(reachable?.[key])result.push({...point,land:terrain[key]})
    if(result.length===8)break
  }
  return result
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
    const root=team.buildings.find(item=>!item.left&&BLUEPRINT[item.kind].root)
    if(root){
      if(team.exileUntil){
        team.exileUntil=0
        team.spawn={x:root.x,z:root.z}
        world.record(team,'城镇中心落成，成功复国')
        world.revision++
      }
    }else if(!team.units.length||team.exileUntil&&tick>=team.exileUntil){
      eliminate(world,team)
    }else if(!team.exileUntil){
      team.exileUntil=tick+rules.exile
      team.shieldUntil=0
      world.record(team,'失去全部补给中心，限时 120 秒复国')
      world.revision++
    }
  }
}

export function nextInLine(world){
  const queue=world.teams.filter(team=>team.eliminated&&!team.round.entered&&!team.inactive&&team.waiting<=world.tick)
    .sort((first,last)=>first.waiting-last.waiting||first.id-last.id)
  if(queue.length)deploy(world,queue[0])
}

export function newEra(world){
  const {tick}=world
  world.era={number:world.era.number+1,start:tick,leader:0,nations:[],events:[]}
  world.ruins=[]
  world.mines=[]
  world.shots=[]
  world.projectiles=[]
  world.battle=null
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
    delete team.nation
    delete team.loyalUntil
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
