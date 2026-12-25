import * as Three from 'three'
import {gait} from './render/motion.js'
import {characterInk} from './render/legions.js'

export const joint={foreleg:4,hindleg:5,wheel:6,arm:7,rider:8,lance:9,bow:10,string:11,draw:12,crossbow:13,blade:14,pike:15,helmet:16,tool:17,brow:18,shield:19}

const poseShader=`
attribute float limb;
attribute vec4 pose;
attribute vec4 spring;
attribute vec4 gesture;
mat2 rotation2D(float angle){
  float cosine=cos(angle),sine=sin(angle);
  return mat2(cosine,sine,-sine,cosine);
}
void animateSoldier(inout vec3 point,inout vec3 facing){
  float part=abs(limb),stride=pose.x,attack=pose.w;
  float idle=gesture.x,delay=gesture.y,work=gesture.z,load=gesture.w;
  float angle=0.;
  vec2 pivot=vec2(0.);
  if(part==${joint.brow}.){
    pivot=vec2(1.6,1.);
    angle=attack*.48+.05*idle+.07*abs(stride);
  }else if(part==${joint.wheel}.){
    pivot=vec2(.58,sign(limb)*.93);
    angle=stride;
  }else if(part==${joint.arm}.){
    pivot=vec2(2.04,0.);
    angle=attack*1.22;
  }else if(part==${joint.foreleg}.||part==${joint.hindleg}.){
    pivot=vec2(.99,part==${joint.foreleg}. ? .59 : -.59);
    float beat=stride*sign(limb);
    angle=beat*.79;
    point.y+=.17*max(0.,beat);
  }else if(part==${joint.rider}.||part==${joint.lance}.){
    pivot=vec2(1.67,-.12);
    angle=.128*stride+.19*attack;
    point.y+=abs(stride)*.15+.08*delay;
    if(part==${joint.lance}.)angle+=.85*attack;
  }else if(part==1.){
    pivot=vec2(.4,0.);
    float kick=-stride*sign(limb);
    angle=kick*1.04+sign(limb)*attack*.39;
    point.y+=.12*max(0.,kick);
    point.z-=sign(limb)*attack*.21;
  }else if(part==${joint.helmet}.){
    point.y+=.125*delay;
    point.x+=idle*.044;
  }else if(part==${joint.tool}.){
    pivot=vec2(1.16,.06);
    angle=-stride*.37-load*.53+work*.91;
  }else if(part==${joint.shield}.){
    pivot=vec2(1.16,.04);
    angle=stride*.35+idle*.074-attack*.22;
  }else if(part==2.||part==${joint.blade}.||part==${joint.pike}.){
    pivot=vec2(1.16,0.);
    angle=(part==2. ? sign(limb) : -1.)*(stride*.63+.18*idle);
    if(part==2.)angle-=attack*(limb<0. ? 1.04 : -.36)+load*.64+work*.77;
    if(part==${joint.blade}.)angle+=attack*1.34;
    if(part==${joint.pike}.)angle+=attack*1.09;
    if(part!=2.)point.z+=attack*.42;
  }else if(part==${joint.bow}.||part==${joint.string}.||part==${joint.draw}.||part==${joint.crossbow}.){
    float draw=max(0.,-attack);
    if(part==${joint.draw}.){
      pivot=vec2(1.16,0.);
      angle=sign(limb)*(stride*.48+idle*.13)-draw*(limb<0. ? 1.55 : .71);
      point.z+=draw*(limb<0. ? .27 : -.18);
    }else{
      point.z+=draw*.36-max(0.,attack)*.14;
      point.y+=draw*.17;
      if(part==${joint.string}.)point.z-=draw*.48*max(0.,1.-abs(point.y-1.27)*1.3);
    }
  }
  if(angle!=0.){
    mat2 spin=rotation2D(angle);
    point.yz=pivot+spin*(point.yz-pivot);
    facing.yz=spin*facing.yz;
  }
  if(attack!=0.&&part!=1.&&part!=${joint.wheel}.){
    mat2 twist=rotation2D(attack*.31);
    point.xz=twist*point.xz;
    facing.xz=twist*facing.xz;
  }
  if(pose.y!=0.){
    mat2 lean=rotation2D(pose.y);
    point.yz=lean*point.yz;
    facing.yz=lean*facing.yz;
  }
  float tilt=pose.z+spring.z;
  if(tilt!=0.){
    mat2 bank=rotation2D(-tilt);
    point.xy=bank*point.xy;
    facing.xy=bank*facing.xy;
  }
  float stretch=spring.y;
  point.xz*=1.5-.5*stretch;
  point.y=point.y*stretch+spring.x;
  facing.y/=max(.5,stretch);
  point.z+=spring.w;
}
`

export function armyMaterials(night){
  const material=new Three.MeshLambertMaterial({vertexColors:true,side:Three.DoubleSide})
  const depth=new Three.MeshDepthMaterial({depthPacking:Three.RGBADepthPacking})
  material.onBeforeCompile=depth.onBeforeCompile=shader=>{
    shader.vertexShader=poseShader+shader.vertexShader
      .replace('#include <uv_vertex>','#include <uv_vertex>\nvec3 moved=position, facing=normal;\nanimateSoldier(moved,facing);')
      .replace('#include <beginnormal_vertex>','#include <beginnormal_vertex>\nobjectNormal=facing;')
      .replace('#include <begin_vertex>','vec3 transformed=moved;')
      .replace('#include <color_vertex>','#include <color_vertex>\nif(color.b<.97){vColor.rgb=color.rgb;}')
    characterInk(shader,night)
  }
  return {material,depth}
}

function swing(age){
  if(age<=-200||age>=260)return 0
  if(age<-65)return -Math.sin((age+200)*Math.PI/270)
  if(age<45)return -Math.cos((age+65)*Math.PI/110)
  return .5+.5*Math.cos((age-45)*Math.PI/215)
}

export function drawSoldier(view, unit, scale, now, east=unit.x, south=unit.z, member=0, row=0) {
  const {kind,weight,attack}=unit
  const mesh=view.models[kind]
  if(mesh.count>=mesh.instanceMatrix.count)return
  const detail=1-Three.MathUtils.smoothstep(view.span,95,210)
  const siege=kind==='siege',horse=kind==='rider'||kind==='beast'
  const motion=view.march.sample(unit,now)
  const reaction=view.effects.reactions.get(unit)
  const age=reaction?now-reaction.time:Infinity
  const frozen=reaction&&age<reaction.hold
  const impact=reaction?Math.exp(-Math.max(0,age-reaction.hold)/93)*Math.cos(Math.max(0,age-reaction.hold)*.031):0
  const phase=(frozen?reaction.phase:unit.phase)+row*.33+Math.sin(member*4.1)*.49
  const step=siege?unit.phase:Math.sin(phase)*weight*(kind==='beast'?.56:1)
  const action=attack?detail*swing(view.locomotion.time-attack.from-row*17):0
  const worker=kind==='worker'||kind==='engineer'
  const work=worker?(1-weight)*Math.sin(now*.0077+unit.id)*detail:0
  const ranged=kind==='archer'||kind==='crossbow'
  const lean=siege?0:detail*(weight*(horse?.063:.098)+action*(ranged?-.16:.156)+motion.brake*.12+.18*Math.max(0,work))
  const bank=siege?0:detail*unit.bank*weight*(horse?.172:.12)
  const clock=now*.001+unit.id+member*.79
  const glance=(1-weight)*Math.pow(Math.max(0,Math.sin(clock*.81)),12)*Math.sin(clock*4)*.25
  mesh.geometry.attributes.pose.setXYZW(mesh.count,step,lean,bank,action)
  mesh.geometry.attributes.gesture.setXYZW(mesh.count,detail*(1-weight)*Math.sin(clock*3.75),
    detail*weight*Math.sin(2*phase-1.18),work,worker?weight:0)
  gait(mesh.geometry.attributes.spring,mesh.count,kind,phase,weight,clock,motion.brake,action,impact)
  view.draw(kind,east,south,scale,unit.owner,0,unit.heading+(siege||attack?0:glance))
}
