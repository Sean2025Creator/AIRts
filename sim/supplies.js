import {STEP,SUPPLIES,generator} from '../common.js'
import {chronicle} from './standings.js'

const second=1000/STEP
const delay=30*second,period=60*second,duration=35*second

export function advanceBeastEvent(world){
  const {era,tick,seed}=world
  if(era.beastOpen)return
  if(era.beastAt==null){
    const random=generator(Math.imul(seed,0x9e3779b1)^Math.imul(era.number,0x85ebca6b))
    era.beastAt=era.start+(300+Math.floor(random()*30))*second
  }
  if(tick<era.beastAt)return
  era.beastOpen=true
  chronicle(world,'山海异动 · 各国可开始供养撼岳兽')
}

export function supplySchedule({seed,tick,era}){
  if(!era.contested)return null
  const first=era.start+delay
  const round=Math.max(0,Math.floor((tick-first+period-duration)/period))
  const start=first+round*period
  const deck=Object.keys(SUPPLIES)
  const block=Math.floor(round/deck.length)
  const random=generator(Math.imul(seed,0x9e3779b1)^Math.imul(era.number,0x539c59a1)^Math.imul(block,0x85ebca6b))
  const position=round%deck.length
  let kind
  for(let draw=0;draw<=position;draw++)kind=deck.splice(Math.floor(random()*deck.length),1)[0]
  return {kind,start,end:start+duration}
}

export function advanceSupplies(world){
  const event=supplySchedule(world)
  world.order=event&&world.tick>=event.start?event.kind:null
  if(!event||event.start!==world.tick)return
  const {name,wood,coin,ore,bonus}=SUPPLIES[event.kind]
  for(const team of world.teams){
    if(team.eliminated||team.inactive)continue
    team.wood=Math.min(9999,team.wood+wood)
    team.coin=Math.min(9999,team.coin+coin)
    team.ore=Math.min(9999,team.ore+ore)
    world.record(team,name+'补给 · 木 +'+wood+' 钱 +'+coin+' 铁 +'+ore)
  }
  chronicle(world,name+' · '+bonus+'，持续 '+duration/second+' 秒')
}
