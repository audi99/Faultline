// Run on the target PC. Data and Chrome traces stay under profiles/.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'
import { build, preview } from 'vite'
import { machine, checkRenderer, sampleCPU, usage } from './hardware.mjs'

const hardware = machine()
const out = join('profiles', new Date().toISOString().replaceAll(':', '-'))
await mkdir(out, { recursive: true })
const outDir = join(out, 'app')
await build({ mode: 'profile', build: { outDir } })
const server = await preview({
  build: { outDir },
  preview: {
    host: '127.0.0.1',
    port: 4176,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
})
let browser
try {
  const base = server.resolvedUrls.local[0]
  const args = ['--enable-gpu', '--enable-precise-memory-info']
  if (process.env.CHROME_PATH)
    browser = await chromium.launch({
      headless: false,
      executablePath: process.env.CHROME_PATH,
      args,
    })
  else
    browser = await chromium
      .launch({ channel: 'chrome', headless: false, args })
      .catch(() =>
        chromium.launch({ channel: 'msedge', headless: false, args }),
      )
  const system = await browser.newBrowserCDPSession()
  const results = []
  const compare = process.argv.includes('--compare')
  const collapse = process.argv.includes('--collapse')
  const stages =
    collapse || process.argv.includes('--current')
      ? ['adaptive']
      : compare
        ? ['render', 'adaptive']
        : ['baseline', 'clock', 'packets', 'render', 'adaptive']
  for (const stage of stages) {
    for (const scenario of stage === 'adaptive' && !compare && !collapse
      ? ['Cataclysm', 'Pulse', 'Orbit']
      : ['Cataclysm']) {
      const label = stage + '-' + scenario
      const page = await browser.newPage({
        viewport: { width: 1920, height: 1080 },
        deviceScaleFactor: 1,
        acceptDownloads: true,
      })
      page.setDefaultTimeout(90000)
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(base + '?stage=' + stage)
      await page.waitForFunction(() => window.lab?.sim?.ticks > 120)
      await page.evaluate((label) => {
        document.title = 'Benchmark in progress - ' + label
        const notice = document.createElement('div')
        notice.textContent =
          label + ' · Automated test · Please leave controls untouched'
        notice.style.cssText =
          'position:fixed;top:12px;left:50%;transform:translateX(-50%);background:#141923;color:white;padding:10px 18px;z-index:100;pointer-events:none'
        document.body.append(notice)
      }, label)
      const renderer = await page.evaluate(() => {
        const gl = lab.view.renderer.getContext()
        const info = gl.getExtension('WEBGL_debug_renderer_info')
        return info
          ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
          : gl.getParameter(gl.RENDERER)
      })
      const { gpu } = await system.send('SystemInfo.getInfo')
      checkRenderer(
        renderer,
        gpu.featureStatus.webgl2 ?? gpu.featureStatus.webgl,
      )
      console.log(label, hardware, renderer, browser.version())
      const capture = await trace(page, system, join(out, label), scenario)
      assert.equal(capture.settings.stage, stage)
      checkRenderer(
        capture.gpu.device,
        gpu.featureStatus.webgl2 ?? gpu.featureStatus.webgl,
      )
      assert.equal(capture.settings.width, 1920)
      assert.equal(capture.settings.height, 1080)
      assert.ok(capture.summary.duration >= 30)
      assert.deepEqual(
        capture.events.map(({ event }) => event),
        scenario === 'Orbit' ? [] : [scenario],
        'Unexpected impact count or preset. Leave the window untouched and repeat this capture.',
      )
      if (scenario === 'Cataclysm')
        assert.ok(capture.packets.some((p) => p.active > 500))
      assert.deepEqual(errors, [])
      const row = {
        label,
        renderer,
        webgl2: gpu.featureStatus.webgl2 ?? gpu.featureStatus.webgl,
        hardware,
        browser: browser.version(),
        gpu: capture.gpu,
        summary: capture.summary,
        motion: capture.motion.summary,
      }
      results.push(row)
      await writeFile(
        join(out, 'comparison.json'),
        JSON.stringify(results, null, 2),
      )
      console.log(
        label,
        row.summary.packets.arrivalMs,
        row.summary.starvationMs,
        row.motion.freezeMs,
      )
      if (!capture.summary.frames.gpuFrameMs.n)
        console.warn(
          'No valid GPU timer samples. Do not infer GPU time from CPU submission.',
        )
      await page.close()
    }
  }
  console.log('Capture complete:', out)
} finally {
  await browser?.close()
  await server.close()
}

async function trace(page, system, path, scenario) {
  const cdp = await page.context().newCDPSession(page)
  const events = [],
    cpu = []
  const gzip = createGzip({ level: 1 })
  const writing = pipeline(gzip, createWriteStream(path + '.trace.json.gz'))
  gzip.write('{"traceEvents":[')
  let first = true
  cdp.on('Tracing.dataCollected', ({ value }) => {
    if (!value.length) return
    gzip.write((first ? '' : ',') + JSON.stringify(value).slice(1, -1))
    first = false
    for (const v of value)
      if (
        ['MinorGC', 'MajorGC', 'faultline-profile', 'thread_name'].includes(
          v.name,
        )
      )
        events.push(v)
  })
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline,v8,blink.user_timing,gpu',
    transferMode: 'ReportEvents',
  })
  let prev = await sampleCPU(system)
  const start = prev.now
  let pending
  const timer = setInterval(() => {
    if (pending) return
    pending = sampleCPU(system)
      .then((next) => {
        cpu.push({ t: next.now - start, ...usage(prev, next) })
        prev = next
      })
      .finally(() => {
        pending = undefined
      })
  }, 1000)
  let download
  try {
    const file = page.waitForEvent('download')
    await page.evaluate((name) => {
      document.getElementById('shake').checked = false
      document
        .querySelectorAll('#presets button')
        [name === 'Pulse' ? 0 : 2].click()
      document.getElementById('record').click()
      if (name === 'Orbit') lab.view.controls.autoRotate = true
      else
        document.querySelector('body>canvas').dispatchEvent(
          new PointerEvent('pointerup', {
            clientX: 960,
            clientY: 540,
            pointerId: 1,
            pointerType: 'mouse',
          }),
        )
    }, scenario)
    download = await file
  } finally {
    clearInterval(timer)
    await pending
    const done = new Promise((resolve) =>
      cdp.once('Tracing.tracingComplete', resolve),
    )
    await cdp.send('Tracing.end')
    await done
    gzip.end(']}')
    await writing
  }
  const report = JSON.parse(await readFile(await download.path(), 'utf8'))
  const mark = events.find((e) => e.name === 'faultline-profile')
  assert.ok(mark, 'missing synchronized Chrome mark')
  const gc = events.filter(
    (e) =>
      e.name.endsWith('GC') &&
      e.dur &&
      e.ts >= mark.ts &&
      e.ts < mark.ts + report.frames.at(-1).t * 1000,
  )
  report.gc = gc.map((e) => ({
    name: e.name,
    t: (e.ts - mark.ts) / 1000,
    ms: e.dur / 1000,
    main: e.tid === mark.tid && e.pid === mark.pid,
    thread: events.find(
      (t) => t.name === 'thread_name' && t.tid === e.tid && t.pid === e.pid,
    )?.args.name,
  }))
  report.cpu = cpu
  report.hardware = hardware
  report.browser = browser.version()
  await writeFile(path + '.json', JSON.stringify(report))
  return report
}
