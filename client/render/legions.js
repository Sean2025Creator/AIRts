import {
  InstancedMesh, MeshLambertMaterial, InstancedBufferAttribute, Matrix4, Color, Vector3,
  DynamicDrawUsage, MathUtils, BoxGeometry
} from 'three'
import {blocks} from './models.js'
import {STATS} from '../../common.js'

const forms={guard:25,heavy:25,pike:25,archer:25,crossbow:25,rider:12,siege:1,engineer:9}
const budgets=[450,1450,2700]
const midBudgets=[10000,22000,36000]
const nearRange=[65,110,155]
const midRange=[170,241,293]
const maxUnits=8192
const white=new Color('#ffffff')
const stable=new Color('#e7c98e')
const border=8

export function strength(kind,health){
  const full=forms[kind]??1
  return Math.max(0,Math.min(full,Math.ceil(full*health/STATS[kind].hp)))
}

export function ranks(kind){
  const result=[]
  if(!forms[kind])return [{east:0,south:0,row:0,priority:0}]
  const ranged=kind==='archer'||kind==='crossbow'
  const rows=kind==='rider'?[1,2,4,5]:kind==='siege'?[1]:kind==='engineer'?[3,3,3]:
    ranged?[8,9,8]:[5,5,5,5,5]
  for(let row=0;row<rows.length;row++){
    for(let column=0;column<rows[row];column++){
      const side=column-(rows[row]-1)*.5
      const front=(rows.length-1)*.5-row
      const east=side*(kind==='rider'?1.03:ranged?.71:.87)
      const south=front*(kind==='rider'?1.28:.93)
      result.push({east,south,row,priority:side*side+front*front-.39*front})
    }
  }
  return result.sort((first,second)=>first.priority-second.priority)
}
const patterns=Object.fromEntries(Object.keys(forms).map(kind=>[kind,ranks(kind)]))

function batch(scene,geometry,material,capacity){
  const mesh=new InstancedMesh(geometry,material,capacity)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.setColorAt(0,white)
  mesh.instanceColor.setUsage(DynamicDrawUsage)
  mesh.frustumCulled=false
  mesh.count=0
  scene.add(mesh)
  return mesh
}

function soldierShape(){
  const {box,finish}=blocks()
  box('#273642',0,.32,0,.76,.67,.44)
  box('#ffffff',0,1,0,.9,.86,.62)
  box('#e5b583',0,1.61,0,.73,.51,.65)
  box('#263442',0,1.96,0,.95,.32,.85)
  box('#ffffff',0,2.16,-.18,.22,.25,.27)
  box('#a47848',.59,1.36,.16,.105,2.64,.1,-.12)
  return finish()
}

function mountedShape(siege){
  const {box,finish}=blocks()
  if(siege){
    box('#7e4c36',0,.76,0,2,.65,2.8)
    box('#ffffff',0,1.44,0,1.73,.86,.54)
    box('#563b2c',0,2,0,.39,2.54,.42)
    box('#39414c',0,3.23,0,.74,.74,.74)
    for(const side of [-1,1])box('#39414c',side,.46,0,.29,.87,2.27)
  }else{
    box('#644232',0,.72,0,1,1.5,2.13)
    box('#8c5432',0,1.89,1,.69,1.48,.71)
    box('#ffffff',0,1.93,0,1.09,1.42,1.08)
    box('#263442',0,2.91,0,.91,.61,.84)
    box('#ffffff',0,3.35,0,.26,.43,.39)
    box('#a47848',.84,2.25,.17,.12,3.68,.13)
  }
  return finish()
}

function standardShape(){
  const {box,finish}=blocks()
  box('#503123',0,1.31,0,.065,2.7,.065)
  box('#f5cc7c',0,2.77,0,.105,.21,.105)
  for(let strip=0;strip<6;strip++){
    box('#ffffff',.09+strip*.17,2.09,0,.175,1.01-strip*.045,.04)
    box('#f2d597',.09+strip*.17,2.57-strip*.022,0,.175,.058,.064)
  }
  box('#fce4ae',.46,2.12,0,.35,.35,.082,Math.PI/4)
  box('#512c20',.46,2.12,0,.18,.18,.096,Math.PI/4)
  return finish()
}

export function characterInk(shader,night,mask='1.'){
  if(!shader.fragmentShader.includes('#include <opaque_fragment>'))return
  shader.uniforms.night=night
  const fields='varying vec3 rimTint;\n'
  const camp=mask==='actor'
  shader.vertexShader=fields+(camp?'attribute float actor;\n':'')+shader.vertexShader.replace('#include <color_vertex>',`
    #include <color_vertex>
    vec3 faction=vec3(1.);
    #ifdef USE_INSTANCING_COLOR
      faction=instanceColor;
    #endif
    faction/=max(.12,max(max(faction.r,faction.g),faction.b));
    rimTint=mix(vec3(.73,.82,.95),faction,.46)*${mask};
  `)
  shader.fragmentShader=fields+'uniform float night;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
    float silhouette=1.-abs(dot(normal,normalize(vViewPosition)));
    float edge=smoothstep(.08,.58,silhouette);
    outgoingLight=mix(outgoingLight,vec3(.0015,.0012,.001),edge*.96);
    float rim=smoothstep(.20,.89,silhouette);
    outgoingLight+=rimTint*night*(.034*edge+.086*rim);
    #include <opaque_fragment>`)
}

function animatedMaterial(clock,banner,night){
  const material=new MeshLambertMaterial({vertexColors:true})
  material.customProgramCacheKey=()=>banner?'command-banner':'marching-ranks'
  material.onBeforeCompile=shader=>{
    shader.uniforms.clock=clock
    shader.vertexShader='uniform float clock; attribute vec2 beat;\n'+shader.vertexShader
      .replace('#include <color_vertex>',`#include <color_vertex>
        if(color.b<.97)vColor.rgb=color.rgb;`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        ${banner?`
          float flex=max(0.,position.x);
          transformed.z+=flex*(.17*sin(clock*4.3+beat.x-flex*3.1)+.07*cos(clock*6.+beat.x));
          transformed.y+=flex*.075*sin(clock*3.9+beat.x);
          transformed.x+=beat.y*.045*position.y*sin(clock*9.+beat.x);
        `:`
          float stride=sin(beat.x)*beat.y;
          float squish=beat.y*max(0.,1.-3.6*abs(sin(beat.x)));
          transformed.y=position.y*(1.-.14*squish)+.42*abs(stride);
          transformed.x+=.15*stride*position.y;
          transformed.z+=.097*stride*(1.5-position.y);
        `}`)
    characterInk(shader,night,banner?'0.':'1.')
  }
  return material
}

function upload(mesh){
  mesh.visible=mesh.count>0
  if(!mesh.visible)return
  for(const attribute of [mesh.instanceMatrix,mesh.instanceColor,mesh.geometry.attributes.beat]){
    if(!attribute)continue
    attribute.clearUpdateRanges()
    attribute.addUpdateRange(0,mesh.count*attribute.itemSize)
    attribute.needsUpdate=true
  }
}

function put(mesh,matrix,color){
  const slot=mesh.count++
  mesh.setMatrixAt(slot,matrix)
  mesh.setColorAt(slot,color)
  return slot
}

export class Legions {
  constructor(scene,night={value:0}){
    this.clock={value:0}
    const march=animatedMaterial(this.clock,false,night)
    this.troops=batch(scene,soldierShape(),march,midBudgets[2])
    this.riders=batch(scene,mountedShape(false),march,12000)
    this.engines=batch(scene,mountedShape(true),march,6000)
    this.flags=batch(scene,standardShape(),animatedMaterial(this.clock,true,night),maxUnits)
    for(const mesh of [this.troops,this.riders,this.engines,this.flags]){
      mesh.geometry.setAttribute('beat',new InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count*2),2).setUsage(DynamicDrawUsage))
    }
    this.rows=batch(scene,new BoxGeometry(),new MeshLambertMaterial(),maxUnits*5)
    this.batches=[this.troops,this.riders,this.engines,this.flags,this.rows]
    this.matrix=new Matrix4()
    this.point=new Vector3()
    this.tint=new Color()
    this.occupied=new Uint16Array(128*94)
    this.queue=[]
    this.positions=new Float32Array(maxUnits*25*3)
    this.counts=new Uint8Array(maxUnits)
    this.gridIndex=new Uint16Array(maxUnits)
    this.states=new WeakMap()
    this.sizes=new Float32Array(maxUnits)
    this.clear()
  }

  clear(){
    this.counts.fill(0)
    this.states=new WeakMap()
    this.queue.length=0
    for(const mesh of this.batches)mesh.count=0
  }

  loss(view,unit,newHealth){
    if(view.overview||unit.x==null)return
    const state=this.states.get(unit)
    const index=state?.index
    if(index==null||this.queue[index]!==unit)return
    const survivors=strength(unit.kind,newHealth)
    const previous=Math.min(this.counts[index],strength(unit.kind,unit.hp))
    for(let member=survivors;member<previous;member++){
      const offset=(index*25+member)*3
      view.effects.dissolves.capture(state.mesh,state.first+member,view.daylight.tier)
      view.effects.disperse(view,this.positions[offset],this.positions[offset+1],this.positions[offset+2])
    }
  }

  begin(now){
    const seconds=now*.001
    this.ease=this.clock.value?1-Math.exp(-13*Math.max(0,seconds-this.clock.value)):1
    this.clock.value=seconds
    this.queue.length=0
    this.occupied.fill(0)
    this.nearCount=0
    this.midCount=0
    this.members=0
    for(const mesh of this.batches)mesh.count=0
  }

  queueUnit(unit){
    const offset=this.queue.length
    if(offset>=maxUnits)return
    let state=this.states.get(unit)
    if(!state){
      state={index:offset,compression:1}
      this.states.set(unit,state)
    }
    state.index=offset
    const cell=Math.floor(unit.z/border)*128+Math.floor(unit.x/border)
    this.gridIndex[offset]=cell
    this.occupied[cell]++
    this.queue.push(unit)
  }

  draw(view,drawMember){
    const {land,center,span,daylight}=view
    const tier=daylight.tier
    const matrix=this.matrix
    const rangeScale=MathUtils.clamp(span/173,1,2.3)
    for(let index=0;index<this.queue.length;index++){
      const unit=this.queue[index]
      const {kind,owner,heading,id}=unit
      const positions=patterns[kind]
      const count=strength(kind,unit.hp)
      this.members+=count
      const base=index*25*3
      const color=view.colors.get(owner)??stable
      const distance=Math.hypot(unit.x-center.x,unit.z-center.z)
      const range=span+distance*.47
      const group=kind==='siege'?this.engines:kind==='rider'?this.riders:this.troops
      const high=(range<nearRange[tier]||group!==this.troops)&&
        this.nearCount+count<=budgets[tier]&&range<225
      const far=!high&&(range>midRange[tier]||this.midCount+count>midBudgets[tier]||
        group.count+count>group.instanceMatrix.count)
      const compact=this.occupied[this.gridIndex[index]]
      const grid=Math.round(unit.x*.5)+Math.round(unit.z*.5)*513
      const river=land.river[grid]
      const state=this.states.get(unit)
      const shrink=compact>5?.54:compact>2?.71:compact>1?.85:1
      state.compression=MathUtils.lerp(state.compression,shrink,this.ease)
      const squeeze=Math.min(MathUtils.lerp(.56,1,MathUtils.smoothstep(river,4,9)),state.compression)
      const foot=kind==='siege'?.88:kind==='rider'?.44:.5
      const size=foot*(.55+.45*squeeze) * (kind==='rider'?1.04:1)
      this.sizes[index]=size
      const cosine=Math.cos(heading),sine=Math.sin(heading)
      const level=land.height(unit.x,unit.z)
      const spread=(.12+.88*squeeze)*(1-.13*Math.min(1,Math.abs(unit.bank||0)))
      if(far){
        const rows=Math.ceil(count/5)
        this.tint.copy(color).multiplyScalar(.69)
        for(let row=0;row<rows;row++){
          const advance=(row-(rows-1)*.5)*.83*spread
          matrix.makeRotationY(heading).scale(this.point.set(Math.min(5,count-row*5)*.79*spread,.93*rangeScale,.54*spread))
          matrix.setPosition(unit.x+sine*advance,level+.46*rangeScale,unit.z+cosine*advance)
          put(this.rows,matrix,this.tint)
        }
        this.counts[index]=0
      }else{
        this.counts[index]=count
        state.mesh=high?view.models?.[kind]:group
        state.first=state.mesh?.count??0
        if(high)this.nearCount+=count
        else this.midCount+=count
        let originX=unit.x,originZ=unit.z
        if(river<8&&land.channel){
          for(const bridge of land.channel.crossings){
            const deltaX=unit.x-bridge.east,deltaZ=unit.z-bridge.south
            if(deltaX*deltaX+deltaZ*deltaZ>74)continue
            const alongX=Math.sin(bridge.angle),alongZ=Math.cos(bridge.angle)
            const offset=deltaX*alongX+deltaZ*alongZ
            if(Math.abs(offset)>4.2)continue
            const align=(MathUtils.clamp(offset,-.44,.44)-offset)*(1-MathUtils.smoothstep(river,4.5,8))
            originX+=alongX*align
            originZ+=alongZ*align
            break
          }
        }
        for(let member=0;member<count;member++){
          const spot=positions[member]
          const stride=unit.phase+spot.row*.33+Math.sin(member*4.1)*.49
          const sway=kind==='siege'?0:.043*Math.sin(stride)*unit.weight
          const lateral=spot.east*spread+sway,longitudinal=spot.south*spread
          let east=originX+lateral*cosine+longitudinal*sine
          let south=originZ+longitudinal*cosine-lateral*sine
          let height=land.height(east,south)
          if(height<=0&&level>0){
            east=(originX+east)*.5
            south=(originZ+south)*.5
            height=land.height(east,south)
            if(height<=0){east=originX;south=originZ;height=level}
          }
          const coords=base+member*3
          this.positions[coords]=east
          this.positions[coords+1]=height+size
          this.positions[coords+2]=south
          if(high){
            drawMember(view,unit,size,this.clock.value*1000,east,south,member,spot.row)
          }else{
            matrix.makeRotationY(heading).scale(this.point.setScalar(size*rangeScale))
            matrix.setPosition(east,height,south)
            const slot=put(group,matrix,color)
            group.geometry.attributes.beat.setXY(slot,stride,kind==='siege'?0:unit.weight)
          }
        }
      }
      if(count&&this.flags.count<maxUnits){
        const flutter=1+.09*Math.sin(id)
        const flagScale=flutter*rangeScale*(.8+.2*squeeze)
        matrix.makeScale(flagScale,flagScale,flagScale)
        if(!far){
          const offset=(index*25)*3
          matrix.setPosition(this.positions[offset],this.positions[offset+1]-size+.1,this.positions[offset+2])
        }else matrix.setPosition(unit.x,level+.1,unit.z)
        const slot=put(this.flags,matrix,color)
        this.flags.geometry.attributes.beat.setXY(slot,id+unit.bank*.96,unit.weight)
      }
    }
    for(const mesh of this.batches)upload(mesh)
  }

  pick(view,east,south){
    const {camera,focalPixels}=view
    let chosen=null,closest=Infinity
    const point=this.point
    for(let index=0;index<this.queue.length;index++){
      const unit=this.queue[index]
      const high=this.counts[index]
      const size=this.sizes[index]
      point.set(unit.x,view.land.height(unit.x,unit.z)+size,unit.z).applyMatrix4(camera.matrixWorldInverse)
      if(point.z>=-camera.near)continue
      const pixels=focalPixels/-point.z
      point.applyMatrix4(camera.projectionMatrix)
      const gap=Math.hypot((point.x+1)*innerWidth*.5-east,(1-point.y)*innerHeight*.5-south)
      if(gap>Math.max(9,6.5*pixels))continue
      if(!high){
        if(gap<closest){chosen=unit;closest=gap}
        continue
      }
      for(let member=0;member<high;member++){
        point.fromArray(this.positions,(index*25+member)*3).project(camera)
        const delta=Math.hypot((point.x+1)*innerWidth*.5-east,(1-point.y)*innerHeight*.5-south)
        if(delta<closest&&delta<Math.max(5,pixels*size*(unit.kind==='siege'?2.1:1.33))){
          chosen=unit
          closest=delta
        }
      }
    }
    return chosen
  }
}
