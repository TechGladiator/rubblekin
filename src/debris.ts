import * as THREE from "three";
import { VoxelWorld } from "./voxel/world";

const POOL = 320;
const GRAVITY = 26;

type Debris = {
  alive: boolean;
  resting: boolean;
  age: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  material: number;
};

export class DebrisPool {
  readonly mesh: THREE.InstancedMesh;
  private readonly items: Debris[] = [];
  private cursor = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(private readonly world: VoxelWorld) {
    const geo = new THREE.BoxGeometry(0.38, 0.38, 0.38);
    const mat = new THREE.MeshLambertMaterial({ color: 0x9a8b78, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, POOL);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < POOL; i++) {
      this.items.push({
        alive: false,
        resting: false,
        age: 0,
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        material: 1,
      });
      this.mesh.setMatrixAt(i, this.hidden);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  get count(): number {
    let n = 0;
    for (const item of this.items) {
      if (item.alive) n++;
    }
    return n;
  }

  spawnFromRemoved(removed: Array<[number, number, number, number]>, burst: number): void {
    if (removed.length === 0) {
      return;
    }
    const stride = Math.max(1, Math.floor(removed.length / Math.max(4, burst)));
    for (let i = 0; i < removed.length; i += stride) {
      const [wx, wy, wz, material] = removed[i];
      this.spawn(wx + 0.5, wy + 0.5, wz + 0.5, material);
    }
  }

  spawn(x: number, y: number, z: number, material: number): void {
    const item = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % POOL;
    item.alive = true;
    item.resting = false;
    item.age = 0;
    item.material = material;
    item.position.set(x, y, z);
    const up = item.position.clone().normalize();
    item.velocity
      .copy(up)
      .multiplyScalar(4 + Math.random() * 5)
      .add(
        new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(6),
      );
    item.spin.set(Math.random() * 4, Math.random() * 4, Math.random() * 4);
  }

  update(dt: number): void {
    for (let i = 0; i < POOL; i++) {
      const item = this.items[i];
      if (!item.alive) {
        this.mesh.setMatrixAt(i, this.hidden);
        continue;
      }
      item.age += dt;
      if (!item.resting) {
        const up = item.position.clone().normalize();
        item.velocity.addScaledVector(up, -GRAVITY * dt);
        item.position.addScaledVector(item.velocity, dt);
        if (this.world.isSolidAtPoint(item.position.x, item.position.y, item.position.z) || this.nearSurface(item.position)) {
          this.restOnSurface(item);
        }
        if (item.position.length() < 6) {
          item.alive = false;
        }
      }
      this.dummy.position.copy(item.position);
      this.dummy.rotation.set(item.spin.x * item.age, item.spin.y * item.age, item.spin.z * item.age);
      if (item.resting) {
        this.dummy.rotation.set(0, 0, 0);
      }
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  collectNearbyResting(origin: THREE.Vector3, radius: number, max: number): THREE.Vector3[] {
    const found: Array<{ i: number; d: number }> = [];
    for (let i = 0; i < POOL; i++) {
      const item = this.items[i];
      if (!item.alive || !item.resting) continue;
      const d = item.position.distanceTo(origin);
      if (d <= radius) {
        found.push({ i, d });
      }
    }
    found.sort((a, b) => a.d - b.d);
    const picked: THREE.Vector3[] = [];
    for (const entry of found.slice(0, max)) {
      const item = this.items[entry.i];
      picked.push(item.position.clone());
      item.alive = false;
      item.resting = false;
    }
    return picked;
  }

  private nearSurface(pos: THREE.Vector3): boolean {
    const up = pos.clone().normalize();
    const below = pos.clone().addScaledVector(up, -0.28);
    return this.world.isSolidAtPoint(below.x, below.y, below.z);
  }

  private restOnSurface(item: Debris): void {
    const up = item.position.clone().normalize();
    for (let i = 0; i < 24; i++) {
      if (!this.world.isSolidAtPoint(item.position.x, item.position.y, item.position.z)) {
        const below = item.position.clone().addScaledVector(up, -0.22);
        if (this.world.isSolidAtPoint(below.x, below.y, below.z)) {
          break;
        }
        item.position.addScaledVector(up, -0.12);
      } else {
        item.position.addScaledVector(up, 0.12);
      }
    }
    item.position.addScaledVector(up, 0.2);
    item.velocity.set(0, 0, 0);
    item.resting = true;
  }
}
