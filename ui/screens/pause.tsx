import { defineScreen, h } from "@argus/ui"

export default defineScreen({
  name: "pause",
  inputContext: "menu",
  modal: true,
  dismissible: false,
  pausesWorld: true,
  render: () => (
    <div className="menu-scrim">
      <div className="menu-card">
        <text className="menu-title">Paused</text>
        <text className="menu-help">Esc resumes</text>
        <button id="resume" className="menu-btn" variant="primary">Resume</button>
        <button id="restart" className="menu-btn">Restart</button>
      </div>
    </div>
  ),
  scenarios: { default: {}, empty: {} },
})
