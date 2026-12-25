import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Match,score} from '../sim/match.js'
import {program,selectPlan} from '../sim/execute.js'
import {remaining} from '../sim/domain.js'
import {regenerate} from '../sim/economy.js'
import {publish} from '../sim/program.js'
import {STATS} from '../common.js'

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8')
assert.ok((html.match(/data:image\/webp;base64,/g)??[]).length>=4)
assert.match(html,/data-client-version="4-offline"/)
assert.doesNotMatch(html,/wss?:\/\/|new WebSocket|<script[^>]*\bsrc=/)
const example=JSON.parse(readFileSync(new URL('../sdk/strategy.json',import.meta.url),'utf8'))
const downloads=[...html.matchAll(/data:application\/json;base64,([^"]*)/g)]
assert.equal(downloads.length,2)
for(const download of downloads)assert.deepEqual(JSON.parse(Buffer.from(download[1],'base64')),example)
const compiled=spec=>program({kind:'rules',code:JSON.stringify(spec)},true)
for(const plan of [{expand:['hq']},{expand:Array(33).fill('farm')},{diplomacy:'balance'},{rally:'support'}]){
  assert.throws(()=>compiled({...example,plans:{...example.plans,grow:plan}}))
}
assert.throws(()=>compiled({...example,rules:[{when:{exile:true},then:'grow'}]}))
const game=new Match({seed:3412})
const destroyedBuildings=new Set()
game.onBuildingDestroyed=building=>{
  assert.equal(building.hp,0)
  assert.ok(!building.left&&building.owner)
  assert.ok(!destroyedBuildings.has(building.id))
  destroyedBuildings.add(building.id)
}
assert.equal(game.teams.length,15)
assert.equal(new Set(game.teams.map(team=>team.nation)).size,15)
assert.equal(game.teams.filter(team=>team.bot).length,14)
const owner=game.teams[0]
assert.deepEqual([owner.wood,owner.coin,owner.shieldUntil],[150,110,300])
assert.deepEqual(selectPlan(owner.program,owner,0),example.plans.grow)
const replacement=compiled({...example,default:'raid'})
publish(owner,replacement)
assert.equal(selectPlan(owner.program,owner,0).attack,'nearest')
publish(owner,program(owner.versions.at(-1),true),true)
assert.equal(owner.version,3)
assert.deepEqual(selectPlan(owner.program,owner,0),example.plans.grow)
let concurrent=0
const orders=new Set()
for(let tick=0;tick<1600;tick++){
  assert.equal(game.step(),false)
  if(game.order)orders.add(game.order)
  concurrent=Math.max(concurrent,...game.teams.map(team=>team.buildings.filter(item=>item.left).length))
}
assert.equal(concurrent,3)
assert.equal(orders.size,3)
assert.ok(game.stats.trained>0&&game.stats.built>0&&game.stats.kills>0&&game.stats.razed>0)
assert.ok(destroyedBuildings.size>0&&destroyedBuildings.size<=game.stats.razed)
assert.ok(!('onBuildingDestroyed' in game.serialize()))
assert.ok(game.teams.some(team=>team.eliminated))
const restored=new Match(JSON.parse(JSON.stringify(game.serialize())))
assert.equal(restored.tick,game.tick)
assert.equal(restored.teams[0].version,3)
assert.deepEqual(restored.rankings(),game.rankings())
restored.step()
const end=new Match({seed:47})
const first=end.teams[0],second=end.teams[1]
end.recruit(first,'guard',first.spawn)
const guard=first.units.at(-1)
guard.hp=8
end.rewardKill(first,first.spawn)
assert.equal(guard.hp,Math.min(28,STATS.guard.hp))
assert.equal(first.siegeUntil,200)
assert.equal(first.round.bounty,40)
second.buildings=[{kind:'town',hp:10,left:0}]
for(const team of end.teams.slice(2)){
  team.buildings=[]
  team.lastHitBy=first.id
}
end.eliminate()
assert.equal(second.eliminated,false)
second.buildings[0].left=1
second.lastHitBy=first.id
end.eliminate()
assert.equal(second.eliminated,true)
assert.equal(score(first),first.linked+14*150)
assert.equal(end.settle(),false)
end.tick=599
assert.equal(end.settle(),false)
end.tick=600
assert.ok(end.settle())
const next=new Match({seed:51},end)
assert.equal(next.era.number,2)
assert.equal(next.teams[0].career.wins,1)
assert.equal(next.teams.filter(team=>!team.eliminated).length,15)
for(const count of [0,15,30,45,60]){
  next.wear[1]=count
  assert.equal(remaining(next,1),4-count/15)
}
next.tick=599
regenerate(next)
assert.equal(next.wear[1],48)
console.log('离线战场通过 · 15 方、策略切换、扩建、军需、交战、保存恢复、资源衰减、淘汰和换局')
