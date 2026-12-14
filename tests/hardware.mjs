import { cpus } from 'node:os'
import { execFileSync } from 'node:child_process'
const target = /\bGTX\s+1080\s*Ti\b/i
export function checkCPU(model) {
  if (!/\bi7[- ]8700K\b/i.test(model))
    throw Error(
      'Target CPU unavailable. Detected ' +
        model +
        '. Run from the i7-8700K PC.',
    )
}
export function checkRenderer(device, webgl2) {
  if (
    !target.test(device) ||
    !/NVIDIA/i.test(device) ||
    /swiftshader|llvmpipe|software|microsoft basic/i.test(device) ||
    !/^enabled/.test(webgl2) ||
    /software/.test(webgl2)
  )
    throw Error(
      'Hardware WebGL 2 on GTX 1080 Ti required. Detected ' +
        device +
        ' (' +
        webgl2 +
        ').',
    )
}
export function machine() {
  const cpu = cpus()[0].model
  checkCPU(cpu)
  const driver = execFileSync(
    'nvidia-smi',
    ['--query-gpu=name,driver_version', '--format=csv,noheader'],
    { encoding: 'utf8' },
  )
    .split(/\r?\n/)
    .find((line) => target.test(line))
  if (!driver) throw Error('nvidia-smi did not find GTX 1080 Ti')
  return { cpu, driver, logicalCPUs: cpus().length }
}

export async function sampleCPU(session) {
  const { processInfo } = await session.send('SystemInfo.getProcessInfo')
  const times = cpus().map((c) => c.times)
  return {
    now: performance.now(),
    busy: times.reduce((s, t) => s + t.user + t.sys + t.nice + t.irq, 0),
    idle: times.reduce((s, t) => s + t.idle, 0),
    processInfo,
  }
}
export function usage(prev, next) {
  let browserCores = 0
  for (const p of next.processInfo) {
    const last = prev.processInfo.find((l) => l.id === p.id)
    if (last)
      browserCores +=
        ((p.cpuTime - last.cpuTime) * 1000) / (next.now - prev.now)
  }
  const busy = next.busy - prev.busy
  return {
    systemPercent: (100 * busy) / (busy + next.idle - prev.idle),
    browserCores,
  }
}
