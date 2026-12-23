import {
  clamp, damp, wrap, createRng, EYE, P_RADIUS, WALK, SPRINT, BASE_DMG, HEAD_MULT, REVIVE_REACH, TYPES, NO_UP, gunStats, riseOffset,
} from './rules.js'
import { pushOut, rayBoxes } from './arena.js'
import * as PARTS from './parts/index.js'

const PITCH_LIMIT = 1.45
const AUTO_RELOAD = 0.18
const LONGEST_STEP = 1 / 30

/** One frame as the steps to simulate. A sprint covers a whole zombie in a slow frame, and would pass through it. */
export const strides = dt => (dt > LONGEST_STEP ? [dt / 2, dt / 2] : [dt])

export function createBody(p, seed = null) {
  const st = gunStats(p.up)
  return {
    id: p.id, x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch, eye: EYE, vx: 0, vz: 0, sprint: false, ads: 0, bob: 0, kick: 0, punch: 0,
    mag: st.mag, reload: 0, reloadLen: st.reload, autoReload: 0, fireCd: 0, bloom: 0, time: 0, firing: false, firedAt: -9,
    reviving: 0, using: '', shots: 0, hits: 0,
    random: seed === null ? Math.random : createRng(seed ^ Math.imul(p.slot + 1, 0x5bd1e995)),
  }
}

export function refit(body, up, spawn = null) {
  if (spawn) Object.assign(body, { x: spawn[0], z: spawn[1], vx: 0, vz: 0 })
  Object.assign(body, { reload: 0, autoReload: 0, mag: gunStats(up).mag })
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

function fire(W, body, view, state, oc, st, guest) {
  if (!oc) body.mag--
  body.shots++
  const moving = Math.hypot(body.vx, body.vz) / WALK
  const spread = (0.0025 + body.bloom + moving * 0.011 + (state === 'down' ? 0.012 : 0)) * (1 - 0.7 * body.ads)
  const ang = body.random() * Math.PI * 2, rad = spread * Math.sqrt(body.random())
  const o = { x: view.x, y: view.y, z: view.z }
  const d = direction(view, Math.cos(ang) * rad, Math.sin(ang) * rad)
  const { end, kind, hits } = traceShot(W, o, d, 1 + st.pierce, guest)
  const stopped = hits.length > st.pierce
  if (hits.length) body.hits++
  let falloff = 1
  for (const h of hits) {
    h.dmg = Math.round(BASE_DMG * (h.head ? HEAD_MULT : 1) * (oc ? 1.25 : 1) * st.dmg * falloff)
    falloff *= 0.7
  }
  body.bloom = Math.min(0.028, body.bloom + 0.0045)
  body.kick++
  body.pitch = Math.min(PITCH_LIMIT, body.pitch + 0.0018)
  body.yaw = wrap(body.yaw - 0.0007 + body.random() * 0.0014)
  body.firedAt = body.time
  return { o, d, end: stopped ? hits[hits.length - 1].t : end, kind: stopped ? 'none' : kind, stopped, hits }
}

function startReload(body, state, st) {
  if (body.reload > 0 || body.mag >= st.mag || state === 'dead') return 0
  body.reload = body.reloadLen = st.reload
  return st.reload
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

/** The nearest thing in the yard this player can hold E on. Everyone works it out from the same shared state. */
export function nearestSpot(W, p, at = p) {
  let best = null
  let bd = Infinity
  if (!p || p.state !== 'up') return best
  for (const part of Object.values(PARTS)) {
    for (const spot of part.spots?.(W, p) ?? []) {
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
  const st = gunStats(p ? p.up : NO_UP)
  const oc = !!p && p.oc > 0
  if (input.yaw !== undefined) body.yaw = wrap(input.yaw)
  if (input.pitch !== undefined) body.pitch = clamp(input.pitch, -PITCH_LIMIT, PITCH_LIMIT)
  const view = viewPose(body, state)
  let shot = null
  let reload = 0
  body.time += dt
  if (oc) {
    body.reload = body.autoReload = 0
    if (body.mag <= 0) body.mag = st.mag
  }

  if (body.autoReload > 0) {
    body.autoReload -= dt
    if (body.autoReload <= 0 && body.mag <= 0) reload = startReload(body, state, st)
  }
  if (input.reload && !oc) reload = startReload(body, state, st) || reload

  const helping = input.revive && state === 'up' ? nearestDown(W, body, guest) : null
  body.reviving = helping ? helping.id : 0
  body.using = (input.revive && !helping && nearestSpot(W, p, body)?.id) || ''
  const busy = !!helping || !!body.using
  const wantsFire = !!input.fire && state !== 'dead' && !busy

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
  body.bloom = damp(body.bloom, 0, 6, dt)
  body.punch = damp(body.punch, 0, 9, dt)
  if (body.reload > 0) {
    body.reload -= dt
    if (body.reload <= 0) {
      body.reload = 0
      body.mag = st.mag
    }
  }
  if (wantsFire && body.reload <= 0) {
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
