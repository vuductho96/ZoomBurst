import { balance as b, types, upgrades, type UpgradeId, type ZombieType } from '../config/balance'
import { economy, type UpgradeLevels } from '../config/permanent'
import type { DifficultyId } from '../config/difficulty'
import { RunStats } from '../progression/RunStats'
import { SkillManager, type SkillFeedback } from '../skills/SkillManager'
import { EventQueue, type Explosion } from './EventQueue'
import { SpatialHashGrid, segmentDistanceSquared, type Point } from './geometry'
import { canTransition, ComboSystem, infectionRate, spawnRate, xpNeeded, type State } from './rules'

export interface Zombie extends Point {
  id: number; type: ZombieType; hp: number; maxHp: number; radius: number
  vx: number; vy: number; tx: number; ty: number; speed: number; gold: number; xp: number
  turn: number; phase: number; hit: number; alive: boolean; nextHit: number
}
interface Zone extends Point { kind: 'toxic' | 'gravity' | 'fire'; radius: number; until: number; next: number; rank: number }
export type Feedback =
  | SkillFeedback
  | { kind: 'hit' | 'death' | 'blast' | 'lightning'; x: number; y: number; value: number; radius?: number; color?: string; end?: Point; frozen?: boolean; critical?: boolean; enemy?: ZombieType; chainSize?: number }
  | { kind: 'announce' | 'level' | 'upgrade' | 'victory' | 'defeat'; text?: string; value?: number }

export class Game {
  state: State = 'MAIN_MENU'
  width = 900
  height = 520
  time = 0
  kills = 0
  gold = 0
  baseGold = 0
  comboGold = 0
  longestChain = 0
  xp = 0
  level = 1
  infection = 0
  infectionEnabled = true
  won = false
  tainted = false
  combo = new ComboSystem()
  readonly zombies = new Map<number, Zombie>()
  readonly queue = new EventQueue()
  readonly skills: SkillManager
  readonly grid = new SpatialHashGrid<Zombie>(b.cellSize)
  readonly zones: Zone[] = []
  readonly ranks: Partial<Record<UpgradeId, number>> = {}
  runStats = new RunStats({}, 'normal', id => this.rank(id))
  offers: typeof upgrades[number][] = []
  rerollUsed = false
  get canReroll() {
    return this.state === 'LEVEL_UP' && !this.rerollUsed && upgrades.some(u =>
      this.rank(u.id) < u.max && !this.offers.includes(u))
  }
  reroll() {
    if (!this.canReroll) return
    const fresh = upgrades.filter(u => this.rank(u.id) < u.max && !this.offers.includes(u))
    const previous = this.offers
    this.drawOffers(fresh)
    this.offers.push(...previous.slice(0, 3 - this.offers.length))
    this.rerollUsed = true
  }
  stats = { blocked: 0, attempted: 0, spawnRate: 0, infectionRate: 0, generation: 0 }
  private serial = 0
  private chainSerial = 0
  private readonly chains = new Map<number, { kills: number; pending: number }>()
  private spawnCredit = 0
  private formationLeft = 0
  private origin: Point = { x: 0, y: 0 }
  private destination: Point = { x: 0, y: 0 }
  private side = 0
  private lightningAt = 0
  private gravityAt = 0
  private fireAt = 0

  constructor(private readonly random = Math.random, private readonly feedback: (event: Feedback) => void = () => {}) {
    this.skills = new SkillManager(this, feedback)
  }
  rank(id: UpgradeId) { return this.ranks[id] ?? 0 }
  get cursorRadius() { return this.runStats.cursorRadius }
  get cursorDamage() { return this.runStats.cursorDamage }
  get pulseInterval() { return this.runStats.pulseInterval }
  get blastRadius() { return this.runStats.blastRadius }
  get blastDamage() { return this.runStats.blastDamage }
  get chainChance() { return this.runStats.chainChance }

  transition(to: State) {
    if (!canTransition(this.state, to)) return false
    this.state = to
    return true
  }

  start(levels: Readonly<UpgradeLevels> = {}, difficulty: DifficultyId = 'normal') {
    if (this.state !== 'MAIN_MENU' && this.state !== 'RESULTS') return
    this.runStats = new RunStats(levels, difficulty, id => this.rank(id))
    this.transition('PLAYING')
    this.resetRun()
  }

  private resetRun() {
    this.clearArena()
    this.skills.reset()
    this.time = this.kills = this.gold = this.baseGold = this.comboGold = this.longestChain = this.xp = this.infection = 0
    this.serial = this.chainSerial = this.spawnCredit = this.formationLeft = 0
    this.lightningAt = this.gravityAt = this.fireAt = 0
    this.level = 1
    this.infectionEnabled = true
    this.won = this.tainted = false
    this.offers = []
    this.combo = new ComboSystem()
    this.stats = { blocked: 0, attempted: b.initial, spawnRate: b.spawn[0][1] * this.runStats.difficulty.spawnMultiplier, infectionRate: 0, generation: 0 }
    for (const upgrade of upgrades) delete this.ranks[upgrade.id]
    for (let i = 0; i < b.initial; i++) this.spawnFormation()
  }

  pause() { this.transition('PAUSED') }
  resume() { this.transition('PLAYING') }
  menu() { this.transition('MAIN_MENU') }
  finish(won: boolean) {
    if (!this.transition(won ? 'VICTORY' : 'GAME_OVER')) return
    this.won = won
    this.settleCombo()
    this.feedback({ kind: won ? 'victory' : 'defeat' })
  }
  results() { this.transition('RESULTS') }

  private settleCombo() {
    const bonus = Math.max(0, Math.min(b.combo.maxGoldPerRun - this.comboGold, this.combo.settle()))
    this.comboGold += bonus
    this.gold = this.baseGold + this.comboGold
  }

  clearArena() {
    this.zombies.clear()
    this.queue.clear()
    this.chains.clear()
    this.zones.length = 0
    this.skills.clearEffects()
    this.formationLeft = 0
    this.grid.rebuild(this.zombies.values())
  }

  resize(width: number, height: number) {
    const sx = width / this.width, sy = height / this.height
    for (const z of this.zombies.values()) {
      z.x *= sx; z.y *= sy; z.tx *= sx; z.ty *= sy
    }
    for (const zone of this.zones) { zone.x *= sx; zone.y *= sy }
    this.queue.rescale(sx, sy)
    this.skills.resize(sx, sy)
    this.width = width
    this.height = height
    this.formationLeft = 0
  }

  spawn(type: ZombieType, x: number, y: number, target?: Point) {
    const config = types[type]
    const z: Zombie = {
      id: ++this.serial, type, x, y, hp: config.hp, maxHp: config.hp, radius: b.baseRadius * config.size,
      speed: config.speed, gold: config.gold * this.runStats.goldMultiplier, xp: config.xp * this.runStats.xpMultiplier, vx: 0, vy: 0,
      tx: target?.x ?? x, ty: target?.y ?? y, turn: this.time + (target ? Math.hypot(target.x - x, target.y - y) / config.speed : 1),
      phase: this.random() * Math.PI * 2, alive: true, hit: -1, nextHit: 0,
    }
    this.zombies.set(z.id, z)
    return z
  }

  private spawnFormation() {
    if (!this.formationLeft) {
      const ratio = this.random()
      const base = b.formationSize[ratio < 0.22 ? 0 : ratio < 0.56 ? 1 : ratio < 0.88 ? 2 : 3]
      this.formationLeft = Math.ceil(base * (1 + this.runStats.difficulty.density) - 1e-9)
      this.side = Math.floor(this.random() * 4)
      const horizontal = this.side < 2
      const lane = this.random()
      this.origin = {
        x: horizontal ? lane * this.width : this.side === 2 ? 0 : this.width,
        y: horizontal ? this.side === 0 ? 0 : this.height : lane * this.height,
      }
      this.destination = { x: this.width * (0.2 + this.random() * 0.6), y: this.height * (0.2 + this.random() * 0.6) }
    }
    const offset = (this.random() - 0.5) * b.formationSpacing * Math.min(5, this.formationLeft) / (1 + this.runStats.difficulty.density)
    const x = Math.max(0, Math.min(this.width, this.origin.x + (this.side < 2 ? offset : 0)))
    const y = Math.max(0, Math.min(this.height, this.origin.y + (this.side >= 2 ? offset : 0)))
    const candidates = (Object.keys(types) as ZombieType[]).filter(type => types[type].unlock <= this.time)
    const totalWeight = candidates.reduce((sum, type) => sum + types[type].weight, 0)
    const natural = (totalWeight - types.normal.weight) / totalWeight
    const elite = natural > 0 ? Math.min(1, natural + this.runStats.difficulty.elite) : 0
    const roll = this.random()
    let type: ZombieType = 'normal'
    if (roll >= 1 - elite && elite > 0) {
      let weighted = ((roll - (1 - elite)) / elite) * (totalWeight - types.normal.weight)
      for (const candidate of candidates) {
        if (candidate === 'normal') continue
        weighted -= types[candidate].weight
        if (weighted < 0) { type = candidate; break }
      }
    }
    this.spawn(type, x, y, this.destination)
    this.formationLeft--
  }

  private move(dt: number) {
    for (const z of this.zombies.values()) {
      const distance = Math.hypot(z.tx - z.x, z.ty - z.y)
      if (this.time >= z.turn || distance < z.radius) {
        const angle = this.random() * Math.PI * 2
        const reach = z.speed * (0.8 + this.random() * 2)
        const clustered = this.random() < b.clusterChance
        const anchorX = clustered ? z.tx : z.x
        const anchorY = clustered ? z.ty : z.y
        z.tx = Math.max(z.radius, Math.min(this.width - z.radius, anchorX + Math.cos(angle) * reach))
        z.ty = Math.max(z.radius, Math.min(this.height - z.radius, anchorY + Math.sin(angle) * reach))
        z.turn = this.time + (b.wander[0] + this.random() * (b.wander[1] - b.wander[0])) * types[z.type].turn
      }
      const dx = z.tx - z.x, dy = z.ty - z.y
      const norm = Math.hypot(dx, dy) || 1
      const follow = Math.min(1, b.glide * dt)
      z.vx += (dx * z.speed / norm - z.vx) * follow
      z.vy += (dy * z.speed / norm - z.vy) * follow
      for (const zone of this.zones) {
        if (zone.kind !== 'gravity') continue
        const gx = zone.x - z.x, gy = zone.y - z.y
        const distance = Math.hypot(gx, gy)
        if (distance > 1 && distance < zone.radius) {
          const pull = b.special.gravityPull * zone.rank * dt / distance
          z.vx += gx * pull; z.vy += gy * pull
        }
      }
      z.x = Math.max(z.radius, Math.min(this.width - z.radius, z.x + z.vx * dt))
      z.y = Math.max(z.radius, Math.min(this.height - z.radius, z.y + z.vy * dt))
    }
  }

  damage(z: Zombie, amount: number, source?: Pick<Explosion, 'chainId' | 'generation' | 'noSecondary' | 'secondary'>, criticalHit = false) {
    if (!z.alive || !this.zombies.has(z.id) || !Number.isFinite(amount) || amount <= 0) return false
    const remaining = z.hp - amount
    z.hp = remaining > 1e-9 ? remaining : 0
    z.hit = this.time
    if (z.hp) {
      this.feedback({ kind: 'hit', x: z.x, y: z.y, value: amount, critical: criticalHit })
      return false
    }
    z.alive = false
    this.zombies.delete(z.id)
    this.kills++
    this.xp += z.xp
    this.baseGold += z.gold
    this.gold = this.baseGold + this.comboGold
    const tier = this.combo.add(z.gold, this.time)
    if (tier) this.feedback({ kind: 'announce', text: tier[1], value: tier[0] })
    const propagated = Boolean(source && source.generation >= 0)
    const generation = source ? source.generation + 1 : 0
    const chainId = source?.chainId ?? ++this.chainSerial
    let chain = this.chains.get(chainId)
    if (!chain) this.chains.set(chainId, chain = { kills: 0, pending: 0 })
    const label = b.chainLabels.get(++chain.kills)
    this.longestChain = Math.max(this.longestChain, chain.kills)
    if (label) this.feedback({ kind: 'announce', text: label, value: chain.kills })
    const radius = this.blastRadius * types[z.type].blast
    this.feedback({ kind: 'death', x: z.x, y: z.y, value: z.gold, radius, color: types[z.type].color, frozen: this.skills.frozen, critical: criticalHit, enemy: z.type, chainSize: chain.kills })
    if (!propagated || this.random() < this.chainChance) {
      const critical = this.rank('critical') > 0 && this.random() < this.rank('critical') * b.special.critical
      const event = {
        sourceId: z.id, chainId, generation, critical, x: z.x, y: z.y, radius,
        damage: this.blastDamage * (critical ? b.special.criticalMultiplier : 1),
        at: this.time + (propagated ? b.blast.delay : 0),
        noSecondary: Boolean(source?.secondary || source?.noSecondary),
      }
      this.enqueue(event)
      if (!event.noSecondary && this.runStats.secondaryChance > 0 && this.random() < this.runStats.secondaryChance) {
        this.enqueue({ ...event, at: event.at + b.special.doubleDelay, secondary: true })
      }
    }
    if (this.rank('toxic') && this.random() < this.rank('toxic') * b.special.toxicChance) {
      this.zone(z, 'toxic', b.special.toxicRadius, b.special.toxicDuration, this.rank('toxic'))
    }
    if (!chain.pending) this.chains.delete(chainId)
    return true
  }

  skillImpact(point: Point, radius: number, damage: number) {
    const source = { chainId: ++this.chainSerial, generation: -1 }
    for (const zombie of this.near(point, radius)) {
      if ((zombie.x - point.x) ** 2 + (zombie.y - point.y) ** 2 <= (radius + zombie.radius) ** 2) {
        this.damage(zombie, damage, source)
      }
    }
  }

  private enqueue(event: Explosion) {
    this.queue.push(event)
    this.chains.get(event.chainId)!.pending++
  }

  burst(x: number, y: number, radius = this.blastRadius, damage = this.blastDamage) {
    const chainId = ++this.chainSerial
    this.chains.set(chainId, { kills: 0, pending: 0 })
    this.enqueue({ x, y, radius, damage, chainId, sourceId: 0, generation: 0, at: this.time, secondary: true })
  }

  private applyExplosions(budget: number) {
    for (; budget > 0; budget--) {
      const event = this.queue.take(this.time)
      if (!event) break
      this.feedback({ kind: 'blast', x: event.x, y: event.y, value: event.generation,
        radius: event.radius, critical: event.critical, color: event.critical || event.secondary || event.generation > 0 ? '#ffe6a8' : undefined })
      const chain = this.chains.get(event.chainId)!
      this.stats.generation = Math.max(this.stats.generation, event.generation)
      for (const z of this.near(event, event.radius)) {
        if ((z.x - event.x) ** 2 + (z.y - event.y) ** 2 <= (event.radius + z.radius) ** 2) this.damage(z, event.damage, event, event.critical)
      }
      if (!--chain.pending) this.chains.delete(event.chainId)
      if (this.xp + 1e-8 >= xpNeeded(this.level)) return budget - 1
    }
    return budget
  }

  private near(p: Point, radius: number) {
    const padding = radius + b.baseRadius * types.tank.size
    return this.grid.query(p.x - padding, p.y - padding, p.x + padding, p.y + padding)
  }

  private sweep(path: readonly Point[]) {
    const radius = this.cursorRadius
    const pad = radius + b.baseRadius * types.tank.size
    for (let i = 0; i < path.length; i++) {
      const a = path[Math.max(0, i - 1)], end = path[i]
      const candidates = this.grid.query(Math.min(a.x, end.x) - pad, Math.min(a.y, end.y) - pad, Math.max(a.x, end.x) + pad, Math.max(a.y, end.y) + pad)
      for (const z of candidates) {
        if (!z.alive || this.time + 1e-8 < z.nextHit || segmentDistanceSquared(z, a, end) > (radius + z.radius) ** 2) continue
        z.nextHit = this.time + this.pulseInterval
        const critical = this.runStats.criticalChance
        const multiplier = critical > 0 && this.random() < critical ? economy.criticalMultiplier : 1
        this.damage(z, this.cursorDamage * multiplier, undefined, multiplier > 1)
      }
    }
  }

  private zone(p: Point, kind: Zone['kind'], radius: number, duration: number, rank: number) {
    this.zones.push({ x: p.x, y: p.y, kind, radius, until: this.time + duration, next: this.time, rank })
  }

  private specials(path: readonly Point[], active: Point | null) {
    const s = b.special
    const lightning = this.rank('lightning')
    if (active && lightning && this.time >= this.lightningAt) {
      this.lightningAt = this.time + s.lightningInterval
      let left = s.lightningTargets * lightning
      let from = active
      for (const z of this.near(active, s.lightningRadius)) {
        if (!z.alive || Math.hypot(z.x - active.x, z.y - active.y) > s.lightningRadius) continue
        this.feedback({ kind: 'lightning', x: from.x, y: from.y, end: z, value: 0 })
        this.damage(z, s.lightningDamage)
        from = z
        if (!--left) break
      }
    }
    const gravity = this.rank('gravity')
    if (active && gravity && this.time >= this.gravityAt) {
      this.gravityAt = this.time + s.gravityInterval
      this.zone(active, 'gravity', s.gravityRadius, s.gravityDuration, gravity)
    }
    const fire = this.rank('fire')
    if (fire && path.length > 1 && this.time >= this.fireAt) {
      let carry = 0
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], end = path[i]
        const distance = Math.hypot(end.x - a.x, end.y - a.y)
        for (let at = s.fireRadius - carry; at <= distance; at += s.fireRadius) {
          const t = at / distance
          this.zone({ x: a.x + (end.x - a.x) * t, y: a.y + (end.y - a.y) * t }, 'fire', s.fireRadius, s.fireDuration, fire)
        }
        carry = (distance + carry) % s.fireRadius
      }
      if (carry > 1) this.zone(path[path.length - 1], 'fire', s.fireRadius, s.fireDuration, fire)
      this.fireAt = this.time + s.fireTick / 3
    }
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const zone = this.zones[i]
      if (this.time >= zone.until) { this.zones.splice(i, 1); continue }
      if (zone.kind === 'gravity' || this.time < zone.next) continue
      const toxic = zone.kind === 'toxic'
      zone.next = this.time + (toxic ? s.toxicTick : s.fireTick)
      for (const z of this.near(zone, zone.radius)) {
        if (Math.hypot(z.x - zone.x, z.y - zone.y) <= zone.radius + z.radius) {
          this.damage(z, toxic ? s.toxicDamage : s.fireDamage * zone.rank)
        }
      }
    }
  }

  addXP(amount: number) {
    this.xp += amount
    this.checkLevel()
  }

  private checkLevel() {
    if (this.state !== 'PLAYING' || this.xp + 1e-8 < xpNeeded(this.level)) return
    const pool = upgrades.filter(upgrade => this.rank(upgrade.id) < upgrade.max)
    if (!pool.length) return
    this.xp = Math.max(0, this.xp - xpNeeded(this.level++))
    this.rerollUsed = false
    this.drawOffers(pool)
    this.transition('LEVEL_UP')
    this.feedback({ kind: 'level' })
  }

  private drawOffers(pool: typeof upgrades[number][]) {
    this.offers = []
    while (pool.length && this.offers.length < 3) {
      const weight = (rarity: string) => rarity === 'Common' ? 5 : (rarity === 'Rare' ? 3 : 2) * this.runStats.rareWeight
      let roll = this.random() * pool.reduce((sum, upgrade) => sum + weight(upgrade.rarity), 0)
      const index = pool.findIndex(upgrade => (roll -= weight(upgrade.rarity)) < 0)
      this.offers.push(pool.splice(index, 1)[0])
    }
  }

  choose(id: UpgradeId) {
    if (this.state !== 'LEVEL_UP' || !this.offers.some(offer => offer.id === id)) return false
    this.ranks[id] = this.rank(id) + 1
    this.offers = []
    this.feedback({ kind: 'upgrade' })
    this.transition('PLAYING')
    this.checkLevel()
    return true
  }

  step(dt: number, paths: readonly (readonly Point[])[] = [], active: Point | null = null, eventBudget = b.eventBudget) {
    if (this.state !== 'PLAYING' || dt <= 0) return eventBudget
    this.time = Math.min(b.duration, this.time + dt)
    if (this.combo.count && this.time >= this.combo.expires) this.settleCombo()
    this.stats.spawnRate = spawnRate(this.time) * this.runStats.difficulty.spawnMultiplier
    this.spawnCredit += this.stats.spawnRate * dt
    let blocked = 0
    const cap = this.tainted ? Math.max(b.cap, this.zombies.size) : b.cap
    while (this.spawnCredit >= 1) {
      this.spawnCredit--
      this.stats.attempted++
      if (this.zombies.size < cap) this.spawnFormation()
      else blocked++
    }
    this.stats.blocked += blocked
    this.stats.infectionRate = infectionRate(this.zombies.size, blocked / dt, b.cap)
    if (this.stats.infectionRate > 0) this.stats.infectionRate *= this.runStats.infectionGrowth
    if (this.infectionEnabled) this.infection = Math.max(0, Math.min(100, this.infection + this.stats.infectionRate * dt))
    if (this.infection >= 100 || this.time >= b.duration - 1e-8) {
      this.finish(this.infection < 100)
      return eventBudget
    }
    if (!this.skills.frozen) this.move(dt)
    this.grid.rebuild(this.zombies.values())
    this.stats.generation = 0
    let remaining = this.applyExplosions(eventBudget)
    this.checkLevel()
    if (this.state !== 'PLAYING') return remaining
    for (const path of paths) this.sweep(path)
    const specialPath = paths[paths.length - 1] ?? []
    this.specials(specialPath, active)
    this.skills.update()
    if (this.xp + 1e-8 < xpNeeded(this.level)) remaining = this.applyExplosions(remaining)
    this.checkLevel()
    return remaining
  }
}
