import assert from 'node:assert/strict'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises'
import {rules} from '../sim/standings.js'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import WebSocket from 'ws'
import {PROTOCOL,FrameReader} from '../replication.js'
import {stampClient,verifyClient} from '../release.js'
import {Scene} from '../client/scene.js'
import {tile,centers,spawnRadius} from '../atlas.js'
import {square} from '../common.js'

const dir=await mkdtemp(join(tmpdir(),'pinewatch-test-'))
let server,address,clientVersion
const clients=new Set()
async function start(){
  server=spawn(process.execPath,['server.js','--no-bots'],{env:{...process.env,HOST:'127.0.0.1',PORT:'0',WORLD_DIR:dir},stdio:['ignore','pipe','inherit']})
  const [line]=await once(server.stdout,'data',{signal:AbortSignal.timeout(10000)})
  address=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]
  const html=await (await fetch(address)).text()
  clientVersion=verifyClient(html)
  assert.ok(clientVersion)
  assert.throws(()=>verifyClient(html+'changed'),/重新构建/)
}
async function stop(){
  for(const socket of clients)socket.terminate()
  clients.clear()
  if(server?.exitCode===null){
    const done=once(server,'exit',{signal:AbortSignal.timeout(10000)})
    server.kill('SIGTERM')
    await done
  }
}

function openSocket(){
  const socket=new WebSocket(address.replace('http','ws')+'/live')
  clients.add(socket)
  socket.binaryType='arraybuffer'
  return socket
}

async function refused(code,...messages){
  const socket=openSocket()
  let received=0
  socket.on('message',()=>received++)
  await once(socket,'open',{signal:AbortSignal.timeout(4000)})
  const closed=once(socket,'close',{signal:AbortSignal.timeout(4000)})
  for(const message of messages)socket.send(JSON.stringify(message))
  assert.equal((await closed)[0],code)
  assert.equal(received,0)
}

async function connect(key,focus){
  const socket=openSocket()
  const queue=[]
  let wake
  socket.on('message',(packet,binary)=>{
    queue.push(binary?packet:JSON.parse(packet.toString()))
    wake?.()
  })
  await once(socket,'open',{signal:AbortSignal.timeout(4000)})
  const send=(type,body={})=>socket.send(JSON.stringify({type,...body}))
  send('hello',{protocol:PROTOCOL,clientVersion,key,focus})
  const read=async()=>{
    if(!queue.length)await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('等待消息超时')),4000)
      wake=()=>{clearTimeout(timeout);wake=null;resolve()}
    })
    return queue.shift()
  }
  const reader=new FrameReader()
  const frame=async()=>{
    const packet=await read()
    assert.ok(packet instanceof ArrayBuffer)
    return reader.decode(packet)
  }
  const reply=async()=>{
    for(;;){
      const packet=await read()
      if(!(packet instanceof ArrayBuffer))return packet
      reader.decode(packet)
    }
  }
  return {socket,send,read,reader,frame,reply}
}

function snapshot(frame,owner,size=1){
  assert.ok(frame.full)
  assert.equal(frame.focus.own,owner)
  assert.equal(frame.stats.tick,frame.tick)
  assert.equal(frame.add.length,frame.stats.count+frame.stats.buildings)
  assert.equal(frame.roster.list.length,size)
  assert.equal(frame.roster.mines.length,size)
  assert.ok(frame.roster.list.every(row=>!row[4]))
  assert.ok(frame.roster.list.every(row=>Number.isFinite(row[2])&&Number.isFinite(row[3])))
  assert.equal(frame.land.length>0,size>0)
  const scene=Object.create(Scene.prototype)
  scene.diff(frame)
  scene.upload(frame.positions)
  assert.equal(new Set(scene.entities.filter(Boolean).map(item=>item.id)).size,frame.add.length)
  if(owner){
    assert.ok(frame.focus.editable)
    assert.equal(frame.stats.focus.id,owner)
    assert.ok(frame.stats.focus.log.length)
    assert.ok(frame.add.some(row=>row[2]===owner))
  }else{
    assert.ok(!frame.focus.editable)
    assert.equal(frame.stats.focus?.log,undefined)
  }
}

try{
  await start()
  const hello={type:'hello',protocol:PROTOCOL,clientVersion}
  const previousVersion=verifyClient(stampClient('<html data-client-version="">旧版</html>'))
  assert.notEqual(previousVersion,clientVersion)
  await refused(4001,{type:'hello',protocol:PROTOCOL})
  await refused(4001,{...hello,clientVersion:previousVersion})
  await refused(4001,{...hello,clientVersion:[clientVersion]})
  await refused(4001,{...hello,protocol:PROTOCOL-1})
  await refused(4001,{...hello,protocol:PROTOCOL+1})
  await refused(1008,{type:'standings'},hello)
  const duplicate=await connect()
  await duplicate.frame()
  const closed=once(duplicate.socket,'close',{signal:AbortSignal.timeout(4000)})
  duplicate.send('hello',{protocol:PROTOCOL,clientVersion})
  assert.equal((await closed)[0],1008)
  console.log('缺失版本、同协议旧版、无效版本、不同协议和违规握手均被拒绝')
  const first=await connect()
  const empty=await first.frame()
  snapshot(empty,0,0)
  assert.equal(empty.stats.nations,0)
  assert.equal(empty.stats.victory,0)
  assert.equal(empty.add.length,0)
  const profile={name:'断线演练',flag:'青龙'}
  const health=async()=>await (await fetch(address+'/health')).json()
  const before=await health()
  assert.equal(before.protocol,PROTOCOL)
  assert.equal(before.clientVersion,clientVersion)
  for(const field of ['players','ai','scripts','units','buildings','runs'])assert.equal(before[field],0)
  for(const invalid of [{},{kind:'js',code:' '},{kind:'js',code:'function tick(){return null}'},
    {kind:'wasm',binary:'AGFzbQEAAAA='}]){
    first.send('join',{...profile,...invalid})
    const failure=await first.reply()
    assert.equal(failure.type,'joinError')
    assert.ok(failure.text)
    assert.equal((await health()).players,before.players)
  }
  const invalidRules={kind:'rules',code:JSON.stringify({version:1,plans:{idle:{}},rules:Array(65).fill({}),default:'idle'})}
  first.send('join',{...profile,...invalidRules})
  const blocked=await first.reply()
  assert.equal(blocked.type,'joinError')
  assert.match(blocked.text,/64/)
  assert.equal((await health()).players,0)
  const code=JSON.stringify({version:1,plans:{train:{train:['worker'],workers:3}},rules:[],default:'train'})
  const west=tile({x:220,z:244}),east=tile({x:812,z:140})
  first.send('join',{...profile,kind:'rules',code,spawnPreference:0})
  assert.equal((await first.reply()).type,'joinError')
  assert.equal((await health()).players,0)
  first.send('join',{...profile,kind:'rules',code,spawnPreference:west})
  const welcome=await first.reply()
  assert.equal(welcome.type,'welcome')
  const {own,key}=welcome
  assert.ok(own&&key)
  assert.equal(own,before.players+1)
  let joined
  do{joined=await first.frame()}while(joined.focus?.own!==own)
  first.send('court')
  const court=await first.reply()
  assert.equal(court.own.id,own)
  assert.equal(court.nations.length,1)
  assert.ok(!JSON.stringify(court).includes(key))
  assert.ok(!JSON.stringify(court).includes(code))
  first.send('politics',{action:'auto',target:0,id:own,era:court.era})
  assert.equal((await first.reply()).own.auto,true)
  assert.ok(joined.focus.editable)
  assert.ok(square(joined.focus.spawn,centers[west])<=spawnRadius**2)
  assert.equal(joined.stats.focus.spawnPreference,west)
  for(const change of [{id:own+1,spawnPreference:east},{id:own,spawnPreference:String(east)},{id:own,spawnPreference:-1}]){
    first.send('setSpawnPreference',change)
    assert.ok((await first.reply()).error)
  }
  first.send('setSpawnPreference',{id:own,spawnPreference:east})
  assert.deepEqual(await first.reply(),{type:'spawnPreference',spawnPreference:east})
  assert.equal(joined.stats.focus.kind,'rules')
  assert.equal(joined.stats.focus.version,1)
  assert.equal(joined.stats.focus.runs,1)
  assert.equal(joined.stats.focus.failures,0)
  assert.equal(joined.stats.focus.undo,false)
  assert.ok(!('auto' in joined.stats.focus))
  for(const type of ['preview','publish']){
    first.send(type,{id:own,...invalidRules})
    const refused=await first.reply()
    assert.equal(refused.type,'feedback')
    assert.match(refused.text,/64/)
    assert.ok(!refused.published)
  }
  assert.equal((await health()).strategies.rejected,6)
  const next={kind:'rules',code:JSON.stringify({version:1,plans:{hold:{farm:3}},rules:[],default:'hold'})}
  first.send('preview',{...next,id:own})
  assert.match((await first.reply()).text,/"farm":3/)
  first.send('publish',{...next,id:own})
  assert.ok((await first.reply()).published)
  first.send('undo',{id:own})
  assert.ok((await first.reply()).published)
  first.socket.terminate()
  const viewer=await connect(null,own)
  const viewed=await viewer.frame()
  snapshot(viewed,0)
  assert.equal(viewed.focus.id,own)
  assert.ok(!('spawnPreference' in viewed.stats.focus))
  viewer.send('setSpawnPreference',{id:own,spawnPreference:west})
  assert.ok((await viewer.reply()).error)
  assert.ok(!JSON.stringify(viewed).includes(key))
  assert.ok(!JSON.stringify(viewed).includes(code))
  await viewer.frame()
  const resumed=await connect(key)
  const restored=await resumed.frame()
  snapshot(restored,own)
  assert.equal(restored.stats.focus.spawnPreference,east)
  assert.deepEqual(restored.focus.spawn,joined.focus.spawn)
  assert.ok(restored.tick>joined.tick)
  await resumed.read()
  await assert.rejects(resumed.frame(),/序列/)
  resumed.send('resync')
  let replacement
  for(let attempt=0;attempt<10;attempt++){
    const packet=await resumed.read()
    try{replacement=resumed.reader.decode(packet);break}
    catch(error){assert.match(error.message,/序列/)}
  }
  snapshot(replacement,own)
  assert.ok(replacement.tick>restored.tick)
  assert.ok(!(await resumed.frame()).full)
  await stop()
  await start()
  const reloaded=await connect(key)
  const latest=await reloaded.frame()
  snapshot(latest,own)
  assert.ok(latest.tick>replacement.tick)
  assert.deepEqual(latest.focus.spawn,restored.focus.spawn)
  assert.equal(latest.stats.focus.spawnPreference,east)
  await stop()
  const file=join(dir,'realms.json')
  const saved=JSON.parse(await readFile(file,'utf8'))
  assert.equal(saved.teams[own-1].program.code,code)
  assert.ok(saved.teams[own-1].runs>joined.stats.focus.runs)
  assert.equal(saved.teams[own-1].version,3)
  saved.teams[own-1].kills=17
  saved.teams[own-1].round.peak=230
  Object.assign(saved.era,{contested:true,leader:saved.teams[own-1].nation,since:saved.tick-rules.hold+1})
  await writeFile(file,JSON.stringify(saved))
  for(const attempt of [1,2]){
    await start()
    const client=await connect(key)
    const firstFrame=await client.frame()
    assert.equal(firstFrame.focus.own,own)
    assert.equal(firstFrame.stats.focus.spawnPreference,east)
    assert.ok(square(firstFrame.focus.spawn,centers[east])<=spawnRadius**2)
    client.send('standings')
    let response
    do{response=await client.read()}while(response instanceof ArrayBuffer)
    assert.equal(response.type,'standings')
    assert.equal(response.era,2)
    assert.equal(response.history.length,1)
    assert.equal(response.results.length,1)
    const profile=response.overall.find(row=>row.id===own)
    assert.equal(profile.games,2)
    assert.equal(profile.allKills,17)
    assert.equal(profile.total,230+profile.peak)
    assert.ok(!JSON.stringify(response).includes(key))
    await stop()
  }
  console.log('跨局总榜与玩家身份连续重启两次，结算无重复')
  const expired=JSON.parse(await readFile(file,'utf8'))
  const player=expired.teams[own-1]
  assert.ok(Number.isFinite(player.lastSeenAt))
  player.lastSeenAt=Date.now()-rules.offlineMs-1
  await writeFile(file,JSON.stringify(expired))
  await start()
  await refused(4001,{...hello,clientVersion:previousVersion,key},{...hello,key})
  const observer=await connect(null,own)
  const withoutPlayer=await observer.frame()
  assert.equal(withoutPlayer.focus.id,0)
  assert.ok(!withoutPlayer.roster.list.some(row=>row[0]===own))
  assert.ok(!withoutPlayer.add.some(row=>row[2]===own))
  assert.equal((await health()).players,before.players)
  await stop()
  const retired=JSON.parse(await readFile(file,'utf8')).teams[own-1]
  assert.equal(retired.lastSeenAt,player.lastSeenAt)
  assert.equal(retired.inactive,true)
  assert.equal(retired.waiting,undefined)
  await start()
  const returning=await connect(key)
  const back=await returning.frame()
  assert.equal(back.focus.own,own)
  assert.ok(back.roster.list.some(row=>row[0]===own))
  assert.ok(!back.stats.focus.eliminated||back.stats.focus.waiting!=null)
  returning.send('setSpawnPreference',{id:own,spawnPreference:null})
  assert.deepEqual(await returning.reply(),{type:'spawnPreference',spawnPreference:null})
  await stop()
  const recovered=JSON.parse(await readFile(file,'utf8')).teams[own-1]
  assert.equal(recovered.spawnPreference,null)
  assert.ok(!recovered.inactive)
  assert.ok(recovered.lastSeenAt>retired.lastSeenAt)
  assert.equal(recovered.program.code,code)
  assert.equal(recovered.history.length,retired.history.length)
  console.log('超时退场、旁观不续期、原身份重新起兵通过')
  console.log('WebSocket 入局、断线恢复、旁观权限、缺帧重同步、存档重启通过')
}finally{
  await stop()
  await rm(dir,{recursive:true,force:true})
}
