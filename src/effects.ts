import * as T from 'three'
import { plume } from './art'
import type { Preset } from './presets'
// Separate dust reserves keep the main cloud alive during a contact burst.
const contactStart = 90
const starts = [0, 155, 265]
const ends = [contactStart, 265, 525]
const rand = () => Math.random() - 0.5
const direction = () => new T.Vector3(rand(), rand(), rand()).normalize()
export class Effects {
  audio?: AudioContext
  muted = false
  shake = 0
  light = new T.PointLight(0xff8132, 0, 70)
  ring = new T.Mesh(
    new T.RingGeometry(0.964, 1, 96),
    new T.MeshBasicMaterial({
      transparent: true,
      side: T.DoubleSide,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  radius = 0
  age = 10
  pool = Array.from({ length: ends[2] }, (_, i) => {
    const type = i < starts[1] ? 0 : i < starts[2] ? 1 : 2
    const sprite = new T.Sprite(
      new T.SpriteMaterial({
        depthWrite: false,
        transparent: true,
        blending: type === 0 ? T.NormalBlending : T.AdditiveBlending,
      }),
    )
    sprite.visible = false
    return { type, sprite, v: new T.Vector3(), age: 0, life: 0, size: 0 }
  })
  cursor = [...starts]
  private contact = contactStart
  constructor(scene: T.Scene) {
    const maps = [
      new T.CanvasTexture(plume(31, false)),
      new T.CanvasTexture(plume(17, true)),
      null,
    ]
    for (const { type, sprite } of this.pool) {
      sprite.material.map = maps[type]
      if (type === 1) sprite.material.color.set(0xffb75c)
      if (type === 2) sprite.material.color.set(0xffb743)
      scene.add(sprite)
    }
    scene.add(this.light, this.ring)
    this.ring.visible = false
  }
  // Prepare one material per sprite type before the first impact. Compiling
  // a hidden object doesn't draw it or change the particle pool.
  prepare(renderer: T.WebGLRenderer, camera: T.Camera, scene: T.Scene) {
    renderer.compile(this.ring, camera, scene)
    for (const i of this.cursor) {
      const { sprite } = this.pool[i]
      if (sprite.material.map) renderer.initTexture(sprite.material.map)
      renderer.compile(sprite, camera, scene)
    }
  }
  spawn(
    type: number,
    point: T.Vector3,
    v: T.Vector3,
    size: number,
    life: number,
    contact = false,
  ) {
    const p = this.pool[contact ? this.contact++ : this.cursor[type]++]
    if (this.contact === starts[1]) this.contact = contactStart
    if (this.cursor[type] === ends[type]) this.cursor[type] = starts[type]
    p.sprite.visible = true
    p.sprite.position.copy(point)
    p.sprite.material.opacity = 0
    p.v.copy(v)
    p.size = size
    p.life = life
    p.age = 0
    p.sprite.material.rotation = rand() * 6
    if (!type)
      p.sprite.material.color.set(Math.random() < 0.45 ? 0x736a60 : 0xc7b9a1)
  }
  dust(point: T.Vector3) {
    this.spawn(0, point, direction().setY(1).multiplyScalar(2), 7, 2.8, true)
  }
  boom(point: T.Vector3, p: Preset, density: number) {
    this.radius = p.radius
    this.age = 0
    this.shake = p.shake
    this.light.position.copy(point)
    this.ring.position.copy(point)
    this.ring.material.color.set(p.ring)
    for (let i = 0; i < p.count * density; i++)
      this.spawn(
        2,
        point,
        direction().multiplyScalar(p.power * (1 + Math.random())),
        0.12,
        1.36 + rand(),
      )
    for (let i = 0; i < p.smoke * density; i++) {
      const v = direction().multiplyScalar(p.radius),
        origin = point.clone().addScaledVector(v, 0.26)
      this.spawn(
        1,
        origin,
        v,
        p.radius * (0.6 + Math.random()),
        0.72 + rand() * 0.6,
      )
      this.spawn(
        0,
        origin,
        v
          .clone()
          .multiplyScalar(0.52)
          .add(new T.Vector3(0, 3, 0)),
        p.radius * (0.68 + Math.random()),
        3.75 + rand() * 2,
      )
    }
    if (!this.muted) this.sound(p.sound)
  }
  sound(volume: number) {
    const a = (this.audio ??= new AudioContext())
    void a.resume()
    const buffer = a.createBuffer(1, a.sampleRate * 2, a.sampleRate),
      data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = rand() * 2
    const src = a.createBufferSource(),
      filter = a.createBiquadFilter(),
      gain = a.createGain()
    src.buffer = buffer
    filter.frequency.setValueAtTime(2300, a.currentTime)
    filter.frequency.exponentialRampToValueAtTime(85, a.currentTime + 0.24)
    gain.gain.setValueAtTime(volume, a.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 1.95)
    src.connect(filter).connect(gain).connect(a.destination)
    src.start()
  }
  clear() {
    this.age = 10
    this.shake = 0
    for (const p of this.pool) p.sprite.visible = false
    this.update(0)
  }
  update(dt: number) {
    this.age += dt
    this.light.intensity =
      Math.max(0, 1 - this.age * 1.7) ** 3 * this.radius ** 2 * 30
    this.shake *= Math.exp(-dt * 6)
    this.ring.visible = this.age < 0.58
    this.ring.scale.setScalar(this.radius * this.age * 3.7)
    this.ring.material.opacity = Math.max(0, 0.19 - this.age * 0.75)
    for (const p of this.pool) {
      if (!p.sprite.visible) continue
      const t = (p.age += dt) / p.life
      if (t >= 1) {
        p.sprite.visible = false
        continue
      }
      p.sprite.position.addScaledVector(p.v, dt)
      p.v.multiplyScalar(Math.exp(-dt * (p.type === 2 ? 0.56 : 1.35)))
      p.v.y += dt * (p.type === 2 ? -18 : 2)
      const size = p.size * (p.type === 2 ? 1 : 0.43 + t * 1.55)
      p.sprite.scale.set(size, p.type === 2 ? size * 4 : size, 1)
      p.sprite.material.opacity =
        p.type === 0 ? Math.min(0.56, t * 5) * (1 - t) : 1 - t * t
    }
  }
}
