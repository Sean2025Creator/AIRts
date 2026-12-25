import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {World} from '../sim/world.js'
import {program,publish,Strategies,validateProgram} from '../sim/program.js'
import {selectPlan} from '../sim/execute.js'
import {example} from './roster.js'
import {readStrategy} from '../client/studio.js'
import {strategyPrompt} from '../client/prompt.js'
import {FLAGS,STRATEGY_MAX_BYTES} from '../common.js'

const source=JSON.parse(example.code)
const compile=spec=>program({kind:'rules',code:JSON.stringify(spec)})
const compiled=program(example)
assert.deepEqual(await readStrategy(new File([example.code],'strategy.json')),example)
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8')
assert.ok(!/data:application\/json;base64,|SDK_BASE64|download="strategy\.json"|下载开局示例|下载 JSON 策略示例/.test(html))
assert.ok(!html.includes(Buffer.from(example.code).toString('base64')))
await assert.rejects(readStrategy(new File([example.code],'strategy.js')))
const prompt=strategyPrompt('自选打法')
assert.match(prompt,/自选打法/)
assert.match(prompt,/version、plans、rules 和 default/)
assert.doesNotMatch(prompt,/"(?:plans|version|default)"\s*:|合法示例/)
for(const invalid of [null,{},[],{...source,version:2},{...source,default:'missing'},
  {...source,thresholds:{units:241}},{...source,thresholds:{coin:-1}},{...source,thresholds:{stone:1.5}},
  {...source,rules:Array(65).fill(source.rules[0])},{...source,rules:[{when:{units:1},then:'grow'}]},
  {...source,rules:[{when:{unknown:true},then:'grow'}]},{...source,rules:[{when:{},then:'missing'}]},
  {...source,plans:Object.fromEntries(Array.from({length:33},(_,index)=>[index,{}]))}]){
  assert.throws(()=>compile(invalid))
}
for(const invalid of [{train:['hq']},{build:['worker']},{attack:'random'},{rally:[0,0]},
  {expand:'farm'},{expand:['hq']},{expand:['worker']},{expand:Array(33).fill('farm')},
  {send:-2},{priority:'unknown'},{memory:{}},{train:Array(9).fill('guard')},{build:Array(33).fill('farm')}]){
  assert.throws(()=>compile({...source,plans:{...source.plans,grow:invalid}}))
}
for(const invalid of [{kind:'js',code:'function tick(){}'},{kind:'wasm',binary:'AA=='},{kind:'rules',code:'{'},
  {kind:'rules',code:example.code.padEnd(STRATEGY_MAX_BYTES+1)}])assert.throws(()=>program(invalid))

const names=['food','wood','stone','ore','coin','units','age','shield','exile','lowPower']
const tests=names.map((name,index)=>compile({version:1,plans:{on:{send:index+1},off:{}},
  rules:[{when:{[name]:true},then:'on'}],default:'off'}))
for(let mask=0;mask<1024;mask++){
  const state={born:0,power:{}}
  for(const [index,name] of names.slice(0,5).entries())state[name]=tests[0].limits[name]-Number(!(mask&(1<<index)))
  state.units={length:mask&32?10:9}
  const tick=mask&64?450:449
  state.shieldUntil=tick+Number(Boolean(mask&128))
  state.exileUntil=tick+Number(Boolean(mask&256))
  state.power.low=Boolean(mask&512)
  for(const [index,test] of tests.entries())assert.equal(selectPlan(test,state,tick).send,mask&(1<<index)?index+1:undefined)
}
const world=new World({seed:731})
const team=world.join({name:'验证',flag:FLAGS[0].name})
const strategies=new Strategies()
publish(team,compiled)
const snapshot=JSON.stringify(world.serialize())
assert.equal(validateProgram(strategies,world,team,example).actions.workers,6)
assert.throws(()=>validateProgram(strategies,world,team,{kind:'rules',code:'bad'}))
assert.equal(JSON.stringify(world.serialize()),snapshot)
const priority=compile({version:1,plans:{first:{farm:2},second:{farm:3},rest:{}},default:'rest',
  rules:[{when:{exile:false,units:false},then:'first'},{when:{units:false},then:'second'}]})
publish(team,priority)
assert.equal(strategies.decide(team,0).farm,2)
assert.equal(Object.keys(priority).length,2)
const restored=new World(JSON.parse(JSON.stringify(world.serialize())))
const saved=restored.teams[0]
assert.equal(strategies.decide(saved,0).farm,2)
publish(saved,null,true)
assert.equal(strategies.decide(saved,1).workers,6)
assert.equal(saved.version,3)
assert.equal(saved.versions.length,0)
const old=JSON.parse(snapshot)
old.teams[0].program={kind:'js',code:'function tick(){return {}}'}
old.teams[0].versions=[{kind:'wasm',binary:'unused'}]
const migrated=new World(old)
const previous=migrated.teams[0]
assert.equal(previous.program,null)
assert.equal(previous.legacyPrograms.length,2)
assert.equal(previous.versions.length,0)
assert.equal(previous.key,team.key)
publish(previous,program(example))
migrated.step(strategies)
assert.equal(previous.runs,1)
assert.equal(previous.buildings[1].kind,'lumber')
assert.ok(previous.buildings[1].left>0)
assert.equal(previous.buildings[0].training,'worker')
assert.equal(previous.versions.length,0)
console.log('规则格式、1024 种状态、优先级、演练、存档和回滚通过')
