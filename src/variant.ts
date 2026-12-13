// Only the dedicated profiling build can select older presentation policies.
// These switches never enter the physics integrator.
const variant =
  import.meta.env?.MODE === 'profile'
    ? new URLSearchParams(location.search).get('stage')
    : null
export const stage = variant ?? 'render'
export const boundedClock = stage !== 'baseline'
export const partialPackets = boundedClock && stage !== 'clock'
export const reduceDrawWork = stage === 'render'
