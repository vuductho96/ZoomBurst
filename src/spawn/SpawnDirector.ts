import { balance, types, type ZombieType } from '../config/balance'
import type { Game } from '../core/Game'
import type { Point } from '../core/geometry'
import { spawnRate } from '../core/rules'
import { ArenaMap } from './ArenaMap'

const profile=(type:ZombieType,min:number,max:number,portal:number,formation:string,floating=false,boss=false,speed=1)=>
  ({type,min,max,portal,formation,floating,boss,speed})
export const summons={
  normal:profile('normal',4,8,22,'radial'), imp:profile('normal',3,5,21,'arc'),
  runner:profile('runner',3,6,19,'sequential'), tank:profile('tank',1,2,30,'cluster'),
  exploder:profile('exploder',2,4,24,'arc'), saint:profile('normal',1,2,26,'cluster',true,false,.95),
  queen:profile('normal',1,1,36,'single',true,true,.88),
  boss:profile('tank',1,1,59,'single',false,true,.8),
}
export type Skin=keyof typeof summons
export const timing={open:.42,interval:.08,arrival:.16,hold:.08,close:.32,spacing:7,retries:20,maxPortals:24,timeout:5}
export type PortalState='REQUESTED'|'VALIDATING'|'RESERVED'|'OPENING'|'SUMMONING'|'CLOSING'|'COMPLETED'
export interface Portal extends Point { skin:Skin; state:PortalState; radius:number; age:number; elapsed:number; next:number; targets:Point[]; pace:number }
export const footprint=(skin:Skin)=>skin==='boss'?balance.boss.radius:Math.max(skin==='queen'?20:0,balance.baseRadius*types[summons[skin].type].size)
export function emergenceTime(skin:Skin,i:number){return timing.hold+i*timing.interval/summons[skin].speed}
export class SpawnDirector{
  readonly map:ArenaMap
  readonly portals:Portal[]=[]
  private pool:Portal[]=[]
  private recent:Point[]=[]
  private retry=0
  private desired:{skin:Skin;size:number}|null=null
  private credit=0
  private bossRetry=0
  queued=0
  inspecting=false
  rejected:{p:Point;reason:string}[]=[]
  lastReason=''
  constructor(private game:Game,private random:()=>number){this.map=new ArenaMap(game.width,game.height)}
  get pending(){return this.queued+this.portals.reduce((n,p)=>n+p.targets.length-p.next,0)}
  get pendingHorde(){return this.pending-this.portals.filter(p=>p.skin==='boss'&&p.next===0).length}
  reset(){this.pool.push(...this.portals);this.portals.length=0;this.queued=this.credit=this.retry=this.bossRetry=0;this.desired=null;this.recent=[];this.rejected=[]}
  private reject(p:Point,reason:string){
    this.lastReason=reason
    if(this.inspecting){this.rejected.push({p:{...p},reason});if(this.rejected.length>40)this.rejected.shift()}
    return false
  }
  restoreAnchors(anchors:number[][]){
    this.recent=[];this.rejected=[]
    const old=this.portals.splice(0)
    old.forEach((portal,i)=>{
      const [u,v]=anchors[i], p=this.map.world(u,v)
      if(this.isValidSpawnPosition(p,portal.skin,portal.targets.length)){
        Object.assign(portal,p)
        const offsets=this.offsets(portal.skin,portal.targets.length)
        portal.targets.forEach((t,j)=>{t.x=p.x+offsets[j].x;t.y=p.y+offsets[j].y})
        this.portals.push(portal)
      }else{
        if(portal.skin!=='boss')this.queued+=portal.targets.length-portal.next
        portal.state='COMPLETED';this.pool.push(portal)
      }
    })
  }
  private occupied(p:Point,r:number){
    const reach=r+balance.boss.radius
    return this.game.grid.query(p.x-reach,p.y-reach,p.x+reach,p.y+reach)
      .some(z=>z.alive&&Math.hypot(z.x-p.x,z.y-p.y)<(z.radius+r)*.72)
  }
  private ground(p:Point,skin:Skin,r:number){
    const m=this.map
    const buffer=r+m.config.margin
    if(!m.walk(p,buffer,summons[skin].floating)||!m.inside(p,'spawn',buffer))return this.reject(p,'floor / clearance')
    if(summons[skin].boss&&!m.inside(p,'boss',buffer))return this.reject(p,'boss zone')
    // Reserved HUD real estate for the corner combo badge inside the canvas.
    if(p.x+r>m.width-111 && p.y-r<56)return this.reject(p,'HUD')
    return true
  }
  offsets(skin:Skin,count:number):Point[]{
    const {formation}=summons[skin], step=footprint(skin)*2.15
    return Array.from({length:count},(_,i)=>{
      if(count===1)return {x:0,y:0}
      const angle=formation==='arc'?Math.PI*(.12+.76*i/(count-1)):i*2*Math.PI/count
      if(formation==='sequential')return {x:(i-(count-1)/2)*step,y:Math.sin(i)*step*.4}
      const radius=step/(2*Math.sin(Math.PI/(formation==='arc'?count*2:count)))
      return {x:Math.cos(angle)*radius,y:Math.sin(angle)*radius}
    })
  }
  isValidSpawnPosition(p:Point,skin:Skin,count:number,own?:Portal){
    if(!Number.isInteger(count)||count<1||count>summons[skin].max||!Number.isFinite(p.x+p.y))return this.reject(p,'invalid request')
    const r=footprint(skin),offsets=this.offsets(skin,count)
    const radius=Math.max(summons[skin].portal,...offsets.map(d=>Math.hypot(d.x,d.y)+r))
    if(!this.ground(p,skin,radius))return false
    if(this.portals.some(q=>q!==own&&Math.hypot(q.x-p.x,q.y-p.y)<q.radius+radius+timing.spacing))return this.reject(p,'reserved')
    if(this.occupied(p,summons[skin].portal))return this.reject(p,'occupied portal')
    for(const d of offsets){
      const t={x:p.x+d.x,y:p.y+d.y}
      if(!this.ground(t,skin,r)||this.occupied(t,r))return this.reject(t,'formation')
    }
    return true
  }
  private composition():Skin{
    const candidates=(['runner','tank','exploder'] as const).filter(k=>types[k].unlock<=this.game.time)
    const sum=candidates.reduce((n,k)=>n+types[k].weight,0)
    const elite=sum ? Math.min(1,sum/(sum+types.normal.weight)+this.game.runStats.difficulty.elite) : 0
    const normalShares={normal:.53,imp:.29,saint:.14,queen:.04} as const
    const weights=(Object.keys(summons) as Skin[]).filter(skin=>skin!=='boss').map(skin=>{
      const def=summons[skin]
      const share=def.type==='normal' ? (1-elite)*normalShares[skin as keyof typeof normalShares]
        : types[def.type].unlock<=this.game.time ? elite*types[def.type].weight/sum : 0
      // Sample batches inversely to their average size to preserve per-enemy weights.
      return {skin, weight:share*2/(def.min+def.max)}
    })
    let roll=this.random()*weights.reduce((n,v)=>n+v.weight,0)
    return weights.find(v=>(roll-=v.weight)<0)?.skin ?? 'normal'
  }
  request(skin:Skin,count:number,swipe:Point|null=null){
    if(skin==='boss'&&(this.game.bossSpawned||this.portals.some(p=>p.skin==='boss')))return false
    if(this.portals.length>=timing.maxPortals||count<1||count>summons[skin].max)return false
    const p=this.pool.pop()??{targets:[]} as unknown as Portal
    p.state='REQUESTED';p.skin=skin;p.age=p.elapsed=p.next=0;p.targets.length=0
    p.pace=skin==='boss'?1:Math.max(1,this.game.stats.spawnRate/45)
    p.state='VALIDATING'
    const options=this.map.candidates
    let best:Point|undefined,bestScore=-Infinity
    const first=Math.floor(this.random()*options.length)
    for(let j=0;j<Math.min(options.length,timing.retries);j++){
      const t=options[(first+Math.floor(j*options.length/Math.min(options.length,timing.retries)))%options.length]
      if(!this.isValidSpawnPosition(t,skin,count))continue
      const density=this.game.grid.query(t.x-64,t.y-64,t.x+64,t.y+64).length
      const score=this.random()*3-density*.4-this.recent.filter(q=>Math.hypot(t.x-q.x,t.y-q.y)<100).length*2-
        (swipe&&Math.hypot(t.x-swipe.x,t.y-swipe.y)<75?8:0)
      if(score>bestScore){best=t;bestScore=score}
    }
    if(!best){this.pool.push(p);return false}
    Object.assign(p,best);p.state='RESERVED';p.radius=summons[skin].portal
    for(const d of this.offsets(skin,count)){
      p.radius=Math.max(p.radius,Math.hypot(d.x,d.y)+footprint(skin))
      p.targets.push({x:p.x+d.x,y:p.y+d.y})
    }
    this.recent.push(best);if(this.recent.length>10)this.recent.shift()
    this.portals.push(p);p.state='OPENING';return true
  }
  tick(dt:number,swipe:Point|null){
    const g=this.game
    this.bossRetry-=dt
    const bossWindow=g.time>=balance.duration-balance.boss.finalSeconds
    if(bossWindow && !g.bossSpawned &&
      this.bossRetry<=0 && !this.portals.some(p=>p.skin==='boss')){
      this.bossRetry=.35
      this.request('boss',1,swipe)
    }
    const solo=bossWindow
    g.stats.spawnRate=solo?0:spawnRate(g.time)*g.runStats.difficulty.spawnMultiplier
    this.credit+=g.stats.spawnRate*dt
    const due=Math.floor(this.credit);this.credit-=due
    const accepted=Math.max(0,Math.min(due,balance.cap-g.zombies.size-this.pending))
    const blocked=due-accepted
    g.stats.attempted+=due;g.stats.blocked+=blocked;this.queued+=accepted
    this.retry-=dt
    if(!solo && this.retry<=0 && this.queued && this.portals.length<timing.maxPortals){
      if(!this.desired){
        const skin=this.composition(), def=summons[skin]
        this.desired={skin,size:Math.min(def.max,Math.floor(def.min+this.random()*(def.max-def.min+1)*(1+g.runStats.difficulty.density)))}
      }
      const {skin,size}=this.desired
      if(this.queued>=size || g.zombies.size+this.pending>=balance.cap){
        const n=Math.min(size,this.queued)
        let placed=0
        for(let k=n;k>0;k--)if(this.request(skin,k,swipe)){placed=k;break}
        this.queued-=placed;this.retry=placed ? .016 : .15
        if(placed)this.desired=null
      }
    }
    for(let i=this.portals.length-1;i>=0;i--){
      const p=this.portals[i],def=summons[p.skin]
      p.age+=dt*p.pace;p.elapsed+=dt
      if(p.state==='OPENING'&&p.age>=timing.open/def.speed){p.state='SUMMONING';p.age=0}
      if(p.state==='SUMMONING'){
        while(p.next<p.targets.length&&p.age>=emergenceTime(p.skin,p.next)+timing.arrival){
          const t=p.targets[p.next++]
          if(g.zombies.size<balance.cap&&this.ground(t,p.skin,footprint(p.skin))&&!this.occupied(t,footprint(p.skin))){
            const z=g.spawn(def.type,t.x,t.y,undefined,p.skin)
            g.grid.insert(z)
          }else if(p.skin!=='boss')this.queued++
        }
        if(p.next===p.targets.length){p.state='CLOSING';p.age=0}
      }
      if((p.state==='CLOSING'&&p.age>=timing.close/def.speed)||p.elapsed>timing.timeout){
        if(p.skin!=='boss')this.queued+=p.targets.length-p.next
        p.state='COMPLETED';this.portals.splice(i,1);this.pool.push(p)
      }
    }
    return g.zombies.size>=balance.cap ? blocked : 0
  }
}
