import {BLUEPRINT,STATS,TITLES,STOCK,LABELS,BOUNTIES,LIMIT,CYCLE,BEAST,beastProgress,square,atBuildingLimit} from '../common.js'
import {centers,terrain,tile,occupied,walk} from '../atlas.js'
import {around,remaining} from './domain.js'
import {targetPoint} from './orders.js'
import {enemyOf,besiegedCore} from './intelligence.js'
import {chronicle} from './standings.js'

const affordable=(team,cost)=>Object.keys(cost).every(key=>team[key]>=cost[key])
function spend(team,cost){
  for(const key in cost)team[key]-=cost[key]
}
export function census(team){
  let beds=0,tax=0,wages=0
  for(const item of team.buildings){
    const spec=BLUEPRINT[item.kind]
    if(!item.left&&!item.recoverAt&&item.connected&&spec.beds){beds+=spec.beds;tax+=spec.tax}
  }
  for(const unit of team.units)wages+=unit.kind==='worker'?0:STATS[unit.kind].wage??1
  const beast=team.beast?.id&&!team.beast.fallen?1:0
  const slots=team.units.length+team.buildings.filter(item=>item.queue).length
  const used=slots-beast
  const capacity=Math.min(LIMIT,beds)
  team.population=Math.max(used,Math.min(team.population,capacity))
  const free=Math.max(0,Math.min(capacity,team.population,LIMIT-beast)-used)
  const civilians=Math.max(0,team.population+beast-team.units.filter(unit=>unit.kind!=='worker').length)
  const income=Math.floor(tax*civilians/Math.max(1,beds))
  const storage=36+capacity*4
  return {used,free,capacity,income,wages,storage,upkeep:Math.ceil(team.population/2)+beast*BEAST.upkeep}
}
export function award(team,kind){
  const bounty=BOUNTIES[kind]
  const before=team.coin
  for(const key of STOCK){
    if(!bounty[key])continue
    const limit=key==='food'?census(team).storage:9999
    team[key]+=Math.max(0,Math.min(bounty[key],limit-team[key]))
  }
  team.round.bounty=(team.round.bounty??0)+team.coin-before
}
function administration(team){
  const roots=team.buildings.filter(item=>!item.left&&(BLUEPRINT[item.kind].root||item.kind==='camp'))
  const frontier=[]
  let cost=Math.max(0,team.linked-60)/60
  let defenses=0
  for(const item of team.buildings){
    if(!item.connected||item.left)continue
    if(item.kind==='town')cost+=2
    if(BLUEPRINT[item.kind].damage||BLUEPRINT[item.kind].barrier||item.kind==='stakes')defenses++
    if(!BLUEPRINT[item.kind].reach||BLUEPRINT[item.kind].root||item.kind==='camp')continue
    const distance=Math.sqrt(Math.min(...roots.map(root=>square(item,root))))
    cost+=Math.max(0,distance-48)/72
    frontier.push({item,distance})
  }
  const extra=Math.max(0,defenses-4)
  team.defenseCost=Math.ceil(extra/3)+Math.floor(extra/12)
  team.maintenance=Math.floor(cost)+team.defenseCost
  return frontier
}
function starve(world,team,deficit,upkeep){
  team.starved=0
  if(deficit<=0)return
  const troops=team.units.filter(unit=>unit.kind!=='worker'&&unit.kind!=='engineer'&&unit.kind!=='beast')
  if(!troops.length)return
  const losses=Math.ceil(troops.length*deficit/(10*upkeep))
  troops.sort((first,last)=>first.hp/STATS[first.kind].hp-last.hp/STATS[last.kind].hp)
  for(const unit of troops.slice(0,losses))unit.hp=0
  team.units=team.units.filter(unit=>unit.hp)
  team.population-=losses
  team.starved=losses
  world.stats.starved+=losses
  if(team.hunger===1||team.hunger%12===0)world.record(team,'缺粮 '+deficit+'，饿死 '+losses+' 名士兵')
}
function setWear(world,key,count){
  const before=remaining(world,key)
  if(count>0)world.wear[key]=count
  else delete world.wear[key]
  if(before===remaining(world,key))return false
  world.revision++
  return true
}
export function regenerate(world){
  if((world.tick+1)%(CYCLE*12))return
  let changed=false
  for(const key in world.wear){
    if(!world.harvested.has(Number(key))){
      setWear(world,key,world.wear[key]-12)
      changed=true
    }
  }
  world.harvested.clear()
  if(changed){
    for(const team of world.teams)delete team.siteCache
    world.dirty=true
  }
}
function account(world,team){
  const gross={food:0,wood:0,stone:0,ore:0,coin:0}
  const {capacity,upkeep,income,wages,storage}=census(team)
  const frontier=administration(team)
  gross.coin=income
  for(const item of team.buildings){
    const resource=BLUEPRINT[item.kind].resource
    if(resource&&item.staffed&&item.connected&&item.output){
      gross[resource]+=team.hunger>=2?Math.ceil(item.output/2):item.output
      for(const key of world.domain.sources.get(item)??[]){
        if(setWear(world,key,(world.wear[key]??0)+1))team.siteCache=null
        world.harvested.add(key)
      }
    }
  }
  for(const point of world.front.points){
    if(point.owner!==team.id||point.contested)continue
    gross.food+=18
    gross.ore+=6
  }
  team.harvested+=gross.food
  team.mined+=gross.ore
  world.stats.food+=gross.food
  world.stats.ore+=gross.ore
  team.flow={...gross,food:gross.food-upkeep,coin:income-wages-team.maintenance}
  for(const key of STOCK)team[key]=Math.min(key==='food'?storage:9999,team[key]+team.flow[key])
  team.hunger=team.food<0?team.hunger+1:0
  starve(world,team,-team.food,upkeep)
  team.debt=team.coin<0
  team.arrears=team.debt&&team.maintenance?team.arrears+1:0
  if(team.arrears>=6&&frontier.length){
    const {item}=frontier.sort((first,last)=>last.distance-first.distance)[0]
    team.buildings=team.buildings.filter(other=>other!==item)
    world.abandon(item)
    team.arrears=0
    world.record(team,'连续欠费，边疆的'+TITLES[item.kind]+'已失守')
  }
  team.food=Math.max(0,team.food)
  team.coin=Math.max(0,team.coin)
  if(!team.hunger&&team.population<capacity)team.population=Math.min(capacity,team.population+3)
  if(team.hunger===1)world.record(team,'缺粮，停止征兵与人口增长')
  if(team.hunger===2)world.record(team,'持续缺粮，采集产量减半')
}
const parallelSites=3
const canBuild=unit=>unit.kind==='worker'||unit.kind==='engineer'
export function validateSite(world,team,point,limit=1){
  const spec=BLUEPRINT[point.kind]
  if(!spec?.cost||!occupied(point)||terrain[tile(point)]==='bridge')return '地形不可建设'
  if(!team.units.some(canBuild))return '没有施工人员'
  if(atBuildingLimit(team))return '已达建筑安全上限'
  if(team.buildings.filter(item=>item.left).length>=limit)return '工地尚未完工'
  if(!world.domain.legal(team,point))return '需要连通领土，只有哨站可向相邻中立地扩张'
  if(world.buildings.some(item=>tile(item)===tile(point))||world.mines.some(mine=>tile(mine)===tile(point)))return '地块已占用'
  if((spec.resource||point.kind==='watermill')&&!world.domain.yieldAt(world,team,point))return '没有可利用的资源地块'
  const missing=Object.keys(spec.cost).find(key=>team[key]<spec.cost[key])
  return missing?LABELS[missing]+'不足':''
}

function growthScore(world,site,reach){
  let gain=0
  for(const key of around(site,reach)){
    if(world.domain.claims[key]||!walk[key])continue
    gain+=1
    if(terrain[key]==='forest'||terrain[key]==='fertile')gain+=remaining(world,key)
  }
  return gain
}
function nextGoals(plan,counts){
  if(!plan.cycle)return plan.goals
  const extra=plan.cycle.map(({kind,base,positions})=>{
    const built=Math.max(0,(counts[kind]??0)-base)
    const order=Math.floor(built/positions.length)*plan.expand.length+positions[built%positions.length]
    return {kind,count:Infinity,order}
  })
  return plan.goals.concat(extra.sort((first,last)=>first.order-last.order))
}
function chooseSite(world,team,plan,projects){
  const counts=Object.create(null)
  for(const item of team.buildings)counts[item.kind]=(counts[item.kind]??0)+1
  for(const {kind,count} of nextGoals(plan,counts)){
    const spec=BLUEPRINT[kind]
    if((counts[kind]??0)>=count||!affordable(team,spec.cost))continue
    if((spec.resource||kind==='watermill')&&projects.some(item=>item.kind===kind))continue
    const extendsBorder=plan.cycle&&(kind==='town'||kind==='outpost')
    if(extendsBorder&&projects.some(item=>item.kind==='town'||item.kind==='outpost'))continue
    const {sites,frontier}=world.sites(team)
    const options=kind==='outpost'?frontier:sites
    const preference=plan.place?.[kind]
    const anchor=preference?.near&&targetPoint(world,team,preference.near,enemyOf(world,team,plan.focus))
    const roots=plan.cycle?team.buildings.filter(item=>BLUEPRINT[item.kind].root&&!item.left):[]
    let best,score=-Infinity
    for(const site of options){
      if(preference?.at&&tile(site)!==tile(preference.at))continue
      const yieldAtSite=site[kind]??0
      if((spec.resource||kind==='watermill')&&!yieldAtSite)continue
      const gain=extendsBorder?growthScore(world,site,spec.reach):yieldAtSite
      let distance=Infinity
      for(const root of roots)distance=Math.min(distance,square(site,root))
      let value=anchor?gain-square(site,anchor)*1e4:gain*1e7-(roots.length?distance:square(site,team.spawn))
      if(preference?.terrain&&preference.terrain===site.land)value+=1e12
      if(value>score){best=site;score=value}
    }
    if(best)return {kind,x:best.x,z:best.z}
  }
}
function construct(world,team,plan){
  const projects=team.buildings.filter(item=>item.left)
  const crew=team.units.filter(canBuild)
  const limit=plan.cycle?Math.min(parallelSites,Math.max(1,crew.length-team.buildings.filter(item=>item.staffed).length)):1
  const ready=projects.length<limit&&!atBuildingLimit(team)&&crew.length&&
    (!plan.cycle||world.tick===team.born||(world.tick+team.id)%5===0)
  const build=ready&&(plan.goals?chooseSite(world,team,plan,projects):plan.build)
  if(build){
    const point={...centers[tile(build)],kind:build.kind}
    team.last=occupied(build)?validateSite(world,team,point,limit):'不在陆地范围'
    if(!team.last){
      const spec=BLUEPRINT[point.kind]
      const project={id:world.next++,owner:team.id,...point,hp:spec.hp,left:spec.build,queue:0,ready:0}
      spend(team,spec.cost)
      projects.push(project)
      team.buildings.push(project)
      world.buildings.push(project)
      world.occupiedSites?.add(tile(project))
      team.siteCache=null
    }
  }
  for(const site of projects)workSite(world,team,site,crew)
}
function workSite(world,team,site,crew){
  if(!world.domain.legal(team,site)){
    site.stalled=(site.stalled??0)+1
    if(site.stalled>=50){site.hp=0;world.record(team,'失去施工地，撤销工地')}
    return
  }
  site.stalled=0
  let builder=crew.find(unit=>unit.id===site.builder&&unit.task!==3)
  if(!builder){
    let best=Infinity
    for(const unit of crew){
      if(unit.task===3)continue
      const score=square(unit,site)+(world.byId.get(unit.job)?.staffed?1e7:0)
      if(score<best){builder=unit;best=score}
    }
  }
  if(!builder)return
  site.builder=builder.id
  builder.task=3
  if(square(builder,site)>9)world.routes.move(builder,site,STATS[builder.kind].speed/10)
  else{
    site.left=Math.max(0,site.left-(builder.kind==='engineer'?2:1))
    if(!site.left){
      world.stats.built++
      world.dirty=true
      world.record(team,TITLES[site.kind]+' 完工')
    }
  }
}
function production(world,team,plan){
  const workers=team.units.filter(unit=>unit.kind==='worker'&&unit.task!==3)
  const available=new Set(workers)
  let farms=plan.farm??Infinity
  const needs=team.buildings.filter(item=>!item.left&&item.connected&&item.output&&BLUEPRINT[item.kind].resource)
  for(const item of team.buildings)if(item.staffed)item.staffed=false
  if(plan.cycle&&workers.length<needs.length&&team.food<team.population){
    const food=item=>BLUEPRINT[item.kind].resource==='food'?item.output:0
    needs.sort((first,last)=>food(last)-food(first))
  }
  if(plan.gather?.length){
    const rank=item=>{
      const index=plan.gather.indexOf(item.kind)
      return index<0?plan.gather.length:index
    }
    needs.sort((first,last)=>rank(first)-rank(last))
  }
  if(plan.jobs){
    const order=new Map(plan.jobs.map((id,index)=>[id,index]))
    needs.sort((first,last)=>(order.get(first.id)??Infinity)-(order.get(last.id)??Infinity))
  }
  if(plan.mine){
    const mine=world.mines[plan.mine-1]
    if(mine)needs.sort((first,last)=>Number(last.kind==='depot'&&square(last,mine)<=256)-Number(first.kind==='depot'&&square(first,mine)<=256))
  }
  for(const item of needs){
    if(item.kind==='farm'&&farms--<=0)continue
    let worker=workers.find(unit=>unit.job===item.id&&available.has(unit))
    if(!worker)for(const candidate of available)if(!worker||square(candidate,item)<square(worker,item))worker=candidate
    if(!worker)break
    available.delete(worker)
    worker.job=item.id
    worker.task=item.kind==='farm'?6:1
    if(square(worker,item)>10)world.routes.move(worker,item,.64)
    else item.staffed=true
  }
  if(world.tick%CYCLE===CYCLE-1)account(world,team)
}
function train(world,team,plan){
  let {free,income,wages}=census(team)
  let counts
  if(plan.caps){
    counts=Object.create(null)
    for(const unit of team.units)counts[unit.kind]=(counts[unit.kind]??0)+1
    for(const item of team.buildings)if(item.training)counts[item.training]=(counts[item.training]??0)+1
  }
  let workerLimit=plan.workers
  let reserve
  if(plan.cycle){
    const jobs=team.buildings.filter(item=>BLUEPRINT[item.kind].resource&&(item.output||item.left)).length
    workerLimit=Math.min(workerLimit??LIMIT,jobs+parallelSites)
    reserve=jobs>=6&&plan.expand.includes('town')?BLUEPRINT.town.cost:
      plan.expand.includes('outpost')?BLUEPRINT.outpost.cost:{}
    for(const item of team.buildings)if(item.training&&item.training!=='worker')wages+=STATS[item.training].wage??1
  }
  let workers=0
  if(workerLimit!==undefined){
    for(const unit of team.units)if(unit.kind==='worker')workers++
    for(const item of team.buildings)if(item.training==='worker')workers++
  }
  for(const kind of plan.train??[]){
    if(kind==='worker'&&workers>=workerLimit)continue
    if(counts&&(counts[kind]??0)>=plan.caps[kind])continue
    const spec=STATS[kind]
    if(!free||team.hunger||team.debt||!affordable(team,spec.cost))continue
    if(reserve&&kind!=='worker'&&(team.wood-(spec.cost.wood??0)<(reserve.wood??0)||
      team.coin-spec.cost.coin<(reserve.coin??0)||income*.88-wages-team.maintenance<(spec.wage??1)))continue
    const producer=team.buildings.find(item=>!item.left&&item.connected&&!item.queue&&BLUEPRINT[item.kind].trains?.includes(kind))
    if(!producer)continue
    spend(team,spec.cost)
    free--
    producer.queue=spec.train
    producer.training=kind
    if(counts)counts[kind]=(counts[kind]??0)+1
    if(kind==='worker')workers++
    else wages+=spec.wage??1
  }
  for(const item of team.buildings){
    if(!item.queue||!item.connected||team.hunger||team.debt||(item.offline&&world.tick%2))continue
    const progress=world.order==='draft'&&item.training!=='worker'?2:1
    item.queue=Math.max(0,item.queue-progress)
    if(!item.queue){
      world.recruit(team,item.training,item)
      world.stats.trained++
      team.trained++
      delete item.training
    }
  }
}
function raiseBeast(world,team,mode){
  if(!mode||!world.era.beastOpen||team.beast?.id)return
  const beast=team.beast??={cycles:0,progress:0}
  const elapsed=world.tick+1-world.era.beastAt
  if((world.tick+1)%CYCLE===0&&elapsed>=(beast.cycles+1)*CYCLE&&beast.cycles<BEAST.fullCycles&&
    !team.hunger&&!team.debt&&affordable(team,BEAST.ration)){
    spend(team,BEAST.ration)
    for(const key in BEAST.ration)team.flow[key]-=BEAST.ration[key]
    beast.cycles++
    beast.progress=beastProgress(beast.cycles)
    if(beast.cycles===BEAST.matureCycles)world.record(team,'撼岳兽进入成熟期，可在国难时提前觉醒')
  }
  if(beast.cycles<BEAST.matureCycles)return
  const early=beast.cycles<BEAST.fullCycles
  const core=early?mode==='auto'&&besiegedCore(team,world.tick):
    team.buildings.find(item=>item.hp&&!item.left&&BLUEPRINT[item.kind].root)
  if(!core||team.units.length+team.buildings.filter(item=>item.queue).length>=LIMIT)return
  world.recruit(team,'beast',core)
  const unit=team.units.at(-1)
  beast.id=unit.id
  if(early){
    beast.guardUntil=world.tick+BEAST.guard
    beast.core=core.id
    beast.exhaustAt=world.tick+10*(beast.progress-50)
    beast.expires=beast.exhaustAt+BEAST.exhaustion
  }
  const message=early?'绝境唤醒撼岳兽，'+(beast.progress-50)+' 秒后力竭':'撼岳兽完全觉醒'
  world.record(team,message)
  chronicle(world,team.name+' · '+message)
}
export function economy(world,team,plan){
  for(const unit of team.units)unit.task=0
  construct(world,team,plan)
  production(world,team,plan)
  raiseBeast(world,team,plan.beast)
  train(world,team,plan)
}
