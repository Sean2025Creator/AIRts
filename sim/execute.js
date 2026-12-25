import {BUILDINGS,CONSTRUCTIBLE,TYPES,STRATEGY_MAX_BYTES,LIMIT} from '../common.js'

const defaults={food:35,wood:30,stone:10,ore:8,coin:20,units:10,age:450}
const signals=[...Object.keys(defaults),'shield','exile','lowPower']
const commands=['build','expand','train','workers','attack','send','priority','rally','farm','diplomacy']

function object(value,label,keys){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error(label+' 应为对象')
  if(keys)for(const key of Object.keys(value)){
    if(!keys.includes(key))throw Error(label+' 含未知字段 '+key.slice(0,40))
  }
}
function number(value,key,max){
  if(!Number.isSafeInteger(value)||value<0||value>max)throw Error(key+' 应为 0 到 '+max+' 的整数')
}
function plan(value){
  object(value,'计划',commands)
  for(const [key,types,max] of [['train',TYPES,8],['build',CONSTRUCTIBLE,32],['expand',CONSTRUCTIBLE,32]]){
    const list=value[key]
    if(list===undefined)continue
    if(!Array.isArray(list)||list.length>max||list.some(kind=>!types.includes(kind)))throw Error(key+' 类型无效或超过 '+max+' 项')
    Object.freeze(list)
  }
  for(const key of ['workers','send','farm'])if(key in value)number(value[key],key,LIMIT)
  if('attack' in value&&!['nearest','weakest'].includes(value.attack))throw Error('attack 只支持 nearest 或 weakest')
  if('priority' in value&&![...BUILDINGS,...TYPES].includes(value.priority))throw Error('priority 类型无效')
  if('rally' in value&&!['home','west','east','support'].includes(value.rally))throw Error('rally 只支持 home、west、east 或 support')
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
  object(spec,'策略',['version','thresholds','plans','rules','default'])
  if(spec.version!==1)throw Error('策略 version 应为 1')
  if(spec.thresholds!==undefined)object(spec.thresholds,'thresholds',Object.keys(defaults))
  const limits={...defaults,...spec.thresholds}
  for(const key in limits)number(limits[key],key,key==='units'?LIMIT:key==='age'?36000:9999)
  object(spec.plans,'plans')
  const names=Object.keys(spec.plans)
  if(!names.length||names.length>32)throw Error('请提供 1 到 32 个计划')
  const plans=names.map(name=>plan(spec.plans[name]))
  const index=name=>{
    const slot=names.indexOf(name)
    if(slot<0)throw Error('规则或 default 引用了不存在的计划')
    return slot
  }
  const table=new Uint8Array(1<<signals.length).fill(index(spec.default))
  if(!Array.isArray(spec.rules)||spec.rules.length>64)throw Error('rules 应为最多 64 项的数组')
  for(let pos=spec.rules.length-1;pos>=0;pos--){
    const rule=spec.rules[pos]
    object(rule,'规则',['when','then'])
    object(rule.when,'when',signals)
    let mask=0,expected=0
    for(const [key,value] of Object.entries(rule.when)){
      if(typeof value!=='boolean')throw Error('when 中的条件必须为 true 或 false')
      const bit=1<<signals.indexOf(key)
      mask|=bit
      if(value)expected|=bit
    }
    const slot=index(rule.then)
    for(let state=0;state<table.length;state++)if((state&mask)===expected)table[state]=slot
  }
  const result={kind:'rules',code:input.code}
  Object.defineProperties(result,{limits:{value:limits},table:{value:table},plans:{value:plans}})
  return result
}

export function selectPlan(compiled,team,tick){
  const limit=compiled.limits
  const key=(team.food>=limit.food)|((team.wood>=limit.wood)<<1)|((team.stone>=limit.stone)<<2)|
    ((team.ore>=limit.ore)<<3)|((team.coin>=limit.coin)<<4)|((team.units.length>=limit.units)<<5)|
    ((tick-team.born>=limit.age)<<6)|((team.shieldUntil>tick)<<7)|((team.exileUntil>tick)<<8)|
    ((team.power?.low?1:0)<<9)
  return compiled.plans[compiled.table[key]]
}
