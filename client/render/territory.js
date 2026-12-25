import {DataTexture,RGBAFormat,FloatType} from 'three'

const width=128,height=94,size=width*height
const offsets=[-1,1,-width,width]
const neighbor=(cell,step)=>cell+step>=0&&cell+step<size&&
  !(step===1&&cell%width===width-1||step===-1&&cell%width===0)

function texture(){
  const map=new DataTexture(new Float32Array(size*4),width,height,RGBAFormat,FloatType)
  map.needsUpdate=true
  return {value:map}
}

export class TerritoryWash {
  constructor(){
    this.uniforms={wetLand:texture(),oldLand:texture(),arrival:texture(),washTime:{value:0}}
    this.arrival=this.uniforms.arrival.value.image.data
    this.visited=new Uint8Array(size)
    this.wet=this.uniforms.wetLand.value.image.data
    this.old=this.uniforms.oldLand.value.image.data
    this.next=new Int32Array(size)
    this.depth=new Int32Array(size)
    this.queue=new Uint16Array(size)
  }
  reset(){
    this.wet.fill(0)
    this.uniforms.wetLand.value.needsUpdate=true
  }
  stamp(cell,source,data){
    const base=cell*4
    this.old.set(data.subarray(base,base+4),base)
    const step=cell-source
    this.wet[base]=this.uniforms.washTime.value
    this.wet[base+1]=Math.abs(step)===1?step:0
    this.wet[base+2]=Math.abs(step)===width?step/width:0
  }
  front(seed,conquests){
    let count=1,maximum=0,duration=1.2
    this.queue[0]=seed
    this.visited[seed]=1
    for(let index=0;index<count;index++){
      const cell=this.queue[index]
      if(conquests.length&&conquests.some(event=>event.victor===this.next[cell]&&event.loser===Math.abs(this.old[cell*4+3])))duration=3
      maximum=Math.max(maximum,this.depth[cell])
      for(const step of offsets){
        const near=cell+step
        if(!neighbor(cell,step)||this.next[near]!==this.next[seed]||this.visited[near])continue
        this.visited[near]=1
        this.queue[count++]=near
      }
    }
    for(let index=0;index<count;index++){
      const cell=this.queue[index],base=cell*4
      this.wet[base+3]=duration
      for(let corner=0;corner<4;corner++){
        const east=cell%width+(corner&1),south=Math.floor(cell/width)+(corner>>1)
        let total=0,weight=0
        for(let row=south-1;row<=south;row++)for(let col=east-1;col<=east;col++){
          if(col<0||col>=width||row<0||row>=height)continue
          const near=col+row*width
          if(this.next[near]!==this.next[cell])continue
          total+=this.depth[near]+.5+(east-col-.5)*this.wet[near*4+1]+(south-row-.5)*this.wet[near*4+2]
          weight++
        }
        this.arrival[base+corner]=total/(weight*(maximum+1))
      }
    }
  }
  expand(changes,owners,data,conquests=[]){
    if(!changes.length)return
    this.next.fill(-1)
    let count=0,head=0
    for(let index=0;index<changes.length;index+=2){
      const cell=changes[index],owner=Math.abs(changes[index+1])
      if(Math.abs(owners[cell])===owner)continue
      if(!owner){
        this.wet[cell*4+3]=0
        this.uniforms.wetLand.value.needsUpdate=true
        continue
      }
      this.next[cell]=owner
      this.depth[cell]=-1
    }
    for(let index=0;index<changes.length;index+=2){
      const cell=changes[index],owner=this.next[cell]
      if(owner<0)continue
      if(conquests.some(event=>event.center===cell&&event.victor===owner)){
        this.stamp(cell,cell,data)
        this.depth[cell]=0
        this.queue[count++]=cell
        continue
      }
      for(const step of offsets){
        const source=cell+step
        if(!neighbor(cell,step)||this.next[source]>=0||Math.abs(owners[source])!==owner)continue
        this.stamp(cell,source,data)
        this.depth[cell]=0
        this.queue[count++]=cell
        break
      }
    }
    for(let index=0;index<changes.length;index+=2){
      const seed=changes[index]
      if(this.next[seed]<0)continue
      if(head===count&&this.depth[seed]<0){
        this.stamp(seed,seed,data)
        this.depth[seed]=0
        this.queue[count++]=seed
      }
      while(head<count){
        const source=this.queue[head++]
        for(const step of offsets){
          const cell=source+step
          if(!neighbor(source,step)||this.next[cell]!==this.next[source]||this.depth[cell]>=0)continue
          this.depth[cell]=this.depth[source]+1
          this.stamp(cell,source,data)
          this.queue[count++]=cell
        }
      }
    }
    if(count){
      this.visited.fill(0)
      for(let index=0;index<changes.length;index+=2){
        const cell=changes[index]
        if(this.next[cell]>=0&&!this.visited[cell])this.front(cell,conquests)
      }
      this.uniforms.arrival.value.needsUpdate=true
      this.uniforms.wetLand.value.needsUpdate=true
      this.uniforms.oldLand.value.needsUpdate=true
    }
  }
}

export const washShader=`
uniform sampler2D wetLand,oldLand,arrival;
uniform float washTime;
float paperHash(vec2 cell){
  vec3 seed=fract(cell.xyx*vec3(.143,.131,.127));
  return fract((seed.x+seed.y)*seed.z+dot(seed,seed.yzx+26.42));
}
float paperFibers(vec2 point){
  vec2 cell=floor(point),local=fract(point);
  local=local*local*(3.-2.*local);
  return mix(mix(paperHash(cell),paperHash(cell+vec2(1.,0.)),local.x),
    mix(paperHash(cell+vec2(0.,1.)),paperHash(cell+1.),local.x),local.y);
}
vec3 wetColor(vec3 ground,vec3 paint,vec3 team,vec2 position,float light){
  ivec2 cell=ivec2(floor(position));
  vec4 mark=texelFetch(wetLand,cell,0);
  float elapsed=washTime-mark.x;
  if(mark.w<=0.||elapsed>=mark.w)return paint;
  float age=clamp(elapsed/mark.w,0.,1.);
  vec4 before=texelFetch(oldLand,cell,0);
  vec3 oldInk=max(vec3(.008),before.rgb*1.12-vec3(.062));
  vec3 previous=abs(before.a)<.5?ground:mix(ground,oldInk*mix(.35+.69*light,.8+.26*light,overview)*(1.-.16*overview*paperDusk),mix(.115,.64,overview));
  vec2 local=fract(position);
  vec4 corners=texelFetch(arrival,cell,0);
  float along=mix(mix(corners.x,corners.y,local.x),mix(corners.z,corners.w,local.x),local.y);
  if(length(mark.yz)<.1)along=length(local-.5)*1.37*(mark.w>2.?max(max(corners.x,corners.y),max(corners.z,corners.w)):1.);
  float flow=paperFibers(position*.86+age*.37);
  float fibers=paperFibers(position*5.1+flow*.93);
  float threshold=along+.22*(flow-.5)+.11*(fibers-.5);
  float delta=1.73*age-.22-threshold;
  float soak=smoothstep(-.08,.035,delta);
  float rim=1.-smoothstep(.0,.028,abs(delta));
  float stain=smoothstep(-.14,-.01,delta)*(1.-smoothstep(.03,.42,delta));
  vec3 color=mix(previous,paint,soak);
  vec3 dye=team*(.37+.52*light)*(.65+.54*fibers);
  color=mix(color,dye,stain*(.54+.3*flow));
  color=mix(color,dye*.38,rim*.63);
  return mix(color,paint,smoothstep(.84,1.,age));
}
`
