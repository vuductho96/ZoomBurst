export const branches = [
  { id: 'destruction', name: 'Destruction', color: '#ff8c66', icon: '✦' },
  { id: 'chain', name: 'Chain Reaction', color: '#8bd8ff', icon: '✹' },
  { id: 'arcane', name: 'Arcane Mastery', color: '#d6a8ff', icon: 'ϟ' },
  { id: 'horde', name: 'Horde Evolution', color: '#bee87e', icon: '✣' },
  { id: 'economy', name: 'Economy & Resistance', color: '#f5ce78', icon: '◈' },
] as const
export type BranchId = typeof branches[number]['id']
export type NodeId = 'D01' | 'D02' | 'D03' | 'D04' | 'D05' | 'C01' | 'C02' | 'C03' | 'C04' | 'C05' |
  'A01' | 'A02' | 'A03' | 'A04' | 'A05' | 'H01' | 'H02' | 'H03' | 'H04' | 'H05' | 'E01' | 'E02' | 'E03' | 'E04' | 'E05'

export const effectLabels = {
  touch: ['Cursor damage', 'flat'], field: ['Base field radius', 'percent'],
  pulse: ['Base pulse interval', 'reduction'], critical: ['Cursor critical chance (2× hit)', 'points'],
  handDamage: ['Final starting cursor damage', 'percent'], handRadius: ['Final starting field radius', 'percent'],
  blast: ['Explosion damage', 'flat'], shockwave: ['Base explosion radius', 'percent'],
  chain: ['Chain propagation chance', 'points'], secondary: ['Secondary explosion chance', 'points'],
  singularity: ['Final starting explosion radius', 'percent'],
  haste: ['Base skill cooldown', 'reduction'], meteorDamage: ['Base Meteor damage', 'percent'],
  meteorRadius: ['Base Meteor radius', 'percent'], thunderDamage: ['Base Thunder damage', 'percent'],
  thunderTargets: ['Thunder targets', 'flat'], frost: ['Freeze duration', 'seconds'],
  archDamage: ['Active skill damage', 'percent'], archHaste: ['Skill cooldown', 'reduction'],
  hordeSpawn: ['Selectable spawn bonus', 'points'], hordeDensity: ['Selectable cluster density', 'points'],
  hordeElite: ['Selectable elite chance', 'points'], hordeGold: ['Selectable horde rewards', 'points'],
  extinction: ['Extinction preset and risk bonus', 'unlock'],
  gold: ['Base zombie gold', 'percent'], experience: ['Base zombie XP', 'percent'],
  resistance: ['Infection growth', 'reduction'], lucky: ['Rare and Epic selection weight', 'percent'],
  golden: ['Gold income', 'percent'], victory: ['Victory settlement bonus', 'points'],
} as const
export type EffectId = keyof typeof effectLabels
export type Modifiers = Record<EffectId, number>
export type UpgradeLevels = Partial<Record<NodeId, number>>
export interface PermanentNode {
  id: NodeId
  branch: BranchId
  name: string
  max: number
  cost: number
  growth: number
  requires: readonly (readonly [NodeId, number])[]
  effects: readonly (readonly [EffectId, number, number?])[]
  tier: 1 | 2 | 3 | 4
}
export const permanentNodes: readonly PermanentNode[] = [
  { id:'D01', branch:'destruction', name:'Destructive Touch', tier:1, max:20, cost:100, growth:1.30, requires:[], effects:[['touch',0.2]] },
  { id:'D02', branch:'destruction', name:'Expanded Field', tier:2, max:20, cost:120, growth:1.32, requires:[['D01',3]], effects:[['field',0.03]] },
  { id:'D03', branch:'destruction', name:'Rapid Detonation', tier:2, max:15, cost:250, growth:1.35, requires:[['D01',5]], effects:[['pulse',0.02]] },
  { id:'D04', branch:'destruction', name:'Critical Touch', tier:3, max:15, cost:500, growth:1.40, requires:[['D02',5],['D03',5]], effects:[['critical',0.02]] },
  { id:'D05', branch:'destruction', name:'God Hand', tier:4, max:1, cost:25000, growth:1, requires:[['D01',15],['D02',10],['D03',10],['D04',10]], effects:[['handDamage',0.25],['handRadius',0.15]] },
  { id:'C01', branch:'chain', name:'Blast Amplification', tier:1, max:20, cost:120, growth:1.30, requires:[], effects:[['blast',0.2]] },
  { id:'C02', branch:'chain', name:'Shockwave Expansion', tier:2, max:20, cost:150, growth:1.32, requires:[['C01',3]], effects:[['shockwave',0.03]] },
  { id:'C03', branch:'chain', name:'Chain Potential', tier:2, max:15, cost:200, growth:1.35, requires:[['C01',5]], effects:[['chain',0.015]] },
  { id:'C04', branch:'chain', name:'Secondary Detonation', tier:3, max:15, cost:450, growth:1.40, requires:[['C02',5],['C03',5]], effects:[['secondary',0.01]] },
  { id:'C05', branch:'chain', name:'Chain Singularity', tier:4, max:1, cost:30000, growth:1, requires:[['C01',15],['C02',10],['C03',10],['C04',10]], effects:[['singularity',0.15],['secondary',0.05]] },
  { id:'A01', branch:'arcane', name:'Arcane Haste', tier:1, max:15, cost:150, growth:1.32, requires:[], effects:[['haste',0.015]] },
  { id:'A02', branch:'arcane', name:'Meteor Mastery', tier:2, max:20, cost:200, growth:1.33, requires:[['A01',3]], effects:[['meteorDamage',0.05],['meteorRadius',0.02]] },
  { id:'A03', branch:'arcane', name:'Thunder Mastery', tier:2, max:20, cost:200, growth:1.33, requires:[['A01',3]], effects:[['thunderDamage',0.05],['thunderTargets',1,2]] },
  { id:'A04', branch:'arcane', name:'Frost Mastery', tier:3, max:15, cost:200, growth:1.33, requires:[['A01',3]], effects:[['frost',0.1]] },
  { id:'A05', branch:'arcane', name:'Archmage', tier:4, max:1, cost:30000, growth:1, requires:[['A01',10],['A02',10],['A03',10],['A04',10]], effects:[['archDamage',0.20],['archHaste',0.10]] },
  { id:'H01', branch:'horde', name:'Increased Population', tier:1, max:20, cost:100, growth:1.28, requires:[], effects:[['hordeSpawn',0.05]] },
  { id:'H02', branch:'horde', name:'Dense Hordes', tier:2, max:15, cost:150, growth:1.32, requires:[['H01',3]], effects:[['hordeDensity',0.03]] },
  { id:'H03', branch:'horde', name:'Elite Mutation', tier:2, max:15, cost:300, growth:1.35, requires:[['H01',5]], effects:[['hordeElite',0.01]] },
  { id:'H04', branch:'horde', name:'High-Value Infection', tier:3, max:15, cost:350, growth:1.35, requires:[['H02',5],['H03',5]], effects:[['hordeGold',0.03]] },
  { id:'H05', branch:'horde', name:'Endless Swarm', tier:4, max:1, cost:35000, growth:1, requires:[['H01',15],['H02',10],['H03',10],['H04',10]], effects:[['extinction',1]] },
  { id:'E01', branch:'economy', name:'Gold Extraction', tier:1, max:20, cost:150, growth:1.32, requires:[], effects:[['gold',0.03]] },
  { id:'E02', branch:'economy', name:'Experience Extraction', tier:2, max:20, cost:150, growth:1.32, requires:[['E01',3]], effects:[['experience',0.03]] },
  { id:'E03', branch:'economy', name:'Infection Resistance', tier:2, max:20, cost:200, growth:1.35, requires:[['E01',3]], effects:[['resistance',0.02]] },
  { id:'E04', branch:'economy', name:'Lucky Mutation', tier:3, max:15, cost:350, growth:1.38, requires:[['E02',5],['E03',5]], effects:[['lucky',0.05]] },
  { id:'E05', branch:'economy', name:'Golden Apocalypse', tier:4, max:1, cost:40000, growth:1, requires:[['E01',15],['E02',10],['E03',10],['E04',10]], effects:[['golden',0.20],['victory',0.10]] },
]

export const economy = {
  victoryBonus: 0.20,
  criticalMultiplier: 2,
  minimumInfectionGrowth: 0.40,
  maximumFreezeDuration: 6.5,
  recentReceipts: 24,
  currencyLimit: 1_000_000_000_000,
}
