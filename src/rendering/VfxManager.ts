import { vfxPresets, type VfxQuality } from '../config/vfx'
import { skills, type SkillId } from '../config/skills'
import type { Feedback, Game, Zombie } from '../core/Game'
import type { Point } from '../core/geometry'
import { CombatLayers } from './CombatLayers'

const tau = Math.PI * 2
const cell = 96
const meterDash = [9,4]
const solid: number[] = []
const effects = {
  swipe: { palette: ['#fff7db', '#ffca7f', '#ef599e'], life: .15, bits: 5 },
  fire: { palette: ['#fff3cf', '#ff9d34', '#df3017'], life: .64, bits: 30 },
  shock: { palette: ['#effdff', '#70d8ff', '#2569ed'], life: .30, bits: 9 },
  frost: { palette: ['#efffff', '#8af8ff', '#477cff'], life: .45, bits: 13 },
  blood: { palette: ['#ffb4cf', '#eb3168', '#730b3a'], life: .58, bits: 16 },
  chain: { palette: ['#fff6c7', '#ffce71', '#b94c2b'], life: .33, bits: 9 },
  stone: { palette: ['#fdf0d2', '#d59a69', '#6b4268'], life: .58, bits: 18 },
  soul: { palette: ['#f0fff8', '#bca6ff', '#7955d7'], life: .42, bits: 8 },
} as const
type Effect = keyof typeof effects
const effectNames = Object.keys(effects) as Effect[]
const stampIndices = Object.fromEntries(effectNames.map((effect, i) => [effect, i])) as Record<Effect, number>
const deathEffect: Record<Zombie['type'],Effect> = { normal:'soul', runner:'swipe', tank:'stone', exploder:'fire' }

interface Timed { age: number; life: number }
interface Burst extends Timed, Point { radius: number; effect: Effect; intensity: number; seed: number }
interface Spark extends Timed, Point { vx: number; vy: number; gravity: number; color: string; size: number; diamond: boolean }
interface Link extends Timed, Point { toX: number; toY: number; effect: 'shock' | 'chain'; seed: number; width: number }
interface Caption extends Timed, Point { value: string; color: string }
interface Sample extends Point { time: number; speed: number }

/** A bounded active list with stable order, recycling expired records. */
class EffectPool<T extends Timed> {
  readonly live: T[] = []
  private readonly free: T[] = []
  take(limit: number, priority = false): T | undefined {
    if (this.live.length >= limit) {
      if (!priority) return
      const recycled = this.live.shift()!
      this.live.push(recycled)
      recycled.age = 0
      return recycled
    }
    const effect = this.free.pop() ?? {} as T
    effect.age = 0
    this.live.push(effect)
    return effect
  }
  advance(dt: number, limit: number) {
    const length = this.live.length
    let kept = 0
    for (let i=0; i<length; i++) {
      const effect = this.live[i]
      effect.age += dt
      if (effect.age < effect.life && kept < limit) this.live[kept++] = effect
      else this.free.push(effect)
    }
    this.live.length = kept
  }
  clear() {
    for (const effect of this.live) this.free.push(effect)
    this.live.length = 0
  }
}

/** Shared premultiplied-looking falloffs. Each stamp ends well before its tile border. */
function buildAtlas() {
  const sheet = document.createElement('canvas')
  sheet.width = cell * effectNames.length
  sheet.height = cell
  const ctx = sheet.getContext('2d')!
  for (let i=0; i<effectNames.length; i++) {
    const x = cell*(i+.5), y = cell*.5
    const [light, color, edge] = effects[effectNames[i]].palette
    const glow = ctx.createRadialGradient(x,y,0,x,y,cell*.48)
    glow.addColorStop(0,light)
    glow.addColorStop(.19,color+'db')
    glow.addColorStop(.48,edge+'74')
    glow.addColorStop(1,edge+'00')
    ctx.fillStyle = glow
    ctx.fillRect(i*cell,0,cell,cell)
  }
  const art = new Image()
  art.onload = () => {
    const tile = document.createElement('canvas')
    tile.width = tile.height = cell
    const paint = tile.getContext('2d')!
    const mask = paint.createRadialGradient(cell/2,cell/2,8,cell/2,cell/2,cell*.43)
    mask.addColorStop(0,'#fff')
    mask.addColorStop(.5,'#fffc')
    mask.addColorStop(1,'#fff0')
    const elements = ['fire','shock','frost'] as const
    elements.forEach((effect,index) => {
      paint.clearRect(0,0,cell,cell)
      paint.drawImage(art,index*64,0,64,64,0,0,cell,cell)
      paint.globalCompositeOperation='destination-in'
      paint.fillStyle=mask;paint.fillRect(0,0,cell,cell)
      paint.globalCompositeOperation='source-over'
      ctx.globalAlpha=.5
      ctx.drawImage(tile,stampIndices[effect]*cell,0)
    })
    ctx.globalAlpha=1
  }
  art.src=import.meta.env.BASE_URL+'art/spell-motes.webp'
  return sheet
}

function buildIceArmor() {
  const canvas = document.createElement('canvas')
  canvas.width = 72; canvas.height = 64
  const c=canvas.getContext('2d')!
  c.scale(2,2);c.translate(18,16)
  for (const [x,y,size] of [[-9,9,12],[7,9,15],[1,8,20]]) {
    c.fillStyle='#7fceff71';c.strokeStyle='#b9edffd0';c.lineWidth=.8
    c.beginPath();c.moveTo(x-size*.61,y);c.lineTo(x-size*.23,y-size)
    c.lineTo(x+size*.17,y-size*.76);c.lineTo(x+size*.51,y);c.closePath();c.fill();c.stroke()
    c.beginPath();c.moveTo(x-size*.23,y-size);c.lineTo(x,y);c.stroke()
  }
  return canvas
}

export class VfxManager {
  private readonly atlas = buildAtlas()
  private readonly iceArmor = buildIceArmor()
  private readonly layers: CombatLayers
  private readonly bursts = new EffectPool<Burst>()
  private readonly sparks = new EffectPool<Spark>()
  private readonly links = new EffectPool<Link>()
  private readonly captions = new EffectPool<Caption>()
  private readonly trail: Sample[] = Array.from({length:48},()=>({x:0,y:0,time:0,speed:0}))
  private trailStart = 0
  private trailCount = 0
  private readonly castLabel = { text: '', color: '', life: 0 }
  private shimmerAge = 0
  private stress = 0
  private recovery = 0
  private shake = 0
  private shakePhase = 0
  private groundClocks = new WeakMap<object, number>()
  quality: VfxQuality = 'High'
  reduced = false
  screenShake = true
  constructor(private readonly ctx: CanvasRenderingContext2D, private readonly game: Game) {
    this.layers = new CombatLayers(ctx)
  }
  get particleCount() { return this.sparks.live.length }
  get shakeX() { return this.shakePower * Math.cos(this.shakePhase * 99) }
  get shakeY() { return this.shakePower * Math.sin(this.shakePhase * 107) }
  private get shakePower() { return this.reduced || !this.screenShake ? 0 : this.shake * this.shake }
  private get preset() {
    const index = this.quality === 'Ultra' ? 3 : this.quality === 'High' ? 2 : this.quality === 'Medium' ? 1 : 0
    if (this.reduced || this.stress === 2) return vfxPresets.Low
    const effective = Math.max(0,index-this.stress)
    return effective === 3 ? vfxPresets.Ultra : effective === 2 ? vfxPresets.High : effective === 1 ? vfxPresets.Medium : vfxPresets.Low
  }

  clear() {
    this.bursts.clear(); this.sparks.clear(); this.links.clear(); this.captions.clear()
    this.trailCount = this.shake = this.castLabel.life = 0
    this.groundClocks = new WeakMap()
  }
  update(dt: number, frameMs: number) {
    const target = frameMs > 30 || this.game.zombies.size >= 500 ? 2
      : frameMs > 22 || this.game.zombies.size >= 280 ? 1 : 0
    if (target > this.stress) { this.stress = target; this.recovery = 0 }
    else if (target < this.stress && (this.recovery += dt) >= .8) { this.stress--; this.recovery = 0 }
    else if (target === this.stress) this.recovery = 0
    this.shake = Math.max(0,this.shake-dt*6)
    this.shakePhase += dt
    this.shimmerAge += dt
    this.castLabel.life -= dt
    const preset = this.preset
    this.bursts.advance(dt,preset.impacts)
    this.links.advance(dt,preset.arcs)
    this.sparks.advance(dt,preset.particles)
    this.captions.advance(dt,preset.labels)
    for (const spark of this.sparks.live) {
      spark.x += spark.vx*dt
      spark.y += spark.vy*dt
      spark.vy += spark.gravity*dt
    }
  }

  feedback(event: Feedback) {
    switch (event.kind) {
      case 'skillCast':
        this.castLabel.text = skills[event.skill].name.toUpperCase()
        this.castLabel.color = skills[event.skill].visual.color
        this.castLabel.life = .7
        break
      case 'meteorImpact':
        this.impact(event,'fire',event.radius,3)
        this.shake = Math.max(this.shake,1.7)
        break
      case 'thunderStrike':
        this.link(event.from,event.to,'shock',1)
        this.impact(event.to,'shock',26,1)
        break
      case 'chainLink':
        this.link(event.from,event.to,'chain',Math.min(3,1+event.generation*.24))
        break
      case 'lightning':
        if (event.end) this.link(event,event.end,'shock',.75)
        break
      case 'runnerDash':
        this.impact(event.from,'soul',18,.5,Math.atan2(event.from.y-event.to.y,event.from.x-event.to.x))
        break
      case 'bossArrival':
        this.impact(event,'blood',106,2)
        break
      case 'hit':
        this.impact(event,'swipe',event.critical?27:15,event.critical?1.6:.55,event.direction)
        if (event.critical || this.preset.detail >= 1) this.caption(event,(event.critical?'CRIT ':'')+'−'+Number(event.value.toFixed(2)),'#f8eee0')
        break
      case 'death': {
        const boss = event.skin === 'boss'
        const effect = boss ? 'blood' : event.frozen ? 'frost' : deathEffect[event.enemy ?? 'normal']
        const intensity = boss ? 4 : event.critical || (event.chainSize ?? 0) >= 12 ? 2 : 1
        this.impact(event,effect,boss?125:event.enemy==='exploder'?64:event.enemy==='tank'?42:25,intensity,event.direction)
        this.caption(event,'◆ +'+Number(event.value.toFixed(2)),'#f6c67a',boss)
        if (boss) this.shake = Math.max(this.shake,1.6)
        break
      }
      case 'blast':
        if (event.color && event.critical) this.impact(event,'chain',Math.min(70,event.radius ?? 30),1.7)
        break
    }
  }

  private visible(x: number, y: number, pad: number) {
    return x >= -pad && x <= this.game.width+pad && y >= -pad && y <= this.game.height+pad
  }
  private caption(p: Point, value: string, color: string, priority = false) {
    if (this.captions.live.some(label=>label.age<.12 && Math.abs(label.x-p.x)<18 && Math.abs(label.y-p.y)<14)) return
    const label = this.captions.take(this.preset.labels,priority)
    if (label) { label.x=p.x; label.y=p.y; label.life=.57; label.value=value; label.color=color }
  }
  private impact(p: Point, effect: Effect, radius: number, intensity: number, direction?: number) {
    if (!this.visible(p.x,p.y,radius)) return
    const preset = this.preset, style = effects[effect]
    const burst = this.bursts.take(preset.impacts,intensity>=3)
    if (burst) {
      burst.x=p.x; burst.y=p.y; burst.effect=effect; burst.radius=radius; burst.intensity=intensity
      burst.seed=direction ?? p.x*.047+p.y*.061
      burst.life=effect==='fire' && intensity>=3?1.45:effect==='blood' && intensity>=4?1.9:style.life
    }
    const count = Math.ceil(style.bits*preset.emission*Math.min(1.55,intensity))
    for (let i=0; i<count; i++) {
      const spark = this.sparks.take(preset.particles)
      if (!spark) break
      const angle = direction === undefined ? Math.random()*tau : direction+(Math.random()-.5)*2.25
      const speed = (24+Math.random()*100)*Math.min(1.8,intensity+.5)
      spark.x=p.x; spark.y=p.y; spark.vx=Math.cos(angle)*speed; spark.vy=Math.sin(angle)*speed
      spark.gravity=effect==='fire'||effect==='stone'?120 : effect==='soul' ? -34 : 16
      spark.life=(.16+Math.random()*.33)*Math.min(1.4,intensity+.65)
      spark.color=style.palette[i%3]
      spark.size=(.8+Math.random()*2.3)*(effect==='stone'?1.6:1)
      spark.diamond=effect==='stone'||effect==='frost'
    }
  }
  private link(from: Point, to: Point, effect: Link['effect'], width: number) {
    if (!this.visible(from.x,from.y,160) && !this.visible(to.x,to.y,160)) return
    if (effect==='chain' && this.stress && this.links.live.some(link =>
      link.effect===effect && link.age<.05 && link.x===from.x && link.y===from.y)) return
    const link = this.links.take(this.preset.arcs,effect==='shock')
    if (!link) return
    link.x=from.x; link.y=from.y; link.toX=to.x; link.toY=to.y
    link.effect=effect; link.width=width; link.life=effect==='shock'?.23:.18
    link.seed=from.x*.13+to.y*.067
  }

  private stamp(effect: Effect, x: number, y: number, width: number, height = width) {
    this.ctx.drawImage(this.atlas,stampIndices[effect]*cell,0,cell,cell,x-width/2,y-height/2,width,height)
  }
  private ellipse(x: number,y: number,radius: number,depth = 1) {
    const c=this.ctx
    c.beginPath(); c.ellipse(x,y,radius,radius*depth,0,0,tau)
  }

  drawGround() {
    const c=this.ctx, g=this.game
    c.save()
    for (const zone of g.zones) {
      if (!this.visible(zone.x,zone.y,zone.radius)) continue
      if (zone.kind==='gravity') {
        let start=this.groundClocks.get(zone)
        if (start===undefined) { start=g.time; this.groundClocks.set(zone,start) }
        const opacity=Math.min(1,(g.time-start+.05)*10,Math.max(0,(zone.until-g.time)*5))
        this.bloodWell(zone.x,zone.y,zone.radius,g.time,opacity)
      } else {
        const toxic=zone.kind==='toxic'
        c.globalAlpha=.4
        c.fillStyle=toxic?'#49632170':'#881e164f'
        this.ellipse(zone.x,zone.y,zone.radius);c.fill()
        c.lineWidth=1
        c.strokeStyle=toxic?'#b9d672':'#f07e44';c.stroke()
      }
    }
    c.globalAlpha=1
    const meteor=g.skills.meteor
    if (meteor) {
      const charge=Math.max(0,1-(meteor.at-g.time)/(meteor.at-meteor.started))
      c.globalAlpha=.8
      this.stamp('fire',meteor.x,meteor.y,meteor.radius*1.42,meteor.radius*.77)
      c.strokeStyle='#d77953'; c.lineWidth=1.3;c.globalAlpha=.28+charge*.43
      c.setLineDash(meterDash);c.lineDashOffset=-charge*39
      this.ellipse(meteor.x,meteor.y,meteor.radius);c.stroke()
      c.setLineDash(solid);this.ellipse(meteor.x,meteor.y,9+charge*5);c.stroke()
      c.lineWidth=2
      for(let i=0;i<4;i++){
        const angle=i*tau/4+charge*.28
        c.beginPath();c.arc(meteor.x,meteor.y,meteor.radius*.78,angle,angle+.28+charge*.45);c.stroke()
      }
    }
    for (const hit of this.bursts.live) {
      if (!this.visible(hit.x,hit.y,hit.radius*2)) continue
      this.layers.draw(hit.effect,'ground',hit.x,hit.y,hit.radius*.73,hit.age/hit.life,hit.seed,this.preset.detail,this.reduced)
    }
    const freezeT=(g.time-g.skills.freezeStarted)/skills.freeze.visual.waveDuration
    if(g.skills.frozen&&freezeT<1){
      const x=g.width/2,y=g.height/2,r=5+Math.hypot(x,y)*freezeT
      c.globalAlpha=(1-freezeT)*.74;c.strokeStyle='#b7efff';c.lineWidth=2.2
      for(let i=0;i<12;i++){
        const a=i*tau/12
        c.beginPath();c.arc(x,y,r,a,a+.36+.07*Math.sin(i*3.7));c.stroke()
      }
      if(this.preset.detail){
        for(let i=0;i<14;i++){
          const a=i*tau/14+Math.sin(i*4.13)*.14
          const spread=r*(.90+Math.sin(i*1.8)*.095)
          const px=x+Math.cos(a)*spread,py=y+Math.sin(a)*spread
          if(this.visible(px,py,22))this.layers.draw('frost','air',px,py,9+(i*7%11),freezeT,i*.63,this.preset.detail,this.reduced)
        }
      }
    }
    c.restore()
  }

  private bloodWell(x: number,y: number,r: number,time: number,opacity: number) {
    const c=this.ctx
    c.save()
    c.globalAlpha=opacity*.36;c.fillStyle='#240914'
    this.ellipse(x,y,r*.97,.91);c.fill()
    this.stamp('blood',x,y,r*1.6,r*1.43)
    c.translate(x,y);c.scale(1,.91);c.rotate(time*1.9)
    for(let i=0;i<=this.preset.detail;i++){
      c.rotate(tau/(this.preset.detail+1))
      c.globalAlpha=opacity*(.5+i*.08);c.strokeStyle='#ad174d';c.lineWidth=r*.085
      c.beginPath();c.moveTo(r*.97,0)
      c.bezierCurveTo(r*.55,r*.84,-r*.82,r*.62,-r*.51,-r*.02)
      c.bezierCurveTo(-r*.39,-r*.38,r*.22,-r*.39,r*.2,r*.02)
      c.stroke()
      c.strokeStyle='#ff8da4';c.lineWidth=1.2;c.stroke()
    }
    c.globalAlpha=opacity*.9;this.stamp('blood',0,0,r*.52)
    this.layers.draw('blood','air',0,0,r*.54,(time*.87)%1,time*.9,this.preset.detail,this.reduced)
    c.restore()
  }

  frozenArmor(age: number) {
    if (age<0) return
    const grow=Math.min(1,.35+age*8)
    this.ctx.drawImage(this.iceArmor,-18*grow,9-25*grow,36*grow,32*grow)
  }
  frozenCrowd(x: number,y: number,size: number) {
    this.ctx.drawImage(this.iceArmor,x-18*size,y-16*size,36*size,32*size)
  }

  drawAir() {
    const c=this.ctx
    c.save()
    this.drawMeteor()
    for (const hit of this.bursts.live) this.drawImpact(hit)
    for (const arc of this.links.live) this.drawLink(arc)
    for (const spark of this.sparks.live) {
      if (!this.visible(spark.x,spark.y,spark.size*3)) continue
      c.globalAlpha=(1-spark.age/spark.life)*.85;c.fillStyle=spark.color
      const {x,y,size}=spark
      c.beginPath()
      if (spark.diamond) {
        c.moveTo(x,y-size*1.6);c.lineTo(x+size,y+size);c.lineTo(x-size*.7,y+size*.3);c.closePath()
      } else c.ellipse(x,y,size,size*.62,Math.atan2(spark.vy,spark.vx),0,tau)
      c.fill()
    }
    c.textAlign='center';c.font='700 14px Barlow Condensed, system-ui'
    for (const label of this.captions.live) {
      if (!this.visible(label.x,label.y,40)) continue
      c.globalAlpha=Math.min(1,(1-label.age/label.life)*2.4)
      c.fillStyle=label.color
      c.fillText(label.value,label.x,label.y-8-label.age*34)
    }
    if(this.castLabel.life>0){
      c.globalAlpha=Math.min(1,this.castLabel.life*3)
      c.fillStyle=this.castLabel.color;c.font='700 20px Barlow Condensed, system-ui'
      c.fillText(this.castLabel.text,this.game.width/2,58)
    }
    c.restore()
  }

  private drawMeteor() {
    const m=this.game.skills.meteor
    if (!m) return
    const travel=Math.max(0,1-(m.at-this.game.time)/(m.at-m.started))
    const remaining=1-travel*travel
    const x=m.x-104*remaining,y=m.y-242*remaining
    if(!this.visible(x,y,85))return
    this.layers.meteor(x,y,travel,this.preset.detail)
  }

  private drawImpact(hit: Burst) {
    const {x,y,radius,intensity,effect}=hit
    if(!this.visible(x,y,radius*1.5))return
    const c=this.ctx, f=hit.age/hit.life, alpha=1-f, style=effects[effect]
    const waveTime=effect==='fire'?Math.min(1,f*2.65):f
    const radiusNow=radius*(.19+.81*Math.sqrt(waveTime))
    c.save()
    this.layers.draw(effect,'air',x,y,radius*.81,f,hit.seed,this.preset.detail,this.reduced)
    if (effect==='fire' && intensity>=3 && hit.age<.24) {
      const flash=1-hit.age/.24
      c.globalAlpha=flash*.78
      c.fillStyle='#fff3ca'
      this.ellipse(x,y,Math.max(3,radius*.14*flash),.6);c.fill()
      c.globalAlpha=flash*.66
      c.lineWidth=1.6
      c.strokeStyle='#ffba64'
      for(let i=0;i<8;i++){
        const angle=i*tau/8+hit.seed, dx=Math.cos(angle),dy=Math.sin(angle)*.7
        c.beginPath();c.moveTo(x+dx*radiusNow*.22,y+dy*radiusNow*.22)
        c.lineTo(x+dx*radiusNow*.9,y+dy*radiusNow*.9);c.stroke()
      }
    }
    c.globalAlpha=(1-waveTime)*.8;c.strokeStyle=style.palette[1];c.lineWidth=1+Math.min(2,intensity)*alpha
    if(effect==='swipe'){
      const a=hit.seed
      c.beginPath();c.moveTo(x-Math.cos(a)*radiusNow,y-Math.sin(a)*radiusNow)
      c.lineTo(x+Math.cos(a)*radiusNow,y+Math.sin(a)*radiusNow);c.stroke()
      c.strokeStyle=style.palette[0];c.lineWidth=1;c.stroke()
    }else if(effect==='blood' && intensity>=4){
      this.bloodWell(x,y,radiusNow*.78,hit.seed+hit.age*1.9,alpha*.65)
    }else if(effect==='fire' || effect==='stone'){
      c.save();c.translate(x,y);c.scale(1,.55);c.rotate(hit.seed*.18)
      for(let i=0;i<4;i++){
        const angle=i*tau/4
        c.beginPath();c.arc(0,0,radiusNow,angle,angle+1.1);c.stroke()
      }
      c.restore()
      if(intensity>=3&&this.preset.detail){
        c.globalAlpha=alpha*.5;c.strokeStyle=style.palette[0];c.lineWidth=1
        this.ellipse(x,y,radiusNow*.68,.61);c.stroke()
      }
    }
    c.restore()
  }

  private drawLink(link: Link) {
    const c=this.ctx, t=link.age/link.life, dx=link.toX-link.x,dy=link.toY-link.y
    const len=Math.hypot(dx,dy)||1, nx=-dy/len,ny=dx/len
    const shock=link.effect==='shock'
    const segments=shock?Math.max(4,Math.min(12,Math.round(len/13))):4
    const reached=shock?1:Math.min(1,.42+t*3.4)
    c.globalAlpha=(1-t)*(shock?.92:.53)
    c.beginPath();c.moveTo(link.x,link.y)
    for(let i=1;i<=segments;i++){
      const u=i/segments*reached
      const jitter=i===segments?0:Math.sin(link.seed+i*17.3)*(shock?Math.min(12,len*.16):4)
      c.lineTo(link.x+dx*u+nx*jitter,link.y+dy*u+ny*jitter)
    }
    c.strokeStyle=shock?'#315bf4':'#b85d29';c.lineWidth=link.width*(shock?7:3)
    if(this.preset.detail)c.stroke()
    c.strokeStyle=shock?'#65d6ff':'#ffd08b';c.lineWidth=link.width*(shock?3:1.4);c.stroke()
    c.strokeStyle='#fff9ee';c.lineWidth=1;c.stroke()
    if(!shock && this.preset.detail && t<.7){
      c.globalAlpha=(1-t)*.7
      this.stamp('chain',link.x+dx*reached,link.y+dy*reached,12*link.width)
    }
    if(shock && this.preset.detail && t<.7){
      c.strokeStyle='#83ccff';c.lineWidth=1
      for(let i=1;i<=2;i++){
        const side=i===1?1:-1, u=i/3
        const x=link.x+dx*u,y=link.y+dy*u
        c.beginPath();c.moveTo(x,y);c.lineTo(x+nx*side*13+dx*.06,y+ny*side*13+dy*.06)
        c.lineTo(x+nx*side*21+dx*.13,y+ny*side*21+dy*.13);c.stroke()
      }
    }
  }

  sample(point: Point,time: number,start: boolean) {
    if(start)this.trailCount=0
    if(this.reduced)return
    const prev=this.trailCount?this.trailAt(this.trailCount-1):undefined
    const distance=prev?Math.hypot(point.x-prev.x,point.y-prev.y):0
    if(prev&&distance<1)return
    const speed=prev?distance/Math.max(1,time-prev.time):0
    if(this.trailCount===this.trail.length){
      this.trailStart=(this.trailStart+1)%this.trail.length
      this.trailCount--
    }
    const sample=this.trailAt(this.trailCount++)
    sample.x=point.x;sample.y=point.y;sample.time=time;sample.speed=speed
  }
  private trailAt(index: number) { return this.trail[(this.trailStart+index)%this.trail.length] }
  drawCursor(hover: Point|null,active: Point|null) {
    const c=this.ctx, now=performance.now(), decay=176
    while(this.trailCount&&now-this.trailAt(0).time>decay){
      this.trailStart=(this.trailStart+1)%this.trail.length
      this.trailCount--
    }
    c.save();c.lineCap='round'
    if(!this.reduced){
      for(let i=1;i<this.trailCount;i++){
        const a=this.trailAt(i-1),b=this.trailAt(i),previous=this.trailAt(Math.max(0,i-2))
        const last=i===this.trailCount-1
        const fade=Math.max(0,1-(now-b.time)/decay)
        const width=(4+Math.min(11,b.speed*4.2))*fade*Math.min(1,i/3)
        c.beginPath()
        c.moveTo(i===1?a.x:(previous.x+a.x)*.5,i===1?a.y:(previous.y+a.y)*.5)
        c.quadraticCurveTo(a.x,a.y,last?b.x:(a.x+b.x)*.5,last?b.y:(a.y+b.y)*.5)
        c.globalAlpha=fade*.57;c.lineWidth=width*1.75;c.strokeStyle='#45132e'
        if(this.preset.detail)c.stroke()
        c.globalAlpha=fade*.68;c.lineWidth=width*.93;c.strokeStyle='#ed7091';c.stroke()
        c.globalAlpha=fade*.78;c.lineWidth=width*.43;c.strokeStyle='#ffb47c';c.stroke()
        c.globalAlpha=fade*.94;c.lineWidth=Math.max(.4,width*.19);c.strokeStyle='#fff3d5';c.stroke()
      }
    }
    const p=active??hover
    if(p){
      c.globalAlpha=active?.68:.43;c.strokeStyle=active?'#ffce94':'#d6d0b8';c.lineWidth=1.15
      this.ellipse(p.x,p.y,this.game.cursorRadius);c.stroke()
      if(active){
        c.globalAlpha=.8;this.stamp('swipe',p.x,p.y,19+Math.sin(this.shimmerAge*17)*2)
        c.fillStyle='#fff6dc';this.ellipse(p.x,p.y,2.4);c.fill()
      }
    }
    c.restore()
  }
}
