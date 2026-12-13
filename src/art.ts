import { random } from './city'
// Layered value noise shared by the particle sprites and preset miniatures.
function noiseField(seed: number) {
  const rand = random(seed),
    grid = Array.from({ length: 65536 }, rand)
  const sample = (x: number, y: number) => grid[(x & 255) + 256 * (y & 255)]
  const smooth = (x: number) => x * x * (3 - 2 * x)
  const mix = (a: number, b: number, t: number) => a + (b - a) * t
  return (x: number, y: number) => {
    let total = 0
    for (let a = 0.55; a > 0.008; a *= 0.55) {
      const i = Math.floor(x),
        j = Math.floor(y),
        u = smooth(x - i),
        v = smooth(y - j)
      total +=
        a *
        (mix(
          mix(sample(i, j), sample(i + 1, j), u),
          mix(sample(i, j + 1), sample(i + 1, j + 1), u),
          v,
        ) -
          0.5)
      x *= 2.11
      y *= 2.11
    }
    return total
  }
}
export function plume(seed: number, fire: boolean) {
  const noise = noiseField(seed),
    c = document.createElement('canvas')
  c.width = c.height = 192
  const ctx = c.getContext('2d')!,
    pixels = ctx.createImageData(192, 192)
  for (let i = 0; i < 192 * 192; i++) {
    const x = (i % 192) / 96 - 1,
      y = Math.floor(i / 192) / 96 - 1
    const r = Math.hypot(x, y),
      n = noise(3 * x, 3 * y)
    const t = Math.max(0, 0.82 - r + n * 0.91)
    const b = 110 + t * 130 - y * 70 + n * 90
    pixels.data.set(
      fire
        ? [
            t * 700,
            t * t * 555,
            t ** 4 * 500,
            Math.min(255, t * 1300) * (1 - r ** 4),
          ]
        : [b, b, b, t * 390 * (1 - r * r)],
      i * 4,
    )
  }
  ctx.putImageData(pixels, 0, 0)
  return c
}
export function thumbnail(c: HTMLCanvasElement, i: number) {
  const ctx = c.getContext('2d')!,
    rand = random(i + 19)
  c.width = 440
  c.height = 154
  const glow = ctx.createRadialGradient(326, 114, 0, 326, 100, 153)
  glow.addColorStop(0, '#ff7210')
  glow.addColorStop(0.45, '#79310f')
  glow.addColorStop(1, '#10151b00')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 440, 154)
  const smoke = plume(i + 5, false),
    fire = plume(i + 7, true)
  for (let j = 0; j < 32; j++) {
    ctx.globalAlpha = 0.28
    ctx.drawImage(smoke, 190 + rand() * 190, rand() * 100 - 40, 145, 116)
  }
  ctx.globalAlpha = 1
  for (let j = 0; j < 350; j++) {
    const a = rand() * 3.14,
      r = rand() * 159,
      x = Math.cos(a),
      y = Math.sin(a)
    ctx.strokeStyle = ['#ffb33d', '#ff6f12', '#211812', '#ffe5b0'][j % 4]
    ctx.lineWidth = rand() * 2
    ctx.beginPath()
    ctx.moveTo(329 + x * r, 128 - y * r)
    ctx.lineTo(329 + x * (r + rand() ** 6 * 49), 128 - y * (r + rand() * 5))
    ctx.stroke()
  }
  ctx.globalCompositeOperation = 'screen'
  for (let j = 0; j < 16; j++) {
    const w = 34 + rand() * 47 + i * 19
    const top = i === 2 && j > 6
    ctx.drawImage(
      fire,
      325 - w / 2 + (rand() - 0.5) * (top ? 91 : 112),
      116 - w / 2 - (top ? 68 : rand() * (22 + i * 21)),
      w,
      w,
    )
  }
  ctx.globalCompositeOperation = 'source-over'
  for (let j = 0; j < 700; j++) {
    ctx.fillStyle = rand() < 0.02 ? '#ee5305' : '#111419'
    ctx.fillRect(160 + rand() * 280, 147 - rand() ** 6 * 25, rand() * 10, 25)
  }
}
