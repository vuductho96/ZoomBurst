import { skillIds, skills, type SkillId, type SkillInput } from '../config/skills'
import { voiceLanguages } from '../config/voice'
import type { SkillManager } from '../skills/SkillManager'
import type { VoiceManager } from '../voice/VoiceManager'

export class SkillHud {
  private readonly skillButtons = new Map<SkillId, { button: HTMLButtonElement; label: HTMLElement; bar: HTMLProgressElement }>()
  private readonly micToggle: HTMLButtonElement
  private readonly micStatus: HTMLElement
  private readonly language: HTMLElement
  private readonly command: HTMLElement
  private readonly notice: HTMLElement
  private noticeTimer?: ReturnType<typeof setTimeout>

  constructor(readonly root: HTMLElement, private readonly manager: SkillManager,
    activate: (id: SkillId, source: SkillInput) => void, toggleMic: () => void) {
    const bar = root.querySelector('#skill-bar')!
    for (const id of skillIds) {
      const skill = skills[id]
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'skill-button'
      button.dataset.skill = id
      button.dataset.ready = 'true'
      button.style.setProperty('--skill', skill.visual.color)
      button.setAttribute('aria-keyshortcuts', skill.key)
      button.setAttribute('aria-label', skill.name + ' (' + skill.key + ')')
      button.title = skill.description
      button.innerHTML = '<span class="skill-icon" aria-hidden="true">' + skill.icon + '</span><span class="skill-name">' +
        skill.name + '</span><kbd aria-hidden="true">' + skill.key + '</kbd><span class="skill-status">READY</span><progress max="1" value="1" aria-label="' +
        skill.name + ' cooldown progress"></progress>'
      button.addEventListener('click', () => activate(id, 'button'))
      bar.append(button)
      this.skillButtons.set(id, { button, label: button.querySelector('.skill-status')!, bar: button.querySelector('progress')! })
    }
    this.micToggle = root.querySelector('#mic-toggle')!
    this.micStatus = root.querySelector('#mic-status')!
    this.command = root.querySelector('#voice-command')!
    this.language = root.querySelector('#mic-language')!
    this.notice = document.querySelector('#skill-notice')!
    this.micToggle.addEventListener('click', toggleMic)
  }

  setRunState(inRun: boolean, playing: boolean, voice: VoiceManager) {
    this.root.hidden = !inRun
    for (const { button } of this.skillButtons.values()) button.disabled = !playing
    this.updateVoice(voice, playing)
    if (!playing) this.notice.hidden = true
  }

  update() {
    for (const [id, { button, label, bar }] of this.skillButtons) {
      const remaining = this.manager.remaining(id)
      const ready = remaining <= 1e-8
      const text = ready ? 'READY' : Math.ceil(remaining) + 's'
      if (label.textContent !== text) {
        label.textContent = text
        button.dataset.ready = String(ready)
        button.setAttribute('aria-label', skills[id].name + ' (' + skills[id].key + ') · ' + text)
      }
      bar.value = this.manager.progress(id)
    }
  }

  updateVoice(voice: VoiceManager, playing: boolean) {
    this.micToggle.disabled = (!playing && !voice.enabled) || voice.state === 'UNSUPPORTED'
    this.micToggle.setAttribute('aria-label', voice.enabled ? 'Disable microphone' : 'Enable microphone')
    this.micToggle.setAttribute('aria-pressed', String(voice.enabled))
    this.micToggle.textContent = voice.enabled ? 'Mic on' : 'Mic off'
    this.micStatus.textContent = voice.state
    this.micStatus.dataset.state = voice.state
    this.micStatus.title = voice.errorDetail
    this.language.textContent = voiceLanguages[voice.language].short
    this.language.title = voiceLanguages[voice.language].name
    this.command.textContent = voice.lastOutcome ? (voice.lastCommand || '(empty)') + ' · ' + voice.lastOutcome : 'No command yet'
    this.command.title = this.command.textContent
  }

  highlight(id: SkillId) {
    this.skillButtons.get(id)?.button.animate([{ boxShadow: 'inset 0 0 0 2px ' + skills[id].visual.color }, { boxShadow: 'none' }],
      { duration: 470, easing: 'ease-out' })
  }

  showNotice(text: string) {
    clearTimeout(this.noticeTimer)
    this.notice.textContent = text
    this.notice.hidden = false
    this.noticeTimer = setTimeout(() => { this.notice.hidden = true }, 1350)
  }
}
