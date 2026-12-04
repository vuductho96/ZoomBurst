import './style.css'
import './ui/presentation.css'
import { arenas } from './spawn/ArenaMap'
import './ui/skill-hud.css'
import './ui/progression.css'
import './ui/level-up.css'
import { upgradeCards } from './ui/upgradeCards'
import { balance as b, upgrades, type UpgradeId } from './config/balance'
import { isVfxQuality, vfxQuality } from './config/vfx'
import { Game, type Feedback } from './core/Game'
import { GameLoop } from './core/GameLoop'
import { xpNeeded, type State } from './core/rules'
import { PointerInput } from './input/PointerInput'
import { CanvasRenderer } from './rendering/CanvasRenderer'
import { AudioManager } from './audio/AudioManager'
import { skills, skillIds, type SkillId, type SkillInput } from './config/skills'
import { voiceLanguages, type VoiceLanguage } from './config/voice'
import { SkillHud } from './ui/SkillHud'
import { VoiceCommandRouter } from './voice/VoiceCommandRouter'
import { VoiceManager } from './voice/VoiceManager'
import { WebSpeechProvider } from './voice/WebSpeechProvider'
import { isDifficulty, type DifficultyId } from './config/difficulty'
import { permanentNodes, type NodeId } from './config/permanent'
import { ProfileStore, storageKeys } from './persistence/ProfileStore'
import { decodeProfile, defaultSettings, runRewards, type PlayerProfile, type Settings } from './progression/Profile'
import { RunSession } from './progression/RunSession'
import { RunStats } from './progression/RunStats'
import { getLevel, quote, upgradeRegistry } from './progression/UpgradeRegistry'
import { actions, affordableNode, button, difficultyView, drawTreeConnections, duration, heading, labView, mainMenu,
  recordsView, statView, whole, type LabSelection } from './ui/ProgressionViews'

const get = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const canvas = get<HTMLCanvasElement>('#arena')
const panel = get('#panel')
const overlay = get('#overlay')
const hud = get('.hud')
const pause = get<HTMLButtonElement>('#pause')
const combo = get('#combo')
const audio = new AudioManager()
const profileStore = new ProfileStore(() => localStorage, navigator.locks,
  defaultSettings(matchMedia('(prefers-reduced-motion: reduce)').matches))
let loaded = false
const settings = { ...profileStore.profile.settings }
const session = new RunSession(profileStore)

type View = 'default' | 'build' | 'settings' | 'difficulty' | 'lab' | 'records' | 'lab-stats' | 'run-stats' |
  'abandon' | 'import' | 'reset' | 'leave-unpaid'
let view: View = 'default'
let startPending = false
let purchasePending = false
let pendingImport: PlayerProfile | null = null
let confirmationBusy = false
let saveChoicePending = false
let message = ''
const selection: LabSelection = { branch: 'destruction', node: 'D01', quantity: 1 }
const receives = (event: Feedback) => {
  renderer.feedback(event)
  if (event.kind === 'announce' && event.text) {
    const tier = b.combo.tiers.findIndex(([threshold, label]) => event.value === threshold && event.text === label)
    combatAnnouncement(event.text, event.value, tier >= 0 ? 'gold' : 'violet', tier >= 0 ? 2 + tier / 10 : 1)
  }
  if (event.kind === 'death') {
    if (event.skin === 'boss') combatAnnouncement('Boss Slain', undefined, 'gold', 4)
    else if (game.kills === 1) combatAnnouncement('First Blood', undefined, 'ember')
    else if (event.critical) combatAnnouncement('Critical Hit', undefined, 'ember')
  }
  if (event.kind === 'bossEntrance') combatAnnouncement('Boss Incoming', undefined, 'ember', 3)
  if (event.kind === 'bossHeal') combatAnnouncement('Boss Healing', undefined, 'venom', 4)
  if (event.kind === 'bossHealInterrupted') combatAnnouncement('Healing Interrupted', undefined, 'venom', 5)
  if (event.kind === 'skillCast') {
    audio.play(skills[event.skill].audio.cast)
    if (!settings.reduced) skillHud.highlight(event.skill)
  }
  if (event.kind === 'meteorImpact') audio.play(skills.meteor.audio.impact)
  if (event.kind === 'thunderStrike') audio.play(skills.thunder.audio.impact)
  if (event.kind === 'hit') audio.play('hit')
  if (event.kind === 'death') { audio.play('death'); audio.play('gold') }
  if (event.kind === 'blast') audio.play('blast', game.combo.count)
  if (event.kind === 'announce') {
    audio.play('combo', game.combo.count)
    if (settings.vibration) navigator.vibrate?.(24)
  }
  if (event.kind === 'level' || event.kind === 'upgrade' || event.kind === 'victory' || event.kind === 'defeat') audio.play(event.kind)
}
const game = new Game(Math.random, receives)
let announcementUntil = 0
let announcementPriority = 0
let lastComboPunch = -Infinity
function combatAnnouncement(title: string, count?: number, color = 'violet', priority = 1) {
  if (game.time < announcementUntil && priority <= announcementPriority) return
  const node = get('#combat-announcement')
  const note = count ? '×' + count : ''
  node.querySelector('strong')!.textContent = title
  node.querySelector('small')!.textContent = note
  node.dataset.color = color
  node.hidden = false
  announcementUntil = game.time + (priority >= 3 ? 1.3 : .85)
  announcementPriority = priority
  node.getAnimations().forEach(animation => animation.cancel())
  if (!settings.reduced) node.animate([{opacity:0,transform:'translateX(-7px) scale(.92)'},
    {opacity:1,transform:'scale(1.03)'},{opacity:1,transform:'scale(1)'}],
    {duration:260,easing:'ease-out'})
}
const renderer = new CanvasRenderer(canvas, game)
const input = new PointerInput(canvas, (x, y) => renderer.screenToWorld(x, y), () => game.state === 'PLAYING', () => {
  input.clear()
  game.pause()
  sync()
}, (point, time, start) => renderer.ribbonSample(point, time, start))
const skillHud = new SkillHud(get('#skill-controls'), game.skills, attemptSkill, () => voice.toggle())
const router = new VoiceCommandRouter(id => attemptSkill(id, 'voice'))
const voice = new VoiceManager(new WebSpeechProvider(), router, settings.language,
  () => skillHud.updateVoice(voice, game.state === 'PLAYING'))

function attemptSkill(id: SkillId, source: SkillInput) {
  const result = game.skills.cast(id, source, input.active ?? input.lastAim)
  if (result.kind === 'cooldown') skillHud.showNotice(skills[id].name + ' ready in ' + Math.ceil(result.remaining) + 's')
  if (result.kind === 'no-target') skillHud.showNotice('No Thunder targets')
  return result
}

const resize = () => {
  input.clear(true)
  renderer.clear()
  renderer.resize()
}
resize()
new ResizeObserver(resize).observe(canvas)
function applySettings() {
  audio.volume = settings.volume
  audio.muted = settings.mute
  audio.update()
  renderer.screenShake = settings.shake
  renderer.reduced = settings.reduced
  renderer.vfxQuality = settings.vfx ?? 'High'
}
applySettings()
document.addEventListener('pointerdown', () => audio.unlock(), { once: true })

let lastState: State | undefined
let lastLevel = 0
let terminal = 0
let lastCombo = 0
function settingsView() {
  const toggle = (key: 'mute' | 'shake' | 'reduced' | 'vibration', label: string) =>
    '<label>' + label + '<input data-setting="' + key + '" type="checkbox"' + (settings[key] ? ' checked' : '') + '></label>'
  const profileActions = game.state === 'MAIN_MENU' ?
    '<div class="save-actions"><h3>Profile</h3>' + actions(button('Export Profile', 'export-profile'),
      button('Import Profile', 'pick-profile'), button('Reset Progress', 'reset-profile')) +
      '<input type="file" id="profile-file" accept=".json,application/json" aria-label="Import Profile" hidden></div>' : ''
  return heading('Settings') + '<div class="settings"><label>Master volume<input type="range" data-setting="volume" min="0" max="1" step=".01" value="' +
    settings.volume + '"></label>' + toggle('mute', 'Mute') + toggle('shake', 'Screen shake') + toggle('reduced', 'Reduced effects') +
    (typeof navigator.vibrate === 'function' ? toggle('vibration', 'Vibration') : '') +
    '<label>VFX quality<select data-setting="vfx">' + vfxQuality.map(quality =>
      '<option' + (quality === (settings.vfx ?? 'High') ? ' selected' : '') + '>' + quality + '</option>').join('') + '</select></label>' +
    '<label>Recognition language<select data-setting="language">' + Object.entries(voiceLanguages).map(([code, entry]) =>
      '<option value="' + code + '"' + (code === settings.language ? ' selected' : '') + '>' + entry.name + '</option>').join('') +
    '</select></label></div><p class="settings-privacy">Browser speech recognition may send audio for processing and require internet.</p>' +
    profileActions + actions(button('Back', 'back', true))
}

function resultsView() {
  const casts = Object.values(game.skills.castCounts).reduce((sum, count) => sum + count, 0)
  const summary = [['Time survived', duration(game.time)], ['Kills', whole(game.kills)], ['Highest combo', whole(game.combo.highest)],
    ['Final level', game.level], ['Longest chain', game.longestChain], ['Skill casts', casts],
    ['Voice casts', game.skills.activations.voice], ['Difficulty', game.runStats.difficulty.name]]
  const receipt = session.receipt
  const local = runRewards({ baseGold: game.baseGold, comboGold: game.comboGold, won: game.won, victoryRate: game.runStats.victoryBonus })
  const amounts = receipt ?? local
  const lines: [string, string][] = [['Base zombie gold', '+' + whole(amounts.base)], ['Combo bonus', '+' + whole(amounts.combo)],
    ['Victory bonus', '+' + whole(amounts.victory)], ['Total earned', whole(amounts.total)]]
  if (receipt) lines.push(['Previous balance', whole(receipt.previous)], ['New gold balance', whole(receipt.balance)])
  const node = receipt ? affordableNode(profileStore.profile) : undefined
  const recommended = node ? '<p class="purchase-hint">You can afford <strong>' + node.name + ' · Level ' +
    (getLevel(profileStore.profile.permanentUpgrades, node.id) + 1) + '</strong>.</p>' : ''
  const resultActions = session.status === 'saving' ? '' : session.status === 'error' ?
    actions(button('Retry Saving', 'retry', true), button('Main Menu', 'menu')) :
    actions(button('Play Again', 'start', true), button('Mutation Lab', 'lab'), button('Main Menu', 'menu'))
  const title = game.won ? 'Victory' : game.infection >= 100 ? 'Overrun' : 'Time Up'
  return '<div class="progress-header result-heading"><div>' +
    (!game.won ? '<p class="defeat-label">Defeat</p>' : '') + heading(title) +
    (!game.won && game.infection < 100 ? '<p>Cathedral Overlord survived the final countdown.</p>' : '') +
    (receipt?.record ? '<p class="record">New personal best</p>' : '') + '</div></div><div class="results-grid"><dl class="summary">' +
    summary.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('') +
    '</dl><div class="settlement"><h3>Run Settlement</h3><dl>' + lines.map(([label, value], index) =>
      '<div' + (index === 3 || index === 5 ? ' class="receipt-total"' : '') + '><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('') +
    '</dl><p>Base gold includes Economy and Horde bonuses.</p></div></div>' +
    '<p class="result-upgrades">' + (upgrades.filter(upgrade => game.rank(upgrade.id))
      .map(upgrade => upgrade.name + ' ×' + game.rank(upgrade.id)).join(' · ') || 'No run upgrades selected') + '</p>' + recommended + resultActions
}

function sync(force = false) {
  if (!loaded) return
  if (!force && game.state === lastState && game.level === lastLevel) return
  const changed = lastState !== game.state
  lastState = game.state
  lastLevel = game.level
  if (changed && game.state !== 'PLAYING') input.clear()
  if (changed && (game.state === 'MAIN_MENU' || game.state === 'VICTORY' || game.state === 'GAME_OVER')) voice.reset()
  const playing = game.state === 'PLAYING'
  voice.setPlayable(playing)
  skillHud.setRunState(playing || game.state === 'PAUSED' || game.state === 'LEVEL_UP', playing, voice)
  hud.hidden = game.state === 'MAIN_MENU' || game.state === 'RESULTS'
  pause.hidden = !playing
  combo.hidden = hud.hidden || game.combo.count === 0
  const ended = game.state === 'VICTORY' || game.state === 'GAME_OVER'
  overlay.hidden = playing || ended
  if (ended && changed) {
    void session.settle(game).then(() => sync(true))
  }
  if (overlay.hidden) return

  const progressView = view === 'lab' || view === 'difficulty' || view === 'records' || view === 'lab-stats' || view === 'run-stats' ||
    (game.state === 'RESULTS' && view === 'default')
  panel.classList.toggle('wide', game.state === 'LEVEL_UP' || progressView)
  panel.classList.toggle('progress-panel', progressView)
  panel.classList.toggle('lab-panel', view === 'lab')
  overlay.classList.toggle('level-overlay', game.state === 'LEVEL_UP' && view === 'default')
  overlay.classList.toggle('progress-overlay', progressView)
  overlay.classList.toggle('menu-scene', game.state === 'MAIN_MENU')
  overlay.classList.toggle('menu-home', game.state === 'MAIN_MENU' && view === 'default')
  overlay.classList.toggle('defeat-scene', game.state === 'RESULTS' && !game.won)
  panel.classList.toggle('defeat-panel', game.state === 'RESULTS' && !game.won && view === 'default')
  panel.classList.toggle('menu-panel', game.state === 'MAIN_MENU' && view === 'default')
  panel.classList.toggle('difficulty-panel', view === 'difficulty')
  const profile = profileStore.profile
  if (view === 'settings') {
    panel.innerHTML = settingsView()
  } else if (view === 'difficulty') {
    panel.innerHTML = difficultyView(profile, profileStore.writable)
  } else if (view === 'lab') {
    panel.innerHTML = labView(profile, selection, profileStore.writable)
    requestAnimationFrame(() => { if (view === 'lab') drawTreeConnections(panel, profileStore.profile) })
  } else if (view === 'records') {
    panel.innerHTML = recordsView(profile)
  } else if (view === 'lab-stats' || view === 'run-stats') {
    const levels = view === 'lab-stats' ? profile.permanentUpgrades : session.startingProfile?.permanentUpgrades ?? {}
    const base = new RunStats(levels)
    const difficulty = view === 'lab-stats' ? profile.progression.selectedDifficultyId : game.runStats.difficulty.id
    const adjusted = new RunStats(levels, difficulty)
    panel.innerHTML = statView(base, adjusted, view === 'lab-stats' ? adjusted : game.runStats)
  } else if (view === 'abandon') {
    panel.innerHTML = heading('Abandon run?') + '<p class="subtitle">Leaving discards this run’s ' + whole(game.gold) +
      ' pending Gold and its results.</p>' + actions(button('Keep Playing', 'back', true), button('Abandon Run', 'abandon'))
  } else if (view === 'leave-unpaid') {
    panel.innerHTML = heading('Leave without saving?') + '<p class="subtitle">Your current run reward still needs to be saved.</p>' +
      actions(button('Back', 'back', true), button('Leave Without Saving', 'leave-unpaid'))
  } else if (view === 'reset' || view === 'import') {
    panel.innerHTML = view === 'reset' ?
      heading('Reset progress?') + '<p class="subtitle">This clears gold, mutations, difficulty unlocks and records. Settings are kept.</p>' +
        actions(button('Cancel', 'back', true), button('Confirm Reset', 'confirm-reset')) :
      heading('Replace profile?') + '<p class="subtitle">This replaces your wallet, mutations, records and settings with the imported profile. ' +
        'The previous valid profile is backed up.</p>' + actions(button('Cancel', 'back', true), button('Confirm Import', 'confirm-import'))
  } else if (game.state === 'MAIN_MENU') {
    panel.innerHTML = mainMenu(profile)
  } else if (game.state === 'PAUSED') {
    panel.innerHTML = heading('Paused') + '<p class="subtitle">The arena is frozen.</p>' +
      actions(button('Resume', 'resume', true), button('Inspect Stats', 'run-stats'), button('Settings', 'settings'), button('Main Menu', 'menu'))
  } else if (game.state === 'LEVEL_UP') {
    if (view === 'build') {
      const owned = upgrades.filter(u => game.rank(u.id))
      panel.innerHTML = heading('Current build') + (owned.length ? '<ul class="build-list">' +
        owned.map(u => '<li>' + u.name + ' · Rank ' + game.rank(u.id) + '/' + u.max + '</li>').join('') + '</ul>' :
        '<p class="subtitle">Choose your first upgrade this level.</p>') + actions(button('Back to cards','back'))
    } else panel.innerHTML = upgradeCards(game)
  } else if (game.state === 'RESULTS') {
    panel.innerHTML = resultsView()
  }
  const notice = message || (game.state === 'RESULTS' ? (session.status === 'saving' ? 'Saving run rewards…' : session.message) : '') ||
    (game.state === 'MAIN_MENU' ? profileStore.notice : '')
  const output = document.createElement('p')
  output.id = 'app-notice'
  output.className = 'app-notice'
  output.setAttribute('role', 'status')
  output.hidden = !notice
  output.textContent = notice
  panel.append(output)
  if (changed) panel.querySelector<HTMLElement>('button:not(:disabled), input:not([hidden])')?.focus({ preventScroll: true })
}

function showMessage(text: string) {
  message = text
  const notice = panel.querySelector<HTMLElement>('#app-notice')
  if (!notice) return
  notice.textContent = text
  notice.hidden = !text
}

function show(next: View) {
  if (startPending || confirmationBusy) return
  view = next
  message = ''
  overlay.scrollTop = 0
  sync(true)
  panel.querySelector<HTMLElement>('button:not(:disabled), input:not([hidden])')?.focus({ preventScroll: true })
}

async function start() {
  if (startPending || saveChoicePending || session.status === 'saving' || session.status === 'error') return
  startPending = true
  const practice = !profileStore.writable
  const ready = await session.acquire(practice)
  startPending = false
  if (!ready) {
    showMessage(session.message)
    return
  }
  const profile = session.startingProfile!
  view = 'default'
  message = ''
  renderer.clear()
  voice.reset()
  const selection = import.meta.env.DEV ? new URLSearchParams(location.search).get('arena') : null
  const arena = arenas.find(item => item.config.background === selection) ?? arenas[Math.floor(Math.random()*arenas.length)]
  game.director.map.select(arena)
  announcementUntil = announcementPriority = 0
  lastCombo = 0
  lastComboPunch = -Infinity
  game.start(profile.permanentUpgrades, profile.progression.selectedDifficultyId)
  terminal = 0
  input.clear(true)
  sync()
  canvas.tabIndex = 0
  canvas.focus({ preventScroll: true })
}

function toMenu(next: View = 'default') {
  session.end()
  game.menu()
  game.clearArena()
  renderer.clear()
  show(next)
}

function back() {
  if (view === 'import' || view === 'reset') {
    pendingImport = null
    show('settings')
  } else if (view === 'lab-stats') show('lab')
  else show('default')
}

async function buy(control: HTMLButtonElement) {
  if (purchasePending) return
  purchasePending = true
  control.disabled = true
  const node = upgradeRegistry.get(selection.node)!
  const quantity = selection.quantity
  const expected = quote(node, profileStore.profile.permanentUpgrades, profileStore.profile.wallet.gold, quantity)
  const result = await profileStore.purchase(node.id, quantity, expected)
  purchasePending = false
  if (view !== 'lab') return
  if (result.ok) {
    audio.play('upgrade')
    message = 'Purchased ' + node.name + ' · Level ' + result.value.level + ' (−' + whole(result.value.cost) + ' Gold)'
  } else message = result.message
  sync(true)
  panel.querySelector<HTMLElement>('[data-action=purchase]:not(:disabled)')?.focus({ preventScroll: true })
}

async function changeDifficulty(id: DifficultyId) {
  if (saveChoicePending || profileStore.profile.progression.selectedDifficultyId === id) return
  saveChoicePending = true
  const result = await profileStore.selectDifficulty(id)
  saveChoicePending = false
  if (view !== 'difficulty') return
  message = result.ok ? '' : result.message
  sync(true)
  panel.querySelector<HTMLElement>('[data-difficulty=' + id + ']')?.focus({ preventScroll: true })
}

function settingsFromProfile() {
  Object.assign(settings, profileStore.profile.settings)
  settings.vfx = profileStore.profile.settings.vfx
  voice.setLanguage(settings.language)
  applySettings()
}

function exportProfile() {
  const blob = new Blob([JSON.stringify(profileStore.profile, null, 2) + '\n'], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'zomburst-profile.json'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function replaceProfile(replacement: PlayerProfile | 'reset') {
  if (confirmationBusy) return
  confirmationBusy = true
  const result = await profileStore.replace(replacement)
  confirmationBusy = false
  if (!result.ok) { showMessage(result.message); return }
  settingsFromProfile()
  pendingImport = null
  show('settings')
  showMessage(replacement === 'reset' ? 'Progress reset.' : 'Profile imported.')
}

pause.addEventListener('click', () => { game.pause(); sync() })
panel.addEventListener('click', event => {
  const control = (event.target as HTMLElement).closest('button')
  if (!control || control.disabled || startPending || confirmationBusy) return
  audio.unlock()
  const { action, upgrade, difficulty, node: id, branch, quantity } = control.dataset
  if (upgrade) { game.choose(upgrade as UpgradeId); sync(); return }
  if (difficulty && isDifficulty(difficulty)) { void changeDifficulty(difficulty); return }
  if (id) {
    const node = upgradeRegistry.get(id as NodeId)
    if (!node) return
    selection.branch = node.branch
    selection.node = node.id
    message = ''
    sync(true)
    panel.querySelector<HTMLElement>('[data-node=' + node.id + ']')?.focus({ preventScroll: true })
    if (matchMedia('(max-width: 760px)').matches) panel.querySelector('.node-detail')?.scrollIntoView({ block: 'nearest' })
    return
  }
  if (branch) {
    const node = permanentNodes.find(node => node.branch === branch)
    if (!node) return
    selection.branch = node.branch
    selection.node = node.id
    message = ''
    sync(true)
    panel.querySelector<HTMLElement>('[data-branch=' + node.branch + ']')?.focus({ preventScroll: true })
    return
  }
  if (quantity) {
    selection.quantity = quantity === 'max' ? 'max' : quantity === '5' ? 5 : 1
    message = ''
    sync(true)
    panel.querySelector<HTMLElement>('[data-quantity="' + quantity + '"]')?.focus({ preventScroll: true })
    return
  }
  switch (action) {
    case 'reroll': game.reroll(); sync(true); break
    case 'build': show('build'); break
    case 'start': void start(); break
    case 'resume': game.resume(); sync(); canvas.focus({ preventScroll: true }); break
    case 'difficulty': case 'records': case 'settings': case 'lab-stats': case 'run-stats': show(action); break
    case 'menu':
      if (game.state === 'PAUSED') show('abandon')
      else if (session.status === 'error') show('leave-unpaid')
      else toMenu()
      break
    case 'abandon': case 'leave-unpaid': toMenu(); break
    case 'lab': if (game.state === 'RESULTS') toMenu('lab'); else show('lab'); break
    case 'back': back(); break
    case 'purchase': if (event.detail < 2) void buy(control); break
    case 'retry':
      void session.settle(game).then(() => sync(true))
      sync(true)
      break
    case 'export-profile': exportProfile(); break
    case 'pick-profile': panel.querySelector<HTMLInputElement>('#profile-file')?.click(); break
    case 'reset-profile': show('reset'); break
    case 'confirm-reset': void replaceProfile('reset'); break
    case 'confirm-import': if (pendingImport) void replaceProfile(pendingImport); break
  }
})

panel.addEventListener('input', event => {
  const field = event.target as HTMLInputElement | HTMLSelectElement
  const key = field.dataset.setting as keyof Settings
  if (key === 'volume') settings.volume = Number(field.value)
  else if (key === 'vfx' && isVfxQuality(field.value)) settings.vfx = field.value
  else if (key === 'language' && Object.hasOwn(voiceLanguages, field.value)) {
    settings.language = field.value as VoiceLanguage
    voice.setLanguage(settings.language)
  } else if (field instanceof HTMLInputElement && key && key !== 'language' && key !== 'vfx') settings[key] = field.checked
  else return
  applySettings()
})

panel.addEventListener('change', async event => {
  const field = event.target as HTMLInputElement | HTMLSelectElement
  if (field instanceof HTMLInputElement && field.id === 'profile-file') {
    const file = field.files?.[0]
    if (!file) return
    try {
      const decoded = file.size < 128_000 ? decodeProfile(await file.text()) : { kind: 'invalid' as const }
      if (view !== 'settings') return
      field.value = ''
      if (decoded.kind === 'valid') {
        pendingImport = decoded.profile
        show('import')
      } else showMessage('Invalid or incompatible profile file.')
    } catch { showMessage('Profile file could not be read.') }
    return
  }
  const key = field.dataset.setting as keyof Settings
  if (!key) return
  const result = await profileStore.saveSetting(key, settings[key])
  if (!result.ok && view === 'settings') showMessage('Setting applied for this session. ' + result.message)
})

window.addEventListener('storage', event => {
  if (event.key !== storageKeys.primary && event.key !== null) return
  if (profileStore.refresh()) settingsFromProfile()
  if (game.state === 'MAIN_MENU' || game.state === 'RESULTS') sync(true)
})

window.addEventListener('keydown', event => {
  const menuButton = document.activeElement?.closest('.menu-actions button')
  if (menuButton && ['ArrowUp','ArrowDown','Home','End'].includes(event.key)) {
    const buttons = [...panel.querySelectorAll<HTMLButtonElement>('.menu-actions button')]
    const index = buttons.findIndex(button => button === menuButton)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length-1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    event.preventDefault()
    buttons[next]?.focus({preventScroll:true})
    return
  }
  if (event.key !== 'Escape') {
    if (event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || game.state !== 'PLAYING') return
    const id = skillIds.find(skill => skills[skill].key === event.key)
    if (!id) return
    event.preventDefault()
    audio.unlock()
    attemptSkill(id, 'keyboard')
    return
  }
  if (view !== 'default') { back(); return }
  if (game.state === 'PLAYING') game.pause()
  else if (game.state === 'PAUSED') game.resume()
  sync()
})

window.addEventListener('resize', () => {
  if (view === 'lab') requestAnimationFrame(() => { if (view === 'lab') drawTreeConnections(panel, profileStore.profile) })
})

function updateHud() {
  setText('#arena-name', game.state === 'MAIN_MENU' ? 'LOCAL ARCADE' : game.director.map.title.toUpperCase())
  get('#combat-announcement').hidden = game.state !== 'PLAYING' || game.time >= announcementUntil
  const bossPanel = get('#boss-hud')
  const boss = game.activeBoss
  const arriving = game.director.portals.some(portal => portal.skin === 'boss' && portal.next === 0)
  bossPanel.hidden = game.state !== 'PLAYING' || (!boss && !arriving)
  if (!bossPanel.hidden) {
    setText('#boss-name', boss ? b.boss.name + (game.bossHealStarted >= 0 ? ' · Healing' : '') : b.boss.name + ' approaches')
    const health = get<HTMLProgressElement>('#boss-health')
    health.hidden = !boss
    if (boss) { health.max = boss.maxHp; health.value = boss.hp }
  }
  if (hud.hidden) return
  setText('#time', duration(Math.ceil(b.duration - game.time - 1e-8)))
  setText('#kills', String(game.kills))
  setText('#gold', whole(game.gold))
  setText('#level', 'Level ' + game.level)
  const xp = get<HTMLProgressElement>('#xp')
  xp.max = xpNeeded(game.level); xp.value = game.xp
  const infection = get<HTMLProgressElement>('#infection')
  infection.value = game.infection
  infection.classList.toggle('danger', game.infection >= b.infection.danger)
  setText('#infection-value', Math.floor(game.infection) + '%')
  const status = game.infection >= 100 ? 'Overrun' : game.infection >= b.infection.danger ? 'Danger' : game.infection >= b.infection.warning ? 'Warning' : 'Stable'
  setText('#infection-label', 'Infection · ' + status)
  combo.hidden = game.state !== 'PLAYING' || game.combo.count === 0
  if (!combo.hidden) {
    setText('#combo strong', '×' + game.combo.count)
    const tier = b.comboVisuals.findIndex(([threshold]) => game.combo.count >= threshold)
    combo.dataset.intensity = String(4-tier)
    const bar = get<HTMLProgressElement>('#combo progress')
    bar.value = Math.max(0, (game.combo.expires - game.time) / b.combo.timeout)
    if (!settings.reduced && lastCombo !== game.combo.count && game.time >= lastComboPunch + .11) {
      const number = get('#combo strong')
      number.getAnimations().forEach(animation => animation.cancel())
      number.animate([{transform:'scale(.96)'},{transform:'scale(1.16)',offset:.35},{transform:'scale(1)'}],
        {duration:215,easing:'ease-out'})
      lastComboPunch = game.time
    }
  }
  lastCombo = game.combo.count
}
function setText(selector: string, text: string) {
  const element = get(selector)
  if (element.textContent !== text) element.textContent = text
}

const profileReady = profileStore.initialize().then(() => {
  loaded = true
  settingsFromProfile()
  sync(true)
})
const loop = new GameLoop((dt, eventBudget) => {
  const remaining = game.step(dt, input.drain(), input.active, eventBudget)
  sync()
  return remaining
}, dt => {
  if (game.state === 'VICTORY' || game.state === 'GAME_OVER') {
    terminal += dt
    if (terminal >= 0.48) {
      game.results()
      sync()
    }
  }
  renderer.frameTime = loop.frameTime
  renderer.draw(dt, input.hover, input.active)
  updateHud()
  if (game.state === 'PLAYING') skillHud.update()
})
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const worker = new URL(import.meta.env.BASE_URL + 'offline.js', document.baseURI)
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]')
  if (script) worker.searchParams.set('build', script.src.split('/').at(-1)!)
  void navigator.serviceWorker.register(worker).catch(() => {})
}
if (import.meta.env.DEV) {
  void profileReady.then(async () => {
    const { debug } = await import('./ui/debug')
    debug(game, input, renderer, loop, voice, profileStore)
    const tools = new URLSearchParams(location.search)
    if(tools.has('mapEditor')) (await import('./ui/SpawnMapEditor')).openMapEditor(game,renderer)
    if(tools.has('vfxPreview')) (await import('./ui/VfxPreview')).installVfxPreview(game,renderer,()=>sync())
  })
}
