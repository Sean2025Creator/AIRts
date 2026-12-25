import {InstancedBufferAttribute,InstancedMesh,DynamicDrawUsage,PlaneGeometry,ShaderMaterial,Matrix4} from 'three'

const lifetime={foundation:600,complete:1200}
export function buildProgress(unit,now){
  if(!unit.inkStage)return 1
  const elapsed=Math.max(0,now-unit.inkAt)
  return Math.min(1,elapsed/lifetime[unit.inkStage])
}

export function trackBuilding(unit,previousFlags,now,full){
  if(full)return
  const began=previousFlags==null&&!!(unit.flags&1)
  const finished=!!(previousFlags&1)&&!(unit.flags&1)
  if(!began&&!finished)return
  unit.inkStage=began?'foundation':'complete'
  unit.inkAt=now
}

function assemblyMaterial(source){
  const material=source.clone()
  material.customProgramCacheKey=()=>source.type+'-assembly'
  material.onBeforeCompile=(shader,renderer)=>{
    source.onBeforeCompile(shader,renderer)
    const fields='varying vec3 wall; varying vec2 reveal;\n'
    shader.vertexShader=fields+'attribute vec2 assembly;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      reveal=assembly;
      wall=position;
      if(assembly.x<0.){
        float sink=smoothstep(.15,.45,-assembly.x-1.);
        transformed.y*=1.-.72*sink;
        transformed.xz*=1.-.41*sink;
      }else if(assembly.x<1.){
        float rebound=smoothstep(.7,.89,assembly.x)*(1.-smoothstep(.89,1.,assembly.x));
        transformed.y*=1.+rebound*.047;
      }
      #include <project_vertex>`)
    shader.fragmentShader=fields+shader.fragmentShader.replace('#include <clipping_planes_fragment>',`
      #include <clipping_planes_fragment>
      float pigment=0.;
      if(reveal.x<0.){
        float age=-reveal.x-1.;
        float height=max(0.,wall.y)*reveal.y;
        float erosion=smoothstep(.15,.45,age);
        float vein=.095*sin(wall.x*2.4+wall.z*1.7)+.061*cos(wall.z*4.2-wall.y*3.)+
          .035*sin(wall.x*15.-wall.z*11.+wall.y*17.);
        float fringe=length(wall.xz)*.049;
        if(height+vein+fringe>1.55-1.82*sqrt(erosion))discard;
        pigment=smoothstep(.0,.15,age+vein*.14);
      }else if(reveal.x<1.){
        float height=max(0.,wall.y)*reveal.y;
        float inkFlow=.047*sin(wall.x*2.+wall.z*1.76)+.035*cos(wall.z*3.5+wall.y*2.);
        vec3 block=fract(floor(wall*7.)*.1031);
        float grain=fract(dot(block,block.yzx+31.32)*12.73);
        float frontier=1.63*reveal.x-.15-height+inkFlow+.091*(grain-.5);
        if(frontier<0.)discard;
        pigment=1.-smoothstep(.06,.32,frontier);
      }`)
    if(!source.isMeshDepthMaterial)shader.fragmentShader=shader.fragmentShader.replace(
      '#include <opaque_fragment>',`
      outgoingLight=mix(outgoingLight,vec3(0.),pigment);
      #include <opaque_fragment>`)
  }
  return material
}

export class Construction{
  constructor(scene,motion){
    this.material=assemblyMaterial(motion.buildings)
    this.depth=assemblyMaterial(motion.depth)
    this.matrix=new Matrix4()
    const geometry=new PlaneGeometry(11,11)
    geometry.rotateX(-Math.PI/2)
    this.stains=new InstancedBufferAttribute(new Float32Array(384*2),2).setUsage(DynamicDrawUsage)
    geometry.setAttribute('stain',this.stains)
    this.pools=new InstancedMesh(geometry,new ShaderMaterial({
      transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,
      vertexShader:`
        attribute vec2 stain;
        varying vec2 drip,stage;
        void main(){
          drip=uv*2.-1.;
          stage=stain;
          gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        varying vec2 drip,stage;
        void main(){
          float radius=length(drip);
          float theta=atan(drip.y,drip.x);
          float ripple=.08*sin(theta*7.+1.2)+.053*sin(theta*13.)+.028*cos(theta*23.);
          float edge=radius+ripple*smoothstep(.08,.48,radius);
          float amount=mix(smoothstep(0.,.84,stage.x),1.,stage.y);
          float wash=1.-smoothstep(.71*amount,.91*amount+.01,edge);
          float opacity=mix(.77-.58*smoothstep(.52,1.,stage.x),.58*(1.-smoothstep(.13,.93,stage.x)),stage.y);
          gl_FragColor=vec4(vec3(.012,.008,.004),wash*opacity);
        }`
    }),384)
    this.pools.frustumCulled=false
    this.pools.count=0
    this.pools.instanceMatrix.setUsage(DynamicDrawUsage)
    scene.add(this.pools)
  }
  bind(mesh){
    const geometry=mesh.geometry
    geometry.computeBoundingBox()
    mesh.userData.inverseHeight=1/Math.max(.1,geometry.boundingBox.max.y)
    geometry.setAttribute('assembly',new InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count*2),2).setUsage(DynamicDrawUsage))
    mesh.material=this.material
    mesh.customDepthMaterial=this.depth
  }
  begin(){this.pools.count=0}
  place(mesh,unit,ground,now,enabled){
    const progress=enabled?buildProgress(unit,now):1
    const slot=mesh.count-1
    mesh.geometry.attributes.assembly.setXY(slot,progress,mesh.userData.inverseHeight)
    const site=unit.flags&1
    if(!enabled||(!site&&progress>=1)||this.pools.count>=this.stains.count)return
    const index=this.pools.count++
    this.pools.setMatrixAt(index,this.matrix.makeTranslation(unit.x,ground+.085,unit.z))
    this.stains.setXY(index,progress,site?0:1)
  }
  upload(){
    this.pools.visible=this.pools.count>0
    if(!this.pools.visible)return
    for(const attribute of [this.stains,this.pools.instanceMatrix]){
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0,this.pools.count*attribute.itemSize)
      attribute.needsUpdate=true
    }
  }
}
