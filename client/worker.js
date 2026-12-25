import {Match} from '../sim/match.js'
import {statistics,snapshot,changes} from '../sim/network.js'
import {remaining} from '../sim/domain.js'
import {program,selectPlan} from '../sim/execute.js'
import {publish} from '../sim/program.js'
import {validateSpawnPreference} from '../sim/players.js'
import {STEP} from '../common.js'

let world,previous,revision,selected=1,paused=false,timer,deadline
let pending=false,missed=false
const destroyed=[]

function save(){
  postMessage({type:'save',data:JSON.stringify({format:4,paused,world:world.serialize()})})
}

function frame(force=false){
  if(pending&&!force){
    missed=true
    return
  }
  const current=snapshot(world)
  const {add,remove,update,land}=changes(current,previous)
  const owner=world.teams[0],team=world.teams[selected-1]
  const full=!previous
  const changed=full||revision!==world.revision
  const roster=changed&&{
    list:world.teams.map(entry=>[entry.id,entry.name,entry.spawn.x,entry.spawn.z,entry.bot,entry.flag,entry.eliminated]),
    mines:world.mines.map(mine=>[mine.id,mine.x,mine.z,mine.rich,mine.ore]),
    yields:Object.keys(world.wear).map(Number).map(key=>[key,remaining(world,key)])
  }
  const focus=(changed||force)&&{id:selected,own:owner.id,spawn:team?.spawn,life:team?.life,editable:team===owner}
  const stats=statistics(world,{own:team===owner?owner:null,selected:team})
  const shots=[]
  for(const [from,to] of world.shots){
    const source=current.map.get(from),target=current.map.get(to)
    if(source&&target)shots.push(source.slot,target.slot)
  }
  const positions=current.coords.slice()
  postMessage({type:'frame',paused,full,roster,focus,stats,capacity:full?current.capacity:0,
    add,remove,update,land,shots,destroyed,positions,tick:world.tick},[positions.buffer])
  destroyed.length=0
  previous=current
  revision=world.revision
  pending=true
  missed=false
}

function schedule(){
  clearTimeout(timer)
  if(paused)return
  deadline=Math.max(performance.now(),deadline+STEP)
  timer=setTimeout(()=>{
    if(world.step())begin(new Match({},world))
    else{
      frame()
      if(world.tick%20===0)save()
      schedule()
    }
  },Math.max(0,deadline-performance.now()))
}

function begin(match,stopped=false){
  world=match
  destroyed.length=0
  world.onBuildingDestroyed=({id,kind,owner,x,z,staffed})=>destroyed.push({id,kind,owner,x,z,staffed})
  selected=1
  previous=null
  paused=stopped
  frame(true)
  save()
  deadline=performance.now()
  schedule()
}

function strategy(message){
  const owner=world.teams[0],rollback=message.type==='undo'
  if(message.id!==owner.id)throw Error('请先选择我的部队')
  const input=rollback?owner.versions.at(-1):message
  if(!input)throw Error('尚无可回滚版本')
  const next=program(input,true)
  if(message.type==='preview'){
    const plan=selectPlan(next,owner,world.tick)
    const name=Object.keys(JSON.parse(next.code).plans)[next.plans.indexOf(plan)]
    postMessage({type:'feedback',text:'命中计划 '+name+' · '+JSON.stringify(plan)})
    return
  }
  publish(owner,next,rollback)
  frame(true)
  save()
  postMessage({type:'feedback',published:true,text:(rollback?'已回滚':owner.eliminated?'下局生效':'策略已生效')+' · v'+owner.version})
}

self.onmessage=({data:message})=>{
  const {type}=message
  if(type==='init'){
    try{
      const state=message.data&&JSON.parse(message.data)
      if(state&&(state.format!==4||state.world?.teams?.length!==15))throw Error('存档版本不匹配')
      begin(new Match(state?.world),!!state?.paused)
    }catch(error){
      if(!message.data)throw error
      postMessage({type:'badSave',text:error.message})
    }
    return
  }
  if(!world)return
  if(type==='ready'){
    pending=false
    if(missed)frame()
  }else if(type==='save')save()
  else if(type==='pause'){
    paused=!paused
    deadline=performance.now()
    schedule()
    frame(true)
    save()
  }else if(type==='restart')begin(new Match({},world))
  else if(type==='select'){
    if(!Number.isInteger(message.id)||message.id<0||message.id>world.teams.length)return
    selected=message.id
    frame(true)
  }else if(type==='standings')postMessage({type,...world.rankings()})
  else if(type==='setSpawnPreference'){
    try{
      const spawnPreference=validateSpawnPreference(message.spawnPreference)
      world.teams[0].spawnPreference=spawnPreference
      postMessage({type:'spawnPreference',spawnPreference})
      frame(true)
      save()
    }catch(error){postMessage({type:'spawnPreference',error:error.message})}
  }else if(['preview','publish','undo'].includes(type)){
    try{strategy(message)}
    catch(error){postMessage({type:'feedback',text:error.message})}
  }
}
