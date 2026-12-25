import {columns} from '../land.js'
import {terrain} from '../atlas.js'
import {Chart,drawIslands} from './chart.js'

export class Minimap {
  constructor(canvas,scene){
    this.scene=scene
    this.chart=new Chart(scene)
    this.canvas=canvas
    this.context=canvas.getContext('2d')
    this.layer=document.createElement('canvas')
    this.layer.width=canvas.width
    this.layer.height=canvas.height
    const locate=event=>{
      const bounds=canvas.getBoundingClientRect()
      scene.center.x=(event.clientX-bounds.left)*1024/bounds.width
      scene.center.z=(event.clientY-bounds.top)*752/bounds.height
      scene.wide=false
      scene.bound()
    }
    canvas.onpointerdown=event=>{
      canvas.setPointerCapture(event.pointerId)
      locate(event)
    }
    canvas.onpointermove=event=>{if(canvas.hasPointerCapture(event.pointerId))locate(event)}
  }
  update(players){
    const {owners}=this.scene.influence
    const context=this.layer.getContext('2d')
    context.fillStyle='#102528'
    context.fillRect(0,0,this.layer.width,this.layer.height)
    for(let key=0;key<terrain.length;key++){
      if(terrain[key]==='sea')continue
      const owner=owners[key]
      const east=key%columns*4,south=Math.floor(key/columns)*4
      context.fillStyle=owner?players[Math.abs(owner)][7]:'#535e60'
      context.fillRect(east,south,4,4)
      if(!owner)continue
      context.fillStyle='#101b21'
      if(owner<0)context.fillRect(east,south,4,2)
      if(Math.abs(owner)!==Math.abs(owners[key-1]))context.fillRect(east,south,1,4)
      if(Math.abs(owner)!==Math.abs(owners[key-columns]))context.fillRect(east,south,4,1)
    }
    drawIslands(context)
  }
  draw(){
    const {scene,context,canvas}=this
    const hidden=scene.overview||!scene.influence.visible||scene.wide
    this.chart.draw(hidden)
    if(canvas.hidden!==hidden)canvas.hidden=hidden
    if(hidden)return
    context.drawImage(this.layer,0,0)
    if(scene.disaster){
      const {x,z}=scene.disaster
      context.beginPath()
      context.arc(x*canvas.width/1024,z*canvas.height/752,14,0,Math.PI*2)
      context.lineWidth=7
      context.strokeStyle='#9b311d'
      context.stroke()
      context.lineWidth=3
      context.strokeStyle='#ffe5a1'
      context.stroke()
    }
    for(const beast of scene.beasts){
      const east=beast.x*canvas.width/1024,south=beast.z*canvas.height/752
      context.beginPath()
      context.moveTo(east,south-11)
      context.lineTo(east+9,south)
      context.lineTo(east,south+11)
      context.lineTo(east-9,south)
      context.closePath()
      context.fillStyle='#ab381e'
      context.fill()
      context.lineWidth=3
      context.strokeStyle='#ffe6a3'
      context.stroke()
    }
    for(const point of scene.front?.points??[]){
      context.beginPath()
      context.arc(point.x*canvas.width/1024,point.z*canvas.height/752,7,0,Math.PI*2)
      context.fillStyle=point.contested?'#ff765b':'#ffe093'
      context.fill()
      context.strokeStyle='#361a0d'
      context.lineWidth=2
      context.stroke()
    }
    context.save()
    context.beginPath()
    for(const {point} of scene.footprint)context.lineTo(point.x*canvas.width/1024,point.z*canvas.height/752)
    context.closePath()
    context.lineWidth=7
    context.strokeStyle='#081319'
    context.stroke()
    context.lineWidth=3.5
    context.strokeStyle='#fff9db'
    context.stroke()
    context.restore()
    context.drawImage(this.chart.inset,434,278,76,95)
  }
}
