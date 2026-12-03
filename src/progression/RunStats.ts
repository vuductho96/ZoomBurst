import { balance, upgrades, type UpgradeId } from '../config/balance'
import { economy, type UpgradeLevels } from '../config/permanent'
import { skills, type SkillId } from '../config/skills'
import type { DifficultyId } from '../config/difficulty'
import { selectedDifficulty } from './Difficulty'
import { aggregate } from './UpgradeRegistry'

const probability = (number: number) => Math.max(0, Math.min(1, number))

export class RunStats {
  private readonly mods
  readonly difficulty

  constructor(levels: Readonly<UpgradeLevels> = {}, id: DifficultyId = 'normal',
    private readonly rank: (id: UpgradeId) => number = () => 0) {
    this.mods = aggregate(levels)
    this.difficulty = Object.freeze(selectedDifficulty(id, levels))
  }

  get cursorRadius() { return balance.cursor.radius * (1 + this.mods.field) * (1 + this.mods.handRadius) * (1 + this.rank('radius') * upgrades[0].value) }
  get cursorDamage() { return (balance.cursor.damage + this.mods.touch + this.rank('power') * upgrades[1].value) * (1 + this.mods.handDamage) }
  get pulseInterval() { return Math.max(balance.cursor.minimum, balance.cursor.interval * (1 - this.mods.pulse) * (1 - upgrades[2].value) ** this.rank('rapid')) }
  get criticalChance() { return probability(this.mods.critical) }
  get blastRadius() { return balance.blast.radius * (1 + this.mods.shockwave) * (1 + this.mods.singularity) * (1 + this.rank('blastRadius') * upgrades[3].value) }
  get blastDamage() { return balance.blast.damage + this.mods.blast + this.rank('blastPower') * upgrades[4].value }
  get chainChance() { return probability(balance.blast.chance + this.mods.chain + this.rank('chain') * upgrades[5].value) }
  get secondaryChance() { return probability(this.mods.secondary + this.rank('double') * balance.special.double) }
  get goldMultiplier() { return (1 + this.mods.gold) * (1 + this.mods.golden) * this.difficulty.rewardMultiplier }
  get xpMultiplier() { return 1 + this.mods.experience }
  get infectionGrowth() { return Math.max(economy.minimumInfectionGrowth, 1 - this.mods.resistance) * this.difficulty.risk }
  get rareWeight() { return 1 + this.mods.lucky }
  get victoryBonus() { return economy.victoryBonus + this.mods.victory }

  cooldown(id: SkillId) {
    const skill = skills[id]
    const { haste } = skill.modifiers
    return Math.max(skill.minimumCooldown, skill.cooldown * (1 - this.mods.haste) *
      (1 - this.mods.archHaste) * haste.multiplier ** this.rank(haste.rank))
  }

  get meteorRadius() {
    const { radius } = skills.meteor.modifiers
    return skills.meteor.radius * (1 + this.mods.meteorRadius) * (1 + radius.perRank * this.rank(radius.rank))
  }
  get meteorDamage() {
    const { damage } = skills.meteor.modifiers
    return skills.meteor.damage * (1 + this.mods.meteorDamage) * (1 + this.mods.archDamage) * (1 + damage.perRank * this.rank(damage.rank))
  }
  get thunderDamage() {
    const { damage } = skills.thunder.modifiers
    return skills.thunder.damage * (1 + this.mods.thunderDamage) * (1 + this.mods.archDamage) * (1 + damage.perRank * this.rank(damage.rank))
  }
  get thunderTargets() {
    const { targets } = skills.thunder.modifiers
    return skills.thunder.targets + this.mods.thunderTargets + targets.perRank * this.rank(targets.rank)
  }
  get freezeDuration() {
    const { duration } = skills.freeze.modifiers
    return Math.min(economy.maximumFreezeDuration, skills.freeze.duration + this.mods.frost +
      Math.min(duration.maximum - skills.freeze.duration, duration.perRank * this.rank(duration.rank)))
  }
}
