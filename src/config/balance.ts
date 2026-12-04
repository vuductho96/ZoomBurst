export const balance = {
  duration: 300, initial: 30, cap: 500, stressCap: 1000,
  boss: { finalSeconds: 10, hp: 72, radius: 41, speed: 22, gold: 60, xp: 20, name: 'Cathedral Overlord',
    healTime: 1.05, healFraction: .2 },
  runnerDash: { chance: .30, cooldown: 3.2, distance: 45 },
  step: 1 / 60, clamp: 0.1, eventBudget: 85, cellSize: 72,
  cursor: { radius: 24, damage: 1, interval: 0.1, minimum: 0.034 },
  blast: { radius: 35, damage: 1, duration: 0.35, chance: 0.7, delay: 0.08 },
  destructionFx: {
    mediumRadius: 50, largeRadius: 90, mediumCount: 10, largeCount: 25, massiveCount: 50,
    shake: [0, 1.4, 2.6, 3.6], particleCount: [11, 16, 24, 42],
  },
  chainLabels: new Map([[6, 'CHAIN REACTION!'], [18, 'MEGA BURST!'], [45, 'MASSIVE EXPLOSION!'], [90, 'TOTAL ANNIHILATION!']]),
  spawn: [[0, 2], [30, 5], [60, 10], [120, 20], [180, 35], [240, 50]],
  transition: 4, formationSize: [1, 3, 6, 10], formationSpacing: 15, wander: [0.7, 2.7],
  glide: 5, clusterChance: 0.72, baseRadius: 10,
  infection: { safe: 0.25, growth: 7.5, decay: 2.3, blocked: 0.16, warning: 30, danger: 65 },
  comboVisuals: [[250, 'APOCALYPSE'], [100, 'DIVINE WRATH'], [50, 'MASS PURIFICATION'], [20, 'JUDGMENT'], [0, 'COMBO']] as const,
  combo: { timeout: 1.5, maxGoldPerRun: 4500, tiers: [
    [10, 'MULTI KILL', 1.1], [25, 'MASSACRE', 1.25], [50, 'MEGA BURST', 1.5],
    [100, 'ANNIHILATION', 2], [250, 'APOCALYPSE', 3], [500, 'EXTINCTION', 5],
  ] as const },
  xp: { base: 12, growth: 1.23 },
  special: {
    critical: 0.12, criticalMultiplier: 3, double: 0.14, doubleDelay: 0.16,
    lightningInterval: 1.4, lightningRadius: 135, lightningTargets: 2, lightningDamage: 1,
    toxicChance: 0.18, toxicRadius: 34, toxicDuration: 1.3, toxicTick: 0.36, toxicDamage: 1,
    gravityInterval: 3.1, gravityRadius: 115, gravityDuration: 0.85, gravityPull: 115,
    fireRadius: 14, fireDuration: 0.65, fireTick: 0.26, fireDamage: 1,
  },
}
export const types = {
  normal: { hp: 1, speed: 35, gold: 1, xp: 1, size: 1, blast: 1, color: '#a2d774', unlock: 0, weight: 65, turn: 1 },
  runner: { hp: 1, speed: 85, gold: 2, xp: 2, size: 0.8, blast: 1, color: '#d7ed76', unlock: 20, weight: 20, turn: 0.45 },
  tank: { hp: 5, speed: 18, gold: 5, xp: 4, size: 1.6, blast: 1, color: '#79ceb7', unlock: 48, weight: 12, turn: 1.25 },
  exploder: { hp: 2, speed: 28, gold: 3, xp: 3, size: 1.2, blast: 3, color: '#ff9855', unlock: 70, weight: 16, turn: 0.85 },
}
export type ZombieType = keyof typeof types
export const upgrades = [
  { id: 'radius', name: 'Cursor Expansion', description: '+15% field radius per rank', rarity: 'Common', max: 8, value: 0.15, symbol: '◎' },
  { id: 'power', name: 'Destruction Power', description: '+1 field damage per pulse', rarity: 'Common', max: 6, value: 1, symbol: '✦' },
  { id: 'rapid', name: 'Rapid Pulse', description: 'Pulses are 12% faster per rank, down to a 34 ms interval', rarity: 'Common', max: 9, value: 0.12, symbol: '↯' },
  { id: 'blastRadius', name: 'Mega Blast', description: '+20% explosion radius per rank', rarity: 'Common', max: 8, value: 0.2, symbol: '✹' },
  { id: 'blastPower', name: 'Blast Power', description: '+1 damage per explosion', rarity: 'Rare', max: 6, value: 1, symbol: '✷' },
  { id: 'chain', name: 'Chain Master', description: '+10 percentage points to chain propagation, up to 100%', rarity: 'Rare', max: 3, value: 0.1, symbol: '⛓' },
  { id: 'critical', name: 'Critical Blast', description: '+12 percentage points to the chance of a triple-damage blast', rarity: 'Rare', max: 5, value: 0, symbol: '✺' },
  { id: 'double', name: 'Double Detonation', description: '+14 percentage points to the chance of a second blast', rarity: 'Rare', max: 5, value: 0, symbol: '◉' },
  { id: 'lightning', name: 'Lightning Chain', description: 'While held, zap 2 targets per rank every 1.4 seconds', rarity: 'Epic', max: 4, value: 0, symbol: 'ϟ' },
  { id: 'toxic', name: 'Toxic Cloud', description: '+18 percentage points per rank to leave poison on a death', rarity: 'Epic', max: 5, value: 0, symbol: '☣' },
  { id: 'gravity', name: 'Gravity Well', description: 'While held, pull enemies to the field every 3.1 seconds. Pull strength scales with rank', rarity: 'Epic', max: 4, value: 0, symbol: '◌' },
  { id: 'fire', name: 'Fire Trail', description: 'Dragging leaves embers. Each ember pulse deals 1 damage per rank', rarity: 'Epic', max: 4, value: 0, symbol: '♨' },
  { id: 'arcaneHaste', name: 'Arcane Haste', description: 'Multiply skill cooldowns by 0.9 per rank. Minimums: 7s Meteor, 6s Thunder, 10s Freeze.', rarity: 'Rare', max: 8, symbol: '◴' },
  { id: 'meteorExpansion', name: 'Meteor Expansion', description: '+20% of base Meteor radius per rank.', rarity: 'Rare', max: 4, symbol: '◎' },
  { id: 'meteorOverload', name: 'Meteor Overload', description: '+30% of base Meteor damage per rank.', rarity: 'Common', max: 4, symbol: '☄' },
  { id: 'thunderCascade', name: 'Thunder Cascade', description: '+5 maximum Thunder targets per rank.', rarity: 'Rare', max: 4, symbol: 'ϟ' },
  { id: 'superconductor', name: 'Superconductor', description: '+25% of base Thunder damage per rank.', rarity: 'Common', max: 4, symbol: '✦' },
  { id: 'absoluteZero', name: 'Absolute Zero', description: '+0.5 seconds of Freeze per rank, up to 5 seconds.', rarity: 'Epic', max: 4, symbol: '❄' },
] as const
export type UpgradeId = typeof upgrades[number]['id']
