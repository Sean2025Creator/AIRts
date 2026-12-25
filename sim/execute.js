import {BUILDINGS,CONSTRUCTIBLE,TYPES,TRAINABLE,STRATEGY_MAX_BYTES,LIMIT,GROUP_MODES} from '../common.js'
import {occupied} from '../atlas.js'
import {Intelligence,booleanReader,statReader,recent} from './intelligence.js'

const defaults={food:35,wood:30,stone:10,ore:8,coin:20,units:10,age:450}
const signals=[...Object.keys(defaults),'shield','exile','lowPower','underAttack','coreUnderAttack']
const commands=['build','expand','train','workers','attack','send','priority','rally','farm','diplomacy',
  'reserve','sendPercent','retreatHp','groups','gather','caps','place','set','beast']
const targets=[...BUILDINGS,...TYPES]
const anchors=['home','west','east','alarm','threat','source','damaged','abandoned','enemy',
  ...BUILDINGS.map(kind=>'own.'+kind),...targets.map(kind=>'enemy.'+kind)]
const comparisons={
  eq:(left,right)=>left===right,ne:(left,right)=>left!==right,
  gt:(left,right)=>left>right,gte:(left,right)=>left>=right,
  lt:(left,right)=>left<right,lte:(left,right)=>left<=right
}

function object(value,label,keys){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error(label+' 应为对象')
  if(keys)for(const key of Object.keys(value)){
    if(!keys.includes(key))throw Error(label+' 含未知字段 '+key.slice(0,40))
  }
}
function number(value,key,max){
  if(!Number.isSafeInteger(value)||value<0||value>max)throw Error(key+' 应为 0 到 '+max+' 的整数')
}
function bounded(value){
  if(!Number.isFinite(value)||Math.abs(value)>1e9)throw Error('数值应在 ±10 亿以内')
}
function operand(value,vars){
  if(typeof value==='number'){
    bounded(value)
    return ()=>value
  }
  object(value,'数值表达式',['stat','factor','add'])
  const read=statReader(value.stat,vars),{factor=1,add=0}=value
  bounded(factor)
  bounded(add)
  return context=>(read(context)??0)*factor+add
}
function selector(value,vars){
  if(['nearest','weakest','strongest','vulnerable','attacker'].includes(value))return
  if(Number.isSafeInteger(value)&&value>0)return
  if(typeof value==='string'&&value.startsWith('var.')&&Object.hasOwn(vars,value.slice(4)))return
  throw Error('敌方选择器无效')
}
function destination(value){
  if(anchors.includes(value))return
  if(typeof value==='number'&&Number.isSafeInteger(value)&&value>0)return
  object(value,'目标',['x','z'])
  if(!Number.isFinite(value.x)||!Number.isFinite(value.z)||!occupied(value))throw Error('目标坐标应位于可通行地块')
  Object.freeze(value)
}
function group(value,vars){
  object(value,'分队',['mode','to','kinds','count','percent','enemy','ids','belowHp'])
  if(![...GROUP_MODES,'defend'].includes(value.mode))throw Error('分队任务无效')
  destination(value.to)
  if('enemy' in value)selector(value.enemy,vars)
  if('kinds' in value){
    if(!Array.isArray(value.kinds)||!value.kinds.length||value.kinds.length>TYPES.length||
      value.kinds.some(kind=>kind==='worker'||!TYPES.includes(kind)))throw Error('分队兵种无效')
    Object.freeze(value.kinds)
  }
  if('ids' in value){
    if(!Array.isArray(value.ids)||!value.ids.length||value.ids.length>LIMIT||
      value.ids.some(id=>!Number.isSafeInteger(id)||id<=0))throw Error('分队单位编号无效')
    Object.defineProperty(value,'members',{value:new Set(value.ids)})
    Object.freeze(value.ids)
  }
  for(const key of ['count','percent','belowHp'])if(key in value)number(value[key],key,key==='count'?LIMIT:100)
  Object.freeze(value)
}
function plan(value,vars,focus,slot){
  object(value,'计划',commands)
  Object.defineProperties(value,{slot:{value:slot},focus:{value:focus}})
  if('beast' in value&&!['raise','auto'].includes(value.beast))throw Error('巨兽计划应为 raise 或 auto')
  for(const [key,types,max] of [['train',TRAINABLE,8],['build',CONSTRUCTIBLE,32],['expand',CONSTRUCTIBLE,32]]){
    const list=value[key]
    if(list===undefined)continue
    if(!Array.isArray(list)||list.length>max||list.some(kind=>!types.includes(kind)))throw Error(key+' 类型无效或超过 '+max+' 项')
    Object.freeze(list)
  }
  for(const key of ['workers','send','farm','reserve'])if(key in value)number(value[key],key,LIMIT)
  for(const key of ['retreatHp','sendPercent'])if(key in value)number(value[key],key,100)
  if('attack' in value)selector(value.attack,vars)
  if('priority' in value&&![...BUILDINGS,...TYPES].includes(value.priority))throw Error('priority 类型无效')
  if('rally' in value&&value.rally!=='support')destination(value.rally)
  if('groups' in value){
    if(!Array.isArray(value.groups)||value.groups.length>12)throw Error('最多 12 支分队')
    for(const order of value.groups)group(order,vars)
    Object.freeze(value.groups)
  }
  if('gather' in value){
    const list=value.gather
    if(!Array.isArray(list)||list.length>5||list.some(kind=>!['farm','fish','depot','lumber','quarry'].includes(kind)))throw Error('采集顺序无效')
    Object.freeze(list)
  }
  if('caps' in value){
    object(value.caps,'训练上限',TRAINABLE)
    for(const [kind,limit] of Object.entries(value.caps))number(limit,kind,LIMIT)
    Object.freeze(value.caps)
  }
  if('place' in value){
    object(value.place,'选址',CONSTRUCTIBLE)
    for(const options of Object.values(value.place)){
      object(options,'选址偏好',['near','terrain','at'])
      if('terrain' in options&&!['plain','fertile','hill','forest'].includes(options.terrain))throw Error('地形偏好无效')
      if('near' in options)destination(options.near)
      if('at' in options){
        object(options.at,'建造坐标',['x','z'])
        destination(options.at)
      }
      Object.freeze(options)
    }
    Object.freeze(value.place)
  }
  if('set' in value){
    object(value.set,'变量赋值',Object.keys(vars))
    const writes=Object.entries(value.set).map(([key,expr])=>[key,operand(expr,vars)])
    Object.defineProperty(value,'writes',{value:writes})
    Object.freeze(value.set)
  }
  if('diplomacy' in value&&!['balance','independent','defect','restore','claim'].includes(value.diplomacy))throw Error('外交计划无效')
  if(value.build||value.expand){
    const counts=new Map()
    const goals=(value.build??[]).map(kind=>{
      const count=(counts.get(kind)??0)+1
      counts.set(kind,count)
      return {kind,count}
    })
    Object.defineProperty(value,'goals',{value:goals})
    if(value.expand?.length){
      const cycle=new Map()
      value.expand.forEach((kind,index)=>{
        if(!cycle.has(kind))cycle.set(kind,{kind,base:counts.get(kind)??0,positions:[]})
        cycle.get(kind).positions.push(index)
      })
      Object.defineProperty(value,'cycle',{value:[...cycle.values()]})
    }
  }
  return Object.freeze(value)
}

export function program(input){
  if(input?.kind!=='rules'||typeof input.code!=='string'||new TextEncoder().encode(input.code).length>STRATEGY_MAX_BYTES)
    throw Error('请上传不超过 16 KiB 的 JSON 规则文件')
  let spec
  try{spec=JSON.parse(input.code)}catch{throw Error('策略必须是有效的 JSON 文件')}
  object(spec,'策略',['version','thresholds','plans','rules','default','vars','focus'])
  if(spec.version!==1)throw Error('策略 version 应为 1')
  if(spec.thresholds!==undefined)object(spec.thresholds,'thresholds',Object.keys(defaults))
  const limits={...defaults,...spec.thresholds}
  for(const key in limits)number(limits[key],key,key==='units'?LIMIT:key==='age'?36000:9999)
  object(spec.plans,'plans')
  const names=Object.keys(spec.plans)
  if(!names.length||names.length>32)throw Error('请提供 1 到 32 个计划')
  const {vars={},focus='nearest'}=spec
  object(vars,'vars')
  if(Object.keys(vars).length>16)throw Error('最多 16 个变量')
  for(const [key,value] of Object.entries(vars)){
    if(!/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/.test(key))throw Error('变量名无效')
    bounded(value)
  }
  Object.freeze(vars)
  selector(focus,vars)
  const plans=names.map((name,slot)=>plan(spec.plans[name],vars,focus,slot))
  const index=name=>{
    const slot=names.indexOf(name)
    if(slot<0)throw Error('规则或 default 引用了不存在的计划')
    return slot
  }
  const fallback=index(spec.default)
  if(!Array.isArray(spec.rules)||spec.rules.length>64)throw Error('rules 应为最多 64 项的数组')
  let bits=10,stateful=!!Object.keys(vars).length,dynamic=false
  const conditions=new Map()
  const rules=spec.rules.map(rule=>{
    object(rule,'规则',['when','then'])
    object(rule.when,'when')
    const tests=[]
    let mask=0,expected=0
    for(const [key,value] of Object.entries(rule.when)){
      const position=signals.indexOf(key)
      if(position>=0&&typeof value==='boolean'){
        bits=Math.max(bits,position+1)
        mask|=1<<position
        if(value)expected|=1<<position
        continue
      }
      if(key==='planTicks'||key.startsWith('plan.'))stateful=true
      const signature=JSON.stringify([key,value])
      if(conditions.has(signature)){
        tests.push(conditions.get(signature))
        continue
      }
      const start=tests.length
      if(typeof value==='boolean'){
        const read=booleanReader(key,names)
        if(!read)throw Error('未知开关 '+key.slice(0,40))
        tests.push(context=>read(context)===value)
      }else{
        const read=statReader(key,vars)
        object(value,key,Object.keys(comparisons))
        if(!Object.keys(value).length)throw Error('比较条件不能为空')
        for(const [operation,right] of Object.entries(value)){
          const compare=comparisons[operation],other=operand(right,vars)
          if(right?.stat==='planTicks')stateful=true
          tests.push(context=>compare(read(context)??0,other(context)))
        }
      }
      if(tests.length===start+1)conditions.set(signature,tests[start])
    }
    if(tests.length)dynamic=true
    return {mask,expected,tests,slot:index(rule.then)}
  })
  const table=new Uint8Array(1<<bits).fill(dynamic?rules.length:fallback)
  for(let pos=rules.length-1;pos>=0;pos--){
    const {mask,expected,slot}=rules[pos]
    for(let state=0;state<table.length;state++)if((state&mask)===expected)table[state]=dynamic?pos:slot
  }
  const result={kind:'rules',code:input.code}
  Object.defineProperties(result,{limits:{value:limits},table:{value:table},plans:{value:plans},
    dynamic:{value:dynamic?rules:null},fallback:{value:fallback},vars:{value:vars},focus:{value:focus},stateful:{value:stateful}})
  return result
}

export function selectPlan(compiled,team,tick,world){
  const limit=compiled.limits
  let key=(team.food>=limit.food)|((team.wood>=limit.wood)<<1)|((team.stone>=limit.stone)<<2)|
    ((team.ore>=limit.ore)<<3)|((team.coin>=limit.coin)<<4)|((team.units.length>=limit.units)<<5)|
    ((tick-team.born>=limit.age)<<6)|((team.shieldUntil>tick)<<7)|((team.exileUntil>tick)<<8)|
    ((team.power?.low?1:0)<<9)
  if(compiled.table.length>1024&&team.intel){
    if(recent(team.intel.alarm?.at,tick))key|=1024
    if(compiled.table.length>2048&&recent(team.intel.core?.at,tick))key|=2048
  }
  if(!compiled.dynamic)return compiled.plans[compiled.table[key]]
  return evaluate(compiled,team,tick,world,key)
}

function evaluate(compiled,team,tick,world,key){
  let context,previous,passed=0
  const rules=compiled.dynamic
  for(let pos=compiled.table[key];pos<rules.length;pos++){
    const rule=rules[pos]
    if((key&rule.mask)!==rule.expected)continue
    if(rule.tests.length){
      context??=new Intelligence(compiled,team,tick,world)
      let index=0
      while(index<passed&&previous[index]===rule.tests[index])index++
      while(index<rule.tests.length&&rule.tests[index](context))index++
      if(index<rule.tests.length){
        previous=rule.tests
        passed=index
        continue
      }
    }
    return compiled.plans[rule.slot]
  }
  return compiled.plans[compiled.fallback]
}

export function remember(compiled,selected,team,tick,world){
  const state=team.strategyState??={vars:compiled.vars,slot:-1,since:tick}
  if(selected.writes){
    const context=new Intelligence(compiled,team,tick,world)
    const next={...state.vars}
    for(const [key,read] of selected.writes)next[key]=Math.max(-1e9,Math.min(1e9,read(context)))
    state.vars=next
  }
  if(state.slot!==selected.slot){state.slot=selected.slot;state.since=tick}
}
