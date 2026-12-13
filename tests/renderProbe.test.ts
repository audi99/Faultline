import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebGLRenderer } from 'three'
import { renderCosts, renderProbe } from '../src/renderProbe'

test('GPU queries never overlap, reject disjoint samples and restore renderer hooks', () => {
  let active = false,
    invalid = false
  const gl = {
    getExtension: (name: string) =>
      name.startsWith('EXT_')
        ? { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 }
        : null,
    getParameter: () => invalid,
    createQuery: () => ({}),
    beginQuery: () => {
      assert.equal(active, false)
      active = true
    },
    endQuery: () => {
      assert.equal(active, true)
      active = false
    },
    QUERY_RESULT_AVAILABLE: 3,
    getQueryParameter: (_: unknown, p: number) => (p === 3 ? true : 1500000),
    deleteQuery: () => {},
    bufferData: () => {},
    bufferSubData: (..._args: unknown[]) => {},
  }
  const upload = gl.bufferSubData
  const shadow = () => gl.bufferSubData(1, 0, new Float32Array(48), 4, 16)
  const renderer = {
    shadowMap: { enabled: true, needsUpdate: true, render: shadow },
    getContext: () => gl,
  }
  const probe = renderProbe(renderer as unknown as WebGLRenderer)
  const frames = Array.from({ length: 4 }, renderCosts)
  frames.forEach((frame, i) => {
    probe.start(frame, i)
    renderer.shadowMap.render()
    probe.finish()
    assert.equal(frame.uploadBytes, 64)
    assert.equal(frame.shadowRefresh, 1)
  })
  invalid = true
  const result = probe.stop()
  assert.equal(result.disjoint, 1)
  assert.equal(frames[0].gpuFrameMs, 1.5)
  assert.equal(frames[1].gpuShadowMs, 1.5)
  assert.equal(frames[2].gpuUploadMs, 1.5)
  assert.ok(Number.isNaN(frames[3].gpuFrameMs))
  assert.equal(gl.bufferSubData, upload)
  assert.equal(renderer.shadowMap.render, shadow)
})
