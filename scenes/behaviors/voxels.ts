import type { Behavior, SpawnMesh } from "@argus/api"
import { lookRotation } from "@argus/gameplay"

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
const DEBRIS_CAP = 18
const R2 = RADIUS * RADIUS

/** Mouse look: degrees per pixel. Stick look uses LOOK_STICK_DEG at full deflection. */
const LOOK_SENSITIVITY = 0.1
const LOOK_STICK_DEG = 120
const INVERT_Y = false
const PITCH_LIMIT = (85 * Math.PI) / 180
const EYE_HEIGHT = 1.65
const WALK_SPEED = 6
const SPRINT_SPEED = 9
const GRAVITY = 24
const JUMP_SPEED = 8
const BODY_RADIUS = 0.35
const BODY_HEIGHT = 1.8
const DEG2RAD = Math.PI / 180

type Vec3 = [number, number, number]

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
  captured: boolean
  spawned: boolean
  pitch: number
  radialVel: number
  grounded: boolean
  up: Vec3
  tangentForward: Vec3
  feet: Vec3
  debris: string[]
  debrisSerial: number
  debrisRest: boolean[]
  heat: number
  fireCd: number
  overheated: boolean
  pendingCarves: Vec3[]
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

type MeshBuf = {
  positions: number[]
  normals: number[]
  colors: number[]
  uvs: number[]
  indices: number[]
}

function emptyMesh(): MeshBuf {
  return { positions: [], normals: [], colors: [], uvs: [], indices: [] }
}

function finishMesh(buf: MeshBuf): SpawnMesh | null {
  if (buf.indices.length === 0) return null
  return { positions: buf.positions, normals: buf.normals, colors: buf.colors, uvs: buf.uvs, indices: buf.indices }
}

function originallySolid(x: number, y: number, z: number): boolean {
  return x * x + y * y + z * z <= R2
}

function meshChunk(voxels: Uint8Array, cx: number, cy: number, cz: number): { collider: SpawnMesh | null; surface: SpawnMesh | null; inner: SpawnMesh | null } {
  const collider = emptyMesh()
  const surface = emptyMesh()
  const inner = emptyMesh()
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
        if (!solidPx) addSplitFace(collider, originallySolid(x + 1, y, z) ? inner : surface, x, y, z, 1, 0, 0, cr, cg, cb, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1)
        if (!solidNx) addSplitFace(collider, originallySolid(x - 1, y, z) ? inner : surface, x, y, z, -1, 0, 0, cr, cg, cb, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 0, 0)
        if (!solidPy) addSplitFace(collider, originallySolid(x, y + 1, z) ? inner : surface, x, y, z, 0, 1, 0, cr, cg, cb, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0)
        if (!solidNy) addSplitFace(collider, originallySolid(x, y - 1, z) ? inner : surface, x, y, z, 0, -1, 0, cr, cg, cb, 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1)
        if (!solidPz) addSplitFace(collider, originallySolid(x, y, z + 1) ? inner : surface, x, y, z, 0, 0, 1, cr, cg, cb, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1)
        if (!solidNz) addSplitFace(collider, originallySolid(x, y, z - 1) ? inner : surface, x, y, z, 0, 0, -1, cr, cg, cb, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0)
      }
    }
  }
  return { collider: finishMesh(collider), surface: finishMesh(surface), inner: finishMesh(inner) }
}

function addSplitFace(
  collider: MeshBuf,
  visual: MeshBuf,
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
  addFace(collider, x, y, z, nx, ny, nz, cr, cg, cb, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz)
  addFace(visual, x, y, z, nx, ny, nz, 1, 1, 1, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz)
}

function addFace(
  buf: MeshBuf,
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
  const base = buf.positions.length / 3
  buf.positions.push(CX + (x + ax) * VOXEL, CY + (y + ay) * VOXEL, CZ + (z + az) * VOXEL)
  buf.positions.push(CX + (x + bx) * VOXEL, CY + (y + by) * VOXEL, CZ + (z + bz) * VOXEL)
  buf.positions.push(CX + (x + cx) * VOXEL, CY + (y + cy) * VOXEL, CZ + (z + cz) * VOXEL)
  buf.positions.push(CX + (x + dx) * VOXEL, CY + (y + dy) * VOXEL, CZ + (z + dz) * VOXEL)
  buf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1)
  for (let i = 0; i < 4; i++) {
    buf.normals.push(nx, ny, nz)
    buf.colors.push(cr, cg, cb, 1)
  }
  buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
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

function visualIds(key: string): [string, string] {
  return [key + "_s", key + "_i"]
}

function hideChunk(ctx: any, key: string): void {
  for (const id of visualIds(key)) {
    const ent = ctx.world.find(id)
    if (ent) ent.set("mesh", { visible: false })
  }
}

function dropVisual(ctx: any, id: string): void {
  const ent = ctx.world.find(id)
  if (ent) ent.despawn()
}

function dropChunk(ctx: any, key: string): void {
  dropVisual(ctx, key)
  dropVisual(ctx, key + "_s")
  dropVisual(ctx, key + "_i")
  const live = ctx.state.chunks as string[]
  const i = live.indexOf(key)
  if (i >= 0) live.splice(i, 1)
}

function spawnChunk(ctx: any, key: string, like: string, mesh: SpawnMesh): void {
  dropVisual(ctx, key)
  ctx.world.spawn({ like, id: key, position: [0, 0, 0], mesh })
}

function spawnVisual(ctx: any, id: string, like: string, mesh: SpawnMesh | null): void {
  dropVisual(ctx, id)
  if (!mesh) return
  ctx.world.spawn({ like, id, position: [0, 0, 0], mesh })
}

function remeshOne(ctx: any, key: string): void {
  const parts = key.split("_")
  const mesh = meshChunk(ctx.state.voxels as Uint8Array, Number(parts[1]), Number(parts[2]), Number(parts[3]))
  if (!mesh.collider) {
    dropChunk(ctx, key)
    return
  }
  spawnVisual(ctx, key + "_s", "chunk-visual", mesh.surface)
  spawnVisual(ctx, key + "_i", "chunk-visual-inner", mesh.inner)
  if ((ctx.state.chunks as string[]).indexOf(key) < 0) (ctx.state.chunks as string[]).push(key)
  enqueue(ctx.state.colliderQueue as string[], key)
}

function collideOne(ctx: any, key: string): void {
  const parts = key.split("_")
  const mesh = meshChunk(ctx.state.voxels as Uint8Array, Number(parts[1]), Number(parts[2]), Number(parts[3]))
  if (!mesh.collider) {
    dropChunk(ctx, key)
    return
  }
  spawnChunk(ctx, key, "chunk-proto", mesh.collider)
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

function playSound(ctx: any, id: string): void {
  if (ctx.audio) ctx.audio.play(id)
}

function spawnDebris(ctx: any, at: Vec3): void {
  const state = ctx.state as VoxelState
  const offsets: Vec3[] = [
    [0.2, 0.15, 0.1],
    [-0.18, 0.22, 0.12],
    [0.08, 0.28, -0.16],
  ]
  for (const offset of offsets) {
    recycleDebris(ctx, state)
    state.debrisSerial += 1
    const id = "debris_" + state.debrisSerial
    ctx.world.spawn({
      like: "debris-proto",
      id,
      position: [at[0] + offset[0], at[1] + offset[1], at[2] + offset[2]],
    })
    state.debris.push(id)
    state.debrisRest.push(false)
  }
  playSound(ctx, "rubble_fall")
}

function recycleDebris(ctx: any, state: VoxelState): void {
  if (state.debris.length < DEBRIS_CAP) return
  const old = state.debris.shift()
  state.debrisRest.shift()
  if (old) {
    const ent = ctx.world.find(old)
    if (ent) ent.despawn()
  }
}

function surfacePoint(dir: Vec3, lift: number): Vec3 {
  const n = vnorm(dir)
  const r = RADIUS * VOXEL + lift
  return [CX + n[0] * r, CY + n[1] * r, CZ + n[2] * r]
}

function tickDebris(ctx: any, state: VoxelState): void {
  const dt = ctx.time.dt
  for (let i = 0; i < state.debris.length; i++) {
    const ent = ctx.world.find(state.debris[i])
    if (!ent) continue
    if (state.debrisRest[i]) continue
    const pos = ent.position as Vec3
    const up = planetUp(pos)
    const next = vadd(pos, vscale(up, -7.5 * dt))
    const radial = vlen([next[0] - CX, next[1] - CY, next[2] - CZ])
    if (radial <= RADIUS * VOXEL + 0.28) {
      const rest = surfacePoint(up, 0.18)
      ent.position = rest
      state.debrisRest[i] = true
    } else {
      ent.position = next
    }
  }
}

function consumeWake(ctx: any, radius: number, max: number): Vec3[] {
  const state = ctx.state as VoxelState
  const spots: Vec3[] = []
  const feet = state.feet
  for (let i = 0; i < state.debris.length && spots.length < max; i++) {
    if (!state.debrisRest[i]) continue
    const ent = ctx.world.find(state.debris[i])
    if (!ent) continue
    const pos = ent.position as Vec3
    if (vlen(vsub(pos, feet)) > radius) continue
    spots.push(pos)
    ent.despawn()
    state.debris.splice(i, 1)
    state.debrisRest.splice(i, 1)
    i -= 1
  }
  return spots
}

function queueCarve(ctx: any, dirty: Set<string>, label: string, at?: Vec3): void {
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
  playSound(ctx, "explosion")
  playSound(ctx, "rock_crack")
  if (at) spawnDebris(ctx, at)
  showStats(ctx, "Remeshing  " + state.meshQueue.length + " mesh  " + state.colliderQueue.length + " collider")
}

function explodeAt(ctx: any, points: Array<[number, number, number]>, label: string): void {
  const dirty = new Set<string>()
  const state = ctx.state as VoxelState
  for (const p of points) {
    const carved = carveSphere(state, p[0], p[1], p[2], BLAST_R)
    for (const key of carved) dirty.add(key)
  }
  queueCarve(ctx, dirty, label, points[0])
}

function showStats(ctx: any, line: string): void {
  ctx.ui.set("hud:stats", "text", line)
}

function chunkHit(hit: { entity?: { id?: string }; point: [number, number, number] } | null): [number, number, number] | null {
  if (!hit || !hit.entity || typeof hit.entity.id !== "string") return null
  return hit.entity.id.startsWith("chunk_") ? hit.point : null
}

function vadd(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

function vsub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

function vscale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s]
}

function vdot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

function vcross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

function vlen(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2])
}

function vnorm(a: Vec3): Vec3 {
  const l = vlen(a)
  if (l < 1e-8) return [0, 1, 0]
  return [a[0] / l, a[1] / l, a[2] / l]
}

function planetUp(feet: Vec3): Vec3 {
  return vnorm([feet[0] - CX, feet[1] - CY, feet[2] - CZ])
}

function orthonormalize(forward: Vec3, up: Vec3): Vec3 {
  const projected = vsub(forward, vscale(up, vdot(forward, up)))
  if (vlen(projected) < 1e-6) {
    const fallback: Vec3 = Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [0, 0, -1]
    return vnorm(vcross(vcross(up, fallback), up))
  }
  return vnorm(projected)
}

function rotateAround(v: Vec3, axis: Vec3, radians: number): Vec3 {
  const c = Math.cos(radians)
  const s = Math.sin(radians)
  const d = vdot(axis, v)
  const cr = vcross(axis, v)
  return [
    v[0] * c + cr[0] * s + axis[0] * d * (1 - c),
    v[1] * c + cr[1] * s + axis[1] * d * (1 - c),
    v[2] * c + cr[2] * s + axis[2] * d * (1 - c),
  ]
}

function voxelAtWorld(wx: number, wy: number, wz: number): [number, number, number] {
  return [Math.floor((wx - CX) / VOXEL), Math.floor((wy - CY) / VOXEL), Math.floor((wz - CZ) / VOXEL)]
}

function sphereHitsVoxels(voxels: Uint8Array, center: Vec3, radius: number): boolean {
  const min = voxelAtWorld(center[0] - radius, center[1] - radius, center[2] - radius)
  const max = voxelAtWorld(center[0] + radius, center[1] + radius, center[2] + radius)
  const r2 = radius * radius
  for (let z = min[2]; z <= max[2]; z++) {
    for (let y = min[1]; y <= max[1]; y++) {
      for (let x = min[0]; x <= max[0]; x++) {
        if (!occupied(voxels, x, y, z)) continue
        const minX = CX + x * VOXEL
        const minY = CY + y * VOXEL
        const minZ = CZ + z * VOXEL
        const cx = Math.max(minX, Math.min(center[0], minX + VOXEL))
        const cy = Math.max(minY, Math.min(center[1], minY + VOXEL))
        const cz = Math.max(minZ, Math.min(center[2], minZ + VOXEL))
        const dx = center[0] - cx
        const dy = center[1] - cy
        const dz = center[2] - cz
        if (dx * dx + dy * dy + dz * dz < r2) return true
      }
    }
  }
  return false
}

function bodyHits(voxels: Uint8Array, feet: Vec3, up: Vec3): boolean {
  const low = vadd(feet, vscale(up, BODY_RADIUS))
  const high = vadd(feet, vscale(up, BODY_HEIGHT - BODY_RADIUS))
  return sphereHitsVoxels(voxels, low, BODY_RADIUS) || sphereHitsVoxels(voxels, high, BODY_RADIUS)
}

function findStand(voxels: Uint8Array, dir: Vec3): Vec3 {
  const n = vnorm(dir)
  for (let r = RADIUS * VOXEL + 4; r > 2; r -= 0.05) {
    const surface: Vec3 = [CX + n[0] * r, CY + n[1] * r, CZ + n[2] * r]
    if (bodyHits(voxels, surface, n)) {
      const stand = vadd(surface, vscale(n, 0.08))
      if (!bodyHits(voxels, stand, n)) return stand
    }
  }
  return [CX + n[0] * (RADIUS * VOXEL + 0.2), CY + n[1] * (RADIUS * VOXEL + 0.2), CZ + n[2] * (RADIUS * VOXEL + 0.2)]
}

function lookDirOf(state: VoxelState): Vec3 {
  const cp = Math.cos(state.pitch)
  const sp = Math.sin(state.pitch)
  return vnorm(vadd(vscale(state.tangentForward, cp), vscale(state.up, sp)))
}

function eyeOf(state: VoxelState): Vec3 {
  return vadd(state.feet, vscale(state.up, EYE_HEIGHT))
}

function applyCamera(ctx: any, state: VoxelState): void {
  const eye = eyeOf(state)
  const look = lookDirOf(state)
  const cam = ctx.world.find("cam")
  if (cam) {
    cam.position = eye
    cam.rotation = lookRotation(look, state.up)
  }
  // Drive the scene camera entity so the view uses planet-up. A fixed rig
  // given a position becomes the drawn view and looks with world +Y.
  if (ctx.camera) ctx.camera.follow(null)
}

function capturePointer(ctx: any, state: VoxelState, on: boolean): void {
  state.captured = on
  if (ctx.input) ctx.input.freeCursor(!on)
}

function updateLook(ctx: any, state: VoxelState): void {
  const input = ctx.input
  if (!input) return
  if (input.pressed("pause")) {
    if (state.captured) {
      capturePointer(ctx, state, false)
      return
    }
  }
  if (!state.captured) {
    input.freeCursor(true)
    if (input.pressed("fire")) capturePointer(ctx, state, true)
    return
  }
  input.freeCursor(false)
  const look = input.axisParts("look")
  const dt = ctx.time.dt
  const yawDeg = look.delta[0] * LOOK_SENSITIVITY + look.rate[0] * LOOK_STICK_DEG * dt
  const pitchSign = INVERT_Y ? -1 : 1
  const pitchDeg = pitchSign * (look.delta[1] * LOOK_SENSITIVITY + look.rate[1] * LOOK_STICK_DEG * dt)
  if (yawDeg !== 0) {
    state.tangentForward = orthonormalize(rotateAround(state.tangentForward, state.up, -yawDeg * DEG2RAD), state.up)
  }
  state.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, state.pitch + pitchDeg * DEG2RAD))
}

function tryMove(voxels: Uint8Array, feet: Vec3, delta: Vec3, up: Vec3): Vec3 {
  const next = vadd(feet, delta)
  if (!bodyHits(voxels, next, up)) return next
  const stepped = vadd(vadd(feet, vscale(up, 0.55)), delta)
  if (!bodyHits(voxels, stepped, up)) return stepped
  const axes: Vec3[] = [
    [delta[0], 0, 0],
    [0, delta[1], 0],
    [0, 0, delta[2]],
  ]
  let pos = feet
  for (const axis of axes) {
    if (vlen(axis) < 1e-8) continue
    const candidate = vadd(pos, axis)
    if (!bodyHits(voxels, candidate, up)) pos = candidate
  }
  return pos
}

function updateMove(ctx: any, state: VoxelState): void {
  const input = ctx.input
  const dt = ctx.time.dt
  const voxels = state.voxels
  const prevUp = state.up
  state.up = planetUp(state.feet)
  state.tangentForward = orthonormalize(state.tangentForward, state.up)
  if (vdot(prevUp, state.up) < 0.999) {
    state.tangentForward = orthonormalize(state.tangentForward, state.up)
  }
  const right = vnorm(vcross(state.tangentForward, state.up))
  let wish: Vec3 = [0, 0, 0]
  if (input) {
    const move = input.axis("move")
    wish = vadd(vscale(right, move[0]), vscale(state.tangentForward, move[1]))
    if (vlen(wish) > 1) wish = vnorm(wish)
  }
  const speed = input && input.held("sprint") ? SPRINT_SPEED : WALK_SPEED
  const tangentDelta = vscale(wish, speed * dt)
  state.feet = tryMove(voxels, state.feet, tangentDelta, state.up)
  state.up = planetUp(state.feet)
  if (state.grounded && input && input.pressed("jump")) {
    state.radialVel = JUMP_SPEED
    state.grounded = false
  }
  state.radialVel -= GRAVITY * dt
  const radialDelta = vscale(state.up, state.radialVel * dt)
  const afterFall = vadd(state.feet, radialDelta)
  if (!bodyHits(voxels, afterFall, state.up)) {
    state.feet = afterFall
    const probe = vadd(state.feet, vscale(state.up, -0.12))
    state.grounded = bodyHits(voxels, probe, state.up)
    if (!state.grounded) {
      // keep falling
    } else if (state.radialVel < 0) {
      state.radialVel = 0
    }
  } else {
    const step = state.radialVel > 0 ? 0.04 : -0.04
    let traveled = 0
    const limit = Math.abs(state.radialVel * dt)
    while (traveled < limit) {
      const next = vadd(state.feet, vscale(state.up, step))
      if (bodyHits(voxels, next, state.up)) break
      state.feet = next
      traveled += Math.abs(step)
    }
    if (state.radialVel < 0) state.grounded = true
    state.radialVel = 0
  }
  if (state.grounded) {
    for (let i = 0; i < 8; i++) {
      const down = vadd(state.feet, vscale(state.up, -0.04))
      if (bodyHits(voxels, down, state.up)) break
      state.feet = down
    }
  }
  state.up = planetUp(state.feet)
  state.tangentForward = orthonormalize(state.tangentForward, state.up)
  ctx.entity.teleport(state.feet)
  ctx.entity.rotation = lookRotation(state.tangentForward, state.up)
  if (ctx.controller) {
    ctx.controller.gravityScale = 0
    ctx.controller.setVelocity([0, 0, 0])
  }
}

function spawnOnPlanet(ctx: any, state: VoxelState): void {
  state.feet = findStand(state.voxels, [0, 1, 0])
  state.up = planetUp(state.feet)
  state.tangentForward = orthonormalize([0, 0, -1], state.up)
  state.pitch = -0.08
  state.radialVel = 0
  state.grounded = true
  state.spawned = true
  ctx.entity.teleport(state.feet)
  ctx.entity.rotation = lookRotation(state.tangentForward, state.up)
  applyCamera(ctx, state)
}

function tickPlayer(ctx: any, state: VoxelState): void {
  if (!state.built) return
  if (!state.spawned) spawnOnPlanet(ctx, state)
  updateLook(ctx, state)
  updateMove(ctx, state)
  applyCamera(ctx, state)
}

function aimShot(ctx: any): [number, number, number] | null {
  const size = ctx.camera.viewSize
  if (size) {
    const ray = ctx.camera.screenToRay(size.pixelWidth * 0.5, size.pixelHeight * 0.5)
    if (ray) {
      const hit = chunkHit(ctx.world.raycast(ray.origin, ray.dir, 120, { exclude: ctx.entity }))
      if (hit) return hit
      const voxelHit = raycastVoxels(ctx.state.voxels as Uint8Array, ray.origin, ray.dir, 120)
      if (voxelHit) return voxelHit
    }
  }
  const state = ctx.state as VoxelState
  const eye = eyeOf(state)
  const dir = lookDirOf(state)
  const hit = chunkHit(ctx.world.raycast(eye, dir, 120, { exclude: ctx.entity }))
  if (hit) return hit
  return raycastVoxels(state.voxels, eye, dir, 120)
}

function raycastVoxels(voxels: Uint8Array, origin: Vec3, dir: Vec3, maxDist: number): Vec3 | null {
  const n = vnorm(dir)
  const step = VOXEL * 0.4
  for (let t = 0; t <= maxDist; t += step) {
    const p = vadd(origin, vscale(n, t))
    const v = voxelAtWorld(p[0], p[1], p[2])
    if (occupied(voxels, v[0], v[1], v[2])) return p
  }
  return null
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
    ctx.state.captured = false
    ctx.state.spawned = false
    ctx.state.pitch = -0.08
    ctx.state.radialVel = 0
    ctx.state.grounded = false
    ctx.state.up = [0, 1, 0]
    ctx.state.tangentForward = [0, 0, -1]
    ctx.state.feet = [0, 22.4, 0]
    ctx.state.debris = []
    ctx.state.debrisSerial = 0
    ctx.state.debrisRest = []
    ctx.state.heat = 0
    ctx.state.fireCd = 0
    ctx.state.overheated = false
    ctx.state.pendingCarves = []
    if (ctx.controller) ctx.controller.gravityScale = 0
    if (ctx.input) ctx.input.freeCursor(true)
    showStats(ctx, "Building voxel sphere")
  },
  update(ctx) {
    const state = ctx.state as VoxelState
    if (queuesBusy(state)) {
      pumpQueues(ctx)
      if (queuesBusy(state)) {
        const phase = state.built ? "Remeshing" : "Building"
        showStats(ctx, phase + "  " + state.meshQueue.length + " mesh  " + state.colliderQueue.length + " collider  tick " + state.lastTickMs.toFixed(1) + " ms")
      } else if (!state.built) {
        state.built = true
        const proto = ctx.world.find("chunk-proto")
        if (proto) proto.set("mesh", { visible: false })
        const visual = ctx.world.find("chunk-visual")
        if (visual) visual.set("mesh", { visible: false })
        const innerVisual = ctx.world.find("chunk-visual-inner")
        if (innerVisual) innerVisual.set("mesh", { visible: false })
        const debrisProto = ctx.world.find("debris-proto")
        if (debrisProto) debrisProto.set("mesh", { visible: false })
        state.label = "Ready"
        showStats(ctx, "Ready  chunks " + state.chunks.length)
        ctx.events.emit("planet-ready", {})
      } else {
        state.lastCarveFrames = state.carveTicks
        showStats(ctx, finishLabel(state))
        ctx.log("remesh", { frames: state.lastCarveFrames, worstTickMs: state.worstTickMs, carves: state.carves })
      }
    } else if (!state.built) {
      state.built = true
      showStats(ctx, "Ready  chunks " + state.chunks.length)
      ctx.events.emit("planet-ready", {})
    }
    tickPlayer(ctx, state)
    tickDebris(ctx, state)
    if (state.fireCd > 0) state.fireCd -= ctx.time.dt
    if (state.heat > 0) state.heat = Math.max(0, state.heat - 0.28 * ctx.time.dt)
    if (state.overheated && state.heat < 0.35) state.overheated = false
    ctx.events.emit("gun-heat", { heat: state.heat })
    if (!state.built) return
    if (state.pendingCarves.length > 0 && !queuesBusy(state)) {
      const pending = state.pendingCarves.shift() as Vec3
      const dirty = carveSphere(state, pending[0], pending[1], pending[2], SHOT_R)
      queueCarve(ctx, dirty, "Shot", pending)
    }
    const input = ctx.input
    if (!input) return
    if (state.captured && (input.held("fire") || input.pressed("fire")) && state.fireCd <= 0 && !state.overheated) {
      ctx.log("fire", { yaw: Math.atan2(state.tangentForward[0], -state.tangentForward[2]), pitch: state.pitch })
      playSound(ctx, "gun_shot")
      state.fireCd = 0.16
      state.heat = Math.min(1, state.heat + 0.14)
      if (state.heat >= 1) {
        state.overheated = true
        playSound(ctx, "gun_overheat")
      }
      const eye = eyeOf(state)
      const dir = lookDirOf(state)
      const atHit = aimShot(ctx)
      const terrainDist = atHit ? vlen(vsub(atHit, eye)) : 120
      ctx.events.emit("player-shot", { ox: eye[0], oy: eye[1], oz: eye[2], dx: dir[0], dy: dir[1], dz: dir[2], terrainDist })
      if (atHit) {
        if (!queuesBusy(state)) {
          const dirty = carveSphere(state, atHit[0], atHit[1], atHit[2], SHOT_R)
          queueCarve(ctx, dirty, "Shot", atHit)
        } else {
          state.pendingCarves.push(atHit)
        }
      } else {
        ctx.log("fire-miss", {})
      }
    }
    if (!queuesBusy(state) && input.pressed("burst10")) explodeAt(ctx, blastPoints(10), "Burst 10")
  },
  onEvent(ctx, event) {
    const state = ctx.state as VoxelState
    if (event.name === "wake-request") {
      const data = event.data as { radius: number; max: number }
      const spots = consumeWake(ctx, data.radius || 7, data.max || 3)
      ctx.events.emit("wake-ok", { spots })
    }
    if (event.name === "kin-crumble") {
      const data = event.data as { x: number; y: number; z: number }
      spawnDebris(ctx, [data.x, data.y, data.z])
    }
    if (event.name === "teleport-player") {
      const data = event.data as { x: number; y: number; z: number }
      state.feet = [data.x, data.y, data.z]
      state.up = planetUp(state.feet)
      state.tangentForward = orthonormalize(state.tangentForward, state.up)
      ctx.entity.teleport(state.feet)
    }
  },
} satisfies Behavior
