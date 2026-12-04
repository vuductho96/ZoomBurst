export interface Point { x: number; y: number }

export function segmentDistanceSquared(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0
  return (p.x - a.x - t * dx) ** 2 + (p.y - a.y - t * dy) ** 2
}

export class SpatialHashGrid<T extends Point> {
  private readonly buckets = new Map<number, T[]>()
  private readonly unused: T[][] = []
  private readonly result: T[] = []
  queries = 0
  constructor(private readonly size: number) {}
  rebuild(items: Iterable<T>) {
    for (const bucket of this.buckets.values()) {
      bucket.length = 0
      this.unused.push(bucket)
    }
    this.buckets.clear()
    this.queries = 0
    for (const item of items) this.insert(item)
  }
  insert(item:T) {
      const key = this.key(Math.floor(item.x / this.size), Math.floor(item.y / this.size))
      let bucket = this.buckets.get(key)
      if (!bucket) this.buckets.set(key, bucket = this.unused.pop() ?? [])
      bucket.push(item)
  }
  relocate(item:T, from:Point) {
    const oldX=Math.floor(from.x/this.size), oldY=Math.floor(from.y/this.size)
    if(oldX===Math.floor(item.x/this.size)&&oldY===Math.floor(item.y/this.size))return
    const bucket=this.buckets.get(this.key(oldX,oldY))
    const index=bucket?.indexOf(item) ?? -1
    if(index<0)return
    bucket!.splice(index,1)
    this.insert(item)
  }
  query(minX: number, minY: number, maxX: number, maxY: number) {
    this.queries++
    this.result.length = 0
    for (let y = Math.floor(minY / this.size); y <= Math.floor(maxY / this.size); y++) {
      for (let x = Math.floor(minX / this.size); x <= Math.floor(maxX / this.size); x++) {
        const bucket = this.buckets.get(this.key(x, y))
        if (bucket) for (const item of bucket) this.result.push(item)
      }
    }
    return this.result
  }
  densestBucket() {
    let densest: T[] | undefined
    let count = 0
    // Compare 2 × 2 neighborhoods so a group split by a cell edge still counts together.
    for (const key of this.buckets.keys()) {
      for (const offset of [0, -1, -65536, -65537]) {
        const origin = key + offset
        const group = [0, 1, 65536, 65537].map(delta => this.buckets.get(origin + delta))
        const total = group.reduce((sum, bucket) => sum + (bucket?.length ?? 0), 0)
        if (total <= count) continue
        count = total
        densest = group.flatMap(bucket => bucket ?? [])
      }
    }
    return densest
  }

  private key(x: number, y: number) { return x + y * 65536 }
}
