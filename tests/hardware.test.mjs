import test from 'node:test'
import assert from 'node:assert/strict'
import { checkCPU, checkRenderer, usage } from './hardware.mjs'
test('hardware guard requires matching processor and active NVIDIA renderer', () => {
  checkCPU('Intel(R) Core(TM) i7-8700K CPU @ 3.70GHz')
  assert.throws(() => checkCPU('AMD EPYC 9V74'))
  const nvidia = 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1080 Ti Direct3D11)'
  checkRenderer(nvidia, 'enabled')
  assert.throws(() => checkRenderer(nvidia, 'unavailable_software'))
  assert.throws(() => checkRenderer('SwiftShader', 'enabled'))
  assert.throws(() => checkRenderer('NVIDIA GTX 1080', 'enabled'))
})
test('CPU deltas distinguish system utilization and equivalent browser cores', () => {
  const make = (now, busy, idle, cpuTime) => ({
    now,
    busy,
    idle,
    processInfo: [{ id: 17, cpuTime }],
  })
  assert.deepEqual(
    usage(make(2000, 3000, 1000, 3), make(3000, 6000, 2000, 5)),
    { systemPercent: 75, browserCores: 2 },
  )
})
