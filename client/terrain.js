import * as Three from 'three'
import {sculpt,sandLevel} from './render/landscape.js'
import {smoothTerrain} from './render/ground.js'
import {inside,islands,islets,rivers,keyOf} from '../land.js'
import {terrain} from '../atlas.js'

const cell=2, columns=512, rows=376, stride=columns+1
const count=stride*(rows+1)
const clamp=value=>Math.max(0,Math.min(1,value))
const smooth=value=>value*value*(3-2*value)
function hash(east,south){
  let number=Math.imul(east,2038074743)^Math.imul(south,19349663)
  number=Math.imul(number^(number>>>13),1274126177)
  return ((number^(number>>>16))>>>0)/4294967296
}
function noise(east,south,size){
  const column=Math.floor(east/size),row=Math.floor(south/size)
  const across=smooth(east/size-column),along=smooth(south/size-row)
  const top=hash(column,row)*(1-across)+hash(column+1,row)*across
  const bottom=hash(column,row+1)*(1-across)+hash(column+1,row+1)*across
  return top*(1-along)+bottom*along
}

function watercourses(){
  const distances=new Float32Array(count).fill(20)
  for(const line of rivers){
    const curve=new Three.CatmullRomCurve3(line.map(([east,south])=>new Three.Vector3(east,0,south)))
    const samples=curve.getSpacedPoints(Math.ceil(curve.getLength()*1.3))
    for(const point of samples){
      const east=Math.round(point.x/cell),south=Math.round(point.z/cell)
      for(let row=south-4;row<=south+4;row++)for(let column=east-4;column<=east+4;column++){
        const index=row*stride+column
        distances[index]=Math.min(distances[index],Math.sqrt((column*cell-point.x)**2+(row*cell-point.z)**2))
      }
    }
  }
  return distances
}

export class Landscape {
  constructor(scene,influence){
    this.heights=new Float32Array(count)
    this.land=new Uint8Array(count)
    this.river=watercourses()
    this.coast=new Uint8Array(count)
    this.chunks=[]
    this.seedHeights()
    const biome=(east,south)=>terrain[keyOf(east,south)]
    this.mountain=(east,south)=>biome(east,south)==='mountain'
    this.channel=sculpt(this,rivers,biome)
    const surface=new Three.MeshLambertMaterial({vertexColors:true})
    influence.attach(surface)
    const cliff=new Three.MeshLambertMaterial({vertexColors:true,side:Three.DoubleSide})
    for(let row=0;row<rows;row+=48)for(let column=0;column<columns;column+=48){
      this.chunk(scene,column,row,surface,cliff)
    }
    smoothTerrain(this,surface)
  }
  seedHeights(){
    for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
      const east=column*cell+1,south=row*cell+1
      const worldTile=inside(Math.floor(east/8)*8+4,Math.floor(south/8)*8+4)
      const island=south>=534&&islands.some(region=>inside(east,south,region))
      this.land[row*stride+column]=Number(worldTile||inside(east,south)||island)
    }
    for(const [,east,south,radius] of islets){
      for(let row=Math.floor((south-radius)/cell);row*cell<south+radius;row++){
        for(let column=Math.floor((east-radius)/cell);column*cell<east+radius;column++){
          if((column*cell+1-east)**2+(row*cell+1-south)**2>radius**2+1)continue
          const index=row*stride+column
          this.land[index]=1
          for(const offset of [0,1,stride,stride+1])this.heights[index+offset]=1.6
        }
      }
    }
    for(let row=1;row<rows;row++)for(let column=1;column<columns;column++){
      const index=row*stride+column
      const adjacent=this.land[index]+this.land[index-1]+this.land[index-stride]+this.land[index-stride-1]
      if(!adjacent)continue
      if(adjacent!==4)this.coast[index]=1
      if(this.heights[index]){
        if(adjacent===4)this.heights[index]+=1.4
        continue
      }
      const east=column*cell,south=row*cell
      const plateau=clamp((490-east)/240)*clamp((south-220)/110)
      const ridges=1-Math.abs(noise(east,south,41)*2-1)
      const folds=noise(east,south,90)
      const hills=4*folds+3*noise(east,south,24)+1.25*noise(east,south,10)
      const range=plateau*(13+10*ridges+8*folds)+Math.pow(folds,3)*10
      const form=terrain[keyOf(east,south)]
      const height=3+hills+range+(form==='mountain'?5:form==='hill'?1.4:0)
      this.heights[index]=height*.52+Math.floor(height/2)*.96-.86*clamp(1-this.river[index]/4.6)
    }
    for(let pass=0;pass<2;pass++){
      const input=this.heights.slice()
      for(let index=stride;index<count-stride;index++){
        if(!input[index])continue
        let sum=0,total=0
        for(const offset of [-stride,-1,1,stride])if(input[index+offset]){
          sum+=input[index+offset]
          total++
        }
        if(total)this.heights[index]=input[index]*.63+sum/total*.37
      }
    }
  }
  height(east,south){
    if(east<0||south<0||east>=1024||south>=752)return 0
    const column=Math.floor(east/cell),row=Math.floor(south/cell)
    const index=row*stride+column,heights=this.heights
    if(!this.land[index])return 0
    const across=east/cell-column,along=south/cell-row
    if(across+along<=1)return heights[index]*(1-across-along)+across*heights[index+1]+along*heights[index+stride]
    return heights[index+stride+1]*(across+along-1)+(1-across)*heights[index+stride]+(1-along)*heights[index+1]
  }
  chunk(scene,firstColumn,firstRow,surface,cliff){
    const positions=[],colors=[],indices=[]
    const edges=[],shades=[],edgeIndices=[]
    const tint=new Three.Color()
    const quad=(dest,palette,triangles,corners,paint)=>{
      const start=dest.length/3
      dest.push(...corners)
      for(let corner=0;corner<4;corner++)palette.push(paint.r,paint.g,paint.b)
      triangles.push(start,start+2,start+1,start+1,start+2,start+3)
    }
    const wall=(east,south,level,dx,dz,other)=>{
      const lower=Math.min(level,other)
      const layers=[[level,other,'#688344'],[level-.68,other-.68,'#a08354'],[lower*.56,lower*.56,'#795d4d'],[.42,.42,'#ccb783'],[-.3,-.3,null]]
      for(let section=0;section<layers.length-1;section++){
        const [left,right,color]=layers[section],next=layers[section+1]
        quad(edges,shades,edgeIndices,[east,left,south,east+dx,right,south+dz,east,next[0],south,east+dx,next[1],south+dz],tint.set(color))
      }
      const width=.6
      quad(edges,shades,edgeIndices,[east,.12,south,east+dx,.12,south+dz,east+dz*width,.12,south-dx*width,east+dx+dz*width,.12,south+dz-dx*width],tint.set('#abeee1'))
    }
    for(let row=firstRow;row<Math.min(firstRow+48,rows);row++){
      for(let column=firstColumn;column<Math.min(firstColumn+48,columns);column++){
        const index=row*stride+column
        if(!this.land[index])continue
        const east=column*cell,south=row*cell
        const first=this.heights[index],second=this.heights[index+1]
        const third=this.heights[index+stride],last=this.heights[index+stride+1]
        const distance=(this.river[index]+this.river[index+1]+this.river[index+stride]+this.river[index+stride+1])*.25
        const grassy=noise(east,south,17)*.55+noise(east,south,51)*.45
        const dry=clamp((365-south)/90)*clamp((530-east)/260)
        const slope=Math.max(first,second,third,last)-Math.min(first,second,third,last)
        let color=grassy<.33?'#82ac59':grassy<.54?'#99bc61':grassy<.69?'#acc96c':'#b7c96a'
        if(first>19)color=first>30?'#a3b3a2':'#84a479'
        if(first>36)color='#e3e4ce'
        if(dry>.45)color=grassy<.52?'#c9b36a':'#d8c681'
        if(slope>.88)color='#9e9575'
        if(distance<4.4)color='#d3c284'
        if(distance<3.1)color=distance<1.7?'#399eab':'#69c6bb'
        if(this.coast[index]&&distance>3.1)color='#d8c67f'
        const form=terrain[keyOf(east,south)]
        if(form==='mountain')color=slope>1.2?'#88877a':'#b2b7a3'
        if(form==='forest')color='#719856'
        if(form==='fertile')color=grassy>.5?'#b8ca59':'#9fb851'
        if(form==='river'&&distance>3.1)color='#68ada5'
        if(form==='bridge')color=column%2?'#d7af77':'#b98554'
        tint.set(color).multiplyScalar(.949+hash(column,row)*.095)
        quad(positions,colors,indices,[east,first,south,east+cell,second,south,east,third,south+cell,east+cell,last,south+cell],tint)
        if(!this.land[index-1])wall(east,south+cell,third,0,-cell,first)
        if(!this.land[index+1])wall(east+cell,south,second,0,cell,last)
        if(!this.land[index-stride])wall(east,south,first,cell,0,second)
        if(!this.land[index+stride])wall(east+cell,south+cell,last,-cell,0,third)
      }
    }
    const make=(vertices,paint,triangles,material)=>{
      if(!triangles.length)return
      const geo=new Three.BufferGeometry()
      geo.setAttribute('position',new Three.Float32BufferAttribute(vertices,3))
      geo.setAttribute('color',new Three.Float32BufferAttribute(paint,3))
      geo.setIndex(triangles)
      geo.computeVertexNormals()
      geo.computeBoundingSphere()
      const chunk=new Three.Mesh(geo,material)
      chunk.receiveShadow=true
      chunk.castShadow=true
      scene.add(chunk)
      this.chunks.push(chunk)
    }
    make(positions,colors,indices,surface)
    make(edges,shades,edgeIndices,cliff)
  }
  pointAt(camera,normalized,sandOnly=false){
    if(!this.raycaster)this.raycaster=new Three.Raycaster()
    this.raycaster.setFromCamera(normalized,camera)
    const hits=this.raycaster.intersectObjects(this.chunks,false)
    if(hits.length)return sandOnly?null:hits[0].point
    const ray=this.raycaster.ray
    if(sandOnly)return ray.direction.y<0?ray.at((sandLevel-ray.origin.y)/ray.direction.y,new Three.Vector3()):null
    return ray.at(Math.min(camera.far*.32,-ray.origin.y/Math.min(-.001,ray.direction.y)),new Three.Vector3())
  }
}
