import type { Snapshot } from './worker'
import type { Building } from './building'

import { hz } from './timing'
import { adaptiveClock, boundedClock } from './variant'
type Frame = Pick<Snapshot, 'ticks' | 'changes'> &
  Partial<Pick<Snapshot, 'ms' | 'packMs'>>

// Sparse packets are authoritative. Keep their transferred buffers until the
// last sample has been drawn, including final poses omitted after sleep.
export class Playback {
  private queue: Frame[] = []
  private committed = 0
  private cursor = 0
  private latest = 0
  private pace = 1
  private spacing = 1
  private stepSeconds = 0
  private frameSeconds = 0.1
  private spares: ArrayBuffer[] = []
  private lastDrawn = -1
  get position() {
    return this.cursor
  }
  get depth() {
    return this.queue.length
  }
  get confirmed() {
    return this.latest
  }
  constructor(private buildings: Building[]) {}
  push(frame: Frame) {
    const span = frame.ticks - this.latest
    if (span > 0) {
      this.spacing += 0.25 * (span - this.spacing)
      if (adaptiveClock && frame.ms !== undefined) {
        // Worker cost per tick, excluding time idle between requests.
        const cost = (frame.ms + (frame.packMs ?? 0) / span) / 1000
        this.stepSeconds += 0.5 * (Math.min(cost, 0.1) - this.stepSeconds)
      }
    }
    this.latest = frame.ticks
    this.queue.push(frame)
  }
  takeBuffer() {
    return this.spares.pop()
  }
  takeExtra() {
    return this.spares.splice(-2)
  }
  private sample({ changes: a }: Frame, alpha: number) {
    for (let o = 0; o < a.length; o += 10)
      this.buildings[a[o]].updatePart(a, o, alpha)
  }
  render(seconds: number, speed: number, paused: boolean) {
    // Center playback on a short jitter buffer. Filter the rate rather
    // than snapping the cursor forward on a late packet. Never extrapolate.
    const lead = this.latest - this.cursor
    const target = Math.max(1.5, (4.5 + 2 * (this.spacing - 1)) * speed)
    let nominal = 1
    if (adaptiveClock) {
      // Anticipate a slow worker before the buffer drains. Leave some of
      // the correction to the measured lead so latency stays bounded.
      const capacity = 1 / Math.max(1, this.stepSeconds * hz * speed)
      nominal = (1 + capacity) / 2
      // Don't spend the entire reserve on a single expensive draw. Follow
      // sustained low refresh rates and allow recovery with a full queue.
      const limit = Math.max(1 / hz, 2 * this.frameSeconds)
      this.frameSeconds += 0.1 * (seconds - this.frameSeconds)
      const surplus = (lead - target) / (hz * speed)
      if (!paused) seconds = Math.min(seconds, Math.max(limit, surplus))
    }
    const desired = Math.min(
      1.08,
      Math.max(adaptiveClock ? 0.1 : 0.5, nominal + 0.09 * (lead - target)),
    )
    // Brake faster with less than one packet left, but recover gradually.
    const braking = adaptiveClock && lead < 2 && desired < this.pace
    const response = 1 - Math.exp(-seconds / (braking ? 0.035 : 0.095))
    this.pace = paused ? 1 : this.pace + (desired - this.pace) * response
    if (!this.queue.length) return false
    if (paused) this.cursor = this.latest
    else if (boundedClock)
      this.cursor = Math.min(
        this.latest,
        this.cursor + seconds * speed * hz * this.pace,
      )
    else {
      // PR #6 control in the local profiler only.
      const oldPace = Math.min(
        1.15,
        Math.max(0.5, 1 + (lead / this.spacing - 1.65) * 0.18),
      )
      this.cursor = Math.min(
        this.latest,
        Math.max(
          this.latest - Math.max(3, 2 * this.spacing),
          this.cursor + seconds * speed * hz * oldPace,
        ),
      )
    }
    let dirty = false
    while (this.queue.length && this.queue[0].ticks <= this.cursor) {
      const frame = this.queue.shift()!
      this.sample(frame, 1)
      this.committed = frame.ticks
      if (this.spares.length < 8)
        this.spares.push(frame.changes.buffer as ArrayBuffer)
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
