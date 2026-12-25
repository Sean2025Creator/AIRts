import {square,BLUEPRINT,MARCH_MULTIPLIER} from '../common.js'
import {columns} from '../land.js'
import {tile,centers,nearby,walk,adjacent,size,terrain,occupied,spawnRadius} from '../atlas.js'

const homeSpacing=72
const sites=centers.filter((point,index)=>{
  if(!walk[index]||terrain[index]==='bridge'||adjacent[index].length<8)return false
  const tiles=nearby(point,26)
  return tiles.length>=32&&tiles.filter(key=>terrain[key]==='forest').length>=4&&
    tiles.filter(key=>['plain','fertile'].includes(terrain[key])).length>=10&&tiles.filter(key=>terrain[key]==='hill').length>=3
})
export function randomHome(world,preference){
  const target=centers[preference]
  const pending=target?[]:world.teams.filter(team=>team.waiting!=null&&team.spawnPreference!=null)
    .map(team=>centers[team.spawnPreference])
  const start=Math.floor(world.random()*sites.length)
  const {owner,claims}=world.domain
  const active=world.teams.filter(team=>!team.eliminated)
  const minerals=new Set(world.mines.map(tile))
  const busy=new Set(world.buildings.map(tile))
  let best=null,bestScore=Infinity
  for(let index=0;index<sites.length;index++){
    const home=sites[(start+index)%sites.length]
    let score
    if(target){
      const distance=square(home,target)
      score=distance<=spawnRadius**2?world.random():distance
    }else score=pending.some(point=>square(home,point)<(homeSpacing+spawnRadius)**2)?1e7:0
    if(score>=bestScore)continue
    if(owner[tile(home)]||claims[tile(home)]||minerals.has(tile(home)))continue
    if(active.some(team=>square(home,team.spawn)<homeSpacing**2))continue
    if(world.front.points.some(point=>square(home,point)<48**2))continue
    let danger=false
    world.grid.visit(home,55,item=>{if(item.owner)danger=true})
    if(danger||nearby(home,30).some(key=>owner[key]||claims[key]||busy.has(key)))continue
    const options=nearby(home,18).filter(key=>walk[key]&&terrain[key]!=='bridge'&&square(centers[key],home)>81)
    if(!options.length)continue
    best={home:{...home},options}
    bestScore=score
    if(!target&&!score)break
  }
  if(!best)return null
  const {home,options}=best
  if(options.some(key=>minerals.has(key)))return {home}
  return {home,mine:centers[options[Math.floor(world.random()*options.length)]]}
}
export const onLand=occupied
export class Routes {
  cache=new Map()
  blocks=new Map()
  gateOwners=new Set()
  reset(buildings){
    const walls=buildings.filter(item=>!item.left&&BLUEPRINT[item.kind].barrier)
    const gates=walls.filter(item=>item.kind==='gate')
    const signature=walls.map(item=>item.kind==='gate'?item.id+'@'+item.owner:item.id).join(',')
    if(signature===this.signature)return
    this.signature=signature
    this.blocks=new Map(walls.map(item=>[tile(item),item]))
    this.gateOwners=new Set(gates.map(item=>item.owner))
    this.cache.clear()
  }
  blocked(index,owner){
    const wall=this.blocks.get(index)
    if(!walk[index]||!wall)return !walk[index]
    return wall.kind!=='gate'||wall.owner!==owner
  }
  canStep(first,last,owner){
    if(first===last)return true
    if(this.blocked(last,owner))return false
    const delta=last-first
    if(Math.abs(delta)===columns||Math.abs(delta)===1)return true
    const side=Math.sign(delta)
    return !this.blocked(first+side*columns,owner)&&!this.blocked(last-side*columns,owner)
  }
  field(goal,owner,origin){
    const target=tile(goal)
    if(!walk[target])return null
    if(!this.gateOwners.has(owner))owner=0
    const cacheKey=owner*size+target
    let route=this.cache.get(cacheKey)
    if(!route){
      if(this.cache.size>=384)this.cache.delete(this.cache.keys().next().value)
      route={next:new Uint16Array(size),queue:new Uint16Array(size),head:0,tail:1}
      route.next[target]=target
      route.queue[0]=target
      this.cache.set(cacheKey,route)
    }
    const {next,queue}=route
    if(!queue||next[origin])return next
    while(route.head<route.tail&&!next[origin]){
      const current=queue[route.head++]
      for(const neighbor of adjacent[current]){
        if(next[neighbor]||!this.canStep(current,neighbor,owner))continue
        next[neighbor]=current
        queue[route.tail++]=neighbor
      }
    }
    if(route.head===route.tail)route.queue=null
    return next
  }
  move(unit,goal,speed,marchBoost=1){
    if(unit.kind!=='worker'&&square(unit,goal)>32**2)speed*=MARCH_MULTIPLIER*marchBoost
    const origin=tile(unit),target=tile(goal)
    let destination=goal
    if(origin!==target){
      let next=this.field(goal,unit.owner,origin)?.[origin]
      if(!next&&this.gateOwners.has(unit.owner))next=this.field(goal,0,origin)?.[origin]
      if(!next)next=[...adjacent[origin]].sort((first,last)=>square(centers[first],goal)-square(centers[last],goal))[0]
      if(!next)return
      if(next!==target)destination=centers[next]
    }
    const east=destination.x-unit.x,south=destination.z-unit.z
    const length=Math.hypot(east,south)
    if(length<.01)return
    const ratio=Math.min(1,speed/length)
    const point={x:unit.x+east*ratio,z:unit.z+south*ratio}
    if(this.canStep(origin,tile(point),unit.owner))Object.assign(unit,point)
  }
}
export class Grid {
  cells=[]
  active=[]
  clear(){
    for(const list of this.active)list.length=0
    this.active.length=0
  }
  add(unit){
    const key=(Math.floor(unit.z/16)<<7)+Math.floor(unit.x/16)
    const list=this.cells[key]??=[]
    if(!list.length){
      this.active.push(list)
      list.owner=unit.owner
    }else if(list.owner!==unit.owner)list.owner=-1
    list.push(unit)
  }
  changeOwner(unit){
    const list=this.cells[(Math.floor(unit.z/16)<<7)+Math.floor(unit.x/16)]
    if(list)list.owner=-1
  }
  visit(point,radius,accept,excludeOwner){
    const west=Math.floor((point.x-radius)/16),east=Math.floor((point.x+radius)/16)
    const north=Math.floor((point.z-radius)/16),south=Math.floor((point.z+radius)/16)
    const limit=radius*radius
    for(let row=north;row<=south;row++)for(let column=west;column<=east;column++){
      const list=this.cells[(row<<7)+column]
      if(!list?.length||list.owner===excludeOwner)continue
      for(let index=0;index<list.length;index++){
        const unit=list[index]
        if(unit.owner===excludeOwner)continue
        const horizontal=point.x-unit.x
        if(horizontal>radius||horizontal< -radius)continue
        const vertical=point.z-unit.z
        const range=horizontal*horizontal+vertical*vertical
        if(range<=limit)accept(unit,range)
      }
    }
  }
}
