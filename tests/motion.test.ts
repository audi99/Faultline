import test from 'node:test'
import assert from 'node:assert/strict'
import { distribution, motion, runs } from '../src/motion'
import { Playback } from '../src/playback'

test('late six-tick batches cannot force a forward jump', () => {
  const p = new Playback([])
  const send = (ticks: number) => p.push({ ticks, changes: new Float32Array() })
  send(1)
  p.render(0.1, 1, false)
  assert.equal(p.position, 1)
  for (let i = 0; i < 24; i++) p.render(1 / 240, 1, false)
  assert.equal(p.position, 1)
  send(7)
  for (let i = 0; i < 24; i++) {
    const prev: number = p.position
    p.render(1 / 240, 1, false)
    assert.ok(p.position >= prev && p.position - prev <= 1.08 / 4 + 1e-6)
  }
  p.render(0, 1, true)
  assert.equal(p.position, 7)
})

test('per-object holds exclude leading and trailing rest and distinguish starvation', () => {
  const x = [0, 0, 1, 1, 1, 2, 2, 3, 3, 3]
  const frames = x.map((_, i) => ({
    t: i * 10,
    paused: false,
    waiting: i === 3 || i === 4,
    cursor: i,
  }))
  const poses = new Float32Array(x.flatMap((v) => [v, 0, 0, 0, 0, 0, 1]))
  const result = motion(frames, poses, 0, [2, 5, 6, 7])
  assert.deepEqual(result.freezes, [
    { start: 3, frames: 2, ms: 20, waitingMs: 20, sourceChanges: 0 },
    { start: 6, frames: 1, ms: 10, waitingMs: 0, sourceChanges: 1 },
  ])
  assert.equal(runs(frames, (f) => f.waiting).ms.p99, 20)
  frames[3].paused = true
  assert.equal(motion(frames, poses, 0).freezes.length, 1)
  assert.equal(distribution([]).p95, null)
})

test('angular discontinuity catches axis reversal at identical speed', () => {
  const frames = [0, 10, 20].map((t) => ({ t, waiting: false, paused: false }))
  const poses = new Float32Array(
    [0, Math.PI / 4, 0].flatMap((a) => [
      0,
      0,
      0,
      0,
      Math.sin(a),
      0,
      Math.cos(a),
    ]),
  )
  const result = motion(frames, poses, 0)
  assert.ok(Math.abs(result.angularVectorChangeDegPerSec.max! - 18000) < 0.01)
  assert.ok(Math.abs(result.degrees.max! - 90) < 0.001)
})
