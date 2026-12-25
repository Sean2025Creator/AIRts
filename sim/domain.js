import {BLUEPRINT,STATS,HARVEST_LIMIT,HARVEST_STAGES as stages,square} from '../common.js'
import {tile,size,terrain,centers,walk,adjacent,nearby,yieldTable} from '../atlas.js'

export const harvestStage=HARVEST_LIMIT/stages
export const remaining=(world,key)=>Math.max(0,stages-Math.floor((world.wear[key]??0)/harvestStage))
const neighborhoods=new Map()
export function around(point,radius){
  const key=tile(point)
  if(centers[key]?.x!==point.x||centers[key].z!==point.z)return nearby(point,radius)
  const index=key+radius*size
  let result=neighborhoods.get(index)
  if(!result){
    result=nearby(point,radius)
    neighborhoods.set(index,result)
  }
  return result
}

function power(team){
  const nodes=team.buildings.filter(item=>!item.left&&(BLUEPRINT[item.kind].power||BLUEPRINT[item.kind].reach))
  const pending=new Set(nodes)
  const grid={supply:0,demand:0,low:false,zones:[]}
  for(const first of pending){
    const group=[first]
    pending.delete(first)
    let supply=0,demand=0
    for(const node of group){
      const output=node.abandoned||node.recoverAt||node.kind==='watermill'&&!node.output?0:BLUEPRINT[node.kind].power??0
      if(output>0)supply+=output+(node.kind==='mill'&&terrain[tile(node)]==='hill'?6:0)
      else demand-=output
      for(const other of pending){
        if(other.connected!==node.connected||square(other,node)>24**2)continue
        const middle=tile({x:(other.x+node.x)/2,z:(other.z+node.z)/2})
        if(!team.domain.has(middle))continue
        pending.delete(other)
        group.push(other)
      }
    }
    const low=demand>supply
    for(const item of group){
      item.zone=grid.zones.length
      item.offline=low&&BLUEPRINT[item.kind].power<0
    }
    grid.zones.push({supply,demand,low})
    grid.supply+=supply
    grid.demand+=demand
    grid.low||=low
  }
  team.power=grid
}
export class Domain {
  owner=new Uint16Array(size)
  supplied=new Uint8Array(size)
  claims=new Uint16Array(size)
  score=new Float32Array(size)
  veins=new Set()
  used=new Set()
  sources=new WeakMap()
  version=0
  annex(loser,victor){
    const land=victor.annexed??=[]
    const before=land.length
    for(let key=0;key<size;key++){
      if(this.claims[key]===loser.id)land.push([key,Math.min(.94,this.score[key])])
    }
    return land.length-before
  }
  update(world){
    this.owner.fill(0)
    this.supplied.fill(0)
    this.used.clear()
    this.veins=new Set(world.mines.map(tile))
    for(const mine of world.mines){
      const ore=(mine.rich?16:4)*remaining(world,tile(mine))/stages
      if(mine.ore!==ore){
        mine.ore=ore
        world.revision++
      }
    }
    const score=this.score
    score.fill(0)
    this.recoverAt=Infinity
    for(const team of world.teams){
      if(!team.annexed)continue
      for(const [key,strength] of team.annexed){
        this.owner[key]=team.id
        score[key]=strength
      }
    }
    const pressure=new Map()
    for(const team of world.teams){
      team.domain=new Set()
      team.border=new Set()
      for(const item of team.buildings){
        const reach=BLUEPRINT[item.kind].reach
        if(!reach||item.left||item.abandoned)continue
        for(const key of around(item,reach)){
          const value=Math.fround(1-square(centers[key],item)/reach**2)
          if(value<=score[key])continue
          score[key]=value
          this.owner[key]=team.id
        }
      }
      for(const unit of team.units){
        if(!STATS[unit.kind].damage)continue
        const key=tile(unit)
        if(this.owner[key]===team.id)continue
        pressure.set(key,pressure.has(key)&&pressure.get(key)!==team.id?0:team.id)
      }
    }
    this.claims.set(this.owner)
    for(const team of world.teams){
      if(!team.annexed)continue
      let kept=0
      for(const cell of team.annexed){
        if(this.claims[cell[0]]===team.id)team.annexed[kept++]=cell
      }
      team.annexed.length=kept
    }
    for(const [key,owner] of pressure){
      if(owner&&score[key]<.95)this.owner[key]=owner
    }
    for(let key=0;key<size;key++){
      const id=this.owner[key]
      if(id)world.teams[id-1].domain.add(key)
    }
    const queue=[]
    for(const team of world.teams){
      for(const item of team.buildings){
        if(!item.left&&(BLUEPRINT[item.kind].root||item.kind==='camp')&&this.owner[tile(item)]===team.id){
          queue.push(tile(item))
          this.supplied[tile(item)]=1
        }
      }
    }
    for(const key of queue){
      const team=world.teams[this.owner[key]-1]
      for(const next of adjacent[key]){
        if(!this.claims[next]&&(!this.owner[next]||this.owner[next]===team.id))team.border.add(next)
        const owner=this.owner[next]
        if(!owner||this.claims[next]!==owner||this.supplied[next]||owner!==team.id)continue
        this.supplied[next]=1
        queue.push(next)
      }
    }
    for(const team of world.teams){
      for(const key of team.domain){
        if(!walk[key]&&around(centers[key],9).some(other=>this.connected(team,other)))this.supplied[key]=1
      }
      team.area=0
      team.linked=0
      for(const key of team.domain)if(this.claims[key]===team.id){
        team.area++
        if(this.supplied[key])team.linked++
      }
      for(const item of team.buildings){
        item.connected=this.connected(team,tile(item))
        if(item.left)continue
        if(item.connected){
          delete item.cutAt
          delete item.abandoned
        }else{
          item.cutAt??=world.tick
          if(world.tick-item.cutAt>=200)item.abandoned=true
        }
        item.offline=false
        if(item.recoverAt){
          if(item.recoverAt<=world.tick)delete item.recoverAt
          else this.recoverAt=Math.min(this.recoverAt,item.recoverAt)
        }
        if(BLUEPRINT[item.kind].resource||item.kind==='watermill'){
          item.depleted=false
          item.output=item.connected&&!item.recoverAt?this.yieldAt(world,team,item,true):0
        }
      }
      power(team)
    }
    world.routes.reset(world.buildings)
    this.version++
  }
  connected(team,key){return this.claims[key]===team.id&&this.owner[key]===team.id&&!!this.supplied[key]}
  controlled(team){
    let count=0
    for(const key of team.domain)if(walk[key]&&this.connected(team,key))count++
    return count
  }
  yieldAt(world,team,point,reserve=false){
    let total=0
    const keys=[]
    let depleted=false
    const take=(key,value)=>{
      const left=point.kind==='watermill'?stages:remaining(world,key)
      if(!left){
        depleted=true
        return
      }
      total+=value*left
      if(reserve){
        this.used.add(key)
        keys.push(key)
      }
    }
    if(point.kind==='depot'){
      for(const mine of world.mines){
        const key=tile(mine)
        if(!this.connected(team,key)||this.used.has(key)||square(point,mine)>16**2)continue
        take(key,mine.rich?16:4)
      }
    }else{
      const table=yieldTable[point.kind]
      if(!table)return 0
      for(const key of around(point,point.kind==='watermill'?9:17)){
        const value=table[terrain[key]]
        if(!value||!this.connected(team,key)||this.used.has(key)||this.veins.has(key))continue
        take(key,value)
        if(point.kind==='watermill')break
      }
    }
    if(reserve){
      this.sources.set(point,keys)
      point.depleted=depleted&&!total
    }
    return Math.ceil(total/stages)
  }
  legal(team,point){
    const key=tile(point)
    return this.connected(team,key)||(point.kind==='outpost'&&team.border.has(key))
  }
}
