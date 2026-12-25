import * as Three from 'three'

export const Part={tree:1,grass:2,crop:3,flag:4,lantern:5,flame:6,sail:7,wheel:8}

const movement=`
attribute vec3 motion;
uniform float motionTime;
uniform float windStrength;
uniform vec3 viewer;

void animatePart(inout vec3 point,inout vec3 facing){
  if(motion.x==0.)return;
  vec2 origin=instanceMatrix[3].xz;
  float phase=dot(origin,vec2(.17,.11));
  float angle=0.;
  if(motion.x==${Part.sail}.||motion.x==${Part.wheel}.){
    float speed=motion.x==${Part.sail}. ? -.58 : .78;
    angle=phase+motionTime*speed+.035*sin(motionTime*1.7+phase);
  }else{
    if(windStrength==0.)return;
    float gust=windStrength*(.72*sin(motionTime*1.92-phase)+.38*sin(motionTime*3.1-phase*2.7));
    if(motion.x==${Part.tree}.){
      vec3 distanceToEye=viewer-instanceMatrix[3].xyz;
      float clearView=(1.-smoothstep(6.,14.,distanceToEye.z))*
        (1.-smoothstep(4.,11.,abs(distanceToEye.x)))*
        (1.-smoothstep(6.,12.,distanceToEye.y));
      point*=1.-clearView*.84;
      float height=max(0.,point.y-.26);
      point.xz+=vec2(.023,.012)*height*height*gust;
      facing.y-=height*gust*dot(facing.xz,vec2(.046,.024));
      return;
    }
    if(motion.x==${Part.grass}.||motion.x==${Part.crop}.){
      float ripple=sin(motionTime*4.1-phase-dot(point.xz,vec2(1.25,.45)));
      point.xz+=vec2(1.,.39)*max(0.,point.y-motion.y)*(gust+.45*ripple*windStrength)*motion.z;
      return;
    }
    if(motion.x==${Part.flag}.){
      float along=clamp((point.x-motion.y)/motion.z,0.,1.);
      float wave=motionTime*5.-phase-along*4.8;
      float fold=windStrength*along*motion.z;
      point.z+=fold*(.19*sin(wave)+.11*gust);
      point.y+=fold*(.065*cos(wave)-.06);
      point.x-=fold*.075;
      facing.x-=facing.z*.19*windStrength*(sin(wave)-4.8*along*cos(wave));
      return;
    }
    if(motion.x==${Part.flame}.){
      float tip=max(0.,point.y-motion.y);
      point.x+=tip*(.12*gust+.055*windStrength*sin(phase+motionTime*12.));
      point.y+=tip*.12*windStrength*sin(phase+motionTime*9.);
      return;
    }
    if(motion.x==${Part.lantern}.)angle=.29*gust+.1*windStrength*sin(3.7*motionTime+motion.y+phase);
  }
  mat2 spin=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
  point.xy=motion.yz+spin*(point.xy-motion.yz);
  facing.xy=spin*facing.xy;
}`

export class Motion {
  constructor(){
    this.viewer={value:new Three.Vector3()}
    this.time={value:0}
    this.strength={value:0}
    this.buildings=new Three.MeshLambertMaterial({vertexColors:true,side:Three.DoubleSide})
    this.plants=new Three.MeshLambertMaterial({vertexColors:true})
    this.depth=new Three.MeshDepthMaterial({depthPacking:Three.RGBADepthPacking})
    for(const material of [this.buildings,this.plants,this.depth]){
      material.onBeforeCompile=shader=>{
        shader.uniforms.viewer=this.viewer
        shader.uniforms.motionTime=this.time
        shader.uniforms.windStrength=this.strength
        shader.vertexShader=movement+'\n'+shader.vertexShader
          .replace('#include <uv_vertex>',`#include <uv_vertex>
            vec3 moved=position, facing=normal;
            animatePart(moved,facing);`)
          .replace('#include <beginnormal_vertex>','#include <beginnormal_vertex>\nobjectNormal=facing;')
          .replace('#include <begin_vertex>','vec3 transformed=moved;')
          .replace('#include <color_vertex>','#include <color_vertex>\nif(color.b<.97)vColor.rgb=color.rgb;')
      }
    }
  }
  update(now,span){
    const elapsed=Math.min(100,now-(this.previous??now))
    this.previous=now
    this.strength.value=1-Three.MathUtils.smoothstep(span,90,175)
    this.time.value+=elapsed*.001*this.strength.value
  }
}
