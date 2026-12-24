import {STEP,STATS} from '../common.js'

const first='霁岚霜暮星烬云镜雾鹤霞隐澜曦苍琉烟墨雪绯碧玄紫瑶锦寒曜流凝栖听溯鸣疏沉浮漱踏凌照逐拾揽映望拂归飞悬摇惊巡落晴眠沧断焰虹绮璇幽璃栎澄吟'
const last='岫阙川屿汀渊渡丘砚岬洲峰原翎弦影砂羽野灯渚泉涧谷浦庭湾珀岭溪帆璧岑潮礁穹枫杉桐棠槐澈舟桥河砾岩崖笙汐宵霄岸扉槊棘'
const palette=['#ee966b','#65bcf1','#89ce80','#d6a1fa','#f4cd65','#4cd4c3','#f785a9']
export const second=1000/STEP
export const noticeTime=30*second,loyaltyTime=180*second,coreDelay=120*second,treatyTime=300*second

export function nationName(random,used){
  const count=first.length*last.length
  const start=Math.floor(random()*count)
  for(let index=0;;index++){
    const slot=(start+index)%count
    let name=first[Math.floor(slot/last.length)]+last[slot%last.length]
    for(let extra=Math.floor(index/count);extra>0;extra=Math.floor((extra-1)/first.length))
      name=first[(extra-1)%first.length]+name
    if(!used.has(name))return name
  }
}

export function country(world,id){return world.era.nations[id-1]}
export function active(world){return world.era.nations.filter(nation=>!nation.fallen)}
export function members(world,id){return world.teams.filter(team=>team.nation===id&&!team.eliminated)}
export function friendly(world,owner,target){
  if(owner===target)return true
  const home=world.teams[owner-1]?.nation,other=world.teams[target-1]?.nation
  return !!home&&(home===other||country(world,home)?.allies.includes(other))
}
export function chronicle(world,message){
  const {events,start}=world.era
  events.unshift({at:world.tick-start,message})
  if(events.length>80)events.pop()
  world.revision++
}
export function found(world,team){
  const {nations}=world.era
  const id=nations.length+1
  const name=nationName(world.random,new Set(nations.map(nation=>nation.name)))
  const color=palette[id-1]??'hsl('+Math.round(id*137.51%360)+', 66%, 67%)'
  const nation={id,name,color,allies:[],founder:team.id}
  nations.push(nation)
  chronicle(world,team.name+' 建立了'+name+'国')
  return nation
}
export function weakest(world,nations,preferHumans=false){
  const groups=nations.map(nation=>{
    const group=members(world,nation.id)
    const humans=preferHumans?group.filter(team=>!team.bot).length:0
    return {nation,humans,count:group.length,strength:group.reduce((sum,team)=>sum+(team.linked??0)+team.units.length,0)}
  })
  return groups.sort((left,right)=>left.humans-right.humans||left.count-right.count||left.strength-right.strength)[0].nation
}
export function arrival(world,team){
  const nations=active(world)
  const count=world.teams.filter(other=>other!==team&&!other.eliminated&&other.nation).length
  if(nations.length<2||
    (nations.length===2&&world.era.nations.length===2&&count>=4))return null
  return weakest(world,nations,!team.bot)
}
export function enlist(world,team,nation){
  if(team.nation&&team.nation!==nation.id)team.round.changed=true
  team.nation=nation.id
  team.round.since=world.tick
  team.round.served??=[]
  if(!team.round.served.includes(nation.id))team.round.served.push(nation.id)
  delete team.bid
  delete team.support
  delete team.vote
  if(active(world).length>1){
    world.era.contested=true
    if(world.era.leader){
      world.era.leader=0
      delete world.era.since
      chronicle(world,'天下再起纷争，统一中断')
    }
  }
  world.revision++
}
export function restoreNations(world){
  const {era}=world
  if(era.nations)return
  Object.assign(era,{nations:[],events:[],leader:0})
  delete era.restart
  delete era.since
  for(const team of world.teams){
    if(team.eliminated){
      if(team.round.entered&&!team.inactive){
        team.round.kills+=team.kills
        team.kills=0
        team.round.entered=false
        team.waiting=world.tick
      }
      continue
    }
    enlist(world,team,arrival(world,team)??found(world,team))
    team.round.since=era.start
  }
}
export function cores(world,id,safe=false){
  const result=[]
  for(const team of members(world,id)){
    for(const item of team.buildings){
      if(!['hq','town'].includes(item.kind)||item.camp||item.left||!item.hp||!item.connected||item.coreAt>world.tick)continue
      let attacked=false
      if(safe)world.grid.visit(item,55,other=>{
        if(STATS[other.kind]?.damage&&!friendly(world,team.id,other.owner))attacked=true
      },team.id)
      if(!attacked)result.push(item)
    }
  }
  return result
}
export function canFound(world,team){
  return !team.eliminated&&!team.exileUntil&&team.shieldUntil<=world.tick&&team.linked>=30&&
    team.buildings.some(item=>item.kind==='town'&&!item.left&&item.connected&&!(item.coreAt>world.tick))
}
export function contenders(world){
  const humans=world.teams.filter(team=>!team.bot&&!team.eliminated)
  return humans.length>=2?humans:world.teams.filter(team=>!team.eliminated)
}
export function sides(world,group=contenders(world)){
  return Array.from(new Set(group.map(team=>country(world,team.nation))))
}
export function hasOpponents(nations,proposer,partner){
  return nations.some(home=>nations.some(other=>home.id<other.id&&!home.allies.includes(other.id)&&
    !(home===proposer&&other===partner||home===partner&&other===proposer)))
}
export function setAlliance(world,home,other,allied){
  for(const [nation,partner] of [[home,other],[other,home]]){
    nation.treaties??={}
    if(allied){
      nation.allies.push(partner.id)
      nation.treaties[partner.id]=world.tick+treatyTime
    }else{
      nation.allies=nation.allies.filter(id=>id!==partner.id)
      delete nation.treaties[partner.id]
    }
  }
  chronicle(world,home.name+'与'+other.name+(allied?'缔结五分钟盟约':'解除盟约'))
}

function splitNation(world,nation,group){
  const leader=nation.king||nation.founder
  const strength=team=>(team.linked??0)+team.units.length
  group.sort((left,right)=>Number(right.id===leader)-Number(left.id===leader)||
    strength(right)-strength(left)||left.id-right.id)
  const others=active(world).filter(other=>other!==nation&&!nation.allies.includes(other.id))
  const rival=others.length?weakest(world,others):found(world,group[1])
  for(const [index,team] of group.entries()){
    if(index%2)enlist(world,team,rival)
  }
  for(const team of members(world,nation.id)){
    if(team.support&&world.teams[team.support-1]?.nation!==team.nation)delete team.support
  }
  chronicle(world,'多人同国，重新分为'+nation.name+'和'+rival.name+'两国')
  world.dirty=true
}
export function fallNations(world){
  for(const nation of active(world)){
    if(members(world,nation.id).length)continue
    nation.fallen=true
    nation.allies=[]
    delete nation.treaties
    delete nation.king
    for(const other of active(world)){
      other.allies=other.allies.filter(id=>id!==nation.id)
      if(other.treaties)delete other.treaties[nation.id]
    }
    for(const team of world.teams){
      if(team.nation===nation.id)delete team.revive
      if(team.vote?.target===nation.id)delete team.vote
    }
    chronicle(world,nation.name+'国覆灭')
  }
  const group=contenders(world)
  if(group.length<2)return
  const nations=sides(world,group)
  if(nations.length===1)splitNation(world,nations[0],group)
  else if(nations.length>1&&!hasOpponents(nations))setAlliance(world,nations[0],nations[1],false)
}
export function threatenedAlly(world,team){
  for(const ally of members(world,team.nation)){
    if(ally===team)continue
    for(const item of ally.buildings){
      if(item.left||!['hq','town'].includes(item.kind))continue
      let threat=false
      world.grid.visit(item,42,other=>{
        if(STATS[other.kind]?.damage&&!friendly(world,team.id,other.owner))threat=true
      },ally.id)
      if(threat)return item
    }
  }
}
