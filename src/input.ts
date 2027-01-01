export class Input {
  readonly keys = new Set<string>();
  mouseDx = 0;
  mouseDy = 0;
  fire = false;
  locked = false;
  jumpPressed = false;
  wakePressed = false;
  boom1 = false;
  boom5 = false;
  boom10 = false;

  constructor(canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => this.onKey(e, true));
    window.addEventListener("keyup", (e) => this.onKey(e, false));
    window.addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      this.mouseDx += e.movementX;
      this.mouseDy += e.movementY;
    });
    canvas.addEventListener("mousedown", (e) => {
      if (!this.locked) {
        void canvas.requestPointerLock();
        return;
      }
      if (e.button === 0) {
        this.fire = true;
      }
    });
    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) {
        this.fire = false;
      }
    });
    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === canvas;
    });
  }

  consumeMouse(): { dx: number; dy: number } {
    const dx = this.mouseDx;
    const dy = this.mouseDy;
    this.mouseDx = 0;
    this.mouseDy = 0;
    return { dx, dy };
  }

  axis(): { x: number; z: number; jump: boolean } {
    let x = 0;
    let z = 0;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) x -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) x += 1;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) z += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) z -= 1;
    const jump = this.keys.has("Space") || this.jumpPressed;
    this.jumpPressed = false;
    return { x, z, jump };
  }

  consumeWake(): boolean {
    const v = this.wakePressed;
    this.wakePressed = false;
    return v;
  }

  consumeBoom(): number {
    if (this.boom10) {
      this.boom10 = false;
      this.boom5 = false;
      this.boom1 = false;
      return 10;
    }
    if (this.boom5) {
      this.boom5 = false;
      this.boom1 = false;
      return 5;
    }
    if (this.boom1) {
      this.boom1 = false;
      return 1;
    }
    return 0;
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    if (down) {
      this.keys.add(e.code);
      if (e.code === "Space") {
        this.jumpPressed = true;
        e.preventDefault();
      }
      if (e.code === "KeyE") this.wakePressed = true;
      if (e.code === "Digit1") this.boom1 = true;
      if (e.code === "Digit2") this.boom5 = true;
      if (e.code === "Digit3") this.boom10 = true;
    } else {
      this.keys.delete(e.code);
    }
  }
}
