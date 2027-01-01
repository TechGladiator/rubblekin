export class Hud {
  private readonly help: HTMLElement;
  private readonly debug: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly loading: HTMLElement;
  debugVisible = true;
  private bannerTimer = 0;

  constructor() {
    this.help = must("#help");
    this.debug = must("#debug");
    this.banner = must("#banner");
    this.loading = must("#loading");
    this.help.innerHTML = [
      "<strong>RUBBLEKIN engine check</strong>",
      "Click to lock mouse · Esc unlocks",
      "WASD move · Space jump · Mouse look",
      "Click shoot / carve · E wake rubble allies",
      "1 / 2 / 3 — 1 / 5 / 10 explosions",
      "F3 toggle debug readout",
      "?boom=5 URL flag auto-triggers blasts",
    ].join("<br/>");
  }

  setLoading(visible: boolean, text = "Generating planetoid…"): void {
    this.loading.style.display = visible ? "block" : "none";
    this.loading.textContent = text;
  }

  showBanner(text: string, seconds = 2.2): void {
    this.banner.style.display = "block";
    this.banner.textContent = text;
    this.bannerTimer = seconds;
  }

  updateBanner(dt: number): void {
    if (this.bannerTimer <= 0) return;
    this.bannerTimer -= dt;
    if (this.bannerTimer <= 0) {
      this.banner.style.display = "none";
    }
  }

  setDebug(text: string): void {
    this.debug.style.display = this.debugVisible ? "block" : "none";
    this.debug.textContent = text;
  }
}

function must(sel: string): HTMLElement {
  const el = document.querySelector(sel);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Missing ${sel}`);
  }
  return el;
}
