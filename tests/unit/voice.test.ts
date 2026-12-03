import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SkillId } from '../../src/config/skills'
import { voiceConfig, type VoiceLanguage } from '../../src/config/voice'
import type { CastResult } from '../../src/skills/SkillManager'
import { normalizeCommand, VoiceCommandRouter } from '../../src/voice/VoiceCommandRouter'
import { VoiceManager } from '../../src/voice/VoiceManager'
import type { VoiceEvent, VoiceProvider } from '../../src/voice/VoiceProvider'

class MockVoiceProvider implements VoiceProvider {
  supported = true
  stops = 0
  sessions: { language: VoiceLanguage; emit: (event: VoiceEvent) => void }[] = []
  isSupported() { return this.supported }
  start(language: VoiceLanguage, emit: (event: VoiceEvent) => void) { this.sessions.push({ language, emit }) }
  stop() { this.stops++; return undefined }
  send(event: VoiceEvent) { this.sessions.at(-1)!.emit(event) }
}

const utterance = (transcript: string, final = true): VoiceEvent => ({ kind: 'result', transcript, final })
const setup = (cast: (id: SkillId) => CastResult = () => ({ kind: 'cast' })) => {
  const provider = new MockVoiceProvider()
  const router = new VoiceCommandRouter(vi.fn(cast), () => Date.now())
  const voice = new VoiceManager(provider, router, 'en-US', () => {})
  return { provider, voice }
}
afterEach(() => vi.useRealTimers())

describe('voice casting', () => {
  it('normalizes exact aliases and deduplicates the same skill across languages', () => {
    let time = 0
    const cast = vi.fn(() => ({ kind: 'cast' } as const))
    const router = new VoiceCommandRouter(cast, () => time)
    expect(normalizeCommand('  THIÊN---  THẠCH!! ')).toBe('thiên thạch')
    expect(router.route('  THIÊN   THẠCH!! ').kind).toBe('cast')
    expect(router.route('meteor').kind).toBe('duplicate')
    expect(router.route('meteorite').kind).toBe('unknown')
    expect(router.route('freeze, thunder').kind).toBe('unknown')
    time += voiceConfig.dedupMs
    expect(router.route('meteor').kind).toBe('cast')
    expect(cast.mock.calls).toHaveLength(2)
  })

  it('requests speech only after opt-in and routes finalized commands only', () => {
    const cast = vi.fn(() => ({ kind: 'cast' } as const))
    const { provider, voice } = setup(cast)
    voice.setPlayable(true)
    expect(provider.sessions).toHaveLength(0)
    voice.toggle()
    expect(voice.state).toBe('REQUESTING PERMISSION')
    provider.send({ kind: 'start' })
    expect(voice.state).toBe('LISTENING')
    provider.send(utterance('thunder', false))
    expect(voice.state).toBe('RECOGNIZING')
    expect(cast.mock.calls).toHaveLength(0)
    provider.send(utterance('thunder'))
    expect(voice.state).toBe('LISTENING')
    expect(voice.lastAccepted).toBe('thunder')
    expect(cast.mock.calls).toHaveLength(1)
  })

  it('invalidates suspended or reset callbacks, starts a fresh language, and requires opt-in on restart', () => {
    const { provider, voice } = setup()
    voice.setPlayable(true); voice.toggle()
    const old = provider.sessions[0]
    voice.setPlayable(false)
    expect(voice.state).toBe('SUSPENDED')
    old.emit(utterance('freeze'))
    expect(voice.lastCommand).toBe('')
    voice.setLanguage('vi-VN')
    voice.setPlayable(true)
    expect(provider.sessions[1].language).toBe('vi-VN')
    provider.send(utterance('đóng băng'))
    expect(voice.lastAccepted).toBe('đóng băng')
    voice.reset()
    voice.setPlayable(true)
    provider.send(utterance('meteor'))
    expect(voice.state).toBe('OFF')
    expect(provider.sessions).toHaveLength(2)
    expect(voice.lastCommand).toBe('')
  })

  it('limits automatic retry and never reconnects after manual shutdown', () => {
    vi.useFakeTimers()
    const { provider, voice } = setup()
    voice.setPlayable(true); voice.toggle()
    for (const delay of voiceConfig.retryMs) {
      provider.send({ kind: 'error', code: 'network' })
      expect(voice.state).toBe('RECONNECTING')
      vi.advanceTimersByTime(delay)
    }
    provider.send({ kind: 'end' })
    vi.runAllTimers()
    expect(voice.state).toBe('ERROR')
    expect(provider.sessions).toHaveLength(4)
    voice.toggle()
    provider.send({ kind: 'end' })
    voice.toggle()
    vi.runAllTimers()
    expect(voice.state).toBe('OFF')
    expect(provider.sessions).toHaveLength(5)
  })

  it('reports a denied microphone without retrying and reports leaderboard-neutral cooldown rejection', () => {
    vi.useFakeTimers()
    const { provider, voice } = setup(() => ({ kind: 'cooldown', remaining: 7.1 }))
    voice.setPlayable(true); voice.toggle()
    provider.send(utterance('Meteor'))
    expect(voice.lastOutcome).toBe('Cooldown · 8s')
    expect(voice.lastAccepted).toBe('')
    provider.send({ kind: 'error', code: 'not-allowed' })
    vi.runAllTimers()
    expect(voice.state).toBe('PERMISSION DENIED')
    expect(voice.enabled).toBe(false)
    expect(provider.sessions).toHaveLength(1)
  })
})
