import {BLUEPRINT,DISASTERS,generator,square,STEP} from '../common.js'
import {chronicle,rules} from './standings.js'

const second=1000/STEP
const warning=8*second,aftermath=4*second

function draw({seed,era},at){
  return generator(Math.imul(seed,0x9e3779b1)^Math.imul(era.number,0x27d4eb2f)^Math.imul(at,0x85ebca6b))
}

function vulnerable(item){
  const spec=BLUEPRINT[item.kind]
  return !spec.root&&!item.left&&!item.abandoned&&item.hp>Math.ceil(spec.hp/2)
}

function forecast(world,at){
  const random=draw(world,at-world.era.start)
  const kind=random()<.5?'quake':'meteor'
  const active=world.teams.filter(team=>!team.eliminated&&!team.inactive&&team.shieldUntil<=world.tick)
  if(!active.length)return null
  const sites=active.map(team=>team.buildings.filter(vulnerable)).filter(list=>list.length)
  const pick=list=>list[Math.floor(random()*list.length)]
  const center=sites.length?pick(pick(sites)):pick(active).spawn
  return {kind,at,x:center.x,z:center.z}
}

function impact(world,event){
  const {name,radius,limit,percent,cap}=DISASTERS[event.kind]
  const targets=[]
  for(const team of world.teams){
    if(team.eliminated||team.inactive||team.shieldUntil>world.tick)continue
    for(const item of team.buildings){
      if(vulnerable(item)&&square(item,event)<=radius**2)targets.push(item)
    }
  }
  targets.sort((first,last)=>square(first,event)-square(last,event)||first.id-last.id)
  const losses=new Map()
  const affected=targets.slice(0,limit)
  for(const item of affected){
    const max=BLUEPRINT[item.kind].hp
    const loss=Math.min(cap,Math.floor(max*percent/100),item.hp-Math.ceil(max/2))
    item.hp-=loss
    losses.set(item.owner,(losses.get(item.owner)??0)+loss)
  }
  for(const [owner,loss] of losses)world.record(world.teams[owner-1],name+' · 我方建筑耐久合计 −'+loss)
  event.affected=affected.length
  const place='（'+event.x+'，'+event.z+'）'
  chronicle(world,name+place+(affected.length?affected.length+' 座建筑轻微受损':'建筑安然无恙'))
}

export function advanceDisasters(world){
  const {tick,era}=world
  if(era.disaster&&tick>=era.disaster.at+aftermath)delete era.disaster
  if(era.disasterAt==null){
    const first=era.start+(100+Math.floor(draw(world,0)()*41))*second
    era.disasterAt=Math.max(first,tick+warning)
  }
  const at=era.disasterAt
  if(tick<at-warning||at+aftermath>=era.start+rules.eraLimit)return
  if(!era.disaster)era.disaster=forecast(world,at)
  if(tick<at)return
  if(era.disaster)impact(world,era.disaster)
  era.disasterAt=tick+(120+Math.floor(draw(world,tick-era.start+1)()*61))*second
}
