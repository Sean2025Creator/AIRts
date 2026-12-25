import {flagColor,STEP,BOUNTIES} from '../common.js'

export function eraClock({era,start,tick,leader,victory,leaderName,players}){
  const seconds=Math.ceil(Math.max(0,leader?victory-tick:tick-start)*STEP/1000)
  const label=leader?leaderName+'统一':players+' 方'
  return '第 '+era+' 纪元 · '+label+' '+String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')
}

function duration(ticks){
  const seconds=Math.ceil(Math.max(0,ticks)*STEP/1000)
  const hours=Math.floor(seconds/3600)
  const minutes=Math.floor(seconds/60)%60
  return (hours?hours+'时':'')+(minutes?minutes+'分':'')+seconds%60+'秒'
}

export function bindRanks(ui,send){
  const panel=ui('career')
  const tabs=Array.from(ui('rankTabs').children)
  let view='all',data,interval
  function row(parent,values,header=false){
    const line=parent.insertRow()
    for(const value of values){
      const cell=document.createElement(header?'th':'td')
      cell.textContent=typeof value==='number'?value.toLocaleString():value
      line.append(cell)
    }
    return line
  }
  function render(){
    if(!data)return
    const {overall,current,results,history,own}=data
    const header=ui('rankHead'),body=ui('rankBody')
    header.replaceChildren()
    body.replaceChildren()
    let summary,hint,empty='暂无参战记录'
    if(view==='results'){
      summary='历届战果 · 最近 50 局'
      row(header,['纪元','胜者','结局','用时','总分','连通','峰值','击杀','策略'],true)
      for(const result of results){
        row(body,[result.era,result.winner??'—',result.reason??(result.winner?'一统天下':'限时结束'),
        duration(result.duration),result.score??'—',result.linked??'—',result.peak||'—',result.kills??'—',result.version?'v'+result.version:'—'])
        if(!result.events)continue
        const cell=body.insertRow().insertCell()
        cell.colSpan=9
        cell.className='annal'
        const details=document.createElement('details'),summary=document.createElement('summary')
        summary.textContent='纪元大事记 · '+Object.entries(result.honors).map(([title,name])=>title+' '+name).join('　')
        details.append(summary)
        for(const event of result.events.slice().reverse()){
          const item=document.createElement('p')
          item.textContent=duration(event.at)+'　'+event.message
          details.append(item)
        }
        cell.append(details)
      }
      hint='至少两方参战后，最后一方独存 60 秒即统一。所有势力同时覆灭则无人获胜。'
      empty='首个纪元尚未结束'
    }else if(view==='history'){
      summary='我的历代战绩 · 最近 30 代'
      row(header,['世代','结局','纪元','存续','峰值','击杀','策略'],true)
      for(const life of history)row(body,[life.life,life.reason,life.era,duration(life.duration),life.peak,life.kills,'v'+life.version])
      hint='淘汰、离线退场或纪元结束时记录。本局淘汰后下局再战。'
      empty=own?'尚无结束的世代':'加入战局后可查看个人记录'
    }else{
      const all=view==='all'
      const byId=new Map(overall.map(entry=>[entry.id,entry]))
      const entries=all?overall:current.map(id=>byId.get(id))
      const rank=entries.findIndex(entry=>entry.id===own)+1
      summary=entries.length+' 方参战'+(own?(rank?'　我的排名 · 第 '+rank+' 名':'　等待参战'):'')
      row(header,all?['排名','玩家','胜场','局数','峰值和','最高','击杀']:['排名','玩家','状态','总分','击杀','淘汰','赏金','据点','连通','峰值'],true)
      entries.forEach((entry,index)=>{
        const line=row(body,[index+1,entry.name+(entry.id===own?' · 我':''),
          ...(all?[entry.wins,entry.games,entry.total,entry.best,entry.allKills]:[entry.status,entry.score,entry.kills,entry.conquests,entry.bounty,entry.points,entry.linked,entry.peak])])
        line.classList.toggle('mine',entry.id===own)
        line.classList.toggle('medal',index<3)
        const flag=document.createElement('i')
        flag.style.background=flagColor(entry.flag)
        flag.title=entry.flag
        line.cells[1].prepend(flag)
        if(entry.bot){
          const badge=document.createElement('small')
          badge.className='aiLabel'
          badge.textContent='AI'
          line.cells[1].append(badge)
        }
      })
      hint=all?'按胜场、历局连通领土峰值之和、总击杀依次排名。含本局。':
        '每次击杀 +'+BOUNTIES.kill.points+' 分，淘汰一方 +'+BOUNTIES.conquest.points+' 分，再加连通格数与据点积分。赏金为本局实际入库的钱。'
    }
    ui('rankSummary').textContent=summary
    ui('rankHint').textContent=hint
    ui('rankEmpty').hidden=!!body.rows.length
    ui('rankEmpty').textContent=empty
  }
  for(const tab of tabs)tab.onclick=()=>{
    view=tab.dataset.view
    for(const other of tabs)other.setAttribute('aria-pressed',String(tab===other))
    ui('rankScroll').scrollTo(0,0)
    render()
  }
  ui('ranks').onclick=()=>{
    panel.showModal()
    send('standings')
    interval=setInterval(()=>send('standings'),4000)
  }
  ui('rankClose').onclick=()=>panel.close()
  panel.onclose=()=>clearInterval(interval)
  return {
    receive(message){data=message;render()},
    update(stats){
      const {era}=stats
      ui('eraClock').textContent=eraClock(stats)
      if(panel.open&&data&&era!==data.era)send('standings')
    }
  }
}
