import type { Point } from '../core/geometry'

export class PointerInput {
  hover: Point | null = null
  active: Point | null = null
  lastAim: Point | null = null
  private id: number | null = null
  private paths: Point[][] = []
  private path: Point[] | null = null

  constructor(private readonly canvas: HTMLCanvasElement, private readonly map: (x: number, y: number) => Point,
    private readonly canAttack: () => boolean, interrupt: () => void, private readonly sample?: (point: Point, time: number, start: boolean) => void) {
    canvas.addEventListener('pointerdown', event => {
      if (!canAttack() || this.id !== null || event.button !== 0) return
      event.preventDefault()
      this.id = event.pointerId
      canvas.setPointerCapture(event.pointerId)
      this.active = this.hover = this.lastAim = map(event.clientX, event.clientY)
      this.sample?.(this.active, event.timeStamp, true)
      this.path = [this.active]
      this.paths.push(this.path)
    })
    canvas.addEventListener('pointermove', event => {
      if (this.id !== event.pointerId) {
        if (canAttack() && event.pointerType === 'mouse' && this.id === null) this.hover = this.lastAim = map(event.clientX, event.clientY)
        return
      }
      this.collect(event)
    })
    canvas.addEventListener('pointerup', event => {
      if (this.id !== event.pointerId) return
      this.collect(event)
      this.id = null
      this.active = this.path = null
      if (event.pointerType !== 'mouse') this.hover = null
    })
    for (const type of ['pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, event => {
        if ((event as PointerEvent).pointerId === this.id) this.clear()
      })
    }
    canvas.addEventListener('pointerleave', () => { if (this.id === null) this.hover = null })
    window.addEventListener('blur', interrupt)
    document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt() })
  }

  private collect(event: PointerEvent) {
    const coalesced = event.getCoalescedEvents?.()
    const box = this.canvas.getBoundingClientRect()
    for (const point of coalesced?.length ? coalesced : [event]) {
      if (point.clientX < box.left || point.clientX > box.right || point.clientY < box.top || point.clientY > box.bottom) {
        this.active = this.hover = this.path = null
        continue
      }
      this.active = this.hover = this.lastAim = this.map(point.clientX, point.clientY)
      this.sample?.(this.active, point.timeStamp, !this.path)
      if (!this.path) this.paths.push(this.path = [])
      const last = this.path[this.path.length - 1]
      if (!last || last.x !== this.active.x || last.y !== this.active.y) this.path.push(this.active)
    }
  }

  drain() {
    const paths = this.paths
    this.paths = []
    this.path = this.active ? [this.active] : null
    if (this.path) this.paths.push(this.path)
    return paths
  }

  clear(resetAim = false) {
    if (resetAim) this.lastAim = null
    const id = this.id
    this.id = null
    this.hover = this.active = this.path = null
    this.paths = []
    if (id !== null && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id)
  }
}