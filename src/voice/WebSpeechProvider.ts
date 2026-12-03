import { voiceConfig, type VoiceLanguage } from '../config/voice'
import type { VoiceEvent, VoiceProvider } from './VoiceProvider'

interface BrowserResult {
  readonly isFinal: boolean
  readonly 0?: { readonly transcript: string }
}

interface BrowserRecognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  onresult: ((event: { resultIndex: number; results: ArrayLike<BrowserResult> }) => void) | null
  start(): void
  abort(): void
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => BrowserRecognition
  webkitSpeechRecognition?: new () => BrowserRecognition
}

export class WebSpeechProvider implements VoiceProvider {
  private active?: BrowserRecognition
  private closing?: Promise<boolean>
  private release?: () => void
  private closeTimer?: ReturnType<typeof setTimeout>

  constructor(private readonly host: SpeechWindow = window) {}
  private get constructorForSpeech() { return this.host.SpeechRecognition ?? this.host.webkitSpeechRecognition }
  isSupported() { return typeof this.constructorForSpeech === 'function' }

  start(language: VoiceLanguage, emit: (event: VoiceEvent) => void) {
    const Constructor = this.constructorForSpeech
    if (!Constructor || this.active) throw new Error('Recognition unavailable')
    const recognition = new Constructor()
    this.active = recognition
    recognition.lang = language
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1
    let nextFinal = 0
    recognition.onstart = () => emit({ kind: 'start' })
    recognition.onerror = event => emit({ kind: 'error', code: event.error })
    recognition.onresult = event => {
      for (let i = Math.max(event.resultIndex, nextFinal); i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) nextFinal = i + 1
        if (result[0]) emit({ kind: 'result', final: result.isFinal, transcript: result[0].transcript })
      }
    }
    recognition.onend = () => {
      if (this.active !== recognition) return
      this.active = undefined
      this.closing = undefined
      clearTimeout(this.closeTimer)
      this.release?.()
      this.release = undefined
      emit({ kind: 'end' })
    }
    try { recognition.start() } catch (error) {
      this.active = undefined
      throw error
    }
  }

  stop() {
    const active = this.active
    if (!active) return undefined
    if (this.closing) return this.closing
    const closed = new Promise<boolean>(resolve => {
      this.release = () => resolve(true)
      this.closeTimer = setTimeout(() => resolve(false), voiceConfig.stopTimeoutMs)
    })
    this.closing = closed
    try { active.abort() } catch {
      // Until the native session reports end, keep its slot locked.
    }
    return closed
  }
}
