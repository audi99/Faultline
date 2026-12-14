import type { WebGLRenderer } from 'three'
import type { Building } from './building'
import type { Playback } from './playback'
import type { Snapshot } from './worker'
import { distribution, MotionCapture, frameLimit, runs } from './motion'
import { renderCosts, renderProbe } from './renderProbe'
import { hz } from './timing'

function summarize(rows: Record<string, number | boolean>[], keys: string[]) {
  return Object.fromEntries(
    keys.map((key) => [key, distribution(rows.map((row) => Number(row[key])))]),
  )
}
type Row = Record<string, number | boolean>
type Frame = Row & {
  t: number
  paused: boolean
  waiting: boolean
  empty: boolean
}
export class Profile {
  private start = performance.now()
  private lastArrival = NaN
  private lastFrame = NaN
  private lastCursor = NaN
  private lastRate = NaN
  private frames: Frame[] = []
  private packets: Row[] = []
  private motion = new MotionCapture()
  private probe
  private costs = renderCosts()
  private packetCpu = 0
  private marks: { t: number; event: string }[] = []
  constructor(
    renderer: WebGLRenderer,
    private settings: Record<string, unknown>,
  ) {
    this.probe = renderProbe(renderer)
    performance.mark('faultline-profile', { startTime: this.start })
  }
  mark(event: string) {
    this.marks.push({ t: performance.now() - this.start, event })
  }
  receive(
    data: Snapshot,
    sent: number,
    steps: number,
    depth: number,
    now: number,
  ) {
    this.packets.push({
      t: now - this.start,
      arrivalMs: now - this.lastArrival,
      rttMs: data.final ? now - sent : NaN,
      batch: data.final ? steps : NaN,
      span: data.span,
      packMs: data.packMs,
      stepMs: data.ms,
      depth,
      tick: data.ticks,
      active: data.active,
    })
    this.lastArrival = now
    this.motion.watch(data.changes, this.frames.length, data.ticks)
  }
  received(ms: number) {
    this.packetCpu += ms
  }
  beforeDraw() {
    this.costs = renderCosts()
    this.probe.start(this.costs, this.frames.length)
  }
  frame(
    start: number,
    draw: number,
    poseMs: number,
    playback: Playback,
    buildings: Building[],
    paused: boolean,
    speed: number,
    busy: boolean,
    acc: number,
  ) {
    const drawCpuMs = performance.now() - draw
    this.probe.finish()
    const dt = start - this.lastFrame
    const cursor = playback.position
    const advanced = cursor - this.lastCursor
    const rate = (advanced * 1000) / (dt * hz)
    const empty = !paused && cursor === playback.confirmed
    const waiting = empty && advanced === 0
    this.motion.sample(buildings, this.frames.length)
    const heap = (
      performance as Performance & { memory?: { usedJSHeapSize: number } }
    ).memory
    const row = Object.assign(this.costs, {
      t: start - this.start,
      dt,
      paused,
      speed,
      cursor,
      tick: playback.confirmed,
      depth: playback.depth,
      bufferTicks: playback.confirmed - cursor,
      advanced,
      rate,
      rateChange: Math.abs(rate - this.lastRate),
      busy,
      pendingMs: acc * 1000,
      waiting,
      empty,
      poseMs,
      packetCpuMs: this.packetCpu,
      drawCpuMs,
      mainMs: performance.now() - start,
      heapBytes: heap?.usedJSHeapSize ?? NaN,
    })
    this.frames.push(row)
    this.packetCpu = 0
    this.lastFrame = start
    this.lastRate = rate
    this.lastCursor = cursor
    return start - this.start >= 30000 || this.frames.length >= frameLimit
  }
  finish() {
    const gpu = this.probe.stop()
    const { frames, packets } = this
    const playing = frames.filter((f) => !f.paused)
    const waits = runs(frames, (f) => f.waiting)
    const shadows = frames.filter((f) => f.shadowRefresh)
    const duration = (frames.at(-1)?.t ?? 0) / 1000
    const ticks = packets.reduce((sum, p) => sum + Number(p.span), 0)
    const summary = {
      duration,
      renderFps: duration ? frames.length / duration : null,
      snapshotsPerSec: duration ? packets.length / duration : null,
      ticksPerSec: duration ? ticks / duration : null,
      effectiveSpeed: duration ? ticks / (duration * hz) : null,
      frames: summarize(playing, [
        'dt',
        'depth',
        'bufferTicks',
        'advanced',
        'rate',
        'rateChange',
        'pendingMs',
        'poseMs',
        'packetCpuMs',
        'drawCpuMs',
        'mainMs',
        'uploadCalls',
        'uploadBytes',
        'uploadCpuMs',
        'gpuFrameMs',
        'gpuUploadMs',
      ]),
      shadows: summarize(shadows, ['shadowCpuMs', 'gpuShadowMs']),
      packets: summarize(packets, [
        'arrivalMs',
        'rttMs',
        'batch',
        'span',
        'packMs',
        'stepMs',
        'depth',
        'active',
      ]),
      playing: playing.length,
      atLimit: playing.filter((f) => f.empty).length,
      waiting: playing.filter((f) => f.waiting).length,
      starvationMs: waits.ms,
      starvationFrames: waits.frames,
    }
    performance.clearMarks('faultline-profile')
    return {
      version: 1,
      settings: this.settings,
      gpu,
      summary,
      motion: this.motion.report(frames),
      waits: waits.events,
      frames,
      packets,
      events: this.marks,
    }
  }
}
export function download(report: ReturnType<Profile['finish']>) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(report)], { type: 'application/json' }),
  )
  a.download = 'faultline-' + Date.now() + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
