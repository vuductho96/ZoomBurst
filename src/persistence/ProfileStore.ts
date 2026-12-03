import type { DifficultyId } from '../config/difficulty'
import type { NodeId } from '../config/permanent'
import { difficultyFor } from '../progression/Difficulty'
import { applySettlement, decodeProfile, migrateLegacy, newId, newProfile, parseSettings,
  type PlayerProfile, type RunLedger, type Settings } from '../progression/Profile'
import { quote, upgradeRegistry, type Quantity } from '../progression/UpgradeRegistry'

export const storageKeys = { primary: 'zomburst.profile', backup: 'zomburst.profile.backup' } as const
const profileLock = 'zomburst-profile-write'
const runLock = 'zomburst-run'
type Result<T> = { ok: true; value: T } | { ok: false; message: string }
const fail = (message: string) => ({ ok: false as const, message })
const pass = <T>(value: T) => ({ ok: true as const, value })
const storageError = 'Couldn’t save progress. Check browser storage and try again.'
const activeRun = 'A run is active in another tab. Finish or quit it there first.'
export interface RunLease {
  id: string
  number: number
  profile: PlayerProfile
  release(): void
}

export class ProfileStore {
  profile: PlayerProfile
  notice = ''
  writable = false

  constructor(private readonly storage: () => Storage, private readonly locks: LockManager | undefined,
    private readonly defaults: Settings) {
    this.profile = newProfile(defaults)
  }

  private legacy(storage: Storage, key: string) {
    try { return JSON.parse(storage.getItem('zomburst.' + key) ?? 'null') as unknown } catch { return null }
  }

  async initialize() {
    const load = () => {
      const storage = this.storage()
      const raw = storage.getItem(storageKeys.primary)
      const primary = raw ? decodeProfile(raw) : undefined
      if (primary?.kind === 'valid') {
        this.profile = primary.profile
        this.writable = Boolean(this.locks)
        return
      }
      if (primary?.kind === 'future') {
        this.notice = 'This profile uses a newer ZOMBURST save format. Progression is read-only.'
        return
      }
      const backup = storage.getItem(storageKeys.backup)
      const recovered = backup ? decodeProfile(backup) : undefined
      if (backup && recovered?.kind === 'valid') {
        this.profile = recovered.profile
        if (this.locks) {
          storage.setItem(storageKeys.primary, backup)
          this.writable = true
          this.notice = 'Recovered the previous valid profile from backup.'
        }
        return
      }
      if (raw !== null || backup !== null) {
        this.notice = 'The save and its backup could not be read. Import a compatible profile or reset to restore progression.'
        return
      }
      this.profile = migrateLegacy(this.legacy(storage, 'settings'), this.legacy(storage, 'record'), this.defaults)
      if (this.locks) {
        const initial = JSON.stringify(this.profile)
        storage.setItem(storageKeys.backup, initial)
        storage.setItem(storageKeys.primary, initial)
        this.writable = true
      }
    }
    try {
      if (this.locks) await this.locks.request(profileLock, load)
      else load()
      if (!this.locks && !this.notice) this.notice = 'This browser cannot lock saves across tabs. Progression is read-only.'
    } catch {
      this.notice = storageError
    }
  }

  refresh() {
    try {
      const raw = this.storage().getItem(storageKeys.primary)
      const decoded = raw === null ? undefined : decodeProfile(raw)
      if (decoded?.kind === 'valid') {
        const next = decoded.profile
        const changed = next.profileId !== this.profile.profileId || next.revision !== this.profile.revision
        this.profile = next
        this.writable = Boolean(this.locks)
        if (changed) this.notice = ''
        return changed
      }
      this.writable = false
      this.notice = 'The browser save changed and could not be read. Reload to attempt recovery.'
    } catch {
      this.writable = false
      this.notice = storageError
    }
    return false
  }

  async claimRun(): Promise<Result<RunLease>> {
    if (!this.locks || !this.writable) return fail(this.notice || 'Permanent progression is unavailable.')
    return new Promise(resolve => {
      void this.locks!.request(runLock, { ifAvailable: true }, async lock => {
        if (!lock) { resolve(fail(activeRun)); return }
        const hold = new Promise<void>(release => {
          this.refresh()
          const profile = this.profile
          if (!this.writable) { resolve(fail(this.notice)); release(); return }
          resolve(pass({ id: newId(), number: profile.lastSettledRunNumber + 1, profile, release }))
        })
        await hold
      }).catch(() => resolve(fail(storageError)))
    })
  }

  private async transaction<T>(update: (profile: PlayerProfile) => Result<T>): Promise<Result<T>> {
    if (!this.locks) return fail(this.notice || storageError)
    try {
      return await this.locks.request(profileLock, () => {
        const storage = this.storage()
        const raw = storage.getItem(storageKeys.primary)
        const current = raw === null ? undefined : decodeProfile(raw)
        if (raw === null || current?.kind !== 'valid') return fail('The active save could not be verified. Reload to attempt recovery.')
        const profile = current.profile
        const result = update(profile)
        if (!result.ok) { this.profile = current.profile; return result }
        profile.revision++
        profile.updatedAt = Math.max(profile.updatedAt, Date.now())
        const encoded = JSON.stringify(profile)
        if (decodeProfile(encoded).kind !== 'valid') return fail('That change would create an invalid save.')
        storage.setItem(storageKeys.backup, raw)
        storage.setItem(storageKeys.primary, encoded)
        this.profile = profile
        this.writable = true
        this.notice = ''
        return result
      })
    } catch {
      return fail(storageError)
    }
  }

  purchase(id: NodeId, quantity: Quantity, expected: { level: number; count: number; cost: number }) {
    return this.transaction(profile => {
      const node = upgradeRegistry.get(id)
      if (!node || ![1, 5, 'max'].includes(quantity)) return fail('Unknown purchase.')
      const offer = quote(node, profile.permanentUpgrades, profile.wallet.gold, quantity)
      if (!offer.count || offer.level !== expected.level || offer.count !== expected.count || offer.cost !== expected.cost) {
        return fail('Purchase changed. Review the current price and try again.')
      }
      profile.permanentUpgrades[id] = offer.level + offer.count
      profile.wallet.gold -= offer.cost
      profile.wallet.lifetimeGoldSpent += offer.cost
      return pass({ level: offer.level + offer.count, cost: offer.cost, count: offer.count })
    })
  }

  selectDifficulty(id: DifficultyId) {
    return this.transaction(profile => {
      if (!difficultyFor(id, profile.permanentUpgrades).unlocked) return fail('That horde is still locked.')
      profile.progression.selectedDifficultyId = id
      return pass(id)
    })
  }

  saveSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    return this.transaction(profile => {
      profile.settings = parseSettings({ ...profile.settings, [key]: value }, profile.settings)
      return pass(undefined)
    })
  }

  settle(ledger: RunLedger) {
    return this.transaction(profile => {
      const receipt = applySettlement(profile, ledger)
      return receipt ? pass(receipt) : fail('This run is ineligible for a new settlement.')
    })
  }

  async replace(profile: PlayerProfile | 'reset') {
    if (!this.locks) return fail(this.notice || storageError)
    try {
      return await this.locks.request(runLock, { ifAvailable: true }, lock => {
        if (!lock) return fail('Finish or abandon the active run before replacing the profile.')
        return this.locks!.request(profileLock, () => {
          const storage = this.storage()
          const raw = storage.getItem(storageKeys.primary)
          const prior = raw ? decodeProfile(raw) : undefined
          const replacement = profile === 'reset' ? newProfile(prior?.kind === 'valid' ? prior.profile.settings : this.profile.settings) :
            { ...profile, profileId: newId(), updatedAt: Math.max(profile.updatedAt, Date.now()), revision: 0 }
          const encoded = JSON.stringify(replacement)
          if (decodeProfile(encoded).kind !== 'valid') return fail('The replacement save is invalid.')
          if (raw && prior?.kind === 'valid') storage.setItem(storageKeys.backup, raw)
          storage.setItem(storageKeys.primary, encoded)
          this.profile = replacement
          this.writable = true
          this.notice = ''
          return pass(undefined)
        })
      })
    } catch {
      return fail(storageError)
    }
  }
}
