# RUBBLEKIN

RUBBLEKIN is a first-person shooter for the AI Game Jam 2027. You fight on small, fully destructible voxel planetoids with a sci-fi gun, and the rubble you blast loose can be woken into stone allies that fight beside you, then crumble back into rubble.

This branch is a grey-box **Three.js engine check**: one destructible voxel planetoid, spherical gravity, first-person movement, carving shots, pooled rubble, wake-to-ally placeholders, simple enemies, and a pixel-style low-resolution render.

## Run

```bash
npm install
npm run dev
```

Then open the local URL Vite prints (default `http://127.0.0.1:5173`).

```bash
npm run build    # tsc + production bundle
npm run preview  # serve the production build
npm run perf     # build, then headless 1/5/10 explosion measurement → PERF.md
```

## Controls

- Click the canvas to lock the mouse; Esc unlocks
- WASD move, mouse look, Space jump
- Left click shoots and carves a small sphere of voxels
- E wakes nearby resting rubble into stone allies (cap 6, ~20 s lifetime, short cooldown)
- 1 / 2 / 3 trigger 1 / 5 / 10 simultaneous explosions at random surface points
- F3 toggles the debug readout
- URL flags: `?boom=1`, `?boom=5`, `?boom=10`, `?autostart=1`, `?perf=1`

The debug readout shows average FPS, 1% low FPS, worst frame time, remesh time per chunk, and rubble/ally counts. The same numbers are written to the console.

## Engine notes

- Planetoid radius is about 40 voxels, stored in 16×16×16 chunks, with seeded noise hills and craters
- Gravity pulls toward the planetoid center; the camera rolls so down stays under the player
- Dirty chunks (and neighbors when a hole touches a border) are greedy-meshed in Web Workers
- Rubble uses a fixed instanced pool; allies and enemies are placeholder block figures
- The scene is drawn to a 480×270 target and scaled up with nearest filtering

## Libraries

| Library | Version | License |
| --- | --- | --- |
| [Three.js](https://threejs.org/) | 0.188.0 | MIT |
| [Vite](https://vitejs.dev/) | 8.4.6 | MIT |
| [TypeScript](https://www.typescriptlang.org/) | 7.1.2 | Apache-2.0 |
| [Playwright](https://playwright.dev/) | 1.66.1 | Apache-2.0 |
| [@types/three](https://www.npmjs.com/package/@types/three) | 0.188.0 | MIT |

## License

The source code is released under the [MIT License](LICENSE).
