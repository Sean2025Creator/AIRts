import {
  InstancedMesh,PlaneGeometry,MeshBasicMaterial,ShaderMaterial,InstancedBufferAttribute,
  MathUtils,Color,Object3D,DynamicDrawUsage,DoubleSide,NormalBlending,IcosahedronGeometry,DodecahedronGeometry
} from 'three'
import {Dissolves,InkClouds} from './ink.js'
import {Ruins} from './ruins.js'
import {DISASTERS,STEP} from '../../common.js'

const wood=new Color('#663e2b')
const ink=new Color(0)
const leaf=new Color('#a6ac47')
const gold=new Color('#ffcf67'),fire=new Color('#f45621'),core=new Color('#fff6cb')
const melee=new Set(['guard','heavy','pike','rider','engineer','worker','beast'])
const impactHeight={hq:4.5,town:3.5,tower:4,wall:2.3,barracks:2.5,house:2.2,mill:3}
const limits=[180,640,1200]
const strokes=[44,114,192]

function brushLayer(){
  const plane=new PlaneGeometry(1,1)
  plane.setAttribute('stroke',new InstancedBufferAttribute(new Float32Array(192*4),4).setUsage(DynamicDrawUsage))
  const material=new ShaderMaterial({
    transparent:true,depthWrite:false,side:DoubleSide,forceSinglePass:true,
    vertexShader:`
      attribute vec4 stroke;
      varying vec2 canvasPoint;
      varying vec4 brush;
      void main(){
        brush=stroke;
        canvasPoint=uv*2.-1.;
        vec4 center=viewMatrix*instanceMatrix[3];
        vec2 across=instanceMatrix[0].xy;
        vec2 up=instanceMatrix[1].xy;
        center.xy+=across*position.x+up*position.y;
        gl_Position=projectionMatrix*center;
      }`,
    fragmentShader:`
      varying vec2 canvasPoint;
      varying vec4 brush;
      float fleck(vec2 cell){
        vec3 grain=fract(cell.xyx*vec3(.101,.113,.137));
        return fract(dot(grain,grain.yzx+33.3)*(grain.x+grain.y));
      }
      void main(){
        vec2 point=canvasPoint;
        float life=brush.x;
        float seed=brush.z;
        float stem=length(point);
        float grain=fleck(floor(point*vec2(23.,69.)+seed));
        float alpha=0.;
        if(brush.y<1.5){
          float curve=brush.y<.5?.68*(point.x*point.x-.42):.03*point.x;
          float edge=(point.y-curve)/max(.06,1.-point.x*point.x);
          float hairs=fleck(vec2(floor(edge*54.),seed));
          alpha=1.-smoothstep(.123,.37,abs(edge)+hairs*.09+grain*.047);
          alpha*=smoothstep(-1.,-.77,point.x)*(1.-smoothstep(.64,1.,point.x));
          if(hairs>.87&&point.x>-.42)alpha*=.12;
          float parallel=abs(edge+.36+.08*point.x);
          alpha+=.8*(1.-smoothstep(.011,.052,parallel))*smoothstep(-.88,.04,point.x);
          vec2 spatter=point*vec2(16.,12.);
          float dotSize=fleck(floor(spatter)+seed);
          if(dotSize>.76)alpha+=(1.-smoothstep(.035,dotSize*.22,length(fract(spatter)-.5)))
            *(1.-smoothstep(.44,.85,abs(edge)))*smoothstep(-.78,.4,point.x);
          alpha*=1.-smoothstep(life*4.-.89,life*4.-.79,point.x);
        }else if(brush.y<2.5){
          float bearing=atan(point.y,point.x);
          float spread=.51+.12*sin(7.*bearing+seed)+.08*sin(19.*bearing-seed)+.065*grain;
          alpha=1.-smoothstep(spread-.17,spread+.08,stem);
          alpha+=smoothstep(.88,.98,sin(bearing*31.+seed))*(1.-smoothstep(spread,.99,stem));
          alpha*=smoothstep(life*.64-.11,life*.64+.16,stem);
        }else if(brush.y>3.5){
          float angle=atan(point.y,point.x);
          float front=.76+.066*sin(angle*12.+seed)+.039*sin(angle*33.+seed)+grain*.035;
          alpha=(1.-smoothstep(.0,.084,abs(stem-front)))*(.25+.75*grain);
          alpha+=.53*(1.-smoothstep(.24,front,stem))*smoothstep(.13,.44,stem);
        }else{
          vec2 flow=point+.07*vec2(sin(point.y*14.+seed+life*5.),cos(point.x*12.-life*6.));
          float density=1.-length(flow)*1.47;
          for(int index=0;index<8;index++){
            float bearing=float(index)*2.4+seed;
            vec2 spot=vec2(sin(bearing),cos(bearing))*(.28+.55*life);
            density+=max(0.,1.-length(flow-spot)*(4.+float(index)*.7));
          }
          alpha=smoothstep(.03,.42,density+grain*.13-life*.19);
        }
        float erosion=smoothstep(life-.23,life+.12,.52+.48*grain);
        gl_FragColor=vec4(vec3(0.),clamp(alpha*brush.w*(1.-smoothstep(.45,1.,life))*erosion,0.,1.));
      }`
  })
  const mesh=new InstancedMesh(plane,material,192)
  mesh.frustumCulled=false
  mesh.renderOrder=3
  mesh.count=0
  return mesh
}

export class BattleEffects {
  constructor(scene){
    this.ordinaryBatch=new InstancedMesh(new DodecahedronGeometry(.5,0),new MeshBasicMaterial({color:0,fog:false}),2304)
    this.ordinaryBatch.instanceMatrix.setUsage(DynamicDrawUsage)
    this.ordinaryBatch.setColorAt(0,ink)
    this.ordinaryBatch.instanceColor.setUsage(DynamicDrawUsage)
    this.boulders=new InstancedMesh(new IcosahedronGeometry(.56,1),new MeshBasicMaterial({color:0,fog:false}),384)
    this.boulders.frustumCulled=false
    this.boulders.instanceMatrix.setUsage(DynamicDrawUsage)
    this.sparks=new InstancedMesh(new IcosahedronGeometry(.5,0),new MeshBasicMaterial({fog:false}),192)
    this.sparks.frustumCulled=false
    this.sparks.instanceMatrix.setUsage(DynamicDrawUsage)
    this.sparks.setColorAt(0,gold)
    this.sparks.instanceColor.setUsage(DynamicDrawUsage)
    this.brush=brushLayer()
    this.brush.instanceMatrix.setUsage(DynamicDrawUsage)
    this.dust=new InstancedMesh(new PlaneGeometry(1,1),new ShaderMaterial({
      transparent:true,depthWrite:false,depthTest:true,blending:NormalBlending,
      uniforms:{night:{value:0},strength:{value:1}},
      vertexShader:`
        varying vec2 dustUv;
        varying float density;
        attribute vec4 sand;
        void main(){
          vec4 view=viewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
          view.xy+=position.xy*sand.xy;
          density=sand.z;
          dustUv=uv;
          gl_Position=projectionMatrix*view;
        }`,
      fragmentShader:`
        varying float density;
        varying vec2 dustUv;
        uniform float night,strength;
        void main(){
          vec2 offset=dustUv-vec2(.5);
          offset.y+=.054*sin(offset.x*9.);
          float soft=1.-smoothstep(.03,.5,length(offset));
          vec3 color=mix(vec3(.94,.71,.41),vec3(.25,.32,.41),night);
          gl_FragColor=vec4(color,soft*soft*density*strength);
        }`
    }),128)
    this.dust.instanceMatrix.setUsage(DynamicDrawUsage)
    this.dust.geometry.setAttribute('sand',new InstancedBufferAttribute(new Float32Array(128*4),4).setUsage(DynamicDrawUsage))
    this.dust.frustumCulled=false
    this.dust.renderOrder=7
    this.dust.count=0
    this.dustPose=new Object3D()
    scene.add(this.dust)
    this.pose=new Object3D()
    this.drops=Array.from({length:1200},()=>({}))
    this.marks=Array.from({length:192},()=>({}))
    this.clouds=new InkClouds()
    this.ruins=new Ruins(scene)
    this.dissolves=new Dissolves(scene)
    this.pieces=[]
    this.active=[]
    this.meshes=[this.ordinaryBatch,this.boulders,this.brush,this.sparks]
    scene.add(...this.meshes)
    this.reset()
  }
  reset(){
    this.dust.count=0
    for(const mesh of this.meshes)mesh.count=0
    while(this.active.length)this.marks.push(this.active.pop())
    while(this.pieces.length)this.drops.push(this.pieces.pop())
    this.previous=undefined
    this.clouds.clear()
    this.ruins.clear()
    this.dissolves.clear()
    this.reactions=new WeakMap()
    this.shake=-Infinity
    this.collapseShake=false
    this.leafBudget=0
    this.hoof=0
  }
  stroke(view,east,up,south,style,angle,scale,life,opacity=1){
    if(this.active.length>=strokes[view.daylight.tier])return
    const mark=this.marks.pop()
    mark.east=east
    mark.up=up
    mark.south=south
    mark.style=style
    mark.angle=angle
    mark.scale=scale
    mark.life=life
    mark.opacity=opacity
    mark.seed=Math.random()*10
    mark.age=0
    this.active.push(mark)
  }
  disperse(view,east,up,south){
    this.stroke(view,east,up,south,3,0,1.12,.65,.85)
  }
  destroy(view,building){
    if(view.overview||view.influence?.resources||view.span>=255){
      this.clouds.spill(view,building,.92)
      return
    }
    if(Math.abs(building.x-view.center.x)>view.span*view.aspect+15||
      Math.abs(building.z-view.center.z)>view.span+15)return
    const scale=this.ruins.create(view,building)
    if(scale)this.emit(view,building,true,scale)
  }
  emit(view,entity,blast=false,scale=1,impactY){
    if(entity?.x==null||view.influence?.resources)return
    const heavy=blast||this.incoming?.has(entity.slot)
    this.clouds.spill(view,entity,heavy?.92:.44)
    if(view.overview||view.span>225)return
    const {x:east,z:south}=entity
    if(Math.abs(east-view.center.x)>view.span*view.aspect||Math.abs(south-view.center.z)>view.span)return
    const base=view.land.height(east,south)
    const now=this.previous??0
    this.reactions.set(entity,{time:now,hold:heavy?82:46,phase:entity.phase??0})
    if(heavy&&view.span<84&&(now-this.shake>235||blast&&!this.collapseShake)){
      const visible=view.span*.46
      if(Math.abs(east-view.center.x)<visible*view.aspect&&Math.abs(south-view.center.z)<visible){
        this.shake=now
        this.collapseShake=blast
      }
    }
    const origin=impactY??base+(blast?2:impactHeight[entity.kind]??.85)
    this.stroke(view,east,origin,south,3,0,blast?8.6*scale:heavy?3.4:2.15,blast?.37:.21,.72)
    if(blast){
      this.stroke(view,east,base+.5,south,4,0,13*scale,.32,impactY==null?.32:.54)
      if(impactY!=null)this.stroke(view,east,origin,south,2,0,10*scale,.29,.92)
    }
    this.clouds.fluid.splash(view,entity,blast,heavy,scale,impactY)
    const channel=view.land.river[Math.round(east*.5)+Math.round(south*.5)*513]
    if(channel<4.4)view.daylight.disturb(east,south,blast?1:.55)
  }
  leaves(item,heading){
    const forward=Math.cos(heading),east=Math.sin(heading)
    for(let index=0;index<3&&this.leafBudget>0&&this.drops.length;index++){
      this.leafBudget--
      const piece=this.drops.pop()
      Object.assign(piece,{east:item.x,south:item.z,base:item.height,up:item.scale*2.2,
        horizontal:east*3+index-1,forward:forward*2+1-index*.9,lift:1+index*.4,
        size:.13+index*.053,tint:index%2?leaf:wood,age:0,life:.73+index*.08})
      this.pieces.push(piece)
    }
  }
  draw(east,up,south,width,height,length,pitch,yaw,tint,batch=this.ordinaryBatch){
    const {pose}=this
    if(batch.count>=batch.instanceMatrix.count)return
    pose.position.set(east,up,south)
    pose.rotation.set(pitch,yaw,0,'YXZ')
    pose.scale.set(width,height,length)
    pose.updateMatrix()
    batch.setMatrixAt(batch.count,pose.matrix)
    if(batch.instanceColor)batch.setColorAt(batch.count,tint)
    batch.count++
  }
  attack(view,shot){
    const {start,end,from,until}=shot
    const progress=(view.locomotion.time-from)/(until-from)
    const siege=start.kind==='siege'
    if(progress<0||(!siege&&progress>=1)||start.x==null||end.x==null)return
    if(Math.abs(end.x-view.center.x)>view.span*view.aspect+30||Math.abs(end.z-view.center.z)>view.span+30)return
    if(shot.east==null){
      shot.east=start.x
      shot.south=start.z
      shot.up=view.land.height(start.x,start.z)+(start.kind==='siege'?3.04:start.kind==='tower'?6:1.29)
    }
    const wall=siege?impactHeight[end.kind]:0
    const range=Math.max(1,Math.hypot(end.x-shot.east,end.z-shot.south))
    const offset=wall?Math.min(.38,(end.kind==='hq'?4.6:2.7)/range):0
    const east=(end.x-shot.east)*(1-offset),south=(end.z-shot.south)*(1-offset)
    const level=view.land.height(end.x,end.z)+(wall||.81)
    if(melee.has(start.kind)){
      if(!shot.marked){
        shot.marked=true
        const thrust=start.kind==='pike'||start.kind==='rider'
        const angle=Math.atan2(-south*.56,east)
        this.stroke(view,end.x-east*.24,level+.62,end.z-south*.24,thrust?1:0,angle,thrust?5.45:4.83,.43)
        if(start.kind==='heavy')this.stroke(view,end.x,level+.34,end.z,0,angle+.89,3.92,.49)
        if(start.kind==='beast'){
          this.stroke(view,end.x,level+1.1,end.z,0,angle-.72,9,.88)
          this.disperse(view,end.x,level,end.z)
        }
      }
      return
    }
    if(siege&&progress>=1){
      if(shot.marked||view.overview||view.span>=300)return
      shot.marked=true
      this.emit(view,{x:shot.east+east,z:shot.south+south},true,1.5,level)
      return
    }
    const trail=siege&&progress>=(shot.nextSmoke??0)&&this.active.length<strokes[view.daylight.tier]*.55
    if(trail)shot.nextSmoke=progress+.083
    const amount=siege?1:view.span>140?2:[4,9,13][view.daylight.tier]
    const distance=Math.hypot(east,south)
    const yaw=Math.atan2(east,south)
    const rise=level-shot.up
    for(let index=0;index<amount;index++){
      const travel=siege?progress:progress*1.21-index/amount*.21
      if(travel<0||travel>1)continue
      const arc=siege?6.42:1.68+index%4*.32
      const across=(index-(amount-1)*.5)*.32
      const horizontal=shot.east+east*travel+Math.cos(yaw)*across
      const forward=shot.south+south*travel-Math.sin(yaw)*across
      const up=shot.up+rise*travel+Math.sin(Math.PI*travel)*arc
      const pitch=-Math.atan2(rise+arc*Math.PI*Math.cos(Math.PI*travel),distance)
      if(siege){
        this.draw(horizontal,up,forward,.83,.78,.94,pitch,yaw,ink,this.boulders)
        for(let bead=1;bead<=5;bead++){
          const lag=travel-bead*.013
          if(lag<=0)break
          const size=.71-bead*.098
          this.draw(horizontal-east*(travel-lag),shot.up+rise*lag+Math.sin(Math.PI*lag)*arc,
            forward-south*(travel-lag),size,size,size*1.63,pitch,yaw,ink,this.boulders)
        }
      }else{
        this.draw(horizontal,up,forward,.079,.079,1.38,pitch,yaw,ink)
      }
      if(trail)this.stroke(view,horizontal,up,forward,3,0,1.41,.26,.64)
    }
  }
  disaster(view){
    const event=view.disaster
    const {radius}=DISASTERS[event.kind]
    const age=((view.paused?view.tick*STEP:view.locomotion.time)-event.at*STEP)/1000
    const meteor=event.kind==='meteor'
    const height=view.land.height(event.x,event.z)
    const width=Math.max(.32,view.span*.003)
    const ring=(range,thickness,tint)=>{
      const length=range*Math.PI/24
      for(let index=0;index<48;index++){
        const angle=index*Math.PI/24
        const east=event.x+Math.cos(angle)*range,south=event.z+Math.sin(angle)*range
        this.draw(east,view.land.height(east,south)+.42,south,thickness,thickness,length,0,-angle,tint,this.sparks)
      }
    }
    if(age<0){
      ring(radius,width*(1.5+.45*Math.cos(age*5)),meteor?fire:gold)
      ring(radius*(-age%2)/2,width,gold)
      if(meteor&&age>=-1.6){
        const speed=16*Math.min(1,view.aspect**2)
        const yaw=-Math.atan2(speed,4)
        const pitch=Math.atan2(13,Math.hypot(speed,4))
        for(let index=0;index<52;index++){
          const ember=index>=32
          const tail=ember?(index*.618-age*.9)%1:index/32
          const lag=-age+tail*.65
          const size=ember?.28*(1-tail):index?1.95*(1-tail)**2:2.8
          const spread=ember?1.3+tail:0
          const east=event.x+speed*lag+spread*Math.cos(index*2.4)
          const up=height+1.5+13*lag+2*lag*(1.6-lag)+spread*Math.sin(index*2.4)
          this.draw(east,up,event.z-4*lag,size,size,ember?size*2:size+1,pitch,yaw,
            tail<.1?core:tail<.4?gold:fire,this.sparks)
        }
      }
      return
    }
    for(let wave=0;wave<(meteor?1:3);wave++){
      const phase=(age-wave*.55)/1.5
      if(phase>=0&&phase<1)ring(radius*Math.sqrt(phase),width*3*(1-phase),meteor?fire:gold)
    }
    if(view.overview||view.influence?.resources||age>=2)return
    for(let index=0;index<40;index++){
      const angle=index*2.4,seed=index%7/7
      const travel=meteor?age:age-seed
      const lift=travel*((meteor?13:6)+seed*6-11*travel)
      if(lift<=0)continue
      const distance=radius*(meteor?travel*(.28+.37*seed):seed)
      const east=event.x+Math.cos(angle)*distance,south=event.z+Math.sin(angle)*distance
      const size=.3+.6*seed
      this.draw(east,view.land.height(east,south)+lift,south,size,size,size*(meteor?2:1),
        travel*5,angle,meteor?index%2?fire:gold:wood,this.sparks)
    }
  }
  drift(view,seconds){
    const dust=this.dust,attribute=dust.geometry.attributes.sand
    dust.count=0
    if(view.overview||view.influence?.resources||view.span>=310)return
    const count=[38,76,112][view.daylight.tier]
    const width=Math.max(65,view.span*view.aspect*1.4)
    const depth=Math.max(80,view.span*1.65)
    const focus=view.center.z-depth*.24
    for(let index=0;index<count;index++){
      const seed=(index*.618034)%1
      const cycle=(seconds*.093+seed)%1
      const east=Math.floor(view.center.x/width+.5-seed)*width+seed*width+(cycle-.5)*24
      const across=(index*.754878+.17)%1
      const south=Math.floor(focus/depth+.5-across)*depth+across*depth+(cycle-.5)*8.68
      const ground=view.land.height(east,south)
      if(!ground||view.land.river[Math.round(east*.5)+Math.round(south*.5)*513]<5)continue
      const fade=Math.sin(cycle*Math.PI)**2
      const size=2.4+across*3.8
      this.dustPose.position.set(east,ground+.31+seed*.45,south)
      this.dustPose.updateMatrix()
      dust.setMatrixAt(dust.count,this.dustPose.matrix)
      attribute.setXYZW(dust.count++,size,size*.27,fade*(.08+.075*seed),0)
    }
    dust.material.uniforms.night.value=view.daylight.sky?.uniforms.night.value??0
    dust.material.uniforms.strength.value=1-MathUtils.smoothstep(view.span,105,310)
    dust.instanceMatrix.needsUpdate=attribute.needsUpdate=true
  }
  update(view,time){
    const {brush,pose}=this
    const elapsed=Math.max(0,(time-(this.previous??time))*.001)
    const delta=Math.min(.12,elapsed)
    this.previous=time
    this.clouds.update(delta,view.daylight.tier,view.influence?.uniforms?.overview.value??(view.overview?1:0))
    this.dissolves.update(delta,!view.overview&&!view.influence?.resources)
    this.drift(view,time*.001)
    this.leafBudget=Math.min(18,Math.max(0,limits[view.daylight.tier]-this.pieces.length))
    for(const mesh of this.meshes)mesh.count=0
    if(view.disaster)this.disaster(view)
    if(!view.overview&&!view.influence?.resources&&view.span<300){
      for(const shot of view.beams)this.attack(view,shot)
      if(time>=this.hoof){
        this.hoof=time+118
        for(const unit of view.legions?.queue??[]){
          if(unit.kind!=='rider'||unit.weight<.63)continue
          this.stroke(view,unit.x-Math.sin(unit.heading)*1.6,view.land.height(unit.x,unit.z)+.52,
            unit.z-Math.cos(unit.heading)*1.6,3,0,2.26,.55,.61)
        }
      }
    }
    this.clouds.fluid.update(view,elapsed,!view.overview&&!view.influence?.resources&&view.span<225)
    let remaining=0
    for(const piece of this.pieces){
      piece.age+=delta
      if(piece.age>=piece.life){this.drops.push(piece);continue}
      this.pieces[remaining++]=piece
      if(view.overview||view.influence?.resources)continue
      const {age,life}=piece
      const size=piece.size*Math.min(1,(1-age/life)*2.6)
      const up=Math.max(size*.48,piece.up+age*piece.lift-6*age*age)
      const shift=Math.min(age,.79)
      this.draw(piece.east+piece.horizontal*shift,piece.base+up,piece.south+piece.forward*shift,
        size,size*.82,size,shift*9,shift*6,piece.tint)
    }
    this.pieces.length=remaining
    remaining=0
    for(const mark of this.active){
      mark.age+=delta
      if(mark.age>=mark.life){this.marks.push(mark);continue}
      this.active[remaining++]=mark
      if(view.overview||view.influence?.resources)continue
      const age=mark.age/mark.life
      const size=mark.scale*(mark.style===4?.16+1.07*(1-(1-age)**3):mark.style>=2?.35+age:1)
      pose.position.set(mark.east,mark.up+(mark.style===3?age*.83:0),mark.south)
      pose.rotation.set(0,0,mark.angle)
      pose.scale.set(size,size*(mark.style===4?.41:mark.style===2?.51:mark.style===1?.54:1),1)
      pose.updateMatrix()
      brush.setMatrixAt(brush.count,pose.matrix)
      brush.geometry.attributes.stroke.setXYZW(brush.count++,age,mark.style,mark.seed,mark.opacity)
    }
    this.active.length=remaining
    for(const mesh of this.meshes){
      mesh.visible=mesh.count>0
      if(mesh.count)for(const attribute of [mesh.instanceMatrix,mesh.instanceColor??mesh.geometry.attributes.stroke]){
        if(!attribute)continue
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0,mesh.count*attribute.itemSize)
        attribute.needsUpdate=true
      }
    }
  }
}
