import {MathUtils} from 'three'

export class March {
  constructor(){
    this.clear()
  }

  clear(){
    this.steps=new WeakMap()
  }

  sample(unit,now){
    let step=this.steps.get(unit)
    if(!step){
      step={last:now,speed:unit.weight,brake:0}
      this.steps.set(unit,step)
    }
    if(step.last===now)return step
    const elapsed=Math.min(.1,(now-step.last)*.001)
    step.brake=Math.min(1,step.brake*Math.exp(-elapsed*11)+Math.max(0,step.speed-unit.weight))
    step.speed=unit.weight
    step.last=now
    return step
  }
}

export function gait(attribute,index,kind,phase,speed,clock,brake,attack,impact){
  const cart=kind==='siege',horse=kind==='rider'||kind==='beast'
  const sway=Math.sin(phase)
  const flight=Math.abs(sway)
  const push=Math.max(0,1-3.6*flight)*speed
  const height=kind==='beast'?.075:cart?.047:horse?.32:.44
  const hop=height*speed*Math.max(0,1.12*flight-.12)
  const spring=(.064*flight*speed-.15*push)*(cart?.17:horse?.58:1)
  const idle=cart?0:.033*Math.sin(clock*3.75)*(1-speed)
  const stretch=1+spring+idle-.12*brake-.17*impact
  const rock=cart?0:sway*speed*(horse?.056:.166)
  const follow=cart?-.33*attack:.29*brake+.11*attack
  attribute.setXYZW(index,hop+1.8*Math.max(0,idle),stretch,rock,follow-.27*impact)
}

export function rebound(age){
  if(age>=.56)return 0
  return Math.exp(-age*7.8)*Math.cos(age*26)
}

export class CanopyMotion {
  constructor(){
    this.first=new Int32Array(128*94)
    this.next=new Int32Array(8192)
    this.serial=0
    this.changed=new Set()
    this.clear()
  }
  clear(){
    this.serial++
    this.last=-Infinity
    this.moving=false
  }
  update(items,legions,time,span,effects){
    const near=span<180
    const interval=span<90?16:33
    if(time-this.last<interval)return
    const delta=Math.min(.08,(time-this.last)*.001)
    this.last=time
    const queue=legions.queue
    if((!near||!queue.length)&&!this.moving)return
    this.first.fill(-1)
    if(near)for(let index=0;index<queue.length;index++){
      const cell=legions.gridIndex[index]
      this.next[index]=this.first[cell]
      this.first[cell]=index
    }
    this.moving=false
    this.changed.clear()
    for(const item of items){
      if(item.serial!==this.serial){
        item.serial=this.serial
        item.pressure=0
        item.exited=-Infinity
        item.dirX=item.dirZ=0
      }
      let closest=21,leader
      if(near){
        const cell=item.cell
        for(let row=cell-128;row<=cell+128;row+=128){
          for(let column=row-1;column<=row+1;column++){
            let count=0
            for(let index=this.first[column];index>=0&&count<12;index=this.next[index],count++){
              const unit=queue[index]
              const distance=(unit.x-item.x)**2+(unit.z-item.z)**2
              if(distance<closest){closest=distance;leader=unit}
            }
          }
        }
      }
      const amount=1-MathUtils.smoothstep(closest,3,21)
      if(amount>.01){
        if(item.pressure<.32&&amount>.32&&item.tree&&effects&&time-(item.shed??-Infinity)>760){
          effects.leaves(item,leader.heading)
          item.shed=time
        }
        const follow=1-Math.exp(-delta*19)
        item.dirX=MathUtils.lerp(item.dirX,Math.sin(leader.heading),follow)
        item.dirZ=MathUtils.lerp(item.dirZ,Math.cos(leader.heading),follow)
        item.pressure=MathUtils.lerp(item.pressure,amount,follow)
        item.peak=item.pressure
        item.exited=time
      }else{
        if(!item.pressure&&time-item.exited>560)continue
        item.pressure=(item.peak||0)*rebound((time-item.exited)*.001)
      }
      const bend=item.pressure
      this.moving=true
      const matrix=item.mesh.instanceMatrix
      const offset=item.slot*16,scale=item.scale
      matrix.array[offset]=matrix.array[offset+10]=scale*(1-.19*bend)
      matrix.array[offset+5]=scale*(1-.77*bend)
      matrix.array[offset+4]=scale*bend*item.dirX*.48
      matrix.array[offset+6]=scale*bend*item.dirZ*.48
      this.changed.add(item.mesh)
    }
    for(const mesh of this.changed){
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0,mesh.count*16)
      mesh.instanceMatrix.needsUpdate=true
    }
  }
}
