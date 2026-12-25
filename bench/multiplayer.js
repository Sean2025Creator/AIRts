import assert from 'node:assert/strict'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import WebSocket from 'ws'
import {FLAGS} from '../common.js'
import {FrameReader,PROTOCOL} from '../replication.js'
import {verifyClient} from '../release.js'
import {World} from '../sim/world.js'
import {program} from '../sim/execute.js'
import {newEra} from '../sim/dynasty.js'

const directory=await mkdtemp(join(tmpdir(),'airts-v4-'))
const clients=new Set()
const code=await readFile('sdk/strategy.json','utf8')
let server,address,version
async function start(){
  server=fork('server.js',[],{env:{...process.env,WORLD_DIR:directory,HOST:'127.0.0.1',PORT:'0'},silent:true})
  server.stderr.pipe(process.stderr)
  const [line]=await once(server.stdout,'data',{signal:AbortSignal.timeout(8000)})
  address=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]
  version=verifyClient(await (await fetch(address)).text())
  assert.ok(version.startsWith('4-'))
  assert.equal(PROTOCOL,4)
}
async function stop(){
  for(const client of clients)client.terminate()
  clients.clear()
  if(server?.exitCode===null){
    const done=once(server,'exit',{signal:AbortSignal.timeout(8000)})
    server.kill('SIGTERM')
    await done
  }
}
async function connect(key){
  const socket=new WebSocket(address.replace('http','ws')+'/live')
  clients.add(socket)
  const reader=new FrameReader()
  const received=[]
  socket.binaryType='arraybuffer'
  socket.on('message',(data,binary)=>received.push(binary?reader.decode(data):JSON.parse(data)))
  await once(socket,'open')
  const send=(type,payload={})=>socket.send(JSON.stringify({type,...payload}))
  send('hello',{key,protocol:PROTOCOL,clientVersion:version})
  async function until(condition){
    const signal=AbortSignal.timeout(7000)
    for(;;){
      const index=received.findIndex(condition)
      if(index!==-1)return received.splice(0,index+1).at(-1)
      await once(socket,'message',{signal})
    }
  }
  return {send,until}
}
try{
  await start()
  for(const path of ['/strategy.json','/sdk/strategy.json']){
    const response=await fetch(address+path)
    assert.equal(response.status,404)
    assert.equal(response.headers.has('content-disposition'),false)
  }
  const first=await connect()
  await first.until(frame=>frame.full&&frame.roster.list.length===15)
  first.send('join',{name:'练兵甲',flag:FLAGS[0].name})
  assert.match((await first.until(message=>message.type==='joinError')).text,/上传策略文件/)
  first.send('join',{name:'练兵甲',flag:FLAGS[0].name,kind:'rules',code})
  const owner=await first.until(message=>message.type==='welcome')
  assert.ok(owner.key)
  const initial=await first.until(frame=>frame.focus?.own===owner.own)
  assert.equal(initial.roster.list.length,16)
  assert.equal(initial.stats.focus.version,1)
  const second=await connect()
  await second.until(frame=>frame.full)
  second.send('join',{name:'练兵乙',flag:FLAGS[1].name,kind:'rules',code})
  const peer=await second.until(message=>message.type==='welcome')
  assert.notEqual(peer.own,owner.own)
  const next=await first.until(frame=>frame.roster?.list.some(row=>row[0]===peer.own))
  assert.equal(next.stats.players,17)
  first.send('preview',{id:owner.own,kind:'rules',code})
  assert.match((await first.until(message=>message.type==='feedback')).text,/本轮计划/)
  first.send('publish',{id:owner.own,kind:'rules',code})
  await first.until(frame=>frame.stats?.focus?.version===2)
  const spectator=await connect()
  await spectator.until(frame=>frame.full)
  spectator.send('select',{id:owner.own})
  const viewed=await spectator.until(frame=>frame.focus?.id===owner.own)
  assert.equal(viewed.focus.editable,false)
  assert.equal(viewed.stats.focus.version,undefined)
  first.send('resync')
  const fresh=await first.until(frame=>frame.full)
  assert.ok(fresh.tick>initial.tick)
  const health=await (await fetch(address+'/health')).json()
  assert.equal(health.players-health.ai,2)
  assert.equal(health.ai,15)
  await stop()
  await start()
  const resumed=await connect(owner.key)
  const state=await resumed.until(frame=>frame.full)
  assert.equal(state.focus.own,owner.own)
  assert.equal(state.stats.focus.version,2)
  assert.ok(state.tick>=fresh.tick)
  resumed.send('undo',{id:owner.own})
  await resumed.until(frame=>frame.stats?.focus?.version===3)
  const saved=JSON.parse(await readFile(join(directory,'realms.json'),'utf8'))
  const following=new World(saved,program({kind:'rules',code}))
  newEra(following)
  assert.equal(following.teams.filter(team=>team.bot&&!team.inactive).length,13)
  assert.equal(following.teams[peer.own-1].key,peer.key)
  assert.equal(following.teams[owner.own-1].name,'练兵甲')
  console.log('v4 多人战场通过 · 双人入局、同步、策略、观战、重启恢复和换局')
}finally{
  await stop()
  await rm(directory,{recursive:true,force:true})
}
