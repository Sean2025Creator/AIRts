import assert from 'node:assert/strict'
import {World} from '../sim/world.js'
import {advanceLives,deploy,login,nextInLine,newEra} from '../sim/dynasty.js'
import {rules,standings,checkVictory} from '../sim/standings.js'
import {eraClock} from '../client/ranks.js'
import {statistics} from '../sim/network.js'
import {publish,program as compile} from '../sim/program.js'
import {combat,march} from '../sim/combat.js'
import {tile,walk,centers,spawnRadius} from '../atlas.js'
import {square,STEP} from '../common.js'
import {randomHome} from '../sim/terrain.js'

const reload=world=>new World(JSON.parse(JSON.stringify(world.serialize())))
{
  const match=new World({seed:717})
  for(const [index,wins] of [0,3,1,3,0].entries()){
    const team=match.join({name:'排名'+index,flag:'青龙'},true)
    Object.assign(team.career,{wins,games:10+index,land:1000*index,kills:100*index})
  }
  const board=standings(match)
  assert.deepEqual(board.overall.map(row=>[row.id,row.wins,row.rank]),[
    [2,3,1],[4,3,1],[3,1,3],[1,0,4],[5,0,4]
  ])
  assert.equal(board.overall[1].allKills,300)
  assert.ok(board.overall[1].total>board.overall[0].total)
  assert.deepEqual(standings(reload(match)).overall,board.overall)
}
const world=new World({seed:717})
const first=world.join({name:'一方',flag:'青龙'})
const second=world.join({name:'另一方',flag:'白鹤'},true)
const {key}=first
const program=compile({kind:'rules',code:'{"version":1,"plans":{"rest":{}},"rules":[],"default":"rest"}'})
publish(first,program)
first.memory={old:true}
const area=first.linked
assert.ok(area>0)
const guard=second.units[0]
const victim=first.units[0]
Object.assign(guard,{...first.spawn,kind:'guard',windup:{id:victim.id,at:0}})
const health=victim.hp
second.shieldUntil=0
combat(world)
assert.equal(victim.hp,health)
march(world,first,{attack:second.id,send:1})
assert.equal(first.shieldUntil,0)
Object.assign(guard,second.spawn)
const hq=first.buildings[0]
first.buildings.push({...hq,id:world.next++,kind:'town'})
hq.kind='farm'
advanceLives(world)
assert.equal(first.eliminated,false)
assert.equal(first.life,1)
first.kills=8
first.buildings[1].left=1
advanceLives(world)
world.reindex()
world.refresh()
assert.equal(first.eliminated,true)
assert.equal(world.ruins.length,1)
assert.equal(world.ruins[0].owner,0)
assert.equal(first.history.length,1)
assert.deepEqual(first.memory,{})
publish(first,program)
assert.equal(first.version,2)
assert.equal(first.waiting,undefined)
assert.equal(deploy(world,first),false)
const legacy=structuredClone(world.serialize())
const former=legacy.teams[0]
delete former.spawnPreference
former.auto=true
former.waiting=world.tick+600
delete former.lastSeenAt
const upgraded=new World(legacy)
assert.equal(former.spawnPreference,null)
assert.equal(former.waiting,undefined)
assert.ok(Number.isFinite(former.lastSeenAt))
assert.ok(!('auto' in former))
await upgraded.step({},former.lastSeenAt+rules.offlineMs+1)
assert.equal(former.waiting,undefined)
assert.equal(former.history.length,1)
assert.equal(reload(upgraded).teams[0].waiting,undefined)
login(upgraded,former)
assert.equal(former.waiting,undefined)
world.tick+=rules.ruins
advanceLives(world)
world.reindex()
world.refresh()
nextInLine(world)
assert.ok(first.eliminated)
assert.equal(first.life,1)
const board=standings(world,first)
const profile=board.overall.find(entry=>entry.id===first.id)
assert.equal(profile.games,1)
assert.equal(profile.allKills,8)
assert.equal(profile.total,Math.max(area,first.linked,first.history[0].peak))
assert.ok(!JSON.stringify(board).includes(key))
assert.ok(!JSON.stringify(board).includes(program.code))
assert.equal(standings(world).history.length,0)
assert.equal(checkVictory(world),false)
assert.deepEqual(standings(reload(world)).overall,standings(world).overall)
const firstWinner=second.name
assert.equal(eraClock(statistics(world,{})),'第 1 纪元 · '+firstWinner+'统一 01:00')
const pending=reload(world)
pending.tick+=5
const late=pending.join({name:'增援',flag:'苍狼'})
assert.ok(!late.eliminated)
assert.equal(pending.era.leader,0)
pending.tick+=rules.hold-6
assert.equal(checkVictory(pending),false)
await pending.step({})
assert.equal(pending.era.number,1)
assert.equal(pending.results.length,0)
assert.equal(late.life,1)
assert.equal(late.career.wins,0)
const cutoff=reload(world)
cutoff.era.start=7200
cutoff.tick=cutoff.era.start+300000/STEP-1
cutoff.era.since=cutoff.tick
assert.equal(statistics(cutoff,{}).entryClosed,false)
const justInTime=reload(cutoff).join({name:'及时',flag:'青龙'})
assert.ok(justInTime.round.entered)
cutoff.domain.owner.fill(1)
const reserveAtCutoff=cutoff.join({name:'等候补位',flag:'青龙'})
assert.equal(reserveAtCutoff.waiting,cutoff.tick)
cutoff.refresh()
cutoff.step({})
assert.equal(statistics(cutoff,{}).entryClosed,true)
assert.ok(!reserveAtCutoff.round.entered)
const deferred=cutoff.join({name:'等候下局',flag:'白鹤'})
publish(deferred,program)
assert.equal(deferred.waiting,cutoff.tick)
assert.equal(deferred.life,0)
assert.equal(deferred.buildings.length,0)
assert.equal(deferred.units.length,0)
assert.ok(!standings(cutoff).current.includes(deferred.id))
const savedQueue=reload(cutoff)
const entrant=savedQueue.teams[deferred.id-1]
login(savedQueue,entrant)
nextInLine(savedQueue)
assert.equal(deploy(savedQueue,entrant),false)
assert.equal(savedQueue.era.leader,second.id)
savedQueue.tick=cutoff.era.since+rules.hold-1
savedQueue.step({})
assert.equal(savedQueue.era.number,2)
assert.equal(savedQueue.results[0].winner,firstWinner)
assert.equal(savedQueue.entryClosed,false)
assert.ok(savedQueue.teams[reserveAtCutoff.id-1].round.entered)
assert.ok(entrant.round.entered&&!entrant.eliminated)
assert.equal(entrant.career.games,0)
assert.equal(entrant.life,1)
assert.equal(entrant.waiting,undefined)
assert.equal(entrant.program.code,program.code)
console.log('满 5 分钟停止入场和补位，重连后下局自动入场通过')
world.tick+=rules.hold
assert.equal(checkVictory(world),true)
assert.equal(world.results[0].winner,firstWinner)
assert.equal(world.results[0].reason,'一统天下')
newEra(world)
assert.equal(eraClock(statistics(world,{})),'第 2 纪元 · 2 方 00:00')
assert.ok(!first.eliminated)
assert.equal(first.life,2)
assert.equal(first.units.length,2)
assert.equal(first.buildings.length,1)
assert.equal(first.kills,0)
first.kills=3
const totalLand=profile.total+first.round.peak

function control(team,count){
  team.domain.clear()
  for(const [index,passable] of walk.entries()){
    if(!passable||team.domain.size===count)continue
    team.domain.add(index)
    world.domain.claims[index]=world.domain.owner[index]=team.id
    world.domain.supplied[index]=1
  }
  team.linked=team.domain.size
}
control(first,9000)
assert.equal(checkVictory(world),false)
world.tick+=rules.eraLimit-rules.hold
assert.equal(checkVictory(world),false)
second.units=[]
second.buildings=[]
advanceLives(world)
assert.equal(checkVictory(world),false)
world.tick+=rules.hold
const secondWinner=first.name
assert.equal(checkVictory(world),true)
newEra(world)
assert.equal(first.career.wins,1)
assert.equal(first.career.kills,11)
assert.equal(first.career.games,2)
assert.equal(first.career.land,totalLand)
assert.equal(first.key,key)
assert.equal(first.program.code,program.code)
assert.equal(first.versions.length,1)
assert.equal(first.life,3)
assert.equal(world.era.number,3)
assert.equal(world.results[0].winner,secondWinner)
assert.equal(world.results[0].reason,'一统天下')
const restored=reload(world)
assert.deepEqual(standings(restored).overall,standings(world).overall)
restored.tick=restored.era.start+rules.eraLimit-2
await restored.step({decide:()=>({})})
assert.equal(restored.era.number,3)
assert.equal(restored.teams[0].career.games,2)
assert.equal(restored.teams[0].career.kills,11)
assert.equal(standings(restored).overall[0].games,3)
assert.equal(restored.teams[0].history.length,2)
for(const [linked,peak,kills,winner] of [[51,60,5,2],[50,61,5,2],[51,60,0,1],[50,60,6,2],[50,60,5,1]]){
  const duel=reload(restored)
  const [left,right]=duel.teams
  Object.assign(left,{linked:50,kills:5})
  Object.assign(right,{linked,kills})
  left.round.peak=60
  right.round.peak=peak
  duel.tick=duel.era.start+rules.eraLimit-1
  assert.equal(standings(duel).current[0],winner)
  assert.equal(checkVictory(duel),false)
}
const old=JSON.parse(JSON.stringify(restored.serialize()))
delete old.era
delete old.results
for(const team of old.teams){
  for(const field of ['round','career','life','history','peak','auto','shieldUntil'])delete team[field]
}
old.teams[0].kills=18
const migrated=new World(old)
assert.equal(migrated.era.number,1)
assert.equal(migrated.era.start,migrated.tick)
assert.equal(migrated.teams[0].key,key)
assert.equal(standings(migrated).overall.find(entry=>entry.id===1).allKills,18)
assert.equal(migrated.teams[0].peak,migrated.teams[0].linked)
assert.ok(walk[tile(migrated.teams[0].spawn)])
console.log('单局淘汰、统一倒计时、压线统一和旧档迁移通过')

assert.equal(rules.eraLimit*STEP,30*60*1000)
for(const [count,reason] of [[2,'二分天下'],[3,'三分天下'],[4,'群雄割据']]){
  const match=new World({seed:717,tick:40000,era:{number:9,start:40000,leader:0}})
  for(let index=0;index<count;index++)match.join({name:'守军'+index,flag:'青龙'})
  const defeated=match.join({name:'败军',flag:'白鹤'})
  defeated.buildings=[]
  advanceLives(match)
  match.tick+=rules.eraLimit-1
  const waiting=match.join({name:'预备军',flag:'青龙'})
  match.teams[1].kills=123
  assert.equal(checkVictory(match),false)
  assert.equal(eraClock(statistics(match,{})),'第 9 纪元 · '+count+' 方 · 休战倒计时 00:01')
  const saved=reload(match)
  saved.step({})
  assert.equal(saved.era.number,10)
  assert.equal(saved.era.start,saved.tick)
  const result=saved.results[0]
  assert.equal(result.duration,rules.eraLimit)
  assert.equal(result.winner,null)
  assert.equal(result.reason,reason)
  assert.equal(result.survivors.length,count)
  assert.equal(result.survivors[0].name,'守军1')
  assert.equal(result.survivors[0].kills,123)
  assert.ok(result.events[0].message.includes(reason))
  assert.ok(!JSON.stringify(result).includes(match.teams[1].key))
  assert.ok(saved.teams.every(team=>team.career.wins===0))
  assert.ok(saved.teams.slice(0,count).every(team=>team.history[0].reason===reason))
  assert.equal(saved.teams[defeated.id-1].history[0].reason,'失去全部补给中心')
  assert.equal(saved.teams[waiting.id-1].career.games,0)
  assert.ok(saved.teams[waiting.id-1].round.entered)
  assert.equal(statistics(saved,{}).previous.reason,reason)
  const resumed=reload(saved)
  assert.deepEqual(resumed.results[0],result)
  assert.equal(resumed.teams[1].career.games,1)
  assert.equal(resumed.teams[1].career.kills,123)
}
{
  const late=reload(restored)
  late.tick=late.era.start+rules.eraLimit-rules.hold+1
  late.teams[1].buildings=[]
  advanceLives(late)
  assert.equal(checkVictory(late),false)
  assert.match(eraClock(statistics(late,{})),/休战倒计时/)
  late.tick+=rules.hold-1
  assert.equal(checkVictory(late),true)
  assert.equal(late.results[0].reason,'霸业未竟')
  assert.equal(late.results[0].winner,null)
  const overtime=reload(restored)
  overtime.tick=overtime.era.start+rules.eraLimit+1234
  const loaded=reload(overtime)
  assert.equal(loaded.era.number,4)
  assert.equal(loaded.results[0].duration,rules.eraLimit+1234)
  assert.equal(loaded.results[0].reason,'二分天下')
  assert.equal(reload(loaded).era.number,4)
}
console.log('30 分钟休战、分治战报、候补换局、独存不足和超时读档通过')

const session=new World({seed:717})
const player=session.join({name:'玩家',flag:'青龙'})
const bot=session.join({name:'常驻',flag:'白鹤'},true)
publish(player,program)
player.kills=4
bot.lastSeenAt=0
const deadline=player.lastSeenAt+24*60*60*1000
let decisions=0
const strategies={decide:()=>{decisions++;return {}}}
await session.step(strategies,deadline)
assert.equal(decisions,1)
assert.ok(!player.eliminated)
session.projectiles.push({owner:player.id,id:bot.units[0].id,at:session.tick+5})
await session.step(strategies,deadline+1)
assert.equal(decisions,1)
assert.ok(player.inactive&&player.eliminated)
assert.equal(player.waiting,undefined)
assert.equal(player.history[0].reason,'离线退场')
assert.equal(player.linked,0)
assert.equal(session.projectiles.length,0)
assert.ok(!session.entities.some(item=>item.owner===player.id))
assert.ok(!session.domain.owner.includes(player.id))
assert.ok(!bot.eliminated)
assert.deepEqual(standings(session).current,[bot.id])
assert.equal(standings(session).overall.find(row=>row.id===player.id).allKills,4)
const offline=reload(session)
const absent=offline.teams[0]
offline.tick=offline.era.since+rules.hold-1
await offline.step(strategies)
assert.equal(offline.era.number,2)
assert.equal(absent.life,1)
assert.equal(absent.career.games,1)
assert.equal(absent.career.kills,4)
assert.equal(absent.waiting,undefined)
assert.equal(offline.teams[1].life,2)
offline.tick+=rules.eraLimit-1
assert.equal(checkVictory(offline),false)
login(offline,absent)
assert.equal(absent.waiting,offline.tick)
nextInLine(offline)
assert.ok(absent.eliminated)
newEra(offline)
assert.ok(!absent.eliminated)
assert.equal(absent.life,2)
assert.equal(absent.key,player.key)
assert.deepEqual(absent.program,program)
await offline.step(strategies)
assert.equal(decisions,2)
console.log('连续离线超过 24 小时退场、跨局停战、重新登录自动起兵通过')

const homes=new World({seed:515})
const target=tile({x:220,z:244})
const nearbyTarget=team=>square(team.spawn,centers[target])<=spawnRadius**2
const arrive=name=>homes.join({name,flag:'青龙',spawnPreference:target})
const pioneer=arrive('先行')
assert.ok(nearbyTarget(pioneer))
const neighbor=arrive('同乡')
assert.ok(!neighbor.eliminated&&!nearbyTarget(neighbor))
assert.ok(square(pioneer.spawn,neighbor.spawn)>=72**2)
assert.ok(square(neighbor.spawn,centers[target])<110**2)
homes.domain.owner.fill(1)
const reserve=arrive('候补')
assert.equal(reserve.waiting,homes.tick)
newEra(homes)
assert.ok(nearbyTarget(reserve))
assert.ok(!nearbyTarget(pioneer)&&!nearbyTarget(neighbor))
const winners=new Set()
for(let index=0;index<10;index++){
  newEra(homes)
  winners.add(homes.teams.find(nearbyTarget).id)
  assert.ok(homes.teams.every(team=>team.spawnPreference===target&&!team.eliminated))
}
assert.ok(winners.size>1)
const waiting=new World({seed:717})
waiting.domain.owner.fill(1)
const queued=waiting.join({name:'等候',flag:'白鹤',spawnPreference:target})
assert.equal(queued.waiting,waiting.tick)
waiting.refresh()
nextInLine(waiting)
assert.ok(!queued.eliminated&&nearbyTarget(queued))
const mixed=new World({seed:715})
mixed.domain.owner.fill(1)
const randomPlayer=mixed.join({name:'随机',flag:'青龙'})
mixed.domain.owner.fill(1)
const marked=mixed.join({name:'选点',flag:'白鹤'})
mixed.random=()=>0
marked.spawnPreference=tile(randomHome(mixed).home)
newEra(mixed)
assert.ok(square(randomPlayer.spawn,centers[marked.spawnPreference])>=72**2)
assert.ok(square(marked.spawn,centers[marked.spawnPreference])<=spawnRadius**2)
console.log('出生地偏好、冲突避让、候补优先、换局重分配和补位通过')
