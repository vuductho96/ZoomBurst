import { skills, type SkillId } from '../config/skills'
import { balance, types } from '../config/balance'
import type { Feedback, Game, Zombie } from '../core/Game'
import { type Point } from '../core/geometry'

interface Particle extends Point { vx: number; vy: number; life: number; max: number; color: string; size: number; smoke: boolean; shard: boolean; soul: boolean }
interface Ring extends Point { time: number; duration: number; radius: number; tier: number; color: string; ice: boolean; crater: boolean }
interface Label extends Point { time: number; text: string; color: string }
const TAU = Math.PI * 2
function artwork(name: string) {
  const image = new Image()
  image.src = import.meta.env.BASE_URL + 'art/' + name + '.webp'
  return image
}
const motes = artwork('spell-motes')
const monsters = {
  normal: artwork('normal'), imp: artwork('imp'), runner: artwork('runner'),
  tank: artwork('tank'), exploder: artwork('exploder'), queen: artwork('queen'), saint: artwork('saint'),
}

export class CanvasRenderer {
  private readonly ctx: CanvasRenderingContext2D
  private readonly backdrop = document.createElement('canvas')
  private readonly cathedral = artwork('cathedral')
  private readonly particles: Particle[] = []
  private readonly pool: Particle[] = []
  private readonly rings: Ring[] = []
  private readonly labels: Label[] = []
  private readonly arcs: { start: Point; end: Point; time: number; duration: number; branching: boolean }[] = []
  private readonly trail: { p: Point; time: number; speed: number }[] = []
  private age = 0
  private shake = 0
  private announce = ''
  private announceTime = 0
  private castLabel: { skill: SkillId; time: number } | null = null
  private cssWidth = 640
  private cssHeight = 480
  scale = 1
  reduced = false
  screenShake = true
  frameTime = 16
  get particleCount() { return this.particles.length }

  constructor(readonly canvas: HTMLCanvasElement, private readonly game: Game) {
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.cathedral.onload = () => this.paintBackdrop()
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
    this.pool.push(...this.particles)
    this.particles.length = this.rings.length = this.labels.length = this.arcs.length = this.trail.length = 0
    this.shake = this.announceTime = 0
    this.castLabel = null
  }
  feedback(event: Feedback) {
    if (event.kind === 'skillCast') {
      this.castLabel = { skill: event.skill, time: 0.85 }
      return
    }
    if (event.kind === 'meteorImpact') {
      const visual = skills.meteor.visual
      this.addRing(event, event.radius, visual.impactDuration, visual.color, 3, false, true)
      this.sparks(event, visual.color, 3, false)
      this.shake = Math.max(this.shake, visual.shake)
      return
    }
    if (event.kind === 'thunderStrike') {
      const visual = skills.thunder.visual
      if (this.arcs.length < (this.reduced ? 14 : 32)) {
        this.arcs.push({ start: event.from, end: event.to, time: visual.arcDuration, duration: visual.arcDuration, branching: true })
      }
      this.addRing(event.to, 18, .19, '#7cdcff', 0, true)
      this.sparks(event.to, visual.color, 0, true)
      return
    }
    if (event.kind === 'announce') {
      this.announce = event.text ?? ''
      this.announceTime = [...balance.chainLabels.values()].includes(event.text ?? '') ? .72 : 0
      const count = event.value ?? 0
      const fx = balance.destructionFx
      const tier = count >= fx.massiveCount ? 3 : count >= fx.largeCount ? 2 : count >= fx.mediumCount ? 1 : 0
      this.shake = Math.max(this.shake, fx.shake[tier])
      
    }
    if (event.kind === 'lightning' && event.end && this.arcs.length < 30) {
      this.arcs.push({ start: { x: event.x, y: event.y }, end: { x: event.end.x, y: event.end.y }, time: 0.2, duration: 0.2, branching: false })
    }
    if (event.kind === 'hit') this.addRing(event, event.critical ? 23 : 11, .13, event.critical ? '#ffee72' : '#fff3df', 0)
    if (event.kind === 'hit' && this.labels.length < 24) {
      this.labels.push({ x: event.x, y: event.y, time: 0.5, text: (event.critical ? 'CRIT −' : '−') + Number(event.value.toFixed(2)), color: '#dbe6d3' })
    }
    if (event.kind !== 'death' && event.kind !== 'blast') return
    if (event.kind === 'blast' && !event.color) return
    const radius = event.radius ?? balance.blast.radius
    const fx = balance.destructionFx
    const tier = event.critical || (event.chainSize ?? 0) >= 20 ? 3 : (event.chainSize ?? 0) >= 8 ? 2 : radius >= fx.largeRadius ? 2 : radius >= fx.mediumRadius ? 1 : 0
    const ice = Boolean(event.frozen)
    const color = ice ? skills.freeze.visual.color : event.critical ? '#fff192' : '#ffad54'
    this.addRing(event, radius, balance.blast.duration * (1 + tier * 0.12), color, tier, ice)
    if (event.kind === 'death' && this.labels.length < (this.reduced ? 8 : 28)) {
      this.labels.push({ x: event.x, y: event.y, time: 0.65, text: (event.critical ? 'CRIT ' : '') + '◆ +' + Number(event.value.toFixed(2)), color: '#f7cd76' })
    }
    if (event.kind === 'death' || tier > 0) this.sparks(event, ice ? color : event.color ?? '#ffe6a8', tier, ice, event.kind === 'death' ? event.enemy : undefined)
  }

  private addRing(point: Point, radius: number, duration: number, color: string, tier: number, ice = false, crater = false) {
    this.rings.push({ x: point.x, y: point.y, radius, duration, time: duration, color, tier, ice, crater })
    const cap = this.reduced ? 32 : 100
    if (this.rings.length > cap) {
      const expendable = this.rings.findIndex(ring => !ring.crater && ring.tier < 3)
      this.rings.splice(Math.max(0, expendable), 1)
    }
  }

  private sparks(point: Point, tint: string, tier: number, ice: boolean, enemy?: Zombie['type']) {
    const light = this.reduced || this.frameTime > 24 || this.game.zombies.size > 300
    const limit = light ? 260 : 1200
    for (let i = 0; i < (light ? 4 + tier * 2 : balance.destructionFx.particleCount[tier]) && this.particles.length < limit; i++) {
      const angle = Math.random() * TAU
      const speed = 32 + Math.random() * (125 + tier * 50)
      const p = this.pool.pop() ?? {} as Particle
      p.x = point.x; p.y = point.y; p.vx = Math.cos(angle) * speed; p.vy = Math.sin(angle) * speed
      p.life = p.max = 0.2 + Math.random() * (0.34 + tier * 0.07)
      p.smoke = !ice && i > 9 && i % 4 === 0
      p.color = ice ? (i % 3 ? tint : '#ecffff') : p.smoke ? '#62615a' : i % 4 === 0 ? tint : i % 3 === 0 ? '#fff1b5' : '#ff883c'
      p.soul = !!enemy && i === 0
      p.shard = ice || (!!enemy && i % 3 === 1)
      if (p.soul) { p.color = '#c1f6f3'; p.vx *= .1; p.vy = -60; p.life = p.max = .55 }
      if (enemy && p.shard && !ice) p.color = { tank: '#ccac80', runner: '#9064a4', normal: '#abad96', exploder: '#ffb94b' }[enemy]
      p.size = p.smoke ? 6 + tier : 1 + Math.random() * (3 + tier)
      this.particles.push(p)
    }
  }
  private paintBackdrop() {
    const layer = this.backdrop
    layer.width = Math.ceil(this.cssWidth)
    layer.height = Math.ceil(this.cssHeight)
    const c = layer.getContext('2d')!
    const w = this.game.width, h = this.game.height
    c.scale(this.scale, this.scale)
    if (this.cathedral.complete && this.cathedral.naturalWidth) {
      const width = Math.max(w, h * 1.45), height = h
      c.drawImage(this.cathedral, (w-width)/2, (h-height)/2, width, height)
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

  draw(dt: number, hover: Point | null, active: Point | null) {
    const c = this.ctx, b = this.canvas
    if (this.game.state !== 'PLAYING' && this.game.state !== 'VICTORY' && this.game.state !== 'GAME_OVER') dt = 0
    this.age += dt
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.drawImage(this.backdrop, 0, 0, b.width, b.height)
    const sx = b.width / this.game.width, sy = b.height / this.game.height
    this.shake = Math.max(0, this.shake - dt * 14)
    const shake = this.screenShake && !this.reduced ? this.shake : 0
    c.setTransform(sx, 0, 0, sy, shake * Math.cos(this.age * 94), shake * Math.sin(this.age * 112))
    for (const z of this.game.zones) {
      const color = z.kind === 'gravity' ? '177,116,255' : z.kind === 'toxic' ? '160,220,71' : '255,133,43'
      c.fillStyle = 'rgba(' + color + ',0.12)'
      c.strokeStyle = 'rgba(' + color + ',0.54)'
      c.lineWidth = 1.25
      c.beginPath(); c.arc(z.x, z.y, z.radius, 0, TAU); c.fill(); c.stroke()
    }
    this.skillGround()
    const frozen = this.game.skills.frozen
    for (const zombie of this.game.zombies.values()) this.zombie(zombie, frozen)
    this.meteorProjectile()
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]
      p.life -= dt
      if (p.life <= 0) {
        this.pool.push(p)
        const last = this.particles.pop()!
        if (i < this.particles.length) this.particles[i] = last
        continue
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 65 * dt
      c.globalAlpha = (p.life / p.max) * (p.smoke ? 0.28 : 0.95)
      c.fillStyle = p.color
      const size = p.smoke ? p.size * (1.65 - p.life / p.max) : p.size
      if (p.shard || p.soul) {
        c.beginPath(); c.moveTo(p.x,p.y-size*1.8); c.lineTo(p.x+size,p.y+size)
        c.lineTo(p.x-size*.6,p.y+size*.8); c.closePath(); c.fill()
      } else c.fillRect(p.x, p.y, size, size)
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]
      r.time -= dt
      if (r.time <= 0) { this.rings.splice(i, 1); continue }
      const t = 1 - Math.max(0, r.time) / r.duration
      const spread = r.radius * (0.12 + 0.88 * Math.sqrt(t))
      if (!this.reduced && !r.ice && t < .72) {
        c.save(); c.translate(r.x,r.y); c.rotate(r.x % 6)
        c.globalCompositeOperation = 'lighter'; c.globalAlpha = .8 * (1-t)
        const glow = c.createRadialGradient(0,0,0,0,0,spread)
        glow.addColorStop(0,'#fffbd1'); glow.addColorStop(.36,'#ffb325'); glow.addColorStop(1,'#f0380900')
        c.fillStyle = glow; c.beginPath()
        for (let j=0;j<24;j++) {
          const angle = TAU*j/24, length = spread*(j%2 ? .28 : 1)
          c.lineTo(Math.cos(angle)*length,Math.sin(angle)*length)
        }
        c.closePath(); c.fill(); c.restore()
      }
      c.globalAlpha = (1 - t) * (this.reduced ? 0.48 : 0.83)
      c.strokeStyle = r.color; c.lineWidth = (2.3 + r.tier) * (1 - t) + 0.65
      c.beginPath(); c.arc(r.x, r.y, spread, 0, TAU); c.stroke()
      if (r.crater && t < .75) this.mote(0,r.x,r.y,spread*1.5)
      if (r.tier > 0 && !this.reduced) {
        c.globalAlpha *= 0.45
        c.lineWidth = 1.4; c.beginPath(); c.arc(r.x, r.y, spread * 0.78, 0, TAU); c.stroke()
      }
      if (t < 0.22 && !this.reduced && !r.ice) {
        c.globalAlpha = (0.22 - t) * 2.2
        c.fillStyle = '#ffe8a6'
        c.beginPath(); c.arc(r.x, r.y, Math.min(r.radius * 0.38, r.crater ? 36 : 18), 0, TAU); c.fill()
      }
    }
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const arc = this.arcs[i]
      arc.time -= dt
      if (arc.time <= 0) { this.arcs.splice(i, 1); continue }
      c.globalAlpha = Math.min(1, arc.time / arc.duration)
      c.strokeStyle = skills.thunder.visual.color
      c.lineWidth = arc.branching ? 4.5 : 3
      c.beginPath(); c.moveTo(arc.start.x, arc.start.y)
      for (let j = 1; j < 5; j++) {
        const k = j / 5, offset = Math.sin(arc.end.x * .31 + arc.start.y + j * 19.3) * 13
        c.lineTo(arc.start.x + (arc.end.x - arc.start.x) * k + offset, arc.start.y + (arc.end.y - arc.start.y) * k - offset)
      }
      c.lineTo(arc.end.x, arc.end.y)
      if (arc.branching && !this.reduced) { c.strokeStyle = '#446ded70'; c.lineWidth = 9; c.stroke() }
      c.strokeStyle = '#8fefff'; c.lineWidth = 3; c.stroke()
      if (arc.branching && !this.reduced) {
        c.strokeStyle = '#e2faff'; c.lineWidth = 1.2; c.stroke()
        this.mote(1,arc.end.x,arc.end.y,35)
        c.strokeStyle = '#73c9ff'; c.beginPath()
        for (const side of [-1, 1]) {
          const x = (arc.start.x + arc.end.x) / 2, y = (arc.start.y + arc.end.y) / 2
          c.moveTo(x, y); c.lineTo(x + side * 15, y + 9); c.lineTo(x + side * 24, y + 7)
        }
        c.stroke()
      }
    }
    c.textAlign = 'center'; c.font = 'bold 14px monospace'
    for (let i = this.labels.length - 1; i >= 0; i--) {
      const label = this.labels[i]
      label.time -= dt; label.y -= dt * 32
      if (label.time <= 0) { this.labels.splice(i, 1); continue }
      c.globalAlpha = Math.min(1, label.time * 3); c.fillStyle = label.color
      c.fillText(label.text, label.x, label.y - 6)
    }
    c.globalAlpha = 1
    this.cursor(hover, active)
    this.drawCastLabel(dt)
    this.announceTime = Math.max(0, this.announceTime - dt)
    if (this.announceTime > 0) {
      c.globalAlpha = Math.min(1, this.announceTime * 4)
      c.font = '900 ' + Math.min(34, this.game.width / 19) + 'px system-ui'
      c.textAlign = 'center'; c.strokeStyle = '#141811'; c.lineWidth = 5; c.fillStyle = '#ffc86c'
      c.strokeText(this.announce, this.game.width / 2, 57); c.fillText(this.announce, this.game.width / 2, 57)
      c.globalAlpha = 1
    }
  }
  private skillGround() {
    const c = this.ctx
    const meteor = this.game.skills.meteor
    if (meteor) {
      c.fillStyle = 'rgba(' + skills.meteor.visual.rgb + ',0.09)'
      c.strokeStyle = skills.meteor.visual.color; c.lineWidth = 1.8
      c.setLineDash([8, 5]); c.beginPath(); c.arc(meteor.x, meteor.y, meteor.radius, 0, TAU)
      c.fill(); c.stroke(); c.setLineDash([])
      c.beginPath(); c.moveTo(meteor.x - 8, meteor.y); c.lineTo(meteor.x + 8, meteor.y)
      c.moveTo(meteor.x, meteor.y - 8); c.lineTo(meteor.x, meteor.y + 8); c.stroke()
    }
    for (const ring of this.rings) {
      if (!ring.crater) continue
      c.fillStyle = 'rgba(121,52,24,' + (ring.time / ring.duration * 0.30) + ')'
      c.beginPath(); c.arc(ring.x, ring.y, ring.radius * 0.62, 0, TAU); c.fill()
    }
    if (!this.game.skills.frozen) return
    const w = this.game.width, h = this.game.height
    const frost = skills.freeze.visual
    const age = this.game.time - this.game.skills.freezeStarted
    c.strokeStyle = 'rgba(' + frost.rgb + ',0.42)'; c.lineWidth = 2
    c.strokeRect(15, 15, w - 30, h - 30)
    if (age < frost.waveDuration) {
      const progress = Math.max(0, age / frost.waveDuration)
      c.strokeStyle = 'rgba(' + frost.rgb + ',' + ((1 - progress) * 0.72) + ')'
      c.lineWidth = this.reduced ? 2 : 6 * (1 - progress) + 1
      c.beginPath(); c.arc(w / 2, h / 2, 9 + Math.hypot(w, h) * 0.58 * progress, 0, TAU); c.stroke()
      if (!this.reduced) {
        c.fillStyle = frost.color
        for (let i = 0; i < 16; i++) {
          const angle = i * TAU / 16
          const radius = Math.hypot(w, h) * 0.55 * progress
          c.fillRect(w / 2 + Math.cos(angle) * radius, h / 2 + Math.sin(angle) * radius, 3, 3)
        }
      }
    }
  }

  private mote(index: number, x: number, y: number, size: number) {
    if (!motes.complete || !motes.naturalWidth || this.reduced || this.frameTime > 28) return
    this.ctx.drawImage(motes, index*64,0,64,64,x-size/2,y-size/2,size,size)
  }
  private meteorProjectile() {
    const meteor = this.game.skills.meteor
    if (!meteor || this.reduced) return
    const c = this.ctx
    const remaining = Math.max(0, (meteor.at - this.game.time) / (meteor.at - meteor.started))
    const x = meteor.x - 70 * remaining, y = meteor.y - skills.meteor.visual.fallDistance * remaining
    this.mote(0,x-8,y-18,70)
    for (let i = 7; i >= 1; i--) {
      c.fillStyle = 'rgba(255,' + (95 + i * 9) + ',53,' + ((8 - i) * 0.073) + ')'
      c.beginPath(); c.arc(x - i * 5, y - i * 12, 9 + i * 2, 0, TAU); c.fill()
    }
    c.fillStyle = '#ff813d'; c.beginPath(); c.arc(x, y, 19, 0, TAU); c.fill()
    c.fillStyle = '#ffca68'; c.beginPath(); c.arc(x + 3, y + 3, 14, 0, TAU); c.fill()
    c.fillStyle = '#fff3b2'; c.beginPath(); c.arc(x + 6, y + 5, 7, 0, TAU); c.fill()
  }

  private drawCastLabel(dt: number) {
    const label = this.castLabel
    if (!label) return
    label.time -= dt
    if (label.time <= 0) { this.castLabel = null; return }
    const c = this.ctx
    c.globalAlpha = Math.min(1, label.time * 4)
    c.font = '900 22px system-ui'; c.textAlign = 'center'; c.lineWidth = 4
    c.strokeStyle = '#121711'; c.fillStyle = skills[label.skill].visual.color
    const text = skills[label.skill].name.toUpperCase()
    c.strokeText(text, this.game.width / 2, 37)
    c.fillText(text, this.game.width / 2, 37)
    c.globalAlpha = 1
  }

  private zombie(z: Zombie, frozen: boolean) {
    const c = this.ctx, s = types[z.type].size
    const t = (frozen ? this.game.skills.freezeStarted : this.game.time) * (z.type === 'runner' ? 19 : 11) + z.phase
    const variants = z.type === 'normal' ? ['normal','imp','normal','saint','queen'] as const : null
    const sprite = monsters[variants ? variants[z.id % variants.length] : z.type]
    const clock = this.reduced ? z.phase : (frozen ? this.game.skills.freezeStarted : this.game.time) + z.phase
    const frame = Math.floor(clock * 10) % 30
    // At stress-test densities, batch plain atlas blits for healthy, unaffected mobs.
    if (this.game.zombies.size > 500 && !frozen && z.hp === z.maxHp && z.type !== 'tank' && sprite.naturalWidth) {
      c.drawImage(sprite,frame%10*128,Math.floor(frame/10)*128,128,128,z.x-25.2*s,z.y-27.6*s,50.4*s,50.4*s)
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
      c.fillStyle = '#adfff12a'; c.strokeStyle = '#acfff2'; c.lineWidth = 1
      c.beginPath(); c.moveTo(-11, 6); c.lineTo(-10, -10); c.lineTo(-4, -15)
      c.lineTo(6, -15); c.lineTo(10, -8); c.lineTo(11, 6); c.lineTo(5, 10); c.lineTo(-5, 10)
      c.closePath(); c.fill(); c.stroke()
      if (!this.reduced && this.game.zombies.size < 250) {
        c.strokeStyle='#e2fffb'; c.beginPath(); c.moveTo(-9,6); c.lineTo(-3,-18)
        c.lineTo(1,8); c.lineTo(8,-12); c.stroke()
        this.mote(2,0,8,24)
      }
    }
    if (z.type === 'tank' || z.hp < z.maxHp) {
      c.translate(0,-11); c.fillStyle = '#1b211e'; c.fillRect(-9, -18, 18, 3)
      c.fillStyle = z.type === 'tank' ? '#eac079' : '#d89799'; c.fillRect(-9, -18, 18 * z.hp / z.maxHp, 3)
    }
    c.restore()
  }
  ribbonSample(p: Point, time: number, start: boolean) {
    if (start) this.trail.length = 0
    if (this.reduced) return
    const prev=this.trail.at(-1)
    const dist=prev ? Math.hypot(prev.p.x-p.x,prev.p.y-p.y) : 0
    if (prev && dist<1) return
    this.trail.push({p,time,speed:prev ? dist/Math.max(1,time-prev.time) : 0})
    if (this.trail.length>52) this.trail.shift()
  }
  private cursor(hover: Point | null, active: Point | null) {
    const c = this.ctx
    const now = performance.now()
    while (this.trail.length && now-this.trail[0].time > 195) this.trail.shift()
    c.save(); c.lineCap = 'round'; c.globalCompositeOperation = 'lighter'
    for (let i=1; i<this.trail.length; i++) {
      const a=this.trail[i-1], b=this.trail[i], next=this.trail[i+1]
      const fade=Math.max(0,1-(now-b.time)/195)
      const width=(4+Math.min(12,b.speed*5))*fade*Math.min(1,i/3)
      const prev=this.trail[Math.max(0,i-2)].p
      c.beginPath()
      c.moveTo(i===1?a.p.x:(prev.x+a.p.x)/2, i===1?a.p.y:(prev.y+a.p.y)/2)
      c.quadraticCurveTo(a.p.x,a.p.y,next?(a.p.x+b.p.x)/2:b.p.x,next?(a.p.y+b.p.y)/2:b.p.y)
      c.globalAlpha=fade*.23; c.lineWidth=width*1.7; c.strokeStyle='#d88999'; c.stroke()
      c.globalAlpha=fade*.76; c.lineWidth=width*.63; c.strokeStyle='#efaaa9'; c.stroke()
      c.lineWidth=Math.max(.4,width*.21); c.strokeStyle='#fff0cb'; c.stroke()
      if (i%4===0) { this.mote(3,a.p.x,a.p.y,width*1.25); c.fillStyle='#efc581'; c.fillRect(a.p.x+3,a.p.y-width*.55,2,1) }
    }
    c.restore()
    const p = active ?? hover
    if (!p) return
    const r = this.game.cursorRadius
    c.fillStyle = active ? '#ffb05227' : '#dbebbf0a'
    c.strokeStyle = active ? '#ffba66' : '#9cab8c'; c.lineWidth = active ? 2 : 1
    c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill(); c.stroke()
    if (active) {
      c.strokeStyle = '#fff2af'; c.lineWidth = 2.7
      for (const offset of [0, Math.PI]) {
        const angle = offset + this.age * (this.reduced ? 0 : 5)
        c.beginPath(); c.arc(p.x, p.y, r + 4, angle, angle + 0.95); c.stroke()
      }
      c.fillStyle = '#fff3af'; c.beginPath(); c.arc(p.x, p.y, 4, 0, TAU); c.fill()
    } else {
      c.fillStyle = '#dbebbf'; c.fillRect(p.x - 1, p.y - 1, 2, 2)
    }
  }
}
