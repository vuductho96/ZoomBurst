import { balance, types } from '../config/balance'
import { difficultyPresets } from '../config/difficulty'
import { branches, effectLabels, permanentNodes, type BranchId, type NodeId, type PermanentNode, type UpgradeLevels } from '../config/permanent'
import { skills, skillIds } from '../config/skills'
import { difficultyFor } from '../progression/Difficulty'
import type { PlayerProfile } from '../progression/Profile'
import { RunStats } from '../progression/RunStats'
import { effectValue, getLevel, quote, upgradeRegistry, type Quantity } from '../progression/UpgradeRegistry'

export const numeric = (value: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)
export const whole = (value: number) => Math.floor(value + 1e-8).toLocaleString('en-US')
export const duration = (seconds: number) => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds) % 60).padStart(2, '0')
export const heading = (label: string) => '<h2 id="panel-title">' + label + '</h2>'
export const button = (label: string, action: string, primary = false) =>
  '<button type="button" data-action="' + action + '"' + (primary ? ' class="primary"' : '') + '>' + label + '</button>'
export const actions = (...buttons: string[]) => '<div class="actions">' + buttons.join('') + '</div>'
export const difficultyName = (id: string | null) => difficultyPresets.find(tier => tier.id === id)?.name ?? '—'
const wallet = (gold: number) => '<div class="wallet"><span aria-hidden="true">◈</span><span id="wallet-gold">' + whole(gold) + '</span><small>Gold</small></div>'

function requirements(entries: readonly (readonly [NodeId, number])[], levels: Readonly<UpgradeLevels>) {
  if (!entries.length) return '<p>None</p>'
  return '<ul class="requirements">' + entries.map(([id, rank]) => {
    const current = getLevel(levels, id)
    return '<li data-met="' + (current >= rank) + '">' + upgradeRegistry.get(id)!.name + ' <span>' + current + '/' + rank + '</span></li>'
  }).join('') + '</ul>'
}

export function totalLevels(profile: PlayerProfile) {
  return Object.values(profile.permanentUpgrades).reduce((sum, level) => sum + level, 0)
}

export function mainMenu(profile: PlayerProfile) {
  const menuButton = (label: string, icon: string, action: string, primary = false) =>
    button('<span aria-hidden="true" class="menu-glyph">' + icon + '</span>' + label, action, primary)
  return '<div class="menu-wallet">' + wallet(profile.wallet.gold) + '</div><div class="menu-intro">' +
    '<h1 id="panel-title">ZOMBURST</h1><p class="subtitle">Swipe · Cast · Mutate · Destroy</p>' +
    '<nav class="menu-actions" aria-label="Main menu">' + menuButton('Play', '▶', 'difficulty', true) +
    menuButton('Mutation Lab', '✧', 'lab') + menuButton('Records', '♜', 'records') + menuButton('Settings', '⚙', 'settings') +
    '</nav></div><div class="menu-status"><dl>' +
    [['Lifetime kills', whole(profile.statistics.lifetimeKills), '☠'], ['Best combo', whole(profile.statistics.highestCombo), '⚔'],
      ['Difficulty', difficultyName(profile.progression.selectedDifficultyId), '✧'], ['Mutation levels', whole(totalLevels(profile)), '✦']]
      .map(([label, value, icon]) => '<div><span aria-hidden="true" class="menu-stat-icon">' + icon +
        '</span><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('') + '</dl></div>'
}

export function difficultyView(profile: PlayerProfile, canSave: boolean) {
  const levels = profile.permanentUpgrades
  const latestSpawn = balance.spawn.at(-1)![1]
  const eliteWeight = types.runner.weight + types.tank.weight + types.exploder.weight
  const eliteBase = eliteWeight / (types.normal.weight + eliteWeight)
  const selected = profile.progression.selectedDifficultyId
  const tiles = difficultyPresets.map((item, index) => {
    const preset = difficultyFor(item.id, levels)
    const selected = profile.progression.selectedDifficultyId === preset.id
    return '<article class="horde-card" data-tile="' + index + '" data-selected="' + selected + '" data-locked="' + !preset.unlocked + '">' +
      '<button type="button" data-difficulty="' + preset.id + '" aria-pressed="' + selected + '"' +
      (preset.unlocked && canSave ? '' : ' disabled') + '><strong>' + preset.name + '</strong><span>' +
      (selected ? 'Selected' : preset.unlocked ? 'Available' : 'Locked') + '</span><small>' +
      numeric(balance.spawn[0][1] * preset.spawnMultiplier) + '–' + numeric(latestSpawn * preset.spawnMultiplier) + '/s · ×' +
      numeric(preset.rewardMultiplier) + ' gold</small></button>' +
      '<details class="horde-details"><summary>' + (preset.unlocked ? 'Modifiers' : 'Unlock & modifiers') + '</summary>' +
      '<dl><div><dt>Late-wave elites</dt><dd>' + numeric((eliteBase + preset.elite) * 100) + '%</dd></div><div><dt>Cluster density</dt><dd>+' +
      numeric(preset.density * 100) + '%</dd></div><div><dt>Horde gold</dt><dd>×' + numeric(preset.rewardMultiplier) +
      '</dd></div><div><dt>Infection pressure</dt><dd>×' + numeric(preset.risk) +
      '</dd></div><div><dt>Suggested mutation ranks</dt><dd>' + whole(preset.recommended) + '</dd></div></dl>' +
      (preset.missing.length ? '<div class="horde-require"><small>Unlock requirements</small>' + requirements(preset.missing, levels) + '</div>' : '') + '</details></article>'
  }).join('')
  return '<div class="progress-header"><div>' + heading('Horde Difficulty') + '<p>Choose the spawn pressure for your next run.</p></div>' +
    wallet(profile.wallet.gold) + '</div><div class="horde-grid">' + tiles +
    '</div><div class="progress-footer"><span>' + difficultyName(selected) + ' · ' + balance.duration / 60 + ' minutes · ' + balance.cap + ' enemies max</span>' +
    actions(button(canSave ? 'Start Run' : 'Start Practice', 'start', true), button('Back', 'back')) + '</div>'
}

export interface LabSelection { branch: BranchId; node: NodeId; quantity: Quantity }

function effectEntries(node: PermanentNode, level: number) {
  return node.effects.map(([id, amount, step]) => {
    const [label, mode] = effectLabels[id]
    const value = effectValue(amount, level, step)
    if (mode === 'unlock') {
      const extinction = difficultyPresets.at(-1)!
      return [label, level ? '+' + numeric(extinction.spawn * 100) + '% spawn limit · +' + numeric(extinction.extraReward * 100) + '% risk gold' : 'Locked']
    }
    if (mode === 'seconds') return [label, '+' + numeric(value) + 's']
    if (mode === 'flat') return [label, '+' + numeric(value)]
    return [label, (mode === 'reduction' ? '−' : '+') + numeric(value * 100) + (mode === 'points' ? ' pp' : '%')]
  })
}

function nodeEffects(node: PermanentNode, level: number) {
  const next = level < node.max ? effectEntries(node, level + 1) : []
  return '<table class="effect-table"><thead><tr><th scope="col">Effect</th><th scope="col">Current</th><th scope="col">Next</th></tr></thead><tbody>' +
    effectEntries(node, level).map(([name, value], i) => '<tr><th scope="row">' + name + '</th><td>' + value + '</td><td>' + (next[i]?.[1] ?? 'Max') + '</td></tr>').join('') +
    '</tbody></table>'
}

function talentIcon(node: PermanentNode) {
  const column = branches.findIndex(branch => branch.id === node.branch)
  const row = permanentNodes.filter(member => member.branch === node.branch).indexOf(node)
  return '<span class="talent-icon" aria-hidden="true" style="--icon-x:' + column * 25 + '%;--icon-y:' + row * 25 + '%"></span>'
}

export function labView(profile: PlayerProfile, selection: LabSelection, canSave: boolean) {
  const levels = profile.permanentUpgrades
  const gold = profile.wallet.gold
  const node = upgradeRegistry.get(selection.node)!
  const status = quote(node, levels, gold, selection.quantity)
  const branch = branches.find(item => item.id === node.branch)!
  const choices = [1, 5, 'max'] as const
  const columns = branches.map(group => {
    const members = permanentNodes.filter(item => item.branch === group.id)
    return '<section class="tree-branch" data-tree-branch="' + group.id + '" data-active="' + (selection.branch === group.id) +
      '" style="--branch:' + group.color + '"><h3><span aria-hidden="true">' + group.icon + '</span>' + group.name + '</h3><div class="tree-graph"><canvas aria-hidden="true"></canvas>' +
      members.map(member => {
        const state = quote(member, levels, gold, 1)
        const peers = members.filter(peer => peer.tier === member.tier)
        const edge = peers.length === 1 ? '1 / -1' : String(peers.indexOf(member) + 1)
        const rank = state.maxed ? 'MAX' : state.level + '/' + member.max
        const stateLabel = state.maxed ? 'max level' : state.locked ? 'locked' : state.count ? 'affordable' : 'available'
        const lane = peers.length === 1 ? 'full' : peers.indexOf(member) === 0 ? 'left' : 'right'
        return '<button type="button" data-node="' + member.id + '" data-tier="' + member.tier + '" data-lane="' + lane +
          '" data-node-state="' + stateLabel + '" aria-pressed="' + (node.id === member.id) +
          '" title="' + member.name + '" aria-label="' + member.name + ', ' + stateLabel + '" style="grid-row:' + member.tier + ';grid-column:' + edge + '">' +
          talentIcon(member) + '<span class="node-name">' + member.name +
          '</span><span class="node-level">' + rank + '</span></button>'
      }).join('') + '</div></section>'
  }).join('')
  const tabs = '<div class="branch-tabs" role="group" aria-label="Mutation branches">' + branches.map(item =>
    '<button type="button" data-branch="' + item.id + '" aria-pressed="' + (selection.branch === item.id) +
    '" style="--branch:' + item.color + '"><span aria-hidden="true">' + item.icon + '</span>' + item.name + '</button>').join('') + '</div>'
  const purchaseText = status.maxed ? 'Maximum level reached' : status.locked ? 'Unlock prerequisites first' :
    status.count ? status.count + ' ' + (status.count === 1 ? 'level' : 'levels') + ' · ' + whole(status.cost) + ' Gold' :
    'Next level costs ' + whole(status.nextCost) + ' Gold'
  const maxText = selection.quantity === 5 && status.count > 0 && status.count < Math.min(5, node.max - status.level) ?
    '<p class="quote-note">You can afford ' + status.count + ' of 5 levels.</p>' : ''
  const snapshot = new RunStats(levels, profile.progression.selectedDifficultyId)
  return '<div class="progress-header"><div>' + heading('Mutation Lab') + '<p>Invest gold to strengthen future runs.</p></div>' + wallet(gold) + '</div>' +
    tabs + '<div class="lab-layout"><div class="tree-columns">' + columns +
    '</div><aside class="node-detail" aria-label="Upgrade details" style="--branch:' + branch.color + '">' +
    '<div class="node-meta"><span>' + branch.name + '</span><span>Tier ' + node.tier + '</span></div><div class="talent-heading">' +
    talentIcon(node) + '<div><h3>' + node.name + '</h3>' +
    '<p class="grade">Level <strong>' + status.level + '</strong> / ' + node.max + '</p></div></div>' + nodeEffects(node, status.level) +
    '<h4>Prerequisites</h4>' + requirements(node.requires, levels) + '<div class="quantities" role="group" aria-label="Purchase quantity">' +
    choices.map(choice => '<button type="button" data-quantity="' + choice + '" aria-pressed="' + (selection.quantity === choice) +
      '">Buy ' + (choice === 'max' ? 'Max' : choice) + '</button>').join('') + '</div><p id="purchase-quote" class="purchase-quote">' + purchaseText + '</p>' + maxText +
    '<button class="primary purchase" type="button" data-action="purchase"' + (!canSave || !status.count ? ' disabled' : '') + '>Purchase</button></aside></div>' +
    '<div class="progress-footer"><div class="preview-stats"><span>Starting field <strong>' + numeric(snapshot.cursorDamage) +
    ' dmg</strong></span><span>Blast <strong>' + numeric(snapshot.blastRadius) + ' radius</strong></span><span>Meteor <strong>' +
    numeric(snapshot.cooldown('meteor')) + 's cooldown</strong></span></div>' +
    actions(button('Inspect Stats', 'lab-stats'), button('Back', 'back')) + '</div>'
}

export function drawTreeConnections(panel: HTMLElement, profile: PlayerProfile) {
  for (const graph of panel.querySelectorAll<HTMLElement>('.tree-graph')) {
    const canvas = graph.querySelector('canvas')!
    const bounds = graph.getBoundingClientRect()
    if (bounds.width === 0 || bounds.height === 0) continue
    const scale = Math.min(2, devicePixelRatio || 1)
    canvas.width = Math.ceil(bounds.width * scale)
    canvas.height = Math.ceil(bounds.height * scale)
    const c = canvas.getContext('2d')!
    c.scale(scale, scale)
    c.lineWidth = 1.4
    c.lineCap = 'round'
    const nodes = new Map(Array.from(graph.querySelectorAll<HTMLButtonElement>('[data-node]'), element => [element.dataset.node, element]))
    const color = getComputedStyle(graph).getPropertyValue('--branch').trim()
    for (const [id, element] of nodes) {
      const node = upgradeRegistry.get(id as NodeId)!
      const target = element.getBoundingClientRect()
      for (const [parent, rank] of node.requires) {
        const origin = nodes.get(parent)?.getBoundingClientRect()
        if (!origin) continue
        const active = getLevel(profile.permanentUpgrades, parent) >= rank
        const fromX = origin.left + origin.width / 2 - bounds.left, fromY = origin.bottom - bounds.top
        const toX = target.left + target.width / 2 - bounds.left, toY = target.top - bounds.top
        const mid = (fromY + toY) / 2
        c.strokeStyle = active ? color : '#586052'
        c.globalAlpha = active ? 0.83 : 0.55
        c.setLineDash(active ? [] : [3, 3])
        c.beginPath()
        c.moveTo(fromX, fromY)
        c.lineTo(fromX, mid)
        c.lineTo(toX, mid)
        c.lineTo(toX, toY)
        c.stroke()
      }
    }
  }
}

type StatRow = [string, (stats: RunStats) => number, string, number?]
const statRows: StatRow[] = [
  ['Cursor damage', stats => stats.cursorDamage, ''],
  ['Field radius', stats => stats.cursorRadius, ''],
  ['Pulse interval', stats => stats.pulseInterval, ' ms', 1000],
  ['Cursor critical', stats => stats.criticalChance, '%', 100],
  ['Blast damage', stats => stats.blastDamage, ''],
  ['Blast radius', stats => stats.blastRadius, ''],
  ['Chain propagation', stats => stats.chainChance, '%', 100],
  ['Secondary blast', stats => stats.secondaryChance, '%', 100],
  ['Meteor damage', stats => stats.meteorDamage, ''],
  ['Meteor radius', stats => stats.meteorRadius, ''],
  ['Thunder damage', stats => stats.thunderDamage, ''],
  ['Thunder targets', stats => stats.thunderTargets, ''],
  ['Freeze duration', stats => stats.freezeDuration, ' s'],
  ...skillIds.map((id): StatRow => [skills[id].name + ' cooldown', stats => stats.cooldown(id), ' s']),
  ['Gold per zombie', stats => stats.goldMultiplier, '×'],
  ['XP per zombie', stats => stats.xpMultiplier, '×'],
  ['Infection growth', stats => stats.infectionGrowth, '×'],
  ['Rare and Epic weight', stats => stats.rareWeight, '×'],
  ['Victory bonus', stats => stats.victoryBonus, '%', 100],
]
const original = new RunStats()
export function statView(permanent: RunStats, adjusted: RunStats, live: RunStats) {
  return '<div class="progress-header"><div>' + heading('Stat Inspection') +
    '<p>Bonuses are shown as changes to the previous column. Effective stats include the selected horde.</p></div>' +
    button('Back', 'back') + '</div><div class="stat-scroll"><table class="stat-table"><thead><tr><th scope="col">Stat</th><th scope="col">Base</th>' +
    '<th scope="col">Permanent</th><th scope="col">Horde</th><th scope="col">Run</th><th scope="col">Effective</th></tr></thead><tbody>' +
    statRows.map(([label, read, unit, multiplier = 1]) => {
      const base = read(original) * multiplier, bonus = read(permanent) * multiplier
      const difficulty = read(adjusted) * multiplier, final = read(live) * multiplier
      const delta = (value: number) => Math.abs(value) < 1e-8 ? '—' : (value > 0 ? '+' : '−') + numeric(Math.abs(value)) + unit
      return '<tr><th scope="row">' + label + '</th><td>' + numeric(base) + unit + '</td><td>' + delta(bonus - base) + '</td><td>' +
        delta(difficulty - bonus) + '</td><td>' + delta(final - difficulty) + '</td><td><strong>' + numeric(final) + unit + '</strong></td></tr>'
    }).join('') + '</tbody></table></div>'
}

export function recordsView(profile: PlayerProfile) {
  const { wallet: purse, progression: p, statistics: s } = profile
  const mostCasts = Math.max(...skillIds.map(id => s.skillCasts[id]))
  const favorites = skillIds.filter(id => mostCasts > 0 && s.skillCasts[id] === mostCasts).map(id => skills[id].name)
  const entries: [string, string | number][] = [
    ['Completed runs', p.completedRuns], ['Victories', p.victories], ['Defeats', p.defeats],
    ['Win rate', p.completedRuns ? numeric(p.victories / p.completedRuns * 100) + '%' : '—'],
    ['Lifetime kills', s.lifetimeKills], ['Gold earned', purse.lifetimeGoldEarned], ['Gold spent', purse.lifetimeGoldSpent],
    ['Best kill count', s.highestKills], ['Best combo', s.highestCombo], ['Longest chain', s.longestChain],
    ['Total play time', duration(s.totalPlayTime)], ['Skill casts', s.lifetimeSkillCasts], ['Voice casts', s.lifetimeVoiceCasts],
    ['Highest victory', difficultyName(p.highestDifficulty)], ['Most-cast skill', favorites.join(' / ') || '—'],
  ]
  return '<div class="progress-header"><div>' + heading('Records') + '<p>Lifetime results from settled runs.</p></div>' +
    wallet(purse.gold) + '</div><dl class="records-grid">' +
    entries.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + (typeof value === 'number' ? whole(value) : value) + '</dd></div>').join('') +
    '</dl><div class="progress-footer">' + button('Back', 'back') + '</div>'
}

export function affordableNode(profile: PlayerProfile) {
  return permanentNodes.filter(node => quote(node, profile.permanentUpgrades, profile.wallet.gold, 1).count)
    .sort((a, b) => quote(a, profile.permanentUpgrades, profile.wallet.gold, 1).cost -
      quote(b, profile.permanentUpgrades, profile.wallet.gold, 1).cost)[0]
}
