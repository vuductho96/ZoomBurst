import type { Game } from '../core/Game'
import type { UpgradeId } from '../config/balance'

const themes: Record<UpgradeId, string> = {
  radius:'Arcane', power:'Arcane', rapid:'Arcane', blastRadius:'Fire', blastPower:'Fire',
  chain:'Arcane', critical:'Fire', double:'Arcane', lightning:'Thunder', toxic:'Venom',
  gravity:'Gravity', fire:'Fire', arcaneHaste:'Arcane', meteorExpansion:'Fire',
  meteorOverload:'Fire', thunderCascade:'Thunder', superconductor:'Thunder', absoluteZero:'Frost',
}

export function upgradeCards(game: Game) {
  const cards = game.offers.map(u => {
    const rank = game.rank(u.id), theme = themes[u.id]
    return `<button type="button" class="card divine" data-upgrade="${u.id}" data-theme="${theme}" data-rarity="${u.rarity}">
      <span class="card-art"><span class="rarity">${u.rarity}</span></span>
      <strong>${u.name}</strong><span class="rank-line">Lv. ${rank} → Lv. ${rank+1}</span>
      <span class="card-effect">${u.description}</span>
      <span class="school"><i aria-hidden="true">${u.symbol}</i> ${theme}</span></button>`
  }).join('')
  return `<header class="ascension"><span aria-hidden="true">✧</span><h2 id="panel-title">Level Up</h2>
    <p>Level ${game.level} · Choose one divine upgrade</p></header>
    <div class="divine-cards">${cards}</div><div class="divine-actions">
    <button data-action="reroll" ${game.canReroll ? '' : 'disabled'}>⟳ &nbsp; Reroll (${game.canReroll ? 1 : 0})</button>
    <button data-action="build">View build</button></div>`
}
