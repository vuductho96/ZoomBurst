const haste = { rank: 'arcaneHaste', multiplier: 0.9 } as const

export const skills = {
  meteor: {
    name: 'Meteor', description: 'Call down a fireball at your aim point.',
    key: '1', icon: '☄', aliases: ['meteor', 'thiên thạch'], targeting: 'pointer-or-cluster',
    cooldown: 15, minimumCooldown: 7, radius: 120, damage: 12, duration: 0.45,
    modifiers: { haste, radius: { rank: 'meteorExpansion', perRank: 0.20 }, damage: { rank: 'meteorOverload', perRank: 0.30 } },
    visual: { color: '#ffaf71', rgb: '255,146,77', impactDuration: 0.62, fallDistance: 170, shake: 4.5 },
    audio: { cast: 'meteor', impact: 'meteorImpact' },
  },
  thunder: {
    name: 'Thunder', description: 'Strike near your aim point and jump to nearby targets.',
    key: '2', icon: 'ϟ', aliases: ['thunder', 'sấm sét'], targeting: 'nearest-chain',
    cooldown: 12, minimumCooldown: 6, radius: 100, damage: 5, duration: 0.8, targets: 20,
    modifiers: { haste, targets: { rank: 'thunderCascade', perRank: 5 }, damage: { rank: 'superconductor', perRank: 0.25 } },
    visual: { color: '#8ad9ff', rgb: '115,201,255', arcDuration: 0.22 },
    audio: { cast: 'thunder', impact: 'thunderStrike' },
  },
  freeze: {
    name: 'Freeze', description: 'Stop movement throughout the arena, including new arrivals.',
    key: '3', icon: '❄', aliases: ['freeze', 'đóng băng'], targeting: 'arena',
    cooldown: 20, minimumCooldown: 10, radius: Infinity, damage: 0, duration: 3,
    modifiers: { haste, duration: { rank: 'absoluteZero', perRank: 0.5, maximum: 5 } },
    visual: { color: '#a9fff1', rgb: '123,248,230', waveDuration: 0.72 },
    audio: { cast: 'freeze' },
  },
} as const

export type SkillId = keyof typeof skills
export const skillIds = Object.keys(skills) as SkillId[]
export type SkillInput = 'keyboard' | 'button' | 'voice'
export type SkillAudio = 'meteor' | 'meteorImpact' | 'thunder' | 'thunderStrike' | 'freeze'
