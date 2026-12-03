import { difficultyPresets, type DifficultyId } from '../config/difficulty'
import { type NodeId, type UpgradeLevels } from '../config/permanent'
import { aggregate, getLevel, upgradeRegistry } from './UpgradeRegistry'

export function difficultyFor(id: DifficultyId, levels: Readonly<UpgradeLevels>) {
  const preset = difficultyPresets.find(tier => tier.id === id) ?? difficultyPresets[0]
  const mods = aggregate(levels)
  const required: [NodeId, number][] = []
  const requireBonus = (node: NodeId, amount: number) => {
    if (amount > 0) required.push([node, Math.ceil(amount / upgradeRegistry.get(node)!.effects[0][1] - 1e-9)])
  }
  if (preset.id === 'extinction') required.push(['H05', 1])
  else requireBonus('H01', preset.spawn)
  requireBonus('H02', preset.density)
  requireBonus('H03', preset.elite)
  const missing = required.filter(([node, level]) => getLevel(levels, node) < level)
  return {
    ...preset, required, missing, unlocked: missing.length === 0,
    spawnMultiplier: 1 + preset.spawn,
    density: preset.id === 'extinction' ? Math.max(preset.density, mods.hordeDensity) : preset.density,
    elite: preset.id === 'extinction' ? Math.max(preset.elite, mods.hordeElite) : preset.elite,
    rewardMultiplier: (1 + mods.hordeGold * preset.rewardShare) * (1 + preset.extraReward),
  }
}

export function selectedDifficulty(id: DifficultyId, levels: Readonly<UpgradeLevels>) {
  const difficulty = difficultyFor(id, levels)
  return difficulty.unlocked ? difficulty : difficultyFor('normal', levels)
}
