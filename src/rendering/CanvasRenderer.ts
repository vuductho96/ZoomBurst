import { VfxManager } from './VfxManager'
import type { VfxQuality } from '../config/vfx'
import { balance, types } from '../config/balance'
import type { Feedback, Game, Zombie } from '../core/Game'
import { type Point } from '../core/geometry'
import { emergenceTime, summons, timing } from '../spawn/SpawnDirector'
import durations from '../spawn/portalTiming.json'
import encounterTiming from './encounterTiming.json'

const TAU = Math.PI * 2
function artwork(name: string) {
  const image = new Image()
  image.src = import.meta.env.BASE_URL + 'art/' + name + '.webp'
  return image
}
const portalSheets={opening:artwork('portal-opening'),close:artwork('portal-close')}
type EncounterClip = keyof typeof encounterTiming
const encounterSheets = Object.fromEntries((Object.keys(encounterTiming) as EncounterClip[]).map(name => {
  let total = 0
  return [name, { image: artwork(name), ends: encounterTiming[name].map(ms => total += ms / 1000), duration: total }]
})) as Record<EncounterClip, { image: HTMLImageElement; ends: number[]; duration: number }>
const soulLifetime = .85
function portalFrame(sequence:keyof typeof durations,progress:number){
  const ms=durations[sequence]
  let remaining=progress*ms.reduce((sum,v)=>sum+v,0)
  for(let i=0;i<ms.length;i++)if((remaining-=ms[i])<0)return i
  return ms.length-1
}
const normalSkins = ['normal','imp','normal','saint','queen'] as const
const monsters = {
  normal: artwork('normal'), imp: artwork('imp'), runner: artwork('runner'),
  tank: artwork('tank'), exploder: artwork('exploder'), queen: artwork('queen'), saint: artwork('saint'),
  boss: encounterSheets['boss-idle'].image,
}

export class CanvasRenderer {
  private readonly ctx: CanvasRenderingContext2D
  private readonly backdrop = document.createElement('canvas')
  private backdropName = ''
  private stageArt:HTMLImageElement | null = null
  private readonly vfx: VfxManager
  private readonly departures: (Point & { clip: 'soul-death' | 'boss-death'; elapsed: number })[] = []
  private cssWidth = 640
  private cssHeight = 480
  scale = 1
  reduced = false
  screenShake = true
  vfxQuality: VfxQuality = 'High'
  frameTime = 16
  get particleCount() { return this.vfx.particleCount }

  constructor(readonly canvas: HTMLCanvasElement, private readonly game: Game) {
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.vfx = new VfxManager(this.ctx, game)
    this.refreshBackdrop()
  }
  resize() {
    const box = this.canvas.getBoundingClientRect()
    this.cssWidth = Math.max(1, box.width)
    this.cssHeight = Math.max(1, box.height)
    this.scale = Math.min(this.cssWidth / 640, this.cssHeight / 480)
    const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2300000 / (this.cssWidth * this.cssHeight)))
    this.canvas.width = Math.round(this.cssWidth * dpr)
    this.canvas.height = Math.round(this.cssHeight * dpr)
    this.game.resize(this.cssWidth / this.scale, this.cssHeight / this.scale)
    this.paintBackdrop()
  }
  worldToScreen(x: number, y: number): Point {
    const box = this.canvas.getBoundingClientRect()
    return { x: box.left + x * this.scale, y: box.top + y * this.scale }
  }
  screenToWorld(x: number, y: number): Point {
    const box = this.canvas.getBoundingClientRect()
    return { x: (x - box.left) / this.scale, y: (y - box.top) / this.scale }
  }
  clear() {
    this.vfx.clear()
    this.departures.length = 0
  }
  feedback(event: Feedback) {
    if (event.kind === 'bossEntrance') this.clear()
    this.vfx.feedback(event)
    if (event.kind !== 'death' || (event.skin !== 'boss' && event.enemy !== 'normal')) return
    if (this.departures.length >= (this.reduced ? 10 : 36)) {
      const oldestSoul = this.departures.findIndex(effect => effect.clip === 'soul-death')
      if (oldestSoul >= 0) this.departures.splice(oldestSoul, 1)
    }
    this.departures.push({ x: event.x, y: event.y, clip: event.skin === 'boss' ? 'boss-death' : 'soul-death', elapsed: 0 })
  }

  private paintBackdrop() {
    const layer = this.backdrop
    layer.width = Math.ceil(this.cssWidth)
    layer.height = Math.ceil(this.cssHeight)
    const c = layer.getContext('2d')!
    const w = this.game.width, h = this.game.height
    c.scale(this.scale, this.scale)
    if (this.stageArt?.complete && this.stageArt.naturalWidth) {
      const width = Math.max(w, h * 1.45), height = h
      c.drawImage(this.stageArt, (w-width)/2, (h-height)/2, width, height)
      return
    }
    const floor = c.createRadialGradient(w * 0.5, h * 0.45, 8, w * 0.5, h * 0.45, Math.hypot(w, h) * 0.57)
    floor.addColorStop(0, '#1d271f'); floor.addColorStop(1, '#101411')
    c.fillStyle = floor; c.fillRect(0, 0, w, h)
    c.strokeStyle = '#29362b'; c.lineWidth = 0.65; c.beginPath()
    for (let x = w / 2 % 32; x < w; x += 32) { c.moveTo(x, 0); c.lineTo(x, h) }
    for (let y = h / 2 % 32; y < h; y += 32) { c.moveTo(0, y); c.lineTo(w, y) }
    c.stroke()
    c.strokeStyle = '#495044'; c.setLineDash([4, 7]); c.strokeRect(13, 13, w - 26, h - 26); c.setLineDash([])
    c.fillStyle = '#3b483b'
    for (let x = 29; x < w - 25; x += 95) {
      c.fillRect(x, 8, 24, 2); c.fillRect(x, h - 10, 24, 2)
    }
    c.strokeStyle = '#93936b'; c.lineWidth = 2
    for (const x of [18, w - 18]) for (const y of [18, h - 18]) {
      c.beginPath()
      c.moveTo(x, y + (y < h / 2 ? 14 : -14))
      c.lineTo(x, y)
      c.lineTo(x + (x < w / 2 ? 14 : -14), y)
      c.stroke()
    }
    c.strokeStyle = '#333f32'; c.lineWidth = 1
    c.beginPath(); c.arc(w / 2, h / 2, 64, 0, TAU); c.stroke()
    c.beginPath(); c.arc(w / 2, h / 2, 75, 0, TAU); c.stroke()
    c.beginPath(); c.moveTo(w / 2 - 12, h / 2); c.lineTo(w / 2 + 12, h / 2)
    c.moveTo(w / 2, h / 2 - 12); c.lineTo(w / 2, h / 2 + 12); c.stroke()
  }

  private refreshBackdrop() {
    const source = this.game.director.map.config.background
    if (source === this.backdropName) return
    this.backdropName = source
    this.stageArt = artwork(source)
    this.stageArt.onload = () => this.paintBackdrop()
    this.paintBackdrop()
  }

  draw(dt: number, hover: Point | null, active: Point | null) {
    this.refreshBackdrop()
    const c = this.ctx, b = this.canvas
    if (this.game.state !== 'PLAYING' && this.game.state !== 'VICTORY' && this.game.state !== 'GAME_OVER') dt = 0
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.drawImage(this.backdrop, 0, 0, b.width, b.height)
    const sx = b.width / this.game.width, sy = b.height / this.game.height
    this.vfx.quality = this.vfxQuality
    this.vfx.reduced = this.reduced
    this.vfx.screenShake = this.screenShake
    this.vfx.update(dt,this.frameTime)
    c.setTransform(sx,0,0,sy,this.vfx.shakeX,this.vfx.shakeY)
    this.vfx.drawGround()
    this.drawPortals()
    const frozen = this.game.skills.frozen
    for (const zombie of this.game.zombies.values()) this.zombie(zombie, frozen)
    for (let i = this.departures.length - 1; i >= 0; i--) {
      const effect = this.departures[i]
      effect.elapsed += dt
      const boss = effect.clip === 'boss-death'
      const duration = boss ? encounterSheets[effect.clip].duration : soulLifetime
      if (effect.elapsed >= duration) {
        this.departures.splice(i, 1)
        continue
      }
      const progress = effect.elapsed / duration
      c.globalAlpha = boss ? 1 : Math.min(1, (1 - progress) * 2.6)
      this.drawEncounter(effect.clip, encounterSheets[effect.clip].duration * progress,
        effect.x, effect.y + (boss ? 10 : 10 - progress * 14), boss ? this.bossSize : 27)
      c.globalAlpha = 1
    }
    this.vfx.drawAir()
    this.vfx.drawCursor(hover,active)
  }

  private drawPortals(){
    const c=this.ctx
    for(const p of this.game.director.portals){
      const def=summons[p.skin], opening=p.state==='OPENING', closing=p.state==='CLOSING'
      const progress=opening?p.age*def.speed/timing.open:closing?p.age*def.speed/timing.close:1
      const seq=closing?'close':'opening',size=def.portal*2.5
      if (p.skin === 'boss' && !closing && !this.reduced) {
        const glow = c.createRadialGradient(p.x, p.y, 4, p.x, p.y, 112)
        glow.addColorStop(0, '#b837b6b0'); glow.addColorStop(.5, '#5a14617a'); glow.addColorStop(1, '#5a146100')
        c.save()
        c.translate(p.x,p.y)
        c.scale(1,.55)
        c.translate(-p.x,-p.y)
        c.globalAlpha = .35 + Math.min(1,progress) * .55
        c.fillStyle=glow
        c.fillRect(p.x-112,p.y-112,224,224)
        c.restore()
      }
      const stamp=(sheet:keyof typeof durations,frame:number,alpha:number)=>{
        const img=portalSheets[sheet]
        if(!img.naturalWidth)return
        c.globalAlpha=alpha
        c.drawImage(img,frame%6*192,Math.floor(frame/6)*108,192,108,p.x-size*.5,p.y-size*.34,size,size*.5625)
      }
      if(closing&&progress<.25)stamp('opening',29,1-progress*4)
      stamp(seq,portalFrame(seq,progress),closing?Math.min(1,progress*4):1)
      c.globalAlpha=1
      if(p.state!=='SUMMONING')continue
      for(let i=p.next;i<p.targets.length;i++){
        const t=(p.age-emergenceTime(p.skin,i))/timing.arrival
        if(t<0||t>=1)continue
        const dst=p.targets[i], s=(p.skin==='boss'?this.bossSize:50.4*types[def.type].size)*(.45+.55*t)
        const x=p.x+(dst.x-p.x)*t,y=p.y+(dst.y-p.y)*t
        c.globalAlpha=t;const sprite=monsters[p.skin]
        if(p.skin==='boss')this.drawEncounter('boss-idle',0,x,y+10,s)
        else if(sprite.naturalWidth)c.drawImage(sprite,0,0,128,128,x-s*.5,y-s*.55+6*(1-t),s,s)
        if(!this.reduced && this.frameTime<25){
          for(let j=0;j<(def.boss?8:3);j++){c.fillStyle='#f4beff';c.fillRect(x+Math.cos(j*2)*t*14,y-t*(10+j),2,2)}
        }
        c.globalAlpha=1
      }
    }
  }
  private get bossSize() { return 156 * this.game.director.map.bossScale }
  private drawEncounter(clip: EncounterClip, elapsed: number, x: number, footY: number, size: number) {
    const { image, ends, duration } = encounterSheets[clip]
    if (!image.naturalWidth) return
    const frame = ends.findIndex(end => end > (elapsed % duration))
    this.ctx.drawImage(image, frame % 6 * 160, Math.floor(frame / 6) * 160, 160, 160,
      x - size / 2, footY - size * .9, size, size)
  }
  private zombie(z: Zombie, frozen: boolean) {
    const c = this.ctx, s = types[z.type].size
    if (z.skin === 'boss') {
      c.fillStyle = '#030106b0'
      c.beginPath(); c.ellipse(z.x, z.y + 10, 35, 9, 0, 0, TAU); c.fill()
      const healing = this.game.bossHealStarted >= 0
      const clip = healing ? 'boss-heal' : !frozen && Math.hypot(z.vx, z.vy) > 6 ? 'boss-move' : 'boss-idle'
      const time = frozen ? this.game.skills.freezeStarted : this.game.time
      const clock = this.reduced ? 0 : healing
        ? Math.min(.999, (this.game.time-this.game.bossHealStarted)/balance.boss.healTime)*encounterSheets[clip].duration : time
      this.drawEncounter(clip, Math.max(0,clock), z.x, z.y + 10, this.bossSize)
      if (frozen) {
        c.strokeStyle = '#a8e8ff'; c.beginPath(); c.ellipse(z.x, z.y + 10, 40, 13, 0, 0, TAU); c.stroke()
      }
      return
    }
    const t = (frozen ? this.game.skills.freezeStarted : this.game.time) * (z.type === 'runner' ? 19 : 11) + z.phase
    const sprite = monsters[z.skin ?? (z.type === 'normal' ? normalSkins[z.id % normalSkins.length] : z.type)]
    const clock = this.reduced ? z.phase : (frozen ? this.game.skills.freezeStarted : this.game.time) + z.phase
    const frame = Math.floor(clock * 10) % 30
    // At stress-test densities, batch plain atlas blits for healthy, unaffected mobs.
    if (this.game.zombies.size >= 230 && z.hp === z.maxHp && z.type !== 'tank' && sprite.naturalWidth) {
      c.drawImage(sprite,frame%10*128,Math.floor(frame/10)*128,128,128,z.x-25.2*s,z.y-27.6*s,50.4*s,50.4*s)
      if(frozen)this.vfx.frozenCrowd(z.x,z.y,s)
      return
    }
    c.fillStyle = '#09050b88'; c.beginPath(); c.ellipse(z.x, z.y + 17 * s, 13 * s, 4 * s, 0, 0, TAU); c.fill()
    const recoil = this.reduced ? 0 : Math.max(0, 1 - (this.game.time-z.hit)/.13)
    c.save(); c.translate(z.x + 2*s*recoil*Math.cos(z.phase), z.y + (Math.sin(t)-3*recoil) * s); c.rotate(z.vx * 0.0025 + Math.sin(t) * 0.055); c.scale(s, s)
    if (sprite.complete && sprite.naturalWidth) {
      c.drawImage(sprite, frame % 10 * 128, Math.floor(frame / 10) * 128, 128, 128, -25.2,-27.6,50.4,50.4)
    } else {
    c.fillStyle = '#202d23'; c.fillRect(-6, 4, 4, 7 + Math.sin(t) * 2); c.fillRect(2, 4, 4, 7 - Math.sin(t) * 2)
    c.fillStyle = z.type === 'tank' ? '#314d4b' : z.type === 'exploder' ? '#784027' : '#45533b'
    c.fillRect(-7, -3, 14, 10)
    c.fillStyle = this.game.time - z.hit < 0.08 ? '#fff4d1' : types[z.type].color
    c.fillRect(-10, -3, 4, 7); c.fillRect(6, -3, 4, 7)
    const width = z.type === 'runner' ? 13 : 16
    c.fillRect(-width / 2, -13, width, 12)
    c.fillStyle = z.type === 'exploder' ? '#fff1a0' : '#26382a'
    c.fillRect(-5, -9, 3, 3); c.fillRect(2, -9, 3, 3)
    c.fillStyle = '#43553b'; c.fillRect(-2, -4, 4, 2)
    }
    if (frozen) {
      this.vfx.frozenArmor(this.game.time-this.game.skills.freezeStarted)
    }
    if (z.type === 'tank' || z.hp < z.maxHp) {
      c.translate(0,-11); c.fillStyle = '#1b211e'; c.fillRect(-9, -18, 18, 3)
      c.fillStyle = z.type === 'tank' ? '#eac079' : '#d89799'; c.fillRect(-9, -18, 18 * z.hp / z.maxHp, 3)
    }
    c.restore()
  }
  ribbonSample(point: Point, time: number, start: boolean) {
    this.vfx.sample(point,time,start)
  }
}
