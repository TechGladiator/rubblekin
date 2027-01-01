import {
  PLANET_RADIUS,
  VOXEL_AIR,
  VOXEL_CORE,
  VOXEL_CRUST,
  VOXEL_MANTLE,
  WORLD_SEED,
} from "./constants";
import { fbm3, hash01 } from "./noise";

type Crater = { x: number; y: number; z: number; radius: number; depth: number };

const CRATERS: Crater[] = makeCraters();

function makeCraters(): Crater[] {
  const craters: Crater[] = [];
  for (let i = 0; i < 9; i++) {
    const u = hash01(i * 3 + 1) * 2 - 1;
    const theta = hash01(i * 3 + 2) * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    craters.push({
      x: s * Math.cos(theta),
      y: u,
      z: s * Math.sin(theta),
      radius: 0.18 + hash01(i * 3 + 3) * 0.22,
      depth: 2.2 + hash01(i * 11 + 5) * 3.4,
    });
  }
  return craters;
}

export function surfaceRadius(nx: number, ny: number, nz: number): number {
  const hills = (fbm3(nx * 2.4, ny * 2.4, nz * 2.4, 4, WORLD_SEED) - 0.5) * 7.2;
  const ridges = (fbm3(nx * 6.1, ny * 6.1, nz * 6.1, 3, WORLD_SEED + 19) - 0.5) * 2.4;
  let radius = PLANET_RADIUS + hills + ridges;
  for (const crater of CRATERS) {
    const dot = nx * crater.x + ny * crater.y + nz * crater.z;
    const ang = Math.acos(Math.min(1, Math.max(-1, dot)));
    if (ang < crater.radius) {
      const t = 1 - ang / crater.radius;
      radius -= crater.depth * t * t;
    }
  }
  return Math.min(46.5, Math.max(33, radius));
}

export function voxelAtWorld(wx: number, wy: number, wz: number): number {
  const x = wx + 0.5;
  const y = wy + 0.5;
  const z = wz + 0.5;
  const dist = Math.hypot(x, y, z);
  if (dist < 1e-5) {
    return VOXEL_CORE;
  }
  const inv = 1 / dist;
  const radius = surfaceRadius(x * inv, y * inv, z * inv);
  if (dist > radius) {
    return VOXEL_AIR;
  }
  if (dist > radius - 2.4) {
    return VOXEL_CRUST;
  }
  if (dist > radius - 9) {
    return VOXEL_MANTLE;
  }
  return VOXEL_CORE;
}
