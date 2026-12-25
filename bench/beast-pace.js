import {World} from '../sim/world.js'
import {besiegedCore} from '../sim/intelligence.js'
import {program,Strategies} from '../sim/program.js'
import {BEAST,FLAGS,STEP} from '../common.js'
import {example} from './roster.js'

const auto=program(example)
const source=JSON.parse(example.code)
for(const plan of Object.values(source.plans))plan.beast='raise'
const hold=program({kind:'rules',code:JSON.stringify(source)})
const strategies=new Strategies()
const seconds=ticks=>ticks*STEP/1000
function replay(save,id){
  const match=new World(JSON.parse(save))
  const team=match.teams[id-1]
  team.program=hold
  const start=match.tick
  while(!match.results.length&&!team.eliminated)match.step(strategies)
  return {survival:seconds(match.tick-start),win:match.results[0]?.winner===team.name}
}
const count=Number(process.argv[2]??6)
const players=Number(process.argv[3]??15)
function start(seed){
  if(players===15)return new World({seed},auto)
  if(players!==25)throw Error('参战方数支持 15 或 25')
  const world=new World({seed})
  for(let index=0;index<players;index++){
    const team=world.join({name:'阵营'+index,flag:FLAGS[index%FLAGS.length].name},true)
    if(team.eliminated)throw Error('无法分配出生地')
    team.program=auto
  }
  world.scatterOre()
  return world
}
const rows=[]
const fullTimes=[]
for(let seed=731;seed<731+count;seed++){
  const world=start(seed)
  const cases=new Map(),seen=new Set()
  while(!world.results.length){
    const candidates=world.teams.filter(team=>team.beast?.cycles>=BEAST.matureCycles-1&&
      !team.beast.id&&besiegedCore(team,world.tick))
    const save=candidates.length&&JSON.stringify(world.serialize())
    world.step(strategies)
    for(const team of candidates){
      if(!team.beast?.expires)continue
      const control=replay(save,team.id)
      cases.set(team.id,{seed,id:team.id,progress:team.beast.progress,start:world.tick-1,control:control.survival,controlWin:control.win})
    }
    for(const team of world.teams){
      if(team.beast?.id&&team.beast.progress===100&&!seen.has(team.id)){
        seen.add(team.id)
        fullTimes.push(seconds(world.tick))
      }
      const row=cases.get(team.id)
      if(!row||!team.eliminated&&!world.results.length)continue
      row.survival=seconds(world.tick-row.start)
      row.win=world.results[0]?.winner===team.name
      rows.push(row)
      cases.delete(team.id)
    }
  }
  console.log('种子',seed,' · 用时',seconds(world.tick),'秒 · 胜者',world.results[0].winner)
}
console.table(rows)
fullTimes.sort((first,last)=>first-last)
const middle=Math.floor(fullTimes.length/2)
const median=fullTimes.length%2?fullTimes[middle]:(fullTimes[middle-1]+fullTimes[middle])/2
console.log('参战方数',players,'完整对局',count,'完全体',fullTimes.length,'出场中位秒数',fullTimes.length?median:'无','提前觉醒',rows.length,
  '续存至少 30 秒',rows.filter(row=>row.survival>=30).length,'对照',rows.filter(row=>row.control>=30).length,
  '提前觉醒后统一',rows.filter(row=>row.win).length,'对照',rows.filter(row=>row.controlWin).length)
