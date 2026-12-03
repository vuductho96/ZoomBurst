export interface Explosion {
  sourceId: number; chainId: number; generation: number
  x: number; y: number; radius: number; damage: number; at: number
  critical?: boolean
  secondary?: boolean
  noSecondary?: boolean
}
type Entry = Explosion & { order: number }

export class EventQueue {
  private items: Entry[] = []
  private serial = 0
  get size() { return this.items.length }
  clear() { this.items.length = 0; this.serial = 0 }
  rescale(sx: number, sy: number) {
    for (const event of this.items) { event.x *= sx; event.y *= sy }
  }
  push(event: Explosion) {
    const entry = { ...event, order: this.serial++ }
    let i = this.items.length
    this.items.push(entry)
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (!this.before(entry, this.items[parent])) break
      this.items[i] = this.items[parent]
      i = parent
    }
    this.items[i] = entry
  }
  take(now: number) {
    const first = this.items[0]
    if (!first || first.at > now + 1e-9) return undefined
    const last = this.items.pop()!
    if (this.items.length) {
      let i = 0
      while (i * 2 + 1 < this.items.length) {
        let next = i * 2 + 1
        if (next + 1 < this.items.length && this.before(this.items[next + 1], this.items[next])) next++
        if (!this.before(this.items[next], last)) break
        this.items[i] = this.items[next]
        i = next
      }
      this.items[i] = last
    }
    return first
  }
  private before(a: Entry, b: Entry) { return a.at === b.at ? a.order < b.order : a.at < b.at }
}