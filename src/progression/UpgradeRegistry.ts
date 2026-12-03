import { branches, effectLabels, permanentNodes, type EffectId, type Modifiers,
  type NodeId, type PermanentNode, type UpgradeLevels } from '../config/permanent'

export function validateRegistry(definitions: readonly PermanentNode[]) {
  const registry = new Map<NodeId, PermanentNode>()
  for (const node of definitions) {
    if (registry.has(node.id)) throw new Error('Duplicate node ' + node.id)
    if (!branches.some(branch => branch.id === node.branch) || ![1, 2, 3, 4].includes(node.tier) ||
        !Number.isSafeInteger(node.max) || node.max < 1 || !Number.isSafeInteger(node.cost) || node.cost < 1 ||
        !Number.isFinite(node.growth) || node.growth < 1 || !Number.isSafeInteger(levelCost(node, node.max - 1))) {
      throw new Error('Invalid node ' + node.id)
    }
    if (!node.effects.length || node.effects.some(([id, amount, step = 1]) =>
      !Object.hasOwn(effectLabels, id) || !Number.isFinite(amount) || amount <= 0 || !Number.isInteger(step) || step < 1)) {
      throw new Error('Invalid effect on ' + node.id)
    }
    registry.set(node.id, node)
  }
  const visited = new Set<NodeId>()
  const path = new Set<NodeId>()
  function visit(node: PermanentNode) {
    if (path.has(node.id)) throw new Error('Circular prerequisite at ' + node.id)
    if (visited.has(node.id)) return
    path.add(node.id)
    for (const [id, level] of node.requires) {
      const requirement = registry.get(id)
      if (!requirement || !Number.isInteger(level) || level < 1 || level > requirement.max) throw new Error('Invalid prerequisite ' + id)
      visit(requirement)
    }
    path.delete(node.id)
    visited.add(node.id)
  }
  for (const node of registry.values()) visit(node)
  return registry
}

export const getLevel = (levels: Readonly<UpgradeLevels>, id: NodeId) => levels[id] ?? 0
export const unmet = (node: PermanentNode, levels: Readonly<UpgradeLevels>) =>
  node.requires.filter(([id, level]) => getLevel(levels, id) < level)

export function levelCost(node: PermanentNode, level: number) {
  return Math.ceil(node.cost * node.growth ** level)
}
export const upgradeRegistry = validateRegistry(permanentNodes)

export type Quantity = 1 | 5 | 'max'
export function quote(node: PermanentNode, levels: Readonly<UpgradeLevels>, gold: number, quantity: Quantity) {
  const level = getLevel(levels, node.id)
  const locked = unmet(node, levels).length > 0
  const nextCost = level < node.max ? levelCost(node, level) : 0
  let cost = 0, count = 0
  if (!locked && Number.isSafeInteger(gold) && gold >= 0) {
    const wanted = quantity === 'max' ? node.max - level : Math.min(quantity, node.max - level)
    for (; count < wanted; count++) {
      const next = levelCost(node, level + count)
      if (cost + next > gold) break
      cost += next
    }
  }
  return { level, locked, maxed: level >= node.max, nextCost, cost, count }
}

export const effectValue = (amount: number, level: number, step = 1) => amount * Math.floor(level / step)

export function aggregate(levels: Readonly<UpgradeLevels>): Readonly<Modifiers> {
  const modifiers = Object.fromEntries(Object.keys(effectLabels).map(id => [id, 0])) as Modifiers
  for (const node of permanentNodes) {
    const level = getLevel(levels, node.id)
    for (const [id, amount, step] of node.effects) modifiers[id as EffectId] += effectValue(amount, level, step)
  }
  return Object.freeze(modifiers)
}
