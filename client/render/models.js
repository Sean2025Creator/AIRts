import {BoxGeometry, BufferGeometry, Float32BufferAttribute, Color} from 'three'

const team='#ffffff', timber='#6c3924', dark='#402521', oak='#995634', gold='#efb75c'
const rock='#ad9e8c', pale='#d9c8a5', slate='#69606a', iron='#39414c', ivory='#eddbb7'
const masonry=[-1,0,0], beam=[-2,0,0], tile=[-3,0,0]
const glow=new Color(5.2,1.38,.17), fire=new Color(9,3,.35)
const cube=new BoxGeometry()

export function blocks(){
  const vertices=[],normals=[],colors=[],motion=[],indices=[]
  const tint=new Color()
  function box(color,east,up,south,width,height,depth,angle=0,part=[0,0,0]){
    const base=vertices.length/3,cosine=Math.cos(angle),sine=Math.sin(angle)
    const {position,normal}=cube.attributes
    tint.set(color)
    for(let vertex=0;vertex<position.count;vertex++){
      const horizontal=position.getX(vertex)*width,vertical=position.getY(vertex)*height
      const right=normal.getX(vertex),top=normal.getY(vertex)
      vertices.push(east+horizontal*cosine-vertical*sine,up+horizontal*sine+vertical*cosine,south+position.getZ(vertex)*depth)
      normals.push(right*cosine-top*sine,right*sine+top*cosine,normal.getZ(vertex))
      colors.push(tint.r,tint.g,tint.b)
      motion.push(...part)
    }
    for(const index of cube.index.array)indices.push(base+index)
  }
  function canopy(color,east,up,south,radius,height,depth,part,taper){
    const sectors=7
    tint.set(color)
    for(let index=0;index<sectors;index++){
      const start=index*Math.PI*2/sectors,end=(index+1)*Math.PI*2/sectors
      const normalX=Math.cos((start+end)*.5),normalZ=Math.sin((start+end)*.5)
      const slope=radius*(1-taper)/height
      const distance=Math.hypot(normalX,slope,normalZ)
      const base=vertices.length/3
      for(const [angle,span,elevation] of [[start,1,0],[start,taper,height],[end,taper,height],[end,1,0],[start,0,-.11],[end,0,height*1.14]]){
        vertices.push(east+Math.cos(angle)*radius*span,up+elevation,south+Math.sin(angle)*depth*span)
        normals.push(normalX/distance,slope/distance,normalZ/distance)
        colors.push(tint.r,tint.g,tint.b)
        motion.push(...part)
      }
      indices.push(base,base+1,base+2,base,base+2,base+3,base,base+3,base+4,base+1,base+5,base+2)
    }
  }
  function finish(){
    const geometry=new BufferGeometry()
    for(const [key,data] of Object.entries({position:vertices,normal:normals,color:colors,motion}))
      geometry.setAttribute(key,new Float32BufferAttribute(data,3))
    geometry.setIndex(indices)
    return geometry
  }
  return {box,canopy,finish}
}

export function castle(kind,parts){
  const {box,finish}=blocks()
  const stone=(color,east,up,south,width,height,depth)=>box(color,east,up,south,width,height,depth,0,masonry)
  const wood=(east,up,south,width,height,depth,color=timber)=>box(color,east,up,south,width,height,depth,0,beam)
  const sides=[-1,1]
  function torch(east,up,south){
    wood(east,up-.27,south,.13,.65,.13,dark)
    box(iron,east,up,south,.29,.18,.29)
    box(glow,east,up+.24,south,.23,.4,.23,0,[parts.flame,up,0])
    box(fire,east+.03,up+.5,south,.12,.3,.12,0,[parts.flame,up,0])
  }
  function pennant(east,up,south,size=1){
    wood(east,up+size,south,.09,2.2*size,.09,dark)
    box(gold,east,up+2.1*size,south,.2,.21,.2)
    for(let strip=0;strip<6;strip++){
      const length=1-.075*strip
      box(team,east+(.125+.25*strip)*size,up+1.53*size,south,.254*size,length*size,.066,0,[parts.flag,east,1.5*size])
    }
  }
  function hanging(east,up,south,width=1){
    box(team,east,up,south,width,1.65*width,.08)
    box(gold,east,up+.86*width,south,width+.15,.1,.12)
    box(gold,east,up-.61*width,south,width,.085,.12)
    box(ivory,east,up+.1*width,south+.055,width*.42,width*.42,.07,Math.PI/4)
    box(gold,east,up+.1*width,south+.1,width*.19,width*.19,.06,Math.PI/4)
  }
  function roof(east,up,south,width,depth,rise,color){
    const steps=Math.max(4,Math.round(depth*1.12))
    const run=depth/(steps*2)
    const trim='#cc8c47'
    for(let layer=0;layer<steps;layer++){
      const progress=layer/steps
      const span=width*(1-.42*progress)
      const top=up+rise*Math.pow(progress,1.57)
      const thick=.19+rise*progress*1.65/steps
      const ridge=depth-2*run*layer
      box(color,east,top,south,span,thick,ridge,0,tile)
      for(const side of sides){
        const edge=east+side*span*.5
        const eave=south+side*(ridge-run)*.5
        box('#24383d',east,top-.035,eave,span+.08,thick*.84,run+.04,0,tile)
        box(color,east,top+.051,eave,span+.1,thick*.87,run+.05,0,tile)
        for(const end of sides){
          const tip=south+end*(ridge-run)*.5
          box('#425559',edge,top+.126,tip,.48,thick+.092,run+.063,0,tile)
          if(layer<3){
            const lift=(3-layer)*.106
            box(color,edge+side*.21,top+lift,tip,.4,thick+.13,run+.04,0,tile)
            if(!layer){
              box(trim,edge+side*.34,top+.43,tip,.23,.25,run+.05)
              box('#f3c778',edge+side*.48,top+.62,tip,.16,.25,.21)
            }
          }
        }
      }
    }
    wood(east,up+rise-.07,south,width*.63,.38,run+.24,'#22393c')
    wood(east,up+rise+.125,south,width*.65,.085,run+.12,trim)
    for(const side of sides){
      box(trim,east+side*width*.323,up+rise+.21,south,.23,.22,run+.19)
      box(gold,east+side*width*.348,up+rise+.39,south,.14,.23,.24)
      wood(east,up-.16,south+side*(depth*.5-.18),width-.34,.19,.23,'#6b3021')
      for(const end of sides){
        const post=east+side*(width*.5-.82),lintel=south+end*(depth*.5-.58)
        wood(post,up-.41,lintel,.4,.21,.65,'#8e3723')
        wood(post,up-.28,lintel,.75,.12,.79,trim)
        wood(post,up-.16,lintel,1.02,.15,.91,'#653525')
      }
    }
  }
  function hall(east,base,south,width,depth,rise,roofColor,official=false){
    const front=south+depth*.5
    const red=official?'#a43826':'#683625'
    stone('#77776c',east,base+.1,south,width+.4,.49,depth+.27)
    box(official?'#a6442b':'#eadabc',east,base+rise*.49,south,width,rise*.94,depth)
    wood(east,base+rise-.22,south,width+.48,.26,depth+.39,dark)
    for(const side of sides){
      for(const end of sides)wood(east+side*width*.49,base+rise*.5,south+end*depth*.51,.21,rise,.23,red)
      const column=east+side*width*.335
      box(dark,column,base+rise*.56,front+.05,width*.205,rise*.49,.1)
      box(official?'#ffc26b':'#dfc795',column,base+rise*.56,front+.11,width*.172,rise*.39,.05,0,[-4,0,0])
      for(const bar of [-1,0,1])wood(column+bar*width*.043,base+rise*.56,front+.16,.048,rise*.39,.06,dark)
      wood(column,base+rise*.52,front+.15,width*.17,.061,.08,dark)
      if(official){
        const anchor=east+side*(width*.5+.12)
        box(gold,anchor,base+rise-.43,front+.4,.055,.51,.055)
        const lantern=[parts.lantern,anchor,base+rise-.32]
        box('#d94019',anchor,base+rise-.78,front+.45,.43,.51,.43,0,lantern)
        box(glow,anchor,base+rise-.78,front+.45,.445,.31,.445,0,lantern)
        box(gold,anchor,base+rise-1.07,front+.45,.29,.12,.29,0,lantern)
        box('#d94019',anchor,base+rise-1.24,front+.45,.07,.27,.07,0,lantern)
      }
    }
    wood(east,base+rise*.4,front+.1,width*.32,rise*.8,.19,dark)
    for(const side of sides){
      wood(east+side*width*.073,base+rise*.4,front+.21,width*.13,rise*.73,.07,red)
      box(gold,east+side*.11,base+rise*.4,front+.27,.09,.14,.065)
    }
    if(official){
      box('#163640',east,base+rise-.4,front+.23,1.31,.37,.11)
      for(const offset of [-.31,0,.31])box(gold,east+offset,base+rise-.4,front+.3,.13,.14,.06,.785)
    }
    roof(east,base+rise,south,width+1.41,depth+1.29,Math.min(1.55,width*.26),roofColor)
  }
  function watch(east,south,rise,width){
    stone('#7b7e73',east,rise*.35-.55,south,width,rise*.74+1,width)
    hall(east,rise*.7,south,width+.2,width,1.53,'#243e46',true)
  }
  if(kind==='pennant'){
    stone(slate,0,.06,0,.78,.44,.78)
    stone(pale,0,.33,0,.57,.13,.57)
    wood(0,.91,0,.13,1.2,.13,dark)
    pennant(0,1.37,0,1.15)
    torch(-.52,.91,.18)
  }else if(kind==='camp'){
    stone(slate,0,-.35,0,6.72,1.18,5.7)
    hall(0,.23,-.43,4.52,3.36,2.34,'#854931',true)
    pennant(-.61,3.66,-.43,1.48)
    for(const side of sides){
      hanging(side*1.84,1.39,1.39,.76)
      wood(side*2.94,.77,0,.24,1.34,5.52,dark)
      torch(side*2.94,1.63,2.41)
    }
  }else if(kind==='hq'||kind==='fort'||kind==='gate'){
    const keep=kind==='hq',gate=kind==='gate'
    const depth=gate?2.3:5.16
    stone('#696d65',0,.19,0,7.19,2.59,depth+.5)
    stone('#b4ab92',0,1.41,0,7.49,.29,depth+.77)
    for(const side of sides){
      stone('#85867a',side*2.53,.65,depth*.49,2.02,1.82,.65)
      hanging(side*2.66,1.05,depth*.5+.42,.68)
    }
    for(let step=0;step<4;step++)stone('#c3b497',0,1.24-step*.35,depth*.5+.52+step*.37,2.92,.43,.44)
    hall(0,1.55,0,6.34,depth,2.28,'#24424d',true)
    if(keep){
      hall(0,4.65,-.12,4.62,3.44,1.88,'#263a46',true)
      pennant(-.46,7.87,0,.94)
    }else pennant(-2.38,4.47,0,.92)
  }else if(['beacon','ballista','tower','outpost'].includes(kind)){
    const rise=kind==='tower'?6:4.35
    watch(0,0,rise,3.1)
    hanging(0,rise*.48,1.61,.91)
    if(kind==='beacon'){
      for(const side of sides)torch(side*.47,5.62,0)
    }else if(kind==='ballista'){
      wood(0,4.08,1.81,.31,.31,2.76)
      wood(0,4.16,2.61,3.12,.22,.23,dark)
      box(iron,0,4.16,3.17,.31,.31,.66)
    }else pennant(-.46,rise*.7+2.77,0)
  }else if(['wall','stonewall','stakes'].includes(kind)){
    if(kind==='stonewall'){
      stone(rock,0,1.05,0,8,4.1,1.93)
      stone(pale,0,3.1,0,8,.25,2.15)
      for(let post=-3;post<=3;post++)stone(rock,post*1.13,3.51,.74,.66,.69,.54)
      hanging(0,2.02,1.02,.8)
    }else{
      for(let post=-6;post<=6;post++){
        const rise=kind==='stakes'?1.47:3.44
        wood(post*.591,rise*.43,0,.53,rise,.66,post%2?oak:timber)
        box('#bf9664',post*.591,rise*.93,0,.36,.36,.47,.785)
      }
      wood(0,.72,.38,7.95,.28,.24,dark)
    }
  }else if(kind==='farm'||kind==='ripe'||kind==='site'){
    stone('#775638',0,-.42,0,6.35,1.12,5.83)
    for(const side of sides){
      wood(0,.28,side*2.9,6.42,.23,.21)
      wood(side*3.07,.28,0,.19,.22,5.83)
      for(const end of sides)wood(side*2.93,kind==='site'?1.3:.52,end*2.68,.25,kind==='site'?3:.98,.25)
    }
    if(kind==='site'){
      for(const end of sides)wood(0,2.65,end*2.68,6.15,.23,.28)
      for(let step=0;step<5;step++)wood(0,.34+step*.26,.2,4,.23,.52,oak)
    }else for(let row=-3;row<=3;row++)for(let col=-3;col<=3;col++){
      const ripe=kind==='ripe'
      box(ripe?(row%2?'#e9aa41':'#fdd77b'):(col%2?'#8d9e32':'#a9ba4a'),row*.83,.58,col*.72,.53,ripe?.96:.63,.62,0,[parts.crop,.17,.16])
    }
  }else{
    const roofs={town:'#234550',court:'#3d575d',barracks:'#823b2c',range:'#286458',hut:'#c29a5e',stable:'#71543b',arsenal:'#404a50',fish:'#437777'}
    const small=['fish','hut','lumber','quarry','depot'].includes(kind)
    const tall=['town','court','mill'].includes(kind)
    const rise=tall?4.18:small?2.34:2.89
    const width=small?3.26:tall?5.1:4.6
    const front=small?.62:1.59
    stone('#696155',0,-.42,front-1.91,width+.16,1.1,4)
    hall(0,.05,front-1.91,width,3.82,rise,roofs[kind]||'#3d5559',kind==='town'||kind==='court')
    if(['town','house','court','arsenal'].includes(kind)){
      stone(slate,1.39,rise+.69,-1.12,.68,2.45,.77)
      stone(rock,1.39,rise+1.95,-1.12,.84,.29,.95)
    }
    if(kind==='town'){
      watch(-2.58,-1.61,5.77,2.17)
      pennant(-2.71,6.47,-1.61)
      hanging(0,3.08,front+.16,.95)
    }
    if(kind==='mill'||kind==='watermill'){
      const mill=kind==='mill',height=mill?4.43:1.46,radius=mill?2.92:1.65
      const spin=[mill?parts.sail:parts.wheel,0,height]
      for(let spoke=0;spoke<(mill?4:12);spoke++){
        const angle=spoke*Math.PI/(mill?2:6)
        box(timber,-Math.sin(angle)*radius*.5,height+Math.cos(angle)*radius*.5,2.3,.17,radius,.16,angle,spin)
        box(mill?ivory:oak,-Math.sin(angle)*radius*.79,height+Math.cos(angle)*radius*.79,2.34,mill?.61:.73,mill?1.5:.36,mill?.13:1,angle,spin)
      }
      box(iron,0,height,2.56,.44,.44,.54)
    }else if(kind==='depot'||kind==='quarry'||kind==='lumber'){
      for(let stack=0;stack<6;stack++){
        const east=stack%3*1.21-1.19,level=Math.floor(stack/3)*.66+.36
        if(kind==='lumber')wood(east,level,2.01,1.07,.64,2.47,oak)
        else stone(kind==='quarry'?rock:'#66574c',east,level,1.85,1.12,.65,1.32)
        if(kind==='depot')box(gold,east,level+.25,1.7,.79,.42,.91)
      }
    }else if(kind==='fish'){
      for(let plank=0;plank<7;plank++)wood(0,.21,1.13+plank*.48,2.54,.24,.455,plank%2?timber:oak)
      for(const side of sides)wood(1.17*side,-.14,3.82,.19,2.15,.21)
    }else if(kind==='range'){
      for(const side of sides){
        wood(side*1.73,1,2.86,.19,1.96,.2)
        for(let ring=0;ring<3;ring++)box(ring===1?ivory:'#aa352a',side*1.73,1.49,2.97+ring*.05,1.22-.42*ring,1.22-.42*ring,.16)
      }
    }else if(kind==='stable'||kind==='court'){
      for(const side of sides){
        for(let post=0;post<4;post++)wood(side*2.22,.49,1.95+post*.58,.15,1.21,.16)
        wood(side*2.22,.86,2.86,.15,.14,2.14)
      }
    }else if(kind==='barracks'||kind==='arsenal'){
      hanging(0,2.53,front+.28,.65)
      for(const side of sides){
        if(kind==='arsenal')torch(side*1.35,1.18,2.29)
        else for(let post=0;post<3;post++){
          wood(side*(1+post*.43),1.32,2.52,.11,2.71,.11)
          box('#aeb9c0',side*(1+post*.43),2.79,2.52,.22,.46,.23)
        }
      }
    }else if(kind==='house')hanging(0,2.49,front+.21,.52)
  }
  return finish()
}

export function outcrop(kind){
  const size=kind==='bank'?.48:.73
  const sides=7
  const positions=[],colors=[],indices=[]
  const shade=new Color()
  const palette=['#686758','#858372','#969683']
  function facet(first,second,third,layer){
    const start=positions.length/3
    positions.push(...first,...second,...third)
    indices.push(start,start+1,start+2)
    const variation=Math.sin(7.53*start)*.05
    for(const point of [first,second,third]){
      shade.set(palette[layer]).multiplyScalar(1+variation)
      colors.push(shade.r,shade.g,shade.b)
    }
  }
  const rings=[[1,-.36],[.96,.19],[.65,.5]]
  const skew=.17
  let prior
  for(const [layer,[spread,rise]] of rings.entries()){
    const ring=[]
    for(let side=0;side<sides;side++){
      const angle=(side+.19*Math.sin(side*9)+layer*.072)*Math.PI*2/sides
      const reach=spread*size*(.96+.12*Math.sin(side*7.1)+.07*Math.cos(layer*7+side*3))
      ring.push([reach*Math.cos(angle)+rise*skew*size,
        size*(rise+.114*Math.sin(angle*3+layer*1.8)),reach*Math.sin(angle)*.89])
    }
    if(prior)for(let side=0;side<sides;side++){
      const next=(side+1)%sides
      facet(prior[side],ring[side],prior[next],layer-1)
      facet(prior[next],ring[side],ring[next],layer-1)
    }
    prior=ring
  }
  const summit=[size*skew,size*.61,size*.05]
  for(let side=0;side<sides;side++)facet(prior[side],summit,prior[(side+1)%sides],rings.length-1)
  const model=new BufferGeometry()
  model.setAttribute('position',new Float32BufferAttribute(positions,3))
  model.setAttribute('color',new Float32BufferAttribute(colors,3))
  model.setAttribute('motion',new Float32BufferAttribute(new Float32Array(positions.length),3))
  model.setIndex(indices)
  model.computeVertexNormals()
  return model
}

export function foliage(kind,parts){
  if(kind==='rock')return outcrop(kind)
  const {box,canopy,finish}=blocks()
  const wind=[parts.tree,0,0]
  function voxelCanopy(palette,east,up,south,width,height,depth,part,reverse=false){
    const layers=palette.length
    for(let layer=0;layer<layers;layer++){
      const progress=layers===1?0:layer/(layers-1)
      const profile=reverse?.68+.32*progress:1-.34*progress
      const sway=layer%2?.075:-.045
      const level=up+height*(layer/layers)
      const layerHeight=height/layers*(.92+(.08*Math.sin(layer*2.7)))
      box(palette[layer],east+sway,level+layerHeight*.5,south+(layer%3===1?.065:0),
        width*profile,layerHeight,depth*(reverse?.72+.28*progress:profile),0,part)
    }
  }
  if(kind==='grass'||kind==='reed'){
    const reed=kind==='reed'
    for(let blade=0;blade<6;blade++){
      const height=(reed?.98:.36)*(.82+.29*Math.sin(blade*7))
      box(reed?'#8f935c':blade%2?'#8d9b57':'#637d46',blade*.14-.31,height*.5,blade%2*.2,.052,height,.08,.4-blade*.16,[parts.grass,0,.23])
      if(reed&&blade%2)box('#e7cea1',blade*.14-.31,height, .2,.1,.22,.11,0,[parts.grass,0,.23])
    }
  }else if(kind==='bamboo'){
    for(let stalk=0;stalk<4;stalk++){
      const east=stalk*.35-.51,top=3.1+Math.sin(stalk*4)
      box('#416343',east,top*.5,stalk%2*.41,.065,top,.072,0,wind)
      for(const side of [-1,1]){
        box('#39795a',east+side*.22,top-.48+side*.22,stalk%2*.41,.73,.25,.52,0,wind)
        box('#83a94b',east+side*.44,top-.31+side*.22,stalk%2*.41,.55,.13,.31,0,wind)
      }
    }
  }else{
    const pine=kind==='pine',maple=kind==='maple'
    const palette=pine?['#184541','#21594b','#2d6c58','#57836a']:maple?
      ['#833420','#aa4027','#c75d31','#db914a']:['#2c5444','#38684d','#547e52','#87a35b']
    box('#563d29',0,1.36,0,.31,2.87,.31,0,wind)
    if(pine){
      voxelCanopy(palette,0,1.02,0,1.53,2.58,1.22,wind,false)
    }else{
      voxelCanopy(palette,0,1.32,0,1.12,2.08,1.05,wind,true)
      box(palette[3],-.12,3.2,-.08,.72,.42,.68,0,wind)
    }
  }
  return finish()
}

export function equip(kind,box,parts){
  if(kind==='beast'){
    const hide='#403437',plate='#3c5558',trim='#bd8038',head=parts.brow
    box(hide,0,1.32,-.14,1.75,1.25,2.72)
    box('#2a3034',0,1.63,.62,2.07,1.26,1.28)
    box(team,0,1.72,-.55,1.98,.65,1.51)
    box(trim,0,1.44,-.55,2,.1,1.55)
    for(const side of [-1,1]){
      for(const end of [-1,1]){
        const leg=side*end*(end>0?parts.foreleg:parts.hindleg)
        box(hide,side*.63,.66,end*.8,.6,1.2,.65,0,leg)
        box('#20252d',side*.63,.14,end*.8,.63,.28,.76,0,leg)
        box(trim,side*.63,.39,end*.8,.64,.15,.71,0,leg)
      }
      box(plate,side*.91,1.73,.59,.36,1.08,1.08,side*.16)
      box(gold,side*1.09,1.8,.57,.12,.47,.47,side*.15)
      box(team,side*1.16,1.8,.57,.08,.27,.27,side*.15)
      box(trim,side*.71,1.87,1.36,.52,.39,.46,side*.25,head)
      box(ivory,side*1.09,2.04,1.36,.76,.31,.32,side*.39,head)
      box(ivory,side*1.5,2.4,1.32,.22,.76,.22,-side*.45,head)
      box(gold,side*1.67,2.77,1.31,.13,.31,.13,-side*.29,head)
      box(fire,side*.39,1.55,1.95,.24,.11,.11,side*.32,head)
      box(ivory,side*.49,1.12,2.03,.15,.53,.16,-side*.31,head)
    }
    for(let row=0;row<5;row++){
      const height=2.03+row*.073
      box(plate,0,height,-1.17+row*.5,1.47,.23,.47)
      box(trim,0,height+.12,-1.17+row*.5,.33,.1,.49)
    }
    box(hide,0,1.47,1.53,1.36,1.02,.84,0,head)
    box(plate,0,1.94,1.54,1.47,.54,.96,0,head)
    box(gold,0,1.79,2.03,.31,.55,.11,.78,head)
    box('#292530',0,1.15,2.04,.86,.48,.56,0,head)
    box(gold,0,.95,2.34,.38,.13,.13,0,head)
    box(timber,0,2.65,-.91,.09,1.43,.09)
    box(team,0,3.03,-1.44,.14,.64,1.03)
    box(gold,0,3.32,-1.44,.17,.09,1.07)
    return
  }
  if(kind==='siege'){
    for(const side of [-1,1]){
      box(iron,side*.79,1.18,.1,.21,.21,2.33)
      box(gold,side*.81,1.4,0,.25,.15,.43)
      box(timber,side*.58,1.41,.6,.18,1.74,.2,-side*.58)
      const crew=side*.66
      box(iron,crew,.3,-1.76,.43,.61,.41)
      box(team,crew,.81,-1.76,.56,.67,.46)
      box('#e2b384',crew,1.36,-1.76,.54,.5,.51)
      box(iron,crew,1.64,-1.76,.66,.23,.61)
      box(gold,crew,1.54,-1.76,.68,.07,.63)
      box(team,crew,1.83,-1.79,.15,.21,.19)
      box(timber,crew,.94,-1.32,.18,.16,.64)
    }
    return
  }
  if(kind==='rider'){
    box(iron,0,3.13,-.21,.93,.33,.79,0,parts.rider)
    box(team,0,3.52,-.29,.17,.4,.49,0,parts.rider)
    box(gold,0,3,.14,.18,.41,.12,0,parts.rider)
    box('#c9d6dd',.88,3.97,.3,.21,.53,.18,-.19,parts.lance)
    for(const side of [-1,1]){
      box(team,side*.52,1.27,0,.11,.91,1.29)
      box(gold,side*.57,1.1,0,.07,.36,.38)
      box(dark,side*.3,2.4,1.54,.13,.14,.15)
      box(timber,side*.25,2.7,1,.18,.34,.18)
    }
    return
  }
  const civilian=kind==='worker'||kind==='engineer',ranged=kind==='archer'||kind==='crossbow'
  if(civilian){
    box(kind==='worker'?'#cd9550':gold,0,2.06,0,1.31,.13,1.02)
    box(oak,0,.92,-.4,.69,.61,.33)
    box(timber,0,.91,-.56,.74,.12,.16)
  }else{
    box(team,0,2.31,-.18,.18,.31,.35)
    box(team,0,2.42,-.44,.16,.14,.4)
    for(const side of [-1,1]){
      box(ranged?timber:slate,side*.48,1.61,-.01,.14,.47,.83)
      box(gold,side*.5,1.15,.26,.25,.067,.1)
      box(iron,side*.21,.41,0,.36,.27,.5,0,side)
    }
    if(!ranged)box(iron,0,1.68,.415,.1,.35,.11)
    if(kind==='guard'||kind==='heavy'){
      const length=kind==='heavy'?1.21:.94
      box(iron,-.66,.98,.77,.84,length,.12)
      box(team,-.66,.98,.85,.68,length-.14,.07)
      box(gold,-.66,.98,.91,.33,.33,.09,.785)
    }
    if(kind==='crossbow')box(iron,.61,1.17,.62,.97,.13,.19,0,parts.crossbow)
    if(kind==='pike')box(team,.87,2.79,.29,.53,.28,.09,-.13,parts.pike)
  }
}
