import * as Three from 'three'
import {terrain,tile} from '../atlas.js'
import {generator} from '../common.js'
import {Part} from './motion.js'
import {foliage} from './render/models.js'
import {CanopyMotion} from './render/motion.js'

export class Scenery {
  constructor(scene,land,motion){
    const random=generator(78231)
    this.groves=[]
    this.canopies=[]
    this.bend=new CanopyMotion()
    this.meshes={}
    this.matrix=new Three.Matrix4()
    for(const kind of ['pine','maple','tree','grass','rock','bamboo','reed']){
      const mesh=new Three.InstancedMesh(foliage(kind,Part),motion.plants,12000)
      mesh.customDepthMaterial=motion.depth
      mesh.count=0
      mesh.castShadow=kind!=='grass'
      mesh.receiveShadow=true
      mesh.frustumCulled=false
      this.meshes[kind]=mesh
      scene.add(mesh)
    }
    for(let index=0;index<10500;index++){
      const east=random()*1024,south=random()*752
      if(!land.height(east,south))continue
      const variant=random()
      const tree=variant<.09?'maple':variant<.59?'pine':variant<.72?'bamboo':'tree'
      const grove={east,south,items:[]}
      for(let stem=0;stem<7;stem++){
        const posX=east+random()*14-7,posZ=south+random()*14-7
        const height=land.height(posX,posZ)
        const sample=Math.floor(posX/2)+Math.floor(posZ/2)*513
        if(!height||land.river[sample]<4.3)continue
        const form=terrain[tile({x:posX,z:posZ})]
        if(form==='bridge'||form==='river')continue
        const upland=form==='mountain'||form==='hill'
        const choice=random(),size=random()
        if(upland&&stem>3)continue
        const kind=land.river[sample]<5.95?'reed':form==='forest'||(!upland&&choice<.12)?tree:
          choice<(form==='mountain'?.045:upland?.19:.055)?'rock':'grass'
        grove.items.push({kind,x:posX,z:posZ,height,scale:upland?.57+size*.84:.55+size*.83})
      }
      if(grove.items.length)this.groves.push(grove)
    }
  }
  update(bounds,bulky,mines,span,standby){
    const visibleKey=[Math.floor(bounds.x/10),Math.floor(bounds.z/10),Math.ceil(bounds.width/10),Math.ceil(bounds.height/10),Math.ceil(span/10),this.tier,mines.length,standby.size,...bulky.map(item=>item.id)].join('/')
    if(visibleKey===this.previous)return
    this.previous=visibleKey
    this.canopies.length=0
    this.bend.last=-Infinity
    const blocked=[]
    for(const item of [...bulky,...mines])blocked.push({x:item.x,z:item.z,radius:item.kind==='hq'?81:item.kind==='ore'?17:43})
    for(const seat of standby.values())blocked.push({x:seat.x,z:seat.z+1,radius:14})
    for(const mesh of Object.values(this.meshes))mesh.count=0
    for(const grove of this.groves){
      if(Math.abs(bounds.x-grove.east)>bounds.width*.5+36||Math.abs(bounds.z-grove.south)>bounds.height*.5+36)continue
      for(const item of grove.items){
        if(item.kind==='grass'&&span>[65,125,172][this.tier])continue
        if(span>360&&item.scale<.83)continue
        if(blocked.some(other=>(item.x-other.x)**2+(item.z-other.z)**2<other.radius))continue
        const mesh=this.meshes[item.kind]
        if(mesh.count>=mesh.instanceMatrix.count)continue
        if(item.kind==='rock'){
          this.matrix.makeRotationY(item.x*3.81+item.z).scale({x:item.scale,y:item.scale,z:item.scale*.82})
        }else{
          item.cell=tile(item)
          item.mesh=mesh
          item.slot=mesh.count
          item.tree=item.kind!=='grass'&&item.kind!=='reed'
          this.canopies.push(item)
          this.matrix.makeScale(item.scale,item.scale,item.scale)
        }
        this.matrix.setPosition(item.x,item.height-.13,item.z)
        mesh.setMatrixAt(mesh.count++,this.matrix)
      }
    }
    for(const mesh of Object.values(this.meshes)){
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0,mesh.count*16)
      mesh.instanceMatrix.needsUpdate=true
    }
  }
}
