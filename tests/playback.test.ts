import { frame } from '../src/structure'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Vector3, Quaternion } from 'three'
import { Building } from '../src/building'
import { Playback, Rates } from '../src/playback'

function rig() {
  const building = new Building({ x: 0, z: 0, n: 3, floors: 4, style: 0 })
  const playback = new Playback([building])
  const id = frame(building.site).findIndex((p) => p.kind === 'glass')
  function send(ticks: number, x: number, angle = 0, ms = 0) {
    const changes = new Float32Array([
      0,
      id,
      -1,
      x,
      2,
      3,
      0,
      Math.sin(angle / 2),
      0,
      Math.cos(angle / 2),
    ])
    playback.push({ changes, ticks, ms })
    return changes.buffer
  }
  function read() {
    const m = new Matrix4(),
      p = new Vector3(),
      q = new Quaternion()
    building.getMatrixAt(building.order[id], m)
    m.decompose(p, q, new Vector3())
    return { x: p.x, yaw: 2 * Math.atan2(q.y, q.w) }
  }
  return { playback, send, read }
}

test('clock counts delivered ticks separately from snapshots and render frames', () => {
  const rates = new Rates(0)
  for (let i = 1; i <= 239; i++) {
    if (i % 8 === 0) rates.delivered(i / 4)
    assert.equal(rates.frame((i * 1000) / 240), undefined)
  }
  rates.delivered(60)
  assert.deepEqual(rates.frame(1000), {
    fps: 240,
    ups: 60,
    snapshots: 30,
    speed: 1,
  })
  assert.deepEqual(rates.frame(2000), {
    fps: 1,
    ups: 0,
    snapshots: 0,
    speed: 0,
  })
  rates.delivered(66)
  assert.deepEqual(rates.frame(3000), {
    fps: 1,
    ups: 6,
    snapshots: 1,
    speed: 0.1,
  })
})
test('batch positions and quaternion rotations interpolate without extrapolating', () => {
  const { playback, send, read } = rig()
  const start = send(0, 10)
  playback.render(0, 1, true)
  assert.equal(playback.takeBuffer(), start)
  structuredClone(start, { transfer: [start] })
  const end = send(3, 13, Math.PI / 2)
  playback.render(1 / 60, 1, false)
  const { x, yaw } = read()
  assert.ok(x > 10 && x < 13)
  assert.ok(Math.abs(yaw - ((x - 10) * Math.PI) / 6) < 1e-5)
  assert.equal(playback.takeBuffer(), undefined)
  playback.render(1, 1, false)
  assert.equal(playback.takeBuffer(), end)
  assert.equal(read().x, 13)
  playback.render(1, 1, false)
  assert.equal(read().x, 13)
})
test('pause flushes to the exact final sleeping pose and a single step stays exact', () => {
  const { playback, send, read } = rig()
  send(1, 23)
  playback.render(1 / 240, 1, false)
  assert.equal(read().x, 23)
  send(2, 24)
  playback.push({ ticks: 3, changes: new Float32Array() })
  playback.render(0, 0, true)
  assert.equal(read().x, 24)
  send(4, 25)
  playback.render(0, 0, true)
  assert.equal(read().x, 25)
})
test('240 Hz presentation produces distinct intermediate positions at 60 Hz and in slow motion', () => {
  for (const speed of [1, 0.1]) {
    const { playback, send, read } = rig()
    const framesPerTick = 4 / speed
    const positions = new Set<number>()
    for (let i = 0; i < 240; i++) {
      if (i % framesPerTick === 0) send(i / framesPerTick, i / framesPerTick)
      playback.render(1 / 240, speed, false)
      positions.add(read().x)
    }
    assert.ok(positions.size > 180)
  }
})

test('a slow draw and sustained two-tick deliveries leave moving poses at 240 Hz', () => {
  const { playback, read, send } = rig()
  let tick = 0
  for (let i = 0; i < 480; i++) {
    if (i % 4 === 0) send(++tick, tick)
    playback.render(1 / 240, 1, false)
  }
  const before = playback.position
  playback.render(0.051, 1, false)
  assert.ok(playback.position - before <= 1.08)
  // 30 ticks/s under load. Each confirmed pose is two ticks ahead.
  for (let i = 0; i < 480; i++) {
    if (i % 16 === 0) {
      tick += 2
      send(tick, tick, 0, 1000 / 30)
    }
    const prev = read().x
    playback.render(1 / 240, 1, false)
    assert.ok(read().x > prev && read().x <= tick)
  }
  assert.ok(tick - playback.position < 8)
  // The clock must still reach the last pose if the worker stops entirely.
  for (let i = 0; i < 240; i++) playback.render(1 / 240, 1, false)
  assert.equal(read().x, tick)
})

test('sustained 30 Hz draws keep up with 60 Hz simulation after a refresh change', () => {
  const { playback, send } = rig()
  let tick = 0
  for (let i = 0; i < 240; i++) {
    if (i % 4 === 0) send(++tick, tick)
    playback.render(1 / 240, 1, false)
  }
  for (let i = 0; i < 300; i++) {
    tick += 2
    send(tick, tick)
    playback.render(1 / 30, 1, false)
    assert.ok(playback.position <= tick)
    assert.ok(tick - playback.position < 12)
  }
  const before = playback.position
  for (let i = 0; i < 30; i++) {
    tick += 2
    send(tick, tick)
    playback.render(1 / 30, 1, false)
  }
  assert.ok(Math.abs(playback.position - before - 60) < 0.1)
})
