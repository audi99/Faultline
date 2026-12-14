# Reproducing intermittent debris stalls

The acceptance check for [#2](https://github.com/audi99/Faultline/issues/2) and [#5](https://github.com/audi99/Faultline/issues/5) is smooth individual falling pieces during heavy events on the GTX 1080 Ti / i7-8700K. Keep both open until the owner confirms the result.

## Target PC

Use a **local** terminal in the PR #6 checkout. Install Node 24 and Chrome or Edge. Enable browser hardware acceleration and make sure the NVIDIA driver provides `nvidia-smi` on PATH. Set `CHROME_PATH` to a Chromium executable if needed. Close competing GPU workloads and leave the automated window visible and focused.

```powershell
git switch feature/2-debris-interpolation
git pull --ff-only
npm ci
npm run profile:gpu
```

The command checks the CPU and driver, builds an isolated profile bundle, starts a loopback preview and opens a visible browser. It checks the renderer string of the app's actual WebGL 2 context and Chromium hardware status on every run. It aborts on a missing or mismatched device, including software fallback. A driver listing alone cannot verify the active renderer.

Each case uses a fresh page, seed 42, High, a 1920×1080 drawing buffer, 1× speed, disabled shake and over 120 ticks of warmup. Watch the upper facade and individual rotating pieces after the center hit. Keep your hands off the controls during the seven automated 30-second captures. Repeat the command to distinguish a stable effect from run-to-run noise.

| Stage | Cumulative policy |
| --- | --- |
| baseline | Earlier PR #6 clock, whole-batch poses, per-sample shadows and full matrix uploads |
| clock | Bounded playback rate, wall-clock presentation delta and smoothed buffer correction |
| packets | Send confirmed poses every two steps or at batch completion |
| render | Compose matrices directly, mark dirty ranges and schedule dynamic shadow updates up to 30 Hz |
| adaptive | Estimate worker capacity, protect buffered motion on slow frames and prepare effect shaders and textures at startup |

Run `npm run profile:gpu -- --compare` for just the render and adaptive Cataclysm pair or `npm run profile:gpu -- --current` for all three adaptive scenarios. Use `npm run profile:gpu -- --collapse` for a single adaptive Cataclysm run. Captures with unexpected impacts fail validation and are excluded from comparison.json. The render stage is the policy shipped at b28b8cd. The baseline stage predates that policy. Use the same conditions for comparisons. Check the first impact separately from sustained collapse. A shader warmup moves work to startup, outside the timed interval.

All stages share the recorder, buffer recycling and current worker serialization. The baseline recreates the earlier presentation policies. Each stage runs Cataclysm at the same screen point. The final stage also runs Pulse and an idle orbit. The simulation still makes one request at a time and runs up to six unchanged 1/60 s steps per request.

## Capturing a specific hitch

In the normal app, press **P** before clicking or use **Settings → Record 30 s**. Press **P** again to save early. Reset ends the recording. The browser downloads a JSON report. A 20,000-frame safety limit bounds memory. This manual mode works independently of the target-specific runner. Only the automated command adds Chrome traces, GC events and operating-system CPU samples.

## Reading captures

Automated runs write to a timestamped folder under `profiles/`. It is git-ignored. Files stay local. Review traces for machine-specific information before sharing. Start with `comparison.json`, then examine the scenario JSON and the corresponding `.trace.json.gz` in Chrome DevTools Performance.

- `frames` and `packets` share milliseconds from the recording start. Each summary includes sample count, median, p95, p99 and maximum. An unavailable metric has zero samples and null percentiles.
- `arrivalMs` is the time between delivered packets. `rttMs` runs from request submission to its final reply. `batch` counts requested steps and `span` counts steps in each packet. `stepMs` excludes pose packing. `packMs` measures serialization before posting. The pending time cap is 120 ms.
- `depth` counts queued pose packets. `bufferTicks` is confirmed tick minus presentation cursor. `atLimit` includes frames that reach the newest pose. `waiting` counts unpaused frames with no cursor advance at that limit. `waits` gives consecutive stalls. Inspect `rate` and `rateChange` on recovery.
- `motion.objects` samples up to 32 detached parts across the first packets. IDs refer to the building and structural part. Measurements use world-space instance poses, independent of camera motion and visibility. A hold requires less than 0.00001 units of translation and 0.001° rotation per frame, bracketed by movement. Initial rest, trailing sleep and pauses are excluded. Holds can still be physical rest or contacts. Compare each freeze's `waitingMs` and `sourceChanges` with worker and playback records. The latter counts materially changed source poses whose ticks were crossed during the freeze. Check the indexed largest steps, displacement variations, angular turns and angular-velocity vector jumps. Review the actual motion before classifying a discontinuity as a defect.
- `poseMs`, `packetCpuMs`, `drawCpuMs`, `uploadCpuMs` and `shadowCpuMs` measure CPU wall time. Nested scopes overlap. `mainMs` covers the animation callback through sampling. `uploadBytes` counts WebGL buffer submissions. Asynchronous disjoint timer queries rotate between the whole draw, shadow pass and buffer commands. GPU values can be unavailable, disjoint or unresolved. Do not substitute CPU time for missing GPU measurements.
- `cpu` samples system utilization and browser process CPU seconds per elapsed second (equivalent busy cores). `gc` uses trace timestamps relative to the browser mark, with thread names where available. Compare the frame timeline and the trace before attributing a stall to GC. Heap size alone does not identify GC.

Capture overhead, Chrome's refresh cap, worker scheduling and presentation delay affect comparisons. Watch for a slow worker, motion stalled despite available packets, main-thread pauses and GPU stalls separately. Record the actual GPU, driver, browser, scenario and observed artifact with any conclusions.

## District memory

Run `node tests/memory.mjs` with system Chrome on the same target GPU. The script starts an isolated profile build in headless Chrome with WebGL acceleration and uses the first completed worker tick as a proxy for readiness. The first measurement includes navigation and startup. Button timings run from click dispatch to a fresh completed tick. Four resets rebuild seed 42 and four regenerations visit seeds 43–46.

The page estimate uses Chrome's measureUserAgentSpecificMemory after collection and includes workers. The 25 ms samples of the main isolate sum used heap and backing storage. Report their maximum separately from the retained page estimate. Sampling can miss brief spikes and does not represent total process memory or VRAM. Compare on the same Chrome version. The browser flags request eager measurements for this test only.
