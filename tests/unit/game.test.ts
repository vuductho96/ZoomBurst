import { describe, expect, it } from 'vitest'
import { balance } from '../../src/config/balance'
import { EventQueue } from '../../src/core/EventQueue'
import { Game, type Feedback } from '../../src/core/Game'
import { segmentDistanceSquared } from '../../src/core/geometry'
import { ComboSystem, infectionRate, spawnRate, xpNeeded } from '../../src/core/rules'

function fixture(random = 0.1, feedback?: (event: Feedback) => void) {
  const game = new Game(() => random, feedback)
  game.start()
  game.clearArena()
  return game
}
const dt = balance.step
const center = { x: 240, y: 200 }

describe('field damage', () => {
  it('sweeps the entire capsule and avoids a nearby miss', () => {
    const game = fixture()
    const target = game.spawn('normal', 210, 200)
    const miss = game.spawn('normal', 210, 248)
    const start = { x: 100, y: 200 }, end = { x: 400, y: 200 }
    expect(segmentDistanceSquared(target, start, end)).toBeCloseTo(0)
    expect(segmentDistanceSquared({ x: 90, y: 200 }, start, end)).toBe(100)
    game.step(dt, [[start, end]])
    expect(target.alive).toBe(false)
    expect(miss.alive).toBe(true)
  })

  it('gives identical per-enemy pulses for sparse or dense pointer samples', () => {
    function attack(samples: number) {
      const game = fixture()
      const tank = game.spawn('tank', center.x, center.y)
      const path = Array.from({ length: samples }, (_, i) => ({ x: center.x + i % 2, y: center.y }))
      for (let i = 0; i < 12; i++) game.step(dt, [path], center)
      return tank.hp
    }
    expect(attack(1)).toBe(3)
    expect(attack(120)).toBe(3)
  })

  it('deduplicates death, rewards and explosions and clamps health', () => {
    const game = fixture()
    const z = game.spawn('tank', 100, 100)
    expect(game.damage(z, 100)).toBe(true)
    expect(game.damage(z, 100)).toBe(false)
    expect([z.hp, game.kills, game.gold, game.xp, game.queue.size]).toEqual([0, 1, 5, 4, 1])
  })
})

describe('chain reactions', () => {
  it('propagates with simulation delay and rolls descendants independently', () => {
    function chain(chance: number) {
      const game = fixture(chance)
      const a = game.spawn('normal', 100, 100)
      const b = game.spawn('normal', 134, 100)
      const c = game.spawn('normal', 171, 100)
      game.damage(a, 1)
      game.step(dt)
      expect(b.alive).toBe(false)
      expect(c.alive).toBe(true)
      for (let i = 0; i < 6; i++) game.step(dt)
      return c.alive
    }
    expect(chain(0.1)).toBe(false)
    expect(chain(0.95)).toBe(true)
  })

  it('keeps due events when the budget runs out', () => {
    const game = fixture()
    for (let i = 0; i < 100; i++) game.burst(300, 300)
    expect(game.step(dt, [], null, 10)).toBe(0)
    expect(game.queue.size).toBe(90)
    game.step(dt)
    expect(game.queue.size).toBe(90 - balance.eventBudget)
  })

  it('keeps insertion ordering for events with tied execution times', () => {
    const queue = new EventQueue()
    for (const [sourceId, at] of [[8, 2], [9, 1], [10, 2]]) {
      queue.push({ sourceId, at, x: 0, y: 0, radius: 5, damage: 1, chainId: 0, generation: 0 })
    }
    expect(queue.take(0)).toBeUndefined()
    expect([queue.take(2)?.sourceId, queue.take(2)?.sourceId, queue.take(2)?.sourceId]).toEqual([9, 8, 10])
  })
})

describe('progression and run rules', () => {
  it('settles highest combo tier once against the sum of base rewards', () => {
    const combo = new ComboSystem()
    for (let i = 0; i < 25; i++) combo.add(2, i * 0.02)
    expect(combo.highest).toBe(25)
    expect(combo.settle()).toBe(13)
    expect(combo.settle()).toBe(0)
  })

  it('preserves XP overflow and grants a single upgrade per offer', () => {
    const game = fixture()
    game.addXP(xpNeeded(1) + xpNeeded(2) + 3)
    expect(game.state).toBe('LEVEL_UP')
    expect(new Set(game.offers.map(offer => offer.id)).size).toBe(3)
    const time = game.time
    game.step(1)
    expect(game.time).toBe(time)
    const first = game.offers[0].id
    expect(game.choose(first)).toBe(true)
    expect(game.level).toBe(3)
    const second = game.offers[0].id
    expect(game.choose(second)).toBe(true)
    expect(game.state).toBe('PLAYING')
    expect(game.xp).toBe(3)
    expect(game.choose(second)).toBe(false)
    expect(Object.values(game.ranks).reduce((sum, rank) => sum + rank, 0)).toBe(2)
  })

  it('stacks ranks and caps interval and propagation', () => {
    const game = fixture(0)
    for (let i = 0; i < 2; i++) {
      game.addXP(xpNeeded(game.level))
      expect(game.choose('radius')).toBe(true)
    }
    expect(game.cursorRadius).toBeCloseTo(31.2)
    Object.assign(game.ranks, { rapid: 9, chain: 3, power: 2, blastRadius: 2, blastPower: 2 })
    expect(game.pulseInterval).toBe(balance.cursor.minimum)
    expect(game.chainChance).toBe(1)
    expect(game.cursorDamage).toBe(3)
    expect(game.blastRadius).toBe(49)
    expect(game.blastDamage).toBe(3)
  })

  it('ramps waves, recovers below the threshold, and amplifies at cap', () => {
    expect(spawnRate(0)).toBe(2)
    expect(spawnRate(28)).toBeCloseTo(3.5)
    expect(spawnRate(241)).toBe(50)
    expect(infectionRate(0, 0)).toBeLessThan(0)
    expect(infectionRate(125, 0)).toBe(0)
    expect(infectionRate(500, 0)).toBeGreaterThan(infectionRate(250, 0))
    expect(infectionRate(500, 10)).toBeGreaterThan(infectionRate(500, 0))
  })

  it('rejects invalid transitions, freezes on pause and resets after results', () => {
    const game = new Game()
    expect(game.transition('LEVEL_UP')).toBe(false)
    game.start()
    expect(game.zombies.size).toBe(0)
    expect(game.director.pending).toBe(balance.initial)
    game.pause()
    game.step(1)
    expect(game.time).toBe(0)
    game.start()
    expect(game.state).toBe('PAUSED')
    game.resume()
    game.bossDefeated = true
    game.time = balance.duration - dt / 2
    game.step(dt)
    expect(game.state).toBe('VICTORY')
    game.results()
    game.start()
    expect([game.state, game.time, game.director.pending]).toEqual(['PLAYING', 0, balance.initial])
  })

  it('loses when capped population drives infection to 100 percent', () => {
    const game = fixture()
    for (let i = 0; i < balance.cap; i++) game.spawn('normal', 40, 50)
    game.infection = 99.95
    game.step(dt)
    expect(game.state).toBe('GAME_OVER')
    expect(game.infection).toBe(100)
  })
})

describe('special upgrades', () => {
  it('adds a triple-damage primary and a delayed secondary', () => {
    const game = fixture(0)
    Object.assign(game.ranks, { critical: 1, double: 1 })
    const source = game.spawn('normal', 100, 100)
    const tank = game.spawn('tank', 127, 100)
    game.damage(source, 1)
    game.step(dt)
    expect(tank.hp).toBe(2)
    expect(game.queue.size).toBe(1)
    for (let i = 0; i < 10; i++) game.step(dt)
    expect(tank.hp).toBe(0)
  })

  it('zaps multiple zombies outside the direct field', () => {
    const effects: Feedback[] = []
    const game = fixture(0, event => effects.push(event))
    game.ranks.lightning = 1
    game.spawn('tank', 140, 100)
    game.spawn('tank', 160, 100)
    game.spawn('tank', 180, 100)
    game.step(dt, [], { x: 70, y: 100 })
    expect(effects.filter(event => event.kind === 'lightning')).toHaveLength(2)
  })

  it('creates poison and damages a tank independently of explosion damage', () => {
    const game = fixture(0)
    game.ranks.toxic = 1
    const source = game.spawn('normal', 100, 100)
    const tank = game.spawn('tank', 129, 100)
    game.damage(source, 1)
    game.step(dt)
    expect(game.zones.some(zone => zone.kind === 'toxic')).toBe(true)
    expect(tank.hp).toBe(3)
  })

  it('pulls zombies toward an active gravity well', () => {
    const game = fixture(0)
    game.ranks.gravity = 4
    const z = game.spawn('tank', 150, 100)
    const active = { x: 80, y: 100 }
    game.step(dt, [], active)
    expect(game.zones[0].kind).toBe('gravity')
    game.step(dt, [], active)
    expect(z.vx).toBeLessThan(0)
  })

  it('leaves a damaging trail after a drag', () => {
    const game = fixture(0)
    game.ranks.fire = 2
    const z = game.spawn('tank', 105, 100)
    game.step(dt, [[{ x: 60, y: 100 }, { x: 145, y: 100 }]])
    expect(game.zones.some(zone => zone.kind === 'fire')).toBe(true)
    expect(z.hp).toBeLessThan(4)
  })
})
