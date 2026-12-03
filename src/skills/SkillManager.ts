import { skills, skillIds, type SkillId, type SkillInput } from '../config/skills'
import type { Game, Feedback, Zombie } from '../core/Game'
import { SpatialHashGrid, type Point } from '../core/geometry'

import { densestGroup, nearestZombie, targetPoint } from './SkillTargeting'

type Meteor = Point & { started: number; at: number; radius: number; damage: number }
type Thunder = {
  from: Point; initial: number; at: number; interval: number; left: number
  damage: number; strikes: Set<number>
}
export type CastResult = { kind: 'cast' } | { kind: 'cooldown'; remaining: number } | { kind: 'inactive' | 'no-target' }
export type SkillFeedback =
  | { kind: 'skillCast'; skill: SkillId }
  | { kind: 'meteorImpact'; x: number; y: number; radius: number }
  | { kind: 'thunderStrike'; from: Point; to: Point }

export class SkillManager {
  private readonly deadlines = { meteor: 0, thunder: 0, freeze: 0 }
  private readonly durations = { meteor: 0, thunder: 0, freeze: 0 }
  private readonly targetingGrid = new SpatialHashGrid<Zombie>(skills.meteor.radius / 2)
  readonly activations = { keyboard: 0, button: 0, voice: 0 }
  readonly castCounts = { meteor: 0, thunder: 0, freeze: 0 }
  meteor: Meteor | null = null
  private thunder: Thunder | null = null
  freezeStarted = 0
  freezeUntil = 0

  constructor(private readonly game: Game, private readonly feedback: (event: Feedback) => void) {}

  get frozen() { return this.game.time < this.freezeUntil - 1e-9 }
  get activeCount() { return Number(Boolean(this.meteor)) + Number(Boolean(this.thunder)) + Number(this.frozen) }
  remaining(id: SkillId) { return Math.max(0, this.deadlines[id] - this.game.time) }
  progress(id: SkillId) {
    const left = this.remaining(id)
    return left > 0 ? 1 - left / this.durations[id] : 1
  }
  cooldown(id: SkillId) { return this.game.runStats.cooldown(id) }

  cast(id: SkillId, source: SkillInput, pointer?: Point | null): CastResult {
    if (this.game.state !== 'PLAYING') return { kind: 'inactive' }
    const remaining = this.remaining(id)
    if (remaining > 1e-8) return { kind: 'cooldown', remaining }
    const now = this.game.time
    const aim = targetPoint(this.game, pointer)
    if (id === 'meteor') {
      const skill = skills.meteor
      let point = aim
      if (!pointer) {
        this.targetingGrid.rebuild(this.game.zombies.values())
        point = densestGroup(this.targetingGrid, aim)
      }
      this.meteor = {
        ...point, started: now, at: now + skill.duration,
        radius: this.game.runStats.meteorRadius,
        damage: this.game.runStats.meteorDamage,
      }
    } else if (id === 'thunder') {
      const skill = skills.thunder
      const initial = nearestZombie(this.game.zombies.values(), aim)
      if (!initial) return { kind: 'no-target' }
      const count = this.game.runStats.thunderTargets
      this.thunder = {
        from: { x: initial.x, y: initial.y }, initial: initial.id, at: now,
        interval: skill.duration / count, left: count, strikes: new Set(),
        damage: this.game.runStats.thunderDamage,
      }
    } else {
      this.freezeStarted = now
      this.freezeUntil = now + this.game.runStats.freezeDuration
    }
    this.durations[id] = this.cooldown(id)
    this.deadlines[id] = now + this.durations[id]
    this.activations[source]++
    this.castCounts[id]++
    this.feedback({ kind: 'skillCast', skill: id })
    return { kind: 'cast' }
  }

  update() {
    const meteor = this.meteor
    if (meteor && this.game.time + 1e-9 >= meteor.at) {
      this.meteor = null
      this.feedback({ kind: 'meteorImpact', x: meteor.x, y: meteor.y, radius: meteor.radius })
      this.game.skillImpact(meteor, meteor.radius, meteor.damage)
    }
    const thunder = this.thunder
    if (!thunder) return
    while (thunder.left && this.game.time + 1e-9 >= thunder.at) {
      const { x, y } = thunder.from
      const radius = skills.thunder.radius
      const initial = thunder.strikes.size === 0 ? this.game.zombies.get(thunder.initial) : undefined
      const target = initial ?? nearestZombie(this.game.grid.query(x - radius, y - radius, x + radius, y + radius), thunder.from, radius, thunder.strikes)
      if (!target) { this.thunder = null; return }
      const point = { x: target.x, y: target.y }
      const from = thunder.strikes.size ? thunder.from : { x: point.x - 18, y: Math.max(0, point.y - 126) }
      this.feedback({ kind: 'thunderStrike', from, to: point })
      thunder.from = point
      thunder.strikes.add(target.id)
      thunder.left--
      thunder.at += thunder.interval
      this.game.damage(target, thunder.damage)
    }
    if (!thunder.left) this.thunder = null
  }

  resize(sx: number, sy: number) {
    if (this.meteor) { this.meteor.x *= sx; this.meteor.y *= sy }
    if (this.thunder) { this.thunder.from.x *= sx; this.thunder.from.y *= sy }
  }

  clearEffects() {
    this.meteor = this.thunder = null
    this.freezeStarted = this.freezeUntil = 0
  }

  reset() {
    this.clearEffects()
    for (const id of skillIds) this.deadlines[id] = this.durations[id] = this.castCounts[id] = 0
    this.activations.keyboard = this.activations.button = this.activations.voice = 0
  }
}
