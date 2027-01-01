import { defineScreen, h } from "@argus/ui"

export default defineScreen({
  name: "hud",
  modal: false,
  clickThrough: true,
  pausesWorld: false,
  render: () => (
    <div>
      <div className="game-status">
        <text id="title" className="game-score">RUBBLEKIN voxel test</text>
        <text id="help" className="game-help">Click carve  E explode  1/5/0 bursts  R reset view</text>
        <text id="stats" className="game-help">Idle</text>
      </div>
    </div>
  ),
  scenarios: { default: {}, playing: {} },
})
