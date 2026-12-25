import {BLUEPRINT,STATS,square} from '../common.js'
import {occupied} from '../atlas.js'
import {alarmOf,eligible,enemyOf,homeOf,nearbyThreats} from './intelligence.js'

function closest(items,point,accept){
  let best,score=Infinity
  for(const item of items){
    if(!accept(item))continue
    const distance=square(item,point)
    if(distance<score){best=item;score=distance}
  }
  return best
}

export function targetPoint(world,team,to,enemy,home=homeOf(team)){
  if(typeof to==='object')return to
  if(typeof to==='number'){
    const item=world.byId.get(to)
    if(item?.hp&&(!item.owner||item.owner===team.id||eligible(world.teams[item.owner-1],team,world.tick)))return item
    return
  }
  switch(to){
    case 'home':case 'support':return home
    case 'west':case 'east':return world.front.points[to==='west'?0:1]
    case 'threat':return nearbyThreats(world,team,home).closest
    case 'alarm':return alarmOf(team,world.tick)
    case 'source':{
      const attacker=world.byId.get(alarmOf(team,world.tick)?.source)
      if(attacker?.hp&&eligible(world.teams[attacker.owner-1],team,world.tick))return attacker
      return
    }
    case 'enemy':return enemy&&homeOf(enemy)
    case 'abandoned':return closest(world.buildings,home,item=>item.abandoned&&item.hp&&
      (!item.owner||eligible(world.teams[item.owner-1],team,world.tick)))
    case 'damaged':{
      const alarm=world.byId.get(alarmOf(team,world.tick)?.id)
      const damaged=item=>item.owner===team.id&&!item.left&&item.hp&&item.hp<BLUEPRINT[item.kind].hp
      if(alarm&&damaged(alarm))return alarm
      return closest(team.buildings,home,damaged)
    }
  }
  const own=to.startsWith('own.'),side=own?team:enemy
  if(!side)return
  const kind=to.slice(own?4:6)
  return closest(STATS[kind]?side.units:side.buildings,home,item=>item.kind===kind&&item.hp)
}

function directive(world,team,group,point){
  if(!point||!occupied(point))return
  const mode=group.mode
  let target=point.id&&world.byId.get(point.id)
  if(mode==='capture'){
    if(!target?.abandoned||target.owner===team.id)return
  }else if(mode==='repair'){
    if(!target||target.owner!==team.id||target.left||!BLUEPRINT[target.kind]||
      target.hp>=BLUEPRINT[target.kind].hp)return
  }else if(mode==='defend'){
    const source=world.byId.get(alarmOf(team,world.tick)?.source)
    target=source?.hp&&eligible(world.teams[source.owner-1],team,world.tick)&&square(point,source)<=32**2?
      source:nearbyThreats(world,team,point,32).closest
  }else if(mode==='hold'||mode==='move'||!target?.owner||target.owner===team.id)target=null
  return {x:point.x,z:point.z,mode,target:target?.id}
}

export function dispatch(world,team,plan,home){
  const orders=new Map()
  let byKind
  if(plan.retreatHp){
    const retreat={mode:'move',x:home.x,z:home.z}
    for(const unit of team.units){
      if(unit.kind!=='worker'&&unit.task!==3&&unit.hp*100<STATS[unit.kind].hp*plan.retreatHp)orders.set(unit.id,retreat)
    }
  }
  for(const group of plan.groups??[]){
    if(group.to===undefined){
      if(occupied(group))for(const id of group.ids)orders.set(id,group)
      continue
    }
    const engineering=group.mode==='repair'||group.mode==='capture'
    const kind=engineering?'engineer':group.kinds?.length===1?group.kinds[0]:null
    let pool=team.units
    if(kind&&plan.groups.length>1){
      if(!byKind){
        byKind=Object.create(null)
        for(const unit of team.units)(byKind[unit.kind]??=[]).push(unit)
      }
      pool=byKind[kind]
      if(!pool)continue
    }
    const enemy=typeof group.to==='string'&&group.to.startsWith('enemy')?
      enemyOf(world,team,group.enemy??plan.attack??plan.focus):undefined
    const point=targetPoint(world,team,group.to,enemy,home)
    const order=directive(world,team,group,point)
    if(!order)continue
    const candidates=[]
    for(const unit of pool){
      if(unit.task===3||unit.kind==='worker'||orders.has(unit.id))continue
      if(engineering&&unit.kind!=='engineer'||group.kinds&&!group.kinds.includes(unit.kind))continue
      if(group.members&&!group.members.has(unit.id))continue
      if(group.belowHp!=null&&unit.hp*100>=STATS[unit.kind].hp*group.belowHp)continue
      candidates.push(unit)
    }
    const count=Math.min(group.count??Infinity,Math.ceil(candidates.length*(group.percent??100)/100))
    if(!count)continue
    if(count<candidates.length)candidates.sort((first,last)=>square(first,point)-square(last,point))
    for(let index=0;index<count;index++)orders.set(candidates[index].id,order)
  }
  return orders
}
