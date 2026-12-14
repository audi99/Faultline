import {
  surfaces,
  surfaceFunctions,
  finishSurface,
  removeReflection,
} from './surfaces'
import * as T from 'three'
import { reduceDrawWork } from './variant'
import { frame, type Site } from './structure'
const pose = new T.Object3D()
const scale = new T.Vector3()
const position = new T.Vector3()
const rotation = new T.Quaternion()
const matrix = new T.Matrix4()
const targetRotation = new T.Quaternion()
const targetPosition = new T.Vector3()
const palette = [
  [0xded6be, 0x415567, 0x314e62, 0x42748b],
  [0xb99476, 0x613e36, 0x975640, 0x3e4a56],
  [0x415361, 0x273846, 0x345366, 0x5791a8],
  [0xe3dac6, 0xb1ab9d, 0xd0c4ae, 0x4e6373],
  [0x585a60, 0x383c45, 0x5a5655, 0x596575],
]
const types = ['column', 'beam', 'panel', 'glass', 'slab', 'plant', 'footing']
export const integrity = { value: false }
const material = new T.MeshStandardMaterial({ roughness: 0.72 })
// Local face coordinates keep the mullions and reflection detail on falling pieces.
material.onBeforeCompile = (s) => {
  s.uniforms.integrity = integrity
  Object.assign(s.uniforms, surfaces)
  s.vertexShader =
    'attribute vec4 info; varying float topFace; varying vec4 meta; varying vec2 faceUV; varying vec3 location;\n' +
    s.vertexShader.replace(
      '#include <begin_vertex>',
      `
 #include <begin_vertex>
 topFace=abs(normal.y);meta=info;faceUV=uv;location=(instanceMatrix*vec4(position,1.)).xyz;
 `,
    )
  s.fragmentShader =
    'uniform bool integrity; varying float topFace; varying vec4 meta; varying vec2 faceUV; varying vec3 location;\n' +
    surfaceFunctions +
    s.fragmentShader.replace('#include <color_fragment>', finishSurface)
}
export class Building extends T.InstancedMesh<
  T.BoxGeometry,
  T.MeshStandardMaterial
> {
  // Keep dimensions by stable part ID, without retaining contact/support graphs.
  private sizes: Float32Array
  proxy: T.InstancedMesh
  changed = false
  info: T.InstancedBufferAttribute
  order: Uint32Array
  exterior = 0
  constructor(public site: Site) {
    const parts = frame(site)
    super(new T.BoxGeometry(), material, parts.length)
    this.sizes = new Float32Array(parts.length * 3)
    this.castShadow = this.receiveShadow = true
    const { style, x, z, n, floors } = site
    const values = new Float32Array(parts.length * 4)
    this.info = new T.InstancedBufferAttribute(values, 4)
    this.geometry.setAttribute('info', this.info)
    // Keep the simulation's stable identifiers while packing the shell first.
    this.order = new Uint32Array(parts.length)
    const shell = (i: number) => {
      const p = parts[i]
      return (
        p.level >= floors - 4 ||
        Math.max(Math.abs(p.pos.x - x), Math.abs(p.pos.z - z)) >= n * 2.5 - 0.1
      )
    }
    const ids = parts.map((_, i) => i)
    const outside = ids.filter(shell)
    this.exterior = outside.length
    outside.concat(ids.filter((i) => !shell(i))).forEach((id, i) => {
      this.order[id] = i
      const p = parts[id]
      pose.position.copy(p.pos)
      p.size.toArray(this.sizes, id * 3)
      pose.scale.copy(p.size)
      pose.quaternion.identity()
      if (p.kind === 'column' && style === 0)
        pose.scale.multiply(new T.Vector3(1.16, 1, 1.16))
      pose.updateMatrix()
      const k = types.indexOf(p.kind)
      this.info.setXYZW(
        i,
        k,
        Math.abs(Math.sin(x + z + id * 87.28) * 37) % 1,
        style,
        p.kind === 'column' ? 0.48 : 0,
      )
      this.setMatrixAt(i, pose.matrix)
      this.setColorAt(i, new T.Color(palette[style][k] ?? 0x787a7c))
    })
    const geo = new T.BoxGeometry()
    geo.setAttribute(
      'info',
      new T.InstancedBufferAttribute(
        new Float32Array([7, Math.sin(x), n, floors]),
        4,
      ),
    )
    this.proxy = new T.InstancedMesh(geo, material, 1)
    pose.position.set(x, 2 * floors, z)
    pose.scale.set(n * 5, 4 * floors, n * 5)
    pose.updateMatrix()
    this.proxy.setMatrixAt(0, pose.matrix)
    this.proxy.setColorAt(0, new T.Color(palette[style][3]))
    this.proxy.castShadow = this.proxy.receiveShadow = true
  }
  // Allocate history only for damaged buildings. An eighth float marks
  // initialized poses so a new fragment never flies in from the origin.
  private history?: Float32Array
  private firstDirty = Infinity
  private lastDirty = -1
  updatePart(a: Float32Array, o: number, alpha: number) {
    const id = a[o + 1],
      i = this.order[id]
    if (a[o + 2] < 0) {
      if (!this.changed) removeReflection(this.site)
      this.changed = true
      this.frustumCulled = false
      const history = (this.history ??= new Float32Array(this.order.length * 8))
      const j = id * 8
      if (alpha === 1 || !history[j + 7]) {
        for (let k = 0; k < 7; k++) history[j + k] = a[o + 3 + k]
        history[j + 7] = 1
      }
      position.fromArray(history, j)
      rotation.fromArray(history, j + 3)
      if (alpha < 1) {
        position.lerp(targetPosition.fromArray(a, o + 3), alpha)
        rotation.slerp(targetRotation.fromArray(a, o + 6), alpha)
      }
      scale.fromArray(this.sizes, id * 3)
      if (reduceDrawWork)
        this.setMatrixAt(i, matrix.compose(position, rotation, scale))
      else {
        pose.position.copy(position)
        pose.quaternion.copy(rotation)
        pose.scale.copy(scale)
        pose.updateMatrix()
        this.setMatrixAt(i, pose.matrix)
      }
      this.firstDirty = Math.min(this.firstDirty, i)
      this.lastDirty = Math.max(this.lastDirty, i)
    }
    if (this.info.getW(i) === a[o + 2]) return
    this.info.setW(i, a[o + 2])
    this.info.needsUpdate = true
  }
  lod(camera: T.Camera, range: number) {
    if (this.lastDirty >= 0) {
      const attr = this.instanceMatrix
      if (reduceDrawWork)
        attr.addUpdateRange(
          this.firstDirty * 16,
          (this.lastDirty - this.firstDirty + 1) * 16,
        )
      attr.needsUpdate = true
      this.firstDirty = Infinity
      this.lastDirty = -1
      this.boundingSphere = null
    }
    const { x, z } = this.site
    this.visible =
      this.changed ||
      Math.hypot(camera.position.x - x, camera.position.z - z) < range
    this.proxy.visible = !this.visible
    this.count =
      this.changed ||
      Math.hypot(camera.position.x - x, camera.position.z - z) < 20
        ? this.order.length
        : this.exterior
  }
  destroy() {
    this.dispose()
    this.geometry.dispose()
    this.proxy.dispose()
    this.proxy.geometry.dispose()
  }
}
