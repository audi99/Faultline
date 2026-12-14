import type { WebGLRenderer } from 'three'

export function renderCosts() {
  return {
    uploadCalls: 0,
    uploadBytes: 0,
    uploadCpuMs: 0,
    shadowRefresh: 0,
    shadowCpuMs: 0,
    gpuFrameMs: NaN,
    gpuShadowMs: NaN,
    gpuUploadMs: NaN,
  }
}
type Costs = ReturnType<typeof renderCosts>
type Metric = 'gpuFrameMs' | 'gpuShadowMs' | 'gpuUploadMs'

// CPU submission times can include driver waits. Query non-overlapping GPU
// scopes on alternating frames and poll later, without gl.finish/readPixels.
export function renderProbe(renderer: WebGLRenderer) {
  const gl = renderer.getContext() as WebGL2RenderingContext
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  const device = debug
    ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
    : gl.getParameter(gl.RENDERER)
  const pending: { query: WebGLQuery; frame: Costs; key: Metric }[] = []
  let frame = renderCosts(),
    mode = 0,
    active = false,
    disjoint = 0
  function begin(key: Metric) {
    if (!ext || active || pending.length >= 96) return false
    const query = gl.createQuery()
    if (!query) return false
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query)
    pending.push({ query, frame, key })
    return (active = true)
  }
  function end() {
    gl.endQuery(ext.TIME_ELAPSED_EXT)
    active = false
  }
  function poll() {
    if (!ext) return
    const invalid = gl.getParameter(ext.GPU_DISJOINT_EXT)
    if (invalid) disjoint++
    while (pending.length) {
      const { query, frame: f, key } = pending[0]
      if (!invalid && !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE))
        break
      if (!invalid)
        f[key] =
          (f[key] || 0) + gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6
      gl.deleteQuery(query)
      pending.shift()
    }
  }
  const shadow = renderer.shadowMap,
    renderShadow = shadow.render
  shadow.render = function (...args) {
    if (!shadow.enabled || (!shadow.autoUpdate && !shadow.needsUpdate))
      return renderShadow.apply(shadow, args)
    frame.shadowRefresh++
    const measure = mode === 1 && begin('gpuShadowMs')
    const start = performance.now()
    try {
      return renderShadow.apply(shadow, args)
    } finally {
      frame.shadowCpuMs += performance.now() - start
      if (measure) end()
    }
  }
  const restores: (() => void)[] = []
  for (const method of ['bufferSubData', 'bufferData'] as const) {
    const original = gl[method]
    restores.push(() => {
      gl[method] = original as typeof gl.bufferData & typeof gl.bufferSubData
    })
    const wrapper = (...args: unknown[]) => {
      const i = method === 'bufferData' ? 1 : 2
      const input = args[i] as number | ArrayBufferView | null
      const count = Number(args[4])
      const bytes =
        typeof input === 'number'
          ? input
          : count && input && 'BYTES_PER_ELEMENT' in input
            ? count * Number(input.BYTES_PER_ELEMENT)
            : (input?.byteLength ?? 0)
      frame.uploadCalls++
      frame.uploadBytes += bytes
      const measure = mode === 2 && begin('gpuUploadMs')
      const start = performance.now()
      try {
        Reflect.apply(original, gl, args)
      } finally {
        frame.uploadCpuMs += performance.now() - start
        if (measure) end()
      }
    }
    gl[method] = wrapper
  }
  return {
    start(costs: Costs, index: number) {
      poll()
      frame = costs
      mode = index % 3
      if (mode === 0) begin('gpuFrameMs')
    },
    finish() {
      if (active) end()
    },
    stop() {
      shadow.render = renderShadow
      restores.forEach((restore) => restore())
      poll()
      const unresolved = pending.length
      for (const { query } of pending) gl.deleteQuery(query)
      return { device, gpuTimerAvailable: !!ext, disjoint, unresolved }
    },
  }
}
