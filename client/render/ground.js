import {Float32BufferAttribute} from 'three'

export function smoothTerrain(land,material){
  const colors=new Float32Array(land.heights.length*4)
  const beds=land.channel.beds
  for(const chunk of land.chunks){
    if(chunk.material!==material)continue
    const {position,color}=chunk.geometry.attributes
    for(let index=0;index<position.count;index++){
      const address=(position.getX(index)+position.getZ(index)*513)*2
      colors[address]+=color.getX(index)
      colors[address+1]+=color.getY(index)
      colors[address+2]+=color.getZ(index)
      colors[address+3]++
    }
  }
  for(const chunk of land.chunks){
    if(chunk.material!==material)continue
    const {position,color,normal}=chunk.geometry.attributes
    const bank=new Float32Array(position.count)
    const ridge=new Float32Array(position.count)
    for(let index=0;index<position.count;index++){
      const east=position.getX(index)*.5,south=position.getZ(index)*.5
      const cell=east+south*513,address=cell*4,weight=colors[address+3]
      color.setXYZ(index,colors[address]/weight,colors[address+1]/weight,colors[address+2]/weight)
      const slopeX=beds[cell-(east>0?1:0)]-beds[cell+(east<512?1:0)]
      const slopeZ=beds[cell-(south>0?513:0)]-beds[cell+(south<376?513:0)]
      const scale=1/Math.hypot(slopeX,4,slopeZ)
      normal.setXYZ(index,slopeX*scale,4*scale,slopeZ*scale)
      bank[index]=land.coast[cell]?4.9:land.river[cell]
      ridge[index]=land.mountain?.(east*2,south*2)?1:0
    }
    chunk.geometry.setAttribute('ridgeWeight',new Float32BufferAttribute(ridge,1))
    chunk.geometry.setAttribute('shoreRange',new Float32BufferAttribute(bank,1))
  }
}
