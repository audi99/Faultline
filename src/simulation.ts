import R from '@dimforge/rapier3d-compat'
import { Vector3 as V } from 'three'
import { frame, redistribute, type Site, type Part } from './structure'
import { dt } from './timing'
export { dt }
const strength = {
  footing: Infinity,
  column: 1.35,
  beam: 1,
  slab: 0.95,
  panel: 0.6,
  glass: 0.31,
  plant: 0.8,
}
const density = {
  footing: 3,
  column: 3,
  beam: 3,
  slab: 2,
  panel: 1.4,
  glass: 0.48,
  plant: 0.6,
}
export class Simulation {
  world = new R.World({ x: 0, y: -18, z: 0 })
  events = new R.EventQueue(true)
  debris = new Map<Part, R.RigidBody>()
  fixed = new Map<Part, R.Collider>()
  lookup = new Map<number, Part>()
  sites = new Map<Site, Part[]>()
  active = new Set<Site>()
  dirty = new Set<Site>()
  owner = new Map<Part, Site>()
  cells = new Map<string, Site>()
  ticks = 0
  dust: V[] = []
  impacts = 0
  secondary = 0
  constructor(private readonly district: Site[]) {
    this.world.timestep = dt
    this.world.numSolverIterations = 3
    this.world.createCollider(
      R.ColliderDesc.cuboid(800, 1, 800)
        .setTranslation(0, -1, 0)
        .setFriction(0.88)
        .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(2200),
    )
    for (const site of district) {
      this.cells.set(this.key(site.x, site.z), site)
    }
  }
  key(x: number, z: number) {
    return Math.round(x / 36) + ',' + Math.round(z / 36)
  }
  shape(p: Part) {
    const { x, y, z } = p.size
    return R.ColliderDesc.cuboid(x * 0.497, y * 0.497, z * 0.497)
      .setDensity(density[p.kind])
      .setFriction(0.76)
      .setRestitution(0.09)
  }
  activate(site: Site) {
    if (this.active.has(site)) return
    // Build the ordered graph only when this cell needs colliders.
    this.sites.set(site, frame(site))
    this.active.add(site)
    this.dirty.add(site)
    for (const p of this.sites.get(site)!) {
      const { x, y, z } = p.pos
      const c = this.world.createCollider(
        this.shape(p)
          .setTranslation(x, y, z)
          .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS)
          .setContactForceEventThreshold(720),
      )
      this.owner.set(p, site)
      this.fixed.set(p, c)
      this.lookup.set(c.handle, p)
    }
  }
  release(p: Part, velocity = new V()) {
    if (p.broken || p.kind === 'footing') return
    const old = this.fixed.get(p)!
    this.lookup.delete(old.handle)
    this.fixed.delete(p)
    this.world.removeCollider(old, true)
    const { x, y, z } = p.pos
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setAngularDamping(0.45)
        .setSoftCcdPrediction(0.35),
    )
    this.world.createCollider(this.shape(p), body)
    body.applyImpulse(velocity.multiplyScalar(body.mass()), true)
    body.setAngvel(
      {
        x: Math.sin(x + y) * 0.55,
        y: Math.cos(z) * 0.28,
        z: Math.cos(y + z) * 0.51,
      },
      true,
    )
    p.broken = true
    this.debris.set(p, body)
  }
  blast(point: V, radius = 9, power = 18, damage = 2.6, lift = 0.32) {
    for (const body of this.debris.values()) {
      const v = new V().copy(body.translation()).sub(point)
      const falloff = 1 - v.length() / radius
      if (falloff > 0)
        body.applyImpulse(
          v
            .normalize()
            .add(new V(0, lift, 0))
            .multiplyScalar(power * falloff * body.mass()),
          true,
        )
    }
    for (const site of this.district) {
      if (Math.hypot(site.x - point.x, site.z - point.z) > radius + site.n * 4)
        continue
      this.activate(site)
      this.dirty.add(site)
      for (const p of this.sites.get(site)!) {
        if (p.broken || p.kind === 'footing') continue
        const delta = p.pos.clone().sub(point)
        const dist = new V(
          Math.abs(delta.x),
          Math.abs(delta.y),
          Math.abs(delta.z),
        )
          .sub(p.size.clone().multiplyScalar(0.5))
          .max(new V())
          .length()
        const scale = 1 - dist / radius
        if (scale <= 0) continue
        p.damage += (damage * scale) / strength[p.kind]
        if (p.damage >= 1)
          this.release(
            p,
            delta
              .normalize()
              .add(new V(0, lift, 0))
              .multiplyScalar(power * scale),
          )
      }
    }
  }
  step() {
    if (this.ticks++ % 4 === 0)
      for (const site of this.dirty) {
        const parts = this.sites.get(site)!
        const failed = redistribute(parts, site.floors)
        if (!failed.length && !parts.some((p) => !p.broken && p.stress > 1))
          this.dirty.delete(site)
        for (const p of failed) {
          // Lean toward failed joints, leaving the actual trajectory to contact and gravity.
          const drift = new V()
          for (const s of p.supports) if (s.broken) drift.add(s.pos).sub(p.pos)
          drift.y = 0
          this.release(p, drift.normalize().multiplyScalar(0.85))
        }
      }
    // Occupied cells extend past the facade, giving fast debris a margin.
    const nearby = new Set<Site>()
    this.world.forEachActiveRigidBody((b) => {
      const { x, z } = b.translation(),
        site = this.cells.get(this.key(x, z))
      if (site && !this.active.has(site)) nearby.add(site)
    })
    for (const site of nearby) this.activate(site)
    this.world.step(this.events)
    this.events.drainContactForceEvents((e) => {
      this.impacts++
      const p = this.lookup.get(e.collider1()) ?? this.lookup.get(e.collider2())
      if (e.totalForceMagnitude() > 2200 && this.dust.length < 3) {
        const c = this.world.getCollider(e.collider1())
        this.dust.push(
          new V().copy(
            c.parent()
              ? c.translation()
              : this.world.getCollider(e.collider2()).translation(),
          ),
        )
      }
      if (!p || p.kind === 'footing') return
      const impulse = e.totalForceMagnitude() * dt
      if (impulse > 12) {
        this.dirty.add(this.owner.get(p)!)
        const before = p.damage
        p.damage += (impulse - 12) / (150 * strength[p.kind])
        if (before < 1 && p.damage >= 1) this.secondary++
      }
    })
  }
  dispose() {
    this.events.free()
    this.world.free()
  }
}
