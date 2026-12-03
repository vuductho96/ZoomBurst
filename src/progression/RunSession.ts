import type { Game } from '../core/Game'
import type { ProfileStore, RunLease } from '../persistence/ProfileStore'
import type { PlayerProfile, RunLedger, Settlement } from './Profile'

export class RunSession {
  private lease: RunLease | null = null
  private ledger: RunLedger | null = null
  startingProfile: PlayerProfile | null = null
  receipt: Settlement | null = null
  status: 'idle' | 'saving' | 'saved' | 'excluded' | 'error' = 'idle'
  message = ''

  constructor(private readonly store: ProfileStore) {}

  async acquire(practice: boolean) {
    this.end()
    if (practice) {
      this.startingProfile = this.store.profile
      return true
    }
    const result = await this.store.claimRun()
    if (!result.ok) {
      this.message = result.message
      return false
    }
    this.lease = result.value
    this.startingProfile = result.value.profile
    return true
  }

  async settle(game: Game) {
    if (this.status !== 'idle' && this.status !== 'error') return
    const lease = this.lease
    if (game.tainted || !lease) {
      this.status = 'excluded'
      this.message = game.tainted ? 'Debug run. Gold and records were excluded.' : 'Practice run. Gold and records were excluded.'
      this.release()
      return
    }
    if (!this.ledger) {
      this.ledger = {
        id: lease.id, number: lease.number, profileId: lease.profile.profileId,
        won: game.won, tainted: game.tainted, baseGold: game.baseGold, comboGold: game.comboGold,
        victoryRate: game.runStats.victoryBonus, difficulty: game.runStats.difficulty.id,
        kills: game.kills, combo: game.combo.highest, chain: game.longestChain, time: game.time,
        voiceCasts: game.skills.activations.voice, casts: { ...game.skills.castCounts },
      }
    }
    this.status = 'saving'
    const result = await this.store.settle(this.ledger)
    if (result.ok) {
      this.receipt = result.value
      this.status = 'saved'
      this.message = ''
      this.release()
    } else {
      this.status = 'error'
      this.message = 'Gold was not saved. ' + result.message
    }
  }

  private release() {
    this.lease?.release()
    this.lease = null
  }

  end() {
    this.release()
    this.startingProfile = this.receipt = this.ledger = null
    this.status = 'idle'
    this.message = ''
  }
}
