import {DataTexture, RedFormat, LinearFilter, Mesh, MeshLambertMaterial, Color, InstancedMesh, PlaneGeometry, Matrix4, BufferGeometry, Float32BufferAttribute, Vector4, MathUtils} from 'three'
import {blocks,outcrop} from './models.js'
import {coastPoint} from './ground.js'

const stride=513,step=2
export const sandLevel=-5.86
const grid=(east,south)=>Math.round(east/step)+Math.round(south/step)*stride
const inside=(east,south)=>east>=0&&east<1024&&south>=0&&south<752
const smooth=MathUtils.smoothstep

export function sculpt(land,lines,terrain){
  const levels=land.heights.slice(),distance=land.river
  const flows=new Float32Array(distance.length*2)
  const crossings=[]
  distance.fill(24)
  for(const path of lines){
    let traveled=0
    for(let index=1;index<path.length;index++){
      const [startX,startZ]=path[index-1],[endX,endZ]=path[index]
      const length=Math.ceil(Math.hypot(endX-startX,endZ-startZ))
      const east=(endX-startX)/length,south=(endZ-startZ)/length
      for(let along=0;along<length;along++,traveled++){
        const centerX=startX+east*along,centerZ=startZ+south*along
        if(traveled%76===38&&terrain(centerX,centerZ)==='bridge')
          crossings.push({east:centerX,south:centerZ,angle:Math.atan2(east,south)})
        const center=grid(centerX,centerZ)
        for(let row=-4;row<=4;row++)for(let col=-4;col<=4;col++){
          const offset=center+row*stride+col
          const delta=Math.hypot(offset%stride*step-centerX,Math.floor(offset/stride)*step-centerZ)
          if(delta>=distance[offset])continue
          distance[offset]=delta
          flows[offset*2]=east
          flows[offset*2+1]=south
          levels[offset]=land.heights[center]
        }
      }
    }
  }
  for(let pass=0;pass<5;pass++){
    const prior=levels.slice()
    for(let index=stride;index<levels.length-stride;index++){
      if(distance[index]>8)continue
      levels[index]=(prior[index]*2+prior[index-1]+prior[index+1]+prior[index-stride]+prior[index+stride])/6
    }
  }
  const beds=land.heights.slice()
  for(let index=0;index<beds.length;index++){
    if(!beds[index])continue
    const bank=distance[index],east=index%stride*step,south=Math.floor(index/stride)*step
    const rise=land.heights[index]
    const elevation=rise
    const water=Math.max(.025,levels[index]-.52)
    levels[index]=water
    const lip=smooth(bank,2.45,5.2)
    const ground=MathUtils.lerp(water+.37,elevation,smooth(bank,4.3,7.5))
    const crossing=terrain(east,south)==='bridge'
    beds[index]=MathUtils.lerp(water-1.68,ground,lip)
    land.heights[index]=Math.max(beds[index],bank<=4.6?water+(crossing?.71:.03):0)
  }
  for(const crossing of crossings){
    const bridgeLevel=levels[grid(crossing.east,crossing.south)]
    const cosine=Math.cos(crossing.angle),sine=Math.sin(crossing.angle)
    for(let east=Math.floor(crossing.east/step)-4;east<=Math.floor(crossing.east/step)+4;east++){
      for(let south=Math.floor(crossing.south/step)-4;south<=Math.floor(crossing.south/step)+4;south++){
        const index=east+south*stride
        const horizontal=east*step-crossing.east,vertical=south*step-crossing.south
        const across=Math.abs(horizontal*cosine-vertical*sine)
        const along=Math.abs(horizontal*sine+vertical*cosine)
        if(across>6.5||along>3.72)continue
        levels[index]=bridgeLevel
        beds[index]=Math.min(beds[index],bridgeLevel+.2)
        land.heights[index]=bridgeLevel+.71
      }
    }
  }
  return {levels,beds,flows,crossings}
}

function bridge(){
  const {box,finish}=blocks()
  const stone=(east,up,south,width,height,depth,color='#a49989')=>box(color,east,up,south,width,height,depth,0,[-1,0,0])
  stone(0,.49,0,12,.44,5.2)
  for(const side of [-1,1]){
    stone(side*4.31,-.72,0,1.55,2.89,5.34,'#726759')
    stone(side*4.31,-.37,0,1.98,.26,5.59)
    for(let block=0;block<5;block++){
      stone(side*(3.62-block*.54),-.54+block*.19,0,.65,1.32-block*.28,5)
    }
    stone(0,.82,side*2.53,12,.32,.39,'#c0b49c')
    for(let post=-3;post<=3;post++){
      stone(post*1.77,1.12,side*2.53,.66,.57,.59)
      if(Math.abs(post)===3){
        box('#45312b',post*1.77,1.78,side*2.53,.16,1,.16)
        box('#ffbb48',post*1.77,2.28,side*2.53,.36,.49,.36)
      }
    }
  }
  return finish()
}

const shoreLimit=4.62

export function riverSurface(land){
  const {levels,beds,flows}=land.channel
  const positions=[],currents=[],indices=[],sites=[]
  const slots=new Map()
  function corner(index){
    if(slots.has(index))return slots.get(index)
    const point=[index%stride*step,levels[index]+.025,Math.floor(index/stride)*step,
      flows[index*2],flows[index*2+1],land.river[index]]
    point.push(Math.min(shoreLimit-point[5],point[1]-beds[index]))
    slots.set(index,point)
    return point
  }
  function append(point){
    positions.push(point[0],point[1],point[2])
    currents.push(point[3],point[4],point[5])
  }
  function triangle(vertices){
    const start=positions.length/3
    let prior=vertices[2]
    for(const point of vertices){
      if((prior[6]>0)!==(point[6]>0)){
        const ratio=prior[6]/(prior[6]-point[6])
        append(prior.map((value,index)=>MathUtils.lerp(value,point[index],ratio)))
      }
      if(point[6]>0)append(point)
      prior=point
    }
    const count=positions.length/3-start
    if(count>=3)indices.push(start,start+1,start+2)
    if(count===4)indices.push(start,start+2,start+3)
  }
  for(let row=0;row<376;row++)for(let col=0;col<512;col++){
    const index=row*stride+col
    if(!land.land[index]||land.river[index]>shoreLimit+step*Math.SQRT2)continue
    if(land.river[index]<1.55)sites.push([col*step,row*step,levels[index]])
    const nw=corner(index),ne=corner(index+1),sw=corner(index+stride),se=corner(index+stride+1)
    triangle([nw,sw,ne])
    triangle([ne,sw,se])
  }
  const river=new BufferGeometry()
  river.setAttribute('position',new Float32BufferAttribute(positions,3))
  river.setAttribute('current',new Float32BufferAttribute(currents,3))
  river.setIndex(indices)
  return {river,sites}
}

export function sandSlopes(land){
  const {beds}=land.channel
  const floor=sandLevel-2.5
  const heights=new Float32Array(beds.length).fill(floor)
  for(let index=0;index<land.coast.length;index++){
    if(!land.coast[index])continue
    const height=beds[index]
    heights[index]=height
    const reach=6+height*.21
    const radius=Math.ceil(reach/step)
    for(let row=-radius;row<=radius;row++)for(let col=-radius;col<=radius;col++){
      const neighbor=index+row*stride+col
      if(land.coast[neighbor]||land.land[neighbor])continue
      const weight=1-Math.sqrt(row*row+col*col)*step/reach
      if(weight<=0)continue
      heights[neighbor]=Math.max(heights[neighbor],floor+(height-floor)*weight**1.5)
    }
  }
  const positions=[],indices=[]
  const slots=new Int32Array(beds.length).fill(-1)
  function vertex(index){
    if(slots[index]===-1){
      slots[index]=positions.length/3
      const [east,south]=coastPoint(land,index)
      positions.push(east,heights[index],south)
    }
    return slots[index]
  }
  for(let row=0;row<376;row++)for(let col=0;col<512;col++){
    const index=row*stride+col
    if(land.land[index])continue
    if(Math.max(heights[index],heights[index+1],heights[index+stride],heights[index+stride+1])<=floor)continue
    const nw=vertex(index),ne=vertex(index+1),sw=vertex(index+stride),se=vertex(index+stride+1)
    indices.push(nw,sw,ne,ne,sw,se)
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

export function sandDistanceMap(land){
  const margin=16,width=512+margin*2,height=376+margin*2
  const distances=new Float32Array(width*height).fill(32)
  for(let row=0;row<376;row++)for(let col=0;col<512;col++){
    if(land.land[row*stride+col])distances[(row+margin)*width+col+margin]=0
  }
  for(const direction of [1,-1]){
    const diagonal=step*Math.SQRT2
    const prior=direction*width
    for(let row=1;row<height-1;row++)for(let col=1;col<width-1;col++){
      const cell=direction>0?row*width+col:distances.length-1-(row*width+col)
      distances[cell]=Math.min(distances[cell],distances[cell-direction]+step,distances[cell-prior]+step,
        distances[cell-prior-1]+diagonal,distances[cell-prior+1]+diagonal)
    }
  }
  const pixels=Uint8Array.from(distances,value=>Math.round(value*255/32))
  const texture=new DataTexture(pixels,width,height,RedFormat)
  texture.magFilter=texture.minFilter=LinearFilter
  texture.needsUpdate=true
  return texture
}

export function ridgeSurface(land){
  const relief=new Float32Array(land.heights.length)
  const {beds}=land.channel
  const seeds=[]
  for(let south=4;south<752;south+=8)for(let east=4;east<1024;east+=8){
    const index=grid(east,south)
    if(!land.land[index]||land.river[index]<9||!land.mountain(east,south))continue
    let along=0,diagonal=0,nearby=0
    for(let row=-1;row<=1;row++)for(let col=-1;col<=1;col++){
      if(!row&&!col)continue
      const neighborX=east+col*8,neighborZ=south+row*8
      if(!inside(neighborX,neighborZ)||!land.mountain(neighborX,neighborZ))continue
      along+=col*col-row*row
      diagonal+=2*col*row
      nearby++
    }
    const seed=(Math.imul(index^(index>>>5),1274126177)>>>0)/4294967296
    const axis=.5*Math.atan2(diagonal,along)+(seed-.5)*.38
    seeds.push({east,south,nearby,seed,axis})
  }
  const summits=[]
  seeds.sort((first,second)=>second.seed-first.seed)
  for(const {east,south,nearby,seed,axis} of seeds){
    const major=!summits.some(peak=>(peak.east-east)**2+(peak.south-south)**2<13**2)
    if(major)summits.push({east,south})
    const width=nearby?7.35+1.18*seed:5.26
    const depth=nearby?5.9+seed:4.65
    const height=major?4.8+2.9*seed+.12*nearby:2.12+1.68*seed
    const cosine=Math.cos(axis),sine=Math.sin(axis)
    for(let row=-5;row<=5;row++)for(let col=-5;col<=5;col++){
      const pointX=east+col*step,pointZ=south+row*step
      if(!inside(pointX,pointZ))continue
      const cell=grid(pointX,pointZ)
      if(!land.land[cell]||land.river[cell]<6.2||land.coast[cell])continue
      const horizontal=(col*cosine+row*sine)*step/width
      const across=(row*cosine-col*sine)*step/depth
      const radius=Math.hypot(horizontal,across)
      if(radius>=1.2)continue
      const variation=.084*Math.sin(pointX*1.41+pointZ*.818+seed*8)
      const profile=1-smooth(radius+variation,.04,1.23)
      const rise=height*profile
      const overlap=Math.max(0,1-Math.abs(relief[cell]-rise)/1.9)
      relief[cell]=Math.max(relief[cell],rise)+.42*overlap*overlap*Math.min(1,rise,relief[cell])
    }
  }
  const positions=[],colors=[]
  const foot=new Color('#89876a'),stone=new Color('#89887b'),cap=new Color('#e6e6d9'),tint=new Color()
  function vertex(index){
    const [east,south]=coastPoint(land,index)
    const height=relief[index]
    const blend=smooth(height,.18,1.68)
    const up=beds[index]+height-.26
    const dx=.52*Math.sin(index*2.712)*blend,dz=.52*Math.cos(index*1.12)*blend
    positions.push(east+dx,up,south+dz)
    const snow=smooth(up,34,39)*smooth(height,.45,2.2)
    tint.copy(foot).lerp(stone,blend).multiplyScalar(.86+.34*smooth(height,1,7))
    tint.lerp(cap,snow)
    colors.push(tint.r,tint.g,tint.b)
  }
  for(let row=0;row<376;row++)for(let col=0;col<512;col++){
    const index=row*stride+col
    if(!land.land[index])continue
    const northEast=index+1,southWest=index+stride,southEast=southWest+1
    if(Math.max(relief[index],relief[northEast],relief[southWest],relief[southEast])<=.26)continue
    vertex(index)
    vertex(southWest)
    vertex(northEast)
    vertex(northEast)
    vertex(southWest)
    vertex(southEast)
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new Float32BufferAttribute(colors,3))
  geometry.computeVertexNormals()
  geometry.userData.summits=summits
  geometry.userData.relief=relief
  return geometry
}

export class Landscape {
  constructor(scene,land,material){
    const {crossings,levels}=land.channel
    const matrix=new Matrix4()
    this.bridges=new InstancedMesh(bridge(),material,crossings.length)
    crossings.forEach(({east,south,angle},index)=>{
      matrix.makeRotationY(angle).setPosition(east,levels[grid(east,south)],south)
      this.bridges.setMatrixAt(index,matrix)
    })
    this.bridges.castShadow=this.bridges.receiveShadow=true
    scene.add(this.bridges)
    this.levels=levels
    const {river,sites}=riverSurface(land)
    this.river=river
    this.waterSites=sites
    this.sandDistance=sandDistanceMap(land)
    this.slopes=sandSlopes(land)
    this.sandbox=new PlaneGeometry(1,1,320,224).rotateX(-Math.PI/2)
    this.sandPokes=Array.from({length:8},()=>new Vector4())
    this.nextSandPoke=0
    this.banks(land,scene,material)
    this.ridge=new Mesh(ridgeSurface(land),new MeshLambertMaterial({vertexColors:true}))
    this.ridge.receiveShadow=this.ridge.castShadow=true
    scene.add(this.ridge)
  }

  ridgeHeight(east,south){
    if(!inside(east,south))return 0
    const col=Math.floor(east/step),row=Math.floor(south/step)
    const horizontal=east/step-col,vertical=south/step-row
    const index=row*stride+col
    const {relief}=this.ridge.geometry.userData
    const north=MathUtils.lerp(relief[index],relief[index+1],horizontal)
    const bottom=MathUtils.lerp(relief[index+stride],relief[index+stride+1],horizontal)
    return MathUtils.lerp(north,bottom,vertical)
  }

  poke(east,south,now=performance.now()*.001,radius=20){
    this.sandPokes[this.nextSandPoke++%this.sandPokes.length].set(east,south,now,radius)
  }

  banks(land,scene,material){
    const matrix=new Matrix4()
    const rocks=new InstancedMesh(outcrop('bank'),material,2400)
    rocks.count=0
    for(let index=0;index<land.river.length&&rocks.count<2400;index++){
      const bank=land.river[index]
      if(!(bank>4.68&&bank<5.93)&&!land.coast[index])continue
      const seed=(Math.imul(index,1597334677)>>>0)/4294967296
      if(seed<.81)continue
      const east=index%stride*step,south=Math.floor(index/stride)*step
      if(!inside(east,south))continue
      if(land.channel.crossings.some(point=>Math.hypot(point.east-east,point.south-south)<7.35))continue
      const height=land.height(east,south)
      if(!height)continue
      const size=.68+(seed-.81)*4.8
      const [pointX,pointZ]=coastPoint(land,index)
      matrix.makeRotationY(seed*39).scale({x:size*1.32,y:size*.84,z:size}).setPosition(pointX,height-.09,pointZ)
      rocks.setMatrixAt(rocks.count++,matrix)
    }
    rocks.receiveShadow=true
    scene.add(rocks)
    this.rocks=rocks
  }

  mirrorLevel(center,reach){
    let nearest=reach*reach,water=null
    for(const [east,south,level] of this.waterSites){
      const distance=(east-center.x)**2+(south-center.z)**2
      if(distance<nearest){nearest=distance;water=level}
    }
    return water
  }
}
