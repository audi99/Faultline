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

## Target PC measurements · 2026-12-13 · PR #6

Windows, i7-8700K, GTX 1080 Ti (566.03), Chrome 158.0.8127.108, Node 26.15.0. The app reported NVIDIA ANGLE D3D11 and Chromium reported accelerated WebGL. Each [profile](docs/profiling.md) used seed 42, 1920×1080 High, 1×, shake off, more than 120 warmup ticks and 30 seconds with tracing. GPU times come from disjoint timer queries. Local traces stay under profiles/.

| Scenario and policy | FPS | Frame median / p95 ms | GPU p95 ms | Speed | Peak active | Total wait ms | Object holds overlapping waits / all |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Cataclysm, earlier baseline | 236.8 | 4.17 / 4.28 | 4.14 | 0.883× | 1474 | 2159.9 | 960 / 1156 |
| Cataclysm, b28b8cd initial | 238.5 | 4.17 / 4.26 | 4.00 | 0.944× | 1502 | 30.9 | 0 / 354 |
| Cataclysm, paired b28b8cd policy | 237.0 | 4.17 / 4.28 | 5.06 | 0.875× | 1474 | 404.2 | 432 / 729 |
| Cataclysm, paired adaptive | 238.4 | 4.17 / 4.31 | 4.96 | 0.871× | 1501 | 0 | 0 / 497 |
| Cataclysm, adaptive repeat | 237.5 | 4.17 / 4.30 | 5.18 | 0.850× | 1502 | 25.6 | 0 / 560 |
| Pulse, adaptive | 239.2 | 4.17 / 4.26 | 5.15 | 1.000× | 24 | 0.0 | 0 / 142 |
| Orbit, adaptive | 239.5 | 4.17 / 4.32 | 4.96 | 1.000× | 0 | 0.0 | 0 / 0 |

**Where time went.** The paired control spent 3.71 s at the 120 ms backlog cap. The longest 188.4 ms delivery interval included 185.0 ms of physics and 1.9 ms packing. Worker step p95 was 26.85 ms against 16.67 ms available. Main callback p95 was 2.87 ms. No worker GC overlapped the 16 waits and one main GC of 1.44 ms touched a wait. Individual GPU spikes and first-use setup matter at impact. The earlier trace showed a 48 ms animation callback overlapping a 78 ms worker message. Sustained stalls came from consuming confirmed poses faster than physics could produce them. Even the updated clock cannot restore real-time simulation throughput.

**Changes and tradeoffs.** The clock estimates capacity from worker step and packing cost, slows sooner as the reserve falls, and limits consumption on an isolated long draw. It follows sustained low refresh rates. Effect material compilation and texture initialization move to startup. First callback time in the pair fell from 77.8 to 25.0 ms (23.5 ms on repeat). Mean confirmed lead rose from 4.23 to 5.01 ticks in the pair. This adds presentation delay. The median across 32 pieces of each piece's p95 frame-to-frame speed change fell from 0.22 to 0.16 world units/s. Different hit ticks, contact histories and machine load limit comparisons.

To isolate pacing, replayed both clocks from the first frame at or after 1 s with identical cursor, confirmed tick, rate, 240 Hz initial frame estimate and recorded delivery times, step costs and draw deltas. On the paired control stream, waits fell from 78 frames (331.5 ms) to one (3.8 ms). On the paired adaptive stream they fell from 18 frames (75.7 ms) to zero. The initial b28b8cd stream already had no waits in this interval. This replay tests timing only. In live runs the earlier adaptive prototype still waited 73.1 ms at impact, prompting the warmup and reserve changes.

**Verification.** The production build, 15 tests and browser interaction suite passed. The sandbox needed a local username fallback for tsx and a writable screenshot path for the browser test. Vite still warns about bundle size. The seed-42 240-step benchmark retained Pulse, Rupture and Cataclysm detached totals of 21, 808 and 1555 and secondary counts of 1, 124 and 281. No worker, solver, contact or structural rules changed.

## Follow-up after the first hardware pass

Keep [#2](https://github.com/audi99/Faultline/issues/2) and [#5](https://github.com/audi99/Faultline/issues/5) open pending owner review of individual falling and rotating pieces. The repeat's only wait occurred in the first second. Holds outside starvation can include contacts and sub-threshold motion. In the paired adaptive capture, 259 of 497 holds crossed a changed source sample. Measure source displacement magnitude and screen visibility during a reported hitch before assigning those holds to a renderer defect. The physics worker still falls behind during heavy collapse. [#3](https://github.com/audi99/Faultline/issues/3) tracks redundant graph allocation.

## District memory and rendering · 2026-12-13 · #3

On the same GTX 1080 Ti and i7-8700K, ran `node tests/memory.mjs` in hardware-accelerated Chrome. The renderer now retains stable IDs and three floats per part for sizes instead of a graph of structural links. The worker builds a frame on first activation, preserving site order and collision rules. This shifts some work to first contact. The renderer still constructs one temporary frame at a time.

| Seed 42 and repeated rebuilds | Before allocation change | After | Final repeat |
| --- | ---: | ---: | ---: |
| Initial retained page including worker (MiB) | 198.71 | 114.42 | 114.38 |
| Initial retained main isolate (MiB) | 69.59 | 28.51 | 28.49 |
| Sampled main isolate peak across rebuilds (MiB) | 324.11 | 120.21 | 124.29 |
| First ready tick from navigation (ms) | 2516 | 2484 | 2690 |
| Four same-seed resets (ms) | 507, 504, 517, 469 | 362, 395, 446, 420 | 400, 434, 428, 441 |
| Four regenerations, seeds 43–46 (ms) | 472, 474, 537, 458 | 433, 603, 864, 455 | 412, 400, 471, 437 |

The initial comparison used the same in-progress visuals. The final repeat also includes foliage, skyline and surface changes. Retained page memory dropped about 42%. Startup and regeneration varied. See [measurement scope](docs/profiling.md#district-memory). A new test moves debris into a previously inactive cell and checks that the site activates once and remains hittable. The Chrome interaction check verifies intact and detached integrity data on the original seed after reset. It waits for motion after resuming so contacts alone cannot end the recording. Two passes, 16 automated tests and the build passed. The 240-step detached, contact and secondary counts matched the previous run for all three presets.

The district now uses view-dependent glass, procedural weathering, cracks on detached glazing, a cloud layer and a distant skyline. Reflections trace up to four neighbouring blocks, omit damaged sites and approximate roofs. Interiors and cracks are shading details. Whole components retain their original collision shapes. Dust has a dedicated reserve for secondary contacts and advances with displayed ticks.

The owner reported drastically improved stutter after d383ad3. A fresh 30 s 1080p High Cataclysm on this revision reached 238.2 FPS, 4.31 ms p95 frame interval, 4.03 ms p95 GPU time and 0.970× simulation speed. One 17.8 ms wait occurred in the first second. None of 280 recorded holds overlapped starvation. This is one run, with different workload timing. It does not establish a throughput gain. The profiler now rejects unexpected impacts after a run with extra clicks was excluded. Keep #2 and #5 open for explicit owner confirmation.
