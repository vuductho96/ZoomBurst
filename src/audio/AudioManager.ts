import type { SkillAudio } from '../config/skills'

type Cue = SkillAudio | 'hit' | 'death' | 'blast' | 'gold' | 'combo' | 'level' | 'upgrade' | 'victory' | 'defeat'
const tones: Record<Cue, [number, number, OscillatorType]> = {
  hit: [160, 0.06, 'triangle'], death: [85, 0.13, 'sawtooth'], blast: [47, 0.25, 'triangle'],
  gold: [760, 0.09, 'sine'], combo: [280, 0.26, 'triangle'], level: [440, 0.24, 'triangle'],
  meteor: [124, 0.38, 'sawtooth'], meteorImpact: [43, 0.48, 'triangle'],
  thunder: [570, 0.23, 'triangle'], thunderStrike: [290, 0.11, 'square'], freeze: [660, 0.30, 'sine'],
  upgrade: [620, 0.16, 'triangle'], victory: [392, 0.35, 'triangle'], defeat: [125, 0.55, 'triangle'],
}
export class AudioManager {
  private context?: AudioContext
  private gain?: GainNode
  private voices = 0
  private last: Partial<Record<Cue, number>> = {}
  volume = 0.6
  muted = false

  unlock() {
    if (!window.AudioContext) return
    if (!this.context) {
      this.context = new AudioContext()
      this.gain = this.context.createGain()
      const limiter = this.context.createDynamicsCompressor()
      this.gain.connect(limiter).connect(this.context.destination)
    }
    this.update()
    if (this.context.state === 'suspended') void this.context.resume().catch(() => {})
  }
  update() {
    if (this.context && this.gain) this.gain.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.5, this.context.currentTime, 0.02)
  }
  play(cue: Cue, intensity = 0) {
    const context = this.context
    if (!context || context.state !== 'running' || !this.gain || this.muted || this.voices >= 14) return
    const now = context.currentTime
    if (now - (this.last[cue] ?? -1) < 0.065) return
    this.last[cue] = now
    const [pitch, duration, shape] = tones[cue]
    const notes = cue === 'victory' ? [1, 1.25, 1.5, 2] : cue === 'level' || cue === 'freeze' ? [1, 1.33, 1.67] : [1]
    notes.forEach((harmonic, index) => {
      if (this.voices >= 14) return
      const at = now + index * 0.09
      const voice = context.createOscillator()
      const envelope = context.createGain()
      const frequency = pitch * harmonic * (0.91 + Math.random() * 0.18) * (1 + Math.min(0.4, intensity / 300))
      voice.type = shape
      voice.frequency.setValueAtTime(frequency, at)
      voice.frequency.exponentialRampToValueAtTime(frequency * (pitch < 170 ? 0.48 : 1.25), at + duration)
      envelope.gain.setValueAtTime(0.001, at)
      envelope.gain.exponentialRampToValueAtTime(cue === 'gold' ? 0.038 : 0.11, at + 0.009)
      envelope.gain.exponentialRampToValueAtTime(0.001, at + duration)
      voice.connect(envelope).connect(this.gain!)
      this.voices++
      voice.onended = () => { this.voices--; voice.disconnect(); envelope.disconnect() }
      voice.start(at)
      voice.stop(at + duration + 0.01)
    })
  }
}