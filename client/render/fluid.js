import {
  AdditiveBlending,DynamicDrawUsage,InstancedBufferAttribute,InstancedMesh,MathUtils,
  PlaneGeometry,ShaderMaterial,Vector2,Vector3
} from 'three'

const budgets=[180,640,1200]
const maxTrail=7
const capacity=budgets[2]*(maxTrail+1)
const smooth=MathUtils.smoothstep

function densityLayer(){
  const geometry=new PlaneGeometry(2,2)
  geometry.setAttribute('bead',new InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(DynamicDrawUsage))
  geometry.setAttribute('stem',new InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(DynamicDrawUsage))
  const material=new ShaderMaterial({
    transparent:true,blending:AdditiveBlending,depthTest:false,depthWrite:false,
    uniforms:{depthImage:{value:null},bufferSize:{value:new Vector2()}},
    vertexShader:`
      attribute vec4 bead,stem;
      varying vec2 offset,axis,radii;
      varying float front;
      void main(){
        vec4 center=viewMatrix*vec4(bead.xyz,1.);
        axis=(viewMatrix*vec4(stem.xyz-bead.xyz,0.)).xy;
        radii=vec2(bead.w,stem.w);
        offset=axis*.5+position.xy*(abs(axis)*.5+max(bead.w,stem.w));
        center.xy+=offset;
        gl_Position=projectionMatrix*center;
        center.z+=bead.w*.52;
        vec4 surface=projectionMatrix*center;
        front=.5+.5*surface.z/surface.w;
      }`,
    fragmentShader:`
      uniform sampler2D depthImage;
      uniform vec2 bufferSize;
      varying vec2 offset,axis,radii;
      varying float front;
      void main(){
        float along=clamp(dot(offset,axis)/max(.000001,dot(axis,axis)),0.,1.);
        vec2 point=(offset-axis*along)/max(.001,mix(radii.x,radii.y,along));
        float density=max(0.,1.-dot(point,point));
        if(density<=0.||front>texture2D(depthImage,gl_FragCoord.xy/bufferSize).r)discard;
        gl_FragColor=vec4(0.,density*density,0.,1.);
      }`
  })
  const mesh=new InstancedMesh(geometry,material,capacity)
  mesh.frustumCulled=false
  mesh.count=0
  return mesh
}

const separation=new Vector3(),impulse=new Vector3()

function advance(drops,seconds,land){
  for(let index=0;index<drops.length;index++){
    const drop=drops[index]
    if(drop.spent)continue
    for(let other=index+1;other<drops.length;other++){
      const near=drops[other]
      if(near.spent)continue
      const gap=separation.subVectors(near.position,drop.position).lengthSq()
      const reach=(near.radius+drop.radius)*1.65
      if(gap>=reach*reach||gap<1e-7)continue
      const ratio=Math.sqrt(gap)/reach
      const weight=(1-ratio)*seconds
      impulse.subVectors(near.velocity,drop.velocity).multiplyScalar(1.55*weight)
      impulse.addScaledVector(separation,weight*(ratio-.42)*85)
      drop.velocity.add(impulse)
      near.velocity.sub(impulse)
    }
    drop.velocity.y-=47*seconds
    const angle=drop.spin*seconds
    const east=drop.velocity.x
    drop.velocity.x=east*Math.cos(angle)-drop.velocity.z*Math.sin(angle)
    drop.velocity.z=east*Math.sin(angle)+drop.velocity.z*Math.cos(angle)
    drop.velocity.multiplyScalar(Math.exp(-1.65*seconds))
    drop.position.addScaledVector(drop.velocity,seconds)
    const point=drop.position
    if(point.y<=land.height(point.x,point.z)+.025)drop.spent=true
  }
}

export class InkFluid{
  constructor(scene){
    this.mesh=densityLayer()
    scene.add(this.mesh)
    this.bursts=[]
    this.count=0
  }
  clear(){
    this.bursts.length=this.mesh.count=this.count=0
  }
  splash(view,entity,blast,heavy,scale,impactY){
    const tier=view.daylight.tier
    const budget=budgets[tier]
    const siege=impactY!=null
    const count=siege?[28,44,60][tier]:blast?[22,34,46][tier]:heavy?7:4
    if(blast){
      while(this.count+count>budget&&this.bursts.length){
        const first=this.bursts.findIndex(burst=>!burst.blast)
        const [retired]=this.bursts.splice(Math.max(first,0),1)
        this.count-=retired.drops.length
      }
    }else if(this.count+count>budget*.68)return
    const drops=[]
    const ground=view.land.height(entity.x,entity.z)
    const phase=Math.random()*Math.PI*2
    const swirl=Math.random()<.5?-1:1
    const size=blast?scale:heavy?.46:.33
    for(let index=0;index<count;index++){
      const main=index%4===0
      const angle=phase+Math.floor(index/4)*2.4+(Math.random()-.5)*(main?.43:1.55)
      const east=Math.cos(angle),south=Math.sin(angle)
      const offset=siege?.32+Math.random()*.92:size*(.8+Math.random()*.7)
      const speed=(main?28+Math.random()*13:15+Math.random()*31)*size
      const lift=siege?4+Math.random()*17:(2+Math.random()*14)*(blast?1:.52)
      const height=siege?impactY+Math.random()*.72:ground+size*(1.65+Math.random()*1.1)
      const position=new Vector3(entity.x+offset*east,height,entity.z+offset*south)
      const velocity=new Vector3(east*speed,lift,south*speed)
      const radius=(main?.39+Math.random()*.27:.095+Math.random()*.20)*size
      const spin=swirl*(main?1.7+Math.random()*2.9:Math.random()*2)
      drops.push({position,velocity,radius,main,spin,spent:false,breakAt:.16+.15*Math.random()})
    }
    this.count+=drops.length
    this.bursts.push({drops,age:0,blast,life:blast?.72:.41})
  }
  update(view,delta,visible){
    const mesh=this.mesh,{bead:beads,stem}=mesh.geometry.attributes
    mesh.count=0
    let remaining=0
    for(const burst of this.bursts){
      const elapsed=burst.started?delta:0
      burst.started=true
      burst.age+=elapsed
      if(burst.age>=burst.life){
        this.count-=burst.drops.length
        continue
      }
      this.bursts[remaining++]=burst
      const steps=Math.ceil(elapsed*100)
      for(let step=0;step<steps;step++)advance(burst.drops,elapsed/steps,view.land)
      if(!visible)continue
      const age=burst.age
      for(const drop of burst.drops){
        if(drop.spent)continue
        const {position,velocity,breakAt}=drop
        const radius=drop.radius*(1-smooth(age,burst.life*.54,burst.life))
        if(radius<.025)continue
        beads.setXYZW(mesh.count,position.x,position.y,position.z,radius)
        stem.setXYZW(mesh.count++,position.x,position.y,position.z,radius)
        if(!drop.main||!age||age>breakAt+.13)continue
        const pinch=smooth(age,breakAt-.05,breakAt+.13)
        const length=Math.min(age,burst.blast?.173:.067)*(1-.48*pinch)
        const samples=[4,5,maxTrail][view.daylight.tier]
        let last=mesh.count-1
        for(let index=1;index<=samples;index++){
          const progress=index/samples
          const delay=length*progress
          const back=Math.expm1(1.65*delay)/1.65
          const bend=drop.spin*delay*.5
          const across=back*Math.cos(bend)
          const turn=back*Math.sin(bend)
          const width=radius*(.73-.61*progress)*(1-pinch*Math.sin(progress*Math.PI))
          if(width<.035){last=-1;continue}
          beads.setXYZW(mesh.count,position.x-velocity.x*across-velocity.z*turn,
            position.y-velocity.y*back-47*(back-delay)/1.65,position.z-velocity.z*across+velocity.x*turn,width)
          stem.copyAt(mesh.count,beads,last<0?mesh.count:last)
          last=mesh.count++
        }
      }
    }
    this.bursts.length=remaining
    mesh.visible=mesh.count>0
    if(mesh.count){
      for(const attribute of [beads,stem]){
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0,mesh.count*4)
        attribute.needsUpdate=true
      }
    }
  }
}
