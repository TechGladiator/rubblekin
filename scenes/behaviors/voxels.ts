import type { Behavior, SpawnMesh } from "@argus/api"

const RADIUS = 40
const CHUNK = 16
const VOXEL = 0.25
const GRID = 96
const ORIGIN = 48
const CX = 0
const CY = 12
const CZ = 0
const SHOT_R = 3.2
const BLAST_R = 6.5
const MESH_PER_TICK = 1
const COLLIDER_PER_TICK = 1

type VoxelState = {
  voxels: Uint8Array
  chunks: string[]
  meshQueue: string[]
  colliderQueue: string[]
  lastTickMs: number
  worstTickMs: number
  carveTicks: number
  lastCarveFrames: number
  carves: number
  built: boolean
  label: string
}

function at(x: number, y: number, z: number): number {
  return x + ORIGIN + (y + ORIGIN) * GRID + (z + ORIGIN) * GRID * GRID
}

function occupied(voxels: Uint8Array, x: number, y: number, z: number): boolean {
  if (x < -ORIGIN || y < -ORIGIN || z < -ORIGIN) return false
  if (x >= GRID - ORIGIN || y >= GRID - ORIGIN || z >= GRID - ORIGIN) return false
  return voxels[x + ORIGIN + (y + ORIGIN) * GRID + (z + ORIGIN) * GRID * GRID] === 1
}

function chunkKey(cx: number, cy: number, cz: number): string {
  return "chunk_" + cx + "_" + cy + "_" + cz
}

function voxelToChunk(v: number): number {
  return Math.floor((v + ORIGIN) / CHUNK)
}

function fillSphere(voxels: Uint8Array): void {
  const r2 = RADIUS * RADIUS
  for (let z = -RADIUS; z <= RADIUS; z++) {
    const z2 = z * z
    const zOff = (z + ORIGIN) * GRID * GRID
    for (let y = -RADIUS; y <= RADIUS; y++) {
      const y2 = y * y
      const yOff = (y + ORIGIN) * GRID
      for (let x = -RADIUS; x <= RADIUS; x++) {
        if (x * x + y2 + z2 <= r2) voxels[x + ORIGIN + yOff + zOff] = 1
      }
    }
  }
}

function markDirty(dirty: Set<string>, x: number, y: number, z: number): void {
  const cx = voxelToChunk(x)
  const cy = voxelToChunk(y)
  const cz = voxelToChunk(z)
  dirty.add(chunkKey(cx, cy, cz))
  const lx = (x + ORIGIN) % CHUNK
  const ly = (y + ORIGIN) % CHUNK
  const lz = (z + ORIGIN) % CHUNK
  if (lx === 0) dirty.add(chunkKey(cx - 1, cy, cz))
  if (lx === CHUNK - 1) dirty.add(chunkKey(cx + 1, cy, cz))
  if (ly === 0) dirty.add(chunkKey(cx, cy - 1, cz))
  if (ly === CHUNK - 1) dirty.add(chunkKey(cx, cy + 1, cz))
  if (lz === 0) dirty.add(chunkKey(cx, cy, cz - 1))
  if (lz === CHUNK - 1) dirty.add(chunkKey(cx, cy, cz + 1))
}

function carveSphere(state: VoxelState, wx: number, wy: number, wz: number, radius: number): Set<string> {
  const dirty = new Set<string>()
  const vx = Math.floor((wx - CX) / VOXEL)
  const vy = Math.floor((wy - CY) / VOXEL)
  const vz = Math.floor((wz - CZ) / VOXEL)
  const r = Math.ceil(radius)
  const r2 = radius * radius
  const voxels = state.voxels
  for (let z = vz - r; z <= vz + r; z++) {
    for (let y = vy - r; y <= vy + r; y++) {
      for (let x = vx - r; x <= vx + r; x++) {
        const dx = x - vx
        const dy = y - vy
        const dz = z - vz
        if (dx * dx + dy * dy + dz * dz > r2) continue
        if (!occupied(voxels, x, y, z)) continue
        voxels[at(x, y, z)] = 0
        markDirty(dirty, x, y, z)
      }
    }
  }
  return dirty
}

function meshChunk(voxels: Uint8Array, cx: number, cy: number, cz: number): SpawnMesh | null {
  const positions: number[] = []
  const normals: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const x0 = cx * CHUNK - ORIGIN
  const y0 = cy * CHUNK - ORIGIN
  const z0 = cz * CHUNK - ORIGIN
  for (let z = z0; z < z0 + CHUNK; z++) {
    for (let y = y0; y < y0 + CHUNK; y++) {
      for (let x = x0; x < x0 + CHUNK; x++) {
        const i = x + ORIGIN + (y + ORIGIN) * GRID + (z + ORIGIN) * GRID * GRID
        if (voxels[i] !== 1) continue
        const shade = 0.42 + 0.18 * ((y + RADIUS) / (RADIUS * 2))
        const cr = shade
        const cg = shade * 0.92
        const cb = shade * 0.78
        const solidPx = x + 1 < GRID - ORIGIN && voxels[i + 1] === 1
        const solidNx = x - 1 >= -ORIGIN && voxels[i - 1] === 1
        const solidPy = y + 1 < GRID - ORIGIN && voxels[i + GRID] === 1
        const solidNy = y - 1 >= -ORIGIN && voxels[i - GRID] === 1
        const solidPz = z + 1 < GRID - ORIGIN && voxels[i + GRID * GRID] === 1
        const solidNz = z - 1 >= -ORIGIN && voxels[i - GRID * GRID] === 1
        if (!solidPx) addFace(positions, normals, colors, indices, x, y, z, 1, 0, 0, cr, cg, cb, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1)
        if (!solidNx) addFace(positions, normals, colors, indices, x, y, z, -1, 0, 0, cr, cg, cb, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 0, 0)
        if (!solidPy) addFace(positions, normals, colors, indices, x, y, z, 0, 1, 0, cr, cg, cb, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0)
        if (!solidNy) addFace(positions, normals, colors, indices, x, y, z, 0, -1, 0, cr, cg, cb, 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1)
        if (!solidPz) addFace(positions, normals, colors, indices, x, y, z, 0, 0, 1, cr, cg, cb, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1)
        if (!solidNz) addFace(positions, normals, colors, indices, x, y, z, 0, 0, -1, cr, cg, cb, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0)
      }
    }
  }
  if (indices.length === 0) return null
  return { positions, normals, colors, indices }
}

function addFace(
  positions: number[],
  normals: number[],
  colors: number[],
  indices: number[],
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  cr: number,
  cg: number,
  cb: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  dx: number,
  dy: number,
  dz: number,
): void {
  const base = positions.length / 3
  positions.push(CX + (x + ax) * VOXEL, CY + (y + ay) * VOXEL, CZ + (z + az) * VOXEL)
  positions.push(CX + (x + bx) * VOXEL, CY + (y + by) * VOXEL, CZ + (z + bz) * VOXEL)
  positions.push(CX + (x + cx) * VOXEL, CY + (y + cy) * VOXEL, CZ + (z + cz) * VOXEL)
  positions.push(CX + (x + dx) * VOXEL, CY + (y + dy) * VOXEL, CZ + (z + dz) * VOXEL)
  for (let i = 0; i < 4; i++) {
    normals.push(nx, ny, nz)
    colors.push(cr, cg, cb, 1)
  }
  indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
}

function chunkCenter(key: string): [number, number, number] {
  const parts = key.split("_")
  const cx = Number(parts[1])
  const cy = Number(parts[2])
  const cz = Number(parts[3])
  return [
    CX + (cx * CHUNK - ORIGIN + CHUNK * 0.5) * VOXEL,
    CY + (cy * CHUNK - ORIGIN + CHUNK * 0.5) * VOXEL,
    CZ + (cz * CHUNK - ORIGIN + CHUNK * 0.5) * VOXEL,
  ]
}

function queueScore(ctx: any, key: string): number {
  const c = chunkCenter(key)
  const p = ctx.entity.position as [number, number, number]
  const dx = c[0] - p[0]
  const dy = c[1] - p[1]
  const dz = c[2] - p[2]
  const dist = dx * dx + dy * dy + dz * dz
  let behind = 0
  const cam = ctx.camera
  const forward = cam && (cam.forward || cam.dir)
  if (forward && forward.length >= 3) {
    const dot = dx * forward[0] + dy * forward[1] + dz * forward[2]
    if (dot < 0) behind = 1
  } else if (dz > 0) {
    behind = 1
  }
  return behind * 1e9 + dist
}

function sortQueue(ctx: any, queue: string[]): void {
  queue.sort((a, b) => queueScore(ctx, a) - queueScore(ctx, b))
}

function enqueue(queue: string[], key: string): void {
  if (queue.indexOf(key) < 0) queue.push(key)
}

function hideChunk(ctx: any, key: string): void {
  const ent = ctx.world.find(key)
  if (ent) ent.set("mesh", { visible: false })
}

function dropChunk(ctx: any, key: string): void {
  const ent = ctx.world.find(key)
  if (ent) ent.despawn()
  const live = ctx.state.chunks as string[]
  const i = live.indexOf(key)
  if (i >= 0) live.splice(i, 1)
}

function spawnChunk(ctx: any, key: string, like: string, mesh: SpawnMesh): void {
  dropChunk(ctx, key)
  ctx.world.spawn({ like, id: key, position: [0, 0, 0], mesh })
  ;(ctx.state.chunks as string[]).push(key)
}

function remeshOne(ctx: any, key: string): void {
  const parts = key.split("_")
  const mesh = meshChunk(ctx.state.voxels as Uint8Array, Number(parts[1]), Number(parts[2]), Number(parts[3]))
  if (!mesh) {
    dropChunk(ctx, key)
    return
  }
  spawnChunk(ctx, key, "chunk-visual", mesh)
  enqueue(ctx.state.colliderQueue as string[], key)
}

function collideOne(ctx: any, key: string): void {
  const parts = key.split("_")
  const mesh = meshChunk(ctx.state.voxels as Uint8Array, Number(parts[1]), Number(parts[2]), Number(parts[3]))
  if (!mesh) {
    dropChunk(ctx, key)
    return
  }
  spawnChunk(ctx, key, "chunk-proto", mesh)
}

function queuesBusy(state: VoxelState): boolean {
  return state.meshQueue.length > 0 || state.colliderQueue.length > 0
}

function pumpQueues(ctx: any): void {
  const state = ctx.state as VoxelState
  const t0 = ctx.debug.wallMs()
  sortQueue(ctx, state.meshQueue)
  let meshed = 0
  while (state.meshQueue.length > 0 && meshed < MESH_PER_TICK) {
    const key = state.meshQueue.shift() as string
    remeshOne(ctx, key)
    meshed += 1
  }
  sortQueue(ctx, state.colliderQueue)
  let collided = 0
  while (state.colliderQueue.length > 0 && collided < COLLIDER_PER_TICK && meshed === 0) {
    const key = state.colliderQueue.shift() as string
    if (state.meshQueue.indexOf(key) >= 0) continue
    collideOne(ctx, key)
    collided += 1
  }
  const ms = ctx.debug.wallMs() - t0
  state.lastTickMs = ms
  if (ms > state.worstTickMs) state.worstTickMs = ms
  if (state.carves > 0 || state.built) state.carveTicks += 1
}

function occupiedChunkKeys(): string[] {
  const keys: string[] = []
  const minC = voxelToChunk(-RADIUS)
  const maxC = voxelToChunk(RADIUS)
  const r2 = RADIUS * RADIUS
  for (let cz = minC; cz <= maxC; cz++) {
    for (let cy = minC; cy <= maxC; cy++) {
      for (let cx = minC; cx <= maxC; cx++) {
        const x0 = cx * CHUNK - ORIGIN
        const y0 = cy * CHUNK - ORIGIN
        const z0 = cz * CHUNK - ORIGIN
        const x1 = x0 + CHUNK - 1
        const y1 = y0 + CHUNK - 1
        const z1 = z0 + CHUNK - 1
        const nx = x0 > 0 ? x0 : x1 < 0 ? x1 : 0
        const ny = y0 > 0 ? y0 : y1 < 0 ? y1 : 0
        const nz = z0 > 0 ? z0 : z1 < 0 ? z1 : 0
        if (nx * nx + ny * ny + nz * nz <= r2) keys.push(chunkKey(cx, cy, cz))
      }
    }
  }
  return keys
}

function blastPoints(count: number): Array<[number, number, number]> {
  const pts: Array<[number, number, number]> = []
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const y = ((i % 3) - 1) * 0.35
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    pts.push([
      CX + Math.cos(a) * r * RADIUS * VOXEL,
      CY + y * RADIUS * VOXEL,
      CZ + Math.sin(a) * r * RADIUS * VOXEL,
    ])
  }
  return pts
}

function queueCarve(ctx: any, dirty: Set<string>, label: string): void {
  const state = ctx.state as VoxelState
  for (const key of dirty) {
    hideChunk(ctx, key)
    enqueue(state.meshQueue, key)
    const ci = state.colliderQueue.indexOf(key)
    if (ci >= 0) state.colliderQueue.splice(ci, 1)
  }
  state.carves += 1
  state.carveTicks = 1
  state.label = label
  showStats(ctx, "Remeshing  " + state.meshQueue.length + " mesh  " + state.colliderQueue.length + " collider")
}

function explodeAt(ctx: any, points: Array<[number, number, number]>, label: string): void {
  const dirty = new Set<string>()
  const state = ctx.state as VoxelState
  for (const p of points) {
    const carved = carveSphere(state, p[0], p[1], p[2], BLAST_R)
    for (const key of carved) dirty.add(key)
  }
  queueCarve(ctx, dirty, label)
}

function showStats(ctx: any, line: string): void {
  ctx.ui.set("hud:stats", "text", line)
}

function chunkHit(hit: { entity?: { id?: string }; point: [number, number, number] } | null): [number, number, number] | null {
  if (!hit || !hit.entity || typeof hit.entity.id !== "string") return null
  return hit.entity.id.startsWith("chunk_") ? hit.point : null
}

function aimShot(ctx: any): [number, number, number] | null {
  const size = ctx.camera.viewSize
  if (size) {
    const ray = ctx.camera.screenToRay(size.pixelWidth * 0.5, size.pixelHeight * 0.5)
    if (ray) {
      const hit = chunkHit(ctx.world.raycast(ray.origin, ray.dir, 120, { exclude: ctx.entity }))
      if (hit) return hit
    }
    const up = ctx.camera.screenToRay(size.pixelWidth * 0.5, size.pixelHeight * 0.28)
    if (up) {
      const hit = chunkHit(ctx.world.raycast(up.origin, up.dir, 120, { exclude: ctx.entity }))
      if (hit) return hit
    }
  }
  const eye: [number, number, number] = [ctx.entity.position[0], ctx.entity.position[1] + 1.65, ctx.entity.position[2]]
  const dir: [number, number, number] = [CX - eye[0], CY - eye[1], CZ - eye[2]]
  return chunkHit(ctx.world.raycast(eye, dir, 120, { exclude: ctx.entity }))
}

function finishLabel(state: VoxelState): string {
  return state.label + "  frames " + state.lastCarveFrames + "  tick " + state.lastTickMs.toFixed(1) + " ms  worst " + state.worstTickMs.toFixed(1)
}

export default {
  init(ctx) {
    const voxels = new Uint8Array(GRID * GRID * GRID)
    fillSphere(voxels)
    ctx.state.voxels = voxels
    ctx.state.chunks = []
    ctx.state.meshQueue = occupiedChunkKeys()
    ctx.state.colliderQueue = []
    ctx.state.lastTickMs = 0
    ctx.state.worstTickMs = 0
    ctx.state.carveTicks = 0
    ctx.state.lastCarveFrames = 0
    ctx.state.carves = 0
    ctx.state.built = false
    ctx.state.label = "Ready"
    showStats(ctx, "Building voxel sphere")
  },
  update(ctx) {
    const state = ctx.state as VoxelState
    if (queuesBusy(state)) {
      pumpQueues(ctx)
      if (queuesBusy(state)) {
        const phase = state.built ? "Remeshing" : "Building"
        showStats(ctx, phase + "  " + state.meshQueue.length + " mesh  " + state.colliderQueue.length + " collider  tick " + state.lastTickMs.toFixed(1) + " ms")
        return
      }
      if (!state.built) {
        state.built = true
        const proto = ctx.world.find("chunk-proto")
        if (proto) proto.set("mesh", { visible: false })
        const visual = ctx.world.find("chunk-visual")
        if (visual) visual.set("mesh", { visible: false })
        state.label = "Ready"
        showStats(ctx, "Ready  chunks " + state.chunks.length)
        return
      }
      state.lastCarveFrames = state.carveTicks
      showStats(ctx, finishLabel(state))
      ctx.log("remesh", { frames: state.lastCarveFrames, worstTickMs: state.worstTickMs, carves: state.carves })
      return
    }
    if (!state.built) {
      state.built = true
      showStats(ctx, "Ready  chunks " + state.chunks.length)
      return
    }
    const input = ctx.input
    if (!input) return
    if (input.pressed("fire")) {
      ctx.log("fire", {})
      const atHit = aimShot(ctx)
      if (atHit) {
        const dirty = carveSphere(state, atHit[0], atHit[1], atHit[2], SHOT_R)
        queueCarve(ctx, dirty, "Shot")
      } else {
        ctx.log("fire-miss", {})
        showStats(ctx, "Shot missed")
      }
    }
    if (input.pressed("explode")) explodeAt(ctx, blastPoints(1), "Explode x1")
    if (input.pressed("burst1")) explodeAt(ctx, blastPoints(1), "Burst 1")
    if (input.pressed("burst5")) explodeAt(ctx, blastPoints(5), "Burst 5")
    if (input.pressed("burst10")) explodeAt(ctx, blastPoints(10), "Burst 10")
  },
} satisfies Behavior
