import {
  CHUNK_SIZE,
  PADDED_SIZE,
  VOXEL_AIR,
  WORLD_MAX,
  WORLD_MIN,
} from "./constants";
import { voxelAtWorld } from "./generate";

export type ChunkKey = string;

export type Chunk = {
  cx: number;
  cy: number;
  cz: number;
  key: ChunkKey;
  data: Uint8Array;
  dirty: boolean;
  empty: boolean;
};

export function chunkKey(cx: number, cy: number, cz: number): ChunkKey {
  return `${cx},${cy},${cz}`;
}

export function worldToChunk(w: number): number {
  return Math.floor(w / CHUNK_SIZE);
}

export function localCoord(w: number): number {
  return ((w % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
}

function voxelIndex(lx: number, ly: number, lz: number): number {
  return lx + ly * CHUNK_SIZE + lz * CHUNK_SIZE * CHUNK_SIZE;
}

export class VoxelWorld {
  readonly chunks = new Map<ChunkKey, Chunk>();

  generate(): void {
    const minC = worldToChunk(WORLD_MIN);
    const maxC = worldToChunk(WORLD_MAX - 1);
    for (let cz = minC; cz <= maxC; cz++) {
      for (let cy = minC; cy <= maxC; cy++) {
        for (let cx = minC; cx <= maxC; cx++) {
          const data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE);
          let solid = 0;
          for (let lz = 0; lz < CHUNK_SIZE; lz++) {
            for (let ly = 0; ly < CHUNK_SIZE; ly++) {
              for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                const wx = cx * CHUNK_SIZE + lx;
                const wy = cy * CHUNK_SIZE + ly;
                const wz = cz * CHUNK_SIZE + lz;
                const v = voxelAtWorld(wx, wy, wz);
                data[voxelIndex(lx, ly, lz)] = v;
                if (v !== VOXEL_AIR) {
                  solid++;
                }
              }
            }
          }
          if (solid === 0) {
            continue;
          }
          const key = chunkKey(cx, cy, cz);
          this.chunks.set(key, {
            cx,
            cy,
            cz,
            key,
            data,
            dirty: true,
            empty: false,
          });
        }
      }
    }
  }

  getVoxel(wx: number, wy: number, wz: number): number {
    if (wx < WORLD_MIN || wy < WORLD_MIN || wz < WORLD_MIN) {
      return VOXEL_AIR;
    }
    if (wx >= WORLD_MAX || wy >= WORLD_MAX || wz >= WORLD_MAX) {
      return VOXEL_AIR;
    }
    const cx = worldToChunk(wx);
    const cy = worldToChunk(wy);
    const cz = worldToChunk(wz);
    const chunk = this.chunks.get(chunkKey(cx, cy, cz));
    if (!chunk) {
      return VOXEL_AIR;
    }
    return chunk.data[voxelIndex(localCoord(wx), localCoord(wy), localCoord(wz))] ?? VOXEL_AIR;
  }

  isSolid(wx: number, wy: number, wz: number): boolean {
    return this.getVoxel(wx, wy, wz) !== VOXEL_AIR;
  }

  isSolidAtPoint(x: number, y: number, z: number): boolean {
    return this.isSolid(Math.floor(x), Math.floor(y), Math.floor(z));
  }

  setVoxel(wx: number, wy: number, wz: number, value: number): boolean {
    const cx = worldToChunk(wx);
    const cy = worldToChunk(wy);
    const cz = worldToChunk(wz);
    const key = chunkKey(cx, cy, cz);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      if (value === VOXEL_AIR) {
        return false;
      }
      chunk = {
        cx,
        cy,
        cz,
        key,
        data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE),
        dirty: true,
        empty: true,
      };
      this.chunks.set(key, chunk);
    }
    const idx = voxelIndex(localCoord(wx), localCoord(wy), localCoord(wz));
    if (chunk.data[idx] === value) {
      return false;
    }
    chunk.data[idx] = value;
    chunk.dirty = true;
    chunk.empty = false;
    return true;
  }

  carveSphere(
    x: number,
    y: number,
    z: number,
    radius: number,
  ): { removed: Array<[number, number, number, number]>; dirty: Set<ChunkKey> } {
    const removed: Array<[number, number, number, number]> = [];
    const dirty = new Set<ChunkKey>();
    const r = Math.ceil(radius);
    const minX = Math.floor(x - r);
    const maxX = Math.floor(x + r);
    const minY = Math.floor(y - r);
    const maxY = Math.floor(y + r);
    const minZ = Math.floor(z - r);
    const maxZ = Math.floor(z + r);
    const r2 = radius * radius;

    for (let wz = minZ; wz <= maxZ; wz++) {
      for (let wy = minY; wy <= maxY; wy++) {
        for (let wx = minX; wx <= maxX; wx++) {
          const dx = wx + 0.5 - x;
          const dy = wy + 0.5 - y;
          const dz = wz + 0.5 - z;
          if (dx * dx + dy * dy + dz * dz > r2) {
            continue;
          }
          const prev = this.getVoxel(wx, wy, wz);
          if (prev === VOXEL_AIR) {
            continue;
          }
          this.setVoxel(wx, wy, wz, VOXEL_AIR);
          removed.push([wx, wy, wz, prev]);
          this.markDirtyAround(wx, wy, wz, dirty);
        }
      }
    }
    return { removed, dirty };
  }

  markDirtyAround(wx: number, wy: number, wz: number, dirty: Set<ChunkKey>): void {
    const cx = worldToChunk(wx);
    const cy = worldToChunk(wy);
    const cz = worldToChunk(wz);
    dirty.add(chunkKey(cx, cy, cz));
    const lx = localCoord(wx);
    const ly = localCoord(wy);
    const lz = localCoord(wz);
    if (lx === 0) dirty.add(chunkKey(cx - 1, cy, cz));
    if (lx === CHUNK_SIZE - 1) dirty.add(chunkKey(cx + 1, cy, cz));
    if (ly === 0) dirty.add(chunkKey(cx, cy - 1, cz));
    if (ly === CHUNK_SIZE - 1) dirty.add(chunkKey(cx, cy + 1, cz));
    if (lz === 0) dirty.add(chunkKey(cx, cy, cz - 1));
    if (lz === CHUNK_SIZE - 1) dirty.add(chunkKey(cx, cy, cz + 1));
  }

  buildPadded(cx: number, cy: number, cz: number): Uint8Array {
    const padded = new Uint8Array(PADDED_SIZE * PADDED_SIZE * PADDED_SIZE);
    const originX = cx * CHUNK_SIZE;
    const originY = cy * CHUNK_SIZE;
    const originZ = cz * CHUNK_SIZE;
    for (let z = -1; z <= CHUNK_SIZE; z++) {
      for (let y = -1; y <= CHUNK_SIZE; y++) {
        for (let x = -1; x <= CHUNK_SIZE; x++) {
          const v = this.getVoxel(originX + x, originY + y, originZ + z);
          padded[x + 1 + (y + 1) * PADDED_SIZE + (z + 1) * PADDED_SIZE * PADDED_SIZE] = v;
        }
      }
    }
    return padded;
  }

  refreshEmpty(chunk: Chunk): void {
    for (let i = 0; i < chunk.data.length; i++) {
      if (chunk.data[i] !== VOXEL_AIR) {
        chunk.empty = false;
        return;
      }
    }
    chunk.empty = true;
  }
}

export function raycastVoxel(
  world: VoxelWorld,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
): { hit: boolean; x: number; y: number; z: number; px: number; py: number; pz: number; dist: number } {
  const len = Math.hypot(dx, dy, dz) || 1;
  dx /= len;
  dy /= len;
  dz /= len;

  let x = Math.floor(ox);
  let y = Math.floor(oy);
  let z = Math.floor(oz);

  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Number.POSITIVE_INFINITY;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Number.POSITIVE_INFINITY;
  const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dz) : Number.POSITIVE_INFINITY;

  const nextBoundary = (p: number, step: number): number => {
    if (step > 0) return Math.floor(p) + 1 - p;
    if (step < 0) return p - Math.floor(p);
    return Number.POSITIVE_INFINITY;
  };

  let tMaxX = stepX !== 0 ? nextBoundary(ox, stepX) * tDeltaX : Number.POSITIVE_INFINITY;
  let tMaxY = stepY !== 0 ? nextBoundary(oy, stepY) * tDeltaY : Number.POSITIVE_INFINITY;
  let tMaxZ = stepZ !== 0 ? nextBoundary(oz, stepZ) * tDeltaZ : Number.POSITIVE_INFINITY;

  let dist = 0;
  for (let i = 0; i < 256; i++) {
    if (world.isSolid(x, y, z)) {
      return {
        hit: true,
        x,
        y,
        z,
        px: ox + dx * dist,
        py: oy + dy * dist,
        pz: oz + dz * dist,
        dist,
      };
    }
    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) {
        dist = tMaxX;
        x += stepX;
        tMaxX += tDeltaX;
      } else {
        dist = tMaxZ;
        z += stepZ;
        tMaxZ += tDeltaZ;
      }
    } else if (tMaxY < tMaxZ) {
      dist = tMaxY;
      y += stepY;
      tMaxY += tDeltaY;
    } else {
      dist = tMaxZ;
      z += stepZ;
      tMaxZ += tDeltaZ;
    }
    if (dist > maxDist) {
      break;
    }
  }

  return { hit: false, x, y, z, px: ox + dx * maxDist, py: oy + dy * maxDist, pz: oz + dz * maxDist, dist: maxDist };
}

export function findSurfacePoint(
  world: VoxelWorld,
  nx: number,
  ny: number,
  nz: number,
): { x: number; y: number; z: number } {
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  for (let r = 56; r > 8; r -= 0.2) {
    const x = nx * r;
    const y = ny * r;
    const z = nz * r;
    if (world.isSolidAtPoint(x, y, z)) {
      return { x: nx * (r + 0.35), y: ny * (r + 0.35), z: nz * (r + 0.35) };
    }
  }
  return { x: nx * 42, y: ny * 42, z: nz * 42 };
}
