import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  p.setDefaultTimeout(90000)
  const errors = []
  p.on('pageerror', (e) => {
    console.log(e)
    errors.push(e)
  })
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
    console.log(m.text().slice(0, 300))
  })
  await p.goto('http://127.0.0.1:5173')
  await p.waitForFunction(() => window.lab?.sim?.ticks > 0)
  await p.waitForFunction(() =>
    ['fps', 'ups', 'snapshots', 'effective'].every(
      (id) => parseFloat(document.getElementById(id).textContent) > 0,
    ),
  )
  await p.screenshot({ path: join(tmpdir(), 'start.png') })
  console.log(
    await p.evaluate(() => ({
      fps: document.getElementById('fps').textContent,
      triangles: lab.view.renderer.info.render.triangles,
    })),
  )
  await p.keyboard.press('Space')
  await p.waitForFunction(() => document.querySelector('#pause .lucide-play'))
  await p.waitForTimeout(400)
  const tick = await p.evaluate(() => lab.sim.ticks)
  await p.keyboard.press('Period')
  await p.waitForFunction((t) => lab.sim.ticks > t, tick)
  assert.equal(await p.evaluate(() => lab.sim.ticks), tick + 1)
  await p.keyboard.press('Space')
  const pos = () =>
    p.evaluate(() =>
      lab.view.camera.position.toArray().map((x) => +x.toFixed(5)),
    )
  const initial = await pos()
  if (process.env.MEASURE) {
    await p.setViewportSize({ width: 1920, height: 1080 })
    console.log(
      '1080p High',
      await p.evaluate(async () => {
        const frame = () =>
          new Promise((resolve) => requestAnimationFrame(resolve))
        await frame()
        const start = await frame()
        let end = start
        for (let i = 0; i < 8; i++) end = await frame()
        return {
          fps: 8000 / (end - start),
          calls: lab.view.renderer.info.render.calls,
          triangles: lab.view.renderer.info.render.triangles,
        }
      }),
    )
    await p.setViewportSize({ width: 1280, height: 800 })
  }
  await p.evaluate(() => {
    const q = document.getElementById('quality')
    q.value = 'Low'
    q.dispatchEvent(new Event('change'))
  })
  console.log('Orbit')
  await p.mouse.move(640, 400)
  await p.mouse.down()
  await p.mouse.move(730, 440, { steps: 2 })
  await p.mouse.up()
  assert.notDeepEqual(await pos(), initial)
  assert.equal(await p.evaluate(() => lab.sim.detached), 0)
  console.log('Click')
  const file = p.waitForEvent('download')
  await p.keyboard.press('p')
  await p.mouse.click(640, 400)
  await p.waitForFunction(() => lab.sim.detached > 0)
  await p.keyboard.press('Space')
  await p.screenshot({ path: join(tmpdir(), 'fire.png') })
  await p.keyboard.press('Space')
  // Initial contacts can precede the first pair of moving display samples.
  const resumed = await p.evaluate(() => lab.sim.ticks)
  await p.waitForFunction(
    (t) => lab.sim.impacts > 0 && lab.sim.ticks >= t + 12,
    resumed,
  )
  console.log(await p.evaluate(() => [lab.sim.detached, lab.sim.impacts]))
  if (await p.isVisible('#recording')) await p.keyboard.press('p')
  const report = JSON.parse(await readFile(await (await file).path(), 'utf8'))
  assert.ok(report.motion.summary.tracked > 0)
  assert.ok(report.summary.packets.arrivalMs.n > 0)
  assert.ok(report.frames.some((f) => f.uploadBytes > 0))
  assert.ok(report.packets.every((p) => p.span <= 2))
  await p.click('#fly')
  const before = await pos()
  await p.keyboard.down('w')
  await p.waitForFunction(
    (v) => Math.abs(lab.view.camera.position.z - v) > 0.1,
    before[2],
  )
  await p.keyboard.up('w')
  assert.notDeepEqual(await pos(), before)
  await p.click('#reset')
  await p.waitForFunction(() => lab.sim?.detached === 0)
  assert.deepEqual(await pos(), initial)
  await p.click('#integrity')
  assert.equal(await p.evaluate(() => lab.seed), 42)
  await p.mouse.click(640, 400)
  await p.waitForFunction(() => {
    const a = lab.sim.changes
    let intact = false,
      broken = false
    for (let i = 2; i < a.length; i += 10) {
      if (a[i] < 0) broken = true
      else intact = true
    }
    return intact && broken
  })
  await p.click('#settings')
  await p.check('#debug')
  await p.click('#regenerate')
  await p.waitForFunction(() => lab.seed === 43 && lab.sim?.lines?.length)
  assert.equal(await p.getAttribute('#integrity', 'aria-pressed'), 'true')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
