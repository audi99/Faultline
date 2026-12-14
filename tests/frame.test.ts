import test from 'node:test'
import assert from 'node:assert/strict'
import R from '@dimforge/rapier3d-compat'
import { Vector3 as V } from 'three'
import { Simulation } from '../src/simulation'
await R.init()
const site = { x: 0, z: 0, n: 3, floors: 9, style: 0 }
test('stable frame, localized damage and progressive failure', () => {
  const sim = new Simulation([site])
  sim.activate(site)
  for (let i = 0; i < 60; i++) sim.step()
  assert.equal(sim.debris.size, 0)
  sim.blast(new V(7.5, 6, 7.5), 8)
  const initial = sim.debris.size
  assert.ok(initial > 0)
  const slab = [...sim.debris].find(([p]) => p.kind === 'slab')!
  for (let i = 0; i < 180; i++) sim.step()
  console.log({
    initial,
    end: sim.debris.size,
    impacts: sim.impacts,
    secondary: sim.secondary,
  })
  assert.ok(
    sim.debris.size > initial &&
      sim.debris.size < sim.sites.get(site)!.length / 2,
  )
  assert.ok(slab[1].translation().y < slab[0].pos.y)
  assert.ok(sim.impacts > 0 && sim.secondary > 0)
  for (const body of sim.debris.values()) assert.ok(body.translation().y > -0.2)
  sim.dispose()
})
test('severed story propagates upward', () => {
  const sim = new Simulation([site])
  sim.activate(site)
  const parts = sim.sites.get(site)!
  for (const p of parts)
    if (p.level === 2 && p.kind === 'column') sim.release(p)
  for (let i = 0; i < 120; i++) sim.step()
  assert.ok(parts.filter((p) => p.level > 2).every((p) => p.broken))
  sim.dispose()
})
test('sleeping rubble wakes and moves when hit again', () => {
  const sim = new Simulation([site])
  sim.activate(site)
  const panel = sim.sites.get(site)!.find((p) => p.kind === 'glass')!
  sim.release(panel, new V(0, 8, -26))
  const piece = sim.debris.get(panel)!
  for (let i = 0; i < 540; i++) sim.step()
  assert.ok(piece.isSleeping())
  const point = new V().copy(piece.translation())
  sim.blast(point.add(new V(0.2, 0, 0)), 4, 10)
  assert.ok(!piece.isSleeping() && piece.linvel().x < -1)
  sim.dispose()
})

test('a moving body activates the neighbouring cell once and keeps its part IDs', () => {
  const neighbour = { ...site, x: 36 }
  const sim = new Simulation([site, neighbour])
  try {
    assert.equal(sim.sites.size, 0)
    sim.activate(site)
    const glass = sim.sites.get(site)!.find((p) => p.kind === 'glass')!
    sim.release(glass, new V(55, 0, 0))
    const body = sim.debris.get(glass)!
    body.setTranslation({ x: 16, y: 12, z: 0 }, true)
    for (let i = 0; i < 8; i++) sim.step()
    const parts = sim.sites.get(neighbour)!
    assert.ok(parts.length > 0)
    sim.activate(neighbour)
    assert.equal(sim.sites.get(neighbour), parts)
    assert.equal(sim.sites.size, 2)
    sim.blast(new V(36, 10, 7.5), 6)
    assert.ok(parts.some((p) => p.broken))
  } finally {
    sim.dispose()
  }
})
