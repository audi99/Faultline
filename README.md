# Faultline

An interactive, fictional urban destruction sandbox. Choose a preset, click a building, then watch the remaining structure redistribute loads while loose pieces collide. All dimensions, impulses and material properties use abstract game units.

![Initial district in Chromium](docs/district.png)

## Run locally

Use Node 24, npm and a WebGL 2 browser. The app has no backend, external asset requests or credentials.

```sh
npm ci
npm run dev -- --host 0.0.0.0 --port 5173 --strictPort
```

Open the address printed by Vite. In Codex Cloud use the existing checkout at `/workspace/Faultline`. The tested install command there is `npm ci --cache /tmp/faultline-npm --no-audit --no-fund` because the default cache can be read-only. The server must restart after a new session.

## Controls

| Action | Input |
| --- | --- |
| Apply an effect | Select Pulse, Rupture or Cataclysm, then click the scene |
| Orbit | Drag to rotate, right-drag to pan, wheel to zoom |
| Free fly | Drag to look, WASD to move, Q/E to descend/ascend, Shift to accelerate |
| Pause or resume | Space or playback button |
| Single physics tick | Period or step button, leaves the simulation paused |
| Change speed | 0.1×, 0.5×, 1× or 2× resumes playback |
| Restore the same seed and camera | R or Reset |
| Create another district | Regenerate |
| Inspect load paths | Structural integrity shows stable parts in green, stressed parts toward red and debris in gray |
| Graphics and diagnostics | Gear menu for quality, active collider wireframes, stats and camera shake. Speaker toggles synthesized sound. |

Try a localized hit at a corner in slow motion with structural integrity enabled. Pause and step through the change in load paths. Reset to compare the same spot with a different preset. An effect triggered while paused can detach pieces immediately. Motion resumes on the next tick.

![Rupture paused during the browser test](docs/impact.png)

## Recording debris stutter

Press **P** before triggering an effect. Press it again to save early or wait 30 seconds for the JSON download. For a hardware-verified comparison with Chrome traces on the GTX 1080 Ti / i7-8700K, run `npm run profile:gpu` locally. See the [profiling guide](docs/profiling.md) for prerequisites, scenarios and report fields.

## Reading the simulation counters

The header shows rendered frames per second (FPS). The Simulation panel measures what the worker actually delivers over the same wall-clock interval.

| Counter | Meaning |
| --- | --- |
| Physics ticks | Completed fixed steps per second. Expect about 60 at 1× or 6 at 0.1×. |
| Snapshots | Worker replies per second. A reply can contain several ticks or a zero-tick refresh. |
| Effective speed | Simulated seconds per real second, calculated as delivered ticks/s divided by 60. Compare this with the selected speed. |
| Physics step | Time spent applying effects and stepping the simulation in the latest batch, divided by its step count (minimum one). Excludes pose packing, message transit and drawing. |

At 240 FPS, 60 ticks/s and 30 snapshots/s, the browser draws roughly eight frames between pose deliveries. The worker sends intermediate poses during longer batches. The renderer buffers a short history, blends positions and uses quaternion interpolation for rotation. It uses recent physics and packing times to ease playback down under load. A single expensive draw consumes less of the buffered motion, and sustained slow rendering still advances the clock. It holds the last confirmed pose if the worker runs out of buffered data. Pause and single-step display exact completed states. The debug wireframe shows the latest authoritative colliders and can lead the smoothed meshes slightly.

## Architecture

- **src/structure.ts** builds an ordered graph of footings, columns, beams, slabs, facade panels, glazing and rooftop equipment. Every fourth fixed tick, affected structures propagate simplified vertical loads downward. A column with a missing base can transfer load through neighboring intact beams. Overloaded joints accumulate damage. Failures are applied after a pass, allowing progressive and partial collapse.
- **src/simulation.ts** advances Rapier at 60 Hz. Static cuboid colliders are created when a site is hit or moving debris enters its grid cell. Detached parts gain dynamic bodies with shape-derived mass and inertia. Contact impulses can damage intact pieces. Rubble sleeps in place and subsequent effects can wake it.
- **src/worker.ts** owns the physics world. The renderer sends fixed-step batches with one request in flight and recycles a transferable transform buffer. Sleeping poses are sent once. Debug geometry and intact stress values are requested on demand.
- **src/city.ts**, **src/building.ts** and **src/view.ts** generate a seeded street grid and buildings, pack exterior instances first, substitute distant facade proxies and handle cameras, fog, lighting and shadows. The renderer keeps packed dimensions and stable part IDs, then discards the structural links. Changed buildings keep their individual parts. The worker builds each graph when its site first activates.
- **src/surfaces.ts** approximates glass reflections from neighbouring building heights and adds surface wear, recessed blinds and cracks. A damaged building leaves the reflection map on its first detachment. **src/sky.ts** draws a distant skyline and cloud layer. These are visual approximations.
- **src/presets.ts** sets radius, impulse, damage, lift, particle and smoke counts, ring color, audio gain and shake for each effect. **src/art.ts** generates textures and thumbnails. **src/effects.ts** reuses sprite pools and adjusts spawn counts with FPS and quality.
- **src/playback.ts** keeps sparse worker buffers until their last use and tracks wall-clock counters. **src/timing.ts** shares the fixed step, six-step batch limit and 120 ms backlog cap with the benchmark.
- **src/main.ts** coordinates input, rendering, time controls, worker lifecycle and performance counters. The physics time is worker simulation time per step in the latest packet, excluding drawing and message transfer.

## Verification

| Command | What it checks |
| --- | --- |
| `npm test` | Stable and damaged frames, partial collapse, secondary damage, severed supports, sleeping and waking rubble, interpolation and timing counters |
| `npm run build` | Strict TypeScript checks and production bundling |
| `npm run smoke` | Against the running Vite dev server on 5173, use Chromium to check WebGL errors, time controls, cameras, detonation, collisions, reset, integrity, debug and regeneration |
| `MEASURE=1 npm run smoke` | Also sample eight frames at 1920×1080 High |
| `npm run benchmark` | Time 240 Rapier steps per preset with the same initial seed and impact position |
| `npm run benchmark:cadence` | Against the dev server on 5173, run a real browser worker and compare raw and interpolated instance positions for the same Cataclysm. A 4 ms timer replaces WebGL drawing to isolate worker throughput. |
| `node tests/memory.mjs` | On the target GPU with Chrome, measure first ready time, retained page memory, sampled main heap peak and repeated reset and regeneration times |
| `npm run benchmark:render` | Against a production server on 4173, run 30 seconds each of orbit-mode zoom, Pulse and Cataclysm at 1080p High. Start with `npm run build` then `npm run preview -- --port 4173 --strictPort`. |

Browser checks use Playwright Core with system Chromium. Set `CHROME_PATH` if it is outside `/usr/bin/chromium`. The smoke test writes start.png and fire.png in the system temporary directory. See [development notes](DEVELOPMENT.md) for measured results and the GitHub backlog.

## Known limits

The load model uses simplified support rules and abstract failure thresholds. It does not solve continuous stresses, material fracture or calibrated blast physics. Window panes and structural members detach as whole pieces. Vehicles, trees, lights and road markings are decorative. Distant proxies simplify roof profiles and can change silhouette when activated. The city is finite. Detached bodies accumulate until reset, and the fixed-step backlog is capped so heavy events can slow simulated time. Shadow detail is local. Software WebGL is particularly slow. The Rapier compatibility build embeds WASM in a large worker bundle and Vite reports a size warning.
