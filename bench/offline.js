import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const html=readFileSync(new URL('../index.offline.html',import.meta.url),'utf8')
assert.ok((html.match(/data:image\/webp;base64,/g)??[]).length>=4)
assert.match(html,/data-client-version="4-offline"/)
assert.doesNotMatch(html,/wss?:\/\/|new WebSocket|<script[^>]*\bsrc=/)
const example=JSON.parse(readFileSync(new URL('../sdk/strategy.json',import.meta.url),'utf8'))
assert.ok(!/data:application\/json;base64,|SDK_BASE64|download="strategy\.json"/.test(html))
const code=JSON.stringify({version:1,plans:{open:{workers:3,train:['worker']}},rules:[],default:'open'})
const input={id:1,kind:'rules',code}
const messages=[]
globalThis.self=globalThis
globalThis.postMessage=message=>messages.push(structuredClone(message))
await import('../client/worker.js')

function send(type,payload={}){
  messages.length=0
  self.onmessage({data:{type,...payload}})
  return Object.fromEntries(messages.map(message=>[message.type,message]))
}

const {frame:loading}=send('init',{warmup:true})
assert.equal(loading.needsStrategy,true)
assert.equal(loading.paused,true)
assert.equal(loading.stats.focus.version,0)
assert.equal(loading.stats.focus.kind,undefined)
const fresh=send('save').save.data
const teams=JSON.parse(fresh).world.teams
assert.equal(teams[0].program,null)
assert.ok(teams.slice(1).every(team=>team.bot&&team.program.code===JSON.stringify(example)))
send('init',{data:fresh,warmup:true})
send('start')
send('pause')
send('restart')
assert.match(send('publish',{...input,code:'{}'}).feedback.text,/version/)
assert.match(send('preview',input).feedback.text,/命中计划/)
send('ready')
await new Promise(resolve=>setTimeout(resolve,250))
assert.equal(messages.length,0)
const waiting=JSON.parse(send('save').save.data)
assert.equal(waiting.world.tick,loading.tick)
assert.equal(waiting.world.era.number,loading.stats.era)
assert.equal(waiting.world.teams[0].program,null)
send('init',{warmup:true})
const opened=send('publish',input).frame
assert.equal(opened.needsStrategy,false)
assert.equal(opened.paused,false)
assert.equal(opened.stats.focus.version,1)
assert.equal(opened.stats.focus.undo,false)
send('ready')
await new Promise(resolve=>setTimeout(resolve,200))
assert.equal(messages.length,0)
send('start')
await new Promise(resolve=>setTimeout(resolve,150))
assert.ok(messages.some(message=>message.type==='frame'&&message.tick>loading.tick))
send('pause')

const {frame:initial}=send('init')
assert.equal(initial.roster.list.length,15)
assert.equal(initial.roster.list.filter(row=>row[4]).length,14)
assert.equal(initial.focus.own,1)
assert.equal(initial.stats.focus.version,0)
assert.equal(initial.full,true)
assert.equal(send('publish',input).frame.paused,false)
assert.equal(send('pause').frame.paused,true)
assert.match(send('preview',input).feedback.text,/命中计划/)
assert.equal(send('publish',input).frame.stats.focus.version,2)
assert.equal(send('undo',{id:1}).frame.stats.focus.version,3)
assert.equal(send('select',{id:2}).frame.focus.editable,false)
assert.equal(send('select',{id:1}).frame.focus.editable,true)
assert.equal(send('standings').standings.current.length,15)
const state=JSON.parse(send('save').save.data)
assert.equal(state.world.teams[0].program.code,code)
state.world.teams[0].lastSeenAt=0
const restored=send('init',{data:JSON.stringify(state),warmup:true}).frame
send('start')
assert.equal(restored.paused,true)
assert.equal(restored.stats.focus.version,3)
assert.equal(restored.stats.players,15)
assert.deepEqual(restored.positions,initial.positions)
const restarted=send('restart').frame
assert.equal(restarted.stats.era,initial.stats.era+1)
assert.equal(restarted.stats.focus.version,3)
assert.equal(restarted.stats.players,15)
send('ready')
await new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(Error('未收到离线增量帧')),5000)
  globalThis.postMessage=message=>{
    if(message.type!=='frame')return
    clearTimeout(timeout)
    resolve(message)
  }
}).then(frame=>{
  assert.equal(frame.full,false)
  assert.ok(frame.tick>restarted.tick)
})
send('pause')
console.log('离线战场通过 · 15 方、策略演练与回滚、观战、暂停读档、换局与增量同步')
