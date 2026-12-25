const updates=[
  {
    id:'2026-12-25.beast',
    date:'2026-12-25',
    title:'战争巨兽 · 撼岳兽机制',
    changes:[
      ['山海异动后开放','开战约 5 分钟后，全场随机触发山海异动。每个势力每局最多培养 1 头撼岳兽。'],
      ['供养与觉醒','每 5 秒消耗 12 粮、3 铁、16 钱。累计 120 期达到 70% 成熟，累计 156 期完全觉醒并出战。'],
      ['自动策略','在计划中加入 `"beast":"auto"` 自动供养，使用 `"beast":"raise"` 只培养到完全觉醒。省略字段会暂停供养。'],
      ['国难觉醒','成熟度达到 70% 后，若最后一座中心遭到重创，撼岳兽可以提前觉醒，替城承伤后力竭。完全体没有寿命限制。'],
      ['迎战方式','长枪兵和弩兵对撼岳兽造成 3 倍伤害，投石车直击造成 4 倍伤害。点击「撼岳兽」按钮或全图「兽」印定位。']
    ]
  },
  {
    id:'2026-12-25.disasters',
    date:'2026-12-25',
    title:'地震与流星',
    changes:[
      ['提前 8 秒预警','开战约两分钟后首次出现天灾，此后每隔 2 至 3 分钟随机出现一次。点击预警上的「定位」查看落点。'],
      ['轻微损伤','地震最多波及 5 座建筑，每座最多损失 3% 耐久。流星最多波及 2 座，每座最多损失 6%。工程兵可维修。'],
      ['保住根基','天灾不会把耐久降到一半以下。人员、大本营、城镇中心、工地和保护期内的势力都安全。']
    ]
  },
  {
    id:'2026-12-25.6',
    date:'2026-12-25',
    title:'灭国吞并 · 撼岳出山',
    changes:[
      ['破城者独得疆土','多方围攻时，摧毁敌方最后一座已完工大本营或城镇中心并存活的一方，独得败方剩余领土。水墨从破城处和交界处铺开，约 3 秒完成易帜。'],
      ['就地设营','破城处自动设立行营，提供当地补给。行营不能替代大本营或城镇中心，失去最后一座中心仍会被淘汰。'],
      ['战后休整','哨站、要塞和行营立即归顺。民用设施休整 30 秒，采集仍需工人到岗。其他军用设施可派工程兵接管。'],
      ['战争巨兽 · 撼岳兽','开战满 5 分钟后的 30 秒内，全场随机触发「山海异动」。每国每局可培养一头撼岳兽，每 5 秒消耗 12 粮、3 铁、16 钱。'],
      ['最早 15 分钟救城，18 分钟完全觉醒','自动模式下，供养进度达到 70% 后，若最后一座中心在近 8 秒内受袭且耐久不超过一半，巨兽会提前觉醒，替城承伤后力竭而亡。完全体没有寿命限制。'],
      ['如何供养与迎战','旧策略需在计划中加入 "beast":"auto" 开启自动供养，改用 "beast":"raise" 可等到完全觉醒。点击全图「兽」印追踪巨兽。长枪兵、弩兵对它造成 3 倍伤害，投石车直击造成 4 倍伤害。']
    ]
  },
  {
    id:'2026-12-25.entry',
    date:'2026-12-25',
    title:'选址起兵 · 候补待命',
    changes:[
      ['出生地选点','加入战局时点击「选点」，在陆地上标记起兵位置。系统优先在标记周围 4 格内寻找安全地点。修改偏好从下次入场生效。'],
      ['开战 5 分钟后加入下局','本局停止补位后，新报名和仍在候补的玩家下局优先入场。已参战的玩家仍可断线重连。'],
      ['台湾岛待命','候补或被淘汰后，点「我的营位」找到自己的旗帜。等待期间可以观战、修改策略，下局自动参战。']
    ]
  },
  {
    id:'2026-12-25.bounties',
    date:'2026-12-25',
    title:'击杀领赏 · 乘胜攻城',
    changes:[
      ['击杀赏金','每击杀一个敌方单位，获得 40 钱、20 木、8 铁和 5 分。阵亡地点半径 16 内存活的己方战斗单位各回复 20 点生命。'],
      ['攻城时机','击杀后的 20 秒内，己方部队对建筑的直接伤害提高 150%。再次击杀会刷新倒计时。'],
      ['灭国重赏','摧毁敌方最后一座已完工的补给中心，另得 400 钱、200 木、80 铁、200 粮、80 石和 150 分。物资受库存上限限制。']
    ]
  },
  {
    id:'2026-12-25.supplies',
    date:'2026-12-25',
    title:'争夺粮仓 · 军令齐发',
    changes:[
      ['东西两仓','保护期结束后，派战斗单位在粮仓半径 18 内独占 10 秒。守住一仓，每 5 秒可得 18 粮、6 铁和 1 分。争夺时暂停收益，撤空即失守。'],
      ['军需发放','至少两方参战后，军需从开战第 30 秒起每分钟发放一次。各方领取相同物资，军令全场生效 35 秒。点军需按钮查看详情。'],
      ['把握军令','募兵令让非工人单位的训练进度翻倍，神行令加快远行，攻城令让部队对建筑的直接伤害达到 3 倍。']
    ]
  },
  {
    id:'2026-12-25.land',
    date:'2026-12-25',
    title:'资源轮采 · 守住补给线',
    changes:[
      ['识别枯竭地块','点「资源」查看地块产能。同类地块颜色越暗，剩余产能越低。标有 × 的地块已经枯竭。'],
      ['轮换采集','地块每累计采集 75 秒，产能降低 25 个百分点，累计 5 分钟耗尽。停采满一个完整结算分钟，可恢复 12 次采集量。拆建或易主不会重置产能。'],
      ['留意斜纹','领土上的斜纹表示断供。断供区停止生产、税收和训练。设施连续断供 20 秒后，敌方工程兵可前来接管。']
    ]
  },
  {
    id:'2026-12-25.2',
    date:'2026-12-25',
    title:'三分天下 · 每局限时 30 分钟',
    changes:[
      ['鸣金休战','最后一分钟，战场显示倒计时。满 30 分钟仍未统一，各方休战，自动开启下一纪元。'],
      ['山河归属','两方存续为「二分天下」，三方为「三分天下」，四方及以上为「群雄割据」。在「排行榜 → 历届纪元」可查看各方战绩。'],
      ['统一胜场','至少两方参战后，最后一方须在时限内独存满 60 秒才算统一。独存不足 60 秒为「霸业未竟」。休战不计胜场，积分只影响排名。']
    ]
  },
  {
    id:'2026-12-25.1',
    date:'2026-12-25',
    title:'策略与排行榜更新',
    changes:[
      ['跨局总榜','只按一统天下的次数排名，次数相同的势力并列。局数、领土和击杀仍可查看。'],
      ['建筑遇袭可回防','策略可以判断最近 8 秒内哪些建筑遭到攻击，派兵增援，或让工程兵赶去维修。'],
      ['分兵与调度','最多可编排 12 支分队，分别驻守、突袭或接管建筑。旧策略仍可使用，默认机器人打法不变。'],
      ['战场界面','点击左下角的标题即可收起或展开面板。浏览器会记住你的选择。']
    ]
  }
]

function read(key){
  try{return localStorage.getItem(key)}catch{return null}
}

function save(key,value){
  try{localStorage.setItem(key,value)}catch{}
}

export function bindPanels(ui,scene){
  for(const id of ['guideToggle','reportToggle','telemetry']){
    const button=ui(id)
    const key='airts.panel.'+id
    const expand=visible=>button.setAttribute('aria-expanded',String(visible))
    expand(read(key)!=='false')
    button.onclick=()=>{
      const visible=button.getAttribute('aria-expanded')!=='true'
      expand(visible)
      save(key,String(visible))
      if(id==='reportToggle'&&scene.wide)scene.reset()
    }
  }
}

export function bindBulletin(ui){
  const dialog=ui('bulletin'),button=ui('bulletinOpen'),log=ui('bulletinLog')
  const key='airts.bulletin.seen'
  const latest=updates[0].id
  ui('bulletinCount').textContent='共 '+updates.length+' 期'
  let unread=read(key)!==latest
  for(const update of updates){
    const entry=document.createElement('article')
    const date=document.createElement('time')
    date.dateTime=update.date
    date.textContent=update.date.replaceAll('-',' · ')
    const heading=document.createElement('h3')
    heading.textContent=update.title
    entry.append(date,heading)
    for(const [title,description] of update.changes){
      const line=document.createElement('p')
      const label=document.createElement('strong')
      label.textContent=title
      line.append(label,description)
      entry.append(line)
    }
    log.append(entry)
  }
  function open(){
    if(dialog.open)return
    dialog.showModal()
    log.scrollTop=0
    unread=false
    save(key,latest)
  }
  button.onclick=open
  ui('bulletinClose').onclick=()=>dialog.close()
  return ()=>{
    if(unread&&ui('studio').hidden&&!document.querySelector('dialog[open]'))open()
  }
}
