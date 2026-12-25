const element=id=>document.getElementById(id)
const slot=location.pathname

function openDatabase(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('airts-offline-main-v4',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('matches')
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>resolve(request.result)
    request.onblocked=()=>reject(Error('存档暂时不可用'))
  })
}
function load(database){
  return new Promise((resolve,reject)=>{
    const request=database.transaction('matches').objectStore('matches').get(slot)
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}

export function startOffline(applyFrame,receive,notice){
  const url=URL.createObjectURL(new Blob([OFFLINE_WORKER],{type:'text/javascript'}))
  const worker=new Worker(url)
  URL.revokeObjectURL(url)
  const pause=element('pause'),restart=element('restart'),state=element('saveState')
  let database,loaded=false
  const send=(type,payload={})=>{
    worker.postMessage({type,...payload})
    return true
  }
  function unavailable(){
    database=null
    state.textContent='存档不可用'
    state.title='当前浏览器限制了本地存储。关闭后进度可能丢失。'
  }
  function save(data){
    if(!database)return
    try{
      const transaction=database.transaction('matches','readwrite')
      transaction.objectStore('matches').put(data,slot)
      transaction.oncomplete=()=>{
        state.textContent='已存档'
        state.title='最近保存于 '+new Date().toLocaleTimeString('zh-CN')
      }
      transaction.onabort=unavailable
    }catch{unavailable()}
  }
  function fail(message){
    pause.disabled=restart.disabled=true
    notice('离线战场暂停 · '+message,true)
    worker.terminate()
  }
  worker.onerror=event=>fail(event.message||'无法加载模拟程序')
  worker.onmessage=({data})=>{
    if(data.type==='frame'){
      pause.disabled=restart.disabled=data.needsStrategy
      pause.textContent=data.needsStrategy?'待上传策略':data.paused?'继续':'暂停'
      pause.setAttribute('aria-pressed',String(data.paused))
      document.body.dataset.tick=data.tick
      try{
        applyFrame(data)
        if(data.full&&data.needsStrategy)element('edit').click()
        send('ready')
      }catch(error){
        fail(error.message)
        console.error(error)
      }
    }else if(data.type==='save')save(data.data)
    else if(data.type==='badSave'){
      if(confirm('无法读取存档，是否重置并开始新战局？取消可保留原存档。'))send('init',{warmup:true})
      else fail('保留了原存档')
    }else receive(data)
  }
  pause.onclick=()=>send('pause')
  restart.onclick=()=>{
    if(confirm('确定重新开局？将保留当前策略、出生地偏好和历史战绩，替换本局进度。'))send('restart')
  }
  document.addEventListener('visibilitychange',()=>{
    if(loaded&&document.hidden)send('save')
  })
  async function init(){
    let data
    try{
      database=await openDatabase()
      data=await load(database)
    }catch{unavailable()}
    loaded=true
    send('init',{data,warmup:true})
  }
  init()
  return send
}
