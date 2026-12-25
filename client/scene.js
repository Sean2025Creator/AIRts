import * as Three from 'three'
import {Influence,standard,emblem} from './influence.js'
import {tile,terrain} from '../atlas.js'
import {TYPES,BUILDINGS,colorFor,STEP} from '../common.js'
import {building,soldier,ore} from './geometry.js'
import {Landscape} from './terrain.js'
import {Scenery} from './scenery.js'
import {Landscape as BattleLandscape} from './render/landscape.js'
import {BattleEffects} from './render/effects.js'
import {Legions,characterInk} from './render/legions.js'
import {March} from './render/motion.js'
import {Construction,trackBuilding} from './render/construction.js'
import {Motion} from './motion.js'
import {Locomotion} from './locomotion.js'
import {armyMaterials,drawSoldier} from './soldiers.js'
import {CampLife} from './camps.js'
import {residentModels,residentModel} from './residents.js'
import {standbySeats,drawStandby} from './standby.js'

export class Scene {
  constructor(canvas){
    this.renderer=new Three.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
    this.renderer.setPixelRatio(1)
    this.scene=new Three.Scene()
    this.scene.background=new Three.Color('#fff0cf')
    this.camera=new Three.PerspectiveCamera()
    this.footprint=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([east,north])=>({east,north,point:new Three.Vector3()}))
    this.viewBox=new Three.Box3()
    this.cursor=new Three.Vector3()
    this.scene.fog=new Three.Fog('#ecd9b9')
    this.ambient=new Three.HemisphereLight(0xc2ddff,0xe4b691,1.36)
    this.scene.add(this.ambient)
    this.sun=new Three.DirectionalLight(0xffcd86,3.85)
    this.sun.castShadow=true
    this.sun.shadow.mapSize.set(2048,2048)
    this.sun.shadow.intensity=.5
    this.sun.shadow.normalBias=.038
    this.sun.shadow.bias=-.00022
    this.renderer.shadowMap.enabled=true
    this.renderer.shadowMap.type=Three.PCFSoftShadowMap
    this.scene.add(this.sun,this.sun.target)
    this.influence=new Influence()
  }
  async prepare(Daylight,progress){
    await progress(4,'生成地形')
    this.land=new Landscape()
    await this.land.build(this.scene,this.influence,progress)
    await progress(24,'布置河道与草木')
    this.motion=new Motion()
    this.campLife=new CampLife()
    this.scenery=new Scenery(this.scene,this.land,this.motion)
    this.landscape=new BattleLandscape(this.scene,this.land,this.motion.buildings)
    this.effects=new BattleEffects(this.scene)
    this.march=new March()
    this.daylight=new Daylight(this)
    await progress(30,'集结兵马与城池')
    const night=this.daylight.sky.uniforms.night
    this.legions=new Legions(this.scene,night)
    this.construction=new Construction(this.scene,this.motion)
    this.inkTime=0
    this.banners=new Map()
    this.emblems=new Map()
    this.shadowOffset=new Three.Vector3(-105,57,-63)
    this.material=new Three.MeshLambertMaterial({vertexColors:true,side:Three.DoubleSide})
    this.material.onBeforeCompile=shader=>{
      shader.vertexShader='attribute float limb;attribute float stridePhase;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        vec3 transformed=position;
        if(abs(limb)>.5){
          float stride=stridePhase>1. ? 0. : stridePhase;
          float angle=stride*sign(limb)*(abs(limb)>1.5 ? .28 : .64);
          if(limb==3.&&stridePhase>1.)angle=-(stridePhase-2.)*1.13;
          float pivot=abs(limb)>1.5 ? 1.16 : .4;
          vec2 offset=position.yz-vec2(pivot,0.);
          transformed.yz=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*offset+vec2(pivot,0.);
        }
      `)
      shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>','#include <color_vertex>\nif(color.b<.97){vColor.rgb=color.rgb;}')
      characterInk(shader,night,'actor')
    }
    const fading=new Three.MeshLambertMaterial({vertexColors:true,transparent:true,depthWrite:false})
    const shadow=new Three.MeshDepthMaterial({depthPacking:Three.RGBADepthPacking})
    const fadeShader=shader=>{
      this.material.onBeforeCompile(shader)
      shader.vertexShader='attribute float presence; varying float fade;\n'+shader.vertexShader
        .replace('#include <uv_vertex>','#include <uv_vertex>\nfade=presence;')
      shader.fragmentShader='varying float fade;\n'+shader.fragmentShader
        .replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.a*=fade;')
        .replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
          #ifdef DEPTH_PACKING
            if(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))>fade)discard;
          #endif`)
    }
    fading.onBeforeCompile=shadow.onBeforeCompile=fadeShader
    const army=armyMaterials(night)
    const white=new Three.Color()
    this.models={}
    this.beasts=[]
    for(const kind of [...TYPES,...BUILDINGS,'site','ripe','ore','pennant',...residentModels]){
      const resident=residentModels.includes(kind)
      const unit=resident||TYPES.includes(kind)
      const geometry=resident?residentModel(kind):kind==='ore'?ore():unit?soldier(kind):building(kind)
      const mesh=new Three.InstancedMesh(geometry,resident?this.material:unit?army.material:this.motion.buildings,resident||kind==='pennant'?256:kind==='ore'?2048:8192)
      if(resident){
        const actor=!['stall','spark','anvil'].includes(kind)
        geometry.setAttribute('actor',new Three.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count).fill(Number(actor)),1))
        geometry.setAttribute('stridePhase',new Three.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count),1).setUsage(Three.DynamicDrawUsage))
      }else if(unit){
        for(const name of ['pose','spring','gesture']){
          geometry.setAttribute(name,new Three.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count*4),4).setUsage(Three.DynamicDrawUsage))
        }
        mesh.customDepthMaterial=army.depth
      }
      else mesh.customDepthMaterial=this.motion.depth
      mesh.frustumCulled=false
      mesh.instanceMatrix.setUsage(Three.DynamicDrawUsage)
      mesh.setColorAt(0,white)
      mesh.instanceColor.setUsage(Three.DynamicDrawUsage)
      mesh.castShadow=true
      mesh.receiveShadow=true
      mesh.count=0
      this.models[kind]=mesh
      if(BUILDINGS.includes(kind)||kind==='site'||kind==='ripe')this.construction.bind(mesh)
      this.scene.add(mesh)
      if(resident){
        const transition=new Three.InstancedMesh(geometry.clone(),fading,mesh.instanceMatrix.count)
        transition.geometry.setAttribute('presence',new Three.InstancedBufferAttribute(new Float32Array(transition.instanceMatrix.count),1).setUsage(Three.DynamicDrawUsage))
        transition.frustumCulled=false
        transition.customDepthMaterial=shadow
        transition.castShadow=transition.receiveShadow=true
        transition.instanceMatrix.setUsage(Three.DynamicDrawUsage)
        transition.setColorAt(0,white)
        transition.instanceColor.setUsage(Three.DynamicDrawUsage)
        transition.count=0
        this.models[kind+'Fade']=transition
        this.scene.add(transition)
      }
    }
    this.colors=new Map()
    this.standby=new Map()
    this.matrix=new Three.Matrix4()
    this.rotation=new Three.Matrix4()
    this.ring=new Three.Mesh(new Three.RingGeometry(3.65,4,48),new Three.MeshBasicMaterial({color:'#fff79c',side:Three.DoubleSide}))
    this.ring.rotation.x=-Math.PI/2
    this.ring.visible=false
    this.scene.add(this.ring)
    this.entities=[]
    this.mines=[]
    this.beams=[]
    this.locomotion=new Locomotion()
    this.center=new Three.Vector3(510,0,368)
    this.reset()
    this.resize()
    addEventListener('resize',()=>this.resize())
  }
  clearFactions(){
    for(const sprites of [this.banners,this.emblems]){
      for(const sprite of sprites.values()){
        this.scene.remove(sprite)
        sprite.material.map.dispose()
        sprite.material.dispose()
      }
      sprites.clear()
    }
    this.colors.clear()
    this.standby.clear()
    this.mines=[]
  }
  preview(point,distance){
    const {wide,span,center}=this
    const focus=center.clone()
    if(point)this.go(point,distance)
    else this.reset()
    this.render(performance.now())
    this.center.copy(focus)
    this.wide=wide
    this.span=span
  }
  setFactions(players){
    this.standby=standbySeats(players,this.standby)
    for(const player of players){
      const [id,name,,,,flag]=player
      const shade=new Three.Color(player[7])
      const color=player[7]='#'+shade.getHexString()
      const label=name
      if(this.banners.get(id)?.userData.label===label&&this.colors.get(id)?.equals(shade))continue
      for(const sprites of [this.banners,this.emblems]){
        const old=sprites.get(id)
        if(!old)continue
        this.scene.remove(old)
        old.material.map.dispose()
        old.material.dispose()
      }
      const banner=standard(label,flag,color)
      banner.userData.label=label
      banner.visible=false
      this.banners.set(id,banner)
      this.scene.add(banner)
      const badge=emblem(label,color,player[4])
      badge.visible=false
      this.emblems.set(id,badge)
      this.scene.add(badge)
      this.colors.set(id,shade)
    }
  }
  resize(){
    this.aspect=innerWidth/innerHeight
    this.renderer.setSize(innerWidth,innerHeight,false)
    if(this.wide)this.reset()
    this.updateCamera()
  }
  reset(){
    this.wide=true
    this.center.set(510,0,368)
    const width=innerWidth>650?Math.max(1100,980*innerWidth/(innerWidth-230)):1100
    this.span=Math.max(850,width*innerHeight/innerWidth)
    this.labelLeft=0
    this.labelRight=innerWidth
    if(this.campFocus&&innerWidth>870){
      this.labelLeft=document.getElementById('info').getBoundingClientRect().right+4
      this.labelRight=document.getElementById('tools').getBoundingClientRect().left-4
      this.span=Math.max(this.span,1024*innerHeight/(this.labelRight-this.labelLeft))
      this.center.x-=(this.labelLeft+this.labelRight-innerWidth)*this.span/(2*innerHeight)
    }
  }
  go(point,span=98){
    this.wide=false
    this.center.set(point.x,0,point.z)
    this.span=span
  }
  updateCamera(){
    const close=1-Three.MathUtils.smoothstep(Math.log(this.span),Math.log(38),Math.log(780))
    const fov=30+16*close,half=Three.MathUtils.degToRad(fov/2)
    const tilt=.085+.966*close+.338*(1-Three.MathUtils.smoothstep(this.span,20,57))
    const distance=this.span/(2*Math.tan(half))
    this.center.y=this.land.height(this.center.x,this.center.z)+
      this.landscape.ridgeHeight(this.center.x,this.center.z)*(1-Three.MathUtils.smoothstep(this.span,32,85))
    Object.assign(this.camera,{fov,aspect:this.aspect,near:distance*.025,far:distance*10})
    this.camera.position.set(0,Math.cos(tilt),Math.sin(tilt)).multiplyScalar(distance).add(this.center)
    const eye=this.camera.position
    eye.y=Math.max(eye.y,this.land.height(eye.x,eye.z)+this.landscape.ridgeHeight(eye.x,eye.z)+3.9)
    this.camera.lookAt(this.center)
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()
    this.focalPixels=innerHeight*this.camera.projectionMatrix.elements[5]*.5
    this.scene.fog.near=distance*(1.26-.17*close)
    this.scene.fog.far=distance*(3.68-.73*close)
    this.viewBox.makeEmpty()
    for(const {east,north,point} of this.footprint){
      this.planePoint(east,north,this.center.y,point)
      this.viewBox.expandByPoint(point)
    }
  }
  planePoint(east,north,height,point){
    const origin=this.camera.position
    point.set(east,north,0).unproject(this.camera).sub(origin).normalize()
    return point.multiplyScalar(Math.min(this.camera.far*.33,(origin.y-height)/Math.max(.001,-point.y))).add(origin)
  }
  screen(left,top,sandOnly=false){
    return this.land.pointAt(this.camera,{x:left/innerWidth*2-1,y:1-top/innerHeight*2},sandOnly)
  }
  pan(anchor,left,top){
    this.wide=false
    const east=left/innerWidth*2-1,north=1-top/innerHeight*2
    let previous=Infinity
    for(let attempt=0;attempt<5;attempt++){
      const point=this.planePoint(east,north,anchor.y,this.cursor)
      const error=point.distanceToSquared(anchor)
      if(error<.00001||error>=previous)break
      previous=error
      this.center.x+=anchor.x-point.x
      this.center.z+=anchor.z-point.z
      this.bound()
      this.updateCamera()
    }
  }
  bound(){
    this.center.x=Math.max(0,Math.min(1024,this.center.x))
    this.center.z=Math.max(0,Math.min(752,this.center.z))
  }
  zoom(factor,left=innerWidth/2,top=innerHeight/2){
    this.wide=false
    const anchor=this.screen(left,top)
    this.span=Math.max(16,Math.min(Math.max(925,1120/this.aspect,this.span),this.span*factor))
    this.updateCamera()
    this.pan(anchor,left,top)
  }
  bounds(){
    const {min,max}=this.viewBox
    const west=Math.max(0,min.x),east=Math.min(1024,max.x)
    const north=Math.max(0,min.z),south=Math.min(752,max.z)
    return {x:Math.round((west+east)/2),z:Math.round((north+south)/2),
      width:Math.ceil(east-west),height:Math.ceil(south-north)}
  }
  diff({capacity,remove,add,update,shots,tick,full,paused}){
    this.paused=!!paused
    if(capacity){this.clearReplication();this.entities=Array(capacity)}
    this.tick=tick
    if(this.effects){
      const incoming=this.effects.incoming??=new Set()
      incoming.clear()
      for(let index=0;index<shots.length;index+=2){
        const kind=this.entities[shots[index]]?.kind
        if(kind==='heavy'||kind==='siege'||kind==='rider'||kind==='beast')incoming.add(shots[index+1])
      }
    }
    for(const slot of remove){
      const item=this.entities[slot]
      if(item?.x!=null&&this.effects){
        if(BUILDINGS.includes(item.kind)){
          if(!(item.flags&1))this.effects.destroy(this,{...item,staffed:!!(item.flags&4)})
        }else{
          this.effects.emit(this,item)
          if(item.kind!=='worker')this.legions.loss(this,item,0)
        }
      }
      this.entities[slot]=null
    }
    for(const [slot,id,owner,kind,hp,flags] of add){
      const previous=this.entities[slot]
      const item={slot,id,owner,kind,hp,flags}
      this.entities[slot]=item
      if(BUILDINGS.includes(kind))trackBuilding(item,previous?.id===id?previous.flags:null,this.inkTime,full||capacity)
    }
    for(let index=0;index<update.length;index+=3){
      const item=this.entities[update[index]]
      const previousFlags=item.flags
      if(item.hp>update[index+1]&&this.effects){
        this.effects.emit(this,item)
        if(TYPES.includes(item.kind)&&item.kind!=='worker')this.legions.loss(this,item,update[index+1])
      }
      item.hp=update[index+1];item.flags=update[index+2]
      if(BUILDINGS.includes(item.kind))trackBuilding(item,previousFlags,this.inkTime,full||capacity)
    }
    for(let index=0;index<shots.length;index+=2){
      const start=this.entities[shots[index]],end=this.entities[shots[index+1]]
      if(start&&end){
        const from=tick*STEP
        const beam={start,end,from,until:from+(start.kind==='siege'?720:285),expires:0}
        this.beams.push(beam)
      }
    }
  }
  clearReplication(){
    if(this.effects){
      this.effects.reset()
      this.march.clear()
      this.scenery.bend.clear()
      this.scenery.previous=null
      this.legions.clear()
      for(const drop of this.daylight.ripples)drop.w=0
      for(const poke of this.landscape.sandPokes)poke.w=0
    }
    this.entities=[]
    this.campFocus=null
    this.beams=[]
    this.locomotion=new Locomotion()
  }
  upload(positions,now){
    this.locomotion.push(this.tick,positions,this.entities,now)
  }
  advanceCombat(now){
    const time=this.locomotion.time
    let count=0
    for(const beam of this.beams){
      const {start,end,from,until}=beam
      if(until<=time||this.entities[start.slot]!==start||this.entities[end.slot]!==end){
        if(until<=time&&start.kind==='siege'&&this.entities[end.slot]===end)this.effects?.attack(this,beam)
        if(start.attack===beam)start.attack=null
        continue
      }
      if(time>=from-200)start.attack=beam
      if(time>=from)beam.expires=now+until-time
      this.beams[count++]=beam
    }
    this.beams.length=count
  }
  layoutEmblems(height){
    const badges=Array.from(this.emblems.values()).filter(badge=>badge.visible)
    const priority=badge=>badge.userData.anchor.owner===this.campFocus?.id?2:badge.userData.bot?0:1
    badges.sort((first,last)=>priority(last)-priority(first))
    const placed=[]
    for(const badge of badges){
      const box=badge.userData
      const point=this.cursor.copy(badge.position).project(this.camera)
      if(Math.abs(point.x)>1||Math.abs(point.y)>1||Math.abs(point.z)>1){
        badge.visible=false
        continue
      }
      const left=(point.x+1)*innerWidth/2,top=(1-point.y)*innerHeight/2
      const width=Math.round(height*box.aspect)
      box.width=width
      box.height=height
      box.x=Three.MathUtils.clamp(Math.round(left-width/2),this.wide?this.labelLeft:0,(this.wide?this.labelRight:innerWidth)-width)+width/2
      const offset=[0,-.5,.5,-1,1].find(shift=>{
        const center=Math.round(top)+shift*height
        return center>=height/2&&center<=innerHeight-height/2&&
          !placed.some(other=>Math.abs(other.x-box.x)<(width+other.width)/2&&Math.abs(other.y-center)<height)
      })
      if(offset===undefined){
        badge.visible=false
        continue
      }
      box.y=Math.round(top)+offset*height
      badge.center.set(.5+(left-box.x)/width,.5+(box.y-top)/height)
      badge.scale.set(width/this.focalPixels,height/this.focalPixels,1)
      placed.push(box)
    }
  }
  pick(left,top){
    if(this.overview){
      for(const badge of this.emblems.values()){
        if(!badge.visible)continue
        const box=badge.userData
        if(Math.abs(box.x-left)<=box.width/2&&Math.abs(box.y-top)<=box.height/2)return box.anchor
      }
      return this.groundAt(left,top)
    }
    for(const beast of this.beasts){
      const center=this.cursor.set(beast.x,this.land.height(beast.x,beast.z)+3.6,beast.z).applyMatrix4(this.camera.matrixWorldInverse)
      if(center.z>=-this.camera.near)continue
      const radius=Math.max(10,4.5*this.focalPixels/-center.z)
      center.applyMatrix4(this.camera.projectionMatrix)
      if(Math.hypot((center.x+1)*innerWidth*.5-left,(1-center.y)*innerHeight*.5-top)<radius)return beast
    }
    const formation=this.legions.pick(this,left,top)
    if(formation)return formation
    let best=null,limit=Infinity
    const marker=new Three.Vector3()
    for(const item of [...this.entities,...this.mines]){
      if(item?.x==null||(TYPES.includes(item.kind)&&item.kind!=='worker'))continue
      const structure=BUILDINGS.includes(item.kind)
      const height=structure?(item.kind==='farm'?1:item.kind==='hq'||item.kind==='tower'?4:2.7):1.22
      marker.set(item.x,this.land.height(item.x,item.z)+height,item.z).applyMatrix4(this.camera.matrixWorldInverse)
      if(marker.z>=-this.camera.near)continue
      const pixels=this.focalPixels/-marker.z
      marker.applyMatrix4(this.camera.projectionMatrix)
      const distance=Math.hypot((marker.x+1)*innerWidth*.5-left,(1-marker.y)*innerHeight*.5-top)
      const radius=structure?4.4:item.kind==='ore'?2.3:1.3
      if(distance<Math.max(12,radius*pixels)&&distance<limit){best=item;limit=distance}
    }
    return best??this.groundAt(left,top)
  }
  groundAt(left,top){
    if(!this.influence.visible&&!this.influence.resources)return null
    const point=this.screen(left,top),key=tile(point)
    if(point.x<0||point.z<0||point.x>=1024||point.z>=752||terrain[key]==='sea')return null
    const owner=Math.abs(this.influence.owners[key])
    if(!owner&&!this.influence.resources)return null
    return {x:point.x,z:point.z,kind:'tile',owner}
  }
  draw(kind,east,south,scale,owner,bounce=0,heading=0,stridePhase=0,opacity=1){
    const mesh=this.models[opacity<1?kind+'Fade':kind]
    if(mesh.count>=mesh.instanceMatrix.count)return
    if(!this.colors.has(owner))this.colors.set(owner,new Three.Color(owner?colorFor(owner):'#ffffff'))
    this.matrix.makeScale(scale,scale,scale)
    if(heading)this.matrix.multiply(this.rotation.makeRotationY(heading))
    this.matrix.setPosition(east,this.land.height(east,south)+bounce,south)
    mesh.setMatrixAt(mesh.count,this.matrix)
    const stride=mesh.geometry.attributes.stridePhase
    if(stride)stride.array[mesh.count]=stridePhase
    if(opacity<1)mesh.geometry.attributes.presence.array[mesh.count]=opacity
    mesh.setColorAt(mesh.count++,this.colors.get(owner))
  }
  render(now,selected){
    this.updateCamera()
    this.motion.update(now,this.span)
    this.motion.viewer.value.copy(this.camera.position)
    if(!this.paused)this.inkTime+=Math.max(0,Math.min(100,now-(this.lastPaint??now)))
    this.lastPaint=now
    this.influence.uniforms.washTime.value=this.inkTime*.001
    this.construction.begin()
    const pixels=8*innerHeight/this.span
    this.overview=this.influence.visible&&!this.influence.resources&&(pixels<19||this.span>=440)
    this.influence.uniforms.overview.value=this.influence.resources||!this.influence.visible?0:Three.MathUtils.smoothstep(this.span,175,440)
    this.influence.uniforms.density.value=this.renderer.getPixelRatio()
    for(const banner of this.banners.values())banner.visible=false
    for(const badge of this.emblems.values())badge.visible=false
    const structures=[]
    for(const mesh of Object.values(this.models))mesh.count=0
    this.locomotion.advance(now)
    this.advanceCombat(now)
    this.legions.begin(now)
    const armySize=Math.max(1,Math.min(3.8,this.span/175))
    this.beasts.length=0
    for(const item of this.entities){
      if(item?.toX==null)continue
      const building=BUILDINGS.includes(item.kind)
      if(!building)this.locomotion.sample(item)
      if(item.kind==='beast')this.beasts.push(item)
      if(this.overview){
        const badge=this.emblems.get(item.owner)
        if(badge&&!(item.flags&1)&&(item.kind==='hq'||item.kind==='town'&&!badge.visible)){
          badge.position.set(item.x,this.land.height(item.x,item.z)+1,item.z)
          badge.visible=true
          badge.userData.anchor=item
        }
        continue
      }
      const kind=item.flags&1?'site':item.kind==='farm'&&(item.flags&4)?'ripe':item.kind
      if(kind==='hq'){
        const banner=this.banners.get(item.owner)
        if(banner){
          const size=Math.min(100,innerWidth*.18)/this.focalPixels
          banner.position.set(item.x,this.land.height(item.x,item.z)+10.5,item.z)
          banner.scale.set(size,size/4.4,1)
          banner.visible=true
        }
      }
      if(building)structures.push(item)
      if(item.x<this.viewBox.min.x-20||item.x>this.viewBox.max.x+20||
        item.z<this.viewBox.min.z-36||item.z>this.viewBox.max.z+20)continue
      if(building){
        const mesh=this.models[kind]
        if(mesh.count>=mesh.instanceMatrix.count)continue
        this.draw(kind,item.x,item.z,1,item.owner)
        this.construction.place(mesh,item,this.land.height(item.x,item.z),this.inkTime,!this.influence.resources&&this.span<255)
      }else if(kind==='worker')drawSoldier(this,item,armySize,now)
      else if(kind==='beast')drawSoldier(this,item,2.45*Math.sqrt(armySize),now)
      else this.legions.queueUnit(item)
    }
    this.legions.draw(this,drawSoldier)
    this.effects.ruins.draw(this,now)
    this.construction.upload()
    if(this.overview)this.layoutEmblems(pixels<5?20:pixels<11?24:26)
    else{
      drawStandby(this)
      for(const mine of this.mines)this.draw('ore',mine.x,mine.z,mine.ore===0?.38:mine.rich?1.42:1,0)
      const ruins=this.effects.ruins.active
      const occupied=ruins.size?structures.concat(Array.from(ruins.values(),item=>item.building)):structures
      this.scenery.update(this.bounds(),occupied,this.mines,this.span,this.standby)
      this.scenery.bend.update(this.scenery.canopies,this.legions,now,this.span,this.effects)
      this.campLife.update(this,structures,now)
    }
    for(const mesh of Object.values(this.scenery.meshes))mesh.visible=!this.overview
    for(const mesh of Object.values(this.models)){
      if(!mesh.count)continue
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0,mesh.count*16)
      mesh.instanceMatrix.needsUpdate=true
      const {stridePhase,presence,pose,spring,gesture,assembly}=mesh.geometry.attributes
      for(const attribute of [stridePhase,presence,pose,spring,gesture,assembly]){
        if(!attribute)continue
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0,mesh.count*attribute.itemSize)
        attribute.needsUpdate=true
      }
      mesh.instanceColor.clearUpdateRanges()
      mesh.instanceColor.addUpdateRange(0,mesh.count*3)
      mesh.instanceColor.needsUpdate=true
    }
    this.ring.visible=!!selected&&selected.x!=null
    if(this.ring.visible)this.ring.position.set(selected.x,this.land.height(selected.x,selected.z)+.48,selected.z)
    const detailed=!this.overview&&!this.influence.resources
    this.landscape.bridges.visible=detailed&&this.span<440
    this.landscape.rocks.visible=detailed&&this.span<224
    this.landscape.ridge.visible=detailed&&this.span<310
    this.effects.update(this,now)
    this.daylight.sky.update(this,now)
    const extent=Math.min(136,this.span*(.8+.47*this.aspect))
    this.sun.position.copy(this.center).add(this.shadowOffset)
    this.sun.target.position.copy(this.center)
    const close=detailed&&this.span<[78,155,207][this.daylight.tier]
    this.sun.castShadow=close
    if(close){
      Object.assign(this.sun.shadow.camera,{left:-extent,right:extent,bottom:-extent,top:extent,near:1,far:370})
      this.sun.shadow.camera.updateProjectionMatrix()
    }
    this.daylight.draw(this,now)
  }
}
