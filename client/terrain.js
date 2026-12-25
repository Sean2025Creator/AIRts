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
  constructor(){
    this.heights=new Float32Array(count)
    this.land=new Uint8Array(count)
    this.river=watercourses()
    this.coast=new Uint8Array(count)
    this.chunks=[]
    this.seedHeights()
    const biome=(east,south)=>terrain[keyOf(east,south)]
    this.mountain=(east,south)=>biome(east,south)==='mountain'
    this.channel=sculpt(this,rivers,biome)
  }
  async build(scene,influence,progress){
    const surface=new Three.MeshLambertMaterial({vertexColors:true})
    influence.attach(surface)
    for(let row=0;row<rows;row+=48){
      if(row%96===0)await progress(8+Math.floor(row/rows*16),'绘制山川')
      for(let column=0;column<columns;column+=48)this.chunk(scene,column,row,surface)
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
  chunk(scene,firstColumn,firstRow,surface){
    const {beds}=this.channel
    const positions=[],colors=[],indices=[]
    const tint=new Three.Color()
    for(let row=firstRow;row<Math.min(firstRow+48,rows);row++){
      for(let column=firstColumn;column<Math.min(firstColumn+48,columns);column++){
        const index=row*stride+column
        if(!this.land[index])continue
        const east=column*cell,south=row*cell
        const first=beds[index],second=beds[index+1]
        const third=beds[index+stride],last=beds[index+stride+1]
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
        const start=positions.length/3
        positions.push(east,first,south,east+cell,second,south,east,third,south+cell,east+cell,last,south+cell)
        for(let corner=0;corner<4;corner++)colors.push(tint.r,tint.g,tint.b)
        indices.push(start,start+2,start+1,start+1,start+2,start+3)
      }
    }
    if(!indices.length)return
    const geometry=new Three.BufferGeometry()
    geometry.setAttribute('position',new Three.Float32BufferAttribute(positions,3))
    geometry.setAttribute('color',new Three.Float32BufferAttribute(colors,3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const chunk=new Three.Mesh(geometry,surface)
    chunk.receiveShadow=chunk.castShadow=true
    scene.add(chunk)
    this.chunks.push(chunk)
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
