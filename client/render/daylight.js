import {
  Mesh, PerspectiveCamera, OrthographicCamera, Scene, Matrix4, Plane, Vector2, Vector3, Vector4,
  PlaneGeometry, DepthTexture, WebGLRenderTarget, ShaderMaterial, UnsignedByteType, HalfFloatType,
  UnsignedIntType, MathUtils, TextureLoader, LoadingManager, RepeatWrapping, SRGBColorSpace
} from 'three'
import {surfaceVertex,surfaceFragment,screenVertex,glowFragment,blurFragment,finishFragment,surfaceDetail,occlusionFragment,sandboxVertex,sandboxFragment} from './shaders.js'
import {Sky} from './sky.js'
import {sandLevel} from './landscape.js'
import paperData from './paper.json' with {type:'json'}
import mapPaperData from './map-paper.json' with {type:'json'}

import meadowData from './meadow.webp'
import earthData from './earth.webp'
import slateData from './slate.webp'
import sandData from './sand.webp'

const modes=['smooth','high','ultra']
const pixels=[1100000,2900000,6000000]
const qualityKey='airts.castle.quality'
const screenMesh=new PlaneGeometry(2,2)

function fullscreen(fragmentShader,uniforms){
  const scene=new Scene()
  scene.add(new Mesh(screenMesh,new ShaderMaterial({
    vertexShader:screenVertex,fragmentShader,uniforms,depthTest:false,depthWrite:false
  })))
  return scene
}

export class Daylight {
  constructor(view){
    const {renderer,land,landscape,motion}=view
    const manager=new LoadingManager()
    this.texturesReady=new Promise(resolve=>{manager.onLoad=resolve})
    const loader=new TextureLoader(manager)
    const textureMap=(data,paper=false)=>{
      const texture=loader.load(data)
      texture.wrapS=texture.wrapT=RepeatWrapping
      if(paper)texture.colorSpace=SRGBColorSpace
      else texture.anisotropy=4
      return {value:texture}
    }
    this.sky=new Sky(view)
    this.terrainMaps={
      meadowMap:textureMap(meadowData),earthMap:textureMap(earthData),slateMap:textureMap(slateData),
      terrainQuality:{value:1}
    }
    surfaceDetail(land.chunks[0].material,true,this.sky.uniforms.night,this.terrainMaps)
    view.influence.uniforms.paperDusk=this.sky.uniforms.paperDusk
    surfaceDetail(motion.buildings,false,this.sky.uniforms.night)
    surfaceDetail(motion.plants,false,this.sky.uniforms.night)
    const hdr=renderer.extensions.has('EXT_color_buffer_float')
    const type=hdr?HalfFloatType:UnsignedByteType
    this.base=new WebGLRenderTarget(1,1,{type,depthTexture:new DepthTexture(1,1,UnsignedIntType)})
    this.mirror=new WebGLRenderTarget(1,1,{type})
    this.water=new WebGLRenderTarget(1,1,{type})
    this.halo=new WebGLRenderTarget(1,1,{type,depthBuffer:false})
    this.softLight=new WebGLRenderTarget(1,1,{type,depthBuffer:false})
    this.occlusion=new WebGLRenderTarget(1,1,{type,depthBuffer:false})
    this.flat=new OrthographicCamera(-1,1,1,-1,0,1)
    this.reflected=new PerspectiveCamera()
    this.clip=new Plane(new Vector3(0,1,0),0)
    this.mirrorMatrix=new Matrix4()
    this.ripples=Array.from({length:8},()=>new Vector4(0,0,0,0))
    this.nextRipple=0
    this.uniforms={
      ...this.sky.uniforms,contact:{value:this.occlusion.texture},
      background:{value:this.base.texture},source:{value:this.base.texture},
      depthImage:{value:this.base.depthTexture},waterImage:{value:this.water.texture},riverFade:{value:0},
      halo:{value:this.halo.texture},texel:{value:new Vector2()},
      nearPlane:{value:.5},farPlane:{value:1200},clock:{value:0},
      reflection:{value:this.mirror.texture},mirrorMatrix:{value:this.mirrorMatrix},
      seaLevel:{value:0},mirrorWeight:{value:0},detail:{value:1},glowGain:{value:0},
      shading:{value:1},ripples:{value:this.ripples},inkImage:{value:view.effects.clouds.buffer.texture},
      sandDistance:{value:landscape.sandDistance},fluidGain:{value:0},
      sandMap:textureMap(sandData),sandPokes:{value:landscape.sandPokes},inkGain:{value:0},shake:{value:new Vector2()},
      paperMap:textureMap(paperData,true),mapPaperMap:textureMap(mapPaperData,true)
    }
    this.bloom=fullscreen(glowFragment,this.uniforms)
    this.horizontal=fullscreen(blurFragment,{image:{value:this.halo.texture},axis:{value:new Vector2(1,0)}})
    this.vertical=fullscreen(blurFragment,{image:{value:this.softLight.texture},axis:{value:new Vector2(0,1)}})
    this.shade=fullscreen(occlusionFragment,this.uniforms)
    this.screen=fullscreen(finishFragment,this.uniforms)
    this.liquid=new Scene()
    const waterMaterial=new ShaderMaterial({
      vertexShader:surfaceVertex,fragmentShader:surfaceFragment,uniforms:this.uniforms
    })
    const sand={vertexShader:sandboxVertex,fragmentShader:sandboxFragment,uniforms:this.uniforms}
    this.sandbox=new Mesh(landscape.sandbox,new ShaderMaterial(sand))
    this.sandbox.frustumCulled=false
    const slopes=new Mesh(landscape.slopes,new ShaderMaterial({...sand,defines:{SAND_SLOPE:1}}))
    view.scene.add(this.sandbox,slopes)
    this.channel=new Mesh(landscape.river,waterMaterial)
    this.liquid.add(this.channel)
    renderer.setClearColor(0,0)
    this.selector=document.getElementById('quality')
    let initial
    try{ initial=localStorage.getItem(qualityKey) }catch{}
    this.selector.value=modes.includes(initial)?initial:'auto'
    this.selector.onchange=()=>{
      try{ localStorage.setItem(qualityKey,this.selector.value) }catch{}
      this.configure(view,this.selector.value==='auto'?1:modes.indexOf(this.selector.value))
    }
    this.configure(view,Math.max(0,modes.indexOf(this.selector.value==='auto'?'high':this.selector.value)))
    addEventListener('resize',()=>this.configure(view,this.tier))
  }

  async preheat(view,progress){
    const {renderer,camera,scene,sun,landscape,effects}=view
    this.preheating=true
    await progress(36,'载入纸张与地表纹理')
    await this.texturesReady
    const compile=(world,eye,target)=>{
      renderer.setRenderTarget(target)
      return renderer.compileAsync(world,eye)
    }
    await progress(40,'准备水墨与光影')
    const passes=[compile(this.screen,this.flat,null),compile(this.liquid,camera,this.water),
      compile(effects.clouds.scene,camera,effects.clouds.buffer)]
    if(this.tier)passes.push(compile(this.shade,this.flat,this.occlusion),compile(this.bloom,this.flat,this.halo),
      compile(this.horizontal,this.flat,this.softLight),compile(this.vertical,this.flat,this.halo))
    await Promise.all(passes)
    const [east,south]=landscape.waterSites[Math.floor(landscape.waterSites.length/2)]
    const river={x:east,z:south}
    const empty=new Scene()
    for(const shadows of [false,true]){
      await progress(shadows?70:48,shadows?'准备近景与阴影':'准备军阵与旗帜')
      sun.castShadow=shadows
      await compile(scene,camera,this.base)
      if(this.tier){
        await progress(shadows?80:58,'准备河面倒影')
        renderer.clippingPlanes=[this.clip]
        renderer.render(empty,camera)
        await compile(scene,camera,this.mirror)
        renderer.clippingPlanes=[]
        renderer.render(empty,camera)
      }
      renderer.setRenderTarget(null)
      await progress(shadows?88:64,shadows?'绘制近景':'绘制河道')
      view.preview(river,shadows?61:216)
    }
    await progress(92,'绘制城池')
    const capital=view.entities.find(item=>item?.kind==='hq')
    view.preview(capital??river,65)
    await progress(96,'绘制全图')
    if(!view.wide)view.preview()
    view.render(performance.now())
    this.preheating=false
    this.last=0
    this.warmup=performance.now()+2700
  }

  configure(view,tier){
    this.tier=tier
    this.terrainMaps.terrainQuality.value=tier
    this.last=0
    this.warmup=performance.now()+2700
    this.slow=0
    this.steady=0
    const ratio=Math.min(devicePixelRatio,[.86,1.45,2][tier],Math.sqrt(pixels[tier]/(innerWidth*innerHeight)))
    view.renderer.setPixelRatio(ratio)
    const shadow=view.sun.shadow
    const size=[1024,2048,4096][tier]
    if(shadow.mapSize.x!==size){
      shadow.map?.dispose()
      shadow.map=null
      shadow.mapSize.set(size,size)
    }
    this.selector.dataset.active=modes[tier]
    view.scenery.previous=null
    view.scenery.tier=tier
  }

  adapt(view,time){
    if(this.preheating)return
    const frameTime=this.last?time-this.last:0
    this.last=time
    if(this.selector.value!=='auto'||time<this.warmup||document.hidden||frameTime<=0||frameTime>=1500)return
    if(frameTime>34){
      this.slow+=frameTime
      this.steady=0
      if(this.slow>2400&&this.tier===1)this.configure(view,0)
    }else{
      this.slow=Math.max(0,this.slow-frameTime)
      this.steady=frameTime<21?this.steady+frameTime:0
      if(this.steady>8000&&this.tier===0&&!view.overview)this.configure(view,1)
    }
  }

  disturb(east,south,amount){
    this.ripples[this.nextRipple++%8].set(east,south,this.uniforms.clock.value,amount)
  }

  drawMirror(view,level,width,height){
    const {renderer,scene,camera,center}=view
    const reflected=this.reflected
    const ratio=this.tier===2?.8:.49
    this.mirror.setSize(Math.max(1,Math.round(width*ratio)),Math.max(1,Math.round(height*ratio)))
    reflected.copy(camera)
    reflected.position.y=2*level-camera.position.y
    reflected.up.set(0,-1,0)
    reflected.lookAt(center.x,2*level-center.y,center.z)
    reflected.updateMatrixWorld()
    this.mirrorMatrix.multiplyMatrices(reflected.projectionMatrix,reflected.matrixWorldInverse)
    this.clip.constant=.12-level
    renderer.clippingPlanes=[this.clip]
    renderer.shadowMap.autoUpdate=false
    renderer.setRenderTarget(this.mirror)
    renderer.render(scene,reflected)
    renderer.shadowMap.autoUpdate=true
    renderer.clippingPlanes=[]
  }

  draw(view,time){
    const {renderer,camera,scene,center,span,landscape,influence}=view
    this.adapt(view,time)
    const {width,height}=renderer.domElement
    if(!width||!height)return
    const detail=1-MathUtils.smoothstep(span,88,255)
    const uniforms=this.uniforms
    uniforms.texel.value.set(1/width,1/height)
    uniforms.nearPlane.value=camera.near
    uniforms.farPlane.value=camera.far
    uniforms.clock.value=time*.001
    uniforms.shading.value=influence.resources?0:1-influence.uniforms.overview.value
    uniforms.detail.value=this.tier&&!influence.resources?detail:0
    uniforms.glowGain.value=uniforms.detail.value*(this.tier===2?.61:.53)
    const {widthSegments,heightSegments}=this.sandbox.geometry.parameters
    const spacingX=2*Math.ceil(Math.max(1080,1.38*span*view.aspect)/(2*widthSegments))
    const spacingZ=2*Math.ceil(Math.max(940,1.38*span)/(2*heightSegments))
    this.sandbox.position.set(Math.round(center.x/spacingX)*spacingX,sandLevel,Math.round(center.z/spacingZ)*spacingZ)
    this.sandbox.scale.set(widthSegments*spacingX,1,heightSegments*spacingZ)
    this.base.setSize(width,height)
    this.water.setSize(width,height)
    renderer.setRenderTarget(this.base)
    renderer.render(scene,camera)
    if(uniforms.detail.value>0){
      this.occlusion.setSize(Math.max(1,width>>1),Math.max(1,height>>1))
      renderer.setRenderTarget(this.occlusion)
      renderer.render(this.shade,this.flat)
    }
    const level=detail&&this.tier&&!influence.resources?landscape.mirrorLevel(center,span*(view.aspect+.65)):null
    uniforms.mirrorWeight.value=level===null?0:detail
    if(level!==null){
      uniforms.seaLevel.value=level
      this.drawMirror(view,level,width,height)
    }
    renderer.setRenderTarget(this.water)
    uniforms.riverFade.value=MathUtils.smoothstep(span,340,440)
    this.channel.visible=!influence.resources&&uniforms.riverFade.value<1
    renderer.render(this.liquid,camera)
    if(uniforms.glowGain.value>0){
      this.halo.setSize(Math.max(1,width>>2),Math.max(1,height>>2))
      this.softLight.setSize(this.halo.width,this.halo.height)
      renderer.setRenderTarget(this.halo)
      renderer.render(this.bloom,this.flat)
      renderer.setRenderTarget(this.softLight)
      renderer.render(this.horizontal,this.flat)
      renderer.setRenderTarget(this.halo)
      renderer.render(this.vertical,this.flat)
    }
    const elapsed=time-view.effects.shake
    const duration=view.effects.collapseShake?200:148
    const shake=span<84&&!influence.resources&&elapsed<duration?(view.effects.collapseShake?5:2.8)*(1-elapsed/duration):0
    uniforms.shake.value.set(shake?Math.cos(elapsed*.19)*shake/innerWidth:0,shake?Math.sin(elapsed*.23)*shake/innerHeight:0)
    const clouds=view.effects.clouds
    const ink=clouds.mesh.count&&!influence.resources?MathUtils.smoothstep(span,45,285)*(1-.33*uniforms.atlas.value):0
    uniforms.inkGain.value=ink
    uniforms.fluidGain.value=clouds.fluid.mesh.count&&!influence.resources?1-MathUtils.smoothstep(span,110,225):0
    if(ink>0||uniforms.fluidGain.value>0)clouds.draw(renderer,camera,width,height,this.tier,this.base.depthTexture,span<225)
    renderer.setRenderTarget(null)
    renderer.render(this.screen,this.flat)
    const sky=scene.background
    scene.background=null
    renderer.autoClear=false
    renderer.shadowMap.autoUpdate=false
    camera.layers.set(1)
    renderer.render(scene,camera)
    camera.layers.set(0)
    renderer.autoClear=true
    renderer.shadowMap.autoUpdate=true
    scene.background=sky
  }
}
