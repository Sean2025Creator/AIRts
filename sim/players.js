import {FLAGS,TYPES,TRAINABLE,CONSTRUCTIBLE,BUILDINGS,GROUP_MODES} from '../common.js'
import {isSpawnTarget} from '../atlas.js'

export function validateSpawnPreference(value){
  if(value!==null&&!isSpawnTarget(value))throw Error('请在主地图陆地上选点，或选择全图随机')
  return value
}

export function validateIdentity(input,teams){
  const name=typeof input?.name==='string'?input.name.normalize('NFKC').trim():''
  if(!/^[\p{L}\p{N}_-]{1,12}$/u.test(name))throw Error('名字限 1–12 个汉字、字母、数字、下划线或短横线')
  if(teams.some(team=>team.name.toLowerCase()===name.toLowerCase()))throw Error('名字已被使用')
  const flag=FLAGS.find(item=>item.name===input.flag)
  if(!flag)throw Error('请选择旗帜')
  return {name,flag:flag.name,spawnPreference:validateSpawnPreference(input.spawnPreference??null)}
}
export function sanitize(raw){
  if(!raw||Array.isArray(raw)||typeof raw!=='object')throw Error('tick 应返回全局指令对象')
  const allowed=['build','mine','farm','train','attack','send','rally','memory','priority','groups','jobs']
  if(Object.keys(raw).some(key=>!allowed.includes(key)))throw Error('策略使用了未定义的指令')
  const output={}
  if(raw.priority!=null){
    if(![...BUILDINGS,...TYPES].includes(raw.priority))throw Error('攻击目标类型无效')
    output.priority=raw.priority
  }
  for(const field of ['mine','farm','attack','send']){
    if(raw[field]!=null){
      if(!Number.isSafeInteger(raw[field])||raw[field]<0)throw Error(field+' 应为非负整数')
      output[field]=raw[field]
    }
  }
  if(raw.train!=null){
    const list=Array.isArray(raw.train)?raw.train:[raw.train]
    if(list.length>8||list.some(kind=>!TRAINABLE.includes(kind)))throw Error('造兵类型无效')
    output.train=list
  }
  for(const field of ['build','rally']){
    const point=raw[field]
    if(point==null)continue
    if(!Number.isFinite(point.x)||!Number.isFinite(point.z))throw Error(field+' 需要 x、z 坐标')
    output[field]={x:point.x,z:point.z}
    if(field==='build'){
      if(!CONSTRUCTIBLE.includes(point.kind))throw Error('建筑类型无效')
      output.build.kind=point.kind
    }
  }
  const ids=list=>Array.isArray(list)&&list.length<=256&&list.every(value=>Number.isSafeInteger(value)&&value>0)
  if(raw.jobs!=null){
    if(!ids(raw.jobs))throw Error('jobs 应为生产建筑编号数组')
    output.jobs=raw.jobs
  }
  if(raw.groups!=null){
    if(!Array.isArray(raw.groups)||raw.groups.length>12)throw Error('最多 12 支分队')
    output.groups=raw.groups.map(group=>{
      if(!group||!ids(group.ids)||!GROUP_MODES.includes(group.mode))throw Error('分队编号或任务无效')
      if(!Number.isFinite(group.x)||!Number.isFinite(group.z))throw Error('分队需要 x、z 坐标')
      if(group.target!=null&&!Number.isSafeInteger(group.target))throw Error('目标编号无效')
      return {ids:group.ids,mode:group.mode,x:group.x,z:group.z,target:group.target}
    })
  }
  return output
}
