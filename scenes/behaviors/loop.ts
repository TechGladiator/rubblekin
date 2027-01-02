import type { Behavior } from "@argus/api"
import { lookRotation } from "@argus/gameplay"

const CX = 0
const CY = 12
const CZ = 0
const VOXEL = 0.25
const RADIUS = 40
const SURFACE = RADIUS * VOXEL
const DEBUG = false

const MAX_HP = 100
const KIN_CAP = 6
const KIN_LIFE = 20
const WAKE_CD = 4
const WAKE_R = 7
const WAKE_CUE_TIME = 1.2
const CAMP_N = 8
const SHOT_SPEED = 7
const SHOT_LIFE = 4
const ENEMY_SHOT_CD = 2.8
const GUARD_SHOT_CD = 2.2
const MAX_SHOOTERS = 3
const BOLT_DMG = 4
const HIT_INVULN = 0.8
const GUN_DMG = 10
const PUNCH_DMG = 10
const RAIDER_HP = 20
const GUARDIAN_HP = 60
const KIN_SEEK_RANGE = 30
const INTRO_OBJ = "Shot down. Shoot the rocks. Press Q to wake the rubble."

type Vec3 = [number, number, number]

type Kin = {
  id: string
  parts: string[]
  feet: Vec3
  life: number
  punchCd: number
  stepCd: number
  stuck: number
  targetId: string
}

type Foe = {
  id: string
  hp: number
  maxHp: number
  guardian: boolean
  feet: Vec3
  shotCd: number
  alive: boolean
  hitFlash: number
}

type Bolt = {
  id: string
  pos: Vec3
  vel: Vec3
  life: number
}

type Pickup = {
  id: string
  pos: Vec3
}

type LoopState = {
  ready: boolean
  hp: number
  dead: boolean
  won: boolean
  hurtFlash: number
  invuln: number
  wakeCd: number
  wakeCue: number
  woken: number
  kills: number
  startedAt: number
  introLeft: number
  objective: string
  campLive: boolean
  ruinOpen: boolean
  debug: boolean
  serial: number
  kin: Kin[]
  foes: Foe[]
  bolts: Bolt[]
  pickups: Pickup[]
  ruin: Vec3
  pauseArmed: boolean
  heat: number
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
function vlen(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2])
}
function vnorm(a: Vec3): Vec3 {
  const l = vlen(a)
  if (l < 1e-8) return [0, 1, 0]
  return [a[0] / l, a[1] / l, a[2] / l]
}
function vcross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
function planetUp(p: Vec3): Vec3 {
  return vnorm([p[0] - CX, p[1] - CY, p[2] - CZ])
}
function dist(a: Vec3, b: Vec3): number {
  return vlen(vsub(a, b))
}
function standAt(dir: Vec3, lift: number): Vec3 {
  const n = vnorm(dir)
  return [CX + n[0] * (SURFACE + lift), CY + n[1] * (SURFACE + lift), CZ + n[2] * (SURFACE + lift)]
}
function tangentToward(from: Vec3, to: Vec3): Vec3 {
  const up = planetUp(from)
  const raw = vsub(to, from)
  const flat = vsub(raw, vscale(up, vdot(raw, up)))
  if (vlen(flat) < 1e-5) return [0, 0, 0]
  return vnorm(flat)
}
function play(ctx: any, id: string): void {
  if (ctx.audio) ctx.audio.play(id)
}
function hud(ctx: any, id: string, prop: string, value: string | number): void {
  ctx.ui.set("hud:" + id, prop, value)
}
function nextId(state: LoopState, prefix: string): string {
  state.serial += 1
  return prefix + state.serial
}
function place(ctx: any, id: string, pos: Vec3, up: Vec3, face: Vec3): void {
  const ent = ctx.world.find(id)
  if (!ent) return
  ent.position = pos
  const look: Vec3 = vlen(face) > 1e-5 ? face : [0, 0, -1]
  ent.rotation = lookRotation(look, up)
}
function hideProto(ctx: any, id: string): void {
  const ent = ctx.world.find(id)
  if (ent) ent.set("mesh", { visible: false })
}

function setObjective(ctx: any, state: LoopState, text: string): void {
  if (state.objective === text) return
  state.objective = text
  hud(ctx, "objective", "text", text)
  play(ctx, "objective")
}

function refreshHud(ctx: any, state: LoopState): void {
  hud(ctx, "health-label", "text", "Hull " + Math.max(0, Math.ceil(state.hp)))
  hud(ctx, "health-fill", "style:width", Math.max(0, (state.hp / MAX_HP) * 100) + "%")
  hud(ctx, "heat-label", "text", "Heat " + Math.round(state.heat * 100) + "%")
  hud(ctx, "heat-fill", "style:width", Math.round(state.heat * 100) + "%")
  const wakeFrac = 1 - Math.max(0, state.wakeCd) / WAKE_CD
  hud(ctx, "wake-label", "text", state.wakeCue > 0 ? "No rubble nearby" : state.wakeCd > 0 ? "Wake " + state.wakeCd.toFixed(1) + "s" : "Wake ready")
  hud(ctx, "wake-fill", "style:width", Math.round(wakeFrac * 100) + "%")
  hud(ctx, "hurt-flash", "style:opacity", state.hurtFlash > 0 ? "0.38" : "0")
  if (state.debug) {
    hud(
      ctx,
      "stats",
      "text",
      "F3  kin " + state.kin.length + "  foes " + livingFoes(state) + "  kills " + state.kills + "  woken " + state.woken,
    )
  } else {
    hud(ctx, "stats", "text", "Camp " + livingFoes(state) + "   Rubblekin " + state.kin.length)
  }
}

function livingFoes(state: LoopState): number {
  let n = 0
  for (const foe of state.foes) if (foe.alive) n += 1
  return n
}

function livingGuardians(state: LoopState): number {
  let n = 0
  for (const foe of state.foes) if (foe.alive && foe.guardian) n += 1
  return n
}

function spawnCamp(ctx: any, state: LoopState): void {
  const campDir: Vec3 = [0.15, 0.08, -1]
  state.ruin = standAt(campDir, 0.2)
  const ruinOffsets: Vec3[] = [
    [0, 0, 0],
    [0.7, 0, 0],
    [-0.7, 0, 0],
    [0, 0.7, 0],
    [0.7, 0.7, 0],
    [-0.7, 0.7, 0],
    [0, 1.4, 0],
    [0.35, 0, 0.7],
    [-0.35, 0, 0.7],
  ]
  const up = planetUp(state.ruin)
  const right = vnorm(vcross([0, 0, -1], up))
  const fwd = vnorm(vcross(up, right))
  for (let i = 0; i < ruinOffsets.length; i++) {
    const o = ruinOffsets[i] as Vec3
    const pos = vadd(state.ruin, vadd(vscale(right, o[0]), vadd(vscale(up, o[1]), vscale(fwd, o[2]))))
    const id = "ruin_" + i
    ctx.world.spawn({ like: "ruin-proto", id, position: pos })
  }
  for (let i = 0; i < CAMP_N; i++) {
    const a = (i / CAMP_N) * Math.PI * 2
    const dir: Vec3 = [Math.cos(a) * 0.28 + 0.12, 0.12, -1 + Math.sin(a) * 0.18]
    spawnFoe(ctx, state, standAt(dir, 0.55), false)
  }
  spawnFoe(ctx, state, standAt([0.22, 0.1, -1], 0.7), true)
  spawnFoe(ctx, state, standAt([0.02, 0.1, -1], 0.7), true)
  state.campLive = true
}

function spawnFoe(ctx: any, state: LoopState, feet: Vec3, guardian: boolean): void {
  const id = nextId(state, guardian ? "guard_" : "foe_")
  ctx.world.spawn({ like: guardian ? "guardian-proto" : "raider-proto", id, position: feet })
  const hp = guardian ? GUARDIAN_HP : RAIDER_HP
  state.foes.push({
    id,
    hp,
    maxHp: hp,
    guardian,
    feet,
    shotCd: 0.8 + Math.random() * ENEMY_SHOT_CD,
    alive: true,
    hitFlash: 0,
  })
}

function spawnKin(ctx: any, state: LoopState, at: Vec3): void {
  if (state.kin.length >= KIN_CAP) return
  const id = nextId(state, "kin_")
  const body = id + "_body"
  const head = id + "_head"
  const eyeL = id + "_el"
  const eyeR = id + "_er"
  ctx.world.spawn({ like: "kin-body-proto", id: body, position: at })
  ctx.world.spawn({ like: "kin-head-proto", id: head, position: at })
  ctx.world.spawn({ like: "kin-eye-proto", id: eyeL, position: at })
  ctx.world.spawn({ like: "kin-eye-proto", id: eyeR, position: at })
  const kin: Kin = { id, parts: [body, head, eyeL, eyeR], feet: at, life: KIN_LIFE, punchCd: 0.4, stepCd: 0.3, stuck: 0, targetId: "" }
  state.kin.push(kin)
  state.woken += 1
  poseKin(ctx, kin, [0, 0, -1])
}

function poseKin(ctx: any, kin: Kin, face: Vec3): void {
  const up = planetUp(kin.feet)
  const right = vnorm(vcross(face, up))
  place(ctx, kin.parts[0] as string, vadd(kin.feet, vscale(up, 0.38)), up, face)
  place(ctx, kin.parts[1] as string, vadd(kin.feet, vscale(up, 0.92)), up, face)
  place(ctx, kin.parts[2] as string, vadd(vadd(kin.feet, vscale(up, 0.96)), vadd(vscale(face, 0.16), vscale(right, -0.1))), up, face)
  place(ctx, kin.parts[3] as string, vadd(vadd(kin.feet, vscale(up, 0.96)), vadd(vscale(face, 0.16), vscale(right, 0.1))), up, face)
}

function despawnKin(ctx: any, kin: Kin, crumble: boolean): void {
  for (const part of kin.parts) {
    const ent = ctx.world.find(part)
    if (ent) ent.despawn()
  }
  if (crumble) {
    ctx.events.emit("kin-crumble", { x: kin.feet[0], y: kin.feet[1], z: kin.feet[2] })
  }
}

function nearestFoe(state: LoopState, from: Vec3, preferId?: string): Foe | null {
  let preferred: Foe | null = null
  let best: Foe | null = null
  let bestD = 1e9
  for (const foe of state.foes) {
    if (!foe.alive) continue
    const d = dist(from, foe.feet)
    if (d > KIN_SEEK_RANGE) continue
    if (preferId && foe.id === preferId) {
      preferred = foe
      continue
    }
    if (!best || foe.hp < best.hp || (foe.hp === best.hp && d < bestD)) {
      best = foe
      bestD = d
    }
  }
  return preferred || best
}

function foeColor(foe: Foe): string {
  return foe.guardian ? "#c45a48" : "#8aa0b8"
}

function foeRadius(foe: Foe): number {
  return foe.guardian ? 0.85 : 0.55
}

function foeCenter(foe: Foe): Vec3 {
  return vadd(foe.feet, vscale(planetUp(foe.feet), foeRadius(foe)))
}

function hurtFoe(ctx: any, state: LoopState, foe: Foe, dmg: number): void {
  if (!foe.alive) return
  foe.hp -= dmg
  foe.hitFlash = 0.15
  const ent = ctx.world.find(foe.id)
  if (ent) ent.set("mesh", { color: "#ffffff" })
  play(ctx, "enemy_hit")
  if (foe.hp > 0) return
  foe.alive = false
  state.kills += 1
  play(ctx, "enemy_die")
  if (ent) ent.despawn()
  if (state.kills % 2 === 0) {
    const id = nextId(state, "pick_")
    const pos = vadd(foe.feet, vscale(planetUp(foe.feet), 0.4))
    ctx.world.spawn({ like: "pickup-proto", id, position: pos })
    state.pickups.push({ id, pos })
  }
}

function hurtPlayer(ctx: any, state: LoopState, dmg: number): void {
  if (state.dead || state.won || state.invuln > 0) return
  state.hp -= dmg
  state.hurtFlash = 0.28
  state.invuln = HIT_INVULN
  play(ctx, "player_hurt")
  if (state.hp > 0) return
  state.hp = 0
  state.dead = true
  play(ctx, "player_down")
  play(ctx, "lose_sting")
  ctx.ui.push("down")
}

function win(ctx: any, state: LoopState): void {
  if (state.won || state.dead) return
  state.won = true
  play(ctx, "ship_takeoff")
  const t = Math.max(0, ctx.time.now - state.startedAt)
  const m = Math.floor(t / 60)
  const s = Math.floor(t % 60)
  const clock = m + ":" + (s < 10 ? "0" : "") + s
  ctx.ui.push("clear")
  ctx.ui.set("clear:clear-stats", "text", "Time " + clock + "   Enemies " + state.kills + "   Rubblekin " + state.woken)
}

function rayHitsSphere(origin: Vec3, dir: Vec3, center: Vec3, radius: number): number | null {
  const oc = vsub(origin, center)
  const b = vdot(oc, dir)
  const c = vdot(oc, oc) - radius * radius
  if (c <= 0) return 0
  if (b > 0) return null
  const disc = b * b - c
  if (disc < 0) return null
  const t = -b - Math.sqrt(disc)
  if (t < 0) return null
  return t
}

function handleShot(ctx: any, state: LoopState, origin: Vec3, dir: Vec3, terrainDist = Infinity): void {
  const n = vnorm(dir)
  let best: Foe | null = null
  let bestT = Math.min(80, terrainDist + 0.05)
  for (const foe of state.foes) {
    if (!foe.alive) continue
    const t = rayHitsSphere(origin, n, foeCenter(foe), foeRadius(foe))
    if (t !== null && t < bestT) {
      bestT = t
      best = foe
    }
  }
  if (best) hurtFoe(ctx, state, best, GUN_DMG)
}

function walkSurface(feet: Vec3, wish: Vec3, speed: number, dt: number, hop: number): Vec3 {
  const up = planetUp(feet)
  let next = vadd(feet, vscale(wish, speed * dt))
  if (hop > 0) next = vadd(next, vscale(up, hop))
  const n = planetUp(next)
  const r = SURFACE + 0.45
  return [CX + n[0] * r, CY + n[1] * r, CZ + n[2] * r]
}

function updateKin(ctx: any, state: LoopState, dt: number): void {
  for (let i = state.kin.length - 1; i >= 0; i--) {
    const kin = state.kin[i] as Kin
    kin.life -= dt
    kin.punchCd -= dt
    kin.stepCd -= dt
    if (kin.life <= 0) {
      play(ctx, "rubblekin_crumble")
      despawnKin(ctx, kin, true)
      state.kin.splice(i, 1)
      continue
    }
    const foe = nearestFoe(state, kin.feet, kin.targetId)
    let face: Vec3 = [0, 0, -1]
    if (foe) {
      kin.targetId = foe.id
      const wish = tangentToward(kin.feet, foe.feet)
      face = (vlen(wish) > 0 ? wish : planetUp(kin.feet)) as Vec3
      const before = kin.feet
      const hop = kin.stuck > 0.6 ? 0.35 : 0
      kin.feet = walkSurface(kin.feet, wish, 3.4, dt, hop)
      if (dist(before, kin.feet) < 0.01) kin.stuck += dt
      else kin.stuck = 0
      if (kin.stuck > 0.6) kin.stuck = 0
      if (kin.stepCd <= 0) {
        play(ctx, "rubblekin_step")
        kin.stepCd = 0.7
      }
      if (dist(kin.feet, foe.feet) < 1.6 && kin.punchCd <= 0) {
        hurtFoe(ctx, state, foe, PUNCH_DMG)
        play(ctx, "rubblekin_punch")
        kin.punchCd = 1.15
      }
    } else {
      kin.targetId = ""
    }
    poseKin(ctx, kin, face)
  }
}

function updateFoes(ctx: any, state: LoopState, dt: number, player: Vec3): void {
  for (const foe of state.foes) {
    if (!foe.alive) continue
    const wish = tangentToward(foe.feet, player)
    const range = dist(foe.feet, player)
    if (range < 9 && range > 3.2) foe.feet = walkSurface(foe.feet, wish, foe.guardian ? 2.1 : 2.6, dt, 0)
    const up = planetUp(foe.feet)
    const face: Vec3 = vlen(wish) > 0 ? wish : [0, 0, -1]
    if (foe.hitFlash > 0) {
      foe.hitFlash -= dt
      if (foe.hitFlash <= 0) {
        const ent = ctx.world.find(foe.id)
        if (ent) ent.set("mesh", { color: foeColor(foe) })
      }
    }
    place(ctx, foe.id, foeCenter(foe), up, face)
    foe.shotCd -= dt
  }
  const shooters = state.foes
    .filter((foe) => foe.alive && dist(foe.feet, player) < 8)
    .sort((a, b) => dist(a.feet, player) - dist(b.feet, player))
    .slice(0, MAX_SHOOTERS)
  for (const foe of shooters) {
    if (foe.shotCd > 0) continue
    foe.shotCd = foe.guardian ? GUARD_SHOT_CD : ENEMY_SHOT_CD
    const up = planetUp(foe.feet)
    const muzzle = vadd(foeCenter(foe), vscale(up, 0.2))
    const aim = vnorm(vsub(vadd(player, vscale(planetUp(player), 1.2)), muzzle))
    const id = nextId(state, "bolt_")
    ctx.world.spawn({ like: "bolt-proto", id, position: muzzle })
    state.bolts.push({ id, pos: muzzle, vel: vscale(aim, SHOT_SPEED), life: SHOT_LIFE })
    play(ctx, "enemy_shot")
  }
}

function updateBolts(ctx: any, state: LoopState, dt: number, player: Vec3): void {
  for (let i = state.bolts.length - 1; i >= 0; i--) {
    const bolt = state.bolts[i] as Bolt
    bolt.life -= dt
    bolt.pos = vadd(bolt.pos, vscale(bolt.vel, dt))
    const ent = ctx.world.find(bolt.id)
    if (ent) ent.position = bolt.pos
    const hitPlayer = dist(bolt.pos, vadd(player, vscale(planetUp(player), 1.0))) < 0.7
    if (bolt.life <= 0 || hitPlayer) {
      if (ent) ent.despawn()
      state.bolts.splice(i, 1)
      if (hitPlayer) hurtPlayer(ctx, state, BOLT_DMG)
    }
  }
}

function updatePickups(ctx: any, state: LoopState, player: Vec3): void {
  for (let i = state.pickups.length - 1; i >= 0; i--) {
    const pick = state.pickups[i] as Pickup
    if (dist(pick.pos, player) < 1.4) {
      const ent = ctx.world.find(pick.id)
      if (ent) ent.despawn()
      state.pickups.splice(i, 1)
      state.hp = Math.min(MAX_HP, state.hp + 25)
      play(ctx, "pickup_sfx")
    }
  }
}

function tryWake(ctx: any, state: LoopState): void {
  if (state.wakeCd > 0 || state.dead || state.won) return
  const room = KIN_CAP - state.kin.length
  if (room <= 0) return
  ctx.events.emit("wake-request", { radius: WAKE_R, max: Math.min(3, room) })
}

function killAll(ctx: any, state: LoopState): void {
  for (const foe of state.foes) {
    if (!foe.alive) continue
    foe.hp = 0
    hurtFoe(ctx, state, foe, 1)
  }
}

function teleportRuin(ctx: any, state: LoopState): void {
  const up = planetUp(state.ruin)
  const feet = standAt(up, 0.2)
  ctx.events.emit("teleport-player", { x: feet[0], y: feet[1], z: feet[2] })
}

function onUi(ctx: any, state: LoopState, event: any): void {
  const data = event.data || {}
  if (event.name !== "ui-activated") return
  play(ctx, "ui_select")
  if (data.screen === "pause" && data.id === "resume") {
    ctx.ui.pop()
    return
  }
  if ((data.screen === "pause" && data.id === "restart") || (data.screen === "down" && data.id === "restart") || (data.screen === "clear" && data.id === "continue")) {
    ctx.session.restart()
  }
}

export default {
  init(ctx) {
    const state = ctx.state as LoopState
    state.ready = false
    state.hp = MAX_HP
    state.dead = false
    state.won = false
    state.hurtFlash = 0
    state.invuln = 0
    state.wakeCd = 0
    state.wakeCue = 0
    state.woken = 0
    state.kills = 0
    state.startedAt = 0
    state.introLeft = 7
    state.objective = ""
    state.campLive = false
    state.ruinOpen = false
    state.debug = DEBUG
    state.serial = 0
    state.kin = []
    state.foes = []
    state.bolts = []
    state.pickups = []
    state.ruin = standAt([0, 0, -1], 0.2)
    state.pauseArmed = false
    state.heat = 0
    ctx.events.on("ui-activated", (event) => onUi(ctx, ctx.state as LoopState, event))
    ctx.events.on("ui-navigated", () => play(ctx, "ui_move"))
    for (const id of ["kin-body-proto", "kin-head-proto", "kin-eye-proto", "raider-proto", "guardian-proto", "bolt-proto", "pickup-proto", "ruin-proto"]) {
      hideProto(ctx, id)
    }
    hud(ctx, "objective", "text", INTRO_OBJ)
  },
  onEvent(ctx, event) {
    const state = ctx.state as LoopState
    if (event.name === "planet-ready" && !state.ready) {
      state.ready = true
      state.startedAt = ctx.time.now
      spawnCamp(ctx, state)
      setObjective(ctx, state, INTRO_OBJ)
    }
    if (event.name === "player-shot") {
      const data = event.data as { ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; terrainDist?: number }
      const terrainDist = typeof data.terrainDist === "number" ? data.terrainDist : Infinity
      handleShot(ctx, state, [data.ox, data.oy, data.oz], [data.dx, data.dy, data.dz], terrainDist)
    }
    if (event.name === "wake-ok") {
      const spots = (event.data && (event.data as any).spots) || []
      if (spots.length > 0) {
        state.wakeCd = WAKE_CD
        state.wakeCue = 0
        play(ctx, "wake")
        for (const spot of spots) spawnKin(ctx, state, [spot[0], spot[1], spot[2]])
      } else {
        state.wakeCue = WAKE_CUE_TIME
      }
    }
    if (event.name === "gun-heat") {
      state.heat = Number((event.data as any).heat) || 0
    }
  },
  update(ctx) {
    const state = ctx.state as LoopState
    const dt = ctx.time.dt
    const input = ctx.input
    if (input && input.pressed("pause") && !state.dead && !state.won) {
      play(ctx, "ui_pause")
      ctx.ui.push("pause")
      if (ctx.input) ctx.input.freeCursor(true)
      return
    }
    if (!state.ready) {
      refreshHud(ctx, state)
      return
    }
    if (state.hurtFlash > 0) state.hurtFlash -= dt
    if (state.invuln > 0) state.invuln -= dt
    if (state.wakeCd > 0) state.wakeCd -= dt
    if (state.wakeCue > 0) state.wakeCue -= dt
    if (state.introLeft > 0) {
      state.introLeft -= dt
      if (state.introLeft <= 0 && state.objective === INTRO_OBJ && livingFoes(state) > 0) {
        setObjective(ctx, state, "Clear the camp")
      }
    }
    const player = ctx.entity.position as Vec3
    if (input && (input.pressed("wake") || input.pressed("wake2"))) tryWake(ctx, state)
    if (DEBUG && input) {
      if (input.pressed("debugHud")) state.debug = !state.debug
      if (input.pressed("debugKill")) killAll(ctx, state)
      if (input.pressed("debugWarp")) teleportRuin(ctx, state)
    }
    updateKin(ctx, state, dt)
    updateFoes(ctx, state, dt, player)
    updateBolts(ctx, state, dt, player)
    updatePickups(ctx, state, player)
    if (livingGuardians(state) === 0 && livingFoes(state) === 0 && state.campLive) {
      state.ruinOpen = true
      if (state.objective !== "Reach the heart ruin") setObjective(ctx, state, "Reach the heart ruin")
    }
    if (state.ruinOpen && dist(player, state.ruin) < 4.5) win(ctx, state)
    refreshHud(ctx, state)
  },
  pausedUpdate(ctx) {
    const input = ctx.input
    if (!input) return
    const stack = ctx.ui.stack()
    if (input.pressed("pause") && stack.indexOf("pause") >= 0) {
      play(ctx, "ui_pause")
      ctx.ui.pop()
    }
    if (input.axis) {
      const nav = input.axis("uiNavigate")
      if (nav && (Math.abs(nav[0]) > 0.5 || Math.abs(nav[1]) > 0.5) && input.pressed("uiNavigate")) play(ctx, "ui_move")
    }
  },
} satisfies Behavior
