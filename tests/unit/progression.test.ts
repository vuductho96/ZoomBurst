import { describe, expect, it } from 'vitest'
import { balance, types } from '../../src/config/balance'
import { economy, permanentNodes, type PermanentNode, type UpgradeLevels } from '../../src/config/permanent'
import { Game } from '../../src/core/Game'
import { difficultyFor, selectedDifficulty } from '../../src/progression/Difficulty'
import { applySettlement, decodeProfile, defaultSettings, migrateLegacy, newProfile, runRewards, type RunLedger } from '../../src/progression/Profile'
import { RunStats } from '../../src/progression/RunStats'
import { aggregate, levelCost, quote, upgradeRegistry, validateRegistry } from '../../src/progression/UpgradeRegistry'

const full = Object.fromEntries(permanentNodes.map(node => [node.id, node.max])) as UpgradeLevels
const point = { x: 220, y: 190 }

describe('mutation upgrade registry', () => {
  it('loads 25 nodes into five valid prerequisite trees', () => {
    expect(upgradeRegistry.size).toBe(25)
    expect(new Set(permanentNodes.map(node => node.branch)).size).toBe(5)
    for (const node of permanentNodes) {
      expect(levelCost(node, 0)).toBe(node.cost)
      expect(levelCost(node, node.max - 1)).toBeGreaterThanOrEqual(node.cost)
      expect(quote(node, full, 1_000_000, 'max')).toMatchObject({ locked: false, maxed: true, count: 0, cost: 0 })
    }
  })

  it('rejects repeated IDs, invalid costs, invalid effects, missing prerequisites and cycles', () => {
    const root = permanentNodes[0]
    const child = permanentNodes[1]
    expect(() => validateRegistry([root, root])).toThrow('Duplicate')
    expect(() => validateRegistry([{ ...root, max: 1.5 }])).toThrow('Invalid node')
    expect(() => validateRegistry([{ ...root, cost: -1 }])).toThrow('Invalid node')
    expect(() => validateRegistry([{ ...root, effects: [['wrong', 1]] } as unknown as PermanentNode])).toThrow('Invalid effect')
    expect(() => validateRegistry([child])).toThrow('Invalid prerequisite')
    expect(() => validateRegistry([{ ...root, requires: [['D02', 1]] }, child])).toThrow('Circular')
  })

  it('quotes exact buy 1, buy 5, partial and buy max costs', () => {
    const root = upgradeRegistry.get('D01')!
    const child = upgradeRegistry.get('D02')!
    expect(quote(root, {}, 99, 1)).toMatchObject({ count: 0, cost: 0, nextCost: 100 })
    expect(quote(root, {}, 100, 1)).toMatchObject({ count: 1, cost: 100 })
    expect(quote(root, {}, 1000, 5)).toMatchObject({ count: 5, cost: 906 })
    expect(quote(root, {}, 300, 5)).toMatchObject({ count: 2, cost: 230 })
    expect(quote(root, { D01: 19 }, 900_000, 'max')).toMatchObject({ count: 1, cost: levelCost(root, 19) })
    expect(quote(child, { D01: 2 }, 2000, 'max')).toMatchObject({ locked: true, count: 0 })
    expect(quote(child, { D01: 3 }, 2000, 'max').count).toBeGreaterThan(1)
    expect(quote(root, {}, Infinity, 'max').count).toBe(0)
  })

  it('applies starting and temporary stats from separate layers with caps', () => {
    const mods = aggregate(full)
    expect(mods.hordeSpawn).toBe(1)
    expect(mods.extinction).toBe(1)
    expect(mods.thunderTargets).toBe(10)
    const stats = new RunStats(full, 'normal', () => 100)
    expect(stats.cursorDamage).toBeCloseTo(131.25)
    expect(stats.criticalChance).toBeCloseTo(.3)
    expect(stats.chainChance).toBe(1)
    expect(stats.secondaryChance).toBe(1)
    expect(stats.pulseInterval).toBe(balance.cursor.minimum)
    expect(stats.cooldown('meteor')).toBe(7)
    expect(stats.freezeDuration).toBe(economy.maximumFreezeDuration)
    expect(stats.rareWeight).toBeCloseTo(1.75)
  })
})

describe('live gameplay and horde', () => {
  it('applies direct damage, radius, critical damage and interval to the actual cursor', () => {
    const game = new Game(() => .1)
    game.start({ D01: 5, D02: 5, D03: 5, D04: 10 })
    game.clearArena()
    const tank = game.spawn('tank', point.x + 42, point.y)
    game.step(balance.step, [[point]])
    expect(tank.hp).toBeCloseTo(1)
    expect(game.cursorRadius).toBeCloseTo(27.6)
    expect(tank.nextHit - game.time).toBeCloseTo(.09)
  })

  it('modifies real explosions, prevents secondary lineages from creating extra secondaries, and records chain size', () => {
    const game = new Game(() => 0)
    game.start({ C01: 5, C02: 5, C03: 5, C04: 5 })
    game.clearArena()
    const start = game.spawn('normal', 100, 100)
    const tank = game.spawn('tank', 151, 100)
    game.damage(start, 1)
    expect(game.queue.size).toBe(2)
    game.step(balance.step)
    expect(tank.hp).toBeCloseTo(3)
    const z = game.spawn('normal', 280, 280)
    const before = game.queue.size
    game.damage(z, 1, { chainId: 999, generation: 1, noSecondary: true })
    expect(game.queue.size - before).toBe(1)
    expect(game.longestChain).toBeGreaterThan(0)
  })

  it('uses one Arcane math path for actual cast radius, damage, targets, duration and cooldown', () => {
    const game = new Game()
    game.start({ A01: 10, A02: 10, A03: 10, A04: 10, A05: 1 })
    game.clearArena()
    game.skills.cast('meteor', 'voice', point)
    game.skills.cast('freeze', 'keyboard')
    expect(game.skills.meteor?.radius).toBeCloseTo(144)
    expect(game.skills.meteor?.damage).toBeCloseTo(21.6)
    expect(game.skills.remaining('meteor')).toBeCloseTo(11.475)
    expect(game.runStats.thunderTargets).toBe(25)
    expect(game.runStats.thunderDamage).toBeCloseTo(9)
    expect(game.skills.freezeUntil).toBe(4)
    expect(game.skills.castCounts).toEqual({ meteor: 1, thunder: 0, freeze: 1 })
  })

  it('does not mutate a live run when permanent allocation changes and resets temporary ranks', () => {
    const game = new Game()
    const levels: UpgradeLevels = { D01: 1 }
    game.start(levels)
    game.ranks.power = 2
    levels.D01 = 5
    expect(game.cursorDamage).toBeCloseTo(3.2)
    game.finish(true); game.results(); game.start(levels)
    expect(game.cursorDamage).toBe(2)
    expect(game.rank('power')).toBe(0)
  })

  it('awards precise extraction gold and XP once and keeps infection pressure nonzero', () => {
    const game = new Game()
    game.start(full, 'extinction')
    game.clearArena()
    const z = game.spawn('normal', point.x, point.y)
    game.damage(z, 10)
    expect(game.baseGold).toBeCloseTo(1.6 * 1.2 * 1.45 * 1.15)
    expect(game.xp).toBeCloseTo(1.6)
    for (let index = 0; index < balance.cap; index++) game.spawn('normal', point.x, point.y)
    game.step(balance.step)
    expect(game.stats.infectionRate).toBeGreaterThan(0)
    expect(game.runStats.infectionGrowth).toBeCloseTo(.6 * 1.5)
  })

  it('requires exact unlocks, applies horde-specific risk and rewards, and retains the cap', () => {
    expect(difficultyFor('infested', { H01: 4 }).missing).toEqual([['H01', 5], ['H03', 1]])
    expect(selectedDifficulty('infested', { H01: 5 }).id).toBe('normal')
    expect(difficultyFor('infested', { H01: 5, H03: 1 }).spawnMultiplier).toBe(1.25)
    expect(difficultyFor('normal', full).rewardMultiplier).toBe(1)
    expect(difficultyFor('infested', full).rewardMultiplier).toBeCloseTo(1.1575)
    const extinction = difficultyFor('extinction', full)
    expect(extinction.rewardMultiplier).toBeCloseTo(1.6675)
    expect(extinction.density).toBeCloseTo(.45)
    expect(extinction.elite).toBeCloseTo(.15)
    const game = new Game(() => .98)
    game.start(full, 'extinction')
    expect(game.stats.spawnRate).toBe(6)
    expect([...game.zombies.values()].every(z => z.type === 'normal')).toBe(true)
    game.time = 245
    while (game.zombies.size < balance.cap) game.spawn('normal', 20, 20)
    game.step(.1)
    expect(game.zombies.size).toBe(balance.cap)
    expect(game.stats.spawnRate).toBe(150)
    expect(game.stats.blocked).toBeGreaterThan(0)
    expect(types.normal.hp).toBe(1)
  })
})

describe('gold ledger and saves', () => {
  const ledger = (profile = newProfile()): RunLedger => ({
    id: 'run-00001', number: 1, profileId: profile.profileId, won: true, tainted: false, baseGold: 120.9,
    comboGold: 30, victoryRate: .2, difficulty: 'normal', kills: 80, combo: 25, chain: 11, time: 300,
    voiceCasts: 1, casts: { meteor: 1, thunder: 0, freeze: 1 },
  })

  it('credits the exact, rounded base/bonus/victory once, and tracks lifetime stats', () => {
    const profile = newProfile()
    const run = ledger(profile)
    expect(applySettlement(profile, run)).toEqual({ base: 120, combo: 30, victory: 30, total: 180, previous: 0, balance: 180, record: true })
    expect(applySettlement(profile, run)).toBeUndefined()
    expect(applySettlement(profile, { ...run, id: 'run-00002' })).toBeUndefined()
    expect(profile.wallet).toEqual({ gold: 180, lifetimeGoldEarned: 180, lifetimeGoldSpent: 0 })
    expect(profile.progression).toMatchObject({ completedRuns: 1, victories: 1, defeats: 0, highestDifficulty: 'normal' })
    expect(profile.statistics).toMatchObject({ lifetimeKills: 80, highestKills: 80, highestCombo: 25, longestChain: 11, lifetimeSkillCasts: 2, lifetimeVoiceCasts: 1 })
    expect(decodeProfile(JSON.stringify(profile)).kind).toBe('valid')
  })

  it('credits defeat without victory bonus and rejects ineligible ledgers', () => {
    const profile = newProfile()
    const run = ledger(profile)
    expect(applySettlement(profile, { ...run, tainted: true })).toBeUndefined()
    expect(applySettlement(profile, { ...run, baseGold: Infinity })).toBeUndefined()
    expect(runRewards({ ...run, won: false }).total).toBe(150)
    expect(applySettlement(profile, { ...run, won: false })?.total).toBe(150)
    expect(profile.progression).toMatchObject({ victories: 0, defeats: 1, highestDifficulty: null })
  })

  it('settles the final combo within the gold cap', () => {
    const game = new Game()
    game.start()
    game.comboGold = balance.combo.maxGoldPerRun - 15
    for (let index = 0; index < 500; index++) game.combo.add(1, game.time)
    game.finish(true)
    expect(game.comboGold).toBe(balance.combo.maxGoldPerRun)
    game.finish(true)
    expect(game.gold).toBe(balance.combo.maxGoldPerRun)
  })

  it('migrates validated legacy settings and best kills without inventing gold or history', () => {
    const migrated = migrateLegacy({ volume: .4, mute: true, shake: false, language: 'vi-VN', vibration: 'yes', reduced: null }, 321, defaultSettings(true))
    expect(migrated.settings).toEqual({ volume: .4, mute: true, shake: false, language: 'vi-VN', vibration: false, reduced: true })
    expect(migrated.statistics.highestKills).toBe(321)
    expect(migrated.statistics.lifetimeKills).toBe(0)
    expect(migrated.wallet.gold).toBe(0)
    expect(migrated.progression.completedRuns).toBe(0)
  })

  it('rejects corrupt and future payloads, invalid money, unknown or illegal levels and locked difficulty', () => {
    const profile = newProfile()
    expect(decodeProfile('{bad').kind).toBe('invalid')
    expect(decodeProfile(JSON.stringify({ ...profile, schemaVersion: 99 })).kind).toBe('future')
    for (const permanentUpgrades of [{ D01: -1 }, { D01: 21 }, { D02: 1 }, { X01: 1 }]) {
      expect(decodeProfile(JSON.stringify({ ...profile, permanentUpgrades })).kind).toBe('invalid')
    }
    expect(decodeProfile(JSON.stringify({ ...profile, wallet: { ...profile.wallet, gold: 1 } })).kind).toBe('invalid')
    expect(decodeProfile(JSON.stringify({ ...profile, progression: { ...profile.progression, selectedDifficultyId: 'extinction' } })).kind).toBe('invalid')
  })
})
