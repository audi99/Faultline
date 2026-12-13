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

## Architecture

- **src/structure.ts** builds an ordered graph of footings, columns, beams, slabs, facade panels, glazing and rooftop equipment. Every fourth fixed tick, affected structures propagate simplified vertical loads downward. A column with a missing base can transfer load through neighboring intact beams. Overloaded joints accumulate damage. Failures are applied after a pass, allowing progressive and partial collapse.
- **src/simulation.ts** advances Rapier at 60 Hz. Static cuboid colliders are created when a site is hit or moving debris enters its grid cell. Detached parts gain dynamic bodies with shape-derived mass and inertia. Contact impulses can damage intact pieces. Rubble sleeps in place and subsequent effects can wake it.
- **src/worker.ts** owns the physics world. The renderer sends fixed-step batches with one request in flight and recycles a transferable transform buffer. Sleeping poses are sent once. Debug geometry and intact stress values are requested on demand.
- **src/city.ts**, **src/building.ts** and **src/view.ts** generate a seeded street grid and buildings, pack exterior instances first, substitute distant facade proxies and handle cameras, fog, lighting and shadows. Changed buildings keep their individual parts.
- **src/presets.ts** sets radius, impulse, damage, lift, particle and smoke counts, ring color, audio gain and shake for each effect. **src/art.ts** generates textures and thumbnails. **src/effects.ts** reuses sprite pools and adjusts spawn counts with FPS and quality.
- **src/main.ts** coordinates input, rendering, time controls, worker lifecycle and performance counters. The physics time is worker simulation time per step, excluding drawing and message transfer.

## Verification

| Command | What it checks |
| --- | --- |
| `npm test` | Stable and damaged frames, partial collapse, secondary damage, severed supports, sleeping and waking rubble |
| `npm run build` | Strict TypeScript checks and production bundling |
| `npm run smoke` | Against the running Vite dev server on 5173, use Chromium to check WebGL errors, time controls, cameras, detonation, collisions, reset, integrity, debug and regeneration |
| `MEASURE=1 npm run smoke` | Also sample eight frames at 1920×1080 High |
| `npm run benchmark` | Time 240 Rapier steps per preset with the same initial seed and impact position |

Browser checks use Playwright Core with system Chromium. Set `CHROME_PATH` if it is outside `/usr/bin/chromium`. Screenshots are written to `/tmp/start.png` and `/tmp/fire.png`. See [development notes](DEVELOPMENT.md) for measured results and the GitHub backlog.

## Known limits

The load model uses simplified support rules and abstract failure thresholds. It does not solve continuous stresses, material fracture or calibrated blast physics. Window panes and structural members detach as whole pieces. Vehicles, trees, lights and road markings are decorative. Distant proxies simplify roof profiles and can change silhouette when activated. The city is finite. Detached bodies accumulate until reset, and the fixed-step backlog is capped so heavy events can slow simulated time. Shadow detail is local. Software WebGL is particularly slow. The Rapier compatibility build embeds WASM in a large worker bundle and Vite reports a size warning.
