import { defineScreen, h } from "@argus/ui"

export default defineScreen({
  name: "clear",
  inputContext: "menu",
  modal: true,
  dismissible: false,
  pausesWorld: true,
  render: () => (
    <div className="menu-scrim">
      <div className="menu-card">
        <text className="menu-title">Planetoid 1 clear</text>
        <text id="clear-stats" className="menu-help">Time 0:00   Enemies 0   Rubblekin 0</text>
        <text className="menu-help">The space leg is still a sketch. Continue restarts this moon.</text>
        <button id="continue" className="menu-btn" variant="primary">Continue</button>
      </div>
    </div>
  ),
  scenarios: { default: {}, empty: {} },
})
