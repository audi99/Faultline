# Development status

Use [GitHub issues](https://github.com/audi99/Faultline/issues) and [pull requests](https://github.com/audi99/Faultline/pulls) for current status. Start each session with [AGENTS.md](AGENTS.md) and [README.md](README.md). Check recent commits and local changes before selecting work.

## Playable sandbox milestone · 2026-12-13

The first implementation is on `feature/1-urban-sandbox` for [#1](https://github.com/audi99/Faultline/issues/1). The repository began empty, so main initially contains only the review base. Keep the feature branch until the user approves merging.

1. Tested the single-building prototype in Rapier and Chromium before introducing city generation. Tightened the partial-collapse regression test after a localized impact initially propagated too far.
2. Added presets, timed load redistribution, secondary contact damage, a physics worker and fixed-step playback.
3. Added the seeded city, street props, per-building instancing and facade proxies. The default seed generates 168 structural buildings with 178,188 components.
4. Added particle pools, synthesized audio, camera feedback, shadows and diagnostics. Inspected Chromium screenshots, corrected unstable shader comparisons and separated roof shading from facade detail.

## Validation record

A clean install with Node 24.22.3 and npm 11.19.1 passed the production build and three physics tests. The corner test detached 35 parts immediately and 141 after 180 steps. Headless Chromium 156 passed the interaction suite including a one-tick advance, orbit drag without detonation, debris impacts, flight, reset, integrity, debug and regeneration. No page or shader errors were observed. Screenshots are in docs/.

One cloud CPU benchmark run used 240 steps per effect at seed 42. Timing varies with the host. These are step timings and exclude rendering, worker messaging and initial detonation.

| Preset | Detached initially | After 4 simulated seconds | Mean ms | p95 ms |
| --- | ---: | ---: | ---: | ---: |
| Pulse | 13 | 21 | 2.19 | 3.01 |
| Rupture | 93 | 808 | 4.11 | 7.64 |
| Cataclysm | 628 | 1,555 | 13.38 | 18.71 |

The eight-frame 1080p High probe measured 0.94 FPS, 84 draw calls and 296,716 triangles on cloud software WebGL. NVIDIA GTX 1080 Ti and i7-8700K performance is unverified. The 60 FPS target remains open.

## Debris presentation · 2026-12-13

[Issue #2](https://github.com/audi99/Faultline/issues/2) records the performance investigation. The user reported approximately 240 FPS on a GTX 1080 Ti and i7-8700K while debris visibly jumped. [Issue #5](https://github.com/audi99/Faultline/issues/5) tracks the presentation fix on `feature/2-debris-interpolation`, based on the unmerged sandbox branch.

Previously, each worker response updated the instances once, even when it contained six fixed steps. The renderer now plays confirmed poses on a fractional tick clock. It varies presentation speed slightly to keep approximately one delivery buffered. If a response is late, the clock stops at the last confirmed pose. This introduces a small presentation delay. The worker still runs the original fixed-step simulation.

Three Chromium worker probes sampled the central building at 246–250 Hz without drawing. During Cataclysm the worker delivered 28.2–33.1 snapshots/s for 52.9–55.8 ticks/s and 0.88–0.93× effective speed. The 120 ms pending-time cap was reached. Across the same packets, 86.0–87.9% of raw samples had no position change anywhere on the target building, compared with 0.6–3.7% after interpolation. Run `npm run benchmark:cadence` for this comparison. The sample rate measures the probe timer, not graphics throughput.

The build, seven tests, browser interaction suite and both benchmark modes passed. At tick 240, all three presets matched the original detached totals and secondary failure counts. The [full report](https://github.com/audi99/Faultline/issues/2#issuecomment-7681125646) includes 30-second 1080p software-rendered scenarios. Target PC worker and GPU timing remains open.

## Hardware confirmation pending · PR #6

The owner reproduced residual stutter after the initial interpolation change. The old clock could jump to a newer lower bound independent of the frame duration. The candidate limits the advance, smooths clock adjustments and sends intermediate worker poses. It also coalesces matrix updates and limits shadow refreshes during motion. These changes preserve the structural and Rapier integration rules. They add buffering latency and may increase worker message volume.

The [target profiling procedure](docs/profiling.md) compares those policies incrementally. The current cloud executor fails its hardware preflight. No GTX 1080 Ti timing or bottleneck conclusion has been established. Recheck GitHub and run `npm run profile:gpu` from the local PR branch before further tuning. Inspect per-object movement and trace correlations and update [#2](https://github.com/audi99/Faultline/issues/2) and [PR #6](https://github.com/audi99/Faultline/pull/6). Keep #2 and #5 open pending visually smooth motion confirmed by the owner.

## Next work

Prioritize [#2](https://github.com/audi99/Faultline/issues/2) for hardware profiling and frame pacing when that machine is available. [#3](https://github.com/audi99/Faultline/issues/3) covers redundant graph allocation and is actionable on the cloud machine. Keep acceptance criteria and new measurements on the corresponding issues.
