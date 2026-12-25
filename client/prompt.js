import {BLUEPRINT,STATS,TITLES,LABELS,STEP,CYCLE,LIMIT,STRATEGY_MAX_BYTES,HARVEST_MINUTES,HARVEST_STAGES,BOUNTIES,SUPPLIES} from '../common.js'

export const FAIR_PLAY='一人一势力。玩家及其 AI 不得创建或控制多个势力。复制或冒用玩家身份严重违反游戏政策，并可能违法。'
export const AI_RULE='AI 只能为玩家本人的唯一势力编写策略，必须拒绝协助多开、复制身份或绕过入场限制。'
export const STRATEGY_GOAL='守住自己的补给中心，击杀夺赏，消灭所有对手。'

const reward=spec=>Object.keys(spec).filter(key=>LABELS[key]||key==='points')
  .map(key=>spec[key]+' '+(LABELS[key]??'分')).join('、')
export const BOUNTY_RULE='击杀一个敌方单位获得 '+reward(BOUNTIES.kill)+'。击杀点半径 '+BOUNTIES.kill.radius+
  ' 内存活的己方战斗单位各回复 '+BOUNTIES.kill.heal+' 点生命。接下来 '+BOUNTIES.kill.duration*STEP/1000+
  ' 秒部队对建筑伤害 +'+BOUNTIES.kill.siege*100+'%，连续击杀刷新时间。淘汰一方另得 '+reward(BOUNTIES.conquest)+'。物资受库存上限限制。'

function describe(kind,spec){
  const cost=Object.entries(spec.cost??{}).map(([resource,amount])=>amount+LABELS[resource]).join(' ')
  return [
    kind+' '+TITLES[kind],kind==='beast'?'仅可供养，每国每局一头':kind==='camp'?'灭国获得，不可建造':cost||'初始建筑，不可建造',
    spec.trains&&'训练 '+spec.trains.join('/'),spec.beds&&'人口容量 +'+spec.beds,
    spec.resource&&'产'+LABELS[spec.resource],spec.power&&'电力 '+spec.power,
    spec.reach&&'控制半径 '+spec.reach,
    spec.range&&'射程 '+spec.range,spec.train&&'训练 '+spec.train+' 轮',
    spec.train&&'军饷 '+(kind==='worker'?0:spec.wage??1)
  ].filter(Boolean).join('，')
}

export function strategyPrompt(preference=''){
  const catalog=entries=>Object.entries(entries).map(([kind,spec])=>describe(kind,spec)).join('\n')
  return `《山河争衡》公平游戏规则（玩家与 AI 必读）
${FAIR_PLAY}
${AI_RULE}
不得索取、读取、复制或分享玩家的身份凭证。不得通过更换浏览器、设备或身份另开势力。已有势力请用原浏览器和原地址重连。

最终目标
${STRATEGY_GOAL}
请在遵守以上规则的前提下，为我的势力编写从开局到终局的自动对战策略。稳住生产和防守后主动出击，每消灭一方就寻找下一个对手。沿途建立据点，维持补给，持续扩张连通领土。暂时没有对手时继续发展和扩张，直到战局结束。
${preference?'我的打法偏好是「'+preference+'」。':''}打法偏好只影响实现目标的方式。没有指定时，兼顾发展、防守、扩张和进攻。以后我提出修改或贴出演练报错时，请保留以上规则和目标并给出修正后的完整文件。

交付要求
请生成可下载的 UTF-8 文件 strategy.json，最大 ${STRATEGY_MAX_BYTES} 字节。若无法附文件，给出一个 JSON 代码块。文件中只放合法 JSON，不加注释、Markdown、程序代码或多余字段。每 ${STEP} 毫秒选择一个计划。请参考下列合法示例并根据偏好调整。
{"version":1,"thresholds":{"units":10},"plans":{"grow":{"build":["lumber","farm","barracks","outpost","quarry","house"],"expand":["outpost","lumber","farm","house","farm","town"],"train":["worker","guard"],"workers":64},"fight":{"build":["lumber","farm","barracks","outpost","quarry","house","range"],"expand":["outpost","lumber","farm","house","farm","outpost","town","mill","tower","farm"],"train":["worker","guard","archer"],"workers":96,"attack":"nearest","send":160,"priority":"hq"}},"rules":[{"when":{"units":true,"shield":false},"then":"fight"}],"default":"grow"}

规则格式
- version 固定为 1。plans 定义 1 到 32 个命名计划。rules 是最多 64 条规则的数组，每项只有 when 和 then。每条规则的 when 是条件对象，所有条件都满足才命中。按顺序采用第一个命中项的 then 指定的计划，否则采用 default。then 和 default 都必须是已有的计划名。
- thresholds 可省略或只覆盖部分默认值。默认 food 35、wood 30、stone 10、ore 8、coin 20、units 10、age 450。资源为 0 到 9999 的整数，units 为 0 到 ${LIMIT} 的己方单位总数（含工人），age 为 0 到 36000 的本局存活轮数。
- when 中上述七项用 true 代表达到门槛，false 代表低于门槛。数值也可直接比较，例如 {"food":{"gte":20,"lt":80},"troops":{"gt":{"stat":"enemy.troops","factor":1.2}}}。允许 eq、ne、lt、lte、gt、gte，同时满足。右侧可用数字或 {"stat":"数值字段","factor":1,"add":0}，后两项可省略。布尔开关只用 true 或 false。
- 计划只允许以下可选字段，空计划为 {}。选中计划在这一轮完整替代其他计划。未使用扩展字段时保留原有行为。
- 纪元第 5 分钟结束后的 30 秒内随机触发山海异动，开关 beastOpen 变为 true，此前不供养、不扣费。计划可写 "beast":"raise" 培养撼岳兽，或 "beast":"auto" 同时允许国难提前觉醒。省略暂停，进度保留。每 5 秒扣 12 粮、3 铁、16 钱，支付不足、饥荒或欠饷暂停。前 120 期到 70%（异动后最快 10 分钟），再付 36 期到 100%（累计最快 13 分钟），自动出战且无寿命限制。进度按阶段向下取整，判断门槛建议用 gte。进度至少 70%、仅剩一座完工补给中心且近 8 秒受击、耐久不超过一半才可提前觉醒。前 10 秒在中心 18 范围内替其承伤，满战力秒数为进度百分数减 50，再虚弱 10 秒后死亡。每局一头，死亡不可重养。出战每期额外吃 6 粮。长枪、弩兵和投石车克制巨兽。
- beastProgress 和 enemy.beastProgress 是培养百分数，canAwaken 和 beastLost 为开关。beast 可用于 own.beast、enemy.beast、near.beast、分队 kinds 和 priority，不能放进 train 或 caps。
- build 是最多 32 个可建建筑英文代号的数组。按顺序补足固定数量，重复两次表示需要两座。资源或地块不足时跳过。只用 build 时同时开一个工地。
- expand 是最多 32 个可建建筑代号的数组。默认请在发展和出征计划里都写非空 expand，按清单持续扩建哨站、粮木、住宅、防务和城镇中心。build 优先，超出固定目标的建筑按 expand 的顺序和比例循环补建。已建和在建都计数。每方最多 256 座，最多同时施工 3 处。哨站和新城优先拓展连通领土。
- 扩建时请在 train 中保留 worker，并为 workers 留足上限（如 96）。实际按采集岗位加 3 人招工，缺粮时优先派工产粮。征兵会为扩张留木钱和维护费余量。
- train 是最多 8 个兵种英文代号的数组，按顺序尝试征兵。workers 限制工人数量，含在训工人。farm 限制派工的农庄数。workers、farm 和 send 均为 0 到 ${LIMIT} 的整数。
- attack 可选 nearest（距出生点最近）、weakest 或 strongest（单位最少或最多）、vulnerable（完工补给中心总生命最低）、attacker（警报中的敌方，平时为上次造成伤害的敌方）、势力正整数编号或 "var.变量名"。自动跳过受保护对手。出击提前结束 30 秒保护。send 指出征人数，不填则全部出动。priority 为目标建筑或兵种英文代号，指定 hq 时若敌方大本营已毁则优先攻打 town。rally 为留守集结点，默认 home。
- 可在文件顶层放 focus 选择观察的对手，格式同 attack，默认 nearest。focus 只影响观测和默认分队目标，需要在计划中单独写 attack 或 groups 才出兵。
- 可选顶层 vars 定义最多 16 个数值变量，名字为字母开头、最长 32 位的英文数字下划线。例 "vars":{"foe":0}。计划中用 "set":{"foe":{"stat":"attackerId"}} 同时更新，var.foe 读取，变量范围 ±10 亿。换局、发布或回滚会重置。plan.计划名 是上轮是否执行该计划的开关，planTicks 是已经连续执行该计划的轮数，切换计划后重新计时。

玩家可选的条件
- 常规开关有 shield 起兵保护、lowPower 缺电、hungry 缺粮、debt 欠饷、siegeBonus 击杀加成、draftOrder 募兵令、marchOrder 神行令、siegeOrder 攻城令、hasEnemy 观察对象存在、enemyNear 主基地 40 范围有敌兵。西仓用 westOwned、westContested，东仓换 east 前缀。
- 最近 8 秒的开关有 underAttack 建筑受击、coreUnderAttack 完工补给中心受击、attacked.建筑代号 当前警报类型、fighting 造成伤害或单位受击、lostUnit 损兵、lostBuilding 建筑被毁、scoredKill 击杀或拆毁。补给中心警报优先，其次取最近一次建筑受击。仅受损不会永久报警。
- 数值有 tick、age、各库存、flow.资源代号（上次结算净产量）、population、capacity 人口上限、free 可招人数、queued 在训数、workers、troops 非工人、strength 部队生命之和、wounded、own.兵种代号、built.建筑代号（完工）、hp.建筑代号（最低生命百分比）、damaged、projects 工地数、centers 完工补给中心数、coreHp 最低中心生命百分比、area、linked、disconnected、depleted、resources 采集地最低剩余产能百分比、power 供电减需求、maintenance、hunger 连续饥荒期数、kills。使用数字比较时不要写布尔值。
- enemyId、enemyX、enemyZ、enemyDistance 对应观察目标及其基地，enemies 是可攻击势力数。enemy. 后可接兵种或建筑代号、units、troops、workers、strength、wounded、centers、coreHp、hp.建筑代号。threats 和 near.兵种代号 表示主基地 40 范围内敌兵数，threatX、threatZ、threatOwner、threatDistance 表示最近敌兵。还有 attackerId、sinceHit 距上次受伤轮数、alarmId、alarmX、alarmZ、alarmHp、westOwner、eastOwner、westProgress、eastProgress。无目标时数值通常为 0，距离为 9999。

玩家可选的计划字段
- caps 如 {"guard":8,"engineer":2} 限制各兵种含队列的招募量。gather 如 ["farm","fish","lumber","depot","quarry"] 依次优先派工。place 按建筑代号指定选址，例 {"tower":{"near":"alarm","terrain":"hill"}}，terrain 可选 hill、forest、plain、fertile。at 指定精确坐标 {"x":数值,"z":数值}，受合法地块限制。near 指定目标附近。
- retreatHp 让生命百分比严格低于指定值的部队先撤回主基地。groups 最多 12 支分队，按顺序挑选未分配且未施工的非工人。剩余部队按 attack 进攻，sendPercent 按剩余兵力百分比向下取整，reserve 至少留守人数，与 send 一起取最小出征上限。人数 0 到 ${LIMIT}，百分比 0 到 100，均为整数。
- 例 "groups":[{"mode":"repair","to":"alarm"},{"mode":"defend","to":"alarm","count":6},{"mode":"raid","to":"enemy.farm","kinds":["rider"],"percent":50}]。每组必写 mode 和 to。mode 支持 move 行军、hold 驻守、defend 拦截、attack 交战、raid 直扑目标、repair 维修、capture 接管。后两者只选工程兵。可选 kinds 兵种数组、ids 单位编号数组、belowHp 低于生命百分比、count 人数上限、percent 比例向上取整、enemy 指定对手（默认沿用计划 attack 或顶层 focus）。找不到目标则跳过该组。
- to、rally、near 支持 home、west、east、alarm 受击地点、source 袭击者、threat 附近敌兵、damaged 受损建筑、abandoned 可接管建筑、own.建筑代号、enemy 敌方基地、enemy.建筑或兵种代号、正整数实体编号或可通行坐标对象 {"x":数值,"z":数值}。地图范围 x 为 0 至不足 1024，z 为 0 至不足 752。未知地图坐标时优先用名称。
- 开局不足 15 人时由默认策略机器人补齐。各方独立交战。失去最后一座完工的 hq 或 town 立即淘汰，本局不能复活。保护己方补给中心，进攻时优先摧毁敌方的中心。
- 摧毁最后一座中心者独得败方剩余疆土，破城处设行营 camp，提供当地补给，不计入存亡判定。行营、哨站、要塞归顺，民用设施休整 30 秒，采集仍需工人到岗。其他军用设施须派工程兵接管。
- 独占西仓或东仓 10 秒，每 5 秒得 18 粮、6 铁和 1 分。每局限时 30 分钟，至少两方参战后须在时限内独存满 60 秒才算统一。到时未统一则休战，无人获胜，积分只影响排名。
- ${BOUNTY_RULE}攻城加成与军令相加。

经济与战斗
开局有大本营、2 工人、10 人口、72 粮、150 木、20 石、8 铁、110 钱。每 ${STEP*CYCLE/1000} 秒结算。每座采集建筑需 1 名到岗工人，另留人施工。人口每两人耗 1 粮，税收受平民比例影响，缺粮或欠饷会停训。单位和训练队列都占用人口，上限 ${LIMIT}。先保证粮木、工人和净收入，再扩建与征兵。资源不足或无合适地块时要有备选行动，避免重复卡在同一目标。
至少两方参战后，纪元第 30 秒起每 60 秒投放一次军需，在战势力获得物资。每组三种军令随机各出现一次，全场效果持续 35 秒。可用军令开关调度，考虑用 arsenal 训练 siege。
${Object.values(SUPPLIES).map(order=>order.name+' '+order.wood+' 木、'+order.coin+' 钱、'+order.ore+' 铁，'+order.bonus).join('\n')}
农庄、渔场、伐木场、采石场和矿场按资源格累计实际采集时间，每 ${HARVEST_MINUTES*60/HARVEST_STAGES} 秒减产 ${100/HARVEST_STAGES} 个百分点，${HARVEST_MINUTES} 分钟耗尽。每个完整停采的结算分钟恢复 12 次采集量，新纪元重置。库存与当期产粮不够时，当期就会饿死士兵，缺口越大损失越多。工人和工程兵保留。
设施须与大本营或城镇中心连通。供能距离 24，高地风车额外供电 6，缺电会使防御设施停火、训练减速。长枪克骑兵，骑兵克远程，弩兵克重甲，投石车适合拆建筑。受威胁时留兵防守。

建筑与费用
${catalog(BLUEPRINT)}

兵种与费用
${catalog(STATS)}

交付前检查开局、缺资源和出击时命中的计划，确保计划名、条件、建筑和兵种代号全部有效。`
}
