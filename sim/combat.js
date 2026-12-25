import {STATS,BLUEPRINT,TITLES,BOUNTIES,BEAST,square,atBuildingLimit} from '../common.js'
import {chronicle} from './standings.js'
import {terrain,tile,occupied} from '../atlas.js'
import {award} from './economy.js'
import {enemyOf,homeOf} from './intelligence.js'
import {dispatch,targetPoint} from './orders.js'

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
    if(target.kind!=='camp'&&atBuildingLimit(team))return false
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
export function march(world,team,plan){
  const home=homeOf(team)
  const enemy=enemyOf(world,team,plan.attack)
  const rally=plan.rally&&targetPoint(world,team,plan.rally,enemy??enemyOf(world,team,plan.focus),home)
  const orders=plan.groups?.length||plan.retreatHp?dispatch(world,team,plan,home):null
  if(team.shieldUntil>world.tick&&(enemy||orders&&Array.from(orders.values()).some(order=>['raid','attack','capture'].includes(order.mode)))){
    team.shieldUntil=0
    world.record(team,'主动出击，解除保护')
  }
  const danger=nearest(world,{...home,owner:team.id,kind:'hq'},28,other=>STATS[other.kind]?.damage)
  const objective=enemy&&enemy!==team?((plan.priority&&(
    enemy.buildings.find(item=>item.kind===plan.priority)??enemy.units.find(item=>item.kind===plan.priority)??
    (plan.priority==='hq'?enemy.buildings.find(item=>item.kind==='town'):null)
  ))??enemy.buildings[0]??enemy.units[0]):null
  let dispatched=0,send=plan.send??Infinity
  if(objective&&(plan.reserve||plan.sendPercent!=null)){
    let available=0
    for(const unit of team.units)if(unit.kind!=='worker'&&unit.task!==3&&!orders?.has(unit.id))available++
    send=Math.min(send,available-(plan.reserve??0),Math.floor(available*(plan.sendPercent??100)/100))
  }
  for(const unit of team.units){
    if(unit.kind==='worker'||unit.task===3||unit.stunnedUntil>world.tick)continue
    const order=orders?.get(unit.id)
    if((!order||['repair','capture'].includes(order.mode))&&maintain(world,team,unit,order))continue
    const spec=stats(unit)
    const sent=!order&&objective&&dispatched++<send
    const candidate=order?.target&&world.byId.get(order.target)
    const priority=candidate&&team.id!==candidate.owner?candidate:null
    unit.target=priority?.id??(sent?objective.id:0)
    const direct=priority&&(order.mode==='raid'||order.mode==='defend')
    const local=direct||order?.mode==='move'||order?.mode==='defend'&&square(unit,order)>32**2?
      null:nearest(world,unit,Math.max(spec.range,order?.mode==='hold'?9:14))
    const goal=(direct&&priority)||local||priority||(sent?objective:!order&&danger)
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
    if(unit.kind==='beast'){
      if(team.beast?.exhaustAt<=world.tick)speed*=.5
      else if(goal){
        const distance=square(unit,goal)
        if(distance>=8**2&&distance<=18**2&&!(unit.chargeReady>world.tick)){
          unit.chargeUntil=world.tick+15
          unit.chargeReady=world.tick+80
        }
        if(unit.chargeUntil>world.tick)speed*=2.5
      }
    }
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

function sweep(world,beast,target,multiplier,addHit,stunned){
  const stomp=!(beast.stompReady>world.tick)
  if(stomp)beast.stompReady=world.tick+BEAST.stomp
  const origin=tile(beast)
  world.grid.visit(beast,stomp?BEAST.radius:STATS.beast.range,other=>{
    if(!other.owner||!other.hp||!STATS[other.kind]||world.teams[other.owner-1].shieldUntil>world.tick||
      !world.routes.canStep(origin,tile(other),beast.owner))return
    if(!stomp){
      if(other===target)return
      const dot=(target.x-beast.x)*(other.x-beast.x)+(target.z-beast.z)*(other.z-beast.z)
      if(dot<0)return
    }
    if(stomp&&other.kind!=='beast')stunned.push(other)
    addHit(other,(stomp?68:44)*multiplier,beast.owner,beast.id)
  },beast.owner)
}

export function combat(world){
  world.breaches.clear()
  const hits=new Map()
  const stunned=[]
  const lookup=world.byId
  world.shots=[]
  const addHit=(target,damage,owner,source)=>{
    if(!target?.hp||owner===target.owner||world.teams[target.owner-1]?.shieldUntil>world.tick)return
    if(BLUEPRINT[target.kind]?.root){
      const beast=world.teams[target.owner-1]?.beast
      if(beast?.core===target.id&&beast.guardUntil>world.tick){
        const guardian=lookup.get(beast.id)
        if(guardian?.hp&&square(guardian,target)<=18**2){
          const absorbed=Math.min(damage,guardian.hp-(hits.get(guardian)?.damage??0))
          if(absorbed>0){
            addHit(guardian,absorbed,owner,source)
            damage-=absorbed
            if(damage<=0)return
          }
        }
      }
    }
    const hit=hits.get(target)??{damage:0,owner,source}
    if(hit.damage>=target.hp)return
    hit.owner=owner
    hit.source=source
    hit.damage+=Math.ceil(damage)
    hits.set(target,hit)
    if(hit.damage>=target.hp&&BLUEPRINT[target.kind]?.root&&!target.left){
      world.breaches.set(target.owner,{owner,x:target.x,z:target.z})
    }
  }
  for(const item of world.entities){
    const spec=stats(item)
    if(!item.hp||item.left||item.abandoned||item.offline||!spec.damage||item.ready>world.tick||item.stunnedUntil>world.tick||world.teams[item.owner-1].shieldUntil>world.tick)continue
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
    const team=world.teams[item.owner-1]
    let multiplier=team.debt ? .6 : 1
    if(item.kind==='beast'){
      if(team.hunger)multiplier*=.5
      if(team.beast?.exhaustAt<=world.tick)multiplier*=.5
      else if(item.hp*10<spec.hp*3)multiplier*=1.5
      if(item.chargeUntil>world.tick){
        damage*=2
        delete item.chargeUntil
      }
      sweep(world,item,target,multiplier,addHit,stunned)
    }
    damage*=multiplier
    world.battle={x:target.x,z:target.z}
    world.shots.push([item.id,target.id])
    if(ranged(item)){
      const delay=Math.ceil(Math.sqrt(square(item,target))/(spec.demolition?2.6:5))
      world.projectiles.push({id:target.id,x:target.x,z:target.z,owner:item.owner,source:item.id,damage,at:world.tick+delay,
        splash:!!spec.demolition})
    }else addHit(target,damage,item.owner,item.id)
  }
  for(const unit of stunned){
    unit.stunnedUntil=world.tick+11
    delete unit.windup
  }
  world.projectiles=world.projectiles.filter(shot=>{
    if(shot.at>world.tick)return true
    const victim=lookup.get(shot.id)
    if(victim&&square(shot,victim)<(shot.splash?25:12))addHit(victim,shot.damage,shot.owner,shot.source)
    if(shot.splash)world.grid.visit(shot,5,other=>{if(other!==victim)addHit(other,BLUEPRINT[other.kind]?25:12,shot.owner,shot.source)})
    return false
  })
  const kills=[]
  for(const [victim,hit] of hits){
    victim.hp=Math.max(0,victim.hp-hit.damage)
    if(victim.owner){
      const intel=world.teams[victim.owner-1].intel??={}
      intel.lastEnemy=hit.owner
      intel.hitAt=world.tick
      if(BLUEPRINT[victim.kind]){
        const alarm={id:victim.id,kind:victim.kind,x:victim.x,z:victim.z,hp:victim.hp,
          owner:hit.owner,source:hit.source,at:world.tick}
        intel.alarm=alarm
        if(BLUEPRINT[victim.kind].root&&!victim.left)intel.core=alarm
        if(!victim.hp)intel.razedAt=world.tick
      }else{
        intel.fightAt=world.tick
        if(!victim.hp)intel.lossAt=world.tick
      }
      const attacker=world.teams[hit.owner-1].intel??={}
      attacker.fightAt=world.tick
      if(!victim.hp)attacker.winAt=world.tick
    }
    if(victim.hp)continue
    if(!victim.owner)continue
    const loser=world.teams[victim.owner-1],winner=world.teams[hit.owner-1]
    if(BLUEPRINT[victim.kind]){
      world.dirty=true
      world.stats.razed++
      world.record(loser,TITLES[victim.kind]+' 被 '+winner.name+' 摧毁')
      world.record(winner,'摧毁 '+loser.name+' 的'+TITLES[victim.kind])
    }else{
      world.stats.kills++
      winner.kills++
      kills.push(victim)
      award(winner,'kill')
      winner.round.siegeUntil=world.tick+BOUNTIES.kill.duration+1
      if(victim.kind==='beast'){
        loser.beast.fallen=true
        chronicle(world,winner.name+' 斩杀了 '+loser.name+' 的撼岳兽')
        world.record(loser,'撼岳兽战死，本局无法再次培养')
      }else loser.population=Math.max(0,loser.population-1)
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
