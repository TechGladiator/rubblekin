import * as THREE from "three";
import { clamp, orthonormalizeTangent, transport } from "./math";
import { VoxelWorld } from "./voxel/world";

const EYE_HEIGHT = 1.55;
const BODY_RADIUS = 0.38;
const BODY_HEIGHT = 1.7;
const RUN_SPEED = 16;
const ACCEL = 95;
const AIR_ACCEL = 38;
const FRICTION = 14;
const GRAVITY = 32;
const JUMP_SPEED = 10.5;
const STEP_HEIGHT = 1.15;
const MOUSE_SENS = 0.0022;

export class Player {
  readonly position = new THREE.Vector3(0, 44, 0);
  readonly velocity = new THREE.Vector3();
  readonly up = new THREE.Vector3(0, 1, 0);
  readonly tangentForward = new THREE.Vector3(0, 0, -1);
  pitch = 0;
  grounded = false;
  yawDelta = 0;
  pitchDelta = 0;

  constructor(private readonly world: VoxelWorld) {}

  spawnOnSurface(): void {
    const spawn = this.findStand(0, 1, 0);
    this.position.copy(spawn);
    this.velocity.set(0, 0, 0);
    this.up.copy(this.position).normalize();
    this.tangentForward.set(0, 0, -1);
    orthonormalizeTangent(this.tangentForward, this.up);
    this.pitch = -0.04;
  }

  lookDir(out = new THREE.Vector3()): THREE.Vector3 {
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    return out.copy(this.tangentForward).multiplyScalar(cp).addScaledVector(this.up, sp).normalize();
  }

  eyePosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.position).addScaledVector(this.up, EYE_HEIGHT);
  }

  applyMouse(dx: number, dy: number): void {
    this.yawDelta -= dx * MOUSE_SENS;
    this.pitchDelta -= dy * MOUSE_SENS;
  }

  update(dt: number, input: { x: number; z: number; jump: boolean }): void {
    const prevUp = this.up.clone();
    this.up.copy(this.position).normalize();
    transport(this.tangentForward, prevUp, this.up);
    orthonormalizeTangent(this.tangentForward, this.up);

    if (this.yawDelta !== 0) {
      this.tangentForward.applyAxisAngle(this.up, this.yawDelta);
      orthonormalizeTangent(this.tangentForward, this.up);
      this.yawDelta = 0;
    }
    this.pitch = clamp(this.pitch + this.pitchDelta, -1.35, 1.35);
    this.pitchDelta = 0;

    const right = new THREE.Vector3().crossVectors(this.tangentForward, this.up).normalize();
    const wish = new THREE.Vector3();
    wish.addScaledVector(right, input.x);
    wish.addScaledVector(this.tangentForward, input.z);
    if (wish.lengthSq() > 0) {
      wish.normalize();
    }

    const radialSpeed = this.velocity.dot(this.up);
    const tangentVel = this.velocity.clone().addScaledVector(this.up, -radialSpeed);

    const accel = this.grounded ? ACCEL : AIR_ACCEL;
    if (wish.lengthSq() > 0) {
      tangentVel.addScaledVector(wish, accel * dt);
      const speed = tangentVel.length();
      if (speed > RUN_SPEED) {
        tangentVel.multiplyScalar(RUN_SPEED / speed);
      }
    } else if (this.grounded) {
      const drop = Math.min(tangentVel.length(), FRICTION * dt * RUN_SPEED * 0.35);
      if (tangentVel.lengthSq() > 0) {
        tangentVel.addScaledVector(tangentVel.clone().normalize(), -drop);
      }
    }

    let newRadial = radialSpeed - GRAVITY * dt;
    if (this.grounded && input.jump) {
      newRadial = JUMP_SPEED;
      this.grounded = false;
    }

    this.velocity.copy(tangentVel).addScaledVector(this.up, newRadial);

    const displacement = this.velocity.clone().multiplyScalar(dt);
    this.moveTangent(displacement);
    this.moveRadial(displacement);

    this.up.copy(this.position).normalize();
    this.snapIfCloseToGround();
  }

  applyCamera(camera: THREE.PerspectiveCamera): void {
    const eye = this.eyePosition();
    const look = this.lookDir();
    camera.position.copy(eye);
    camera.up.copy(this.up);
    camera.lookAt(eye.x + look.x, eye.y + look.y, eye.z + look.z);
  }

  private moveTangent(displacement: THREE.Vector3): void {
    const radial = displacement.dot(this.up);
    const tangent = displacement.clone().addScaledVector(this.up, -radial);
    if (tangent.lengthSq() < 1e-10) {
      return;
    }
    const target = this.position.clone().add(tangent);
    if (!this.collides(target)) {
      this.position.copy(target);
      return;
    }
    if (this.grounded) {
      const stepped = this.position.clone().addScaledVector(this.up, STEP_HEIGHT).add(tangent);
      if (!this.collides(stepped)) {
        this.position.copy(stepped);
        return;
      }
    }
    const axes = [
      new THREE.Vector3(tangent.x, 0, 0),
      new THREE.Vector3(0, tangent.y, 0),
      new THREE.Vector3(0, 0, tangent.z),
    ];
    for (const axis of axes) {
      if (axis.lengthSq() < 1e-12) continue;
      const next = this.position.clone().add(axis);
      if (!this.collides(next)) {
        this.position.copy(next);
      }
    }
    const remaining = this.velocity.dot(this.up);
    this.velocity.copy(this.up).multiplyScalar(remaining);
  }

  private moveRadial(displacement: THREE.Vector3): void {
    const radial = displacement.dot(this.up);
    if (Math.abs(radial) < 1e-10) {
      this.grounded = this.probeGround();
      return;
    }
    const target = this.position.clone().addScaledVector(this.up, radial);
    if (!this.collides(target)) {
      this.position.copy(target);
      this.grounded = this.probeGround();
      return;
    }
    const step = radial > 0 ? 0.04 : -0.04;
    let traveled = 0;
    while (Math.abs(traveled) < Math.abs(radial)) {
      const next = this.position.clone().addScaledVector(this.up, step);
      if (this.collides(next)) {
        break;
      }
      this.position.copy(next);
      traveled += step;
    }
    const tangentVel = this.velocity.clone().addScaledVector(this.up, -this.velocity.dot(this.up));
    this.velocity.copy(tangentVel);
    this.grounded = radial < 0 || this.probeGround();
  }

  private snapIfCloseToGround(): void {
    if (!this.grounded) {
      return;
    }
    for (let i = 0; i < 8; i++) {
      const down = this.position.clone().addScaledVector(this.up, -0.08);
      if (this.collides(down)) {
        break;
      }
      this.position.copy(down);
    }
  }

  private probeGround(): boolean {
    const probe = this.position.clone().addScaledVector(this.up, -0.12);
    return this.collides(probe);
  }

  collides(pos: THREE.Vector3): boolean {
    const up = pos.clone().normalize();
    const feet = pos.clone().addScaledVector(up, BODY_RADIUS);
    const head = pos.clone().addScaledVector(up, BODY_HEIGHT - BODY_RADIUS);
    return this.sphereHits(feet, BODY_RADIUS) || this.sphereHits(head, BODY_RADIUS);
  }

  private sphereHits(center: THREE.Vector3, radius: number): boolean {
    const minX = Math.floor(center.x - radius);
    const maxX = Math.floor(center.x + radius);
    const minY = Math.floor(center.y - radius);
    const maxY = Math.floor(center.y + radius);
    const minZ = Math.floor(center.z - radius);
    const maxZ = Math.floor(center.z + radius);
    const r2 = radius * radius;
    for (let z = minZ; z <= maxZ; z++) {
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          if (!this.world.isSolid(x, y, z)) {
            continue;
          }
          const cx = clamp(center.x, x, x + 1);
          const cy = clamp(center.y, y, y + 1);
          const cz = clamp(center.z, z, z + 1);
          const dx = center.x - cx;
          const dy = center.y - cy;
          const dz = center.z - cz;
          if (dx * dx + dy * dy + dz * dz < r2) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private findStand(nx: number, ny: number, nz: number): THREE.Vector3 {
    const dir = new THREE.Vector3(nx, ny, nz).normalize();
    for (let r = 56; r > 10; r -= 0.15) {
      const p = dir.clone().multiplyScalar(r);
      if (this.world.isSolidAtPoint(p.x, p.y, p.z)) {
        const stand = dir.clone().multiplyScalar(r + 0.55);
        if (!this.collides(stand)) {
          return stand;
        }
      }
    }
    return dir.multiplyScalar(43);
  }
}
