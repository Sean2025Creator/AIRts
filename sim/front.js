import {CYCLE,STEP,STATS,square} from '../common.js'
import {adjacent,centers,terrain,tile,walk} from '../atlas.js'

const second=1000/STEP
const capture=10*second
const radius=18

function position(world,name,x,z){
  const target={x,z}
  const occupied=new Set([...world.mines,...world.buildings].map(tile))
  const options=centers.filter((point,index)=>walk[index]&&adjacent[index].length>=6&&
    terrain[index]!=='bridge'&&!occupied.has(index)&&square(point,target)<80**2)
  options.sort((first,last)=>square(first,target)-square(last,target))
  const point=options.find(site=>world.teams.every(team=>team.eliminated||square(site,team.spawn)>48**2))??options[0]
  return {...point,name,owner:0,challenger:0,progress:0,contested:false}
}

export function resetFront(world){
  world.wear={}
  world.harvested=new Set()
  world.front={points:[
    position(world,'西仓',390,370),position(world,'东仓',634,370)
  ]}
}

export function advanceFront(world){
  const {front,tick}=world
  const teams=world.teams.filter(team=>!team.eliminated&&team.shieldUntil<=tick)
  for(const point of front.points){
    const present=new Set()
    world.grid.visit(point,radius,item=>{
      if(item.hp&&STATS[item.kind]?.damage&&teams.includes(world.teams[item.owner-1]))present.add(item.owner)
    })
    point.contested=present.size>1
    if(!present.has(point.owner))point.owner=0
    const challenger=present.size&&!point.contested&&!point.owner?present.values().next().value:0
    if(!challenger||challenger!==point.challenger)point.progress=0
    point.challenger=challenger
    if(challenger&&++point.progress>=capture){
      point.owner=challenger
      point.challenger=point.progress=0
      world.record(world.teams[challenger-1],'占领'+point.name)
    }
    if(point.owner&&!point.contested&&(tick+1)%CYCLE===0){
      const team=world.teams[point.owner-1]
      team.round.points=(team.round.points??0)+1
    }
  }
}

export function frontView(world){
  return {points:world.front.points,radius,capture}
}
