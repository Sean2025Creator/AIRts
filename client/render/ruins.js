import {Mesh,PlaneGeometry,ShaderMaterial,MathUtils} from 'three'

const lifetime=1850
const limit=64

function poolMesh(){
  const plane=new PlaneGeometry(24,24,12,12)
  const material=new ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
    uniforms:{age:{value:0},seed:{value:0}},
    vertexShader:`
      varying vec2 local;
      void main(){
        local=uv;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 local;
      uniform float age,seed;
      float hash(vec2 cell){
        vec3 value=fract(cell.xyx*.1031+seed);
        value+=dot(value,value.yzx+31.32);
        return fract((value.x+value.y)*value.z);
      }
      float wet(vec2 point){
        vec2 cell=floor(point),weight=fract(point);
        weight=weight*weight*(3.-2.*weight);
        return mix(mix(hash(cell),hash(cell+vec2(1.,0.)),weight.x),
          mix(hash(cell+vec2(0.,1.)),hash(cell+1.),weight.x),weight.y);
      }
      void main(){
        float distanceToCenter=length(local);
        if(distanceToCenter>1.41)discard;
        float soak=smoothstep(.10,.45,age);
        float dry=smoothstep(1.45,1.85,age);
        float growth=.74*soak+.045*smoothstep(.45,1.45,age);
        float grain=wet(local*37.);
        float cloud=wet(local*3.)*.58+wet(local*8.)*.29+grain*.13;
        float edge=distanceToCenter+(cloud-.5)*.57;
        float line=growth-dry*(.98+.55*(grain-.5));
        float deposit=1.-smoothstep(line-.055,line+.044,edge);
        float rim=1.-smoothstep(.015,.14,abs(edge-line));
        vec2 spot=local*5.7;
        float size=hash(floor(spot));
        float bead=1.-smoothstep(size*.21-.04,size*.21+.04,length(fract(spot)-.5));
        float speck=bead*smoothstep(.69,.97,size)*(1.-smoothstep(line+.16,line+.53,distanceToCenter));
        float pigment=deposit*(.82+.18*cloud)+.13*rim+.82*speck;
        float opacity=min(.994,pigment)*smoothstep(.1,.25,age)*(1.-smoothstep(.76,1.,dry));
        gl_FragColor=vec4(vec3(.002,.001,.0006),opacity);
      }`
  })
  const mesh=new Mesh(plane,material)
  mesh.frustumCulled=false
  mesh.renderOrder=1
  return mesh
}

function conform(mesh,land,building,width,depth){
  const {position,uv}=mesh.geometry.attributes
  const originX=Math.round(building.x/2)*2-12
  const originZ=Math.round(building.z/2)*2-12
  for(let index=0;index<position.count;index++){
    const east=originX+index%13*2
    const south=originZ+Math.floor(index/13)*2
    const inside=east>=0&&east<=1024&&south>=0&&south<=752
    const height=inside?land.channel?.beds[(east+south*513)/2]??land.height(east,south):0
    position.setXYZ(index,east,height+.012,south)
    uv.setXY(index,(east-building.x)/width,(south-building.z)/depth)
  }
  position.needsUpdate=uv.needsUpdate=true
  mesh.material.uniforms.seed.value=(building.id*.618034)%1
}

export class Ruins{
  constructor(scene){
    this.scene=scene
    this.active=new Map()
    this.spare=[]
  }
  release(id,item){
    this.scene.remove(item.pool)
    this.spare.push(item.pool)
    this.active.delete(id)
  }
  clear(){
    for(const [id,item] of this.active)this.release(id,item)
  }
  create(view,building){
    if(this.active.has(building.id))return
    const kind=building.kind==='farm'&&building.staffed?'ripe':building.kind
    const bounds=view.models[kind]?.geometry.boundingBox
    if(!bounds)return
    const width=MathUtils.clamp((bounds.max.x-bounds.min.x)*.88,2.7,7.6)
    const depth=MathUtils.clamp((bounds.max.z-bounds.min.z)*.88,2.7,7.6)
    if(this.active.size>=limit)this.release(...this.active.entries().next().value)
    const pool=this.spare.pop()??poolMesh()
    conform(pool,view.land,building,width,depth)
    pool.visible=false
    this.scene.add(pool)
    this.active.set(building.id,{pool,building,kind})
    return MathUtils.clamp(Math.sqrt(width*depth)*.215,.72,1.35)
  }
  draw(view,time){
    for(const [id,item] of this.active){
      item.start??=time
      const elapsed=time-item.start
      if(elapsed>=lifetime){
        this.release(id,item)
        continue
      }
      const {pool,building,kind}=item
      const visible=!view.overview&&!view.influence?.resources&&view.span<255
      pool.visible=visible&&elapsed>=100
      pool.material.uniforms.age.value=elapsed*.001
      if(!visible||elapsed>=450)continue
      const model=view.models[kind]
      if(model.count>=model.instanceMatrix.count)continue
      view.draw(kind,building.x,building.z,1,building.owner)
      model.geometry.attributes.assembly.setXY(model.count-1,-1-elapsed*.001,model.userData.inverseHeight)
    }
  }
}
