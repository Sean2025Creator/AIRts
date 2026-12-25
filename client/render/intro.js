import calligraphy from './calligraphy.webp'

function paperField(width,height){
  const paper=document.createElement('canvas')
  paper.width=width
  paper.height=height
  const context=paper.getContext('2d')
  const grain=document.createElement('canvas')
  for(const [size,weight] of [[12,1],[25,.45],[54,.34],[122,.22],[width,.14]]){
    grain.width=size
    grain.height=Math.round(size*height/width)
    const source=grain.getContext('2d')
    const noise=source.createImageData(grain.width,grain.height)
    for(let index=0;index<noise.data.length;index+=4){
      noise.data[index]=Math.random()*256
      noise.data[index+3]=255
    }
    source.putImageData(noise,0,0)
    context.globalAlpha=weight
    context.drawImage(grain,0,0,width,height)
  }
  return {paper,context,field:context.getImageData(0,0,width,height)}
}

export function prepareIntro(logo){
  logo.src=calligraphy
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return null
  const ready=logo.decode().then(()=>true,()=>false)
  return async function play(){
    if(!await ready)return
    const canvas=document.createElement('canvas')
    canvas.id='ink-intro'
    canvas.setAttribute('aria-hidden','true')
    canvas.width=logo.naturalWidth
    canvas.height=logo.naturalHeight
    canvas.style.cssText='position:fixed;inset:55.4% auto auto 50%;transform:translate(-50%,-50%);width:min(52.7vw,149.8vh);height:auto;pointer-events:none;z-index:20'
    const paint=canvas.getContext('2d')
    if(!paint)return
    const {paper,context,field}=paperField(492,147)
    let start,held=false,finish
    const finished=new Promise(resolve=>{finish=resolve})
    function animate(time){
      start??=time
      const elapsed=time-start
      if(elapsed>=1300){
        canvas.remove()
        finish()
        return
      }
      const holding=elapsed>=300&&elapsed<800
      if(!holding||!held){
        paint.globalCompositeOperation='copy'
        paint.drawImage(logo,0,0)
        if(!holding){
          const enter=elapsed<300
          const progress=enter?elapsed/300:(1300-elapsed)/500
          const softness=enter?.18:.56
          const front=progress*(.58+softness)-.29
          for(let index=0;index<field.data.length;index+=4){
            const noise=Math.max(-.29,Math.min(.29,(field.data[index]/255-.5)*(enter?1:-1)))
            const amount=Math.min(1,Math.max(0,(front-noise)/softness))
            field.data[index+3]=255*amount*amount*(3-2*amount)
          }
          context.putImageData(field,0,0)
          paint.globalCompositeOperation='destination-in'
          paint.drawImage(paper,0,0,canvas.width,canvas.height)
        }
        held=holding
      }
      requestAnimationFrame(animate)
    }
    document.body.append(canvas)
    requestAnimationFrame(animate)
    return finished
  }
}
