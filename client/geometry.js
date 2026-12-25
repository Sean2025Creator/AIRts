import * as Three from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {Part} from './motion.js'
import {castle,equip} from './render/models.js'
import {joint} from './soldiers.js'

export function workshop({unit=false,defaultPart=null}={}){
  const parts=[]
  function add(shape,color,east,height,south,angle=0,part=defaultPart){
    const geo=shape.index?shape.toNonIndexed():shape
    geo.rotateZ(angle)
    geo.translate(east,height,south)
    geo.deleteAttribute('uv')
    const shade=new Three.Color(color)
    const colors=new Float32Array(geo.attributes.position.count*3)
    for(let offset=0;offset<colors.length;offset+=3)shade.toArray(colors,offset)
    geo.setAttribute('color',new Three.BufferAttribute(colors,3))
    if(unit){
      geo.setAttribute('limb',new Three.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(part??0),1))
    }else{
      const motion=new Float32Array(colors.length)
      if(part)for(let offset=0;offset<motion.length;offset+=3)motion.set(part,offset)
      geo.setAttribute('motion',new Three.BufferAttribute(motion,3))
    }
    parts.push(geo)
  }
  const box=(color,east,height,south,width,tall,depth,roll=0,part)=>add(new Three.BoxGeometry(width,tall,depth),color,east,height,south,roll,part)
  const cone=(color,east,height,south,top,base,tall,sides=7)=>add(new Three.CylinderGeometry(top,base,tall,sides),color,east,height,south)
  return {box,cone,add,finish:()=>mergeGeometries(parts)}
}

export function building(kind){
  return castle(kind,Part)
}

export function soldier(kind){
  const {box:block,add,finish}=workshop({unit:true})
  const infantry=kind!=='rider'&&kind!=='siege'&&kind!=='beast'
  function box(color,east,height,south,width,tall,depth,roll,part){
    if(infantry&&part==null&&height>=1.82)part=joint.helmet
    if(infantry&&part==null&&east<-.58&&south>.2)part=joint.shield
    block(color,east,height,south,width,tall,depth,roll,part)
  }
  equip(kind,box,joint)
  if(kind==='beast')return finish()
  const dark='#283439',trim='#e9b251',skin='#ffd8a1'
  if(kind==='rider'){
    for(const side of [-1,1])for(const end of [-1,1])box('#643928',.32*side,.46,.59*end,.24,1.08,.25,0,side*end*(end>0?joint.foreleg:joint.hindleg))
    box('#905236',0,1.2,0,1.05,.95,2.21)
    box('#4f3029',0,1.62,-.06,1.09,.2,.86)
    box('#905236',0,1.8,1,.64,1.13,.72)
    box('#cf8854',0,2.29,1.29,.68,.61,1.02)
    box('#ffffff',0,2.13,-.23,.86,.95,.57,0,joint.rider)
    box(skin,0,2.9,-.23,.8,.68,.7,0,joint.rider)
    box(dark,0,3.26,-.23,1.01,.31,.83,0,joint.rider)
    box(trim,.61,2.51,.3,.09,2.83,.13,-.19,joint.lance)
    return finish()
  }
  if(kind==='siege'){
    box('#884b2d',0,.73,0,1.94,.41,2.85)
    for(const side of [-1,1]){
      for(const end of [-1,1]){
        const wheel=new Three.CylinderGeometry(.58,.58,.26,9)
        add(wheel.rotateZ(Math.PI/2),dark,side*1.02,.58,end*.93,0,end*joint.wheel)
        box(trim,side*1.18,.58,end*.93,.13,.37,.37,0,end*joint.wheel)
        box('#a57846',side*1.16,.58,end*.93,.08,.97,.1,0,end*joint.wheel)
      }
      box('#ffffff',side*.74,1.41,0,.23,1.26,.36)
    }
    box(trim,0,2.01,0,1.97,.15,.29)
    add(new Three.BoxGeometry(.28,.26,3.25).rotateX(.77),'#632f21',0,2.04,0,0,joint.arm)
    box('#a57846',0,3.19,-1.17,1,.22,.88,0,joint.arm)
    add(new Three.DodecahedronGeometry(.44),dark,0,3.53,-1.17,0,joint.arm)
    return finish()
  }
  for(const side of [-1,1]){
    box(dark,side*.195,.17,0,.31,.34,.45,0,side)
    box('#56382a',side*.195,.105,.105,.32,.18,.39,0,side)
    const arm=kind==='archer'||kind==='crossbow'?joint.draw:2
    box('#ffffff',side*.48,.91,0,.27,.55,.44,0,-side*arm)
    box(skin,side*.5,.64,.13,.24,.26,.25,0,-side*arm)
    if(kind!=='worker')box('#455962',side*.49,1.15,0,.35,.23,.51)
  }
  box('#ffffff',0,.79,0,.78,.98,.54)
  box(dark,0,.72,0,.86,.145,.63)
  box(trim,0,.72,.341,.16,.12,.06)
  box('#fff1c9',0,1.13,.283,.58,.12,.06)
  box(skin,0,1.59,0,.97,.81,.78)
  box(dark,0,1.91,-.08,1.03,.36,.91)
  box(dark,0,1.57,-.355,.98,.52,.21)
  for(const side of [-1,1]){
    box(dark,side*.219,1.56,.409,.091,.169,.046)
    box(dark,side*.225,1.707,.409,.21,.055,.052,side*.16)
    box('#e78057',side*.321,1.439,.407,.157,.064,.03)
    box(dark,side*.468,1.715,.212,.1,.34,.37)
  }
  if(kind==='engineer'){
    box('#e3aa51',0,2.05,0,1.24,.31,.96)
    box('#b37539',.7,1.3,.29,.15,1.52,.16,-.19)
    box(dark,.83,2.01,.3,.77,.43,.35,-.19)
  }else if(kind==='pike'){
    box('#ffffff',0,1.98,0,1.09,.31,.95)
    box('#674125',.72,1.59,.29,.12,3.33,.14,-.13,joint.pike)
    add(new Three.ConeGeometry(.18,.77,5),'#a8b9ba',.95,3.46,.29,0,joint.pike)
  }else if(kind==='crossbow'){
    box('#946034',0,1.11,.71,1.5,.16,.18,0,joint.crossbow)
    box(dark,0,1.19,.72,.16,.14,1.6,0,joint.crossbow)
    box('#ffffff',0,2.14,0,.97,.22,.75)
  }else if(kind==='worker'){
    box('#c9893e',0,2.03,0,1.46,.13,1.21)
    box('#efb853',0,2.157,0,1.1,.17,.93)
    box('#f5ce70',0,2.283,0,.63,.12,.56)
    box('#8f542d',0,.94,-.415,.78,.66,.34)
    box('#d28f42',0,1.22,-.423,.83,.1,.38)
    box('#986138',.71,1.12,.19,.09,1.39,.12,-.22)
    box('#798b92',.87,1.77,.19,.69,.15,.18,-.22)
  }else if(kind==='guard'||kind==='heavy'){
    if(kind==='heavy'){
      box('#596778',0,1.12,0,1.18,.62,.66)
      box('#394b5b',-.7,1.02,.57,.85,1.26,.27)
    }
    box('#394f58',0,1.98,0,1.12,.38,.99)
    box(trim,0,1.85,0,1.17,.08,1.02)
    box('#ffffff',0,2.31,-.06,.28,.37,.34)
    box('#e3eff1',.84,1.29,.29,.17,1.18,.13,-.29,joint.blade)
    box('#ebb14b',.66,.799,.29,.47,.11,.18,-.29,joint.blade)
    box('#754b34',-.62,.91,.32,.57,.79,.18)
    box(trim,-.62,.91,.43,.22,.21,.05)
  }else{
    box(dark,0,2.21,-.13,.37,.27,.34)
    box('#ffffff',0,1.87,0,1.08,.17,.94)
    for(const side of [-1,1]){
      box('#8c5030',.76,1.1+side*.39,0,.13,.91,.14,side*.5,joint.bow)
      box('#efe4c4',.554,1.1+side*.39,0,.025,.8,.02,0,joint.string)
      box('#f4d484',side*.17,1.26,-.48,.09,1.35,.09)
    }
    box('#85502e',0,.91,-.45,.57,.91,.29)
  }
  return finish()
}

export function ore(){
  const {box,finish}=workshop()
  box('#807568',0,-.35,0,3.4,1.35,2.6)
  for(let index=0;index<6;index++){
    const east=(index%3-1)*1.02,south=index<3?-.57:.54
    const height=index===1?3.18:index%2?1.16:1.86
    box('#a37d46',east,height*.48,south,.99,height,1.05)
    box(index%2?'#ef9b32':'#f4bc46',east,height-.18,south,.93,.69,.98)
    box('#ffe18a',east-.1,height+.23,south-.09,.72,.21,.78)
  }
  return finish()
}
