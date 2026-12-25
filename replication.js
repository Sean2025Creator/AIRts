import {PositionStream} from './codec.js'
import {TYPES,BUILDINGS} from './common.js'
import {size} from './atlas.js'

export const PROTOCOL=4
const kinds=[...TYPES,...BUILDINGS]
const FULL=1,ROSTER=2,FOCUS=4,STATS=8,LAND=16,ENTITIES=32,SHOTS=64
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true})

function checksum(bytes){
  let sum=1,total=0
  for(const byte of bytes){
    sum=(sum+byte)%65521
    total=(total+sum)%65521
  }
  return (total<<16|sum)>>>0
}

class Writer {
  data=[]
  number(value){
    if(!Number.isSafeInteger(value)||value<0)throw Error('无效同步整数')
    while(value>=128){
      this.data.push(128|value&127)
      value=Math.floor(value/128)
    }
    this.data.push(value)
  }
  json(value){
    const bytes=encoder.encode(JSON.stringify(value))
    this.number(bytes.length)
    for(const byte of bytes)this.data.push(byte)
  }
  change(before,after){
    if(before===after)return false
    if(before&&after&&typeof before==='object'&&typeof after==='object'&&Array.isArray(before)===Array.isArray(after)){
      const keys=Object.keys(after),previous=Object.keys(before)
      if(keys.length===previous.length&&keys.every((key,index)=>key===previous[index])){
        const start=this.data.length
        this.number(1)
        for(const [index,key] of keys.entries()){
          const offset=this.data.length
          this.number(index+1)
          if(!this.change(before[key],after[key]))this.data.length=offset
        }
        if(this.data.length===start+1){this.data.length=start;return false}
        this.number(0)
        return true
      }
    }
    if(Number.isSafeInteger(after)&&after>=0&&after<0xffffffff)this.number(after+2)
    else {this.number(0);this.json(after)}
    return true
  }
}

class Reader {
  constructor(bytes){
    this.bytes=bytes
    this.offset=0
  }
  number(){
    let value=0
    for(let scale=1;scale<=2**49;scale*=128){
      const byte=this.bytes[this.offset++]
      if(byte===undefined)throw Error('同步包截断')
      value+=scale*(byte&127)
      if(byte<128&&Number.isSafeInteger(value))return value
    }
    throw Error('同步整数溢出')
  }
  take(length){
    const start=this.offset
    this.offset+=length
    if(this.offset>this.bytes.length)throw Error('同步长度错误')
    return this.bytes.subarray(start,this.offset)
  }
  json(){
    return JSON.parse(decoder.decode(this.take(this.number())))
  }
  change(before){
    const tag=this.number()
    if(tag===0)return this.json()
    if(tag>=2)return tag-2
    const keys=Object.keys(before)
    const result=Array.isArray(before)?before.slice():{...before}
    for(let index=this.number();index;index=this.number()){
      const key=keys[index-1]
      if(key===undefined)throw Error('状态基线错误')
      result[key]=this.change(before[key])
    }
    return result
  }
  slot(capacity){
    const slot=this.number()
    if(slot>=capacity)throw Error('实体槽位越界')
    return slot
  }
}

export function encodeFrame({epoch,full,roster,previousRoster,focus,previous,stats,land,add,remove,update,shots,positions}){
  const writer=new Writer()
  writer.number(PROTOCOL)
  writer.number(full?FULL:0)
  writer.number(epoch)
  writer.number(positions.byteLength)
  if(roster&&writer.change(previousRoster,roster))writer.data[1]|=ROSTER
  if(focus){writer.data[1]|=FOCUS;writer.json(focus)}
  if(stats&&writer.change(previous,stats))writer.data[1]|=STATS
  if(land.length){
    writer.data[1]|=LAND
    writer.number(land.length/2)
    let last=-1
    for(let index=0;index<land.length;index+=2){
      const key=land[index],owner=land[index+1]
      const value=owner<0?-2*owner-1:2*owner
      writer.number((key-last-1)*64+Math.min(63,value))
      if(value>=63)writer.number(value)
      last=key
    }
  }
  if(add.length||remove.length||update.length){
    writer.data[1]|=ENTITIES
    writer.number(remove.length)
    for(const slot of remove)writer.number(slot)
    writer.number(add.length)
    for(const [slot,id,owner,kind,hp,flags] of add){
      writer.number(slot)
      writer.number(id)
      writer.number(owner)
      writer.number(kinds.indexOf(kind))
      writer.number(hp)
      writer.number(flags)
    }
    writer.number(update.length/3)
    for(let index=0;index<update.length;index+=3){
      const hp=update[index+1],flags=update[index+2]
      writer.number(update[index])
      writer.number(hp*2+Number(!!flags))
      if(flags)writer.number(flags)
    }
  }
  if(shots.length){
    writer.data[1]|=SHOTS
    writer.number(shots.length/2)
    for(const value of shots)writer.number(value)
  }
  const bytes=new Uint8Array(writer.data.length+positions.byteLength+4)
  bytes.set(writer.data)
  bytes.set(new Uint8Array(positions),writer.data.length)
  new DataView(bytes.buffer).setUint32(bytes.length-4,checksum(bytes.subarray(0,-4)),true)
  return bytes.buffer
}

export class FrameReader {
  decode(buffer){
    const bytes=new Uint8Array(buffer,0,buffer.byteLength-4)
    if(checksum(bytes)!==new DataView(buffer).getUint32(bytes.length,true))throw Error('同步校验失败')
    const reader=new Reader(bytes)
    if(reader.number()!==PROTOCOL)throw Error('同步协议不匹配')
    const flags=reader.number(),full=!!(flags&FULL),epoch=reader.number()
    if(!full&&this.epoch!==epoch)throw Error('缺少同步快照')
    const length=reader.number()
    const positionHeader=new DataView(buffer,bytes.length-length,length)
    const capacity=positionHeader.getUint16(2,true)
    const stream=full?new PositionStream(capacity):this.stream
    if(!capacity||positionHeader.getUint32(4,true)!==stream.seq+1)throw Error('同步序列不连续')
    const roster=flags&ROSTER?reader.change(full?null:this.roster):null
    const focus=flags&FOCUS?reader.json():null
    const stats=flags&STATS?reader.change(full?null:this.stats):null
    if(full&&(!roster||!focus||!stats))throw Error('同步快照不完整')
    const land=[],remove=[],add=[],update=[],shots=[]
    if(flags&LAND){
      let key=-1
      for(let count=reader.number();count>0;count--){
        const change=reader.number()
        key+=1+Math.floor(change/64)
        const value=change%64===63?reader.number():change%64
        if(key>=size)throw Error('地块越界')
        land.push(key,value%2?-(value+1)/2:value/2)
      }
    }
    if(flags&ENTITIES){
      for(let count=reader.number();count>0;count--)remove.push(reader.slot(capacity))
      for(let count=reader.number();count>0;count--){
        const slot=reader.slot(capacity),id=reader.number(),owner=reader.number(),kind=kinds[reader.number()]
        if(!kind)throw Error('未知实体')
        add.push([slot,id,owner,kind,reader.number(),reader.number()])
      }
      for(let count=reader.number();count>0;count--){
        const slot=reader.slot(capacity),status=reader.number()
        update.push(slot,Math.floor(status/2),status%2?reader.number():0)
      }
    }
    if(flags&SHOTS){
      for(let count=reader.number();count>0;count--)shots.push(reader.slot(capacity),reader.slot(capacity))
    }
    if(reader.offset+length!==bytes.length)throw Error('同步帧长度不匹配')
    stream.grow(capacity)
    const positions=stream.decode(buffer.slice(reader.offset,bytes.length))
    this.epoch=epoch
    this.stream=stream
    if(roster)this.roster=roster
    if(stats)this.stats=stats
    return {full,roster,focus,stats,land,capacity:full?capacity:0,remove,add,update,shots,positions,tick:stream.tick}
  }
}
