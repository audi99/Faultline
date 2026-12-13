import R from '@dimforge/rapier3d-compat'
import { Vector3 as V } from 'three'
import { Simulation } from '../src/simulation'
import { district } from '../src/city'
import { presets } from '../src/presets'
await R.init()
for (const p of presets) {
  const sim = new Simulation(district(42))
  sim.blast(new V(5, 24, 10), p.radius, p.power, p.damage, p.lift)
  const start = sim.debris.size
  const timings = []
  for (let i = 0; i < 240; i++) {
    const now = performance.now()
    sim.step()
    timings.push(performance.now() - now)
  }
  const mean = timings.reduce((a, b) => a + b) / timings.length
  console.log(p.name, {
    start,
    end: sim.debris.size,
    contacts: sim.impacts,
    secondary: sim.secondary,
    activeSites: sim.active.size,
    meanMs: mean.toFixed(2),
    p95Ms: timings.sort((a, b) => a - b)[228].toFixed(2),
  })
  sim.dispose()
}
