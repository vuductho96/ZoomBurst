import type { Game, Zombie } from '../core/Game'
import type { Point, SpatialHashGrid } from '../core/geometry'

export function nearestZombie(candidates: Iterable<Zombie>, point: Point, radius = Infinity, visited?: ReadonlySet<number>) {
  let closest: Zombie | undefined
  let distance = radius ** 2
  for (const zombie of candidates) {
    if (!zombie.alive || visited?.has(zombie.id)) continue
    const squared = (zombie.x - point.x) ** 2 + (zombie.y - point.y) ** 2
    if (squared <= distance && (squared < distance || !closest || zombie.id < closest.id)) {
      distance = squared
      closest = zombie
    }
  }
  return closest
}

export function targetPoint(game: Game, point?: Point | null) {
  if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
    return { x: Math.max(0, Math.min(game.width, point.x)), y: Math.max(0, Math.min(game.height, point.y)) }
  }
  return { x: game.width / 2, y: game.height / 2 }
}

export function densestGroup(grid: SpatialHashGrid<Zombie>, fallback: Point) {
  const group = grid.densestBucket()
  if (!group?.length) return fallback
  let x = 0, y = 0
  for (const zombie of group) { x += zombie.x; y += zombie.y }
  return { x: x / group.length, y: y / group.length }
}
