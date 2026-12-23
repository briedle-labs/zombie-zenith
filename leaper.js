import { TYPES, LEAPER, SPRINT, P_RADIUS, damp, angleDamp, clamp, r2, wrap } from './rules.js'
import { pushOut } from './arena.js'

const { coil: COIL, lock: LOCK, leap: LEAP, land: LAND, near, far, wide, rest, balked } = LEAPER
/** How long the victim has between the shriek and the landing. */
const WARNING = COIL - LOCK + LEAP
const STEPS = 8
/** Guests report where they are 20 times a second. A longer silence means they are standing still. */
const SILENCE = 0.12
const TIGHTEST_TURN = 3

/** Give up on a leap: it was shot, or thrown back by a friend getting up. */
export function balk(z) {
  Object.assign(z, { st: 'walk', t: 0, leapCd: balked })
}
/** A Leaper takes a head hit, or a third of its health, before it loses its nerve. */
export function spook(z, dmg, head, hpMul) {
  z.soak += dmg
  if (head || z.soak >= TYPES.leaper.hp * hpMul * LEAPER.nerve) balk(z)
}

export function createLeapers(W, { emit, hurtPlayer }) {
  const paces = new WeakMap()
  const busy = z => z.st === 'coil' || z.st === 'leap'

  /** Learn how fast each player is going and how hard they are turning. */
  function watch(dt, ups) {
    for (const p of ups) {
      const v = paces.get(p)
      if (!v) {
        paces.set(p, { x: p.x, z: p.z, vx: 0, vz: 0, turn: 0, wait: 0 })
        continue
      }
      v.wait += dt
      if (p.x === v.x && p.z === v.z && v.wait < SILENCE) continue
      const vx = (p.x - v.x) / v.wait, vz = (p.z - v.z) / v.wait
      if (Math.hypot(vx, vz) > SPRINT * 2) Object.assign(v, { vx: 0, vz: 0, turn: 0 })
      else {
        const was = Math.atan2(v.vz, v.vx)
        v.vx = damp(v.vx, vx, 8, v.wait)
        v.vz = damp(v.vz, vz, 8, v.wait)
        const turned = Math.hypot(v.vx, v.vz) > 1.5 ? wrap(Math.atan2(v.vz, v.vx) - was) / v.wait : 0
        v.turn = damp(v.turn, clamp(turned, -TIGHTEST_TURN, TIGHTEST_TURN), 5, v.wait)
      }
      Object.assign(v, { x: p.x, z: p.z, wait: 0 })
    }
  }

  /** Where this player ends up if they carry on, curve and all. A straight line misses anyone running a circle. */
  function ahead(p) {
    const at = { x: p.x, z: p.z }
    let { vx, vz, turn } = paces.get(p) ?? { vx: 0, vz: 0, turn: 0 }
    const h = WARNING / STEPS, cos = Math.cos(turn * h), sin = Math.sin(turn * h)
    for (let i = 0; i < STEPS; i++) {
      ;[vx, vz] = [vx * cos - vz * sin, vx * sin + vz * cos]
      at.x += vx * h
      at.z += vz * h
    }
    pushOut(at, P_RADIUS)
    return at
  }

  const settle = (z, k, dt) => {
    z.vx = damp(z.vx, 0, k, dt)
    z.vz = damp(z.vz, 0, k, dt)
  }
  const face = (z, x, y, dt) => { z.yaw = angleDamp(z.yaw, Math.atan2(x - z.x, y - z.z), 12, dt) }

  function coil(z, dt, ups) {
    settle(z, 10, dt)
    const prey = ups.find(p => p.id === z.prey)
    if (!z.struck) {
      if (!prey) return balk(z)
      face(z, prey.x, prey.z, dt)
      if (z.t < LOCK) return
      const { x, z: at } = ahead(prey)
      Object.assign(z, { struck: true, tx: x, tz: at })
      emit({ k: 'shriek', at: [r2(z.x), r2(z.z)], p: z.prey })
      return
    }
    face(z, z.tx, z.tz, dt)
    if (z.t < COIL) return
    const dx = z.tx - z.x, dz = z.tz - z.z
    const reach = Math.min(1, far / (Math.hypot(dx, dz) || 1))
    Object.assign(z, { st: 'leap', t: 0, fx: z.x, fz: z.z, tx: z.x + dx * reach, tz: z.z + dz * reach })
  }

  function leap(z, ups) {
    const k = Math.min(1, z.t / LEAP)
    z.x = z.fx + (z.tx - z.fx) * k
    z.z = z.fz + (z.tz - z.fz) * k
    if (k < 1) return
    for (const p of ups) {
      if ((p.x - z.x) ** 2 + (p.z - z.z) ** 2 < wide * wide) hurtPlayer(p, TYPES.leaper.dmg * W.rec.dmgMul, z)
    }
    // It skids a little on its front.
    Object.assign(z, { st: 'land', t: 0, leapCd: rest, vx: ((z.tx - z.fx) / LEAP) * 0.2, vz: ((z.tz - z.fz) / LEAP) * 0.2 })
    emit({ k: 'land', at: [r2(z.x), r2(z.z)] })
  }

  /** One tick of a Leaper's own moves. True while it is busy with one, and it walks otherwise. */
  function step(z, prey, d, dt, ups) {
    z.leapCd -= dt
    if (z.st === 'coil') coil(z, dt, ups)
    else if (z.st === 'leap') leap(z, ups)
    else if (z.st === 'land') {
      settle(z, 7, dt)
      if (z.t >= LAND) Object.assign(z, { st: 'walk', t: 0 })
    } else {
      if (!prey || z.leapCd > 0 || z.stun > 0 || d >= near) return false
      for (const o of W.zombies.values()) if (busy(o) && o.prey === prey.id) return false
      Object.assign(z, { st: 'coil', t: 0, struck: false, soak: 0, prey: prey.id })
      emit({ k: 'coil', at: [r2(z.x), r2(z.z)], p: prey.id })
    }
    return true
  }

  return { watch, step }
}
