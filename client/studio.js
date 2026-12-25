import {STRATEGY_MAX_BYTES} from '../common.js'
import {strategyPrompt} from './prompt.js'

export async function readStrategy(file){
  if(!/\.json$/i.test(file.name))throw Error('请选择 .json 规则文件')
  if(!file.size||file.size>STRATEGY_MAX_BYTES)throw Error('请选择非空的 JSON 文件，最大 16 KiB')
  let code
  try{code=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())}
  catch{throw Error('请将 .json 文件保存为 UTF-8 编码')}
  try{JSON.parse(code)}catch{throw Error('请上传有效的 JSON 文件，去掉 Markdown 代码围栏和注释')}
  return {kind:'rules',code}
}

export function bindStudio(ui,send,notice){
  const panel=ui('studio'),picker=ui('file'),drop=ui('chooseFile'),feedback=ui('feedback')
  const emptyName=ui('fileName').textContent,limits=ui('fileSize').textContent
  let owner,selected,candidate,busy=false,canUndo=false

  async function copy(button,preference){
    const prompt=strategyPrompt(preference)
    try{
      await navigator.clipboard.writeText(prompt)
      button.textContent='已复制，去和 AI 聊聊打法'
      clearTimeout(button.resetTimer)
      button.resetTimer=setTimeout(()=>button.textContent='复制 AI 提示词',2600)
    }catch{
      const text=ui('promptText')
      text.value=prompt
      ui('copyHelp').showModal()
      text.focus()
      text.select()
    }
  }
  ui('guideCopy').onclick=event=>copy(event.currentTarget,'')
  ui('joinCopy').onclick=event=>copy(event.currentTarget,'')
  ui('copyPrompt').onclick=event=>copy(event.currentTarget,ui('request').value.trim())
  ui('closeCopyHelp').onclick=()=>ui('copyHelp').close()
  ui('edit').onclick=()=>{if(owner)panel.hidden=false}
  ui('close').onclick=()=>panel.hidden=true

  function controls(){
    drop.disabled=busy
    ui('try').disabled=ui('publish').disabled=busy||!candidate
    ui('undo').disabled=busy||!canUndo
  }
  function clearFile(){
    selected=candidate=null
    picker.value=''
    drop.classList.remove('ready','dragging')
    ui('fileName').textContent=emptyName
    ui('fileSize').textContent=limits
    feedback.textContent=''
    controls()
  }
  async function choose(files){
    if(!owner||busy||!files.length)return
    const file=files[0]
    const count=files.length
    clearFile()
    if(count!==1){feedback.textContent='请一次选择一个策略文件';return}
    selected=file
    feedback.textContent='正在读取文件…'
    try{
      const program=await readStrategy(file)
      if(selected!==file)return
      candidate=program
      drop.classList.add('ready')
      ui('fileName').textContent=file.name
      ui('fileSize').textContent=(file.size<1024?file.size+' B':(file.size/1024).toFixed(1)+' KiB')+' · 点击更换文件'
      feedback.textContent=''
      controls()
    }catch(error){
      if(selected===file)feedback.textContent=error.message
    }
  }
  drop.onclick=()=>picker.click()
  picker.onchange=()=>choose(picker.files)
  drop.ondragover=event=>{event.preventDefault();if(!busy)drop.classList.add('dragging')}
  drop.ondragleave=()=>drop.classList.remove('dragging')
  drop.ondrop=event=>{
    event.preventDefault()
    drop.classList.remove('dragging')
    choose(event.dataTransfer.files)
  }

  function submit(type){
    if(!owner||busy||(type==='undo'?!canUndo:!candidate))return
    if(!send(type,{id:owner,...(type==='undo'?{}:candidate)})){
      feedback.textContent='正在重连战场，请稍后重试'
      return
    }
    busy=true
    controls()
    feedback.textContent=type==='undo'?'正在回滚…':'正在验证策略…'
  }
  ui('try').onclick=()=>submit('preview')
  ui('publish').onclick=()=>submit('publish')
  ui('undo').onclick=()=>submit('undo')

  return {
    setOwner(id){
      if(owner===id)return
      owner=id
      busy=canUndo=false
      ui('edit').hidden=!owner
      panel.hidden=true
      ui('request').value=''
      ui('current').textContent=''
      clearFile()
    },
    update(team,entryClosed){
      if(team.id!==owner)return
      canUndo=team.undo
      controls()
      const state=team.waiting!=null?(entryClosed?'下局生效':'候补中'):team.eliminated?'已淘汰，下局生效':'运行中'
      ui('current').textContent=team.kind?state+' · JSON 规则 · v'+team.version:'尚未发布策略'
    },
    feedback(message){
      busy=false
      if(message.published){
        clearFile()
        panel.hidden=true
      }else{
        feedback.textContent=message.text
        controls()
      }
      if(panel.hidden)notice(message.text)
    }
  }
}
