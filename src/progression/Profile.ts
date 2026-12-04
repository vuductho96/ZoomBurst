import { difficultyPresets, isDifficulty, type DifficultyId } from '../config/difficulty'
import { economy, type NodeId, type UpgradeLevels } from '../config/permanent'
import { skillIds, type SkillId } from '../config/skills'
import { voiceLanguages, type VoiceLanguage } from '../config/voice'
import { selectedDifficulty } from './Difficulty'
import { isVfxQuality, type VfxQuality } from '../config/vfx'
import { unmet, upgradeRegistry } from './UpgradeRegistry'

export const PROFILE_VERSION = 1
export interface Settings {
  volume: number; mute: boolean; shake: boolean; reduced: boolean; vibration: boolean; language: VoiceLanguage
  vfx?: VfxQuality
}
export interface PlayerProfile {
  schemaVersion: typeof PROFILE_VERSION
  profileId: string
  createdAt: number
  updatedAt: number
  revision: number
  wallet: { gold: number; lifetimeGoldEarned: number; lifetimeGoldSpent: number }
  permanentUpgrades: UpgradeLevels
  progression: { selectedDifficultyId: DifficultyId; completedRuns: number; victories: number; defeats: number; highestDifficulty: DifficultyId | null }
  statistics: { lifetimeKills: number; highestKills: number; highestCombo: number; longestChain: number; totalPlayTime: number;
    lifetimeSkillCasts: number; lifetimeVoiceCasts: number; skillCasts: Record<SkillId, number> }
  lastSettledRunNumber: number
  recentSettledRunIds: string[]
  settings: Settings
}

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
export const defaultSettings = (reduced = false): Settings =>
  ({ volume: 0.6, mute: false, shake: true, reduced, vibration: false, language: 'en-US' })

export function newProfile(settings = defaultSettings(), highestKills = 0, now = Date.now()): PlayerProfile {
  return {
    schemaVersion: PROFILE_VERSION, profileId: newId(), createdAt: now, updatedAt: now, revision: 0,
    wallet: { gold: 0, lifetimeGoldEarned: 0, lifetimeGoldSpent: 0 }, permanentUpgrades: {},
    progression: { selectedDifficultyId: 'normal', completedRuns: 0, victories: 0, defeats: 0, highestDifficulty: null },
    statistics: { lifetimeKills: 0, highestKills, highestCombo: 0, longestChain: 0, totalPlayTime: 0,
      lifetimeSkillCasts: 0, lifetimeVoiceCasts: 0, skillCasts: { meteor: 0, thunder: 0, freeze: 0 } },
    lastSettledRunNumber: 0, recentSettledRunIds: [], settings: { ...settings },
  }
}
export const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const count = (value: unknown, limit = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= limit
const idPattern = /^[a-zA-Z0-9_-]{8,80}$/

export function parseSettings(value: unknown, fallback: Settings): Settings {
  if (!isObject(value)) return { ...fallback }
  return {
    volume: typeof value.volume === 'number' && Number.isFinite(value.volume) && value.volume >= 0 && value.volume <= 1 ? value.volume : fallback.volume,
    mute: typeof value.mute === 'boolean' ? value.mute : fallback.mute,
    shake: typeof value.shake === 'boolean' ? value.shake : fallback.shake,
    reduced: typeof value.reduced === 'boolean' ? value.reduced : fallback.reduced,
    vibration: typeof value.vibration === 'boolean' ? value.vibration : fallback.vibration,
    ...(isVfxQuality(value.vfx) ? { vfx: value.vfx } : fallback.vfx ? { vfx: fallback.vfx } : {}),
    language: typeof value.language === 'string' && Object.hasOwn(voiceLanguages, value.language) ? value.language as VoiceLanguage : fallback.language,
  }
}

export function migrateLegacy(settings: unknown, record: unknown, defaults: Settings) {
  return newProfile(parseSettings(settings, defaults), count(record) ? record : 0)
}

export type DecodedProfile = { kind: 'valid'; profile: PlayerProfile } | { kind: 'invalid' | 'future' }
export function decodeProfile(text: string): DecodedProfile {
  let value: unknown
  try { value = JSON.parse(text) } catch { return { kind: 'invalid' } }
  if (!isObject(value)) return { kind: 'invalid' }
  if (typeof value.schemaVersion === 'number' && value.schemaVersion > PROFILE_VERSION) return { kind: 'future' }
  const { wallet, permanentUpgrades, progression, statistics, recentSettledRunIds, settings } = value
  if (value.schemaVersion !== PROFILE_VERSION || typeof value.profileId !== 'string' || !idPattern.test(value.profileId) ||
      !count(value.createdAt) || !count(value.updatedAt) || value.createdAt > value.updatedAt || !count(value.revision) ||
      !count(value.lastSettledRunNumber) || !isObject(wallet) || !isObject(permanentUpgrades) || !isObject(progression) ||
      !isObject(statistics) || !isObject(settings) || !Array.isArray(recentSettledRunIds)) return { kind: 'invalid' }
  if (![wallet.gold, wallet.lifetimeGoldEarned, wallet.lifetimeGoldSpent].every(value => count(value, economy.currencyLimit)) ||
      !count(wallet.gold) || !count(wallet.lifetimeGoldEarned) || !count(wallet.lifetimeGoldSpent) ||
      wallet.gold + wallet.lifetimeGoldSpent !== wallet.lifetimeGoldEarned) return { kind: 'invalid' }

  const levels: UpgradeLevels = {}
  for (const [id, level] of Object.entries(permanentUpgrades)) {
    const definition = upgradeRegistry.get(id as NodeId)
    if (!definition || !count(level, definition.max)) return { kind: 'invalid' }
    if (level) levels[definition.id] = level
  }
  for (const id of Object.keys(levels) as NodeId[]) {
    if (unmet(upgradeRegistry.get(id)!, levels).length) return { kind: 'invalid' }
  }
  if (!isDifficulty(progression.selectedDifficultyId) || !count(progression.completedRuns) || !count(progression.victories) ||
      !count(progression.defeats) || progression.completedRuns !== progression.victories + progression.defeats ||
      progression.completedRuns !== value.lastSettledRunNumber ||
      !(progression.highestDifficulty === null || isDifficulty(progression.highestDifficulty))) return { kind: 'invalid' }
  if (selectedDifficulty(progression.selectedDifficultyId, levels).id !== progression.selectedDifficultyId) return { kind: 'invalid' }
  if (!count(statistics.lifetimeKills) || !count(statistics.highestKills) || !count(statistics.highestCombo) ||
      !count(statistics.longestChain) || typeof statistics.totalPlayTime !== 'number' || !Number.isFinite(statistics.totalPlayTime) ||
      statistics.totalPlayTime < 0 || !count(statistics.lifetimeSkillCasts) || !count(statistics.lifetimeVoiceCasts) ||
      statistics.lifetimeVoiceCasts > statistics.lifetimeSkillCasts || !isObject(statistics.skillCasts)) return { kind: 'invalid' }
  const skillCasts = { meteor: statistics.skillCasts.meteor, thunder: statistics.skillCasts.thunder, freeze: statistics.skillCasts.freeze }
  if (!count(skillCasts.meteor) || !count(skillCasts.thunder) || !count(skillCasts.freeze) ||
      skillCasts.meteor + skillCasts.thunder + skillCasts.freeze !== statistics.lifetimeSkillCasts) return { kind: 'invalid' }
  if (recentSettledRunIds.length > economy.recentReceipts || recentSettledRunIds.length > value.lastSettledRunNumber ||
      recentSettledRunIds.some(id => typeof id !== 'string' || !idPattern.test(id)) ||
      new Set(recentSettledRunIds).size !== recentSettledRunIds.length) return { kind: 'invalid' }

  return { kind: 'valid', profile: {
    schemaVersion: PROFILE_VERSION, profileId: value.profileId, createdAt: value.createdAt, updatedAt: value.updatedAt, revision: value.revision,
    wallet: { gold: wallet.gold, lifetimeGoldEarned: wallet.lifetimeGoldEarned, lifetimeGoldSpent: wallet.lifetimeGoldSpent },
    permanentUpgrades: levels,
    progression: { selectedDifficultyId: progression.selectedDifficultyId, completedRuns: progression.completedRuns,
      victories: progression.victories, defeats: progression.defeats, highestDifficulty: progression.highestDifficulty },
    statistics: { lifetimeKills: statistics.lifetimeKills, highestKills: statistics.highestKills, highestCombo: statistics.highestCombo,
      longestChain: statistics.longestChain, totalPlayTime: statistics.totalPlayTime, lifetimeSkillCasts: statistics.lifetimeSkillCasts,
      lifetimeVoiceCasts: statistics.lifetimeVoiceCasts,
      skillCasts: { meteor: skillCasts.meteor, thunder: skillCasts.thunder, freeze: skillCasts.freeze } },
    lastSettledRunNumber: value.lastSettledRunNumber,
    recentSettledRunIds: [...recentSettledRunIds],
    settings: parseSettings(settings, defaultSettings()),
  } }
}

export interface RunLedger {
  id: string; number: number; profileId: string
  won: boolean; tainted: boolean; baseGold: number; comboGold: number; victoryRate: number
  difficulty: DifficultyId; kills: number; combo: number; chain: number; time: number; voiceCasts: number
  casts: Readonly<Record<SkillId, number>>
}
export interface Settlement {
  base: number; combo: number; victory: number; total: number
  previous: number; balance: number; record: boolean
}

const earned = (gold: number) => Math.max(0, Math.floor(gold + 1e-8))
export function runRewards(ledger: Pick<RunLedger, 'baseGold' | 'comboGold' | 'victoryRate' | 'won'>) {
  const base = earned(ledger.baseGold), combo = earned(ledger.comboGold)
  const victory = ledger.won ? earned((base + combo) * ledger.victoryRate) : 0
  return { base, combo, victory, total: base + combo + victory }
}

/** Updates a transaction draft. Currency and run receipt are persisted together by the caller. */
export function applySettlement(profile: PlayerProfile, ledger: RunLedger): Settlement | undefined {
  if (ledger.tainted || ledger.profileId !== profile.profileId || ledger.number !== profile.lastSettledRunNumber + 1 ||
      profile.recentSettledRunIds.includes(ledger.id) || !idPattern.test(ledger.id) ||
      ![ledger.baseGold, ledger.comboGold, ledger.victoryRate, ledger.time].every(value => Number.isFinite(value) && value >= 0) ||
      ![ledger.kills, ledger.combo, ledger.chain, ledger.voiceCasts, ...skillIds.map(id => ledger.casts[id])].every(value => count(value)) ||
      ledger.voiceCasts > skillIds.reduce((sum, id) => sum + ledger.casts[id], 0) || !isDifficulty(ledger.difficulty)) return

  const rewards = runRewards(ledger)
  const previous = profile.wallet.gold
  if (!count(profile.wallet.lifetimeGoldEarned + rewards.total, economy.currencyLimit)) return
  profile.wallet.gold += rewards.total
  profile.wallet.lifetimeGoldEarned += rewards.total
  profile.lastSettledRunNumber = ledger.number
  profile.recentSettledRunIds = [...profile.recentSettledRunIds, ledger.id].slice(-economy.recentReceipts)
  const progress = profile.progression
  progress.completedRuns++
  if (ledger.won) progress.victories++
  else progress.defeats++
  const tier = difficultyPresets.findIndex(row => row.id === ledger.difficulty)
  if (ledger.won && tier > difficultyPresets.findIndex(row => row.id === progress.highestDifficulty)) progress.highestDifficulty = ledger.difficulty
  const stats = profile.statistics
  const record = ledger.kills > stats.highestKills
  stats.lifetimeKills += ledger.kills
  stats.highestKills = Math.max(stats.highestKills, ledger.kills)
  stats.highestCombo = Math.max(stats.highestCombo, ledger.combo)
  stats.longestChain = Math.max(stats.longestChain, ledger.chain)
  stats.totalPlayTime = Math.round((stats.totalPlayTime + ledger.time) * 1000) / 1000
  for (const id of skillIds) {
    stats.skillCasts[id] += ledger.casts[id]
    stats.lifetimeSkillCasts += ledger.casts[id]
  }
  stats.lifetimeVoiceCasts += ledger.voiceCasts
  return { ...rewards, previous, balance: profile.wallet.gold, record }
}
