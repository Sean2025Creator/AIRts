import {record} from './world.js'
import {program,selectPlan,remember} from './execute.js'

export {program}

export function validateProgram(strategies,world,team,input){
  try{
    const candidate=program(input)
    const actions=team?selectPlan(candidate,team,world.tick,world):undefined
    return {candidate,actions}
  }catch(error){
    strategies.metrics.rejected++
    throw error
  }
}

export function publish(team,next,rollback=false){
  if(rollback){
    if(!team.versions.length)throw Error('尚无可回滚版本')
    const previous=team.versions.at(-1)
    if(!next||next.code!==previous.code)next=program(previous)
    team.versions.pop()
  }else if(team.program?.kind==='rules'){
    team.versions.push({kind:'rules',code:team.program.code})
    if(team.versions.length>3)team.versions.shift()
  }
  team.program=next
  team.memory={}
  delete team.strategyState
  team.failures=0
  team.version++
  record(team,(rollback?'回滚生效':'发布成功')+' · v'+team.version)
}

export class Strategies {
  metrics={completed:0,rejected:0}
  decide(team,tick,world){
    team.runs++
    team.lastTick=tick
    this.metrics.completed++
    const compiled=team.program
    const result=selectPlan(compiled,team,tick,world)
    if(compiled.stateful)remember(compiled,result,team,tick,world)
    return result
  }
}
