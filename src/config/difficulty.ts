export const difficultyPresets = [
  { id: 'normal', name: 'Normal', spawn: 0, density: 0, elite: 0, risk: 1, rewardShare: 0, recommended: 0, extraReward: 0 },
  { id: 'infested', name: 'Infested', spawn: 0.25, density: 0, elite: 0.01, risk: 1.08, rewardShare: 0.35, recommended: 8, extraReward: 0 },
  { id: 'outbreak', name: 'Outbreak', spawn: 0.50, density: 0.15, elite: 0.04, risk: 1.16, rewardShare: 0.55, recommended: 20, extraReward: 0 },
  { id: 'apocalypse', name: 'Apocalypse', spawn: 1, density: 0.30, elite: 0.10, risk: 1.30, rewardShare: 0.8, recommended: 42, extraReward: 0 },
  { id: 'extinction', name: 'Extinction', spawn: 2, density: 0.30, elite: 0.10, risk: 1.50, rewardShare: 1, recommended: 65, extraReward: 0.15 },
] as const
export type DifficultyId = typeof difficultyPresets[number]['id']
export const isDifficulty = (value: unknown): value is DifficultyId => difficultyPresets.some(tier => tier.id === value)
