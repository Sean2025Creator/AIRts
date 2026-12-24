import {STEP} from '../common.js'

const names={ally:'结盟',merge:'合并',break:'解盟',independent:'独立',defect:'叛变',restore:'复国',follow:'响应起兵'}
function line(parent,tag,label){
  const item=document.createElement(tag)
  item.textContent=label
  parent.append(item)
  return item
}
export function bindCourt(ui,send){
  const panel=ui('court'),list=ui('countries'),tools=ui('orders')
  let interval,previous
  ui('nations').onclick=()=>{
    ui('courtResult').textContent=''
    previous=null
    panel.showModal()
    send('court')
    interval=setInterval(()=>send('court'),2000)
  }
  ui('courtClose').onclick=()=>panel.close()
  panel.onclose=()=>clearInterval(interval)
  return ({nations,own,events,tick,era,result})=>{
    if(!panel.open)return
    if(result)ui('courtResult').textContent=result
    const seconds=until=>Math.max(0,Math.ceil((until-tick)*STEP/1000))
    const home=nations.find(nation=>nation.id===own?.nation)
    const self=home?.seats.find(seat=>seat.id===own.id)
    const cooldown=seconds(Math.max(own?.loyalUntil??0,own?.shield??0))
    const version=JSON.stringify([era,nations,own,events,cooldown,nations.some(nation=>nation.allies.length)?tick:0,nations.flatMap(nation=>nation.seats.filter(seat=>seat.bid).map(seat=>seconds(seat.bid.at)))])
    if(previous===version)return
    previous=version
    const act=(parent,label,action,target=0,disabled=false)=>{
      const button=line(parent,'button',label)
      button.disabled=disabled
      button.onclick=()=>{
        if(action==='surrender'&&!confirm('将放弃全部残部。若本国没有安全据点，需要等待或在亡国后投奔他国。'))return
        if(action==='merge'&&!confirm('两国多数同意后会永久合并，合并后沿用人数较多一方的国名，同人数时沿用先建立的国名。确认投票？'))return
        send('politics',{id:own.id,era,action,target})
      }
    }
    const label=id=>nations.find(nation=>nation.id===id)?.name??'旧国'
    ui('courtEra').textContent='第 '+era+' 纪元　'+nations.length+' 国并立'
    list.replaceChildren()
    tools.replaceChildren()
    if(!nations.length)line(list,'p','天下未定，等待第一位诸侯起兵。')
    if(own){
      act(tools,own.auto?'AI 外交已开':'AI 外交已关','auto')
      if(own.exile)act(tools,'放弃残部重生','surrender')
      if(self){
        if(self.bid||self.vote)act(tools,'撤回公告和提案','cancel')
        if(self.support)act(tools,'撤回拥立','support')
        if(cooldown)line(tools,'small','保护或效忠还剩 '+cooldown+' 秒')
        if(home.seats.length>1){
          act(tools,'独立建国','independent',0,!own.ready||cooldown>0||!!self.bid)
          for(const former of own.former)act(tools,'复兴'+former.name,'restore',former.id,!own.ready||cooldown>0||!!self.bid)
        }
      }else line(tools,'small',!own.entered?'正在候补':home?'等待本国安全重生点':'故国已亡，可以选择投奔')
    }
    for(const nation of nations.slice().sort((left,right)=>Number(right===home)-Number(left===home))){
      const card=line(list,'article','')
      card.style.setProperty('--nation',nation.color)
      const allied=home?.allies.includes(nation.id)
      const title=nation.name+'国'+(nation===home?' · 本国':allied?' · 盟国':'')
      line(card,'h3',title)
      line(card,'div',nation.seats.length+' 位诸侯　'+nation.land+' 格连通领土　'+nation.safe+' / '+nation.cores+' 座据点安全')
      if(nation.allies.length)line(card,'small','盟国　'+nation.allies.map(id=>label(id)+'（余 '+seconds(nation.treaties[id])+' 秒）').join('、'))
      for(const seat of nation.seats){
        const votes=nation.seats.filter(other=>other.support===seat.id).length
        const row=line(card,'div','')
        row.className='courtRow'
        const info=[seat.name+(seat===self?'（我）':''),nation.king===seat.id?'君主':votes?'获拥立 '+votes+' 票':'']
        if(seat.bid)info.push(names[seat.bid.action]+' '+seconds(seat.bid.at)+' 秒')
        if(seat.vote)info.push('提议与'+label(seat.vote.target)+names[seat.vote.action])
        line(row,'span',info.filter(Boolean).join(' · '))
        if(self&&nation===home){
          if(self.support!==seat.id)act(row,seat===self?'称王':'拥立','support',seat.id,seat===self&&!own.ready)
          if(seat!==self&&['restore','independent'].includes(seat.bid?.action))act(row,'一同起兵','follow',seat.id,!!self.bid||cooldown>0)
        }
      }
      if(self&&nation!==home){
        const row=line(card,'div','')
        row.className='courtRow'
        act(row,allied?'提议解盟':'提议结盟',allied?'break':'ally',nation.id,!allied&&nation.blocked.includes('ally'))
        act(row,'提议合并','merge',nation.id,nation.blocked.includes('merge'))
        act(row,'叛变投奔','defect',nation.id,!!self.bid||!!cooldown||own.exile||nation.blocked.includes('defect'))
        if(nation.blocked.length)line(card,'small','须保留敌对国家，部分外交操作已禁用。')
      }
      if(!home&&own?.entered&&own.eliminated){
        const found=nations.length===1
        act(card,found?'另立新国':'投奔'+nation.name,'join',nation.id,!found&&!nation.safe)
      }
    }
    const log=ui('annals')
    log.replaceChildren()
    for(const event of events)line(log,'li',Math.floor(event.at*STEP/60000)+' 分　'+event.message)
  }
}
