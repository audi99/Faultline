import { chromium } from 'playwright-core'
import { build, preview } from 'vite'
import assert from 'node:assert/strict'
import { checkRenderer } from './hardware.mjs'

const outDir = 'profiles/memory/app'
await build({ mode: 'profile', build: { outDir }, logLevel: 'error' })
const server = await preview({
  build: { outDir },
  preview: {
    host: '127.0.0.1',
    port: 4177,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
})
let browser
try {
  browser = await chromium.launch({
    ...(process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH }
      : { channel: 'chrome' }),
    args: [
      '--enable-gpu',
      '--enable-precise-memory-info',
      '--enable-blink-features=ForceEagerMeasureMemory',
    ],
  })
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
  })
  const cdp = await page.context().newCDPSession(page)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  let peak = 0,
    sampling = false
  // CDP samples the main isolate only, including its external backing stores.
  async function sample() {
    if (sampling) return
    sampling = true
    try {
      const { usedSize, backingStorageSize } = await cdp.send(
        'Runtime.getHeapUsage',
      )
      peak = Math.max(peak, usedSize + backingStorageSize)
    } finally {
      sampling = false
    }
  }
  const timer = setInterval(sample, 25)
  try {
    await page.goto(server.resolvedUrls.local[0])
    const ready = () => page.waitForFunction(() => window.lab?.sim?.ticks > 0)
    await ready()
    const initial = await page.evaluate(() => performance.now())
    const renderer = await page.evaluate(() => {
      const gl = lab.view.renderer.getContext()
      return gl.getParameter(
        gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL,
      )
    })
    const system = await browser.newBrowserCDPSession()
    const { gpu } = await system.send('SystemInfo.getInfo')
    checkRenderer(renderer, gpu.featureStatus.webgl2 ?? gpu.featureStatus.webgl)
    console.log(renderer, 'first ready ms', initial)
    const memory = async () => {
      await cdp.send('HeapProfiler.collectGarbage')
      const { usedSize, backingStorageSize } = await cdp.send(
        'Runtime.getHeapUsage',
      )
      const pageBytes = await page.evaluate(
        async () => (await performance.measureUserAgentSpecificMemory()).bytes,
      )
      const mib = (n) => +(n / 1048576).toFixed(2)
      return {
        mainMiB: mib(usedSize + backingStorageSize),
        pageMiB: mib(pageBytes),
        peakMainMiB: mib(peak),
      }
    }
    console.log('initial', await memory())
    for (const id of ['reset', 'regenerate']) {
      const times = []
      for (let i = 0; i < 4; i++) {
        const start = await page.evaluate((id) => {
          const start = performance.now()
          document.getElementById(id).click()
          return start
        }, id)
        await ready()
        const result = await page.evaluate(() => ({
          now: performance.now(),
          seed: lab.seed,
          detached: lab.sim.detached,
        }))
        assert.equal(result.seed, id === 'reset' ? 42 : 43 + i)
        assert.equal(result.detached, 0)
        times.push(Math.round(result.now - start))
      }
      console.log(id, times, await memory())
    }
    assert.deepEqual(errors, [])
  } finally {
    clearInterval(timer)
  }
} finally {
  await browser?.close()
  await server.close()
}
