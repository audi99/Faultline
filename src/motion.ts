import { Matrix4, Quaternion, Vector3 } from 'three'
import type { Building } from './building'

export function distribution(values: number[]) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  const p = (q: number) => sorted[Math.ceil(sorted.length * q) - 1] ?? null
  return {
    n: sorted.length,
    median: p(0.5),
    p95: p(0.95),
    p99: p(0.99),
    max: p(1),
  }
}
export interface SampleTime {
  t: number
  waiting: boolean
  paused: boolean
  cursor?: number
}
export function runs(frames: SampleTime[], flag: (x: SampleTime) => boolean) {
  const events: { start: number; frames: number; ms: number }[] = []
  let run: (typeof events)[number] | undefined
  for (let i = 1; i < frames.length; i++) {
    if (!flag(frames[i])) {
      run = undefined
      continue
    }
    if (!run) {
      run = { start: i, frames: 0, ms: 0 }
      events.push(run)
    }
    run.frames++
    run.ms += frames[i].t - frames[i - 1].t
  }
  return {
    events,
    frames: distribution(events.map((e) => e.frames)),
    ms: distribution(events.map((e) => e.ms)),
  }
}

// Analyze only after recording. Count a stationary interval only when it
// interrupts observed motion. Exclude initial rest, final sleep and pauses.
export function motion(
  frames: SampleTime[],
  poses: Float32Array,
  start: number,
  changedTicks: number[] = [],
) {
  const pos = new Vector3(),
    rot = new Quaternion(),
    prev = new Vector3(),
    prior = new Quaternion()
  const distance: number[] = [],
    angle: number[] = [],
    change: number[] = [],
    speedChange: number[] = [],
    turnChange: number[] = []
  const freezes: {
    start: number
    frames: number
    ms: number
    waitingMs: number
    sourceChanges: number
  }[] = []
  const largest = {
    distance: 0,
    distanceFrame: -1,
    turnDegrees: 0,
    turnFrame: -1,
    angularVelocityJump: 0,
    jumpFrame: -1,
  }
  const dq = new Quaternion(),
    omega = new Vector3(),
    lastOmega = new Vector3()
  const angularJumps: number[] = []
  let moving = false,
    hold = 0,
    ms = 0,
    waitingMs = 0,
    lastD = 0,
    lastSpeed = 0,
    lastTurn = 0
  for (let i = start; i < frames.length; i++) {
    const j = (i - start) * 7
    pos.fromArray(poses, j)
    rot.fromArray(poses, j + 3).normalize()
    const d = pos.distanceTo(prev),
      a = (rot.angleTo(prior) * 180) / Math.PI
    dq.copy(prior).invert().premultiply(rot)
    prev.copy(pos)
    prior.copy(rot)
    if (i === start || frames[i].paused || frames[i - 1].paused) {
      moving = false
      hold = ms = waitingMs = 0
      continue
    }
    const dt = frames[i].t - frames[i - 1].t
    if (dt <= 0) continue
    if (d < 1e-5 && a < 0.001) {
      if (moving) {
        hold++
        ms += dt
        if (frames[i].waiting) waitingMs += dt
      }
      continue
    }
    const speed = (d * 1000) / dt,
      turn = (a * 1000) / dt
    omega
      .set(dq.x, dq.y, dq.z)
      .normalize()
      .multiplyScalar(dq.w < 0 ? -turn : turn)
    if (d > largest.distance) {
      largest.distance = d
      largest.distanceFrame = i
    }
    if (a > largest.turnDegrees) {
      largest.turnDegrees = a
      largest.turnFrame = i
    }
    if (hold) {
      const from = frames[i - hold - 1].cursor ?? 0,
        to = frames[i - 1].cursor ?? 0
      const sourceChanges = changedTicks.filter(
        (t) => t > from && t <= to,
      ).length
      freezes.push({
        start: i - hold,
        frames: hold,
        ms,
        waitingMs,
        sourceChanges,
      })
      for (let k = 0; k < hold; k++) {
        distance.push(0)
        angle.push(0)
        change.push(lastD)
        speedChange.push(lastSpeed)
        turnChange.push(lastTurn)
        angularJumps.push(lastTurn)
        lastOmega.set(0, 0, 0)
        lastD = lastSpeed = lastTurn = 0
      }
    }
    if (moving) {
      const jump = omega.distanceTo(lastOmega)
      if (jump > largest.angularVelocityJump) {
        largest.angularVelocityJump = jump
        largest.jumpFrame = i
      }
      angularJumps.push(jump)
      change.push(Math.abs(d - lastD))
      speedChange.push(Math.abs(speed - lastSpeed))
      turnChange.push(Math.abs(turn - lastTurn))
    }
    lastOmega.copy(omega)
    distance.push(d)
    angle.push(a)
    moving = true
    hold = ms = waitingMs = 0
    lastD = d
    lastSpeed = speed
    lastTurn = turn
  }
  return {
    start,
    largest,
    angularVectorChangeDegPerSec: distribution(angularJumps),
    displacement: distribution(distance),
    displacementChange: distribution(change),
    speedChangePerSec: distribution(speedChange),
    degrees: distribution(angle),
    angularSpeedChangeDegPerSec: distribution(turnChange),
    freezeFrames: distribution(freezes.map((x) => x.frames)),
    freezeMs: distribution(freezes.map((x) => x.ms)),
    freezes,
  }
}

export const frameLimit = 20000
export class MotionCapture {
  private tracks = new Map<
    number,
    {
      site: number
      id: number
      start: number
      poses: Float32Array
      previous: Float32Array
      changedTicks: number[]
    }
  >()
  private m = new Matrix4()
  private p = new Vector3()
  private q = new Quaternion()
  private scale = new Vector3()
  // Spread the sample across the packet rather than taking adjacent parts.
  watch(a: Float32Array, start: number, tick: number) {
    const stride = Math.max(1, Math.floor(a.length / 320))
    for (let i = 0; i < a.length && this.tracks.size < 32; i += stride * 10) {
      if (a[i + 2] >= 0) continue
      const site = a[i],
        id = a[i + 1],
        key = site * 65536 + id
      if (!this.tracks.has(key))
        this.tracks.set(key, {
          site,
          id,
          start,
          poses: new Float32Array(frameLimit * 7),
          previous: new Float32Array(7),
          changedTicks: [],
        })
    }
    // Compare source motion in the same tick range as a stationary display.
    for (let i = 0; i < a.length; i += 10) {
      if (a[i + 2] >= 0) continue
      const track = this.tracks.get(a[i] * 65536 + a[i + 1])
      if (!track) continue
      let changed = false
      for (let k = 0; k < 7; k++) {
        const value = a[i + 3 + k]
        if (Math.abs(track.previous[k] - value) > 1e-5) changed = true
        track.previous[k] = value
      }
      if (changed) track.changedTicks.push(tick)
    }
  }
  sample(buildings: Building[], index: number) {
    for (const { site, id, start, poses } of this.tracks.values()) {
      const b = buildings[site]
      b.getMatrixAt(b.order[id], this.m)
      this.m.decompose(this.p, this.q, this.scale)
      this.p.toArray(poses, (index - start) * 7)
      this.q.toArray(poses, (index - start) * 7 + 3)
    }
  }
  report(frames: SampleTime[]) {
    const objects = Array.from(
      this.tracks.values(),
      ({ site, id, start, poses, changedTicks }) => ({
        site,
        id,
        ...motion(frames, poses, start, changedTicks),
      }),
    )
    const moving = objects.filter((o) => o.displacement.n > 0)
    const freezes = moving.flatMap((o) => o.freezes)
    return {
      objects,
      summary: {
        tracked: moving.length,
        interrupted: moving.filter((o) => o.freezes.length).length,
        freezeMs: distribution(freezes.map((x) => x.ms)),
        freezeFrames: distribution(freezes.map((x) => x.frames)),
        withSourceChange: freezes.filter((x) => x.sourceChanges > 0).length,
        withStarvation: freezes.filter((x) => x.waitingMs > 0).length,
        withinWaitMs: distribution(freezes.map((x) => x.waitingMs)),
        objectP95DisplacementChange: distribution(
          moving.map((o) => o.displacementChange.p95 ?? NaN),
        ),
        objectP95SpeedChange: distribution(
          moving.map((o) => o.speedChangePerSec.p95 ?? NaN),
        ),
        objectP95Rotation: distribution(
          moving.map((o) => o.degrees.p95 ?? NaN),
        ),
        objectP95TurnChange: distribution(
          moving.map((o) => o.angularSpeedChangeDegPerSec.p95 ?? NaN),
        ),
      },
    }
  }
}
