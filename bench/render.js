import assert from 'node:assert/strict'
import {Scene,InstancedBufferAttribute,InstancedMesh,BoxGeometry,MeshBasicMaterial,Color} from 'three'
import {TerritoryWash} from '../client/render/territory.js'
import {March,CanopyMotion,gait,rebound} from '../client/render/motion.js'
import {BUILDINGS,TYPES,STATS} from '../common.js'
import {Legions,ranks,strength} from '../client/render/legions.js'
import {rivers,keyOf,inside,islands} from '../land.js'
import {standbySeats,drawStandby} from '../client/standby.js'
import {terrain} from '../atlas.js'
import {castle,foliage,equip,outcrop} from '../client/render/models.js'
import {sculpt,riverSurface,Landscape,sandDistanceMap,sandSlopes,sandLevel} from '../client/render/landscape.js'
import {BattleEffects} from '../client/render/effects.js'
import {EraTime} from '../client/render/sky.js'
import {smoothTerrain} from '../client/render/ground.js'
import {Landscape as Terrain} from '../client/terrain.js'
import {Influence} from '../client/influence.js'
import {trackBuilding,buildProgress} from '../client/render/construction.js'

const daylight=new EraTime()
const clockAt=(tick,players=15,leader=0)=>daylight.advance({era:1,start:0,tick,players,leader})
assert.equal(clockAt(0),0)
assert.equal(clockAt(3000),2/3)
assert.equal(clockAt(3000,2),2/3)
assert.ok(clockAt(3010,2)<1)
assert.equal(clockAt(3180,2),1)
assert.equal(clockAt(6000),1)
assert.equal(daylight.advance({era:2,start:6000,tick:6000,players:15}),0)
assert.equal(clockAt(300),1/15)
assert.ok(clockAt(325,3)>325/4500)
assert.equal(clockAt(550,3),.7)
assert.equal(clockAt(580,1,1),1)
assert.equal(clockAt(540,15),.12)

const twilight=new EraTime()
const evening={era:3,start:0,tick:2850,players:3}
twilight.advance(evening,0)
const target=twilight.advance({...evening,tick:2851,players:2},100)
assert.ok(twilight.sample(120)<twilight.sample(145))
assert.ok(twilight.sample(145)<target)
twilight.advance({...evening,tick:2851,players:2},150,true)
const frozen=twilight.frozen
twilight.advance({...evening,tick:2851,players:2},780,false)
assert.equal(twilight.sample(780),frozen)
assert.equal(twilight.sample(880),target)

const project={flags:1}
trackBuilding(project,null,0,true)
assert.equal(buildProgress(project,0),1)
trackBuilding(project,null,0,false)
assert.equal(buildProgress(project,300),.5)
assert.equal(buildProgress(project,700),1)
project.flags=0
trackBuilding(project,1,700,false)
assert.equal(buildProgress(project,1300),.5)
trackBuilding(project,0,1700,false)
assert.equal(buildProgress(project,1900),1)

const motions={tree:1,grass:2,crop:3,flag:4,lantern:5,flame:6,sail:7,wheel:8}
const plants=['pine','maple','tree','grass','rock','bamboo','reed']
for(const kind of [...BUILDINGS,'site','ripe','pennant',...plants]){
  const model=plants.includes(kind)?foliage(kind,motions):castle(kind,motions)
  const count=model.attributes.position.count
  assert.ok(count>0,kind)
  assert.ok(model.index.array.every(index=>index<count),kind)
  for(const attribute of Object.values(model.attributes)){
    assert.equal(attribute.count,count,kind)
    assert.ok(attribute.array.every(Number.isFinite),kind)
  }
  if(kind==='mill'||kind==='watermill'){
    const motion=model.attributes.motion
    const rotating=kind==='mill'?motions.sail:motions.wheel
    let vertices=0
    for(let index=0;index<count;index++){
      if(motion.getX(index)!==rotating)continue
      assert.equal(motion.getY(index),0)
      assert.ok(Math.abs(motion.getZ(index)-(kind==='mill'?4.43:1.46))<.001)
      vertices++
    }
    assert.ok(vertices>0)
  }
}
for(const kind of TYPES){
  let parts=0
  equip(kind,(color,...dimensions)=>{
    assert.ok(dimensions.slice(0,6).every(Number.isFinite),kind)
    parts++
  },{rider:8,lance:9,crossbow:13,pike:15})
  assert.ok(parts>0,kind)
}

const size=513*377
const meadow=new MeshBasicMaterial()
const chunks=[.2,.8].map(tint=>{
  const geometry=new BoxGeometry(2,2,2).translate(1,1,1)
  geometry.setAttribute('color',geometry.attributes.normal.clone())
  geometry.attributes.color.array.fill(tint)
  return {material:meadow,geometry}
})
smoothTerrain({heights:new Float32Array(size),river:new Float32Array(size).fill(8),
  coast:new Uint8Array(size),channel:{beds:new Float32Array(size)},chunks},meadow)
for(const chunk of chunks){
  const {normal,color,shoreRange}=chunk.geometry.attributes
  assert.ok(color.array.every(value=>Math.abs(value-.5)<1e-6))
  assert.ok(shoreRange.array.every(value=>value===8))
  for(let vertex=0;vertex<normal.count;vertex++)assert.equal(normal.getY(vertex),1)
}
const scene=new Scene()
const land={heights:new Float32Array(size).fill(8),river:new Float32Array(size),height:()=>8}
const channel=sculpt(land,rivers,(east,south)=>terrain[keyOf(east,south)])
assert.ok(channel.crossings.length>10)
for(const crossing of channel.crossings){
  const index=Math.round(crossing.east/2)+Math.round(crossing.south/2)*513
  assert.ok(channel.beds[index]<channel.levels[index])
  assert.ok(channel.levels[index]<land.heights[index])
}
for(const values of [land.heights,channel.beds,channel.levels,channel.flows])
  assert.ok(values.every(Number.isFinite))

for(const kind of ['bank','rock']){
  const geometry=outcrop(kind)
  const {position,normal,color,motion}=geometry.attributes
  for(const attribute of [normal,color,motion]){
    assert.equal(attribute.count,position.count)
    assert.ok(attribute.array.every(Number.isFinite))
  }
  assert.ok(geometry.index.array.every(index=>index<position.count))
  assert.ok(geometry.attributes.position.array.some((value,index)=>index%3===1&&value<0))
}

const island={land:new Uint8Array(size)}
island.land[120*513+165]=1
const shoreline=sandDistanceMap(island)
const sampleShore=(165+16)+(120+16)*shoreline.image.width
const shorePixels=shoreline.image.data
assert.equal(shorePixels[sampleShore],0)
assert.ok(shorePixels[sampleShore+1]>0&&shorePixels[sampleShore+1]<shorePixels[sampleShore+2])
assert.equal(shorePixels[sampleShore+2],shorePixels[sampleShore-2*shoreline.image.width])
assert.equal(shorePixels[sampleShore+17],255)
shoreline.dispose()

const riverMap=new Terrain()
await riverMap.build(new Scene(),new Influence(),()=>{})
const rosterEntry=(owner,waiting)=>[owner,'玩家'+owner,512,376,false,'青龙',waiting]
const active=rosterEntry(1,false),defeated=rosterEntry(2,true),queued=rosterEntry(3,true)
const waiting=standbySeats([active,defeated,queued])
assert.deepEqual([...waiting.keys()],[2,3])
assert.deepEqual(standbySeats([active,defeated,queued],waiting),waiting)
assert.deepEqual([...standbySeats([active,rosterEntry(2,false),queued],waiting).keys()],[3])
assert.equal(standbySeats([active],waiting).size,0)
for(const count of [1,14,15,16,64,160,256]){
  const standby=standbySeats(Array.from({length:count},(_,index)=>rosterEntry(index+1,true)))
  const models=[]
  drawStandby({standby,span:90,viewBox:{min:{x:780,z:530},max:{x:830,z:610}},
    draw:(kind,east,south,scale,owner)=>{
      assert.ok(inside(east,south,islands[1])&&riverMap.height(east,south)>0)
      models.push(kind+owner)
    }})
  assert.equal(models.length,count*2)
  assert.equal(new Set(models).size,models.length)
}
const slopes=sandSlopes(riverMap)
const sandVertices=slopes.attributes.position
assert.ok(sandVertices.array.every(Number.isFinite))
assert.ok(slopes.index.array.every(index=>index<sandVertices.count))
const coastVertices=new Map()
const gridIndex=(positions,index)=>Math.round(positions.getX(index)/2)+Math.round(positions.getZ(index)/2)*513
for(let vertex=0;vertex<sandVertices.count;vertex++){
  const index=gridIndex(sandVertices,vertex)
  if(riverMap.coast[index])coastVertices.set(index,vertex)
}
assert.equal(coastVertices.size,riverMap.coast.reduce((sum,coast)=>sum+coast,0))
slopes.computeBoundingBox()
assert.ok(slopes.boundingBox.min.y<sandLevel-2.3)
let submerged=0
for(const {geometry} of riverMap.chunks){
  const {position,shoreRange}=geometry.attributes
  assert.ok(shoreRange,'地形不应包含旧版海岸侧墙')
  for(let vertex=0;vertex<position.count;vertex++){
    const index=gridIndex(position,vertex)
    if(riverMap.coast[index]){
      const slot=coastVertices.get(index)
      assert.equal(position.getX(vertex),sandVertices.getX(slot))
      assert.equal(position.getY(vertex),sandVertices.getY(slot))
      assert.equal(position.getZ(vertex),sandVertices.getZ(slot))
    }
    if(shoreRange.getX(vertex)>2)continue
    const {beds,levels}=riverMap.channel
    if(beds[index]>=levels[index])continue
    assert.equal(position.getY(vertex),beds[index],'河床网格必须位于水面下')
    assert.ok(riverMap.heights[index]>=levels[index],'过河时单位应在水面或桥面上')
    submerged++
  }
}
assert.ok(submerged>0)

const flatMap={...land,channel,land:new Uint8Array(size).fill(1)}
const {river,sites}=riverSurface(flatMap)
const waterVertices=river.attributes.position
assert.ok(waterVertices.count>0&&sites.length>0)
assert.ok(river.index.array.every(index=>index<waterVertices.count))
for(let vertex=0;vertex<waterVertices.count;vertex++){
  const across=river.attributes.current.getZ(vertex)
  assert.ok(across>=0&&across<=4.621)
  const east=waterVertices.getX(vertex)*.5,south=waterVertices.getZ(vertex)*.5
  const col=Math.floor(east),row=Math.floor(south)
  const index=col+row*513,dx=east-col,dz=south-row
  const beds=channel.beds
  const bed=dx+dz<=1?beds[index]*(1-dx-dz)+beds[index+1]*dx+beds[index+513]*dz:
    beds[index+514]*(dx+dz-1)+beds[index+1]*(1-dz)+beds[index+513]*(1-dx)
  assert.ok(waterVertices.getY(vertex)>=bed-.001)
}
const slope=Float32Array.from(land.heights,(_,index)=>25+(index%513)*.18)
const landscape=new Landscape(new Scene(),{...flatMap,coast:new Uint8Array(size),
  mountain:(east,south)=>east>=100&&east<=124&&south===100,
  channel:{...channel,beds:slope}},meadow)
const mountain=landscape.ridge.geometry
assert.ok(mountain.userData.summits.length>0&&mountain.userData.summits.length<4)
assert.ok(landscape.ridgeHeight(104,100)>1)
assert.equal(landscape.ridgeHeight(-1,100),0)
assert.equal(landscape.ridgeHeight(152,100),0)
const cliffs=mountain.attributes.position
assert.ok(cliffs.count>0)
for(const attribute of Object.values(mountain.attributes)){
  assert.equal(attribute.count,cliffs.count)
  assert.ok(attribute.array.every(Number.isFinite))
}
let foothills=0,ice=0
for(let vertex=0;vertex<cliffs.count;vertex++){
  const east=cliffs.getX(vertex),south=cliffs.getZ(vertex)
  const ground=25+east*.09
  if(landscape.ridgeHeight(east,south)===0){
    assert.ok(Math.abs(cliffs.getY(vertex)-ground+.26)<.0001)
    foothills++
  }
  if(cliffs.getY(vertex)>39){
    assert.ok(mountain.attributes.color.getX(vertex)>.7)
    ice++
  }
}
assert.ok(foothills>0&&ice>0)
for(let click=0;click<10;click++)landscape.poke(-1400+click,180,click,.5+click)
assert.equal(landscape.sandPokes.length,8)
assert.deepEqual(landscape.sandPokes[1].toArray(),[-1391,180,9,9.5])

const effects=new BattleEffects(scene)
const center={x:100,z:100}
const legions=new Legions(scene)
const view={center,land,span:50,aspect:1.5,daylight:{tier:1},beams:[],legions,effects,colors:new Map()}
effects.update(view,120)
assert.ok(effects.dust.count>0)
for(let index=0;index<effects.dust.count;index++){
  const height=effects.dust.instanceMatrix.array[index*16+13]
  assert.ok(height>8&&height<9)
}
effects.update({...view,overview:true},140)
assert.equal(effects.dust.count,0)
effects.update({...view,influence:{resources:true}},160)
assert.equal(effects.dust.count,0)
for(const kind of ['quake','meteor']){
  const disaster={...center,at:100,kind}
  const preview={...view,disaster,tick:94,paused:true}
  effects.update(preview,180)
  assert.ok(effects.sparks.count>0)
  const before=effects.sparks.instanceMatrix.array.slice()
  effects.update(preview,220)
  assert.deepEqual(effects.sparks.instanceMatrix.array,before)
  effects.update({...preview,tick:108},260)
  assert.ok(effects.sparks.count>0&&effects.sparks.count<effects.sparks.instanceMatrix.count)
  assert.ok(effects.sparks.instanceMatrix.array.every(Number.isFinite))
  assert.notDeepEqual(effects.sparks.instanceMatrix.array,before)
}
effects.update(view,280)
assert.equal(effects.sparks.count,0)
effects.reset()
const full={guard:25,pike:25,heavy:25,archer:25,crossbow:25,rider:12,engineer:9,siege:1,worker:1,beast:1}
for(const kind of TYPES){
  const hp=STATS[kind].hp
  assert.equal(strength(kind,hp),full[kind])
  assert.equal(strength(kind,hp/2),Math.ceil(full[kind]/2))
  assert.equal(strength(kind,1),1)
  assert.equal(strength(kind,0),0)
  assert.equal(new Set(ranks(kind).map(({east,south})=>east+','+south)).size,full[kind])
}
const guard={...center,slot:9000,kind:'guard',id:1,hp:STATS.guard.hp,owner:1,heading:0,phase:0,weight:0}
function drawFormation(time){
  legions.begin(time)
  legions.queueUnit(guard)
  const visible=[]
  legions.draw(view,(camera,unit,scale,now,east,south)=>{
    assert.equal(unit,guard)
    assert.ok([scale,east,south].every(Number.isFinite))
    visible.push([east,south])
  })
  return visible
}
assert.equal(drawFormation(0).length,25)
assert.deepEqual(ranks('siege'),[{east:0,south:0,row:0,priority:0}])
legions.loss(view,guard,56)
assert.equal(effects.active.length,12)
guard.hp=56
assert.equal(drawFormation(100).length,13)
guard.hp=112
assert.equal(drawFormation(200).length,25)
land.channel=channel
const bridge=channel.crossings[0]
guard.x=bridge.east
guard.z=bridge.south
for(const [east,south] of drawFormation(300)){
  const along=(east-bridge.east)*Math.sin(bridge.angle)+(south-bridge.south)*Math.cos(bridge.angle)
  assert.ok(Math.abs(along)<2.3)
}
effects.reset()
land.river.fill(24)
view.span=120
for(const tier of [0,1,2]){
  view.daylight.tier=tier
  legions.begin(400+tier*100)
  for(let index=0;index<400;index++){
    legions.queueUnit({...guard,slot:index,id:index+1,x:50+index%20*5,z:50+Math.floor(index/20)*5})
  }
  legions.draw(view,()=>{})
  assert.equal(legions.nearCount+legions.midCount,10000)
  assert.equal(legions.flags.count,400)
  assert.equal(legions.rows.count,0)
}
view.span=350
drawFormation(700)
assert.equal(legions.rows.count,5)
assert.equal(legions.midCount,0)
legions.clear()
legions.loss(view,guard,0)
assert.equal(effects.active.length,0)
view.span=50
view.daylight.tier=1
view.locomotion={time:120}
for(const kind of ['heavy','pike','rider','archer','siege']){
  const start={x:96,z:100,kind}
  view.beams=[{start,end:center,from:0,until:160}]
  effects.update(view,0)
  assert.ok(effects.meshes.some(mesh=>mesh.count>0),kind)
  if(kind==='siege'){
    assert.equal(effects.boulders.count,6)
    view.locomotion.time=156
    effects.update(view,32)
    assert.equal(effects.clouds.fluid.count,0)
    assert.ok(!effects.active.some(mark=>mark.style===2))
    view.locomotion.time=183
    effects.update(view,64)
    assert.equal(effects.boulders.count,0)
    assert.ok(effects.active.some(mark=>mark.style===2&&mark.scale>=12))
    assert.ok(effects.active.some(mark=>mark.style===4&&mark.scale>=18))
    assert.equal(effects.clouds.fluid.count,44)
    effects.update(view,96)
    assert.equal(effects.clouds.fluid.bursts.length,1)
    assert.ok(effects.clouds.fluid.mesh.count>44)
    assert.equal(effects.ruins.active.size,0)
    view.locomotion.time=120
  }
  effects.reset()
  assert.equal(effects.active.length,0)
  assert.equal(effects.marks.length,192)
  assert.equal(effects.drops.length,1200)
}
view.beams=[]
const fluid=effects.clouds.fluid
for(const [tier,count] of [28,44,60].entries()){
  const shot={start:{x:75,z:100,kind:'siege'},end:{...center,kind:'hq'},from:0,until:720}
  const impactView={...view,daylight:{tier},locomotion:{time:720}}
  effects.attack(impactView,shot)
  effects.attack(impactView,shot)
  assert.equal(fluid.count,count)
  const impact=effects.active.find(mark=>mark.style===2)
  assert.equal(impact.east,95.4)
  assert.equal(impact.up,12.5)
  assert.equal(impact.south,100)
  assert.equal(effects.ruins.active.size,0)
  effects.reset()
}
for(let hit=0;hit<50;hit++)effects.emit(view,center,true)
effects.update(view,0)
assert.ok(fluid.count>0&&fluid.count<=640)
effects.update(view,80)
assert.ok(fluid.mesh.count>fluid.count)
assert.ok(fluid.mesh.geometry.attributes.bead.array.every(Number.isFinite))
for(let frame=1;frame<40;frame++)effects.update(view,frame*100)
assert.equal(fluid.mesh.count,0)
assert.equal(fluid.count,0)
effects.emit(view,center,true)
effects.reset()
effects.update(view,4100)
assert.equal(fluid.mesh.count,0)
assert.equal(effects.brush.count,0)

const buildingGeometry=new BoxGeometry(6,5,4)
buildingGeometry.computeBoundingBox()
buildingGeometry.setAttribute('assembly',new InstancedBufferAttribute(new Float32Array(20),2))
const houseModel=new InstancedMesh(buildingGeometry,new MeshBasicMaterial(),10)
houseModel.userData.inverseHeight=.2
const battlefield={...view,models:{house:houseModel},influence:{resources:false},draw(){houseModel.count++}}
const house={id:401,owner:1,kind:'house',...center}
effects.emit(battlefield,house)
assert.equal(effects.ruins.active.size,0)
assert.equal(fluid.count,4)
effects.destroy(battlefield,house)
effects.destroy(battlefield,house)
effects.destroy(battlefield,{...house,id:402,x:113})
assert.equal(effects.ruins.active.size,2)
const ruin=effects.ruins.active.get(401)
for(const elapsed of [0,125,150,449,450,900,1450,1550,1849,1850]){
  houseModel.count=0
  effects.ruins.draw(battlefield,4200+elapsed)
  effects.update(battlefield,4200+elapsed)
  assert.equal(houseModel.count,elapsed<450?2:0)
  if(houseModel.count)assert.ok(Math.abs(buildingGeometry.attributes.assembly.getX(0)+1+elapsed*.001)<.001)
  assert.equal(effects.ruins.active.size,elapsed<1850?2:0)
  if(elapsed<1850){
    assert.equal(ruin.pool.visible,elapsed>=100)
    assert.equal(ruin.pool.material.uniforms.age.value,elapsed*.001)
  }
}
assert.equal(ruin.pool.parent,null)
assert.equal(fluid.mesh.count,0)
effects.destroy(battlefield,house)
effects.reset()
assert.equal(effects.ruins.active.size,0)
assert.equal(fluid.count,0)

const wash=new TerritoryWash()
const owners=new Int32Array(128*94)
const colors=new Float32Array(128*94*4)
owners[122]=1
owners[123]=2
owners[125]=-1
owners[127]=1
colors.set([.75,.25,.5,2],123*4)
wash.uniforms.washTime.value=2
wash.expand([123,1,124,1,125,1,128,1,129,1],owners,colors)
assert.equal(wash.old[123*4+3],2)
assert.equal(wash.wet[123*4+1],1)
assert.equal(wash.wet[125*4+3],0)
assert.equal(wash.wet[128*4+1],0)
assert.equal(owners[123],2)
assert.equal(wash.wet[129*4+1],1)
assert.equal(wash.arrival[128*4+1],wash.arrival[129*4])
assert.ok(Math.abs(wash.wet[123*4+3]-1.2)<.0001)
wash.expand([123,0],owners,colors)
assert.equal(wash.wet[123*4+3],0)
assert.ok(wash.arrival[129*4+1]>wash.arrival[128*4])
for(const value of wash.arrival)assert.ok(Number.isFinite(value))
wash.reset()
assert.ok(wash.wet.every(value=>value===0))

const step=new March()
guard.weight=1
step.sample(guard,0)
guard.weight=0
assert.ok(step.sample(guard,50).brake>.5)
assert.ok(step.sample(guard,150).brake<.5)
const spring=new InstancedBufferAttribute(new Float32Array(12),4)
for(let index=0;index<3;index++)gait(spring,index,'guard',(index-1)*Math.PI*.5,1,0,0,0,0)
assert.ok(spring.getZ(0)<0&&spring.getZ(2)>0)
assert.ok(spring.getX(0)>.38&&spring.getX(1)===0&&spring.getY(1)<.9)
assert.ok(rebound(.12)<0&&rebound(.25)>0&&rebound(.56)===0)

const branch=new CanopyMotion()
const trunk=new InstancedMesh(new BoxGeometry(),new MeshBasicMaterial(),1)
const foliageTile={...center,mesh:trunk,slot:0,tree:true,cell:12*128+12,scale:1,height:4}
Object.assign(guard,center,{heading:Math.PI*.5})
legions.begin(5000)
legions.queueUnit(guard)
branch.update([foliageTile],legions,5000,50,effects)
assert.ok(trunk.instanceMatrix.array[4]>.18&&trunk.instanceMatrix.array[5]<.5)
legions.begin(5120)
branch.update([foliageTile],legions,5120,50,effects)
assert.ok(trunk.instanceMatrix.array[5]>1)
branch.update([foliageTile],legions,5700,50,effects)
assert.equal(trunk.instanceMatrix.array[5],1)

trunk.setColorAt(0,new Color('red'))
effects.dissolves.capture(trunk,0,1)
assert.equal(effects.dissolves.count,1)
effects.dissolves.update(.6,true)
assert.equal(effects.dissolves.count,0)
view.span=770
view.overview=true
for(let repeat=0;repeat<24;repeat++)effects.emit(view,guard)
effects.update(view,5800)
assert.equal(effects.clouds.mesh.count,1)
assert.equal(effects.shake,-Infinity)
effects.reset()
assert.equal(effects.clouds.spots.size,0)
view.overview=false
view.span=48
effects.update(view,6000)
effects.emit(view,guard,true)
assert.equal(effects.shake,6000)
assert.equal(effects.collapseShake,true)
assert.ok(effects.active.some(mark=>mark.style===4))
effects.update(view,6110)
effects.emit(view,guard,true)
assert.equal(effects.shake,6000)
effects.reset()
assert.equal(effects.reactions.has(guard),false)
console.log('渲染测试通过 · 昼夜插值、风车转轴、落墨建造、单车投石、万人军阵、河床、树冠、建筑冲击与领土浸染')
