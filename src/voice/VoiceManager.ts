import { voiceConfig, type VoiceLanguage } from '../config/voice'
import type { VoiceCommandRouter } from './VoiceCommandRouter'
import type { VoiceEvent, VoiceProvider } from './VoiceProvider'

export type MicState = 'OFF' | 'REQUESTING PERMISSION' | 'LISTENING' | 'RECOGNIZING' | 'RECONNECTING' |
  'PERMISSION DENIED' | 'UNSUPPORTED' | 'ERROR' | 'SUSPENDED'

export class VoiceManager {
  state: MicState
  enabled = false
  lastCommand = ''
  lastAccepted = ''
  lastRejected = ''
  lastOutcome = ''
  recognitionEvents = 0
  errorDetail = ''
  private canListen = false
  private generation = 0
  private retries = 0
  private retryTimer?: ReturnType<typeof setTimeout>

  constructor(private readonly provider: VoiceProvider, private readonly router: VoiceCommandRouter,
    public language: VoiceLanguage, private readonly onChange: () => void) {
    this.state = provider.isSupported() ? 'OFF' : 'UNSUPPORTED'
  }

  private setState(state: MicState) {
    this.state = state
    this.onChange()
  }

  toggle() {
    if (this.enabled) {
      this.disable()
    } else if (this.provider.isSupported() && this.canListen) {
      this.enabled = true
      this.retries = 0
      this.errorDetail = ''
      this.connect()
    }
  }

  setPlayable(playing: boolean) {
    if (playing === this.canListen) return
    this.canListen = playing
    if (!this.enabled) return
    if (playing) {
      this.connect()
    } else {
      this.stop()
      this.setState('SUSPENDED')
    }
  }

  setLanguage(language: VoiceLanguage) {
    if (this.language === language) return
    this.language = language
    this.router.reset()
    this.lastCommand = this.lastOutcome = ''
    if (this.enabled && this.canListen) this.connect()
    else this.onChange()
  }

  reset() {
    this.canListen = false
    this.recognitionEvents = 0
    this.lastCommand = this.lastAccepted = this.lastRejected = this.lastOutcome = this.errorDetail = ''
    this.router.reset()
    this.disable()
  }

  private disable() {
    this.enabled = false
    this.stop()
    this.setState(this.provider.isSupported() ? 'OFF' : 'UNSUPPORTED')
  }

  private stop() {
    this.generation++
    clearTimeout(this.retryTimer)
    return this.provider.stop()
  }

  private connect() {
    const closing = this.stop()
    const token = this.generation
    const start = () => {
      if (this.generation !== token || !this.enabled || !this.canListen) return
      this.setState('REQUESTING PERMISSION')
      try {
        this.provider.start(this.language, event => {
          if (this.generation === token && this.enabled && this.canListen) this.handle(event)
        })
      } catch (error) {
        const code = error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError') ? 'not-allowed' : 'start-failed'
        this.fail(code)
      }
    }
    if (!closing) start()
    else {
      this.setState('RECONNECTING')
      void closing.then(closed => {
        if (closed) start()
        else if (token === this.generation) this.fail('disconnect-timeout')
      })
    }
  }

  private handle(event: VoiceEvent) {
    this.recognitionEvents++
    if (event.kind === 'start') { this.setState('LISTENING'); return }
    if (event.kind === 'end') { this.retry('session-ended'); return }
    if (event.kind === 'error') {
      if (['no-speech', 'aborted', 'network'].includes(event.code)) this.retry(event.code)
      else this.fail(event.code)
      return
    }
    if (event.kind !== 'result') return
    if (!event.final) { this.setState('RECOGNIZING'); return }

    const command = event.transcript.trim().slice(0, voiceConfig.maxTranscriptLength)
    const result = this.router.route(event.transcript)
    this.lastCommand = command
    switch (result.kind) {
      case 'cast':
        this.lastAccepted = command
        this.lastOutcome = 'Cast'
        this.retries = 0
        break
      case 'cooldown': this.lastOutcome = 'Cooldown · ' + Math.ceil(result.remaining) + 's'; break
      case 'duplicate': this.lastOutcome = 'Duplicate command'; break
      case 'no-target': this.lastOutcome = 'No targets'; break
      case 'inactive': this.lastOutcome = 'Gameplay paused'; break
      case 'ambiguous': this.lastOutcome = 'Ambiguous command'; break
      case 'unknown': this.lastOutcome = 'Unknown command'; break
    }
    if (result.kind !== 'cast') this.lastRejected = command + ' · ' + this.lastOutcome
    this.setState('LISTENING')
  }

  private retry(code: string) {
    const delay = voiceConfig.retryMs[this.retries++]
    if (delay === undefined) { this.fail(code); return }
    this.stop()
    this.errorDetail = code
    this.setState('RECONNECTING')
    this.retryTimer = setTimeout(() => this.connect(), delay)
  }

  private fail(code: string) {
    this.enabled = false
    this.errorDetail = code
    this.stop()
    this.setState(code === 'not-allowed' || code === 'service-not-allowed' ? 'PERMISSION DENIED' : 'ERROR')
  }
}
