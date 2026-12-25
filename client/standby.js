export const taiwan={x:806,z:566}

export function standbySeats(players,previous=new Map()){
  const waiting=new Set(players.filter(player=>player[6]).map(player=>player[0]))
  const seats=new Map()
  if(!waiting.size)return seats
  const order=new Set([...previous.keys()].filter(owner=>waiting.has(owner)))
  for(const owner of waiting)order.add(owner)
  const columns=Math.max(3,Math.ceil(Math.sqrt(order.size*.6)))
  const rows=Math.max(5,Math.ceil(order.size/columns))
  const scale=3/columns
  const spots=[]
  for(let row=0;row<rows;row++){
    const south=26*((row+.5)/rows-.5)
    for(let column=0;column<columns;column++){
      const east=16*((column+.5)/columns-.5)
      spots.push({x:taiwan.x+east-south*.35,z:taiwan.z+south,scale,distance:east**2+south**2})
    }
  }
  spots.sort((first,last)=>first.distance-last.distance)
  for(const owner of order)seats.set(owner,{...spots[seats.size],owner})
  return seats
}

export function drawStandby(scene){
  if(!scene.standby.size||scene.span>180)return
  const {min,max}=scene.viewBox
  if(taiwan.x<min.x-20||taiwan.x>max.x+20||taiwan.z<min.z-32||taiwan.z>max.z+20)return
  const focus=scene.span<42&&scene.standby.get(scene.campFocus?.id)
  for(const seat of scene.standby.values()){
    const {x:east,z:south,scale,owner}=seat
    scene.draw('pennant',east-.9*scale,south-.3*scale,scale,owner)
    scene.draw('seated',east+.55*scale,south+.35*scale,1.22*scale,owner,0,-.2)
    if(scene.span>80||focus)continue
    const badge=scene.emblems.get(owner)
    badge.position.set(east,scene.land.height(east,south)+4.6*scale,south)
    badge.userData.anchor=seat
    badge.visible=true
  }
  if(focus){
    const banner=scene.banners.get(focus.owner)
    const width=Math.min(124,innerWidth*.32)/scene.focalPixels
    banner.position.set(focus.x-.9*focus.scale,scene.land.height(focus.x,focus.z)+4.2*focus.scale,focus.z)
    banner.scale.set(width,width/4.4,1)
    banner.visible=true
  }else if(scene.span<=80)scene.layoutEmblems(18)
}
