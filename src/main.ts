import './style.css'
import * as T from 'three'
import {
  createIcons,
  Pause,
  Play,
  Volume2,
  VolumeX,
  Settings,
  CircleHelp,
  Zap,
  Video,
  Orbit,
  Send,
  Layers,
  Activity,
  MousePointer2,
  Mouse,
  RotateCcw,
  StepForward,
  Shuffle,
} from 'lucide'
import { Building, integrity } from './building'
import { View } from './view'
import { Effects } from './effects'
import { thumbnail } from './art'
import { district, streets } from './city'
import { presets } from './presets'
import { Playback, Rates } from './playback'
import { hz, batchSize, pendingTime } from './timing'
import type { Hit, Request, Snapshot } from './worker'

const el = (id: string) => document.getElementById(id)!
const checked = (id: string) => (el(id) as HTMLInputElement).checked
const icons = () =>
  createIcons({
    icons: {
      Pause,
      Play,
      Volume2,
      VolumeX,
      Settings,
      CircleHelp,
      Zap,
      Video,
      Orbit,
      Send,
      Layers,
      Activity,
      MousePointer2,
      Mouse,
      RotateCcw,
      StepForward,
      Shuffle,
    },
  })
let seed = 42,
  preset = 1,
  speed = 1,
  paused = false,
  quality = 'High',
  manual = 0
let last = performance.now(),
  fps = 60,
  acc = 0
let buildings: Building[] = [],
  hits: Hit[] = [],
  worker: Worker,
  busy = false,
  snapshot: Snapshot | undefined
let playback: Playback, rates: Rates
const view = new View((ray) => {
  const objects = buildings.map((b) => (b.visible ? b : b.proxy))
  const intersection = ray.intersectObjects(objects, false)[0]
  const floor = ray.ray.intersectPlane(
    new T.Plane(new T.Vector3(0, 1, 0), 0),
    new T.Vector3(),
  )
  const point = intersection?.point ?? floor
  if (!point) return
  const p = presets[preset]
  hits.push({ point, preset: p })
  fx.boom(point, p, (fps < 35 ? 0.55 : 1) * (quality === 'Low' ? 0.55 : 1))
})
const fx = new Effects(view.scene)
const debug = new T.LineSegments(
  new T.BufferGeometry(),
  new T.LineBasicMaterial({
    color: 0x77ffb4,
    depthTest: false,
    transparent: true,
    opacity: 0.64,
  }),
)
debug.frustumCulled = false
view.scene.add(streets(), debug)
function send(steps: number, init = false) {
  busy = true
  const reuse = playback.takeBuffer()
  const request: Request = {
    steps,
    hits,
    integrity: integrity.value,
    debug: checked('debug'),
    reuse,
  }
  if (init) request.sites = buildings.map((b) => b.site)
  worker.postMessage(request, reuse ? [reuse] : [])
  hits = []
}
function receive({ data }: MessageEvent<Snapshot>) {
  busy = false
  snapshot = data
  rates.delivered(data.ticks)
  playback.push(data)
  for (const point of data.dust) fx.dust(point)
  el('active').textContent = data.active.toLocaleString()
  el('detached').textContent = data.detached.toLocaleString()
  el('ms').textContent = data.ms.toFixed(2) + ' ms'
  if (data.lines) {
    debug.geometry.dispose()
    debug.geometry = new T.BufferGeometry()
    debug.geometry.setAttribute(
      'position',
      new T.BufferAttribute(data.lines, 3),
    )
  }
}
function reset() {
  worker?.terminate()
  view.renderer.shadowMap.needsUpdate = true
  for (const b of buildings) {
    view.scene.remove(b, b.proxy)
    b.destroy()
  }
  buildings = district(seed).map((site) => new Building(site))
  for (const b of buildings) view.scene.add(b, b.proxy)
  el('total').textContent = buildings
    .reduce((n, b) => n + b.parts.length, 0)
    .toLocaleString()
  worker = new Worker(new URL('./worker.ts', import.meta.url), {
    type: 'module',
  })
  worker.onmessage = receive
  fx.clear()
  fly(false)
  view.home()
  snapshot = undefined
  hits = []
  manual = acc = 0
  playback = new Playback(buildings)
  rates = new Rates(performance.now())
  for (const id of ['ups', 'snapshots', 'effective']) el(id).textContent = '—'
  send(0, true)
}
function fly(value: boolean) {
  view.fly(value)
  el('orbit').classList.toggle('selected', !value)
  el('fly').classList.toggle('selected', value)
  document.querySelector('em')!.textContent = value
    ? 'WASD to fly'
    : 'Drag to orbit'
}
function pause(value: boolean) {
  paused = value
  el('pause').innerHTML =
    '<i data-lucide="' + (value ? 'play' : 'pause') + '"></i>'
  icons()
  acc = 0
}
function step() {
  pause(true)
  manual++
}
function group(parent: string, idx: number) {
  Array.from(el(parent).children).forEach((button, i) =>
    button.classList.toggle('selected', idx === i),
  )
}
presets.forEach((p, i) => {
  const button = document.createElement('button')
  button.innerHTML =
    '<canvas></canvas>' + p.name + '<small>Radius ' + p.radius + ' u</small>'
  thumbnail(button.querySelector('canvas')!, i)
  button.onclick = () => {
    preset = i
    group('presets', i)
  }
  el('presets').append(button)
})
group('presets', preset)
Array.from(el('speeds').children).forEach((button, i) =>
  button.addEventListener('click', () => {
    speed = parseFloat(button.textContent!)
    group('speeds', i)
    pause(false)
  }),
)
el('orbit').onclick = () => fly(false)
el('fly').onclick = () => fly(true)
el('pause').onclick = () => pause(!paused)
el('step').onclick = step
el('reset').onclick = reset
el('regenerate').onclick = () => {
  seed++
  reset()
}
el('sound').onclick = () => {
  fx.muted = !fx.muted
  el('sound').innerHTML =
    '<i data-lucide="' + (fx.muted ? 'volume-x' : 'volume-2') + '"></i>'
  icons()
}
el('integrity').onclick = () => {
  integrity.value = !integrity.value
  el('integrity').setAttribute('aria-pressed', String(integrity.value))
  el('legend').hidden = !integrity.value
  refresh = true
}
let refresh = false
el('debug').onchange = () => (refresh = true)
el('metrics').onchange = () => (el('stats').hidden = !checked('metrics'))
el('quality').onchange = () => {
  quality = (el('quality') as HTMLSelectElement).value
  view.renderer.shadowMap.enabled = quality !== 'Low'
  view.renderer.shadowMap.needsUpdate = true
  view.renderer.setPixelRatio(
    quality === 'Low'
      ? 0.72
      : quality === 'Ultra'
        ? Math.min(devicePixelRatio, 2)
        : 1,
  )
}
for (const [id, name, other] of [
  ['settings', 'options', 'guide'],
  ['help', 'guide', 'options'],
]) {
  el(id).onclick = () => {
    el(other).hidden = true
    el(name).hidden = !el(name).hidden
  }
}
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLSelectElement) return
  if (e.code === 'Space') {
    e.preventDefault()
    if (!e.repeat) pause(!paused)
  }
  if (e.code === 'Period') step()
  if (e.code === 'KeyR' && !e.repeat && !e.ctrlKey && !e.metaKey) reset()
  if (e.code === 'Escape') el('options').hidden = el('guide').hidden = true
})
icons()
reset()
function draw(now: number) {
  const delta = Math.min(0.1, (now - last) / 1000)
  last = now
  view.move(delta)
  if (!paused) acc = pendingTime(acc, delta, speed)
  if (!busy) {
    const steps = paused ? manual : batchSize(acc)
    if (steps || hits.length || refresh) {
      if (!paused) acc -= steps / hz
      manual = 0
      refresh = false
      send(steps)
      fx.update(steps / hz)
    }
  }
  if (playback.render(delta, speed, paused))
    view.renderer.shadowMap.needsUpdate = true
  const { camera, scene, renderer } = view
  for (const b of buildings)
    b.lod(camera, quality === 'Low' ? 110 : quality === 'High' ? 132 : 193)
  debug.visible = checked('debug')
  const pos = camera.position.clone()
  if (checked('shake') && !paused)
    camera.position.addScaledVector(new T.Vector3().randomDirection(), fx.shake)
  fx.ring.quaternion.copy(camera.quaternion)
  renderer.render(scene, camera)
  camera.position.copy(pos)
  const sample = rates.frame(performance.now())
  if (sample) {
    fps = Math.round(sample.fps)
    el('fps').textContent = String(fps)
    el('ups').textContent = sample.ups.toFixed(1) + '/s'
    el('snapshots').textContent = sample.snapshots.toFixed(1) + '/s'
    el('effective').textContent = sample.speed.toFixed(2) + '×'
  }
  requestAnimationFrame(draw)
}
requestAnimationFrame(draw)
if (import.meta.env.DEV)
  Object.assign(window, {
    lab: {
      view,
      get sim() {
        return snapshot
      },
      get seed() {
        return seed
      },
    },
  })
