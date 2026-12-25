import * as Three from 'three'
import {columns,rows} from '../land.js'
import {terrain,colors,size} from '../atlas.js'
import {HARVEST_STAGES} from '../common.js'
import {TerritoryWash,washShader} from './render/territory.js'

const fieldShader=`
uniform sampler2D provinces;
uniform sampler2D resources;
uniform bool showInfluence;
uniform bool showResources;
uniform float overview;
uniform float paperDusk;
uniform float density;
varying vec2 groundPoint;
${washShader}
vec4 sampleLand(vec2 cell){
  return texelFetch(provinces,clamp(ivec2(cell),ivec2(0),ivec2(127,93)),0);
}
vec3 markTerritory(vec3 base){
  vec2 pos=groundPoint/8.;
  vec2 cell=floor(pos);
  vec2 local=fract(pos);
  vec2 footprint=max(fwidth(pos)/density,vec2(.0001));
  vec4 state=sampleLand(cell);
  float owner=abs(state.a);
  float light=clamp(dot(base,vec3(.21,.72,.07)),0.,1.);
  if(overview>0.&&!showResources){
    float fiber=paperFibers(groundPoint*.2);
    float hill=smoothstep(7.,27.,stonePoint.y+fiber*2.);
    float flank=clamp(.6*facingAxis.x+.9*facingAxis.z,0.,1.);
    float line=abs(fract(stonePoint.y*.145+fiber*.08)-.5);
    float contour=(1.-smoothstep(.0,.105,line))*smoothstep(6.,19.,stonePoint.y);
    vec3 rice=vec3(.63,.464,.248)+.064*(fiber-.5);
    vec3 forest=mix(vec3(.35,.39,.217),vec3(.53,.477,.244),paperFibers(pos*.34));
    vec3 chart=mix(rice,forest,.34+.29*paperFibers(pos*.49));
    chart=mix(chart,vec3(.21,.32,.29),hill*(.33+.57*flank));
    chart*=(1.-.32*contour-.14*flank)*(1.-.32*paperDusk);
    base=mix(base,chart,overview);
    light=mix(light,.66,overview);
  }
  if(showResources){
    vec4 deposit=texelFetch(resources,ivec2(cell),0);
    base=mix(base,deposit.rgb,.72);
    base=mix(vec3(.077,.049,.031),base,deposit.a);
    if(deposit.a==0.){
      vec2 center=abs(local-.5);
      float stroke=max(abs(center.x-center.y)-.052,max(center.x,center.y)-.28);
      float feather=clamp(max(footprint.x,footprint.y)*.5,.008,.12);
      base=mix(vec3(1.,.55,.22),base,smoothstep(-feather,feather,stroke));
    }
    if(min(local.x,local.y)<.028)base*=.68;
  }
  if(!showInfluence)return base;
  if(owner<1.)return showResources?base:wetColor(base,base,vec3(.19,.23,.24),pos,light);
  vec2 edge=min(local,1.-local)/footprint;
  vec2 side=step(vec2(.5),local)*2.-1.;
  bool edgeX=owner!=abs(sampleLand(cell+vec2(side.x,0.)).a);
  bool edgeZ=owner!=abs(sampleLand(cell+vec2(0.,side.y)).a);
  float border=min(edgeX?edge.x:100.,edgeZ?edge.y:100.);
  vec3 pigment=max(vec3(.008),state.rgb*1.12-vec3(.062));
  vec3 relief=pigment*mix(.35+.69*light,.80+.26*light,overview);
  vec3 painted=mix(base,relief*(1.-.16*overview*paperDusk),showResources?.13:mix(.115,.64,overview));
  if(state.a<0.){
    float stripe=step(.55,fract((gl_FragCoord.x+gl_FragCoord.y)/(8.*density)));
    painted*=.48+.46*stripe;
  }
  if(!showResources)painted=wetColor(base,painted,pigment,pos,light);
  float width=min(mix(1.55,2.65,overview),.4/max(footprint.x,footprint.y));
  vec3 trim=mix(pigment,vec3(1.,.86,.57),.38+.11*overview);
  if(showResources)painted=mix(pigment,painted,smoothstep(width,width+4.,border));
  painted=mix(painted,trim,1.-smoothstep(width-.65,width+.3,border));
  return mix(vec3(.009,.006,.004),painted,smoothstep(.28,.81,border/width));
}
`

export class Influence {
  constructor(){
    this.wash=new TerritoryWash()
    this.data=new Float32Array(size*4)
    const resources=new Uint8Array(size*4)
    for(const [index,kind] of terrain.entries()){
      const shade=new Three.Color(colors[kind]??'#436558')
      resources.set([shade.r*255,shade.g*255,shade.b*255,255],index*4)
    }
    this.owners=new Int32Array(size)
    this.uniforms={
      ...this.wash.uniforms,paperDusk:{value:0},
      provinces:{value:new Three.DataTexture(this.data,columns,rows,Three.RGBAFormat,Three.FloatType)},
      resources:{value:new Three.DataTexture(resources,columns,rows)},
      showInfluence:{value:true},showResources:{value:false},
      overview:{value:0},density:{value:1}
    }
    this.uniforms.resources.value.needsUpdate=true
    this.uniforms.provinces.value.needsUpdate=true
  }
  get visible(){return this.uniforms.showInfluence.value}
  set visible(value){this.uniforms.showInfluence.value=value}
  get resources(){return this.uniforms.showResources.value}
  set resources(value){this.uniforms.showResources.value=value}
  setYields(yields){
    const texture=this.uniforms.resources.value
    const data=texture.image.data
    for(let offset=3;offset<data.length;offset+=4)data[offset]=255
    for(const [key,stages] of yields)data[key*4+3]=Math.round(255*stages/HARVEST_STAGES)
    texture.needsUpdate=true
  }
  yieldPercent(key){
    return Math.round(this.uniforms.resources.value.image.data[key*4+3]*100/255)
  }
  attach(material){
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,this.uniforms)
      shader.vertexShader='varying vec2 groundPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ngroundPoint=position.xz;')
      shader.fragmentShader=fieldShader+shader.fragmentShader.replace('#include <opaque_fragment>','outgoingLight=markTerritory(outgoingLight);\n#include <opaque_fragment>')
    }
  }
  update({overlay,changes,conquests},palette){
    if(overlay){
      this.wash.reset()
      this.owners.fill(0)
      this.data.fill(0)
      for(let index=0;index<overlay.length;index+=2)this.apply(overlay[index],overlay[index+1],palette)
    }
    if(changes)this.wash.expand(changes,this.owners,this.data,conquests)
    if(changes)for(let index=0;index<changes.length;index+=2)this.apply(changes[index],changes[index+1],palette)
    this.uniforms.provinces.value.needsUpdate=true
  }
  apply(key,owner,palette){
    this.owners[key]=owner
    const color=palette.get(Math.abs(owner))
    this.data.set(color?[color.r,color.g,color.b,owner]:[0,0,0,0],key*4)
  }
}

export function emblem(name,color,bot){
  const canvas=document.createElement('canvas')
  const context=canvas.getContext('2d')
  const font='600 28px system-ui,"Microsoft YaHei",sans-serif'
  context.font=font
  canvas.width=Math.ceil(context.measureText(name).width)+48
  canvas.height=48
  context.scale(2,2)
  context.beginPath()
  context.roundRect(1,1,canvas.width/2-2,22,4)
  context.fillStyle='#10241ff5'
  context.fill()
  context.strokeStyle=color
  context.lineWidth=1.5
  context.stroke()
  context.fillStyle=color
  context.beginPath()
  context.moveTo(5,6);context.lineTo(14,6);context.lineTo(14,18);context.lineTo(9.5,15);context.lineTo(5,18)
  context.fill()
  context.fillStyle='#fff7db'
  context.font='600 14px system-ui,"Microsoft YaHei",sans-serif'
  context.textBaseline='middle'
  context.fillText(name,18,12.5)
  const texture=new Three.CanvasTexture(canvas)
  texture.colorSpace=Three.SRGBColorSpace
  texture.minFilter=Three.LinearFilter
  texture.generateMipmaps=false
  const sprite=new Three.Sprite(new Three.SpriteMaterial({map:texture,depthTest:false,depthWrite:false,sizeAttenuation:false,fog:false}))
  sprite.userData={bot,aspect:canvas.width/canvas.height}
  sprite.renderOrder=5
  return sprite
}

export function standard(name,flag,color){
  const canvas=document.createElement('canvas')
  canvas.width=440;canvas.height=100
  const context=canvas.getContext('2d')
  context.fillStyle=color
  context.beginPath()
  context.moveTo(0,0);context.lineTo(80,0);context.lineTo(80,99);context.lineTo(40,81);context.lineTo(0,99)
  context.fill()
  context.fillStyle='#112925'
  context.font='bold 52px serif'
  context.fillText(flag.at(-1),14,61)
  context.fillStyle='#112524e8'
  context.fillRect(80,8,360,66)
  context.fillStyle='#fff5d9'
  context.font='bold 36px system-ui'
  context.fillText(name,99,54,325)
  const texture=new Three.CanvasTexture(canvas)
  texture.colorSpace=Three.SRGBColorSpace
  const sprite=new Three.Sprite(new Three.SpriteMaterial({map:texture,depthWrite:false,depthTest:false,sizeAttenuation:false}))
  sprite.center.set(.09,0)
  sprite.renderOrder=5
  return sprite
}
