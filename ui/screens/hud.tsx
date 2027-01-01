import { defineScreen, h } from "@argus/ui"

export default defineScreen({
  name: "hud",
  modal: false,
  clickThrough: true,
  pausesWorld: false,
  render: () => (
    <div className="game-hud">
      <div className="game-status">
        <text id="title" className="game-score">RUBBLEKIN voxel test</text>
        <text id="help" className="game-help">Click to look  Esc unlocks  WASD move  Click carve  E explode  1/5/0 bursts</text>
        <text id="stats" className="game-help">Idle</text>
      </div>
      <text id="crosshair" className="game-crosshair">+</text>
    </div>
  ),
  scenarios: { default: {}, playing: {} },
})
