import { horizon, sky, sunlight } from './sky'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
export class View {
  renderer = new T.WebGLRenderer({ antialias: true })
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(43, 1, 0.35, 1200)
  controls = new OrbitControls(this.camera, this.renderer.domElement)
  keys = new Set<string>()
  flying = false
  sun = new T.DirectionalLight(0xffdfb7, 4.8)
  constructor(hit: (r: T.Raycaster) => void) {
    const { renderer, scene, controls, sun, camera } = this
    document.body.append(renderer.domElement)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.type = T.PCFShadowMap
    scene.add(sky())
    scene.fog = new T.Fog(horizon, 80, 385)
    sun.position.copy(sunlight)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, {
      left: -80,
      right: 80,
      top: 80,
      bottom: -80,
      near: 0.5,
      far: 260,
    })
    sun.shadow.normalBias = 0.038
    sun.shadow.radius = 1.65
    scene.add(sun, new T.HemisphereLight(0xc3dcff, 0x91857c, 1.14))
    const ground = new T.Mesh(
      new T.PlaneGeometry(1600, 1600),
      new T.MeshStandardMaterial({ color: 0x555964 }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    scene.add(ground)
    const resize = () => {
      renderer.setSize(innerWidth, innerHeight)
      camera.aspect = innerWidth / innerHeight
      camera.updateProjectionMatrix()
    }
    resize()
    window.addEventListener('resize', resize)
    controls.maxPolarAngle = Math.PI * 0.49
    controls.maxDistance = 280
    controls.minDistance = 3
    this.home()
    window.addEventListener('keydown', (e) => this.keys.add(e.code))
    window.addEventListener('keyup', (e) => this.keys.delete(e.code))
    window.addEventListener('blur', () => this.keys.clear())
    let start = new T.Vector2(),
      travel = 0
    const canvas = renderer.domElement
    canvas.addEventListener('pointerdown', (e) => {
      travel = 0
      start.set(e.clientX, e.clientY)
      canvas.setPointerCapture(e.pointerId)
    })
    canvas.addEventListener('pointermove', (e) => {
      if (!e.buttons) return
      travel = Math.max(
        travel,
        start.distanceTo(new T.Vector2(e.clientX, e.clientY)),
      )
      if (this.flying) {
        camera.rotation.order = 'YXZ'
        camera.rotation.y -= e.movementX * 0.004
        camera.rotation.x = T.MathUtils.clamp(
          camera.rotation.x - e.movementY * 0.004,
          -1.54,
          1.54,
        )
      }
    })
    canvas.addEventListener('pointerup', (e) => {
      if (travel > 4 || e.button !== 0) return
      const ray = new T.Raycaster()
      ray.setFromCamera(
        new T.Vector2(
          (e.clientX / innerWidth) * 2 - 1,
          1 - (e.clientY / innerHeight) * 2,
        ),
        camera,
      )
      hit(ray)
    })
  }
  home() {
    this.sun.target.position.set(0, 0, 0)
    this.sun.target.updateMatrixWorld()
    this.sun.position.copy(sunlight)
    this.controls.reset()
    this.camera.position.set(53, 60, 91)
    this.controls.target.set(0, 29, 0)
    this.controls.update()
  }
  fly(enabled: boolean) {
    this.flying = enabled
    this.controls.enabled = !enabled
    if (!enabled)
      this.controls.target.copy(
        this.camera
          .getWorldDirection(new T.Vector3())
          .multiplyScalar(30)
          .add(this.camera.position),
      )
  }
  move(dt: number) {
    if (!this.flying) this.controls.update()
    const { x, z } = this.camera.position
    if (
      Math.hypot(
        x - this.sun.target.position.x,
        z - this.sun.target.position.z,
      ) > 132
    ) {
      this.sun.target.position.set(x, 0, z)
      this.sun.target.updateMatrixWorld()
      this.sun.position.copy(sunlight).add(this.sun.target.position)
      this.renderer.shadowMap.needsUpdate = true
    }
    if (!this.flying) return
    const axis = (a: string, b: string) =>
      Number(this.keys.has('Key' + a)) - Number(this.keys.has('Key' + b))
    const d = dt * (this.keys.has('ShiftLeft') ? 60 : 20)
    this.camera.translateX(axis('D', 'A') * d)
    this.camera.translateZ(axis('S', 'W') * d)
    this.camera.position.y = Math.max(
      0.6,
      this.camera.position.y + axis('E', 'Q') * d,
    )
  }
}
