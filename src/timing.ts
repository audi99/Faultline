// Shared by the worker, renderer and diagnostic counters.
export const hz = 60
export const dt = 1 / hz

// Keep one worker batch in flight. Bound catch-up after a stall.
export const pendingTime = (acc: number, elapsed: number, speed: number) =>
  Math.min(0.12, acc + Math.min(0.1, elapsed) * speed)
export const batchSize = (acc: number) => Math.min(6, Math.floor(acc * hz))
