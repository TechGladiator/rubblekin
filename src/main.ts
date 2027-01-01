import { Game } from "./game";

declare global {
  interface Window {
    __rubblekin?: {
      ready: boolean;
      game: Game;
      triggerExplosions: (n: number) => void;
      getStats: () => ReturnType<Game["getStats"]>;
      resetPerf: () => void;
      shoot: () => void;
      wake: () => number;
      nudge: (forward: number, strafe: number, jump: boolean) => void;
      setLook: (yaw: number, pitch: number) => void;
      lookAlongSurface: (pitch: number) => void;
    };
  }
}

const canvas = document.querySelector("#view");
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error("Missing canvas");
}

const game = new Game(canvas);

const originalError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  game.noteConsoleError(args.map(String).join(" "));
  originalError(...args);
};

window.addEventListener("error", (e) => {
  game.noteConsoleError(e.message);
});

window.__rubblekin = {
  get ready() {
    return game.ready;
  },
  game,
  triggerExplosions: (n) => game.triggerExplosions(n),
  getStats: () => game.getStats(),
  resetPerf: () => game.resetPerf(),
  shoot: () => game.shoot(),
  wake: () => game.wake(),
  nudge: (forward, strafe, jump) => game.nudge(forward, strafe, jump),
  setLook: (yaw, pitch) => game.setLook(yaw, pitch),
  lookAlongSurface: (pitch) => game.lookAlongSurface(pitch),
};

void game.boot().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  game.noteConsoleError(message);
  console.error(err);
  const loading = document.querySelector("#loading");
  if (loading) {
    loading.textContent = `Failed to start: ${message}`;
  }
});
