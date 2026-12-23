import {
  clamp, damp, wrap, createRng, EYE, P_RADIUS, WALK, SPRINT, REVIVE_REACH, SWAP, TYPES, NO_UP, WEAPONS, gunStats, riseOffset,
} from './rules.js'
import { pushOut, rayBoxes } from './arena.js'
import * as PARTS from './parts/index.js'

const PITCH_LIMIT = 1.45
const AUTO_RELOAD = 0.18
const LONGEST_STEP = 1 / 30

/** One frame as the steps to simulate. A sprint covers a whole zombie in a slow frame, and would pass through it. */
export const strides = dt => (dt > LONGEST_STEP ? [dt / 2, dt / 2] : [dt])

/**
 * `gun` is the second gun this player owns and `held` the one in hand, both 0 for the carbine alone. `mag` belongs to the
 * gun in hand and `spare` to the other one. `reserve` feeds the second gun.
 */
export function createBody(p, seed = null) {
  const st = gunStats(p.up)
  const body = {
    id: p.id, x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch, eye: EYE, vx: 0, vz: 0, sprint: false, ads: 0, bob: 0, kick: 0, punch: 0,
    mag: st.mag, reload: 0, reloadLen: st.reload, autoReload: 0, fireCd: 0, bloom: 0, time: 0, firing: false, firedAt: -9,
    gun: 0, held: 0, spare: 0, reserve: 0, swap: 0, swapRequested: false, resupply: 0,
    reviving: 0, using: '', shots: 0, hits: 0,
    random: seed === null ? Math.random : createRng(seed ^ Math.imul(p.slot + 1, 0x5bd1e995)),
  }
  if (p.gun) arm(body, p.up, p.gun)
  return body
}

/** Fill the second gun, or hand over a new one with its first load. */
export function arm(body, up, gun) {
  const { mag, reserve } = gunStats(up, gun)
  const fresh = body.gun !== gun
  if (body.held) Object.assign(body, { reload: 0, autoReload: 0, mag })
  else body.spare = mag
  Object.assign(body, { gun, reserve })
  if (!fresh) return
  if (body.held) Object.assign(body, { held: gun, swap: SWAP, fireCd: 0 })
  else swapTo(body, gun)
}

function disarm(body) {
  swapTo(body, 0)
  Object.assign(body, { gun: 0, spare: 0, reserve: 0 })
}

function swapTo(body, held) {
  if (held === body.held) return
  // An empty gun starts its reload once it is up.
  Object.assign(body, { held, mag: body.spare, spare: body.mag, reload: 0, autoReload: body.spare > 0 ? 0 : SWAP, swap: SWAP, fireCd: 0, bloom: 0 })
}

/** Bought gear comes with a full carbine. The second gun gets nothing. */
export function refit(body, up, spawn = null) {
  if (spawn) Object.assign(body, { x: spawn[0], z: spawn[1], vx: 0, vz: 0 })
  const { mag } = gunStats(up)
  if (body.held) body.spare = mag
  else Object.assign(body, { reload: 0, autoReload: 0, mag })
}

export function syncBody(p, body) {
  if (p.state !== 'dead') {
    p.x = body.x
    p.z = body.z
  } else {
    body.x = p.x
    body.z = p.z
  }
  p.yaw = body.yaw
  p.pitch = body.pitch
  p.firing = body.firing
  p.reviving = body.reviving
  p.using = body.using
  p.held = body.held
  p.reserve = body.reserve
}

export function viewPose(body, state) {
  const stride = Math.min(1, Math.hypot(body.vx, body.vz) / WALK)
  const bobX = Math.cos(body.bob) * 0.03 * stride
  const bobY = Math.sin(body.bob * 2) * 0.042 * stride
  const lean = state === 'down' ? 0.22 : state === 'dead' ? 0.9 : -body.vx * 0.002
  return {
    x: body.x + Math.cos(body.yaw) * bobX,
    y: body.eye + bobY,
    z: body.z - Math.sin(body.yaw) * bobX,
    pitch: body.pitch + body.kick * 0.012 + (state === 'dead' ? 0.35 : 0),
    yaw: body.yaw,
    roll: lean + Math.sin(body.bob) * 0.006 * stride,
    bobX, bobY,
  }
}

function direction({ pitch, yaw, roll }, right, up) {
  const l = Math.hypot(right, up, 1)
  const x = (right * Math.cos(roll) - up * Math.sin(roll)) / l
  const v = (right * Math.sin(roll) + up * Math.cos(roll)) / l
  const y = v * Math.cos(pitch) + Math.sin(pitch) / l
  const z = v * Math.sin(pitch) - Math.cos(pitch) / l
  return { x: x * Math.cos(yaw) + z * Math.sin(yaw), y, z: z * Math.cos(yaw) - x * Math.sin(yaw) }
}

const seen = (e, guest) => (guest ? { x: e.rx, z: e.rz, yaw: e.ryaw } : e)

function traceShot(W, o, d, maxHits, guest) {
  let end = 90
  let kind = 'none'
  const tb = rayBoxes(o, d)
  if (tb < end) {
    end = tb
    kind = 'box'
  }
  if (d.y < -1e-4) {
    const tg = -o.y / d.y
    if (tg < end) {
      end = tg
      kind = 'ground'
    }
  }
  const hits = []
  for (const zombie of W.zombies.values()) {
    if (zombie.pdead) continue
    const at = seen(zombie, guest)
    const { scale: s, girth } = TYPES[zombie.type]
    const y0 = riseOffset(zombie) * s
    const hx = at.x + Math.sin(at.yaw) * 0.14 * s, hy = y0 + 1.58 * s, hz = at.z + Math.cos(at.yaw) * 0.14 * s, hr = 0.25 * s
    let ox = o.x - hx, oz = o.z - hz
    const oy = o.y - hy
    const b = ox * d.x + oy * d.y + oz * d.z
    const outside = ox * ox + oy * oy + oz * oz - hr * hr
    const disc = b * b - outside
    let headT = Infinity
    if (outside <= 0) headT = 0
    else if (disc > 0) {
      const t = -b - Math.sqrt(disc)
      if (t > 0 && t < end) headT = t
    }
    ox = o.x - at.x
    oz = o.z - at.z
    const a = d.x * d.x + d.z * d.z
    const br = girth * s
    const feet = Math.max(0, y0), shoulders = y0 + 1.42 * s
    let bodyT = Infinity
    if (ox * ox + oz * oz <= br * br) {
      // Pressed together, a standing player's eyes are over a walker's shoulders, so the round goes in from above.
      const t = o.y > shoulders ? (shoulders - o.y) / d.y : 0
      if (o.y >= feet && t >= 0 && t < end && Math.hypot(ox + d.x * t, oz + d.z * t) <= br) bodyT = t
    } else if (a > 1e-8) {
      const bq = ox * d.x + oz * d.z
      const dq = bq * bq - a * (ox * ox + oz * oz - br * br)
      if (dq > 0) {
        const t = (-bq - Math.sqrt(dq)) / a
        const y = o.y + d.y * t
        if (t > 0 && t < end && y >= feet && y <= shoulders) bodyT = t
      }
    }
    if (headT === Infinity && bodyT === Infinity) continue
    const head = headT <= bodyT + 0.2
    hits.push({ zombie, t: head ? headT : bodyT, head })
  }
  hits.sort((p, q) => p.t - q.t)
  if (hits.length > maxHits) hits.length = maxHits
  return { end, kind, hits }
}

/** The share of a round's damage left after `t` metres. */
const reach = (G, t) => (t <= G.full ? 1 : t >= G.far ? G.thin : 1 - ((1 - G.thin) * (t - G.full)) / (G.far - G.full))

/** Follow one round or pellet, adding what it does to `struck`, which holds one hit for each zombie. */
function fly(W, G, st, o, d, boost, struck, guest) {
  const { end, kind, hits } = traceShot(W, o, d, 1 + st.pierce, guest)
  let falloff = 1
  for (const [i, h] of hits.entries()) {
    const dmg = G.dmg * (h.head ? G.head : 1) * boost * st.dmg * falloff * reach(G, h.t)
    const was = struck.get(h.zombie)
    const left = Math.max(0, h.zombie.hp - (h.zombie.pdmg || 0) - (was?.dmg ?? 0))
    if (!was) struck.set(h.zombie, { ...h, dmg })
    else Object.assign(was, { dmg: was.dmg + dmg, t: Math.min(was.t, h.t), head: was.head || h.head })
    falloff = !G.through ? falloff * G.keep : dmg > left ? falloff * (1 - left / dmg) : 0
    if (i === st.pierce || falloff <= 0) return { d, end: h.t, kind: 'none', stopped: true }
  }
  return { d, end, kind, stopped: false }
}

function fire(W, body, view, state, oc, st, guest) {
  const G = WEAPONS[body.held]
  if (!oc) body.mag--
  body.shots++
  const moving = Math.hypot(body.vx, body.vz) / WALK
  const loose = 1 - (1 - G.steady) * body.ads
  const spread = (G.spread + body.bloom + moving * G.move + (state === 'down' ? 0.012 : 0)) * loose
  const ang = body.random() * Math.PI * 2, rad = spread * Math.sqrt(body.random())
  const o = { x: view.x, y: view.y, z: view.z }
  const struck = new Map(), rays = []
  for (let n = 0; n < G.pellets; n++) {
    let right = Math.cos(ang) * rad, up = Math.sin(ang) * rad
    if (n) {
      // The others ring the first, so the middle of the sight is never empty.
      const turn = ang + (n * Math.PI * 2) / (G.pellets - 1), wide = G.cone * loose * (0.45 + 0.55 * body.random())
      right += Math.cos(turn) * wide
      up += Math.sin(turn) * wide
    }
    rays.push(fly(W, G, st, o, direction(view, right, up), oc ? 1.25 : 1, struck, guest))
  }
  const hits = [...struck.values()].sort((a, b) => a.t - b.t)
  for (const h of hits) {
    h.dmg = Math.round(h.dmg)
    h.stun = h.head ? G.headStun : G.stun
  }
  if (hits.length) body.hits++
  body.bloom = Math.min(0.028, body.bloom + G.bloom)
  body.kick++
  body.pitch = Math.min(PITCH_LIMIT, body.pitch + G.climb)
  body.yaw = wrap(body.yaw - 0.0007 + body.random() * 0.0014)
  body.firedAt = body.time
  return { o, ...rays[0], rays, hits, gun: body.held }
}

/** What a host lets a guest's shot do: no more than the gun they own could, to no more zombies than it could reach. */
export function claimedHits(p, gun, claims) {
  const G = WEAPONS[gun && gun === p.gun ? gun : 0]
  const cap = G.dmg * G.pellets * G.head * gunStats(p.up).dmg * 1.25 + 1
  return claims.slice(0, G.claims).filter(Array.isArray)
    .map(([id, dmg, head]) => ({ id: id | 0, dmg: clamp(+dmg || 0, 0, cap), head: !!head, stun: head ? G.headStun : G.stun }))
}

function startReload(body, state, st) {
  if (body.reload > 0 || body.mag >= st.mag || state === 'dead' || (body.held && body.reserve <= 0)) return 0
  body.reload = body.reloadLen = st.reload
  return st.reload
}

/** Move what one reload brings, a shell or a magazine, out of the reserve. The carbine's never runs out. */
function load(body, st, shells) {
  const rounds = Math.min(st.mag - body.mag, shells ? 1 : Infinity, body.held ? body.reserve : Infinity)
  body.mag += rounds
  if (body.held) body.reserve -= rounds
}

/** Keep up with what the fight gave or took: the gun this player owns, a refill, and going down. */
function keepArmed(W, body, p) {
  const gun = p?.gun || 0
  if (gun !== body.gun) gun ? arm(body, p.up, gun) : disarm(body)
  const resupply = W.resupply || 0
  if (resupply > body.resupply && gun) arm(body, p.up, gun)
  body.resupply = resupply
  if (body.held && (p.state !== 'up' || (body.mag <= 0 && body.reserve <= 0 && body.autoReload <= 0))) swapTo(body, 0)
}

function nearestDown(W, body, guest) {
  let best = null
  let bd = REVIVE_REACH * REVIVE_REACH
  for (const p of W.players.values()) {
    if (p.id === body.id || p.state !== 'down') continue
    const at = seen(p, guest)
    const d2 = (at.x - body.x) ** 2 + (at.z - body.z) ** 2
    if (d2 < bd) {
      bd = d2
      best = p
    }
  }
  return best
}

/** The nearest thing in the yard this player can hold E on. Everyone works it out from the same shared state. `at` can be their body. */
export function nearestSpot(W, p, at = p) {
  let best = null
  let bd = Infinity
  if (!p || p.state !== 'up') return best
  for (const part of Object.values(PARTS)) {
    for (const spot of part.spots?.(W, p, at) ?? []) {
      const d2 = (spot.x - at.x) ** 2 + (spot.z - at.z) ** 2
      if (d2 < Math.min(bd, spot.reach ** 2)) {
        bd = d2
        best = spot
      }
    }
  }
  return best
}

export function stepBody(W, body, input, dt, guest = false) {
  const p = W.players.get(body.id)
  const state = p ? p.state : 'up'
  keepArmed(W, body, p)
  if ((input.swap || body.swapRequested) && body.gun && state === 'up' && body.swap <= 0) {
    if (body.held) swapTo(body, 0)
    else if (body.spare + body.reserve > 0) swapTo(body, body.gun)
  }
  body.swapRequested = false
  const G = WEAPONS[body.held]
  const st = gunStats(p ? p.up : NO_UP, body.held)
  const oc = !!p && p.oc > 0
  if (input.yaw !== undefined) body.yaw = wrap(input.yaw)
  if (input.pitch !== undefined) body.pitch = clamp(input.pitch, -PITCH_LIMIT, PITCH_LIMIT)
  const view = viewPose(body, state)
  let shot = null
  let reload = 0
  body.time += dt
  if (oc) {
    body.reload = body.autoReload = 0
    if (body.mag <= 0) load(body, st, false)
  }

  if (body.autoReload > 0) {
    body.autoReload -= dt
    if (body.autoReload <= 0 && body.mag <= 0) reload = startReload(body, state, st)
  }
  if (input.reload && !oc) reload = startReload(body, state, st) || reload

  const helping = input.revive && state === 'up' ? nearestDown(W, body, guest) : null
  body.reviving = helping ? helping.id : 0
  const spot = input.revive && !helping ? nearestSpot(W, p, body) : null
  body.using = spot && !spot.off ? spot.id : ''
  const busy = !!helping || !!body.using
  const wantsFire = !!input.fire && state !== 'dead' && !busy
  if (G.shells && wantsFire && body.mag > 0) body.reload = 0

  const forward = input.forward || 0, strafe = input.strafe || 0
  const push = Math.hypot(forward, strafe) || 1
  const ahead = Math.round(forward / push), across = Math.round(strafe / push)
  const len = Math.hypot(ahead, across)
  body.sprint = !!input.sprint && state === 'up' && !input.aim && !busy && ahead > 0 && !(wantsFire && body.reload <= 0)
  const speed = state === 'down' ? 1.1 : body.sprint ? SPRINT : WALK * (1 - 0.35 * body.ads) * (busy ? 0.3 : 1)
  body.ads = damp(body.ads, input.aim && !body.sprint && !busy && body.reload <= 0 && state !== 'dead' ? 1 : 0, 14, dt)
  if (state !== 'dead') {
    let wx = 0, wz = 0
    if (len) {
      const sin = Math.sin(body.yaw), cos = Math.cos(body.yaw)
      wx = ((cos * across - sin * ahead) / len) * speed
      wz = ((-sin * across - cos * ahead) / len) * speed
    }
    body.vx = damp(body.vx, wx, len ? 14 : 10, dt)
    body.vz = damp(body.vz, wz, len ? 14 : 10, dt)
    body.x += body.vx * dt
    body.z += body.vz * dt
    pushOut(body, P_RADIUS)
    for (const z of W.zombies.values()) {
      if (z.pdead) continue
      const at = seen(z, guest)
      const dx = body.x - at.x, dz = body.z - at.z
      const d = Math.hypot(dx, dz)
      const min = 0.62 * TYPES[z.type].scale
      if (d < min && d > 1e-4) {
        body.x += (dx / d) * (min - d) * 0.6
        body.z += (dz / d) * (min - d) * 0.6
      }
    }
    pushOut(body, P_RADIUS)
  } else body.vx = body.vz = 0

  body.fireCd -= dt
  if (body.swap > 0) body.swap -= dt
  body.bloom = damp(body.bloom, 0, 6, dt)
  body.punch = damp(body.punch, 0, 9, dt)
  if (body.reload > 0) {
    body.reload -= dt
    if (body.reload <= 0) {
      body.reload = 0
      load(body, st, G.shells)
      if (G.shells && !wantsFire) reload = startReload(body, state, st)
    }
  }
  if (wantsFire && body.reload <= 0 && body.swap <= 0) {
    if (body.mag <= 0) reload = startReload(body, state, st)
    else if (body.fireCd <= 0) {
      shot = fire(W, body, view, state, oc, st, guest)
      body.fireCd = Math.max(0, body.fireCd + st.gap * (oc ? 0.66 : 1))
      if (!oc && body.mag <= 0) body.autoReload = AUTO_RELOAD
    }
  } else if (body.fireCd < 0) body.fireCd = 0
  body.firing = body.time - body.firedAt < 0.15

  if (state !== 'dead' || W.phase === 'over') {
    body.bob += dt * Math.hypot(body.vx, body.vz) * 1.45
    body.eye = damp(body.eye, state === 'up' ? EYE : state === 'down' ? 0.55 : 0.3, state === 'dead' ? 3 : 6, dt)
    body.kick = damp(body.kick, 0, 16, dt)
  }
  return { shot, reload }
}
