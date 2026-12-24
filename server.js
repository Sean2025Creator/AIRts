import {createServer} from 'node:http'
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises'
import {join} from 'node:path'
import {WebSocketServer} from 'ws'
import {World} from './sim/world.js'
import {frontView} from './sim/front.js'
import {Strategies,validateProgram,publish,program} from './sim/program.js'
import {Projection,send} from './sim/network.js'
import {login} from './sim/dynasty.js'
import {validateSpawnPreference} from './sim/players.js'
import {standings} from './sim/standings.js'
import {courtView,politics} from './sim/diplomacy.js'
import {STEP} from './common.js'
import {PROTOCOL} from './replication.js'
import {verifyClient} from './release.js'

const html=await readFile(new URL(process.argv.includes('--local')?'./index.local.html':'./index.html',import.meta.url))
const clientVersion=verifyClient(html.toString())
const arena=process.argv.includes('--arena')
const host=process.env.HOST||'127.0.0.1'
const port=Number(process.env.PORT||(arena?3001:3000))
const dir=process.env.WORLD_DIR||(arena?'data/arena':'data')
await mkdir(dir,{recursive:true})
const file=join(dir,'realms.json')
let save
try{save=JSON.parse(await readFile(file,'utf8'))}catch(error){if(error.code!=='ENOENT')throw error}
const sdk=await readFile(new URL('./sdk/strategy.json',import.meta.url))
const bots=process.argv.includes('--no-bots')?null:program({kind:'rules',code:sdk.toString()})
const world=new World(save,bots)
const strategies=new Strategies()
let writing=Promise.resolve()
function persist(){
  const bytes=JSON.stringify(world.serialize())
  writing=writing.then(async()=>{
    await writeFile(file+'.tmp',bytes,{mode:0o600,flush:true})
    await rename(file+'.tmp',file)
  }).catch(error=>console.error('存档失败',error))
  return writing
}

if(!save||world.revision)await persist()
const server=createServer((request,response)=>{
  if(request.url==='/health'){
    response.writeHead(200,{'Content-Type':'application/json'})
    response.end(JSON.stringify({tick:world.tick,era:world.era.number,hz:10,players:world.teams.filter(team=>!team.inactive).length,active:world.teams.filter(team=>!team.eliminated).length,
      ai:world.teams.filter(team=>team.bot&&!team.inactive).length,scripts:world.teams.filter(team=>team.program&&!team.eliminated).length,
      runs:world.teams.reduce((sum,team)=>sum+team.runs,0),connections:sockets.clients.size,
      protocol:PROTOCOL,clientVersion,strategies:strategies.metrics,front:frontView(world),
      units:world.entities.length-world.buildings.length,buildings:world.buildings.length,...world.stats}))
  }else if(request.url==='/strategy.json'){
    response.writeHead(200,{'Content-Type':'application/json','Content-Disposition':'attachment; filename="strategy.json"'})
    response.end(sdk)
  }else if(request.url==='/'||request.url==='/index.html'){
    response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'})
    response.end(html)
  }else response.writeHead(404).end()
})
const sockets=new WebSocketServer({server,path:'/live',perMessageDeflate:{serverNoContextTakeover:true,clientNoContextTakeover:true,threshold:1024},maxPayload:131072})
const changes=[]
function focus(socket,team){
  socket.selected=team
  socket.refresh=true
}
async function handle(socket,message){
  if(!socket.projection){
    if(message.type!=='hello')return socket.close(1008,'hello required')
    if(message.protocol!==PROTOCOL||message.clientVersion!==clientVersion)return socket.close(4001,'reload')
    clearTimeout(socket.helloTimer)
    socket.own=world.teams.find(team=>team.key&&team.key===message.key)
    if(socket.own)login(world,socket.own)
    socket.projection=new Projection()
    const selected=Number.isInteger(message.focus)?world.teams[message.focus-1]:null
    focus(socket,socket.own??selected)
    return
  }
  if(message.type==='hello')return socket.close(1008,'duplicate hello')
  if(message.type==='court'){
    send(socket,'court',courtView(world,socket.own))
    return
  }
  if(message.type==='politics'){
    const team=socket.own
    try{
      if(!team||team.id!==message.id||team.inactive||world.era.number!==message.era)throw Error('请刷新列国状态')
      if(!Number.isSafeInteger(message.target)||message.target<0)throw Error('请选择有效目标')
      politics(world,team,message.action,message.target)
      socket.refresh=true
      send(socket,'court',{...courtView(world,team),result:'指令已生效'})
      persist()
    }catch(error){send(socket,'court',{...courtView(world,team),result:error.message})}
    return
  }
  if(message.type==='standings'){
    send(socket,'standings',standings(world,socket.own))
    return
  }
  if(message.type==='join'){
    if(socket.joining)return
    if(socket.own)return focus(socket,socket.own)
    socket.joining=true
    let candidate
    try{
      if(!message.kind)throw Error('加入前请上传策略文件，旧版页面请刷新后重试')
      const result=validateProgram(strategies,world,null,message)
      candidate=result.candidate
    }catch(error){
      socket.joining=false
      return send(socket,'joinError',{text:error.message})
    }
    changes.push(()=>{
      try{
        if(socket.readyState!==1||socket.own)return
        socket.own=world.join(message)
        publish(socket.own,candidate)
        send(socket,'welcome',{own:socket.own.id,key:socket.own.key})
        focus(socket,socket.own)
        persist()
      }catch(error){send(socket,'joinError',{text:error.message})}
      finally{socket.joining=false}
    })
    return
  }
  if(message.type==='resync')return socket.projection.reset()
  if(message.type==='select'){
    if(socket.own&&!socket.own.eliminated)return focus(socket,socket.own)
    if(message.id===0)return focus(socket,null)
    if(Number.isInteger(message.id)&&world.teams[message.id-1])focus(socket,world.teams[message.id-1])
    return
  }
  if(message.type==='setSpawnPreference'){
    const team=socket.own
    try{
      if(!team||team!==socket.selected||team.id!==message.id)throw Error('只能修改自己的出生地偏好')
      const spawnPreference=validateSpawnPreference(message.spawnPreference)
      if(team.spawnPreference!==spawnPreference){
        team.spawnPreference=spawnPreference
        persist()
      }
      send(socket,'spawnPreference',{spawnPreference})
    }catch(error){send(socket,'spawnPreference',{error:error.message})}
    return
  }
  if(!['preview','publish','undo'].includes(message.type))return
  const team=socket.selected
  if(!team||team!==socket.own||message.id!==team.id)throw Error('当前玩家不可编辑')
  if(socket.pending)throw Error('仍在验证上一版本')
  socket.pending=true
  try{
    const undo=message.type==='undo'
    const previous=team.versions.at(-1)
    if(undo&&!previous)throw Error('尚无可回滚版本')
    const result=validateProgram(strategies,world,team,undo?previous:message)
    if(message.type==='preview')return send(socket,'feedback',{text:'本轮计划 '+JSON.stringify(result.actions)})
    changes.push(()=>{
      try{
        if(undo&&team.versions.at(-1)!==previous)throw Error('版本已变化，请重新回滚')
        publish(team,result.candidate,undo)
        socket.refresh=true
        send(socket,'feedback',{published:true,text:(undo?'已回滚':team.eliminated?'已保存，下次入场生效':'策略已生效')+' · v'+team.version})
        persist()
      }catch(error){send(socket,'feedback',{text:error.message})}
    })
  }finally{socket.pending=false}
}
sockets.on('connection',(socket,request)=>{
  const origin=request.headers.origin
  if(origin&&origin!=='null'&&origin!=='http://'+request.headers.host&&origin!=='https://'+request.headers.host)return socket.close()
  socket.on('error',()=>socket.terminate())
  socket.helloTimer=setTimeout(()=>socket.close(1008,'hello timeout'),5000)
  socket.once('close',()=>clearTimeout(socket.helloTimer))
  socket.budget=24
  socket.on('message',(data,binary)=>{
    if(socket.readyState!==1)return
    if(binary||--socket.budget<0)return socket.close()
    let message
    try{message=JSON.parse(data.toString())}catch{return socket.close()}
    if(!message||typeof message!=='object')return socket.close()
    handle(socket,message).catch(error=>send(socket,'feedback',{text:error.message}))
  })
})
let deadline=performance.now(),stopping=false,timer,active
async function cycle(){
  for(const change of changes.splice(0))change()
  const previous=world.revision
  const now=Date.now()
  for(const socket of sockets.clients){
    if(socket.readyState===1&&socket.own)socket.own.lastSeenAt=now
  }
  world.step(strategies,now)
  for(const socket of sockets.clients){
    socket.budget=Math.min(24,socket.budget+4)
    if(!socket.projection||socket.readyState!==1)continue
    if(socket.bufferedAmount>262144){socket.close(1013,'overloaded');continue}
    if(socket.selected?.inactive)focus(socket,null)
    if(socket.own&&!socket.own.eliminated&&socket.selected!==socket.own)focus(socket,socket.own)
    socket.projection.frame(world,socket)
  }
  if(previous!==world.revision||(world.teams.length&&world.tick%50===0))persist()
}
function schedule(){
  if(stopping)return
  deadline+=STEP
  active=cycle().then(()=>{
    if(stopping)return
    if(deadline<performance.now()-STEP*3)deadline=performance.now()
    timer=setTimeout(schedule,Math.max(0,deadline-performance.now()))
  }).catch(error=>{console.error(error);process.exit(1)})
}
async function stop(){
  if(stopping)return
  stopping=true
  clearTimeout(timer)
  await active
  for(const socket of sockets.clients)socket.terminate()
  server.close()
  await persist()
}
process.on('SIGINT',stop)
process.on('SIGTERM',stop)
server.listen(port,host,()=>{
  console.log('山河争衡  http://'+host+':'+server.address().port+'  ·  10 Hz')
  schedule()
})
