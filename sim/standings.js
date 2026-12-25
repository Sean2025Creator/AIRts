import {STEP,BOUNTIES} from '../common.js'

const second=1000/STEP
export const rules={
  shield:30*second, ruins:180*second, recovery:30*second,
  joinWindow:5*60*second,
  eraLimit:30*60*second,
  offlineMs:24*60*60*1000,
  hold:60*second
}

export function chronicle(world,message,conquest){
  const {events,start}=world.era
  events.unshift({at:world.tick-start,message,...(conquest&&{conquest})})
  if(events.length>80)events.pop()
  world.revision++
}

export function initRecord(team,entered=true){
  delete team.auto
  delete team.autoQueued
  delete team.destroyedAt
  if(!team.bot)team.lastSeenAt??=Date.now()
  team.career??={wins:0,games:0,land:0,kills:0,best:0}
  team.round??={entered,peak:0,kills:0}
  team.history??=[]
  team.life??=entered?1:0
  team.born??=0
  team.peak??=0
  team.shieldUntil??=0
  team.arrears??=0
  if(team.round.entered||team.inactive)delete team.waiting
  else if(team.eliminated)team.waiting??=0
}

export function recordLife(world,team,reason){
  const {life,born,peak,kills,version}=team
  team.history.unshift({era:world.era.number,life,duration:world.tick-born,peak,kills,version,reason})
  team.history.length=Math.min(30,team.history.length)
}

export function status(team,tick){
  if(team.inactive)return '离线退场'
  if(team.eliminated)return team.round.entered?'已淘汰':'候补'
  if(team.shieldUntil>tick)return '保护'
  return '在战'
}

const killsOf=team=>team.round.kills+team.kills
export const scoreOf=team=>team.linked+(team.round.points??0)+BOUNTIES.kill.points*killsOf(team)+BOUNTIES.conquest.points*(team.round.conquests??0)
const byRank=(first,last)=>scoreOf(last)-scoreOf(first)||last.linked-first.linked||last.round.peak-first.round.peak||
  killsOf(last)-killsOf(first)||first.id-last.id

export function standings(world,owner){
  const rows=world.teams.map(team=>{
    const {id,name,flag,bot,round,career,life}=team
    const kills=killsOf(team)
    return {id,name,flag,bot,life,status:status(team,world.tick),entered:round.entered,
      linked:team.linked,score:scoreOf(team),points:round.points??0,conquests:round.conquests??0,
      peak:round.peak,kills,bounty:round.bounty??0,wins:career.wins,games:career.games+Number(round.entered),
      total:career.land+round.peak,best:Math.max(career.best,round.peak),allKills:career.kills+kills}
  })
  const overall=rows.filter(row=>row.games).sort((first,last)=>last.wins-first.wins)
  overall.forEach((row,index)=>{
    const previous=overall[index-1]
    row.rank=previous&&previous.wins===row.wins?previous.rank:index+1
  })
  const current=world.teams.filter(team=>team.round.entered&&!team.inactive).sort(byRank)
  return {era:world.era.number,overall,current:current.map(row=>row.id),results:world.results,
    own:owner?.id,history:owner?.history??[]}
}

export function checkVictory(world){
  const {tick,era}=world
  const deadline=era.start+rules.eraLimit
  const remaining=world.teams.filter(team=>!team.eliminated)
  if(remaining.length>=2)era.contested=true
  const last=remaining.length===1?remaining[0]:null
  const leader=era.contested&&last?last.id:0
  if(era.leader!==leader){
    era.leader=leader
    era.since=tick
    if(leader)chronicle(world,last.name+(tick+rules.hold<=deadline?' 独占天下，守住 60 秒即可统一':' 独占天下，距休战已不足 60 秒'))
    else if(remaining.length)chronicle(world,'天下再起纷争，统一中断')
  }
  const winner=leader&&era.since+rules.hold<=Math.min(tick,deadline)?last:null
  if(remaining.length&&!winner&&tick<deadline)return false
  if(!era.contested&&!world.teams.some(team=>team.round.entered))return false
  const reason=winner?'一统天下':(['同归于尽','霸业未竟','二分天下','三分天下'][remaining.length]??'群雄割据')
  const survivors=!winner&&remaining.length?remaining.sort(byRank).map(team=>({
    name:team.name,version:team.version,score:scoreOf(team),linked:team.linked,peak:team.round.peak,kills:killsOf(team)
  })):undefined
  const contenders=world.teams.filter(team=>team.round.entered)
  const best=value=>contenders.slice().sort((left,right)=>value(right)-value(left))[0]
  const honors={}
  for(const [title,value] of [['征战天下',killsOf],['开疆拓土',team=>team.round.peak],['破城先锋',team=>team.round.conquests??0]]){
    const top=best(value)
    if(top&&value(top))honors[title]=top.name
  }
  const ending=survivors?'限时休战，'+reason+' · '+survivors.map(team=>team.name).join('、'):reason
  chronicle(world,winner?winner.name+' 一统天下':ending)
  world.results.unshift({era:era.number,duration:tick-era.start,winner:winner?.name??null,version:winner?.version??null,reason,survivors,
    peak:winner?.round.peak??0,linked:winner?.linked??0,kills:winner?killsOf(winner):0,
    score:winner?scoreOf(winner):0,honors,events:era.events})
  world.results.length=Math.min(world.results.length,50)
  for(const team of contenders){
    const {round,career}=team
    const won=winner===team
    if(!team.eliminated)recordLife(world,team,reason)
    if(won)career.wins++
    career.games++
    career.land+=round.peak
    career.best=Math.max(career.best,round.peak)
    career.kills+=killsOf(team)
  }
  return true
}
