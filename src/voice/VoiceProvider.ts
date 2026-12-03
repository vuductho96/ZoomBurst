import type { VoiceLanguage } from '../config/voice'

export type VoiceEvent =
  | { kind: 'start' | 'end' }
  | { kind: 'error'; code: string }
  | { kind: 'result'; transcript: string; final: boolean }

export interface VoiceProvider {
  isSupported(): boolean
  start(language: VoiceLanguage, emit: (event: VoiceEvent) => void): void
  stop(): Promise<boolean> | undefined
}
