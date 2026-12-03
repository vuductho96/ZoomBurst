import { balance } from '../config/balance'
export class GameLoop {
  fps = 0
  frameTime = 0
  constructor(step: (dt: number, eventBudget: number) => number, render: (dt: number) => void) {
    let previous = performance.now()
    let accumulator = 0
    const frame = (now: number) => {
      const interval = Math.max(0, (now - previous) / 1000)
      previous = now
      this.frameTime += (interval * 1000 - this.frameTime) * 0.08
      this.fps = this.frameTime > 0 ? 1000 / this.frameTime : 0
      const dt = Math.min(balance.clamp, interval)
      accumulator += dt
      let remainingEvents = balance.eventBudget
      while (accumulator + 1e-9 >= balance.step) {
        remainingEvents = step(balance.step, remainingEvents)
        accumulator -= balance.step
      }
      render(dt)
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }
}