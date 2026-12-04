import { describe, expect, it } from 'vitest'
import { balance } from '../../src/config/balance'
import { skills } from '../../src/config/skills'
import { Game, type Feedback } from '../../src/core/Game'

const dt = balance.step
function setup() {
  const events: Feedback[] = []
  const game = new Game(() => 0.1, event => events.push(event))
  game.start()
  game.clearArena()
  return { game, events, ticks: (count: number) => { for (let i = 0; i < count; i++) game.step(dt) } }
}

describe('active skills', () => {
  it('captures Meteor aim, delays impact, and uses shared rewards and chain reactions', () => {
    const { game, events, ticks } = setup()
    const aim = { x: 200, y: 200 }
    const direct = game.spawn('tank', 311, 200)
    const chained = game.spawn('normal', 341, 200)
    expect(game.skills.cast('meteor', 'keyboard', aim)).toEqual({ kind: 'cast' })
    aim.x = 500
    ticks(24)
    expect(direct.hp).toBe(5)
    ticks(4)
    expect(direct.alive).toBe(false)
    expect(chained.alive).toBe(false)
    expect([game.kills, game.gold, game.xp]).toEqual([2, 6, 5])
    expect(events.filter(event => event.kind === 'meteorImpact')).toEqual([
      { kind: 'meteorImpact', x: 200, y: 200, radius: 120 },
    ])
  })

  it('finds a group spanning a cell boundary when there is no aim point', () => {
    const { game } = setup()
    game.spawn('normal', 690, 440)
    for (const x of [119, 122, 128]) game.spawn('normal', x, 117)
    game.skills.cast('meteor', 'button')
    expect(game.skills.meteor?.x).toBeCloseTo(123)
    expect(game.skills.meteor?.y).toBeCloseTo(117)
  })

  it('strikes living targets sequentially within jump radius, at most once each', () => {
    const { game, events, ticks } = setup()
    const first = game.spawn('tank', 100, 110)
    const second = game.spawn('tank', 171, 110)
    const far = game.spawn('tank', 340, 110)
    first.hp = second.hp = far.hp = 50
    expect(game.skills.cast('thunder', 'button', first).kind).toBe('cast')
    ticks(1)
    expect([first.hp, second.hp]).toEqual([45, 50])
    ticks(15)
    expect([first.hp, second.hp, far.hp]).toEqual([45, 45, 50])
    expect(events.filter(event => event.kind === 'thunderStrike')).toHaveLength(2)
  })

  it('keeps Thunder bounded and boosts target count and damage per upgrade rank', () => {
    const { game, events, ticks } = setup()
    game.ranks.thunderCascade = 1
    game.ranks.superconductor = 2
    const tanks = Array.from({ length: 30 }, (_, i) => {
      const zombie = game.spawn('tank', 150 + (i % 6) * 30, 150 + Math.floor(i / 6) * 30)
      zombie.hp = 50
      return zombie
    })
    game.skills.cast('thunder', 'voice', tanks[0])
    ticks(50)
    expect(events.filter(event => event.kind === 'thunderStrike')).toHaveLength(25)
    expect(tanks.filter(tank => tank.hp === 42.5)).toHaveLength(25)
    expect(tanks.filter(tank => tank.hp === 50)).toHaveLength(5)
  })

  it('freezes existing and newly spawned zombies while time, spawning and attacks continue', () => {
    const { game, events, ticks } = setup()
    const runner = game.spawn('runner', 125, 110, { x: 650, y: 110 })
    expect(game.director.request('normal',4)).toBe(true)
    ticks(5)
    const x = runner.x
    game.skills.cast('freeze', 'voice')
    const start = game.time
    ticks(58)
    expect(runner.x).toBe(x)
    expect(game.stats.attempted).toBeGreaterThan(balance.initial)
    const newcomer = [...game.zombies.values()].find(z => z !== runner)!
    expect(newcomer).toBeDefined()
    const before = { x: newcomer.x, y: newcomer.y }
    ticks(10)
    expect({ x: newcomer.x, y: newcomer.y }).toEqual(before)
    expect(game.time).toBeCloseTo(start + 68 * dt)
    expect(game.skills.remaining('freeze')).toBeLessThan(20)
    const target = game.spawn('normal', 500, 340)
    game.step(dt, [[target]])
    expect(target.alive).toBe(false)
    expect(events).toContainEqual(expect.objectContaining({ kind: 'death', frozen: true }))
    ticks(116)
    expect(game.skills.frozen).toBe(false)
    expect(runner.x).toBeGreaterThan(x)
  })

  it('uses one cooldown for every input source, holds while paused and resets between runs', () => {
    const { game, ticks } = setup()
    game.skills.cast('meteor', 'voice')
    for (const source of ['button', 'keyboard', 'voice'] as const) {
      expect(game.skills.cast('meteor', source)).toEqual({ kind: 'cooldown', remaining: skills.meteor.cooldown })
    }
    game.pause()
    ticks(100)
    expect(game.skills.cast('freeze', 'keyboard').kind).toBe('inactive')
    expect(game.skills.remaining('meteor')).toBe(15)
    expect(game.skills.activeCount).toBe(1)
    game.resume()
    ticks(60 * 15)
    expect(game.skills.remaining('meteor')).toBeCloseTo(0)
    expect(game.skills.cast('meteor', 'button').kind).toBe('cast')
    game.finish(false); game.results(); game.start()
    expect(game.skills.activeCount).toBe(0)
    expect(game.skills.remaining('meteor')).toBe(0)
    expect(game.skills.activations).toEqual({ voice: 0, button: 0, keyboard: 0 })
  })

  it('caps cooldown reductions and Freeze duration and stacks Meteor size and damage', () => {
    const { game } = setup()
    Object.assign(game.ranks, { arcaneHaste: 8, meteorExpansion: 2, meteorOverload: 2, absoluteZero: 4 })
    expect(game.skills.cooldown('meteor')).toBe(7)
    expect(game.skills.cooldown('thunder')).toBe(6)
    expect(game.skills.cooldown('freeze')).toBe(10)
    game.skills.cast('meteor', 'button', { x: 100, y: 130 })
    game.skills.cast('freeze', 'keyboard')
    expect(game.skills.meteor?.radius).toBeCloseTo(168)
    expect(game.skills.meteor?.damage).toBeCloseTo(19.2)
    expect(game.skills.freezeUntil).toBe(5)
  })

  it('does not consume Thunder cooldown if there are no targets', () => {
    const { game } = setup()
    expect(game.skills.cast('thunder', 'keyboard')).toEqual({ kind: 'no-target' })
    expect(game.skills.remaining('thunder')).toBe(0)
  })
})
