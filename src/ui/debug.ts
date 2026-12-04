import { balance } from '../config/balance'
import type { Game } from '../core/Game'
import type { GameLoop } from '../core/GameLoop'
import type { PointerInput } from '../input/PointerInput'
import type { CanvasRenderer } from '../rendering/CanvasRenderer'

import type { ProfileStore } from '../persistence/ProfileStore'
import type { VoiceManager } from '../voice/VoiceManager'

export function debug(game: Game, input: PointerInput, renderer: CanvasRenderer, loop: GameLoop, voice: VoiceManager, profileStore: ProfileStore) {
  const stress = (count: number) => {
    game.tainted = true
    for (let i = 0; i < count && game.zombies.size < balance.stressCap; i++) {
      const map=game.director.map
      const p=map.candidates[Math.floor(Math.random()*map.candidates.length)]
      if(p && map.walk(p,10)) game.spawn('normal', p.x, p.y)
    }
  }
  Object.assign(window, { zomburst: { game, input, renderer, loop, stress, voice, profileStore } })
  const panel = document.createElement('aside')
  panel.className = 'debug'
  panel.hidden = !new URLSearchParams(location.search).has('debug')
  panel.innerHTML = '<pre></pre><div></div>'
  const metrics = panel.querySelector('pre')!
  const controls = panel.querySelector('div')!
  const actions: [string, () => void][] = [
    ['Spawn 100', () => stress(100)], ['Spawn 500', () => stress(500)], ['Spawn 1,000', () => stress(1000)],
    ['Add XP', () => game.addXP(8)], ['Force level up', () => game.addXP(1e-8 + Math.round(balance.xp.base * balance.xp.growth ** (game.level - 1)))],
    ['Trigger explosion', () => game.burst(game.width / 2, game.height / 2, 110, 5)],
    ['Toggle infection', () => { game.infectionEnabled = !game.infectionEnabled }],
    ['Reset arena', () => { game.clearArena(); renderer.clear() }],
  ]
  for (const [label, action] of actions) {
    const button = document.createElement('button')
    button.textContent = label
    button.onclick = () => { if (game.state === 'PLAYING') { game.tainted = true; action() } }
    controls.append(button)
  }
  const time = document.createElement('input')
  time.type = 'number'; time.min = '0'; time.max = String(balance.duration); time.value = '0'; time.style.width = '54px'; time.setAttribute('aria-label', 'Run time in seconds')
  const set = document.createElement('button')
  set.textContent = 'Set run time'
  set.onclick = () => {
    if (game.state !== 'PLAYING') return
    game.tainted = true
    game.time = Math.max(0, Math.min(balance.duration, Number(time.value)))
  }
  controls.append(time, set)
  renderer.canvas.parentElement!.append(panel)
  window.addEventListener('keydown', event => { if (event.key === 'F2') { event.preventDefault(); panel.hidden = !panel.hidden } })
  setInterval(() => {
    if (panel.hidden) return
    metrics.textContent = loop.fps.toFixed(1) + ' FPS · ' + loop.frameTime.toFixed(1) + ' ms · Zombies ' + game.zombies.size + ' · Particles ' + renderer.particleCount +
      '\nSpawn ' + game.stats.spawnRate.toFixed(1) + '/s · attempts ' + game.stats.attempted + ' · blocked ' + game.stats.blocked +
      '\nQueries ' + game.grid.queries + ' · Queued ' + game.queue.size + ' · Chain gen ' + game.stats.generation +
      '\nInfection ' + game.stats.infectionRate.toFixed(2) + '%/s · Upgrades ' + JSON.stringify(game.ranks) +
      '\nMic ' + voice.state + ' · Recognition events ' + voice.recognitionEvents + ' · Accepted ' + (voice.lastAccepted || '—') + ' · Rejected ' + (voice.lastRejected || '—') +
      '\nCasts ' + JSON.stringify(game.skills.activations) + ' · Active skills ' + game.skills.activeCount
  }, 200)
}
