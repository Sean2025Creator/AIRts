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
    kind+' '+TITLES[kind],cost||'初始建筑，不可建造',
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
- when 中值只能为 true 或 false。上述七项中 true 代表达到门槛，false 代表低于门槛。另有 shield 起兵保护和 lowPower 缺电两个开关。禁止添加其他条件和比较表达式。
- 计划只允许以下可选字段，空计划为 {}。选中计划在这一轮完整替代其他计划，没有跨轮变量。
- build 是最多 32 个可建建筑英文代号的数组。按顺序补足固定数量，重复两次表示需要两座。资源或地块不足时跳过。只用 build 时同时开一个工地。
- expand 是最多 32 个可建建筑代号的数组。默认请在发展和出征计划里都写非空 expand，按清单持续扩建哨站、粮木、住宅、防务和城镇中心。build 优先，超出固定目标的建筑按 expand 的顺序和比例循环补建。已建和在建都计数。每方最多 256 座，最多同时施工 3 处。哨站和新城优先拓展连通领土。
- 扩建时请在 train 中保留 worker，并为 workers 留足上限（如 96）。实际按采集岗位加 3 人招工，缺粮时优先派工产粮。征兵会为扩张留木钱和维护费余量。
- train 是最多 8 个兵种英文代号的数组，按顺序尝试征兵。workers 限制工人数量，含在训工人。farm 限制派工的农庄数。workers、farm 和 send 均为 0 到 ${LIMIT} 的整数。
- attack 只能选 nearest（距出生点最近）或 weakest（单位最少），自动跳过受保护对手。出击提前结束 30 秒保护。send 指出征人数，不填则全军出动。priority 为目标建筑或兵种英文代号，指定 hq 时若敌方大本营已毁则优先攻打 town。rally 为留守集结点 home、west 或 east，默认 home。
- 开局不足 15 人时由默认策略机器人补齐。各方独立交战。失去最后一座完工的 hq 或 town 立即淘汰，本局不能复活。保护己方补给中心，进攻时优先摧毁敌方的中心。
- 独占西仓或东仓 10 秒，每 5 秒得 18 粮、6 铁和 1 分。至少两方参战后只剩一方持续 60 秒即统一，无时间上限。
- ${BOUNTY_RULE}攻城加成与军令相加。

经济与战斗
开局有大本营、2 工人、10 人口、72 粮、150 木、20 石、8 铁、110 钱。每 ${STEP*CYCLE/1000} 秒结算。每座采集建筑需 1 名到岗工人，另留人施工。人口每两人耗 1 粮，税收受平民比例影响，缺粮或欠饷会停训。单位和训练队列都占用人口，上限 ${LIMIT}。先保证粮木、工人和净收入，再扩建与征兵。资源不足或无合适地块时要有备选行动，避免重复卡在同一目标。
至少两方参战后，纪元第 30 秒起每 60 秒投放一次军需，在战势力获得物资。每组三种军令随机各出现一次，全场效果持续 35 秒。军令不能直接写入 when，可用库存门槛调度，考虑用 arsenal 训练 siege。
${Object.values(SUPPLIES).map(order=>order.name+' '+order.wood+' 木、'+order.coin+' 钱、'+order.ore+' 铁，'+order.bonus).join('\n')}
农庄、渔场、伐木场、采石场和矿场按资源格累计实际采集时间，每 ${HARVEST_MINUTES*60/HARVEST_STAGES} 秒减产 ${100/HARVEST_STAGES} 个百分点，${HARVEST_MINUTES} 分钟耗尽。每个完整停采的结算分钟恢复 12 次采集量，新纪元重置。库存与当期产粮不够时，当期就会饿死士兵，缺口越大损失越多。工人和工程兵保留。
设施须与大本营或城镇中心连通。供能距离 24，高地风车额外供电 6，缺电会使防御设施停火、训练减速。长枪克骑兵，骑兵克远程，弩兵克重甲，投石车适合拆建筑。受威胁时留兵防守。

建筑与费用
${catalog(BLUEPRINT)}

兵种与费用
${catalog(STATS)}

交付前检查开局、缺资源和出击时命中的计划，确保计划名、条件、建筑和兵种代号全部有效。`
}
