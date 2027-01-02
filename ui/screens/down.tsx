import { defineScreen, h } from "@argus/ui"

export default defineScreen({
  name: "down",
  inputContext: "menu",
  modal: true,
  dismissible: false,
  pausesWorld: true,
  render: () => (
    <div className="menu-scrim">
      <div className="menu-card">
        <text className="menu-title">Down</text>
        <text className="menu-help">The moon took the suit. Wake rubble next time.</text>
        <button id="restart" className="menu-btn" variant="primary">Restart</button>
      </div>
    </div>
  ),
  scenarios: { default: {}, empty: {} },
})
