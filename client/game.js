import {Scene} from './scene.js'
import {Daylight} from './render/daylight.js'
import {strength} from './render/legions.js'
import {prepareIntro} from './render/intro.js'
import {startOffline} from './session.js'
import {Minimap} from './minimap.js'
import {taiwan} from './standby.js'
import {bindStudio,readStrategy} from './studio.js'
import {bindSpawn} from './spawn.js'
import {bindRanks,eraClock,endingSoon} from './ranks.js'
import {bindBulletin,bindPanels} from './bulletin.js'
import {FrameReader,PROTOCOL} from '../replication.js'
import {TITLES,STATS,BLUEPRINT,BUILDINGS,FLAGS,colorFor,BOUNTIES,TYPES,STOCK,LABELS,SUPPLIES,STEP,BEAST,DISASTERS} from '../common.js'
import {terrain,colors,names,tile} from '../atlas.js'

const ui=id=>document.getElementById(id)
const canvas=ui('field')
const scoreboard=[...document.querySelectorAll('#stats b')]
const address=OFFLINE?'':LIVE_URL||((location.protocol==='https:'?'wss://':'ws://')+location.host+'/live')
const clientVersion=document.documentElement.dataset.clientVersion
const key=LIVE_URL?'realms.rts.1.'+address:'realms.rts.1'
let scene,minimap,socket,own,focus,stats,studio,ranks,players=[],selectedId=null,hover=null
let openingStrategy,spawnPicker,playerKey=null
let offlineSend,intro,showBulletin
let firstSnapshot
if(!OFFLINE)try{playerKey=localStorage.getItem(key)}
catch{ui('storageHint').hidden=false}
const encoder=new TextEncoder()
let sent=0,traffic=0
let frames=0,bytes=0,since=performance.now(),timer
const mark=(element,text)=>{if(element.textContent!==String(text))element.textContent=text}
const objectives=Array.from(ui('objectives').querySelectorAll('button:not(#standby)'))
const standby=ui('standby')
const beastPins=[]
function displayBeast(beast,tick,open,eliminated){
  const report=ui('beastReport')
  report.hidden=eliminated||(!beast&&open)
  if(!open&&!beast?.id){
    report.disabled=true
    report.style.setProperty('--progress','0%')
    report.title='异动前不扣除供养资源'
    mark(report,'撼岳兽 · 等待山海异动（约第 5 分钟）')
    return
  }
  if(!beast)return
  const {id,progress,fallen,exhaustAt,expires,guardUntil}=beast
  const seconds=until=>Math.ceil((until-tick)*STEP/1000)
  let stage=progress<40?'幼年':progress<BEAST.mature?'成长':progress<100?'成熟':'等待出战'
  if(fallen)stage='已陨落'
  else if(id){
    stage=!expires?'完全体':tick>=exhaustAt?'力竭 · 余寿 '+seconds(expires)+' 秒':
      (guardUntil>tick?'护城 '+seconds(guardUntil)+' 秒':'提前觉醒')+' · '+seconds(exhaustAt)+' 秒后力竭'
  }
  report.style.setProperty('--progress',progress+'%')
  report.disabled=!id||fallen
  report.title=fallen?'本局无法再次培养':id?'点击定位撼岳兽':'每 5 秒投入 12 粮、3 铁、16 钱。异动后最快 10 分钟成熟，13 分钟完全觉醒。'
  const periods=progress<BEAST.mature?'距成熟 '+(BEAST.matureCycles-beast.cycles)+' 期':'距完全体 '+(BEAST.fullCycles-beast.cycles)+' 期'
  mark(report,'撼岳兽 · '+stage+(id?fallen?'':'　定位':' '+progress+'%'+(progress<100?' · '+periods:'')))
  report.onclick=()=>{
    const unit=scene.beasts.find(item=>item.id===id)
    if(unit){selectedId=null;scene.go(unit,48)}
  }
}
function displaySupply({supply,tick}){
  const button=ui('supply')
  button.hidden=!supply
  if(!supply)return
  const {name,wood,coin,ore,bonus}=SUPPLIES[supply.kind]
  const active=tick>=supply.start
  const seconds=Math.ceil(((active?supply.end:supply.start)-tick)*STEP/1000)
  button.classList.toggle('active',active)
  mark(button,active?name+' · 剩 '+seconds+' 秒':name+' · '+seconds+' 秒后')
  button.title=name+' · '+wood+' 木、'+coin+' 钱、'+ore+' 铁 · '+bonus+'，持续 '+(supply.end-supply.start)*STEP/1000+' 秒'
  button.onclick=()=>notice(button.title)
}
function displayDisaster({disaster,tick}){
  const button=ui('disaster')
  scene.disaster=disaster
  button.hidden=!disaster
  if(!disaster)return
  const {name,radius,limit}=DISASTERS[disaster.kind]
  const seconds=Math.ceil((disaster.at-tick)*STEP/1000)
  const status=seconds>0?seconds+' 秒后':disaster.affected?disaster.affected+' 座轻损':'无损伤'
  mark(button,name+' · '+status+'　定位')
  button.title='影响半径 '+radius+'，最多波及 '+limit+' 座建筑，点击查看'
  button.onclick=()=>{selectedId=hover=null;scene.go(disaster,Math.max(56,radius*3,2.6*radius/scene.aspect))}
}
function displayFront(front){
  scene.front=front
  for(const [index,button] of objectives.entries()){
    const point=front?.points[index]
    if(!point){button.hidden=true;continue}
    const state=point.contested?'争夺中':point.challenger?Math.floor(point.progress*100/front.capture)+'%':
      point.owner?players[point.owner]?.[1]??'已占':'中立'
    mark(button,point.name+' · '+state)
    button.title=button.textContent+'，点击查看'
    button.dataset.short=point.name[0]
    button.setAttribute('aria-label',button.textContent)
    button.style.borderColor=players[point.owner||point.challenger]?.[7]??'#eac981'
    button.onclick=()=>{selectedId=null;scene.go(point,78)}
  }
  ui('stores').hidden=!front
}
function placeMarker(button,point){
  if(!point){button.hidden=true;return}
  const pos=scene.cursor.set(point.x,scene.land.height(point.x,point.z)+1,point.z).project(scene.camera)
  button.hidden=Math.abs(pos.x)>1||Math.abs(pos.y)>1||Math.abs(pos.z)>1
  if(!button.hidden)button.style.transform='translate('+Math.round((pos.x+1)*innerWidth/2)+'px,'+Math.round((1-pos.y)*innerHeight/2)+'px) translate(-50%,-130%)'
}
function placeObjectives(){
  ui('objectives').classList.toggle('compact',scene.span>innerWidth*1.35||scene.wide&&innerWidth<700)
  for(const [index,button] of objectives.entries())placeMarker(button,scene.front?.points[index])
  placeMarker(standby,scene.standby.size&&scene.span>80?taiwan:null)
  const count=scene.overview?scene.beasts.length:0
  while(beastPins.length<count){
    const pin=document.createElement('button')
    pin.className='beastPin'
    pin.textContent=pin.dataset.short='兽'
    pin.onclick=()=>{selectedId=null;scene.go(pin.unit,48)}
    ui('objectives').append(pin)
    beastPins.push(pin)
  }
  for(const [index,pin] of beastPins.entries()){
    const unit=pin.unit=index<count?scene.beasts[index]:null
    if(unit){
      pin.title=players[unit.owner]?.[1]+' · 撼岳兽 · '+unit.hp+' / '+STATS.beast.hp
      pin.style.borderColor=players[unit.owner]?.[7]
    }
    placeMarker(pin,unit)
  }
}
function notice(message,hold=false){
  clearTimeout(timer)
  ui('notice').hidden=false
  mark(ui('notice'),message)
  if(!hold)timer=setTimeout(()=>ui('notice').hidden=true,2700)
}
function send(type,body={}){
  if(OFFLINE)return offlineSend?.(type,body)
  if(socket?.readyState!==1)return
  const packet=JSON.stringify({type,...body})
  socket.send(packet)
  sent+=encoder.encode(packet).length
  return true
}
function joinLabels(){
  mark(ui('join'),own?(scene.standby.has(own)?'我的营位':'我的部队'):stats?.entryClosed?'加入下局':'加入战局')
  mark(ui('enter'),ui('joinForm').disabled?'正在检查规则…':stats?.entryClosed?'上传并加入下局':'上传并加入')
}
function joinStatus(text='',busy=false){
  ui('joinForm').disabled=busy
  ui('enter').disabled=busy||!openingStrategy
  joinLabels()
  mark(ui('formError'),text)
}
function locatePlayer(id){
  const seat=scene.standby.get(id)
  if(seat)scene.go(seat,36)
  else if(players[id])scene.go({x:players[id][2],z:players[id][3]},65)
}
function choose(id){
  hover=null
  ui('studio').hidden=true
  selectedId=null
  send('select',{id})
  if(!id)scene.reset()
  else locatePlayer(id)
}
function info(message,reports){
  if(stats&&stats.era!==message.era){
    const previous=message.previous
    const ending=previous?.winner?previous.winner+' '+(previous.reason??'一统天下'):previous?.reason??'无人获胜'
    notice('上一局'+(previous?' · ':'')+ending+' · 第 '+message.era+' 纪元开启')
  }else if(reports.length){
    const lines=reports.map(event=>event.message)
    if(message.leader&&!message.headline?.conquest&&message.headline)lines.push(message.headline.message)
    notice(lines.join(' · '))
  }else if(stats&&message.headline&&(stats.headline?.at!==message.headline.at||stats.headline?.message!==message.headline.message)){
    notice(message.headline.message)
  }
  stats=message
  joinLabels()
  ranks.update(message)
  mark(ui('status'),eraClock(message))
  ui('status').classList.toggle('ending',endingSoon(message))
  scene.campFocus=message.focus
  displayFront(message.front)
  displaySupply(message)
  displayDisaster(message)
  const values=[message.players,message.count,message.buildings,message.totals.trained,message.totals.kills]
  scoreboard.forEach((element,index)=>mark(element,values[index].toLocaleString()))
  ui('battle').disabled=!message.battle
  const team=message.focus
  if(!team||team.id!==focus?.id)return
  STOCK.forEach((kind,index)=>{
    const row=ui('stock').children[index],change=team.flow[kind]??0
    mark(row.children[1],team.stock[index])
    if(kind==='food')row.title='粮仓 '+team.food+' / '+team.population.storage+' · 每 5 秒消耗 '+team.population.upkeep
    mark(row.children[2],(change>=0?'+':'')+change)
    row.children[2].classList.toggle('loss',change<0)
  })
  const pop=team.population
  mark(ui('domain'),'领土 '+team.area+' 格 · 连通 '+team.linked+' 格 · 供能 '+team.power.supply+' / 需求 '+team.power.demand+' · 总分 '+team.score+'（据点 '+team.points+'）')
  ui('people').title='维护费已含防御设施 '+team.defenseCost+' 钱'
  mark(ui('people'),'人口 '+pop.total+' / '+pop.capacity+' · 可征 '+pop.free+' · 税 '+pop.income+' · 饷 '+pop.wages+' · 维护 '+team.maintenance+' / 5 秒')
  const hunger=team.starved?'缺粮停征，本期饿死 '+team.starved+' 人':team.hunger?'缺粮停征':''
  mark(ui('alert'),[hunger,team.power.low?'局部缺电':'',team.area>team.linked?'部分断供':'',team.debt?'欠饷减伤':'',team.reason].filter(Boolean).join(' · '))
  const summarize=(kinds,counts)=>kinds.flatMap((kind,index)=>counts[index]?[TITLES[kind]+' '+counts[index]]:[]).join('　')
  mark(ui('army'),summarize(TYPES,team.troops))
  displayBeast(team.beast,message.tick,message.beastOpen,team.eliminated)
  const sites=team.projects.filter(([,left])=>left).length
  const completed=team.structures.reduce((sum,count)=>sum+count,0)-sites
  mark(ui('construction'),'建筑与生产 · 已建 '+completed+' 座'+(sites?' · 在建 '+sites+' 座':''))
  mark(ui('buildings'),summarize(BUILDINGS,team.structures))
  const queues=team.projects.map(([kind,left,queue])=>TITLES[kind]+(left?'施工':'训练')+' '+((left||queue)/10).toFixed(1)+'s')
  mark(ui('production'),team.eliminated?'':queues.join(' · ')||'采铁 '+team.mined+' · 已训练 '+team.trained)
  const seconds=until=>Math.max(0,Math.ceil((until-message.tick)/10))
  const siege=!team.eliminated&&team.siegeUntil>message.tick?' · 攻城 +'+BOUNTIES.kill.siege*100+'% '+seconds(team.siegeUntil)+' 秒':''
  mark(ui('bounty'),'击杀 '+team.kills+' · 淘汰 '+team.conquests+' 方 · 赏金 +'+team.bounty.toLocaleString()+siege)
  let state=team.life?'第 '+team.life+' 次出战':'尚未入场'
  if(team.eliminated){
    if(team.waiting!=null)state=message.entryClosed?'台湾岛待命 · 下局自动入场':'台湾岛候补 · 等待安全的出生地'
    else state='本局已淘汰 · 台湾岛待命 · 下局自动入场'
  }else if(team.shield>message.tick)state+=' · 保护剩余 '+seconds(team.shield)+' 秒，出击后解除'
  mark(ui('lifeStatus'),state)
  if(team.id!==own)return
  const execution=team.waiting!=null&&team.kind?'策略已保存 · 入场后自动执行':
    team.eliminated?'策略已停止':!team.kind?'等待上传策略 · 工人已就绪':
    'JSON 规则 · v'+team.version+' · 已执行 '+team.runs.toLocaleString()+' 轮'+(team.failures?' · 连续异常 '+team.failures+' 次':'')
  mark(ui('execution'),execution)
  ui('log').replaceChildren(...team.log.slice(0,3).map(event=>{
    const row=document.createElement('div')
    row.textContent=new Date(event.ts).toLocaleTimeString('zh-CN',{hour12:false})+'　'+event.message
    return row
  }))
  studio.update(team,message.entryClosed)
  spawnPicker.update(team)
}
function receive(message){
  if(message.type==='standings')return ranks.receive(message)
  if(message.type==='players'){
    players=[]
    ui('players').replaceChildren(new Option('全图观战','0'))
    const list=message.list.map(player=>[...player,colorFor(player[0])])
    for(const player of list){
      players[player[0]]=player
      ui('players').add(new Option((player[6]?'待命 · ':'')+player[1]+' · '+player[5],player[0]))
    }
    ui('players').value=focus?.id??0
    scene.setFactions(list)
    if(!scene.standby.size)standby.hidden=true
    mark(standby,'台湾岛 · '+scene.standby.size+' 方待命')
    standby.dataset.short='待命 '+scene.standby.size
    standby.setAttribute('aria-label',standby.textContent)
    const {owners}=scene.influence
    for(let key=0;key<owners.length;key++)if(owners[key])scene.influence.apply(key,owners[key],scene.colors)
    scene.mines=message.mines.map(([id,x,z,rich,ore])=>({id,x,z,rich,ore,kind:'ore'}))
    if(hover?.kind==='ore')hover=scene.mines.find(mine=>mine.id===hover.id)
    scene.influence.setYields(message.yields)
  }else if(message.type==='welcome'){
    if(message.key){
      playerKey=message.key
      try{localStorage.setItem(key,playerKey)}
      catch{ui('storageWarning').hidden=false}
      ui('identity').close()
      ui('nickname').value=''
      for(const input of ui('flags').querySelectorAll('input'))input.checked=false
      ui('joinFile').value=''
      mark(ui('joinFileName'),'选择文件或拖到这里')
      openingStrategy=null
      joinStatus()
    }
  }else if(message.type==='focus'){
    own=message.own
    ui('players').disabled=!OFFLINE&&!!own&&!players[own]?.[6]
    ui('notice').hidden=true
    const onIsland=scene.standby.has(message.id)
    const changed=focus?.id!==message.id||focus?.life!==message.life||focus?.onIsland!==onIsland
    if(focus?.id===message.id&&changed)selectedId=null
    focus={...message,onIsland}
    ui('players').value=message.id
    const mine=message.id&&message.id===own
    studio.setOwner(mine&&message.editable?own:null)
    if(!mine||!message.editable)spawnPicker.update(null)
    ui('execution').hidden=ui('log').hidden=!mine
    ui('info').hidden=!message.id
    ui('info').classList.toggle('standby',onIsland)
    ui('guide').hidden=!!message.id
    if(message.id){
      mark(ui('name'),players[message.id][1]+' · '+players[message.id][5]+(message.id===own?' · 我':''))
      ui('name').style.setProperty('--faction',players[message.id][7])
      if(changed&&selectedId===null)locatePlayer(message.id)
    }
  }else if(message.type==='joinError'){
    joinStatus(message.text)
  }else if(message.type==='spawnPreference')spawnPicker.feedback(message)
  else if(message.type==='feedback')studio.feedback(message)
}
function clearWorld(){
  selectedId=hover=stats=null
  players=[]
  scene.clearReplication()
  scene.clearFactions()
  displayDisaster({})
  standby.hidden=true
  scene.influence.update({overlay:[]},scene.colors)
  minimap.update(players)
  ui('players').replaceChildren()
  ui('players').disabled=ui('join').disabled=ui('battle').disabled=true
  ui('info').hidden=true
  scoreboard.forEach(element=>mark(element,'—'))
  studio.setOwner(null)
  spawnPicker.update(null)
}

function applyFrame(frame){
  if(frame.full)clearWorld()
  const reports=!frame.full&&stats&&frame.stats?.era===stats.era?
    (frame.stats.conquests??[]).filter(event=>event.at+frame.stats.start>stats.tick):[]
  if(frame.roster)receive({type:'players',...frame.roster})
  if(frame.focus)receive({type:'focus',...frame.focus})
  if(frame.full||frame.roster||frame.land.length){
    scene.influence.update(frame.full?{overlay:frame.land}:{changes:frame.land,conquests:reports.map(event=>event.conquest)},scene.colors)
    minimap.update(players)
  }
  scene.diff(frame)
  scene.upload(frame.positions)
  if(hover?.slot!=null&&scene.entities[hover.slot]!==hover)hover=null
  if(frame.stats){
    scene.daylight.sky.time.advance(frame.stats,performance.now(),frame.paused)
    info(frame.stats,reports)
  }
  ui('join').disabled=false
  if(frame.full)firstSnapshot?.()
}

function requireUpdate(){
  ui('notice').hidden=true
  mark(ui('status'),'需要更新客户端')
  const file=location.protocol==='file:'
  mark(ui('updateHint'),file?'请下载新版 HTML，替换原路径下的文件，再用原浏览器打开，以便恢复玩家身份。':'服务器只接受当前发布的客户端。刷新页面后即可重新连接。')
  const action=ui('updateAction')
  mark(action,file?'下载最新版':'刷新页面')
  action.onclick=()=>{
    if(file)location.assign(new URL('/AIRts.html',address.replace(/^ws/,'http')))
    else location.reload()
  }
  ui('update').showModal()
}

function connect(){
  const connection=new WebSocket(address)
  socket=connection
  let receiver=new FrameReader(),recovering=false,watchdog
  const arm=()=>{
    clearTimeout(watchdog)
    watchdog=setTimeout(()=>connection.close(),8000)
  }
  arm()
  connection.binaryType='arraybuffer'
  connection.onopen=()=>send('hello',{protocol:PROTOCOL,clientVersion,key:playerKey,focus:focus?.id})
  connection.onmessage=event=>{
    if(socket!==connection)return
    const payload=event.data
    if(typeof payload==='string'){
      bytes+=encoder.encode(payload).length
      receive(JSON.parse(payload))
      return
    }
    bytes+=payload.byteLength
    try{
      const frame=receiver.decode(payload)
      applyFrame(frame)
      recovering=false
      arm()
    }catch(error){
      if(recovering)return
      console.warn('重新同步战场',error)
      recovering=true
      receiver=new FrameReader()
      clearWorld()
      mark(ui('status'),'同步中')
      notice('正在重新同步战场…',true)
      send('resync')
    }
  }
  connection.onclose=event=>{
    clearTimeout(watchdog)
    if(socket!==connection)return
    firstSnapshot?.()
    if(ui('joinForm').disabled)joinStatus('连接中断，请在重连后重试')
    clearWorld()
    if(event.code===4001)return requireUpdate()
    mark(ui('status'),'连接中断')
    notice('正在重新连接战场…',true)
    setTimeout(connect,1500)
  }
}
function bind(){
  bindPanels(ui,scene)
  showBulletin=bindBulletin(ui)
  ranks=bindRanks(ui,send)
  studio=bindStudio(ui,send,notice)
  spawnPicker=bindSpawn(ui,send,notice)
  for(const kind of STOCK){
    const row=document.createElement('div')
    row.innerHTML='<small>'+LABELS[kind]+'</small><b>0</b><span>+0</span>'
    ui('stock').append(row)
  }
  for(const [kind,color] of Object.entries(colors)){
    const row=document.createElement('span')
    row.innerHTML='<i style="background:'+color+'"></i>'+names[kind]
    ui('swatches').append(row)
  }
  for(const [kind,spec] of Object.entries({...BLUEPRINT,...STATS})){
    if(!spec.cost)continue
    const line=document.createElement('p')
    line.textContent=TITLES[kind]+' '+kind+' · '+Object.entries(spec.cost).map(([key,amount])=>amount+LABELS[key]).join(' ')+(spec.trains?' · '+spec.trains.map(key=>TITLES[key]).join('、'):'')
    ui('catalog').append(line)
  }
  ui('resources').onclick=()=>{
    hover=null
    const layer=scene.influence
    layer.resources=!layer.resources
    ui('resources').setAttribute('aria-pressed',String(layer.resources))
    ui('legend').hidden=!layer.resources
  }
  ui('players').onchange=event=>choose(Number(event.target.value))
  ui('join').onclick=()=>{
    selectedId=null
    if(own)choose(own)
    else ui('identity').showModal()
  }
  for(const flag of FLAGS){
    const choice=document.createElement('label')
    const input=document.createElement('input')
    input.type='radio'
    input.name='flag'
    input.required=true
    input.value=flag.name
    const symbol=document.createElement('b')
    symbol.textContent=flag.name.at(-1)
    choice.style.setProperty('--tint',flag.color)
    choice.append(input,symbol,flag.name)
    ui('flags').append(choice)
  }
  ui('cancel').onclick=()=>ui('identity').close()
  ui('identity').oncancel=event=>{if(ui('joinForm').disabled)event.preventDefault()}
  ui('joinFile').onchange=async event=>{
    const picker=event.currentTarget
    const file=picker.files[0]
    openingStrategy=null
    mark(ui('joinFileName'),file?.name??'选择文件或拖到这里')
    joinStatus(file?'正在读取文件…':'')
    if(!file)return
    try{
      const strategy=await readStrategy(file)
      if(picker.files[0]!==file)return
      openingStrategy=strategy
      joinStatus()
    }catch(error){
      if(picker.files[0]!==file)return
      picker.value=''
      mark(ui('joinFileName'),'重新选择文件或拖到这里')
      joinStatus(error.message)
    }
  }
  function join(){
    if(ui('joinForm').disabled||!openingStrategy)return
    const name=ui('nickname').value.trim()
    if(!name){
      joinStatus('请输入玩家昵称')
      return ui('nickname').focus()
    }
    const flag=ui('flags').querySelector('input:checked')?.value
    if(!flag){
      joinStatus('请选择旗帜')
      return ui('flags').querySelector('input').focus()
    }
    if(!send('join',{name,flag,spawnPreference:spawnPicker.preference,...openingStrategy}))return joinStatus('正在连接服务器，请稍后重试')
    joinStatus('',true)
  }
  ui('enter').onclick=join
  ui('nickname').onkeydown=event=>{
    if(event.key!=='Enter'||event.isComposing||event.keyCode===229||event.repeat)return
    event.preventDefault()
    join()
  }
  ui('influence').onclick=()=>{
    hover=null
    const layer=scene.influence
    layer.visible=!layer.visible
    ui('influence').setAttribute('aria-pressed',String(layer.visible))
  }
  ui('all').onclick=()=>own?scene.reset():choose(0)
  standby.onclick=()=>{selectedId=hover=null;scene.go(taiwan,52)}
  ui('battle').onclick=()=>{if(stats?.battle){selectedId=null;scene.go(stats.battle,61)}}
  let nextPoint=0
  ui('stores').onclick=()=>{
    if(!stats?.front)return
    const points=stats.front.points
    selectedId=null
    scene.go(points[nextPoint++%points.length],88)
  }
  ui('more').onclick=()=>scene.zoom(.72)
  ui('less').onclick=()=>scene.zoom(1.38)
  canvas.oncontextmenu=event=>event.preventDefault()
  canvas.onwheel=event=>{event.preventDefault();hover=null;scene.zoom(Math.exp(event.deltaY*.0013),event.clientX,event.clientY)}
  let drag
  canvas.onpointerdown=event=>{
    if(event.button!==0)return
    hover=null
    drag={left:event.clientX,top:event.clientY,distance:0,anchor:scene.screen(event.clientX,event.clientY)}
    canvas.setPointerCapture(event.pointerId)
  }
  canvas.onpointermove=event=>{
    if(!drag){
      hover=scene.pick(event.clientX,event.clientY)
      return
    }
    const deltaX=event.clientX-drag.left,deltaY=event.clientY-drag.top
    drag.distance+=Math.abs(deltaX)+Math.abs(deltaY)
    scene.pan(drag.anchor,event.clientX,event.clientY)
    drag.left=event.clientX;drag.top=event.clientY
  }
  canvas.onpointerleave=()=>hover=null
  canvas.onpointercancel=()=>drag=null
  canvas.onpointerup=event=>{
    if(drag&&drag.distance<5){
      const item=scene.pick(event.clientX,event.clientY)
      if(!item&&(scene.overview||scene.span>=440)){
        const sand=scene.screen(event.clientX,event.clientY,true)
        if(sand){
          scene.landscape.poke(sand.x,sand.z,performance.now()*.001,Math.max(14,25*scene.span/innerHeight))
          drag=null
          return
        }
      }
      hover=null
      selectedId=item?.id&&item.owner?item.id:null
      if(item?.owner&&!own)send('select',{id:item.owner})
      if(item&&scene.span>155)scene.go(item,82)
    }
    drag=null
  }
  addEventListener('keydown',event=>{
    if(ui('game').inert)return
    if(document.querySelector('dialog[open]'))return
    if(event.key==='Escape')ui('studio').hidden=true
    if(!ui('studio').hidden||event.target.matches('button,input,select,textarea'))return
    if(event.code==='Space'){event.preventDefault();ui('all').click()}
  })
}

function draw(now){
  const selected=selectedId===null?null:scene.entities.find(item=>item?.id===selectedId)
  scene.render(now,selected)
  minimap.draw()
  placeObjectives()
  if(showBulletin&&stats){
    const ready=showBulletin
    showBulletin=null
    if(intro)intro().then(ready,ready)
    else ready()
    intro=null
  }
  const item=hover??selected
  ui('inspect').hidden=!item
  if(item){
    if(item.owner&&item.kind!=='tile'){
      mark(ui('object'),players[item.owner]?.[1]+' · '+TITLES[item.kind])
      const spec=STATS[item.kind]??BLUEPRINT[item.kind]
      const detail=stats?.focus?.details.find(row=>row[0]===item.id)
      const zone=detail&&stats.focus.power.zones[detail[2]]
      const status=item.flags&1?'施工中':item.flags&64?'失控，可接管':item.flags&32?'断供':item.flags&256?'归顺休整中':item.flags&128?'资源枯竭':item.flags&8?'缺电':item.flags&2?'训练中':item.kind==='camp'?'提供当地补给':spec.resource?(item.flags&4?'生产中':'等待工人'):''
      const formation=item.kind==='beast'?'镇国巨兽':item.kind==='siege'?'器械 1 辆':STATS[item.kind]&&item.kind!=='worker'?
        '军阵 '+strength(item.kind,item.hp)+'/'+strength(item.kind,spec.hp):''
      mark(ui('description'),['耐久 '+item.hp+'/'+spec.hp,formation,status,spec.resource&&detail?'潜在产量 '+(detail[1]??0)+LABELS[spec.resource]+'/5秒':'',zone?'区域供需 '+zone.supply+'/'+zone.demand:'',Math.round(item.x)+' / '+Math.round(item.z)].filter(Boolean).join(' · '))
    }else if(!item.owner&&BLUEPRINT[item.kind]){
      mark(ui('object'),'无主废墟 · '+TITLES[item.kind])
      mark(ui('description'),'工程兵可接管 · 耐久 '+item.hp)
    }else if(item.kind==='tile'){
      const index=tile(item),owner=scene.influence.owners[index]
      mark(ui('object'),names[terrain[index]]+' · '+(players[Math.abs(owner)]?.[1]??'中立'))
      const percent=scene.influence.yieldPercent(index)
      mark(ui('description'),(owner<0?'断供 · ':'')+(percent?'产能 '+percent+'%':'资源枯竭')+' · 坐标 '+Math.round(item.x)+' / '+Math.round(item.z))
    }else{
      mark(ui('object'),(item.rich?'富铁矿':'铁矿')+' · '+(item.ore===0?'已枯竭':(item.ore??(item.rich?16:4))+' 铁 / 5 秒'))
      mark(ui('description'),'坐标 '+Math.round(item.x)+' / '+Math.round(item.z))
    }
  }
  frames++
  const duration=now-since
  if(duration>=1000){
    traffic+=bytes+sent
    const speed=amount=>(amount*1000/duration/1024).toFixed(2)
    const usage=traffic>1048576?(traffic/1048576).toFixed(2)+' MiB':(traffic/1024).toFixed(1)+' KiB'
    if(OFFLINE)mark(ui('metrics'),Math.round(frames*1000/duration)+' FPS · '+(stats?.tick??0)+' 轮')
    else mark(ui('metrics'),Math.round(frames*1000/duration)+' FPS · ↓ '+speed(bytes)+' ↑ '+speed(sent)+' KiB/s · 合计 '+usage)
    if(!OFFLINE)ui('metrics').title='当前页面的 WebSocket 消息体流量，箭头分别表示下行与上行'
    frames=bytes=sent=0
    since=now
  }
  requestAnimationFrame(draw)
}

function progress(percent,stage){
  mark(ui('startupStage'),stage)
  mark(ui('startupPercent'),percent+'%')
  ui('startupProgress').value=percent
  return new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))
}

async function start(){
  intro=prepareIntro(ui('startupLogo'))
  await progress(1,'初始化画面')
  scene=new Scene(canvas)
  await scene.prepare(Daylight,progress)
  minimap=new Minimap(ui('minimap'),scene)
  bind()
  await progress(34,OFFLINE?'读取离线战局':'连接战场')
  await new Promise((resolve,reject)=>{
    firstSnapshot=resolve
    if(OFFLINE)offlineSend=startOffline(applyFrame,receive,(message,hold)=>{
      if(firstSnapshot)reject(Error(message))
      else notice(message,hold)
    })
    else connect()
  })
  firstSnapshot=null
  await scene.daylight.preheat(scene,progress)
  await progress(100,'战场就绪')
  ui('startup').hidden=true
  ui('game').inert=false
  if(OFFLINE)offlineSend('start')
  since=performance.now()
  requestAnimationFrame(draw)
}
start().catch(error=>{
  mark(ui('startupStage'),'无法启动 · '+error.message)
  ui('startupPercent').hidden=ui('startupProgress').hidden=true
  console.error(error)
})
