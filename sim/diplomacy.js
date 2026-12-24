import {active,canFound,chronicle,contenders,cores,country,enlist,fallNations,found,hasOpponents,loyaltyTime,members,noticeTime,second,setAlliance,sides} from './nations.js'
import {deploy,surrender} from './dynasty.js'

function majority(group,choice){
  const counts=new Map()
  for(const team of group){
    const key=choice(team)
    if(!key)continue
    const votes=(counts.get(key)??0)+1
    if(votes>group.length/2)return key
    counts.set(key,votes)
  }
}

function council(world,nation){
  const group=members(world,nation.id)
  const king=majority(group,team=>team.support)
  const sovereign=group.find(team=>team.id===king&&team.support===king)
  const crowned=sovereign&&(king===nation.king||canFound(world,sovereign))?king:0
  if((nation.king??0)!==crowned){
    nation.king=crowned
    chronicle(world,nation.name+'国'+(crowned?'拥立'+sovereign.name+'为王':'王位空悬'))
  }
  return group
}

function mandate(group,action,target){
  return majority(group,team=>team.vote?.action===action&&team.vote.target===target)
}
function treaty(world,home,other,action){
  const group=council(world,home),foreign=council(world,other)
  if(!mandate(group,action,other.id))return
  if(action!=='break'&&!mandate(foreign,action,home.id))return
  for(const team of [...group,...foreign]){
    if(team.vote?.target===(team.nation===home.id?other.id:home.id))delete team.vote
  }
  if(action==='merge'){
    const [larger,smaller]=group.length>foreign.length||group.length===foreign.length&&home.id<other.id?
      [home,other]:[other,home]
    for(const team of world.teams){
      if(team.nation===smaller.id&&!team.inactive){
        enlist(world,team,larger)
        team.loyalUntil=world.tick+loyaltyTime
      }
    }
    chronicle(world,smaller.name+'国并入'+larger.name+'国')
    fallNations(world)
    council(world,larger)
    world.dirty=true
    return
  }
  setAlliance(world,home,other,action==='ally')
}

const keepRivals='必须保留至少两个敌对国家'
function allowed(world,team,action,other){
  const home=country(world,team.nation)
  const group=contenders(world)
  if(group.length<2)return true
  if(action==='ally')return hasOpponents(sides(world,group),home,other)
  let from=home,to=other
  if(action==='merge'){
    const size=members(world,home.id).length-members(world,other.id).length
    if(size>0||size===0&&home.id<other.id){from=other;to=home}
  }
  const after=group.map(person=>(action==='merge'?person.nation===from.id:person===team)?to:country(world,person.nation))
  return hasOpponents([...new Set(after)])
}

export function politics(world,team,action,target){
  const home=country(world,team.nation),other=country(world,target)
  if(action==='auto'){
    team.autoDiplomacy=!team.autoDiplomacy
    world.revision++
    return
  }
  if(team.eliminated){
    if(action!=='join'||!team.round.entered||!home?.fallen||!other||other.fallen)throw Error('亡国后可投奔仍有据点的国家')
    if(!deploy(world,team,target))throw Error('该国暂无安全重生地')
    team.loyalUntil=world.tick+loyaltyTime
    chronicle(world,team.name+' 在'+country(world,team.nation).name+'国重整旗鼓')
    return
  }
  if(action==='surrender')return surrender(world,team)
  if(action==='cancel'){
    if(team.bid)chronicle(world,team.name+' 撤回起兵或转国公告')
    delete team.bid
    delete team.vote
  }else if(action==='support'){
    const person=world.teams[target-1]
    if(target&&(!person||person.nation!==team.nation||person.eliminated))throw Error('只能拥立本国诸侯')
    if(target===team.id&&!canFound(world,team))throw Error('称王需解除保护、30 格连通领土和一座成熟的城镇中心')
    team.support=target
    council(world,home)
  }else if(['ally','merge','break'].includes(action)){
    if(!other||other.fallen||other===home)throw Error('对方国家已不存在')
    if(action!=='merge'&&home.allies.includes(target)!==(action==='break'))throw Error('盟约已变更')
    if(action!=='break'&&!allowed(world,team,action,other))throw Error(keepRivals)
    team.vote={action,target}
    treaty(world,home,other,action)
  }else if(['independent','defect','restore','follow'].includes(action)){
    if(team.bid||team.loyalUntil>world.tick||team.shieldUntil>world.tick||team.exileUntil)throw Error('公告、效忠、保护或流亡期间不能再次变更归属')
    if(action==='defect'&&(!other||other.fallen||other===home))throw Error('投奔目标无效')
    if(action==='defect'&&!allowed(world,team,action,other))throw Error(keepRivals)
    if(action==='restore'&&(!other?.fallen||!team.round.served.includes(target)))throw Error('只能复兴曾经效力的亡国')
    if(['independent','restore'].includes(action)&&(!canFound(world,team)||members(world,team.nation).length<2))
      throw Error('起兵需本国还有同伴、30 格连通领土和成熟的城镇中心')
    const leader=world.teams[target-1]
    if(action==='follow'&&(leader?.nation!==team.nation||!['restore','independent'].includes(leader.bid?.action)))
      throw Error('起兵公告已失效')
    team.bid={action,target,at:action==='follow'?leader.bid.at:world.tick+noticeTime}
    const goal=action==='defect'?'转投'+other.name:action==='restore'?'复兴'+other.name:action==='follow'?'响应'+leader.name:'独立建国'
    chronicle(world,team.name+' 宣布'+goal)
  }else throw Error('外交指令无效')
  world.revision++
}

function transfer(world,team){
  const {action,target,at}=team.bid
  const home=country(world,team.nation)
  let destination=country(world,target)
  delete team.bid
  if(team.exileUntil||team.eliminated)return
  const group=members(world,team.nation)
  const followers=group.filter(other=>other.bid?.action==='follow'&&other.bid.target===team.id&&other.bid.at===at&&!other.exileUntil)
  if(action==='defect'){
    if(!destination||destination.fallen||!members(world,target).length)return
    if(!allowed(world,team,action,destination)){
      chronicle(world,team.name+' 转国取消，'+keepRivals)
      return
    }
  }else{
    if(!canFound(world,team)||group.length<=followers.length+1){
      chronicle(world,team.name+' 起兵失败，未满足建国条件')
      return
    }
    if(action==='restore'){
      if(!destination?.fallen)return
      Object.assign(destination,{fallen:false,founder:team.id,restored:true})
    }else{
      destination=found(world,team)
      destination.independent=true
    }
  }
  for(const person of [team,...followers]){
    enlist(world,person,destination)
    person.loyalUntil=world.tick+loyaltyTime
  }
  chronicle(world,team.name+' 等 '+(1+followers.length)+' 人脱离'+home.name+'，归属'+destination.name+'国')
  world.dirty=true
}

export function advanceDiplomacy(world){
  for(const team of world.teams){
    if(team.bid?.at<=world.tick&&team.bid.action!=='follow')transfer(world,team)
  }
  for(const team of world.teams){
    if(team.bid?.action==='follow'&&world.teams[team.bid.target-1]?.bid?.at!==team.bid.at){
      delete team.bid
      world.revision++
    }
  }
  for(const nation of active(world)){
    for(const id of nation.allies){
      if(nation.id<id&&nation.treaties?.[id]<=world.tick)setAlliance(world,nation,country(world,id),false)
    }
    if(world.tick%second===0)council(world,nation)
  }
}

export function autoPolicy(world,team,policy){
  if(!team.autoDiplomacy||!policy||team.bid||world.tick%(5*second)||team.exileUntil||team.shieldUntil>world.tick)return
  const list=active(world)
  const nation=country(world,team.nation)
  const strength=country=>members(world,country.id).reduce((total,other)=>total+other.units.length+other.linked,0)
  list.sort((left,right)=>strength(right)-strength(left))
  const strongest=list[0]
  if(policy==='balance'){
    if(list.length<3||strongest===nation||strength(strongest)<=list.slice(1).reduce((sum,other)=>sum+strength(other),0))return
    const partner=list.slice(1).find(other=>other!==nation&&!nation.allies.includes(other.id))
    if(partner&&!team.vote&&allowed(world,team,'ally',partner))politics(world,team,'ally',partner.id)
  }else if(policy==='claim'){
    if(canFound(world,team)&&team.support!==team.id)politics(world,team,'support',team.id)
  }else if(!(team.loyalUntil>world.tick)){
    if(policy==='defect'){
      if(strongest!==nation&&cores(world,nation.id).length<=1&&strength(strongest)>=3*strength(nation)&&allowed(world,team,policy,strongest))
        politics(world,team,policy,strongest.id)
    }else if(canFound(world,team)&&members(world,nation.id).length>1){
      const former=team.round.served.find(id=>country(world,id)?.fallen)
      if(policy==='restore'&&former)politics(world,team,policy,former)
      if(policy==='independent'&&team.linked>=.3*members(world,nation.id).reduce((sum,other)=>sum+other.linked,0))
        politics(world,team,policy)
    }
  }
}

export function courtView(world,owner){
  const nations=active(world).map(nation=>{
    const group=members(world,nation.id)
    const seats=group.map(team=>({id:team.id,name:team.name,support:team.support,vote:team.vote,bid:team.bid}))
    const blocked=owner&&!owner.eliminated&&nation.id!==owner.nation?
      ['ally','merge','defect'].filter(action=>!allowed(world,owner,action,nation)):[]
    return {...nation,seats,blocked,land:group.reduce((sum,team)=>sum+team.linked,0),
      cores:cores(world,nation.id).length,safe:cores(world,nation.id,true).length}
  })
  return {nations,events:world.era.events,era:world.era.number,tick:world.tick,
    own:owner&&{id:owner.id,nation:owner.nation,auto:!!owner.autoDiplomacy,exile:!!owner.exileUntil,
      eliminated:owner.eliminated,entered:owner.round.entered,loyalUntil:owner.loyalUntil,shield:owner.shieldUntil,
      ready:canFound(world,owner),former:world.era.nations.filter(nation=>nation.fallen&&owner.round.served?.includes(nation.id))}}
}
