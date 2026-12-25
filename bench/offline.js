import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const html=readFileSync(new URL('../index.offline.html',import.meta.url),'utf8')
assert.ok((html.match(/data:image\/webp;base64,/g)??[]).length>=4)
assert.match(html,/data-client-version="4-offline"/)
assert.doesNotMatch(html,/wss?:\/\/|new WebSocket|<script[^>]*\bsrc=/)
const example=JSON.parse(readFileSync(new URL('../sdk/strategy.json',import.meta.url),'utf8'))
const downloads=[...html.matchAll(/data:application\/json;base64,([^"]*)/g)]
assert.equal(downloads.length,2)
for(const download of downloads)assert.deepEqual(JSON.parse(Buffer.from(download[1],'base64')),example)
const code=JSON.stringify(example)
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
send('ready')
await new Promise(resolve=>setTimeout(resolve,250))
assert.equal(messages.length,0)
assert.equal(JSON.parse(send('save').save.data).world.tick,loading.tick)
send('start')
await new Promise(resolve=>setTimeout(resolve,150))
assert.ok(messages.some(message=>message.type==='frame'&&message.tick>loading.tick))
send('pause')

const {frame:initial}=send('init')
assert.equal(initial.roster.list.length,15)
assert.equal(initial.roster.list.filter(row=>row[4]).length,14)
assert.equal(initial.focus.own,1)
assert.equal(initial.stats.focus.version,1)
assert.equal(initial.full,true)
assert.equal(send('pause').frame.paused,true)
const input={id:1,kind:'rules',code}
assert.match(send('preview',input).feedback.text,/命中计划/)
assert.equal(send('publish',input).frame.stats.focus.version,2)
assert.equal(send('undo',{id:1}).frame.stats.focus.version,3)
assert.equal(send('select',{id:2}).frame.focus.editable,false)
assert.equal(send('select',{id:1}).frame.focus.editable,true)
assert.equal(send('standings').standings.current.length,15)
const state=JSON.parse(send('save').save.data)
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
