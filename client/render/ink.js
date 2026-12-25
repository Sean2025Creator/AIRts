import {
  AdditiveBlending, BufferGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh,
  Matrix4, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderTarget, MathUtils
} from 'three'
import {InkFluid} from './fluid.js'

const capacity=256
const blend=new ShaderMaterial({
  depthTest:false,depthWrite:false,transparent:true,blending:AdditiveBlending,
  vertexShader:`
    attribute vec4 splash;
    uniform vec2 viewport;
    varying vec2 point;
    varying vec4 drop;
    void main(){
      drop=splash;
      point=uv*2.-1.;
      vec4 anchor=projectionMatrix*viewMatrix*instanceMatrix[3];
      float radius=mix(mix(11.,29.,splash.y),mix(4.6,8.4,splash.y),splash.w)*(.62+.6*splash.x);
      float reach=radius*2./viewport.y*anchor.w;
      anchor.xy+=point*vec2(viewport.y/viewport.x,1.)*reach;
      gl_Position=anchor;
    }`,
  fragmentShader:`
    varying vec2 point;
    varying vec4 drop;
    void main(){
      float age=drop.x,seed=drop.z;
      vec2 flow=point+.085*vec2(sin(point.y*9.+seed+age*6.),cos(point.x*8.-seed-age*4.));
      float density=max(0.,1.-length(flow)*1.17);
      for(int index=0;index<5;index++){
        float angle=float(index)*2.4+seed+age*.54;
        vec2 drip=vec2(cos(angle),sin(angle))*(.29+.51*age);
        density+=max(0.,1.-length(flow-drip)*(5.2+float(index)))*.75;
      }
      float fade=(1.-smoothstep(.24,1.,age))*smoothstep(0.,.08,age);
      gl_FragColor=vec4(density*fade,0.,0.,1.);
    }`,
  uniforms:{viewport:{value:new Vector2()}}
})

export class InkClouds {
  constructor(){
    this.scene=new Scene()
    this.fluid=new InkFluid(this.scene)
    this.buffer=new WebGLRenderTarget(1,1,{depthBuffer:false})
    this.mesh=new InstancedMesh(new PlaneGeometry(2,2),blend.clone(),capacity)
    this.mesh.frustumCulled=false
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.drops=new InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(DynamicDrawUsage)
    this.mesh.geometry.setAttribute('splash',this.drops)
    this.scene.add(this.mesh)
    this.matrix=new Matrix4()
    this.spots=new Map()
    this.clear()
  }
  clear(){
    this.fluid.clear()
    this.spots.clear()
    this.mesh.count=0
  }
  spill(view,entity,force){
    const {x,z}=entity
    if(view.span<45||view.influence?.resources)return
    const grid=MathUtils.clamp(view.span*.022,3,19)
    const key=Math.floor(x/grid)+512*Math.floor(z/grid)
    const previous=this.spots.get(key)
    if(previous&&previous.age<.3){
      previous.force=Math.min(1,previous.force+force*.44)
      return
    }
    if(!previous&&this.spots.size>=capacity)return
    this.spots.set(key,{x,z,y:view.land.height(x,z)+1,force,age:0,seed:(x*27+z*19)%47})
  }
  update(delta,tier,atlas=0){
    const mesh=this.mesh
    mesh.count=0
    for(const [key,spot] of this.spots){
      spot.age+=delta
      const progress=spot.age/MathUtils.lerp(.79+spot.force*.48,.62,atlas)
      if(progress>=1){this.spots.delete(key);continue}
      if(mesh.count>=[80,172,capacity][tier])continue
      mesh.setMatrixAt(mesh.count,this.matrix.makeTranslation(spot.x,spot.y,spot.z))
      this.drops.setXYZW(mesh.count++,progress,spot.force,spot.seed,atlas)
    }
    if(mesh.count){
      mesh.instanceMatrix.needsUpdate=true
      this.drops.needsUpdate=true
    }
  }
  draw(renderer,camera,width,height,tier,depth,near){
    const scale=near?[.5,.75,1][tier]:[.25,.375,.5][tier]
    this.buffer.setSize(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)))
    const uniforms=this.fluid.mesh.material.uniforms
    uniforms.bufferSize.value.set(this.buffer.width,this.buffer.height)
    uniforms.depthImage.value=depth
    this.mesh.material.uniforms.viewport.value.set(width,height)
    renderer.setRenderTarget(this.buffer)
    renderer.render(this.scene,camera)
  }
}

const fadeCapacity=96
const fadeMaterial=new ShaderMaterial({
  vertexShader:`
    attribute float erode;
    varying vec3 grain;
    varying vec3 pigment;
    varying float progress;
    void main(){
      progress=erode;
      grain=position*6.+instanceMatrix[3].xyz;
      pigment=instanceColor;
      vec3 local=position;
      local.xz*=1.-.32*erode;
      local.y=local.y*(1.-.67*erode)+.59*erode;
      gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(local,1.);
    }`,
  fragmentShader:`
    varying vec3 grain;
    varying vec3 pigment;
    varying float progress;
    float noise(vec3 cell){
      cell=fract(cell*.1031);
      cell+=dot(cell,cell.yzx+31.73);
      return fract((cell.x+cell.y)*cell.z);
    }
    void main(){
      float cloud=.63*noise(floor(grain*.47))+.37*noise(floor(grain));
      float edge=cloud-progress;
      if(edge<0.)discard;
      gl_FragColor=vec4(pigment*smoothstep(.44,.95,edge)*(1.-smoothstep(0.,.19,progress)),1.);
    }`
})

export class Dissolves {
  constructor(scene){
    this.scene=scene
    this.batches=new Map()
    this.count=0
  }
  clear(){
    this.count=0
    for(const mesh of this.batches.values())mesh.count=0
  }
  capture(source,slot,tier){
    if(!source||slot>=source.count||this.count>=[28,72,fadeCapacity][tier])return
    let mesh=this.batches.get(source)
    if(!mesh){
      const geometry=new BufferGeometry()
      geometry.setIndex(source.geometry.index)
      geometry.setAttribute('position',source.geometry.attributes.position)
      geometry.setAttribute('erode',new InstancedBufferAttribute(new Float32Array(fadeCapacity),1).setUsage(DynamicDrawUsage))
      mesh=new InstancedMesh(geometry,fadeMaterial,fadeCapacity)
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.instanceColor=new InstancedBufferAttribute(new Float32Array(fadeCapacity*3),3).setUsage(DynamicDrawUsage)
      mesh.frustumCulled=false
      mesh.count=0
      this.scene.add(mesh)
      this.batches.set(source,mesh)
    }
    const target=mesh.count++
    mesh.instanceMatrix.copyAt(target,source.instanceMatrix,slot)
    mesh.instanceColor.copyAt(target,source.instanceColor,slot)
    mesh.geometry.attributes.erode.setX(target,0)
    this.count++
  }
  update(delta,visible){
    this.count=0
    for(const mesh of this.batches.values()){
      const progress=mesh.geometry.attributes.erode
      let remaining=0
      for(let index=0;index<mesh.count;index++){
        const age=progress.getX(index)+delta*1.83
        if(age>=1)continue
        if(index!==remaining){
          mesh.instanceMatrix.copyAt(remaining,mesh.instanceMatrix,index)
          mesh.instanceColor.copyAt(remaining,mesh.instanceColor,index)
        }
        progress.setX(remaining++,age)
      }
      mesh.count=remaining
      this.count+=remaining
      mesh.visible=visible&&remaining>0
      if(mesh.visible)progress.needsUpdate=mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true
    }
  }
}
