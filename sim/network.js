import {PositionStream} from '../codec.js'
import {encodeFrame} from '../replication.js'
import {TYPES,BUILDINGS,STOCK} from '../common.js'
import {census} from './economy.js'
import {size} from '../atlas.js'
import {rules,scoreOf} from './standings.js'
import {frontView} from './front.js'
import {supplySchedule} from './supplies.js'
import {harvestStage,remaining} from './domain.js'

function flagsFor(item){
  return (item.left?1:0)|(item.queue?2:0)|(item.staffed?4:0)|(item.offline?8:0)|
    (item.task===6?16:0)|(item.connected===false?32:0)|(item.abandoned?64:0)|(item.depleted?128:0)|(item.recoverAt?256:0)
}

export function send(socket,type,payload={}){
  if(socket.readyState===1)socket.send(JSON.stringify({type,...payload}))
}

export function statistics(world,socket){
  const team=socket.own&&!socket.own.eliminated?socket.own:socket.selected
  return {type:'stats',tick:world.tick,totals:world.stats,players:world.teams.filter(team=>!team.eliminated).length,
    era:world.era.number,start:world.era.start,deadline:world.era.start+rules.eraLimit,leader:world.era.leader,entryClosed:world.entryClosed,
    leaderName:world.teams[world.era.leader-1]?.name,
    headline:world.era.events[0],beastOpen:!!world.era.beastOpen,
    conquests:world.era.events.filter(event=>event.conquest&&world.tick-world.era.start-event.at<30),
    victory:world.era.leader?world.era.since+rules.hold:0,
    previous:world.results[0]?{winner:world.results[0].winner,reason:world.results[0].reason}:null,
    count:world.entities.length-world.buildings.length,buildings:world.buildings.length,
    battle:world.battle??null,
    front:frontView(world),
    supply:supplySchedule(world),
    disaster:world.era.disaster??null,
    focus:team&&{id:team.id,spawn:team.spawn,ore:team.ore,food:team.food,power:team.power,
      life:team.life,shield:team.shieldUntil,maintenance:team.maintenance??0,beast:team.beast,
      stock:STOCK.map(key=>team[key]),flow:team.flow,population:{...census({...team}),total:team.population},
      hunger:team.hunger,starved:team.starved??0,debt:team.debt,area:team.area,linked:team.linked,score:scoreOf(team),
      points:team.round.points??0,defenseCost:team.defenseCost??0,
      details:team.buildings.map(item=>[item.id,item.output,item.zone,item.training]),
      harvested:team.harvested,farmers:team.units.filter(unit=>unit.task===6).length,
      troops:TYPES.map(kind=>team.units.filter(item=>item.kind===kind).length),
      structures:BUILDINGS.map(kind=>team.buildings.filter(item=>item.kind===kind).length),
      projects:team.buildings.filter(item=>item.left||item.queue).map(item=>[item.kind,item.left,item.queue]),
      mined:team.mined,kills:team.kills+team.round.kills,trained:team.trained,eliminated:team.eliminated,
      waiting:team.waiting??null,bounty:team.round.bounty??0,conquests:team.round.conquests??0,siegeUntil:team.round.siegeUntil??0,
      ...(team===socket.own&&{
        spawnPreference:team.spawnPreference,
        log:team.log.slice(0,4),runs:team.runs,failures:team.failures,
        lastTick:team.lastTick,kind:team.program?.kind,version:team.version,undo:team.versions.length>0,reason:team.last})}}
}

const snapshots=new WeakMap()

export function snapshot(world){
  const last=snapshots.get(world)
  if(last?.tick===world.tick)return last
  const available=last?.available??[]
  const capacity=Math.max(last?.capacity??128,Math.ceil(world.entities.length/128)*128)
  for(let slot=capacity-1;slot>=(last?.capacity??0);slot--)available.push(slot)
  if(last)for(const [id,entry] of last.map){
    if(!world.byId.get(id)?.hp)available.push(entry.slot)
  }
  const map=new Map(),coords=new Uint16Array(capacity*2)
  if(last)coords.set(last.coords)
  for(const item of world.entities){
    if(!item.hp)continue
    const slot=last?.map.get(item.id)?.slot??available.pop()
    map.set(item.id,{slot,owner:item.owner,kind:item.kind,hp:item.hp,flags:flagsFor(item)})
    coords[slot*2]=Math.round(item.x*32)
    coords[slot*2+1]=Math.round(item.z*32)
  }
  const {version,owner,supplied}=world.domain
  let land=last?.land
  if(!land||last.version!==version){
    land=new Int32Array(size)
    for(let key=0;key<size;key++)land[key]=supplied[key]?owner[key]:-owner[key]
  }
  const current={tick:world.tick,map,coords,available,capacity,land,version,deltas:new Map()}
  snapshots.set(world,current)
  return current
}

export function changes(current,previous){
  const key=previous?.tick??-1
  let delta=current.deltas.get(key)
  if(delta)return delta
  const add=[],remove=[],update=[],land=[]
  if(previous)for(const [id,entry] of previous.map){
    if(!current.map.has(id))remove.push(entry.slot)
  }
  for(const [id,{slot,owner,kind,hp,flags}] of current.map){
    const before=previous?.map.get(id)
    if(!before||before.owner!==owner)add.push([slot,id,owner,kind,hp,flags])
    else if(before.hp!==hp||before.flags!==flags)update.push(slot,hp,flags)
  }
  if(previous?.land!==current.land){
    for(let index=0;index<size;index++){
      const value=current.land[index]
      if(value!==(previous?.land[index]??0))land.push(index,value)
    }
  }
  delta={add,remove,update,land,streams:new Map()}
  current.deltas.set(key,delta)
  return delta
}

function positionsFor(current,delta,previous,older,sequence){
  const key=older?.tick??-1
  let encoded=delta.streams.get(key)
  if(!encoded){
    const writer=new PositionStream(current.capacity)
    if(previous){
      writer.last.set(previous.coords)
      writer.older.set(older.coords)
      writer.seq=sequence-1
    }
    const positions=writer.encode(current.coords,current.tick)
    const header=new DataView(positions)
    encoded={positions,header,snap:header.getUint32(8,true)===0xffffffff}
    delta.streams.set(key,encoded)
  }
  encoded.header.setUint32(4,sequence,true)
  if(!encoded.snap)encoded.header.setUint32(8,sequence-1,true)
  return encoded
}

export class Projection {
  epoch=0
  constructor(){
    this.reset()
  }
  get map(){return this.previous?.map}
  reset(){
    this.epoch++
    this.sequence=0
    this.previous=this.older=null
    this.revision=null
    this.lastStats=null
    this.lastRoster=null
    this.pendingShots=[]
  }
  frame(world,socket){
    const full=!this.previous
    for(const shot of world.shots)this.pendingShots.push(shot)
    if(!full&&!socket.refresh&&world.tick%2!==0)return
    const current=snapshot(world)
    const delta=changes(current,this.previous)
    const encoded=positionsFor(current,delta,this.previous,this.older,this.sequence++)
    const shots=[]
    for(const [from,to] of this.pendingShots){
      const source=current.map.get(from),target=current.map.get(to)
      if(source&&target)shots.push(source.slot,target.slot)
    }
    this.pendingShots.length=0
    const changed=full||this.revision!==world.revision
    const roster=changed&&{
      list:world.teams.filter(team=>!team.inactive).map(team=>[team.id,team.name,team.spawn.x,team.spawn.z,team.bot,team.flag,team.eliminated]),
      mines:world.mines.map(item=>[item.id,item.x,item.z,item.rich,item.ore]),
      yields:Object.keys(world.wear).filter(key=>world.wear[key]>=harvestStage).map(key=>[Number(key),remaining(world,key)])
    }
    const team=socket.selected
    const focus=(changed||socket.refresh)&&{id:team?.id??0,own:socket.own?.id??0,spawn:team?.spawn,
      life:team?.life,editable:!!team&&team===socket.own}
    const refresh=focus||Math.floor(world.tick/5)!==Math.floor(this.lastStats.tick/5)
    const stats=refresh?JSON.parse(JSON.stringify(statistics(world,socket))):null
    socket.send(encodeFrame({epoch:this.epoch,full,roster,previousRoster:this.lastRoster,focus,previous:this.lastStats,
      stats,...delta,shots,positions:encoded.positions}))
    if(roster)this.lastRoster=roster
    if(stats)this.lastStats=stats
    this.older=encoded.snap?current:this.previous
    this.previous=current
    this.revision=world.revision
    socket.refresh=false
  }
}
