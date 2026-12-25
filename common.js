export const STEP=100
export const CYCLE=50
export const HARVEST_MINUTES=5
export const HARVEST_STAGES=4
export const HARVEST_LIMIT=HARVEST_MINUTES*60000/(STEP*CYCLE)
export const LIMIT=240
export const BEAST={ration:{food:12,ore:3,coin:16},matureCycles:120,fullCycles:156,mature:70,
  upkeep:6,guard:100,exhaustion:100,stomp:60,radius:9}
export function beastProgress(cycles){
  const {matureCycles,fullCycles,mature}=BEAST
  if(cycles<=matureCycles)return Math.floor(cycles*mature/matureCycles)
  if(cycles>=fullCycles)return 100
  return mature+Math.floor((cycles-matureCycles)*(100-mature)/(fullCycles-matureCycles))
}
export const MARCH_MULTIPLIER=3
export const DISASTERS={
  quake:{name:'地震',radius:22,limit:5,percent:3,cap:18},
  meteor:{name:'流星',radius:10,limit:2,percent:6,cap:30}
}
export const BOUNTIES={
  kill:{coin:40,wood:20,ore:8,points:5,siege:1.5,duration:200,heal:20,radius:16},
  conquest:{coin:400,wood:200,ore:80,food:200,stone:80,points:150}
}
export const SUPPLIES={
  draft:{name:'募兵令',wood:36,coin:65,ore:12,bonus:'军队训练双倍，攻城伤害 +50%'},
  march:{name:'神行令',wood:18,coin:35,ore:12,bonus:'远行速度 +75%，攻城伤害 +50%'},
  siege:{name:'攻城令',wood:18,coin:35,ore:12,bonus:'部队对建筑伤害三倍'}
}
export const STRATEGY_MAX_BYTES=16*1024
export const GROUP_MODES=['move','hold','attack','raid','repair','capture']
export const STOCK=['food','wood','stone','ore','coin']
export const LABELS={food:'粮',wood:'木',stone:'石',ore:'铁',coin:'钱'}
export const TITLES={
  hq:'大本营',depot:'矿场',barracks:'校场',range:'弓坊',tower:'箭楼',farm:'农庄',mill:'风车',arsenal:'工坊',
  outpost:'哨站',town:'城镇中心',fort:'要塞',camp:'行营',hut:'茅屋',house:'民宅',court:'庭院',lumber:'伐木场',quarry:'采石场',
  fish:'渔场',watermill:'水车',stable:'马厩',wall:'木墙',stonewall:'石墙',gate:'城门',ballista:'弩塔',stakes:'拒马',beacon:'烽火台',
  worker:'工人',guard:'刀盾兵',archer:'弓手',siege:'投石车',pike:'长枪兵',rider:'骑兵',heavy:'重甲兵',crossbow:'弩兵',engineer:'工程兵',beast:'撼岳兽'
}
export const FLAGS=[
  ['青龙','#31dbb2'],['玄武','#559bff'],['白鹤','#e5f9f8'],['苍狼','#b399ff'],
  ['朱雀','#ff5951'],['雪豹','#57d5ec'],['白鹿','#b5e167'],['金乌','#ffcf43'],
  ['黑熊','#cc9066'],['赤狐','#ff8c38'],['紫麟','#f08ae5'],['龙骧','#fca1a8'],
  ['金鲤','#edaf77'],['云豹','#95afff'],['鸣蝉','#52e373'],['海东青','#26b1ff'],
  ['墨蛟','#7451ee'],['银狼','#a5c3d5'],['丹凤','#ff5b91'],['青鸾','#0eb9a2']
].map(([name,color])=>({name,color}))
export const BLUEPRINT={
  hq:{hp:1350,trains:['worker'],power:5,reach:30,root:true,beds:12,tax:16},
  depot:{cost:{wood:16},hp:350,build:24,resource:'ore'},
  barracks:{cost:{wood:26},hp:480,build:30,trains:['guard','pike','heavy','engineer'],power:-1},
  range:{cost:{wood:24},hp:350,build:32,trains:['archer','crossbow'],power:-1},
  tower:{cost:{wood:20,stone:8},hp:310,build:32,reach:8,range:18,damage:16,power:-2},
  farm:{cost:{wood:14},hp:220,build:22,resource:'food'},
  mill:{cost:{wood:18},hp:300,build:26,power:8},
  arsenal:{cost:{wood:32,stone:12},hp:450,build:40,trains:['siege'],power:-3},
  outpost:{cost:{wood:16},hp:230,build:20,reach:18},
  town:{cost:{wood:55,stone:24,coin:48},hp:850,build:54,reach:28,root:true,trains:['worker'],beds:8,tax:10,power:3},
  fort:{cost:{wood:30,stone:36,ore:12},hp:900,build:50,reach:22,power:-3,range:19,damage:24},
  hut:{cost:{wood:9},hp:160,build:15,beds:4,tax:4},
  house:{cost:{wood:16,stone:4},hp:260,build:22,beds:8,tax:10},
  court:{cost:{wood:26,stone:16,coin:16},hp:390,build:32,beds:16,tax:24},
  lumber:{cost:{wood:10},hp:230,build:20,resource:'wood'},
  quarry:{cost:{wood:12},hp:320,build:23,resource:'stone'},
  fish:{cost:{wood:14},hp:190,build:20,resource:'food'},
  watermill:{cost:{wood:20,stone:6},hp:340,build:35,power:14},
  stable:{cost:{wood:28,stone:6},hp:410,build:30,trains:['rider'],power:-1},
  wall:{cost:{wood:5},hp:240,build:9,barrier:true},
  stonewall:{cost:{stone:9},hp:530,build:14,barrier:true},
  gate:{cost:{stone:6,wood:6},hp:360,build:13,barrier:true},
  ballista:{cost:{wood:18,stone:14,ore:10},hp:320,build:36,reach:8,range:21,damage:32,power:-3},
  stakes:{cost:{wood:4},hp:125,build:8},
  beacon:{cost:{wood:10},hp:165,build:14},
  camp:{hp:600,reach:8,power:3}
}
export const STATS={
  worker:{hp:44,speed:6.4,cost:{coin:4},train:16,range:0,damage:0},
  guard:{hp:112,speed:6,cost:{coin:9,wood:3},train:24,range:3.8,damage:14,bonus:{archer:1.4,crossbow:1.4}},
  archer:{hp:55,speed:5.8,cost:{wood:6,coin:10},train:28,range:13,damage:11,bonus:{pike:1.9,heavy:.45,guard:.65}},
  siege:{hp:130,speed:4,cost:{wood:15,ore:14,coin:23},train:52,range:25,damage:19,demolition:147,wage:4,bonus:{beast:4}},
  pike:{hp:88,speed:5.8,cost:{wood:5,coin:9},train:23,range:5,damage:13,bonus:{rider:3.5,beast:3}},
  rider:{hp:106,speed:11,cost:{ore:4,coin:15},train:32,range:3.8,damage:16,bonus:{archer:2,crossbow:2,siege:2.5,worker:2,pike:.6},wage:2},
  heavy:{hp:168,speed:4.7,cost:{ore:9,coin:17},train:38,range:3.9,damage:21,bonus:{guard:1.6,pike:1.4},wage:2},
  crossbow:{hp:62,speed:5,cost:{ore:5,wood:4,coin:13},train:32,range:14,damage:16,bonus:{heavy:2.6,rider:.55,beast:3}},
  engineer:{hp:58,speed:6.8,cost:{wood:4,coin:8},train:20,range:2.8,damage:4},
  beast:{hp:4200,speed:5.6,range:6,damage:80,wage:0}
}
export const TYPES=Object.keys(STATS)
export const TRAINABLE=TYPES.filter(kind=>STATS[kind].train)
export const BUILDINGS=Object.keys(BLUEPRINT)
export const CONSTRUCTIBLE=BUILDINGS.filter(kind=>BLUEPRINT[kind].cost)
export const atBuildingLimit=team=>team.buildings.length>=256&&team.buildings.filter(item=>item.kind!=='camp').length>=256
export const square=(first,second)=>(first.x-second.x)**2+(first.z-second.z)**2
export function generator(seed) {
  let value=seed|0
  return ()=>{value=Math.imul(1664525,value)+1013904223|0;return (value>>>0)/4294967296}
}
export const flagColor=name=>FLAGS.find(flag=>flag.name===name)?.color??'#c9b774'
export const colorFor=id=>'hsl('+Math.floor(id*137.508%360)+',78%,62%)'
