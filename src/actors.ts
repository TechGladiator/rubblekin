import * as THREE from "three";
import { VoxelWorld, findSurfacePoint } from "./voxel/world";
import { DebrisPool } from "./debris";
import { Player } from "./player";

const ALLY_CAP = 6;
const ALLY_LIFE = 20;
const WAKE_COOLDOWN = 1.4;
const ENEMY_COUNT = 5;

type Ally = {
  group: THREE.Group;
  position: THREE.Vector3;
  life: number;
  attackCd: number;
};

export type Enemy = {
  group: THREE.Group;
  position: THREE.Vector3;
  hp: number;
  alive: boolean;
  hitFlash: number;
};

function blockFigure(color: number, accent: number): THREE.Group {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 1.15, 0.6),
    new THREE.MeshLambertMaterial({ color, flatShading: true }),
  );
  body.position.y = 0.9;
  const head = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.55, 0.55),
    new THREE.MeshLambertMaterial({ color: accent, flatShading: true }),
  );
  head.position.y = 1.75;
  const legL = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.55, 0.28),
    new THREE.MeshLambertMaterial({ color, flatShading: true }),
  );
  legL.position.set(-0.24, 0.28, 0);
  const legR = legL.clone();
  legR.position.x = 0.18;
  group.add(body, head, legL, legR);
  return group;
}

function orientOnSurface(group: THREE.Group, position: THREE.Vector3, face: THREE.Vector3): void {
  const up = position.clone().normalize();
  group.position.copy(position);
  const look = face.clone().addScaledVector(up, -face.dot(up));
  if (look.lengthSq() < 1e-6) {
    look.set(0, 0, -1).addScaledVector(up, up.z);
  }
  look.normalize();
  group.up.copy(up);
  group.lookAt(position.clone().add(look));
}

function moveOnSurface(world: VoxelWorld, position: THREE.Vector3, target: THREE.Vector3, speed: number, dt: number): void {
  const up = position.clone().normalize();
  const to = target.clone().sub(position);
  to.addScaledVector(up, -to.dot(up));
  if (to.lengthSq() > 1e-6) {
    to.normalize();
    position.addScaledVector(to, speed * dt);
  }
  const dir = position.clone().normalize();
  const stand = findSurfacePoint(world, dir.x, dir.y, dir.z);
  position.set(stand.x, stand.y, stand.z);
}

export class AllySystem {
  readonly group = new THREE.Group();
  private readonly allies: Ally[] = [];
  cooldown = 0;
  lastWakeCount = 0;

  constructor(
    private readonly world: VoxelWorld,
    private readonly debris: DebrisPool,
  ) {}

  get count(): number {
    return this.allies.length;
  }

  tryWake(player: Player): number {
    if (this.cooldown > 0) {
      return 0;
    }
    const room = ALLY_CAP - this.allies.length;
    if (room <= 0) {
      return 0;
    }
    const spots = this.debris.collectNearbyResting(player.position, 16, room);
    for (const spot of spots) {
      const figure = blockFigure(0x7f93a8, 0xd9c7a4);
      this.group.add(figure);
      this.allies.push({
        group: figure,
        position: spot.clone(),
        life: ALLY_LIFE,
        attackCd: 0,
      });
    }
    if (spots.length > 0) {
      this.cooldown = WAKE_COOLDOWN;
    }
    this.lastWakeCount = spots.length;
    return spots.length;
  }

  update(dt: number, player: Player, enemies: Enemy[]): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    for (let i = this.allies.length - 1; i >= 0; i--) {
      const ally = this.allies[i];
      ally.life -= dt;
      ally.attackCd = Math.max(0, ally.attackCd - dt);
      if (ally.life <= 0) {
        this.crumble(ally);
        this.allies.splice(i, 1);
        continue;
      }

      let targetEnemy: Enemy | null = null;
      let best = 18;
      for (const enemy of enemies) {
        if (!enemy.alive) continue;
        const d = enemy.position.distanceTo(ally.position);
        if (d < best) {
          best = d;
          targetEnemy = enemy;
        }
      }

      const follow = player.position;
      if (targetEnemy) {
        moveOnSurface(this.world, ally.position, targetEnemy.position, 7.5, dt);
        orientOnSurface(ally.group, ally.position, targetEnemy.position.clone().sub(ally.position));
        if (best < 1.7 && ally.attackCd <= 0) {
          targetEnemy.hp -= 1;
          targetEnemy.hitFlash = 0.15;
          ally.attackCd = 0.55;
          if (targetEnemy.hp <= 0) {
            targetEnemy.alive = false;
            targetEnemy.group.visible = false;
          }
        }
      } else {
        const dist = ally.position.distanceTo(follow);
        if (dist > 3.2) {
          moveOnSurface(this.world, ally.position, follow, 8.5, dt);
        } else {
          const dir = ally.position.clone().normalize();
          const stand = findSurfacePoint(this.world, dir.x, dir.y, dir.z);
          ally.position.set(stand.x, stand.y, stand.z);
        }
        orientOnSurface(ally.group, ally.position, follow.clone().sub(ally.position));
      }
    }
  }

  private crumble(ally: Ally): void {
    this.group.remove(ally.group);
    ally.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mat = obj.material;
        if (Array.isArray(mat)) {
          for (const m of mat) m.dispose();
        } else {
          mat.dispose();
        }
      }
    });
    this.debris.spawn(ally.position.x, ally.position.y, ally.position.z, 1);
    this.debris.spawn(ally.position.x + 0.2, ally.position.y, ally.position.z, 1);
  }
}

export class EnemySystem {
  readonly group = new THREE.Group();
  readonly enemies: Enemy[] = [];

  constructor(private readonly world: VoxelWorld) {}

  spawn(): void {
    const dirs = [
      [0.28, 0.92, 0.18],
      [-0.32, 0.88, 0.22],
      [0.2, -0.3, 1],
      [-0.4, 0.8, -0.5],
      [0.6, -0.7, -0.4],
    ];
    for (let i = 0; i < ENEMY_COUNT; i++) {
      const [x, y, z] = dirs[i];
      const stand = findSurfacePoint(this.world, x, y, z);
      const figure = blockFigure(0xc44a3a, 0x7a241c);
      this.group.add(figure);
      const enemy: Enemy = {
        group: figure,
        position: new THREE.Vector3(stand.x, stand.y, stand.z),
        hp: 4,
        alive: true,
        hitFlash: 0,
      };
      this.enemies.push(enemy);
      orientOnSurface(figure, enemy.position, new THREE.Vector3(0, 1, 0));
    }
  }

  update(dt: number, player: Player): void {
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
      if (enemy.position.distanceTo(player.position) > 2.1) {
        moveOnSurface(this.world, enemy.position, player.position, 4.2, dt);
      } else {
        const dir = enemy.position.clone().normalize();
        const stand = findSurfacePoint(this.world, dir.x, dir.y, dir.z);
        enemy.position.set(stand.x, stand.y, stand.z);
      }
      orientOnSurface(enemy.group, enemy.position, player.position.clone().sub(enemy.position));
      enemy.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshLambertMaterial) {
          obj.material.emissive.setHex(enemy.hitFlash > 0 ? 0x662222 : 0x000000);
        }
      });
    }
  }

  hitScan(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): Enemy | null {
    let best: Enemy | null = null;
    let bestT = maxDist;
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const center = enemy.position.clone().addScaledVector(enemy.position.clone().normalize(), 0.9);
      const oc = origin.clone().sub(center);
      const b = oc.dot(dir);
      const c = oc.dot(oc) - 0.85 * 0.85;
      const disc = b * b - c;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t > 0 && t < bestT) {
        bestT = t;
        best = enemy;
      }
    }
    return best;
  }

  damage(enemy: Enemy, amount: number): void {
    enemy.hp -= amount;
    enemy.hitFlash = 0.18;
    if (enemy.hp <= 0) {
      enemy.alive = false;
      enemy.group.visible = false;
    }
  }
}
