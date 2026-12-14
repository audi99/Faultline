import * as T from 'three'
import { surfaces } from './surfaces'
import type { Site } from './structure'
export function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
export function district(seed: number) {
  const rand = random(seed)
  const sites: Site[] = []
  for (let i = -6; i <= 6; i++)
    for (let j = -6; j <= 6; j++) {
      const near = Math.abs(i) <= 1 && Math.abs(j) <= 1
      const low = (near && i + j >= 1) || (i >= 1 && i <= 2 && j >= 1 && j <= 3)
      if (i === 1 && j === 1) continue
      const n = rand() < 0.43 ? 3 : 4
      const floors = low
        ? 2 + Math.floor(rand() * 2)
        : Math.floor(4 + Math.pow(rand(), 1.48) * (near ? 6 : 19))
      sites.push({
        x: i * 36,
        z: j * 36,
        floors: i === -1 && j === 0 ? 5 : floors,
        n,
        style: floors < 8 ? (rand() < 0.65 ? 1 : 3) : Math.floor(rand() * 5),
      })
      if (i === 0 && j === 0)
        Object.assign(sites.at(-1)!, {
          n: 4,
          floors: seed === 42 ? 14 : 10 + Math.floor(rand() * 8),
          style: seed === 42 ? 0 : Math.floor(rand() * 5),
        })
    }
  return sites
}
function street() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d')!
  const rand = random(373)
  ctx.fillStyle = '#353943'
  ctx.fillRect(0, 0, 1024, 1024)
  ctx.translate(512, 512)
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2)
    ctx.fillStyle = '#a59458'
    ctx.fillRect(-354, 1 - 512, 708, 3)
    ctx.fillStyle = '#d7d5c5'
    for (let j = -3; j <= 3; j++) ctx.fillRect(j * 103, -449, 46, 2)
    for (let j = 0; j < 9; j++) ctx.fillRect(329, j * 25 - 496, 43, 12)
    ctx.fillRect(303, -497, 6, 115)
    ctx.fillRect(-354, -399, 708, 4)
  }
  ctx.fillStyle = '#bebbb0'
  ctx.beginPath()
  ctx.roundRect(-380, -380, 760, 760, 26)
  ctx.fill()
  for (let x = -374; x < 374; x += 44)
    for (let z = -374; z < 374; z += 44) {
      ctx.fillStyle = 'hsl(32,5%,' + (51 + rand() * 9) + '%)'
      ctx.fillRect(x, z, 43, 43)
    }
  for (let i = 0; i < 160000; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#ffffff10' : '#00000020'
    ctx.fillRect(rand() * 1024 - 512, rand() * 1024 - 512, 2, 2)
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.repeat.set(15, 15)
  const mesh = new T.Mesh(
    new T.PlaneGeometry(540, 540),
    new T.MeshStandardMaterial({ map }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = 0.018
  mesh.receiveShadow = true
  return mesh
}
// Leaf clusters share a single material and the original low-poly hulls.
function canopy() {
  const material = new T.MeshStandardMaterial()
  material.onBeforeCompile = (s) => {
    s.uniforms.grain = surfaces.weatherMap
    s.vertexShader =
      'varying vec3 crown;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      crown=position;
    `,
      )
    s.fragmentShader =
      'varying vec3 crown; uniform sampler2D grain;\n' +
      s.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec4 leaf=texture2D(grain,crown.xy*.82+crown.z*vec2(.45,.28));
      diffuseColor.rgb*=.72+.34*crown.y+.68*(leaf.b-.5)+.53*(leaf.a-.5);
    `,
      )
  }
  return material
}
export function streets() {
  const group = new T.Group()
  group.add(street())
  const rand = random(42),
    transform = new T.Object3D()
  const boxes = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.MeshStandardMaterial(),
    16000,
  )
  const leaves = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    canopy(),
    10000,
  )
  boxes.count = leaves.count = 0
  function add(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    mesh: T.InstancedMesh = boxes,
  ) {
    transform.position.set(x, y, z)
    transform.scale.set(w, h, d)
    transform.rotation.y = mesh === leaves ? rand() * 6 : 0
    transform.updateMatrix()
    mesh.setMatrixAt(mesh.count, transform.matrix)
    mesh.setColorAt(mesh.count++, new T.Color(color))
  }
  for (let i = -3; i <= 3; i++)
    for (let j = -3; j <= 3; j++) {
      for (let side = 0; side < 4; side++) {
        const row = side % 2 === 0,
          sign = side < 2 ? 1 : -1
        const place = (
          along: number,
          across: number,
          y: number,
          w: number,
          h: number,
          d: number,
          c: number,
          m?: T.InstancedMesh,
        ) =>
          add(
            i * 36 + (row ? along : across * sign),
            y,
            j * 36 + (row ? across * sign : along),
            row ? w : d,
            h,
            row ? d : w,
            c,
            m,
          )
        for (let t = -9; t <= 9; t += 6) {
          place(t, 12, 1.5, 0.19, 3, 0.19, 0x473d34)
          for (let a = 0; a < 7; a++)
            place(
              t + rand() * 1.55 - 0.77,
              11.65 + rand(),
              3 + rand() * 1.9,
              0.85 + rand() * 0.66,
              1.3,
              1.22,
              [0x576636, 0x829146, 0x465b38, 0x89954d][Math.floor(rand() * 4)],
              leaves,
            )
        }
        place(10, 13, 2.7, 0.11, 5.4, 0.11, 0x333641)
        place(10, 13.6, 5.4, 0.27, 0.12, 1.28, 0x47494a)
        for (let t = -8; t < 9; t += 7)
          if (rand() < 0.58) {
            const c = [0xe5a11a, 0x303847, 0x81433c, 0xdeddd4, 0x5d6b76][
              Math.floor(rand() * 5)
            ]
            place(t, 14.6, 0.53, 4, 0.86, 1.74, c)
            place(t, 14.6, 1.17, 2.57, 0.55, 1.56, 0x273441)
            place(t, 14.6, 1.49, 2.17, 0.11, 1.55, c)
            place(t, 14.6, 1.2, 0.13, 0.54, 1.58, c)
            for (const k of [-1, 1]) {
              place(t + 1.99, 14.6 + 0.59 * k, 0.79, 0.08, 0.17, 0.39, 0xf7ead0)
              place(t - 1.99, 14.6 + 0.59 * k, 0.79, 0.08, 0.15, 0.38, 0xbc3221)
            }
            for (const s of [-1, 1])
              place(t + 1.27 * s, 14.6, 0.32, 0.66, 0.56, 1.81, 0x1c1d22)
          }
      }
    }
  boxes.castShadow = leaves.castShadow = true
  boxes.receiveShadow = leaves.receiveShadow = true
  group.add(boxes, leaves)
  return group
}
