# AI agent: read this first

Build this Talos project with the Talos tools. The MCP server is `argus`.

1. **Batch every API question with related keys in one lookup.** Narrow missing or omitted keys. Replies fit in 4096 bytes. Never open or dump long references, including via MCP.

   `node "<sdk>/lookup.mjs" api:Behavior.update topic:input component:camera`

   Use `--signatures` for types. Omit it for units and usage.
   Find names with `find:particle`. Batch manual terms like `scan:vfx#spawn scan:ui#font-size`. Try `api:EntityHandle.position`, `doc:agent#start-here`, `doc:materials#Using-one` or `example:ui#tsx1`. Topics include hud, scene, lighting, materials, shaders and particles.

   Use the SDK path below or the parent of `resourcesDir` from `notes.read`. Installed defaults are `%LOCALAPPDATA%\Argus\engines\<version>\sdk` and `~/.local/share/argus/engines/<version>/sdk`. In WSL convert Windows paths with `wslpath -u`. Use Node from `<sdk>/node` if needed. If the SDK is missing, use the Hub to repair this engine. Do not search the disk.

2. **Connect this project.** For missing Talos tools, use **Open with AI** → **Copy setup prompt** in the Hub. For local setup, run one command here. Replace `APP_ID` with the app reading MCP settings. Use `claude`, `codex`, `cursor`, `gemini`, `grok`, `opencode`, or `vscode`. Grok Agents Window uses `cursor`. For other clients use `other` and show the printed settings.

   Windows PowerShell:

   ```powershell
   & "$env:LOCALAPPDATA\Argus\launcher\argus-hub.exe" --connect-ai . --for APP_ID
   ```

   Inside WSL with the project on a Windows drive:

   ```sh
   "$(wslpath "$(cmd.exe /c 'echo %LOCALAPPDATA%' 2>/dev/null | tr -d '\r')")/Argus/launcher/argus-hub.exe" --connect-ai . --client wsl --for APP_ID
   ```

   Without the Hub, the engine's `argus-agent setup --print --project .` shows a manual entry for this engine version.

   The Hub tracks engine updates. Leave trust and tool approval to the user. Report setup errors. Reopen the project and verify its startup scene via `scene.list` before claiming a connection.

3. **First calls**: `notes.read` (what earlier sessions learned about this project), `scene.read`, then build with `scene.patch` and `behaviour.write`, and check with `critic.check` after every write. Play-test with `critic.play` (it gets past the title screen and walks every goal; a menu or click game is driven with `play.input` and `ui.activate`).

4. **Engine bug?** Draft a repro for **F7** (**Report a bug**) so the user reviews and sends it (`doc:start#report-a-bug-ask-for-a-feature`).

Keep what you learn about this project with `notes.append`, not in this file.

## Rendering quick reference

In the project, run `node "<sdk>/scene.mjs" --check-types path.ts screen.tsx` before rendering.

- `node "<sdk>/lookup.mjs" topic:hud` gives a working HUD, stylesheet and live bindings. The engine mounts a screen named hud automatically. A HUD that leaves controls with gameplay omits the menu input context.
- For stylesheet syntax query `quick:layout` for elements, spacing and borders, then `quick:paint` for text, color, effects and motion. Use separate calls. Query `css:NAME` for defaults or alternatives.
- Query `topic:sky` for sky fields including rotation in radians, `topic:render` for color and light settings, and `topic:post` for a complete post shader. Use one topic per call for longer answers.
- `node "<sdk>/lookup.mjs" vfx:list` lists one-shot and continuous particle effects. `vfx:puff-burst` shows an exact call and parameter ranges. Check custom effects locally with `node "<sdk>/scene.mjs" effects/*.vfx.json` before rendering. The check also accepts a scene alongside effects. Use `argus validate` for external textures and parent files.

- For a full restart use `ctx.session.restart()`. It clears live bursts, debris and camera shake at tick end. Resetting script variables leaves those effects running.
- `node "<sdk>/lookup.mjs" topic:gameplay topic:widgets` gives camera, contact and HUD imports. Use `gameplay:aimCamera` in init and update, `gameplay:sweepBounds` for two scripted boxes, `gameplay:clampMotion` for physics and `ui:ProgressBar.value` for a prop.
- `node "<sdk>/scene.mjs" scenes/main.scene.json` checks generated IDs, transforms, parenting and mesh references. Import entity, mesh, lookAt and yawPitchRoll from that module. Python generators can use talos_scene.py with look_at and yaw_pitch_roll. Use radians and local -Z forward.
- `node "<sdk>/look.mjs" --list` lists lighting and materials. Try `--look low-sun --sun auto` for sky, post and a matching key light. Dry run first, add `--write` to apply. With a custom sun use `--preserve` alone to fill missing settings. A `--map` file can use `{"slotDefaults":{"trim":"mirror"}}` with `--slots` listing each model's slot names. Asset and entity bindings take precedence. Variants take color, emissiveColor (sRGB hex) and emissiveStrength.
- Before a preview, `node "<sdk>/scene.mjs" --contract scenes/main.scene.json` checks the standalone scene schema and rules, including world bounds. Use `argus validate` for project checks.
- For a fast check, add `--record-keep 0-5,20,40` to a recording. All ticks and draws still run, only the selected frames are saved. Use `--record-watch ENTITY` to check one mesh's visible pixel count. Inspect diagnostics.txt for camera discontinuities, clipped or dark frames and materials. Check the full sequence before delivery.

Paths in scene assets are relative to the scene. Register each .material.json as kind `material`. Presets include plastic, brushedMetal and carPaint. Explicit fields override preset values.

```json
{"preset":"carPaint","baseColor":[0.6,0.05,0.02,1],"roughness":0.23}
```

For a custom material use a shader path relative to the material and defaults shared by all instances.

```json
{"shader":"glow.shader.wgsl","params":{"gain":1}}
```

```wgsl
//! param gain: f32 = 1 [0, 4]
//! instance pulse: f32 = 0 [0, 1]
fn surface(in: SurfaceInput) -> SurfaceOutput {
  var s = surface_default();
  s.emission = vec3f(1.0, 0.4, 0.1) * params.gain * instance.pulse;
  return s;
}
```

Map exact glTF slot names through mesh.materials to those asset IDs. A single material sets the other slots.

```json
{"type":"mesh","asset":"model","materials":{"Body":"paint","Trim":"glow"}}
```

In meta.render list up to four screenEffects. Camera far defaults to 500 m. Match farM to it. UV starts at the upper left. Depth is view-axis metres, with the far plane for sky. Keep neighbour reads within the 16-fetch limit, counting loops.

```json
{"screenEffects":[{"shader":"mist.shader.wgsl","params":{"farM":500}}]}
```

```wgsl
//! kind: post
//! param farM: f32 = 500
fn screen(in: ScreenInput) -> vec4f {
  let uv = in.uv + vec2f(1.0 / in.resolution.x, 0.0);
  let weight = select(0.0, 0.25, scene_depth(uv) < params.farM && in.depth < params.farM);
  return vec4f(mix(in.color, scene_color(uv), weight), 1.0);
}
```

Register sparks.vfx.json as kind `effect`, id `sparks`. Attach a particles component with effect `sparks` for persistent emission.

```json
{"name":"sparks","params":{"rate":{"type":"number","default":8,"min":0,"max":40}},
 "emitters":[{"name":"embers","capacity":64,"spawn":{"rate":{"param":"rate"}},
 "shape":{"type":"cone","angle":15,"radius":0.1},
 "init":{"life":[0.4,1],"speed":[1,2],"size":[0.1,0.2],"colour":"#ff8040"},
 "update":[],"render":{"type":"sprite","shape":"puff","blend":"additive"}}]}
```

On an entity with mesh, light and particles, setShaderParam writes the instance and setMaterialParam writes the shared material. Use play for one shot and setParam for the attached effect. Position is local, play takes world coordinates. Visibility affects drawing only.

```ts
import type { Behavior } from "@argus/api"
export default {
  init(ctx) {
    const e = ctx.entity
    e.position = [0, 1, 0]
    e.visible = true
    e.set("light", { intensity: 2, on: true })
    ctx.render.setShaderParam(e, "pulse", 0.8)
    ctx.render.setMaterialParam("glow", "gain", 1.2)
    ctx.particles.play("sparks", e.worldPosition, { rate: 24 })
    ctx.particles.setParam("rate", 12)
  }
} satisfies Behavior
```
