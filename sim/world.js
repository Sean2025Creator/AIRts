import {program} from './execute.js'
import {STATS,BLUEPRINT,TYPES,generator,square,STOCK,HARVEST_LIMIT,FLAGS,beastProgress} from '../common.js'
import {tile,terrain,nearby,centers,walk,isSpawnTarget} from '../atlas.js'
import {Grid,Routes} from './terrain.js'
import {initRecord,checkVictory,rules} from './standings.js'
import {deploy,resetArmy,advanceLives,newEra,nextInLine,expirePlayers} from './dynasty.js'
import {validateIdentity} from './players.js'
import {Domain} from './domain.js'
import {census,economy,validateSite,regenerate} from './economy.js'
import {march,combat} from './combat.js'
import {resetFront,advanceFront} from './front.js'
import {advanceSupplies,advanceBeastEvent} from './supplies.js'
import {advanceDisasters} from './disasters.js'

export function record(team,message){
  team.log.unshift({ts:Date.now(),message})
  if(team.log.length>12)team.log.pop()
}
const harvesters=['farm','lumber','quarry','depot','fish','watermill']
const emptyArmy=Object.fromEntries(TYPES.map(kind=>[kind,0]))
const sameKeys=(first,last)=>first.length===last.length&&first.every((key,index)=>key===last[index])

function updateBot(team,program){
  if(team.program?.code!==program.code)team.version++
  team.program=program
}

export class World {
  constructor(save={},botProgram=null){
    this.botProgram=botProgram
    this.tick=save.tick??0
    this.seed=save.seed??crypto.getRandomValues(new Uint32Array(1))[0]
    this.next=save.next??1
    this.teams=save.teams??[]
    this.era=save.era??{number:1,start:this.tick,leader:0}
    this.era.events??=[]
    if(this.era.nations){
      delete this.era.nations
      delete this.era.since
      this.era.leader=0
      this.era.contested=this.teams.filter(team=>team.round?.entered??!team.eliminated).length>=2
    }
    this.results=save.results??[]
    this.ruins=save.ruins??[]
    this.plans=[]
    for(const team of this.teams){
      initRecord(team)
      const beast=team.beast
      if(beast&&!beast.id){
        beast.cycles??=Math.floor(beast.progress/5)
        beast.progress=beastProgress(beast.cycles)
      }
      if(team.nation!=null||team.exileUntil!=null){
        for(const key of ['nation','loyalUntil','bid','vote','support','revive','exileUntil','lastHitBy','autoDiplomacy'])delete team[key]
        for(const key of ['served','changed','since','defenses'])delete team.round[key]
        for(const item of team.buildings){
          delete item.coreAt
          delete item.camp
        }
      }
      if(!isSpawnTarget(team.spawnPreference))team.spawnPreference=null
      const versions=team.versions??[]
      const legacy=versions.filter(version=>version.kind!=='rules')
      if(team.program&&team.program.kind!=='rules')legacy.push(team.program)
      if(legacy.length)team.legacyPrograms=legacy
      team.versions=versions.filter(version=>version.kind==='rules')
      if(team.bot&&botProgram)updateBot(team,botProgram)
      else if(team.program?.kind==='rules')team.program=program(team.program)
      else if(team.program){
        team.program=null
        record(team,'旧版策略已停用，请上传 JSON 规则')
      }
    }
    this.mines=save.mines??[]
    this.stats={trained:0,kills:0,starved:0,built:0,razed:0,ore:0,food:0,...save.stats}
    this.revision=0
    this.routes=new Routes()
    this.grid=new Grid()
    this.byId=new Map()
    this.domain=new Domain()
    this.breaches=new Map()
    this.shots=[]
    this.projectiles=save.projectiles??[]
    this.random=generator(this.seed+this.tick)
    this.front={points:save.front?.points?.slice(0,2)??[]}
    this.wear=save.wear??{}
    for(const key in this.wear)this.wear[key]=Math.min(HARVEST_LIMIT,this.wear[key])
    this.harvested=new Set(save.harvested)
    expirePlayers(this)
    advanceLives(this)
    this.reindex()
    if(this.front.points.length!==2)resetFront(this)
    this.refresh()
    if(this.tick-this.era.start>=rules.eraLimit&&checkVictory(this))newEra(this)
    if(this.botProgram&&!this.era.botsFilled){
      this.balanceBots()
      for(const team of this.teams){
        if(team.bot&&!team.inactive&&!team.round.entered&&!deploy(this,team))team.waiting=this.tick
      }
    }
  }
  record=record
  abandon(item){
    if(item.left)return
    this.ruins.push({id:item.id,kind:item.kind,x:item.x,z:item.z,owner:0,hp:item.hp,
      left:0,queue:0,ready:0,abandoned:true,connected:false,expires:this.tick+rules.ruins})
    this.dirty=true
  }
  serialize(){
    const {tick,seed,next,mines,stats,projectiles,era,results,ruins}=this
    const teams=this.teams.map(({domain,border,siteCache,power,...team})=>team)
    return {tick,seed,next,teams,mines,stats,projectiles,era,results,ruins,front:this.front,wear:this.wear,harvested:[...this.harvested]}
  }
  reindex(){
    this.grid.clear()
    this.byId.clear()
    this.entities=this.ruins.slice()
    this.buildings=this.ruins.slice()
    for(const team of this.teams){
      this.buildings.push(...team.buildings)
      this.entities.push(...team.units,...team.buildings)
    }
    for(const item of this.entities){
      this.grid.add(item)
      this.byId.set(item.id,item)
    }
  }
  refresh(){
    this.domain.update(this)
    this.occupiedSites=null
    for(const team of this.teams){
      if(!team.eliminated){
        team.peak=Math.max(team.peak,team.linked)
        team.round.peak=Math.max(team.round.peak,team.peak)
      }
    }
    this.dirty=false
  }
  balanceBots(){
    if(!this.botProgram)return
    const humans=this.teams.filter(team=>!team.bot&&!team.inactive).length
    const needed=Math.max(0,15-humans)
    const bots=this.teams.filter(team=>team.bot)
    const names=new Set(this.teams.map(team=>team.name))
    for(let number=1;bots.length<needed;number++){
      const name='机器人'+String(number).padStart(2,'0')
      if(!names.has(name))bots.push(this.register({name,flag:FLAGS[bots.length%FLAGS.length].name},true))
    }
    for(const [index,team] of bots.entries()){
      team.inactive=index>=needed
      updateBot(team,this.botProgram)
    }
    this.era.botsFilled=true
    this.revision++
  }
  register(identity,bot){
    const id=this.teams.length+1
    const profile=validateIdentity(identity,this.teams)
    const team={id,key:bot?null:Array.from(crypto.getRandomValues(new Uint8Array(24)),byte=>byte.toString(16).padStart(2,'0')).join(''),bot,...profile,
      log:[],program:null,versions:[],version:0,spawn:{x:512,z:376}}
    initRecord(team,false)
    resetArmy(team,this.tick)
    this.teams.push(team)
    return team
  }
  get entryClosed(){return this.tick-this.era.start>=rules.joinWindow}
  join(identity,bot=false){
    const team=this.register(identity,bot)
    const queued=this.teams.some(other=>other!==team&&other.waiting<=this.tick)
    if(queued||!deploy(this,team)){
      team.waiting=this.tick
      this.refresh()
      this.revision++
      record(team,this.entryClosed?'本局入场已截止，下局自动入场':'等待安全的出生地')
    }
    return team
  }
  scatterOre(){
    for(const team of this.teams){
      if(team.eliminated)continue
      const sites=nearby(team.spawn,58).filter(key=>walk[key]&&terrain[key]!=='bridge'&&square(centers[key],team.spawn)>38**2&&
        this.mines.every(mine=>square(mine,centers[key])>21**2)&&this.teams.every(other=>other.inactive||square(other.spawn,centers[key])>34**2))
      if(sites.length)this.mines.push({id:this.mines.length+1,...centers[sites[Math.floor(this.random()*sites.length)]],rich:true})
    }
    this.refresh()
  }
  recruit(team,kind,origin){
    const id=this.next++
    team.units.push({id,owner:team.id,kind,hp:STATS[kind].hp,ready:0,task:0,x:origin.x+Math.cos(id)*2,z:origin.z+Math.sin(id)*2})
  }
  sites(team){
    const cached=team.siteCache
    const {version,used}=this.domain
    if(cached?.version===version)return cached
    const busy=this.occupiedSites??=new Set([...this.buildings,...this.mines].map(tile))
    const available=key=>walk[key]&&!busy.has(key)&&terrain[key]!=='bridge'
    const resources=[]
    for(const key of team.domain){
      if(this.domain.connected(team,key))resources.push(key*4+2*Number(used.has(key))+Number(busy.has(key)))
    }
    const border=Array.from(team.border).filter(available)
    if(cached&&cached.mines===this.mines&&cached.mineCount===this.mines.length&&
      sameKeys(cached.resources,resources)&&sameKeys(cached.border,border)){
      cached.version=version
      return cached
    }
    const sites=[]
    for(const key of team.domain){
      if(!available(key)||!this.domain.connected(team,key))continue
      const point=centers[key]
      const site={...point,land:terrain[key]}
      for(const kind of harvesters){
        const output=this.domain.yieldAt(this,team,{...point,kind})
        if(output)site[kind]=output
      }
      sites.push(site)
    }
    const frontier=border.map(key=>({...centers[key],land:terrain[key]}))
    team.siteCache={sites,frontier,version,resources,border,mines:this.mines,mineCount:this.mines.length}
    return team.siteCache
  }
  observation(team,view){
    const army={...emptyArmy}
    for(const unit of team.units)army[unit.kind]++
    const anchor=team.buildings.find(item=>BLUEPRINT[item.kind].root)??team.units[0]??team.spawn
    const population=census(team)
    const {sites,frontier}=team.buildings.some(item=>item.left)?{sites:[],frontier:[]}:this.sites(team)
    if(view)return {tick:this.tick,id:team.id,spawn:team.spawn,army,units:team.units,buildings:team.buildings,
      exile:0,memory:{...team.memory},population,sites,frontier,
      food:team.food,wood:team.wood,stone:team.stone,ore:team.ore,coin:team.coin,
      flow:team.flow,hunger:team.hunger,power:team.power,scout:[{x:anchor.x,z:anchor.z}],...view(team,anchor)}
    return {sites,frontier}
  }
  validateSite(team,point){return validateSite(this,team,point)}
  step(strategies,now=Date.now()){
    if(!this.teams.length){
      this.tick++
      this.era.start=this.tick
      return
    }
    if(expirePlayers(this,now)){
      this.reindex()
      this.refresh()
    }
    if(this.dirty)this.refresh()
    advanceSupplies(this)
    advanceFront(this)
    const plans=this.plans
    let view
    for(const team of this.teams){
      if(team.eliminated||!team.program)continue
      const command=strategies.commander?.(team)
      if(command){
        view??=strategies.commanderView(this)
        plans[team.id]=strategies.decideCommander(team,this.observation(team,view),command)
      }else plans[team.id]=strategies.decide(team,this.tick,this)
    }
    for(let index=0;index<this.teams.length;index++){
      const team=this.teams[(index+this.tick)%this.teams.length]
      if(team.eliminated||!team.program)continue
      const plan=plans[team.id]??{}
      economy(this,team,plan)
      march(this,team,plan)
    }
    this.reindex()
    regenerate(this)
    const casualties=combat(this)
    this.tick++
    advanceBeastEvent(this)
    const revision=this.revision,ruins=this.ruins.length
    advanceLives(this)
    if(casualties||this.revision!==revision||this.ruins.length!==ruins)this.reindex()
    advanceDisasters(this)
    if(this.dirty||this.tick%5===0||this.tick>=this.domain.recoverAt)this.refresh()
    if(checkVictory(this))newEra(this)
    else if(this.tick%50===0)nextInLine(this)
  }
}
