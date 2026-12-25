import {flagColor,STEP,BOUNTIES} from '../common.js'

export function endingSoon({tick,deadline,leader}){
  return !!leader||deadline-tick<=60000/STEP
}

export function eraClock(stats){
  const {era,start,tick,leader,victory,leaderName,players,deadline}=stats
  const unifying=leader&&victory<=deadline
  const countdown=endingSoon(stats)
  const ticks=unifying?victory-tick:countdown?deadline-tick:tick-start
  const seconds=Math.ceil(Math.max(0,ticks)*STEP/1000)
  const label=unifying?leaderName+'统一':players+' 方'+(countdown?' · 休战倒计时':'')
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
      row(header,['纪元','终局势力','结局','用时','总分','连通','峰值','击杀','策略'],true)
      for(const result of results){
        const sides=result.survivors??[result]
        for(const [index,team] of sides.entries()){
          const name=team.name??result.winner??'—'
          const stats=[team.score??'—',team.linked??'—',team.peak??'—',team.kills??'—',team.version?'v'+team.version:'—']
          if(index===0){
            const line=row(body,[result.era,name,result.reason??(result.winner?'一统天下':'限时结束'),duration(result.duration),...stats])
            for(const column of [0,2,3])line.cells[column].rowSpan=sides.length
          }else row(body,[name,...stats]).className='survivor'
        }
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
      hint='至少两方参战后，独存满 60 秒即统一。满 30 分钟仍未统一则休战，列出所有存活势力，均不计胜场。'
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
      const rank=all?byId.get(own)?.rank:entries.findIndex(entry=>entry.id===own)+1
      summary=entries.length+' 方参战'+(own?(rank?'　我的排名 · 第 '+rank+' 名':'　等待参战'):'')
      row(header,all?['排名','玩家','统一次数','局数','峰值和','最高','击杀']:['排名','玩家','状态','总分','击杀','淘汰','赏金','据点','连通','峰值'],true)
      entries.forEach((entry,index)=>{
        const position=all?entry.rank:index+1
        const line=row(body,[position,entry.name+(entry.id===own?' · 我':''),
          ...(all?[entry.wins,entry.games,entry.total,entry.best,entry.allKills]:[entry.status,entry.score,entry.kills,entry.conquests,entry.bounty,entry.points,entry.linked,entry.peak])])
        line.classList.toggle('mine',entry.id===own)
        line.classList.toggle('medal',position<=3)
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
      hint=all?'只按一统天下的次数排名，次数相同则并列。局数、领土和击杀含本局，仅供参考。':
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
