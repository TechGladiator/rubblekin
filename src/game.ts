import * as THREE from "three";
import { AllySystem, EnemySystem } from "./actors";
import { DebrisPool } from "./debris";
import { Hud } from "./hud";
import { Input } from "./input";
import { mulberry32, randomOnSphere } from "./math";
import { PerfStats, remeshSummary } from "./perfStats";
import { PixelPass } from "./pixelPass";
import { Player } from "./player";
import { ChunkMesher } from "./voxel/mesher";
import { VoxelWorld, findSurfacePoint, raycastVoxel } from "./voxel/world";

export type GameStats = {
  avgFps: number;
  low1Fps: number;
  worstFrameMs: number;
  remeshAvgMs: number;
  remeshWorstMs: number;
  remeshCount: number;
  rubble: number;
  allies: number;
  enemies: number;
  renderer: string;
};

export class Game {
  readonly world = new VoxelWorld();
  readonly player: Player;
  readonly mesher: ChunkMesher;
  readonly debris: DebrisPool;
  readonly allies: AllySystem;
  readonly enemies: EnemySystem;
  readonly stats = new PerfStats();
  ready = false;
  rendererInfo = "unknown";

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pixel = new PixelPass();
  private readonly input: Input;
  private readonly hud = new Hud();
  private readonly gun: THREE.Mesh;
  private lastTime = 0;
  private fireCooldown = 0;
  private boomRng = mulberry32(77);
  private debugAccum = 0;
  private started = false;
  private autoBoom = 0;
  private autoBoomDone = false;
  private consoleErrors: string[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x0b1020, 1);
    this.camera = new THREE.PerspectiveCamera(75, 480 / 270, 0.08, 240);
    this.input = new Input(canvas);
    this.player = new Player(this.world);
    this.mesher = new ChunkMesher(this.world);
    this.debris = new DebrisPool(this.world);
    this.allies = new AllySystem(this.world, this.debris);
    this.enemies = new EnemySystem(this.world);

    this.gun = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.06, 0.28),
      new THREE.MeshLambertMaterial({ color: 0x6d7c8a, flatShading: true }),
    );
    this.gun.position.set(0.18, -0.14, -0.36);
    this.camera.add(this.gun);
    this.scene.add(this.camera);

    this.scene.background = new THREE.Color(0x0b1020);
    this.scene.add(new THREE.HemisphereLight(0xc9d7ff, 0x3a3228, 0.85));
    const sun = new THREE.DirectionalLight(0xfff1d2, 1.15);
    sun.position.set(40, 70, 25);
    this.scene.add(sun);
    this.scene.add(this.mesher.group);
    this.scene.add(this.debris.mesh);
    this.scene.add(this.allies.group);
    this.scene.add(this.enemies.group);
    this.addStars();

    const gl = this.renderer.getContext();
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (dbg) {
      this.rendererInfo = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
    }

    window.addEventListener("resize", () => this.resize());
    this.resize();

    const params = new URLSearchParams(window.location.search);
    const boom = Number(params.get("boom") ?? "0");
    if (boom === 1 || boom === 5 || boom === 10) {
      this.autoBoom = boom;
    }
    if (params.get("autostart") === "1" || params.get("perf") === "1") {
      this.started = true;
    }

    window.addEventListener("keydown", (e) => {
      if (e.code === "F3") {
        this.hud.debugVisible = !this.hud.debugVisible;
      }
    });
  }

  async boot(): Promise<void> {
    this.hud.setLoading(true, "Generating planetoid…");
    this.world.generate();
    this.player.spawnOnSurface();
    this.enemies.spawn();
    this.mesher.enqueueAll();
    this.hud.setLoading(true, "Meshing chunks…");
    await this.waitForInitialMesh();
    this.ready = true;
    this.hud.setLoading(false);
    this.lastTime = performance.now();
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  triggerExplosions(count: number): void {
    for (let i = 0; i < count; i++) {
      const dir = randomOnSphere(this.boomRng);
      const surface = findSurfacePoint(this.world, dir.x, dir.y, dir.z);
      this.explode(surface.x, surface.y, surface.z, 6.2);
    }
    this.hud.showBanner(`${count} explosion${count === 1 ? "" : "s"}`);
  }

  shoot(): void {
    const origin = this.player.eyePosition();
    const dir = this.player.lookDir();
    const voxelHit = raycastVoxel(
      this.world,
      origin.x,
      origin.y,
      origin.z,
      dir.x,
      dir.y,
      dir.z,
      80,
    );
    const enemy = this.enemies.hitScan(origin, dir, voxelHit.hit ? voxelHit.dist : 80);
    if (enemy) {
      this.enemies.damage(enemy, 2);
      this.carve(origin.clone().addScaledVector(dir, Math.min(voxelHit.dist, origin.distanceTo(enemy.position))), 2.1);
      return;
    }
    if (voxelHit.hit) {
      this.carve(new THREE.Vector3(voxelHit.px, voxelHit.py, voxelHit.pz), 2.4);
    }
  }

  wake(): number {
    const n = this.allies.tryWake(this.player);
    if (n > 0) {
      this.hud.showBanner(`Woke ${n} stone ${n === 1 ? "ally" : "allies"}`);
    } else if (this.allies.cooldown > 0) {
      this.hud.showBanner("Wake cooling down");
    } else {
      this.hud.showBanner("No resting rubble nearby");
    }
    return n;
  }

  resetPerf(): void {
    this.stats.reset();
    this.mesher.stats.samples.length = 0;
  }

  getStats(): GameStats {
    const frames = this.stats.snapshot();
    const remesh = remeshSummary(this.mesher.stats.samples);
    return {
      avgFps: frames.avgFps,
      low1Fps: frames.low1Fps,
      worstFrameMs: frames.worstFrameMs,
      remeshAvgMs: remesh.avg,
      remeshWorstMs: remesh.worst,
      remeshCount: remesh.count,
      rubble: this.debris.count,
      allies: this.allies.count,
      enemies: this.enemies.enemies.filter((e) => e.alive).length,
      renderer: this.rendererInfo,
    };
  }

  getConsoleErrors(): string[] {
    return this.consoleErrors.slice();
  }

  noteConsoleError(msg: string): void {
    this.consoleErrors.push(msg);
  }

  setLook(yaw: number, pitch: number): void {
    this.player.up.copy(this.player.position).normalize();
    this.player.tangentForward.set(Math.sin(yaw), 0, Math.cos(yaw));
    this.player.tangentForward.addScaledVector(
      this.player.up,
      -this.player.tangentForward.dot(this.player.up),
    );
    if (this.player.tangentForward.lengthSq() < 1e-6) {
      this.player.tangentForward.set(1, 0, 0).cross(this.player.up);
    }
    this.player.tangentForward.normalize();
    this.player.pitch = pitch;
  }

  lookAlongSurface(pitch: number): void {
    this.player.up.copy(this.player.position).normalize();
    this.player.pitch = pitch;
  }

  nudge(forward: number, strafe: number, jump: boolean): void {
    this.player.update(1 / 30, { x: strafe, z: forward, jump });
  }

  private async waitForInitialMesh(): Promise<void> {
    const start = performance.now();
    while (this.mesher.pendingCount > 0 || !this.mesher.ready) {
      this.mesher.update(32);
      if (performance.now() - start > 20000) {
        break;
      }
      await new Promise((r) => setTimeout(r, 0));
    }
    this.mesher.ready = true;
  }

  private frame(now: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    const frameMs = now - this.lastTime;
    this.lastTime = now;
    if (this.ready) {
      this.stats.push(frameMs);
    }

    if (!this.started && this.input.locked) {
      this.started = true;
    }

    const mouse = this.input.consumeMouse();
    if (this.input.locked) {
      this.player.applyMouse(mouse.dx, mouse.dy);
    }

    const axis = this.started ? this.input.axis() : { x: 0, z: 0, jump: false };
    this.player.update(dt, axis);

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this.started && this.input.fire && this.fireCooldown <= 0) {
      this.shoot();
      this.fireCooldown = 0.11;
    }

    if (this.input.consumeWake()) {
      this.wake();
    }
    const boom = this.input.consumeBoom();
    if (boom > 0) {
      this.triggerExplosions(boom);
    }

    if (this.autoBoom > 0 && !this.autoBoomDone && this.ready) {
      this.autoBoomDone = true;
      window.setTimeout(() => this.triggerExplosions(this.autoBoom), 400);
    }

    this.debris.update(dt);
    this.allies.update(dt, this.player, this.enemies.enemies);
    this.enemies.update(dt, this.player);
    this.mesher.update(6);

    this.player.applyCamera(this.camera);

    this.renderer.setRenderTarget(this.pixel.target);
    this.renderer.render(this.scene, this.camera);
    this.pixel.draw(this.renderer);

    this.hud.updateBanner(dt);
    this.debugAccum += dt;
    if (this.debugAccum >= 0.5) {
      this.debugAccum = 0;
      this.refreshDebug();
    }
  }

  private refreshDebug(): void {
    const s = this.getStats();
    const text = [
      `FPS avg     ${s.avgFps.toFixed(1)}`,
      `FPS 1% low  ${s.low1Fps.toFixed(1)}`,
      `Worst frame ${s.worstFrameMs.toFixed(2)} ms`,
      `Remesh avg  ${s.remeshAvgMs.toFixed(2)} ms/chunk`,
      `Remesh worst ${s.remeshWorstMs.toFixed(2)} ms/chunk`,
      `Rubble      ${s.rubble}`,
      `Allies      ${s.allies}`,
      `Enemies     ${s.enemies}`,
      `Chunks dirty ${this.mesher.pendingCount}`,
    ].join("\n");
    this.hud.setDebug(text);
    console.log(
      `[RUBBLEKIN] fps=${s.avgFps.toFixed(1)} low1=${s.low1Fps.toFixed(1)} worst=${s.worstFrameMs.toFixed(2)}ms remesh=${s.remeshAvgMs.toFixed(2)}/${s.remeshWorstMs.toFixed(2)}ms rubble=${s.rubble} allies=${s.allies}`,
    );
  }

  private carve(at: THREE.Vector3, radius: number): void {
    const { removed, dirty } = this.world.carveSphere(at.x, at.y, at.z, radius);
    this.mesher.enqueueMany(dirty);
    this.debris.spawnFromRemoved(removed, Math.min(18, 4 + Math.floor(radius * 2)));
  }

  private explode(x: number, y: number, z: number, radius: number): void {
    this.carve(new THREE.Vector3(x, y, z), radius);
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = 480 / 270;
    this.camera.updateProjectionMatrix();
  }

  private addStars(): void {
    const count = 400;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const v = randomOnSphere(() => Math.random()).multiplyScalar(180);
      positions[i * 3] = v.x;
      positions[i * 3 + 1] = v.y;
      positions[i * 3 + 2] = v.z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const stars = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: 0xdde6ff, size: 0.9, sizeAttenuation: true }),
    );
    this.scene.add(stars);
  }
}
