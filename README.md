# RUBBLEKIN

RUBBLEKIN is a first-person shooter for the AI Game Jam 2027. You fight on small, fully destructible voxel planetoids with a sci-fi gun, and the rubble you blast loose can be woken into stone allies that fight beside you, then crumble back into rubble.

This repository is the **Talos Engine 0.9.1** project. Planetoid 1 is a short playable loop: shoot the moon, wake rubblekin, clear the scrap-raider camp, and reach the heart ruin. The earlier Three.js engine check lives on the `fallback/threejs` branch.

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

### How to play

You were shot down on a grey dust moon. Shoot the rocks to knock rubble loose, press **Q** or **E** to wake nearby resting rubble into rubblekin, and use them to help clear the camp on the far side. Guardians hold the heart ruin; once every raider and guardian is down, walk into the ruin to finish the moon.

Rubblekin last about 20 seconds, then crumble back into rubble you can wake again. The gun overheats if you hold the trigger. Scrap raiders fire slow bolts; some wrecks drop a hull patch.

A clear run is meant to take about three minutes.

### Controls

- WASD move, mouse look, Space jump, Shift sprint
- Left click, Ctrl, or F fires the gun (hold for a steady shot)
- Q or E wakes nearby resting rubble into rubblekin
- Esc or P pauses; Esc resumes
- 0 fires the ten-blast debug burst

Debug keys, when the loop flag is on:

- F3 toggles the kin / foe readout
- F5 kills every enemy
- F6 warps to the heart ruin

The HUD shows hull, gun heat, wake cooldown, and the current objective.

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
| `scenes/main.scene.json` | Planetoid 1 scene |
| `scenes/behaviors/voxels.ts` | Chunked voxel carve, remesh, movement, and rubble |
| `scenes/behaviors/loop.ts` | Health, rubblekin, camp, objectives, pause |
| `ui/screens/hud.tsx`, `ui/styles/hud.css` | HUD |
| `ui/screens/pause.tsx`, `down.tsx`, `clear.tsx` | Pause, down, and clear screens |
| `docs/proof/` | Play screenshots |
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
