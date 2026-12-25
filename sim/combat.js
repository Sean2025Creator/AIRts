import {STATS,BLUEPRINT,TITLES,BOUNTIES,square} from '../common.js'
import {terrain,tile,occupied} from '../atlas.js'
import {award} from './economy.js'

const stats=item=>STATS[item.kind]??BLUEPRINT[item.kind]
const ranged=item=>stats(item).range>=10
function nearest(world,item,radius,filter){
  let best=null,limit=Infinity
  const melee=!ranged(item),origin=melee?tile(item):0,siege=item.kind==='siege'
  world.grid.visit(item,radius,(other,distance)=>{
    const score=distance*(siege&&BLUEPRINT[other.kind]?0.02:1)
    if(score>=limit||!other.owner||!other.hp||world.teams[other.owner-1].shieldUntil>world.tick)return
    if(item.owner===other.owner||filter&&!filter(other))return
    if(melee&&!BLUEPRINT[other.kind]?.barrier&&!world.routes.canStep(origin,tile(other),item.owner))return
    best=other
    limit=score
  },item.owner)
  return best
}
function maintain(world,team,unit,order){
  if(unit.kind!=='engineer')return false
  const capture=order?.mode==='capture'
  const candidate=capture&&world.byId.get(order.target)
  const target=capture?candidate?.abandoned&&candidate.owner!==team.id&&candidate:
    team.buildings.find(item=>!item.left&&item.hp<BLUEPRINT[item.kind].hp&&(order?.target?item.id===order.target:square(item,unit)<14**2))
  if(!target||(!capture&&team.wood<1))return false
  if(square(unit,target)>25)world.routes.move(unit,target,.68)
  else if(capture){
    const prior=world.teams[target.owner-1]
    if(prior){
      if(prior.shieldUntil>world.tick||team.id===prior.id)return false
      prior.buildings=prior.buildings.filter(item=>item!==target)
    }else{
      world.ruins=world.ruins.filter(item=>item!==target)
      delete target.expires
    }
    world.grid.changeOwner(target)
    target.owner=team.id
    target.abandoned=false
    target.queue=0
    delete target.cutAt
    team.buildings.push(target)
    world.dirty=true
    world.record(team,'接管'+TITLES[target.kind])
  }else if(world.tick%10===0){
    target.hp=Math.min(BLUEPRINT[target.kind].hp,target.hp+35)
    team.wood--
  }
  return true
}
function resolveEnemy(world,team,attack){
  if(typeof attack!=='string')return team.id===attack?null:world.teams[attack-1]
  let best,score=Infinity
  for(const other of world.teams){
    if(other.eliminated||other.shieldUntil>world.tick||team.id===other.id)continue
    const target=other.buildings[0]??other.units[0]
    if(!target)continue
    const value=attack==='weakest'?other.units.length:square(team.spawn,target)
    if(value<score){best=other;score=value}
  }
  return best
}
export function march(world,team,plan){
  const enemy=resolveEnemy(world,team,plan.attack)
  const rally=typeof plan.rally==='string'?world.front.points[plan.rally==='west'?0:plan.rally==='east'?1:-1]:plan.rally
  if(team.shieldUntil>world.tick&&(enemy||plan.groups?.some(order=>['raid','attack','capture'].includes(order.mode)))){
    team.shieldUntil=0
    world.record(team,'主动出击，解除保护')
  }
  const orders=new Map()
  for(const order of plan.groups??[]){
    if(!occupied(order))continue
    for(const id of order.ids)orders.set(id,order)
  }
  const home=team.buildings.find(item=>BLUEPRINT[item.kind].root)??team.buildings[0]??team.spawn
  const danger=nearest(world,{...home,owner:team.id,kind:'hq'},28,other=>STATS[other.kind]?.damage)
  const objective=enemy&&enemy!==team?((plan.priority&&(
    enemy.buildings.find(item=>item.kind===plan.priority)??enemy.units.find(item=>item.kind===plan.priority)??
    (plan.priority==='hq'?enemy.buildings.find(item=>item.kind==='town'):null)
  ))??enemy.buildings[0]??enemy.units[0]):null
  let dispatched=0
  for(const unit of team.units){
    if(unit.kind==='worker'||unit.task===3)continue
    const order=orders.get(unit.id)
    if((!order||['repair','capture'].includes(order.mode))&&maintain(world,team,unit,order))continue
    const spec=stats(unit)
    const sent=!order&&objective&&dispatched++<(plan.send??Infinity)
    const candidate=order?.target&&world.byId.get(order.target)
    const priority=candidate&&team.id!==candidate.owner?candidate:null
    unit.target=priority?.id??(sent?objective.id:0)
    const local=order?.mode==='move'?null:nearest(world,unit,Math.max(spec.range,order?.mode==='hold'?9:14))
    const goal=(order?.mode==='raid'&&priority)||local||priority||(sent?objective:!order&&danger)
    let dest=goal
    unit.task=goal?4:5
    if(!goal){
      const anchor=order??(rally&&occupied(rally)?rally:home)
      const angle=(unit.id%7-3)*1.65
      const heading=Math.atan2(anchor.z-home.z,anchor.x-home.x)
      const depth=ranged(unit)?-4:2
      const offset={x:anchor.x+depth*Math.cos(heading)-angle*Math.sin(heading),
        z:anchor.z+depth*Math.sin(heading)+angle*Math.cos(heading)}
      dest=occupied(offset)?offset:anchor
    }
    let speed=spec.speed/10
    if(unit.kind==='rider')world.grid.visit(unit,6,item=>{if(item.kind==='stakes'&&!item.left&&team.id!==item.owner)speed*=.2},team.id)
    if(square(unit,dest)>(goal?(spec.range-.35)**2:1)&&unit.windup==null)world.routes.move(unit,dest,speed,world.order==='march'?1.75:1)
    if(!unit.windup){
      world.grid.visit(unit,1.5,(other,distance)=>{
        if(other===unit||!STATS[other.kind]||distance>=2.25)return
        const length=Math.sqrt(distance)||1
        const offset={x:unit.x+.18*((unit.x-other.x)/length||Math.cos(unit.id)),z:unit.z+.18*((unit.z-other.z)/length||Math.sin(unit.id))}
        if(occupied(offset)&&world.routes.canStep(tile(unit),tile(offset),unit.owner))Object.assign(unit,offset)
      })
    }
  }
}

export function combat(world){
  const hits=new Map()
  const lookup=world.byId
  world.shots=[]
  const addHit=(target,damage,owner)=>{
    if(!target?.hp||owner===target.owner||world.teams[target.owner-1]?.shieldUntil>world.tick)return
    const hit=hits.get(target)??{damage:0,owner}
    if(hit.damage>=target.hp)return
    hit.owner=owner
    hit.damage+=Math.ceil(damage)
    hits.set(target,hit)
  }
  for(const item of world.entities){
    const spec=stats(item)
    if(!item.hp||item.left||item.abandoned||item.offline||!spec.damage||item.ready>world.tick||world.teams[item.owner-1].shieldUntil>world.tick)continue
    if(!item.windup){
      const preferred=lookup.get(item.target)
      const target=preferred&&item.owner!==preferred.owner&&square(item,preferred)<=spec.range**2?preferred:nearest(world,item,spec.range)
      if(target)item.windup={id:target.id,at:world.tick+(item.kind==='siege'?6:2)}
      continue
    }
    if(world.tick<item.windup.at)continue
    const target=lookup.get(item.windup.id)
    delete item.windup
    if(!target||item.owner===target.owner||square(item,target)>(spec.range+.6)**2)continue
    item.ready=world.tick+(item.kind==='guard'?7:spec.demolition?20:12)
    let damage=spec.demolition&&BLUEPRINT[target.kind]?spec.demolition:spec.damage*(spec.bonus?.[target.kind]??1)
    if(terrain[tile(item)]==='hill'&&ranged(item))damage*=1.2
    if(item.kind==='fort'){
      let stationed=0
      world.grid.visit(item,7,unit=>{if(unit.owner===item.owner&&STATS[unit.kind]?.damage)stationed++})
      damage+=Math.min(4,stationed)*4
    }
    if(STATS[item.kind]&&BLUEPRINT[target.kind]){
      const order=world.order==='siege'?3:world.order?1.5:1
      const bonus=world.teams[item.owner-1].round.siegeUntil>world.tick?BOUNTIES.kill.siege:0
      damage*=order+bonus
    }
    if(world.teams[item.owner-1].debt)damage*=.6
    world.battle={x:target.x,z:target.z}
    world.shots.push([item.id,target.id])
    if(ranged(item)){
      const delay=Math.ceil(Math.sqrt(square(item,target))/(spec.demolition?2.6:5))
      world.projectiles.push({id:target.id,x:target.x,z:target.z,owner:item.owner,damage,at:world.tick+delay,
        splash:!!spec.demolition})
    }else addHit(target,damage,item.owner)
  }
  world.projectiles=world.projectiles.filter(shot=>{
    if(shot.at>world.tick)return true
    const victim=lookup.get(shot.id)
    if(victim&&square(shot,victim)<(shot.splash?25:12))addHit(victim,shot.damage,shot.owner)
    if(shot.splash)world.grid.visit(shot,5,other=>{if(other!==victim)addHit(other,BLUEPRINT[other.kind]?25:12,shot.owner)})
    return false
  })
  const kills=[]
  for(const [victim,hit] of hits){
    victim.hp=Math.max(0,victim.hp-hit.damage)
    if(victim.hp)continue
    if(!victim.owner)continue
    const loser=world.teams[victim.owner-1],winner=world.teams[hit.owner-1]
    if(BLUEPRINT[victim.kind]){
      world.dirty=true
      world.stats.razed++
      if(BLUEPRINT[victim.kind].root&&!victim.left)loser.lastHitBy=winner.id
      world.record(loser,TITLES[victim.kind]+' 被 '+winner.name+' 摧毁')
      world.record(winner,'摧毁 '+loser.name+' 的'+TITLES[victim.kind])
    }else{
      world.stats.kills++
      winner.kills++
      kills.push(victim)
      award(winner,'kill')
      winner.round.siegeUntil=world.tick+BOUNTIES.kill.duration+1
      loser.population=Math.max(0,loser.population-1)
    }
  }
  for(const victim of kills){
    const {owner}=hits.get(victim)
    world.grid.visit(victim,BOUNTIES.kill.radius,unit=>{
      if(unit.owner===owner&&unit.hp&&STATS[unit.kind]?.damage)
        unit.hp=Math.min(STATS[unit.kind].hp,unit.hp+BOUNTIES.kill.heal)
    })
  }
  let casualties=false
  for(const team of world.teams){
    if(team.eliminated)continue
    if(team.units.some(unit=>!unit.hp)){
      team.units=team.units.filter(unit=>unit.hp)
      casualties=true
    }
    if(team.buildings.some(item=>!item.hp)){
      team.buildings=team.buildings.filter(item=>item.hp)
      casualties=true
    }
  }
  return casualties
}
