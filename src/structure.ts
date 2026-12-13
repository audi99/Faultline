import { Vector3 as V } from 'three'

export type Kind =
  'footing' | 'column' | 'beam' | 'slab' | 'panel' | 'glass' | 'plant'
export type Site = {
  x: number
  z: number
  n: number
  floors: number
  style: number
}
export const bay = 5,
  height = 4
export class Part {
  broken = false
  damage = 0
  stress = 0
  load = 0
  // A bridge transfers axial load through two intact beam joints.
  bridges: { joint: Part; pier: Part }[] = []
  constructor(
    public kind: Kind,
    public pos: V,
    public size: V,
    public supports: Part[],
    public level: number,
  ) {}
}
export function frame({ x, z, n, floors, style }: Site) {
  const parts: Part[] = []
  let below: Part[][] = []
  const setback =
    n === 4 && floors >= 10 && style !== 2
      ? floors - (style === 0 ? 1 : 3)
      : Infinity
  for (let k = -1; k < floors; k++) {
    const shift = Number(k === setback)
    if (shift) n -= 2
    const half = (n * bay) / 2
    const add = (
      type: Kind,
      i: number,
      j: number,
      y: number,
      w: number,
      h: number,
      d: number,
      s: Part[],
    ) => {
      const p = new Part(
        type,
        new V(x + i * bay - half, k * height + y, z + j * bay - half),
        new V(w, h, d),
        s,
        k,
      )
      parts.push(p)
      return p
    }
    const grid = (fn: (i: number, j: number) => Part) =>
      Array.from({ length: n + 1 }, (_, i) =>
        Array.from({ length: n + 1 }, (_, j) => fn(i, j)),
      )
    if (k === -1) {
      below = grid((i, j) => add('footing', i, j, 3.7, 1, 0.6, 1, []))
      continue
    }
    const columns = grid((i, j) =>
      add('column', i, j, 1.99, 0.56, 3.98, 0.56, [
        below[i + shift][j + shift],
      ]),
    )
    const edges: Part[][][] = [[], []]
    for (let axis = 0; axis < 2; axis++)
      for (let a = 0; a < n; a++) {
        edges[axis][a] = []
        for (let b = 0; b <= n; b++) {
          const first = axis ? columns[b][a] : columns[a][b],
            last = axis ? columns[b][a + 1] : columns[a + 1][b]
          const span = (
            type: Kind,
            y: number,
            h: number,
            t: number,
            s: Part[],
          ) =>
            add(
              type,
              axis ? b : a + 0.5,
              axis ? a + 0.5 : b,
              y,
              axis ? t : 4.41,
              h,
              axis ? 4.41 : t,
              s,
            )
          const beam = (edges[axis][a][b] = span('beam', 3.68, 0.6, 0.51, [
            first,
            last,
          ]))
          first.bridges.push({ joint: beam, pier: last })
          last.bridges.push({ joint: beam, pier: first })
          if (b === 0 || b === n) {
            const panel = span('panel', 0.42, 0.8, 0.38, [beam])
            span('glass', 2.09, 2.48, 0.18, [panel, beam])
          }
        }
      }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const slab = add('slab', i + 0.5, j + 0.5, 3.85, 4.44, 0.28, 4.44, [
          edges[0][i][j],
          edges[0][i][j + 1],
          edges[1][j][i],
          edges[1][j][i + 1],
        ])
        if (k === floors - 1) {
          if (i === Math.floor(n / 2) && j === i) {
            const plant = add('plant', i + 0.5, j + 0.5, 5.05, 4.3, 2.1, 4.3, [
              slab,
            ])
            if (floors > 11) {
              const mast = add(
                'plant',
                i + 0.5,
                j + 0.5,
                8.4,
                0.32,
                4.6,
                0.32,
                [plant],
              )
              add('plant', i + 0.5, j + 0.5, 12.3, 0.12, 3.2, 0.12, [mast])
            }
          } else if ((i + j) % 3 === 0)
            add('plant', i + 0.5, j + 0.5, 4.54, 3.3, 1.08, 2.1, [slab])
          if (i === 0 || i === n - 1)
            add(
              'panel',
              i + (i ? 0.96 : 0.04),
              j + 0.5,
              4.32,
              0.23,
              0.62,
              4.56,
              [slab],
            )
          if (j === 0 || j === n - 1)
            add(
              'panel',
              i + 0.5,
              j + (j ? 0.96 : 0.04),
              4.32,
              4.56,
              0.62,
              0.23,
              [slab],
            )
        }
      }
    below = columns
  }
  return parts
}

// Evaluate top down. Failure is applied after the pass so the next layer
// sees the changed load path on the following structural tick.
export function redistribute(parts: Part[], floors: number) {
  const failed: Part[] = []
  for (const p of parts) p.load = 0
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]
    if (p.broken || p.kind === 'footing') continue
    let links = 0
    for (const s of p.supports) if (!s.broken) links++
    let ratio = 0
    if (p.kind === 'column') {
      p.load += 1
      const base = p.supports[0]
      if (links) base.load += p.load
      else {
        const alternate = base.bridges.filter(
          (b) => !b.joint.broken && !b.pier.broken,
        )
        for (const b of alternate) {
          b.pier.load += p.load / alternate.length
          b.joint.load += p.load / alternate.length
        }
        ratio =
          alternate.length >= 2
            ? p.load / (alternate.length * floors * 0.32)
            : 3
      }
      ratio = Math.max(ratio, p.load / (1.92 * (floors - p.level) + 0.5))
    } else if (p.kind === 'beam') {
      ratio = links ? (2 - links) * 0.62 + p.load / (floors * 0.62) : 3
    } else if (links < (p.kind === 'slab' || p.kind === 'glass' ? 2 : 1))
      ratio = 3
    else ratio = 1 - links / p.supports.length
    p.stress = ratio / (1 - Math.min(0.96, p.damage))
    if (p.stress > 1) p.damage += Math.min(0.55, (p.stress - 1) * 0.18)
    if (p.damage >= 1) failed.push(p)
  }
  return failed
}
