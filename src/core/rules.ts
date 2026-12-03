import { balance } from '../config/balance'
export type State = 'MAIN_MENU' | 'PLAYING' | 'PAUSED' | 'LEVEL_UP' | 'VICTORY' | 'GAME_OVER' | 'RESULTS'
const transitions: Record<State, State[]> = {
  MAIN_MENU: ['PLAYING'], PLAYING: ['PAUSED', 'LEVEL_UP', 'VICTORY', 'GAME_OVER'],
  PAUSED: ['PLAYING', 'MAIN_MENU'], LEVEL_UP: ['PLAYING'], VICTORY: ['RESULTS'],
  GAME_OVER: ['RESULTS'], RESULTS: ['PLAYING', 'MAIN_MENU'],
}
export const canTransition = (from: State, to: State) => transitions[from].includes(to)
export function xpNeeded(level: number) { return Math.round(balance.xp.base * balance.xp.growth ** (level - 1)) }
export function spawnRate(time: number) {
  const curve = balance.spawn
  for (let i = 1; i < curve.length; i++) {
    const [start, next] = curve[i]
    if (time >= start - balance.transition && time < start) {
      const previous = curve[i - 1][1]
      return previous + (next - previous) * (time - start + balance.transition) / balance.transition
    }
    if (time < start) return curve[i - 1][1]
  }
  return curve[curve.length - 1][1]
}
export function infectionRate(population: number, blockedRate: number, cap = balance.cap) {
  const config = balance.infection
  const ratio = population / cap
  const pressure = Math.max(0, (ratio - config.safe) / (1 - config.safe))
  return (ratio > config.safe ? config.growth * pressure ** 2 : -config.decay * (1 - ratio / config.safe)) + blockedRate * config.blocked
}
export class ComboSystem {
  count = 0
  highest = 0
  expires = 0
  base = 0
  tier = -1
  add(gold: number, time: number) {
    this.count++
    this.highest = Math.max(this.count, this.highest)
    this.base += gold
    this.expires = time + balance.combo.timeout
    const next = balance.combo.tiers[this.tier + 1]
    if (next && this.count === next[0]) {
      this.tier++
      return next
    }
  }
  settle() {
    const bonus = this.tier < 0 ? 0 : Math.round(this.base * (balance.combo.tiers[this.tier][2] - 1))
    this.count = this.base = this.expires = 0
    this.tier = -1
    return bonus
  }
}