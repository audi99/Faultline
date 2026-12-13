import R from '@dimforge/rapier3d-compat'
import { Vector3 as V } from 'three'
import { Simulation } from './simulation'
import type { Site } from './structure'
import type { Preset } from './presets'

export type Hit = { point: V; preset: Preset }
export interface Request {
  sites?: Site[]
  steps: number
  hits: Hit[]
  integrity: boolean
  debug: boolean
  reuse?: ArrayBuffer
}
export interface Snapshot {
  active: number
  detached: number
  ms: number
  ticks: number
  impacts: number
  changes: Float32Array
  dust: V[]
  lines?: Float32Array
}
const ready = R.init()
let sim: Simulation, sites: Site[]
const sleeping = new Set<number>()
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  await ready
  if (data.sites) {
    sim?.dispose()
    sites = data.sites
    sim = new Simulation(sites)
    sleeping.clear()
  }
  const start = performance.now()
  for (const { point, preset: p } of data.hits)
    sim.blast(new V().copy(point), p.radius, p.power, p.damage, p.lift)
  for (let i = 0; i < data.steps; i++) sim.step()
  const ms = (performance.now() - start) / Math.max(1, data.steps)
  let active = 0
  // Sparse updates: [building, instance, utilization (-1 = detached), position, rotation]
  const length =
    10 *
    ([...sim.active].reduce(
      (n, s) => n + (data.integrity ? sim.sites.get(s)!.length : 0),
      sim.debris.size,
    ) +
      1)
  const changes =
    data.reuse && data.reuse.byteLength >= 4 * length
      ? new Float32Array(data.reuse)
      : new Float32Array(length)
  let offset = 0
  for (const site of sim.active) {
    const index = sites.indexOf(site)
    sim.sites.get(site)!.forEach((p, i) => {
      const body = sim.debris.get(p)
      if (!body && !data.integrity) return
      if (body) {
        if (body.isSleeping()) {
          if (sleeping.has(body.handle)) return
          sleeping.add(body.handle)
        } else {
          active++
          sleeping.delete(body.handle)
        }
        const v = body.translation(),
          q = body.rotation()
        changes.set([v.x, v.y, v.z, q.x, q.y, q.z, q.w], offset + 3)
      }
      changes[offset] = index
      changes[offset + 1] = i
      changes[offset + 2] = body ? -1 : Math.max(p.stress, p.damage)
      offset += 10
    })
  }
  const snapshot: Snapshot = {
    active,
    detached: sim.debris.size,
    ticks: sim.ticks,
    impacts: sim.impacts,
    ms,
    changes: changes.subarray(0, offset),
    dust: sim.dust.splice(0),
  }
  if (data.debug) snapshot.lines = sim.world.debugRender().vertices
  self.postMessage(snapshot, { transfer: [changes.buffer] })
}
