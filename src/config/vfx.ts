export const vfxQuality = ['Low', 'Medium', 'High', 'Ultra'] as const
export type VfxQuality = typeof vfxQuality[number]
export const isVfxQuality = (value: unknown): value is VfxQuality => vfxQuality.some(quality => quality === value)

export const vfxPresets = {
  Low: { particles: 80, impacts: 24, arcs: 14, labels: 9, emission: .30, detail: 0 },
  Medium: { particles: 220, impacts: 40, arcs: 24, labels: 16, emission: .65, detail: 1 },
  High: { particles: 420, impacts: 58, arcs: 36, labels: 22, emission: 1, detail: 2 },
  Ultra: { particles: 720, impacts: 76, arcs: 46, labels: 28, emission: 1.3, detail: 3 },
} as const
