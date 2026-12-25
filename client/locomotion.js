import {STEP,STATS,BLUEPRINT,MARCH_MULTIPLIER} from '../common.js'
import {keyOf} from '../land.js'
import {walk} from '../atlas.js'

const baseDelay=240, maxPrediction=100, historyLength=6
const clamp=(value,low,high)=>Math.max(low,Math.min(high,value))
const quarterTurn={worker:120,engineer:120,archer:150,crossbow:150,heavy:260,rider:320,siege:450,beast:380}
const cycleLength={heavy:2.45,rider:4.5,siege:2*Math.PI*.58,beast:6.4}
const wrap=angle=>Math.atan2(Math.sin(angle),Math.cos(angle))

function tangent(before,after){
  return before*after>0?2*before*after/(before+after):0
}

export class Locomotion {
  frames=[]
  walls=new Map()
  delay=baseDelay
  jitter=0
  time=0

  push(tick,positions,entities,now=performance.now()){
    const time=tick*STEP
    const previous=this.frames.at(-1)
    if(!previous){
      this.time=time-baseDelay
      this.last=now
      this.offset=now-time
    }else{
      const drift=now-time-this.offset
      const error=Math.abs(now-this.arrival-(time-previous.time))
      this.jitter=Math.max(this.jitter*.9,error)
      this.delay=baseDelay+clamp(this.jitter-40,0,100)
      this.offset+=clamp(drift,-12,3)
    }
    this.arrival=now
    this.frames.push({time,positions})
    if(this.frames.length>historyLength)this.frames.shift()
    this.walls.clear()
    for(const item of entities){
      if(!item)continue
      const index=item.slot*2
      const east=positions[index]/32,south=positions[index+1]/32
      const stats=STATS[item.kind]
      if(!stats){
        item.x=east
        item.z=south
        if(!(item.flags&1)&&BLUEPRINT[item.kind]?.barrier)this.walls.set(keyOf(east,south),item)
      }else if(item.toX==null||Math.hypot(east-item.toX,south-item.toZ)>Math.max(4,stats.speed*(time-previous.time)*(MARCH_MULTIPLIER+1)/1000)){
        item.born=time
        item.x=east
        item.z=south
        item.heading=item.facing=0
        item.reversing=0
        item.turnRate=item.weight=item.bank=0
        item.phase=item.kind==='siege'?0:item.id%6
        item.attack=null
      }
      item.toX=east
      item.toZ=south
    }
  }

  advance(now){
    const frames=this.frames
    if(!frames.length)return
    const elapsed=Math.max(0,now-this.last)
    this.last=Math.max(now,this.last)
    const target=now-this.offset-this.delay
    const newest=frames.at(-1).time
    const drift=target-(this.time+elapsed)
    this.resume=elapsed>500||Math.abs(drift)>500
    const adjustment=clamp(drift,-elapsed*.08,elapsed*.08)
    this.time=Math.max(this.time,Math.min(newest+maxPrediction,this.resume?target:this.time+elapsed+adjustment))
    this.seconds=Math.min(elapsed,80)*.001
    this.follow=this.resume?1:1-Math.exp(-elapsed/48)
    this.easeIn=1-Math.exp(-this.seconds*23)
    this.easeOut=1-Math.exp(-this.seconds*18)
    let index=1
    while(index<frames.length-1&&frames[index].time<this.time)index++
    this.before=frames[index-2]
    this.start=frames[index-1]
    this.end=frames[index]??this.start
    this.next=frames[index+1]
    const duration=this.duration=Math.max(1,this.end.time-this.start.time)
    const progress=this.progress=clamp((this.time-this.start.time)/duration,0,1)
    this.curve=progress*(1-progress)*(1-progress)
    const late=clamp(this.time-newest,0,maxPrediction)
    this.prediction=late*(1-late/(2*maxPrediction))/duration
  }

  allowed(east,south,owner){
    const key=keyOf(east,south),wall=this.walls.get(key)
    return walk[key]&&(!wall||wall.kind==='gate'&&wall.owner===owner)
  }

  sample(item){
    const {before,start,end,next,progress,duration,seconds}=this
    if(!end||start.time<item.born||end===start||this.time<start.time)return
    const index=item.slot*2
    const east=start.positions[index]/32,south=start.positions[index+1]/32
    const deltaEast=end.positions[index]/32-east,deltaSouth=end.positions[index+1]/32-south
    const length=Math.sqrt(deltaEast*deltaEast+deltaSouth*deltaSouth)
    const linearEast=east+progress*deltaEast,linearSouth=south+progress*deltaSouth
    let targetEast=linearEast,targetSouth=linearSouth
    const speed=STATS[item.kind].speed
    if(length>.001){
      if(before&&before.time>=item.born){
        const ratio=duration/(start.time-before.time)
        const priorEast=(east-before.positions[index]/32)*ratio
        const priorSouth=(south-before.positions[index+1]/32)*ratio
        targetEast+=this.curve*(tangent(priorEast,deltaEast)-deltaEast)
        targetSouth+=this.curve*(tangent(priorSouth,deltaSouth)-deltaSouth)
      }
      const coast=Math.min(this.prediction,speed*.05/length)
      targetEast+=deltaEast*coast
      targetSouth+=deltaSouth*coast
      if(!this.allowed(targetEast,targetSouth,item.owner)){
        targetEast=linearEast
        targetSouth=linearSouth
      }
    }
    const moving=length>Math.max(.12,speed*duration*.00038)
    const reversing=moving&&deltaEast*Math.sin(item.heading)+deltaSouth*Math.cos(item.heading)<-.55*length
    item.reversing=reversing?item.reversing+seconds:0
    const oldEast=item.x,oldSouth=item.z
    const follow=Math.max(this.follow*(reversing?.53:1),1-speed*.1/Math.max(.001,Math.abs(targetEast-oldEast),Math.abs(targetSouth-oldSouth)))
    item.x=oldEast+(targetEast-oldEast)*follow
    item.z=oldSouth+(targetSouth-oldSouth)*follow
    if(!this.allowed(item.x,item.z,item.owner)){
      item.x=targetEast
      item.z=targetSouth
    }
    const distance=this.resume?0:Math.sqrt((item.x-oldEast)**2+(item.z-oldSouth)**2)
    const rate=distance/Math.max(.001,seconds)
    if(moving&&(!reversing||item.reversing>.065)){
      let direction=Math.atan2(deltaEast,deltaSouth)
      if(next&&progress>.6){
        const aheadEast=next.positions[index]/32-east-deltaEast
        const aheadSouth=next.positions[index+1]/32-south-deltaSouth
        if(aheadEast*aheadEast+aheadSouth*aheadSouth>.09){
          const bend=wrap(Math.atan2(aheadEast,aheadSouth)-direction)
          if(Math.abs(bend)<2.35)direction+=bend*(progress-.6)
        }
      }
      item.facing=direction
    }
    const aim=item.attack
    if(aim&&this.time>=aim.from-200&&this.time<aim.from+115){
      item.facing=Math.atan2(aim.end.x-item.x,aim.end.z-item.z)
    }
    if(item.heading!==item.facing||item.turnRate){
      const durationSeconds=(quarterTurn[item.kind]??180)*.001
      const limit=2.1/durationSeconds
      let turn=wrap(item.facing-item.heading)
      if(Math.abs(turn)>3&&item.turnRate*turn<0)turn-=Math.sign(turn)*Math.PI*2
      const desired=clamp(turn*5/durationSeconds,-limit,limit)
      item.turnRate+=clamp(desired-item.turnRate,-limit*seconds*28,limit*seconds*28)
      const step=item.turnRate*seconds
      if(step*turn>=0&&Math.abs(step)>=Math.abs(turn)){
        item.heading=item.facing
        item.turnRate=0
      }else item.heading+=step
      item.bank=item.turnRate/limit
    }
    const weight=rate<.12*speed?0:clamp(rate/speed,0,1)
    item.weight+=(weight-item.weight)*(weight>item.weight?this.easeIn:this.easeOut)
    item.phase=(item.phase+distance*2*Math.PI/(cycleLength[item.kind]??2.1))%(2*Math.PI)
  }
}
