// Measure the real page, including GPU draw time, without altering its step loop.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  for (const name of ['Orbit', 'Pulse', 'Cataclysm']) {
    const page = await browser.newPage({
      viewport: { width: 1920, height: 1080 },
    })
    page.on('pageerror', (e) => console.error(e))
    await page.addInitScript(() => {
      window.probe = { ticks: 0, messages: 0, active: 0, detached: 0 }
      const Base = Worker
      window.Worker = class extends Base {
        constructor(...args) {
          super(...args)
          this.addEventListener('message', ({ data }) => {
            if (data.ticks === undefined) return
            const p = window.probe
            p.ticks = data.ticks
            p.active = data.active
            p.detached = data.detached
            p.messages++
          })
        }
      }
    })
    await page.goto(process.env.BASE_URL || 'http://127.0.0.1:4173')
    await page.waitForFunction(() => window.probe.ticks > 18, null, {
      timeout: 120000,
    })
    const report = await page.evaluate(async (name) => {
      const canvas = document.querySelector('body>canvas')
      const gl = canvas.getContext('webgl2')
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      const renderer = info
        ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
        : 'hidden'
      const frame = () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => resolve(performance.now())),
        )
      const p = window.probe
      const trigger = (type, x) =>
        canvas.dispatchEvent(
          new PointerEvent(type, {
            clientX: x,
            clientY: 540,
            buttons: type === 'pointerup' ? 0 : 1,
            pointerId: 1,
            pointerType: 'mouse',
          }),
        )
      if (name !== 'Orbit') {
        document
          .querySelectorAll('#presets button')
          [name === 'Pulse' ? 0 : 2].click()
        // Release at center, as in the app's click handler.
        trigger('pointerup', 960)
      }
      let last = await frame()
      const start = last,
        ticks = p.ticks,
        snapshots = p.messages
      const times = []
      let peak = p.active
      while (last - start < 30000) {
        if (name === 'Orbit')
          canvas.dispatchEvent(
            new WheelEvent('wheel', {
              deltaY: times.length % 2 ? 10 : -10,
              clientX: 960,
              clientY: 540,
            }),
          )
        const now = await frame()
        times.push(now - last)
        last = now
        peak = Math.max(peak, p.active)
      }
      times.sort((a, b) => a - b)
      const sec = (last - start) / 1000
      return {
        renderer,
        sec,
        fps: times.length / sec,
        median: times[Math.floor(times.length * 0.5)],
        p95: times[Math.floor(times.length * 0.95)],
        ups: (p.ticks - ticks) / sec,
        snapshots: (p.messages - snapshots) / sec,
        speed: (p.ticks - ticks) / 60 / sec,
        peak,
        detached: p.detached,
      }
    }, name)
    console.log(name, report)
    assert.equal(report.detached > 0, name !== 'Orbit')
    await page.close()
  }
} finally {
  await browser.close()
}
