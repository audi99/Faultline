import type { Snapshot } from './worker'
import type { Building } from './building'

import { hz } from './timing'
type Frame = Pick<Snapshot, 'ticks' | 'changes'>

// Sparse packets are authoritative. Keep their transferred buffers until the
// last sample has been drawn, including final poses omitted after sleep.
export class Playback {
  private queue: Frame[] = []
  private committed = 0
  private cursor = 0
  private latest = 0
  private spacing = 1
  private spare?: ArrayBuffer
  private lastDrawn = -1
  constructor(private buildings: Building[]) {}
  push(frame: Frame) {
    const span = frame.ticks - this.latest
    if (span > 0) this.spacing += 0.25 * (span - this.spacing)
    this.latest = frame.ticks
    this.queue.push(frame)
  }
  takeBuffer() {
    const buffer = this.spare
    this.spare = undefined
    return buffer
  }
  private sample({ changes: a }: Frame, alpha: number) {
    for (let o = 0; o < a.length; o += 10)
      this.buildings[a[o]].updatePart(a, o, alpha)
  }
  render(seconds: number, speed: number, paused: boolean) {
    if (!this.queue.length) return false
    // Hold roughly one delivery in reserve. Nudge the playback clock toward
    // the buffered tick range, never predict beyond the last confirmed pose.
    const lead = this.latest - this.cursor
    const ratio = lead / this.spacing
    const pace = Math.min(1.15, Math.max(0.5, 1 + (ratio - 1.65) * 0.18))
    this.cursor = paused
      ? this.latest
      : Math.min(
          this.latest,
          Math.max(
            this.latest - Math.max(3, 2 * this.spacing),
            this.cursor + seconds * speed * hz * pace,
          ),
        )
    let dirty = false
    while (this.queue.length && this.queue[0].ticks <= this.cursor) {
      const frame = this.queue.shift()!
      this.sample(frame, 1)
      this.committed = frame.ticks
      this.spare = frame.changes.buffer as ArrayBuffer
      dirty ||= frame.changes.length > 0
    }
    const next = this.queue[0]
    if (next && this.lastDrawn !== this.cursor) {
      this.sample(
        next,
        (this.cursor - this.committed) / (next.ticks - this.committed),
      )
      dirty ||= next.changes.length > 0
    }
    this.lastDrawn = this.cursor
    return dirty
  }
}

// Count completed ticks, not requests. A batch may contain zero to six steps.
export class Rates {
  private frames = 0
  private deliveries = 0
  private initialTick = 0
  private ticks = 0
  constructor(private start: number) {}
  delivered(ticks: number) {
    this.ticks = ticks
    this.deliveries++
  }
  frame(now: number) {
    this.frames++
    const elapsed = (now - this.start) / 1000
    if (elapsed < 1) return
    const ups = (this.ticks - this.initialTick) / elapsed
    const result = {
      fps: this.frames / elapsed,
      ups,
      snapshots: this.deliveries / elapsed,
      speed: ups / hz,
    }
    this.initialTick = this.ticks
    this.frames = this.deliveries = 0
    this.start = now
    return result
  }
}
