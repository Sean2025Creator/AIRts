import {readFileSync} from 'node:fs'
import {STEP} from '../common.js'
import {program,Strategies} from '../sim/program.js'
import {World} from '../sim/world.js'

const [path,seedText='731']=process.argv.slice(2)
const seed=Number(seedText)
if(!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff)throw Error('种子应为 0 到 4294967295 的整数')
const rules=file=>program({kind:'rules',code:readFileSync(file,'utf8')})
const world=new World({seed},rules(new URL('../sdk/strategy.json',import.meta.url)))
const player=world.teams[0]
if(path)player.program=rules(path)
const strategies=new Strategies()
const second=1000/STEP
const clock=tick=>(tick/second).toFixed(1)+' 秒'
const round=player.round
let firstKill,firstFall
while(!world.results.length&&world.tick<20*60*second){
  world.step(strategies)
  if(player.kills||round.kills)firstKill??=clock(world.tick)
  if(!firstFall&&world.teams.some(team=>team.eliminated))firstFall=clock(world.tick)
}
const result=world.results[0]
const record=player.history[0]
console.log('地图种子',seed,'· 15 方 · 首次淘汰',firstFall??'无')
console.log('一号位',path??'默认策略','· 首杀',firstKill??'无','· 击杀',record?.kills??player.kills,
  '· 淘汰',round.conquests??0,'方 · 赏金',round.bounty??0,'· 连通峰值',round.peak)
console.log(record?record.reason+' · 存活 '+clock(record.duration):'仍在战',
  result?'· 本局用时 '+clock(result.duration)+' · 胜者 '+(result.winner??'无'):'· 20 分钟采样结束，战局未决')
