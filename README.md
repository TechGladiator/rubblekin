# RUBBLEKIN

RUBBLEKIN is a first-person shooter for the AI Game Jam 2027. You fight on small, fully destructible voxel planetoids with a sci-fi gun, and the rubble you blast loose can be woken into stone allies that fight beside you, then crumble back into rubble.

This repository is the **Talos Engine 0.9.1** project. The current scene is a grey-box voxel check: one destructible sphere of 0.25 m voxels in 16×16×16 chunks, first-person movement, carving shots, and 1 / 5 / 10 simultaneous explosions. The earlier Three.js engine check lives on the `fallback/threejs` branch.

## Requirements

- Talos Engine **0.9.1** (Hub + editor)
- The matching **export-web 0.9.1** add-on, installed through Hub, to build the browser player
- A GPU and browser with **WebGPU** for the web build

## Open and run

1. Install Talos 0.9.1 from Hub.
2. Open this folder as a Talos project (`argus.project.json`). The startup scene is `scenes/main.scene.json`.
3. Press Play in the editor.

You can also validate and export from the engine CLI that ships with the editor:

```bash
engine project validate . 
engine export . --target native
```

The native player is written under `dist/`.

### Controls

- WASD move, mouse look, Space jump, Shift sprint
- Left click, Ctrl, or F carves a small sphere of voxels
- E or 1 explodes once on the sphere surface
- 5 explodes five times at once
- 0 explodes ten times at once

The HUD shows build progress and the last remesh time.

## Export for the web

Install the **export-web 0.9.1** add-on in Hub, then:

```bash
engine export . --target web
```

That writes a static folder to `dist/web/`. Serve that folder over HTTP from `http://127.0.0.1`. Opening `index.html` from disk will not work.

For threaded play, send these headers on every file:

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`

Without those headers the same export still runs on one thread. See `dist/web/README-hosting.txt` after an export.

## Project layout

| Path | Role |
| --- | --- |
| `argus.project.json` | Talos project manifest (engine 0.9.1) |
| `scenes/main.scene.json` | Voxel-sphere test scene |
| `scenes/behaviors/voxels.ts` | Chunked voxel carve / remesh behaviour |
| `ui/screens/hud.tsx`, `ui/styles/hud.css` | HUD |
| `assets/app-icon.png` | Application icon |
| `assets/audio/sfx/` | Code-generated sound effects |
| `assets/textures/` | Code-generated 32×32 pixel textures |
| `tools/assetgen/` | Standard-library scripts that generate those assets |

## Credits

| Piece | Role | License |
| --- | --- | --- |
| Talos Engine 0.9.1 | Runtime, editor, native and web players | See the Talos install / Hub notices |
| export-web 0.9.1 add-on | Browser player | See Hub add-on notices |
| Inter | UI font bundled by the Talos web player | SIL Open Font License 1.1 |
| RUBBLEKIN audio and textures | Game sound effects and pixel textures | Code-generated for RUBBLEKIN with Python standard-library scripts in tools/assetgen (no AI image/audio models, no third-party assets) |

Game source in this repository is released under the [MIT License](LICENSE).
