// Real Chromium worker and instance matrices, sampled on a fast timer without
// drawing. Compare old hold-last and interpolated poses on identical deliveries.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
})
try {
  const page = await browser.newPage()
  await page.route('**/cadence-probe', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  )
  await page.goto('http://127.0.0.1:5173/cadence-probe')
  const result = await page.evaluate(async () => {
    const [
      { default: Physics },
      { Playback },
      { district },
      { Building },
      { presets },
      { pendingTime, batchSize, hz },
    ] = await Promise.all([
      import('/src/worker.ts?worker'),
      import('/src/playback.ts'),
      import('/src/city.ts'),
      import('/src/building.ts'),
      import('/src/presets.ts'),
      import('/src/timing.ts'),
    ])
    const { MotionCapture, distribution, runs } = await import('/src/motion.ts')
    const tracker = new MotionCapture(),
      samples = [],
      arrivals = [],
      batches = [],
      depths = [],
      rates = [],
      gaps = []
    let arrival,
      lastPosition = 0
    const worker = new Physics()
    const sites = district(42)
    const buildings = sites.map((s) => new Building(s))
    const playback = new Playback(buildings)
    const center = sites.findIndex((s) => s.x === 0 && s.z === 0)
    const matrix = buildings[center].instanceMatrix.array
    const order = buildings[center].order
    const previous = new Float32Array(matrix)
    const raw = new Float32Array(matrix)
    const priorRaw = new Float32Array(matrix)
    const request = {
      steps: 0,
      sites,
      hits: [],
      debug: false,
      integrity: false,
    }
    await new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(Error(e.message))
      worker.onmessage = resolve
      worker.postMessage(request)
    })
    const hits = [{ point: { x: 5, y: 24, z: 10 }, preset: presets[2] }]
    let ticks = 0,
      snaps = 0,
      peak = 0,
      detached = 0,
      busy = false,
      sent = 0,
      simTime = 0
    const rtt = [],
      stepTimes = [],
      backlog = []
    worker.onmessage = ({ data }) => {
      busy = data.final === false
      const now = performance.now()
      if (arrival != null) arrivals.push(now - arrival)
      arrival = now
      if (!busy) rtt.push(now - sent)
      tracker.watch(data.changes, samples.length, data.ticks)
      simTime += data.ms * (data.ticks - ticks)
      for (let t = ticks; t < data.ticks; t++) stepTimes.push(data.ms)
      snaps++
      ticks = data.ticks
      peak = Math.max(data.active, peak)
      detached = data.detached
      const a = data.changes
      for (let o = 0; o < a.length; o += 10)
        if (a[o] === center && a[o + 2] < 0) {
          const index = order[a[o + 1]] * 16 + 12
          for (let k = 0; k < 3; k++) raw[index + k] = a[o + 3 + k]
        }
      playback.push(data)
    }
    const distance = (a, b) => {
      let sum = 0
      for (let i = 12; i < a.length; i += 16)
        for (let k = i; k < i + 3; k++) sum += (a[k] - b[k]) ** 2
      b.set(a)
      return Math.sqrt(sum)
    }
    let last = performance.now(),
      acc = 0,
      frames = 0,
      dropped = 0
    const start = last,
      rawMotion = [],
      smoothMotion = []
    await new Promise((resolve) => {
      const timer = setInterval(() => {
        const now = performance.now(),
          delta = (now - last) / 1000
        last = now
        frames++
        const pending = pendingTime(acc, delta, 1)
        dropped += acc + delta - pending
        acc = pending
        backlog.push(acc * 1000)
        const steps = batchSize(acc)
        if (!busy && steps) {
          acc -= steps / hz
          batches.push(steps)
          busy = true
          sent = performance.now()
          const reuse = playback.takeBuffer()
          const extra = steps > 2 ? playback.takeExtra() : []
          worker.postMessage(
            {
              steps,
              hits: hits.splice(0),
              debug: false,
              integrity: false,
              reuse,
              extra,
            },
            reuse ? [reuse, ...extra] : [],
          )
        }
        playback.render(delta, 1, false)
        const waiting =
          playback.position === playback.confirmed &&
          playback.position === lastPosition
        if (ticks > 5) {
          samples.push({
            t: now - start,
            waiting,
            paused: false,
            cursor: playback.position,
            empty: playback.position === playback.confirmed,
          })
          tracker.sample(buildings, samples.length - 1)
          depths.push(playback.depth)
          const rate = (playback.position - lastPosition) / (delta * hz)
          if (rates.length) gaps.push(Math.abs(rate - rates.at(-1)))
          rates.push(rate)
        }
        lastPosition = playback.position
        if (ticks > 5 && ticks <= 240) {
          rawMotion.push(distance(raw, priorRaw))
          smoothMotion.push(distance(matrix, previous))
        }
        if (ticks >= 240 || now - start > 30000) {
          clearInterval(timer)
          resolve()
        }
      }, 4)
    })
    worker.terminate()
    const seconds = (last - start) / 1000
    function p95(a) {
      return a.sort((a, b) => a - b)[Math.floor(0.95 * a.length)]
    }
    const motion = (a) => ({
      held: a.filter((d) => d === 0).length / a.length,
      p95: p95(a),
      p99: a[Math.floor(a.length * 0.99)],
    })
    return {
      ticks,
      seconds,
      sampleHz: frames / seconds,
      ups: ticks / seconds,
      snapshots: snaps / seconds,
      speed: ticks / hz / seconds,
      peak,
      detached,
      meanStepMs: simTime / ticks,
      p95BatchAvgStepMs: p95(stepTimes),
      p95RoundTripMs: p95(rtt),
      p95PendingMs: p95(backlog),
      droppedSeconds: dropped,
      individual: tracker.report(samples).summary,
      timing: {
        arrivals: distribution(arrivals),
        batches: distribution(batches),
        roundTrip: distribution(rtt),
        depth: distribution(depths),
        rate: distribution(rates),
        rateChanges: distribution(gaps),
        samples: samples.length,
        atLimit: samples.filter((f) => f.empty).length,
        waiting: samples.filter((f) => f.waiting).length,
        starvation: runs(samples, (f) => f.waiting).ms,
      },
      raw: motion(rawMotion),
      interpolated: motion(smoothMotion),
    }
  })
  console.log(JSON.stringify(result))
  assert.ok(result.ticks >= 240 && result.peak > 500)
  assert.ok(result.interpolated.held < result.raw.held)
} finally {
  await browser.close()
}
