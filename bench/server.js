import assert from 'node:assert/strict'
import {BenchStrategies,seedWorld} from './roster.js'
import {World} from '../sim/world.js'
import {Projection,statistics} from '../sim/network.js'
import {FrameReader} from '../replication.js'
import {Baseline} from './baseline.js'
import {Scene} from '../client/scene.js'
import {Influence} from '../client/influence.js'
import {STEP} from '../common.js'

const world=new World({seed:731})
const strategies=new BenchStrategies()
const warmup=50,length=600
const rate=bytes=>bytes/(length*STEP/1000)/1024
const durations=[]
class Client {
  projection=new Projection()
  reader=new FrameReader()
  scene=Object.create(Scene.prototype)
  influence=new Influence()
  old=new Baseline()
  bytes=0
  baseline=0
  frames=0
  constructor(own){
    this.own=this.selected=own
    this.palette=new Map(world.teams.map(team=>[team.id,{r:1,g:1,b:1}]))
  }
  send(packet){
    this.packet=packet
    this.frame=this.reader.decode(packet)
    if(this.frame.full)this.first=packet.byteLength
    if(world.tick>warmup){
      this.frames++
      this.bytes+=packet.byteLength
    }
  }
  verify(){
    const frame=this.frame
    if(!frame)return
    assert.equal(frame.tick,world.tick)
    this.scene.diff(frame)
    this.scene.upload(frame.positions)
    this.influence.update(frame.full?{overlay:frame.land}:{changes:frame.land},this.palette)
    if(frame.roster){
      assert.deepEqual(frame.roster.list,world.teams.map(team=>[team.id,team.name,team.spawn.x,team.spawn.z,team.bot,team.flag,team.eliminated]))
      assert.ok(!('nations' in frame.roster))
      assert.deepEqual(frame.roster.mines,world.mines.map(item=>[item.id,item.x,item.z,item.rich,item.ore]))
    }
    if(frame.stats)assert.deepEqual(frame.stats,JSON.parse(JSON.stringify(statistics(world,this))))
    const entities=this.scene.entities.filter(Boolean)
    assert.equal(entities.length,world.entities.length)
    const current=new Map(entities.map(item=>[item.id,item]))
    for(const item of world.entities){
      const actual=current.get(item.id)
      assert.equal(actual.owner,item.owner)
      assert.equal(actual.kind,item.kind)
      assert.equal(actual.hp,item.hp)
      assert.equal(actual.flags,this.projection.map.get(item.id).flags)
      assert.equal(actual.toX*32,Math.round(item.x*32))
      assert.equal(actual.toZ*32,Math.round(item.z*32))
    }
    for(const [key,owner] of world.domain.owner.entries()){
      const expected=owner&&!world.domain.supplied[key]?-owner:owner
      assert.equal(this.influence.owners[key],expected)
    }
    this.frame=null
  }
  report(){
    assert.equal(this.frames,length/2)
    console.log(this.own?'玩家':'观战',this.frames,'个增量帧，首包',this.first,'B，旧版',rate(this.baseline).toFixed(3),
      '→ 新版',rate(this.bytes).toFixed(3),'KiB/s，降至原来的 1/'+(this.baseline/this.bytes).toFixed(2))
    assert.ok(this.bytes*10<=this.baseline,'未达到同场十倍目标')
  }
}
{
  await seedWorld(world)
  const spectator=new Client(null),player=new Client(world.teams[0])
  const clients=[spectator,player]
  for(let tick=0;tick<warmup+length;tick++){
    const start=performance.now()
    await world.step(strategies)
    spectator.projection.frame(world,spectator)
    if(tick>=warmup)durations.push(performance.now()-start)
    player.projection.frame(world,player)
    for(const client of clients){
      const bytes=client.old.frame(world,client)
      if(tick>=warmup)client.baseline+=bytes
      client.verify()
    }
  }
  const broken=player.packet.slice(0)
  new Uint8Array(broken)[10]^=1
  assert.throws(()=>player.reader.decode(broken),/校验/)
  assert.throws(()=>player.reader.decode(player.packet),/序列/)
  assert.throws(()=>new FrameReader().decode(player.packet),/快照/)
  const recovery=new Client(player.own)
  recovery.projection=player.projection
  recovery.projection.reset()
  recovery.projection.frame(world,recovery)
  assert.ok(recovery.frame.full&&recovery.frame.focus.editable)
  recovery.verify()
  console.log(world.teams.length,'个势力，',length,'个模拟 tick，位置、实体、领土、状态和重同步校验通过')
  durations.sort((first,second)=>first-second)
  console.log('模拟 + 单观众投影及解码 P99',durations[Math.ceil(length*.99)-1].toFixed(2),'ms')
  for(const client of clients)client.report()
}
