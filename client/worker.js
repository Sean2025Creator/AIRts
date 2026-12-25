import {World} from '../sim/world.js'
import {newEra} from '../sim/dynasty.js'
import {standings} from '../sim/standings.js'
import botRules from '../sdk/strategy.json' with {type:'json'}
import {statistics,snapshot,changes} from '../sim/network.js'
import {remaining} from '../sim/domain.js'
import {program,selectPlan} from '../sim/execute.js'
import {publish,Strategies} from '../sim/program.js'
import {validateSpawnPreference} from '../sim/players.js'
import {FLAGS,STEP} from '../common.js'

const strategies=new Strategies()
const botProgram=program({kind:'rules',code:JSON.stringify(botRules)})

function loadWorld(data){
  if(data){
    data.teams[0].lastSeenAt=Date.now()
    return new World(data,botProgram)
  }
  const match=new World()
  match.join({name:'我的势力',flag:FLAGS[0].name})
  const populated=new World(match.serialize(),botProgram)
  populated.scatterOre()
  return populated
}

let world,previous,revision,selected=1,paused=false,timer,deadline
let pending=false,missed=false,warming=false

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
  postMessage({type:'frame',paused,needsStrategy:!owner.program,full,roster,focus,stats,capacity:full?current.capacity:0,
    add,remove,update,land,shots,positions,tick:world.tick},[positions.buffer])
  previous=current
  revision=world.revision
  pending=true
  missed=false
}

function schedule(){
  clearTimeout(timer)
  if(paused||warming)return
  deadline=Math.max(performance.now(),deadline+STEP)
  timer=setTimeout(()=>{
    const era=world.era.number
    world.teams[0].lastSeenAt=Date.now()
    world.step(strategies)
    if(world.era.number!==era)begin(world)
    else{
      frame()
      if(world.tick%20===0)save()
      schedule()
    }
  },Math.max(0,deadline-performance.now()))
}

function begin(match,stopped=false){
  world=match
  selected=1
  previous=null
  paused=stopped||!world.teams[0].program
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
  const next=program(input)
  if(message.type==='preview'){
    const plan=selectPlan(next,owner,world.tick,world)
    const name=Object.keys(JSON.parse(next.code).plans)[next.plans.indexOf(plan)]
    postMessage({type:'feedback',text:'命中计划 '+name+' · '+JSON.stringify(plan)})
    return
  }
  const first=!owner.program
  publish(owner,next,rollback)
  if(first){
    paused=false
    deadline=performance.now()
    schedule()
  }
  frame(true)
  save()
  postMessage({type:'feedback',published:true,text:(rollback?'已回滚':owner.eliminated?'下局生效':'策略已生效')+' · v'+owner.version})
}

self.onmessage=({data:message})=>{
  const {type}=message
  if(type==='init'){
    warming=!!message.warmup
    try{
      const state=message.data&&JSON.parse(message.data)
      if(state&&(state.format!==4||state.world?.teams?.length!==15||state.world.teams[0].bot))throw Error('存档版本不匹配')
      begin(loadWorld(state?.world),!!state?.paused)
    }catch(error){
      if(!message.data)throw error
      postMessage({type:'badSave',text:error.message})
    }
    return
  }
  if(!world)return
  if(type==='start'&&warming){
    warming=false
    deadline=performance.now()
    schedule()
  }else if(type==='ready'){
    pending=false
    if(missed)frame()
  }else if(type==='save')save()
  else if(type==='pause'&&world.teams[0].program){
    paused=!paused
    deadline=performance.now()
    schedule()
    frame(true)
    save()
  }else if(type==='restart'&&world.teams[0].program){
    newEra(world)
    begin(loadWorld(world.serialize()))
  }
  else if(type==='select'){
    if(!Number.isInteger(message.id)||message.id<0||message.id>world.teams.length)return
    selected=message.id
    frame(true)
  }else if(type==='standings')postMessage({type,...standings(world,world.teams[0])})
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
