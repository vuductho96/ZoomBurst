import { balance } from '../src/config/balance'
import { difficultyPresets, type DifficultyId } from '../src/config/difficulty'
import { permanentNodes, type BranchId, type NodeId, type UpgradeLevels } from '../src/config/permanent'
import { difficultyFor } from '../src/progression/Difficulty'
import { runRewards } from '../src/progression/Profile'
import { RunStats } from '../src/progression/RunStats'
import { getLevel, levelCost, quote, upgradeRegistry } from '../src/progression/UpgradeRegistry'

const checkpoints = [1, 5, 10, 25, 50, 100]
type Goal = [NodeId, number]
interface Scenario {
  name: string; rawGold: number; comboGold: number; winsOutOfTen: number
  focus: BranchId; coverage: number; farm: boolean
}

const scenarios: Scenario[] = [
  { name: 'Casual', rawGold: 115, comboGold: 10, winsOutOfTen: 0, focus: 'destruction', coverage: .30, farm: false },
  { name: 'Average active', rawGold: 380, comboGold: 60, winsOutOfTen: 2, focus: 'destruction', coverage: .55, farm: false },
  { name: 'High skill', rawGold: 1150, comboGold: 420, winsOutOfTen: 7, focus: 'chain', coverage: .75, farm: false },
  { name: 'Destruction', rawGold: 430, comboGold: 85, winsOutOfTen: 3, focus: 'destruction', coverage: .60, farm: false },
  { name: 'Chain Reaction', rawGold: 430, comboGold: 85, winsOutOfTen: 3, focus: 'chain', coverage: .60, farm: false },
  { name: 'Arcane', rawGold: 430, comboGold: 85, winsOutOfTen: 3, focus: 'arcane', coverage: .60, farm: false },
  { name: 'Economy', rawGold: 430, comboGold: 85, winsOutOfTen: 3, focus: 'economy', coverage: .60, farm: false },
  { name: 'Horde farming', rawGold: 430, comboGold: 85, winsOutOfTen: 3, focus: 'horde', coverage: .60, farm: true },
]

const priorities: Record<BranchId, Goal[]> = {
  destruction: [['D01',5],['D02',5],['D03',5],['D04',3]],
  chain: [['C01',5],['C02',5],['C03',5],['C04',3]],
  arcane: [['A01',3],['A02',5],['A03',5],['A04',5]],
  economy: [['E01',3],['E02',5],['E03',5],['E04',3]],
  horde: [['H01',5],['H03',1],['H01',10],['H02',5],['H03',5],['H04',5]],
}
function plan(scenario: Scenario): Goal[] {
  const branch = permanentNodes.filter(node => node.branch === scenario.focus)
  const capstone = branch.find(node => node.tier === 4)!
  const roots = permanentNodes.filter(node => node.branch !== scenario.focus && node.tier === 1)
  return [
    [branch[0].id, 1],
    ...roots.map((node): Goal => [node.id, 1]),
    ...priorities[scenario.focus],
    ...capstone.requires.map(([id, rank]): Goal => [id, rank]),
    [capstone.id, 1],
    ...branch.map((node): Goal => [node.id, node.max]),
    ...permanentNodes.filter(node => node.branch !== scenario.focus).map((node): Goal => [node.id, node.max]),
  ]
}

function simulate(scenario: Scenario) {
  const goals = plan(scenario)
  const levels: UpgradeLevels = {}
  let current = 0
  let earned = 0
  let spent = 0
  let first = 0
  let five = 0
  let specialization = 0
  let infested = 0
  let capstone = 0
  const rows = []
  for (let run = 1; run <= checkpoints[checkpoints.length - 1]; run++) {
    const available = difficultyPresets.filter(tier => difficultyFor(tier.id, levels).unlocked)
    const id: DifficultyId = scenario.farm ? available.at(-1)!.id : 'normal'
    const start = new RunStats(levels, id)
    // Higher power improves clear speed, with diminishing returns and finite kills available.
    const power = 0.23 * Math.log(start.cursorDamage) + 0.13 * Math.log(start.cursorRadius / balance.cursor.radius) +
      0.13 * Math.log(start.blastDamage) + 0.15 * Math.log(start.blastRadius / balance.blast.radius) +
      0.12 * Math.log(15 / start.cooldown('meteor')) + 0.10 * Math.log(start.meteorDamage / 12) +
      0.10 * Math.log(start.xpMultiplier) + 0.10 * Math.log(1 / Math.min(1, start.infectionGrowth))
    const clear = 1 + Math.min(0.9, power)
    const horde = 1 + (start.difficulty.spawnMultiplier - 1) * scenario.coverage + start.difficulty.density * .13
    const reward = start.goldMultiplier * clear * horde
    const won = (run * 7) % 10 < Math.max(0, scenario.winsOutOfTen - (available.length - 1) * Number(scenario.farm) + Math.floor(power * 2))
    const payout = runRewards({ baseGold: scenario.rawGold * reward, comboGold: Math.min(balance.combo.maxGoldPerRun, scenario.comboGold * reward ** 1.15),
      won, victoryRate: start.victoryBonus }).total
    earned += payout
    while (current < goals.length) {
      const [id, target] = goals[current]
      const node = upgradeRegistry.get(id)!
      const level = getLevel(levels, id)
      if (level >= target) { current++; continue }
      const offer = quote(node, levels, earned - spent, 1)
      if (!offer.count) break
      spent += offer.cost
      levels[id] = level + 1
      first ||= run
      if (node.tier === 4) capstone ||= run
    }
    const ranks = Object.values(levels).reduce((sum, level) => sum + level, 0)
    if (ranks >= 5) five ||= run
    const branchRanks = permanentNodes.filter(node => node.branch === scenario.focus).reduce((sum, node) => sum + getLevel(levels, node.id), 0)
    if (branchRanks >= 10) specialization ||= run
    if (difficultyFor('infested', levels).unlocked) infested ||= run

    if (checkpoints.includes(run)) {
      const next = new RunStats(levels)
      rows.push({
        run, lastPay: payout, meanPay: Math.round(earned / run), lifetime: earned, invested: spent, wallet: earned - spent, ranks, branchRanks,
        cursor: Number(next.cursorDamage.toFixed(2)), blastRadius: Number(next.blastRadius.toFixed(2)),
        meteorSecs: Number(next.cooldown('meteor').toFixed(2)), maxHorde: difficultyPresets.filter(tier => difficultyFor(tier.id, levels).unlocked).at(-1)!.name,
        levels: Object.entries(levels).map(([key, rank]) => key + ':' + rank).join(' '),
      })
    }
  }
  return { scenario: scenario.name, milestones: { first, five, specialization, infested, capstone }, rows }
}

const results = scenarios.map(simulate)
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(results, null, 2))
} else {
  console.log('Deterministic estimates, not measured gameplay. Zero milestones were not reached in 100 runs.')
  for (const result of results) {
    console.log('\n' + result.scenario, result.milestones)
    console.table(result.rows.map(({ levels: _levels, ...row }) => row))
    console.log('Final ranks  ' + result.rows.at(-1)!.levels)
  }
  console.log('\nSequential cost examples')
  console.table(permanentNodes.filter(node => node.tier === 1 || node.tier === 4).map(node => ({
    node: node.name, first: levelCost(node, 0), fifth: node.max >= 5 ? levelCost(node, 4) : '—',
    final: levelCost(node, node.max - 1), allRanks: Array.from({ length: node.max }, (_, index) => levelCost(node, index)).reduce((a, b) => a + b, 0),
  })))
}
