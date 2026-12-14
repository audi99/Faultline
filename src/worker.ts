import R from '@dimforge/rapier3d-compat'
import { Vector3 as V } from 'three'
import { Simulation } from './simulation'
import type { Site } from './structure'
import type { Preset } from './presets'

export type Hit = { point: V; preset: Preset }
export interface Request {
  sites?: Site[]
  steps: number
  partialPackets?: boolean
  hits: Hit[]
  integrity: boolean
  debug: boolean
  reuse?: ArrayBuffer
  extra?: ArrayBuffer[]
}
export interface Snapshot {
  final: boolean
  span: number
  packMs: number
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
  let start = performance.now()
  for (const { point, preset: p } of data.hits)
    sim.blast(new V().copy(point), p.radius, p.power, p.damage, p.lift)
  // Do not withhold early poses for the entire catch-up batch. Only the
  // final packet frees the request slot or transfers debug geometry.
  let left = data.steps
  do {
    const span = data.partialPackets === false ? left : Math.min(left, 2)
    for (let i = 0; i < span; i++) sim.step()
    left -= span
    const ms = (performance.now() - start) / Math.max(1, span)
    publish(data, ms, span, left === 0)
    start = performance.now()
  } while (left)
}
function publish(data: Request, ms: number, span: number, final: boolean) {
  const packing = performance.now()
  let active = 0
  // Sparse updates: [building, instance, utilization (-1 = detached), position, rotation]
  const length =
    10 *
    ([...sim.active].reduce(
      (n, s) => n + (data.integrity ? sim.sites.get(s)!.length : 0),
      sim.debris.size,
    ) +
      1)
  const reuse = data.reuse
  data.reuse = data.extra?.pop()
  const changes =
    reuse && reuse.byteLength >= length * 4
      ? new Float32Array(reuse)
      : new Float32Array(Math.ceil(length / 4096) * 4096)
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
        changes[offset + 3] = v.x
        changes[offset + 4] = v.y
        changes[offset + 5] = v.z
        changes[offset + 6] = q.x
        changes[offset + 7] = q.y
        changes[offset + 8] = q.z
        changes[offset + 9] = q.w
      }
      changes[offset] = index
      changes[offset + 1] = i
      changes[offset + 2] = body ? -1 : Math.max(p.stress, p.damage)
      offset += 10
    })
  }
  const snapshot: Snapshot = {
    active,
    final,
    span,
    packMs: performance.now() - packing,
    detached: sim.debris.size,
    ticks: sim.ticks,
    impacts: sim.impacts,
    ms,
    changes: changes.subarray(0, offset),
    dust: final ? sim.dust.splice(0) : [],
  }
  if (final && data.debug) snapshot.lines = sim.world.debugRender().vertices
  self.postMessage(snapshot, { transfer: [changes.buffer] })
}
