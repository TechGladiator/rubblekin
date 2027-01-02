import { defineScreen, h } from "@argus/ui"

export default defineScreen({
  name: "hud",
  modal: false,
  clickThrough: true,
  pausesWorld: false,
  render: () => (
    <div className="game-hud">
      <div className="game-status">
        <text id="title" className="game-score">RUBBLEKIN</text>
        <text id="objective" className="game-objective">Shot down. Shoot the rocks. Press Q to wake the rubble.</text>
        <text id="help" className="game-help">WASD move  Space jump  Click fire  Q/E wake  Esc pause</text>
        <text id="health-label" className="game-help">Hull 100</text>
        <div className="game-track">
          <div id="health-fill" className="game-fill health-fill" />
        </div>
        <text id="heat-label" className="game-help">Heat 0%</text>
        <div className="game-track">
          <div id="heat-fill" className="game-fill heat-fill" />
        </div>
        <text id="wake-label" className="game-help">Wake ready</text>
        <div className="game-track">
          <div id="wake-fill" className="game-fill wake-fill" />
        </div>
        <text id="stats" className="game-help">Planetoid 1</text>
      </div>
      <div id="hurt-flash" className="hurt-flash" />
      <text id="crosshair" className="game-crosshair">+</text>
    </div>
  ),
  scenarios: { default: {}, playing: {} },
})
