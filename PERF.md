# RUBBLEKIN remesh performance

Voxel chunks remesh on a budget: dirty chunks queue, one visual mesh and then one collider rebuild run per tick, nearest and on-screen chunks first. A carve hides the dirty chunks immediately so the hole shows before the mesh catches up.

## Method

- **Native:** Talos editor Play on the native 0.9.1 engine. Average FPS is `/profile/frames` over wall time. Worst frame ms is the largest `cost_ms`. The installed Windows export uses the release engine (`serve: false`), so the exported `.exe` has no query API. Editor Play `drawn_frame_ms` stays 0.
- **Web:** `dist/web` served at `http://127.0.0.1:8766` with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, opened in Chrome. Average FPS and worst frame ms come from `player.frames_presented()` intervals. Remesh time comes from the HUD.
- Scenarios: idle after the sphere is Ready, then 1 / 5 / 10 simultaneous explosions, each from a fresh Play or page load.
- Goal: worst frame under 33 ms at 10 explosions.

## Native (editor Play)

| Scenario | Before avg FPS | Before worst ms | After avg FPS | After worst ms |
| --- | ---: | ---: | ---: | ---: |
| Idle | 139.5 | 78.4 | 140.0 | 68.0 |
| 1 explosion | 128.8 | 136.8 | 132.4 | 72.5 |
| 5 explosions | 124.0 | 186.2 | 133.1 | 74.8 |
| 10 explosions | 124.1 | 207.7 | 134.7 | 71.9 |

Before, the 10-blast remesh itself took 174.3 ms on one tick (HUD) and the worst profiled frame was 207.7 ms. After, the worst remesh tick on the HUD was 7.5 ms, and a 10-blast carve finished in 120 frames.

Editor Play still shows a `tick.finish` pulse of about 68-75 ms roughly once a second, including at idle, with script time near 0.03 ms. That pulse sets the native worst-frame numbers after the fix. Remesh work itself stays under 8 ms per tick.

Init worst frame: 162.3 ms before, 104.4 ms after. The sphere now builds one chunk mesh and one collider per tick instead of six meshes in one tick.

## Web (Chrome, COOP/COEP, threaded)

| Scenario | Before avg FPS | Before worst ms | After avg FPS | After worst ms |
| --- | ---: | ---: | ---: | ---: |
| Idle | 144.0 | 16.4 | 144.0 | 13.5 |
| 1 explosion | 143.3 | 27.0 | 144.0 | 13.0 |
| 5 explosions | 141.3 | 74.3 | 144.0 | 15.4 |
| 10 explosions | 138.0 | 137.6 | 143.7 | 12.8 |

Before, the 10-blast HUD remesh was 98.6 ms and the worst presented-frame gap was 137.6 ms. After, the 10-blast HUD read `frames 120`, worst remesh tick 5.6 ms, and the worst presented frame was 12.8 ms. That meets the 33 ms goal on the web player.

## Remesh budget after the fix

- Worst remesh tick: 8.0 ms on the web HUD (native HUD worst 7.5 ms).
- Frames to finish a 10-blast carve: 120 (visual mesh, then collider, one chunk each per tick).
- Carve feedback: dirty chunk meshes hide on the carve tick; the remeshed hole appears as the queue drains.

## Web without COOP/COEP

Yes. Serving `dist/web` from `http://127.0.0.1` with no Cross-Origin-Opener-Policy or Cross-Origin-Embedder-Policy headers leaves `crossOriginIsolated` false. The page selects the single-thread player (`?threads=0` does the same when the headers are present). The scene reached `running`, presented frames, and a 10-blast carve finished (`Burst 10 frames 120`). Threaded play still needs both headers.
