import {
  ARENA, LEAPER, NO_UP, P_RADIUS, REVIVE_REACH, TYPES, UPGRADES, WEAPONS, ZONE_R,
  clamp, createRng, gunStats, price, riseOffset, wrap,
} from '../rules.js'
import { circleFree, createFlow, rayBoxes, segmentClear } from '../arena.js'

const DT_DEFAULT = 1 / 60
const DEG = Math.PI / 180
const EARSHOT = 3.5
const RECALL = 1.5
const ESCORT = 5
const DIRS = Array.from({ length: 12 }, (_, i) => {
  const a = (i * Math.PI * 2) / 12
  return [Math.cos(a), Math.sin(a)]
})

export const PROFILES = Object.freeze({
  casual: Object.freeze({ reactionMs: 360, aimError: 6.5, movement: 'hold' }),
  steady: Object.freeze({ reactionMs: 210, aimError: 2.6, movement: 'kite' }),
  sharp: Object.freeze({ reactionMs: 95, aimError: 1.0, movement: 'kite' }),
  idle: Object.freeze({ reactionMs: 0, aimError: 0, movement: 'idle' }),
  rookie: Object.freeze({
    reactionMs: 600, aimError: 9, movement: 'hold', fov: 90, panic: 2, spray: true, reload: 'empty', buys: [1, 0, 3, 2], gun: 1,
  }),
  cautious: Object.freeze({ reactionMs: 280, aimError: 3.2, movement: 'kite', fov: 100, spacing: 1.35, healAt: 85, buys: [5, 3, 1, 0], gun: 2 }),
  marksman: Object.freeze({ reactionMs: 190, aimError: 1.5, movement: 'kite', fov: 100, spacing: 0.75, headRange: 24, buys: [0, 4, 0, 2], gun: 2 }),
  medic: Object.freeze({ reactionMs: 260, aimError: 3, movement: 'kite', fov: 100, rescue: 'always', buys: [5, 2, 1, 0], gun: 1 }),
})

export const CREWS = Object.freeze({ mixed: Object.freeze(['marksman', 'medic', 'cautious', 'rookie']) })

/** Turn a profile, a crew name or one profile per seat into one profile per seat. */
export function seats(profile, players) {
  const crew = CREWS[profile] ?? profile
  if (!Array.isArray(crew)) return Array(players).fill(crew)
  if (crew.length < players || (crew === profile && crew.length !== players)) throw new Error('Supply one profile per player')
  return crew.slice(0, players)
}

function resolveProfile(profile) {
  let raw = profile
  if (typeof profile === 'string') {
    raw = PROFILES[profile]
    if (!raw) throw new Error(`Unknown agent profile: ${profile}`)
  }
  if (!raw || typeof raw !== 'object') throw new Error('Agent profile must be a preset name or object')
  const { reactionMs, aimError, movement } = raw
  if (typeof reactionMs !== 'number' || !Number.isFinite(reactionMs) || reactionMs < 0) {
    throw new Error('Agent reactionMs must be a non-negative finite number')
  }
  if (typeof aimError !== 'number' || !Number.isFinite(aimError) || aimError < 0) {
    throw new Error('Agent aimError must be a non-negative finite number')
  }
  if (movement !== 'hold' && movement !== 'kite' && movement !== 'idle') {
    throw new Error(`Agent movement must be 'hold', 'kite' or 'idle', got ${String(movement)}`)
  }
  const { fov = 360, panic = 1, spacing = 1, healAt = 65, rescue = 'safe', reload = 'early', spray = false, buys = [], shop = 'break', gun = 0 } = raw
  for (const [name, value, min, max] of [['fov', fov, 30, 360], ['panic', panic, 1, 5], ['spacing', spacing, 0.25, 3], ['healAt', healAt, 0, 100]]) {
    if (!Number.isFinite(value) || value < min || value > max) throw new Error(`Agent ${name} must be from ${min} to ${max}`)
  }
  for (const [name, value, choices] of [['rescue', rescue, ['safe', 'always']], ['reload', reload, ['early', 'empty']], ['shop', shop, ['break', 'any']]]) {
    if (!choices.includes(value)) throw new Error(`Agent ${name} must be ${choices.join(' or ')}`)
  }
  if (!Array.isArray(buys) || buys.some(i => !Number.isInteger(i) || !UPGRADES[i])) throw new Error('Agent buys must list armory indexes from 0 to 5')
  if (gun !== 0 && !WEAPONS[gun]) throw new Error('Agent gun must be 0, or the second gun it wants from the lockers')
  const skill = clamp(1 - aimError / 6.5, 0, 1)
  return {
    sight: (fov * DEG) / 2, panic, spacing, healAt, buys, shop, gun,
    always: rescue === 'always', topUp: reload === 'early',
    idle: movement === 'idle',
    kite: movement === 'kite',
    reaction: reactionMs / 1000,
    errRad: aimError * DEG,
    skill,
    turnRate: 9.0 + skill * 7.0,
    maxTurn: 2.6 + skill * 1.9,
    pitchRate: 8.5 + skill * 6.5,
    maxPitch: 2.2 + skill * 1.8,
    kickComp: clamp(0.95 - aimError * 0.14, 0.1, 0.95),
    headRange: raw.headRange ?? (aimError <= 1.6 ? 15.5 : 0),
    chestFrac: aimError <= 1.6 ? 1.38 : aimError <= 3.5 ? 1.28 : 1.02,
    adsMin: aimError >= 4.5 ? 11.5 : 8.0,
    fireMargin: 0.008 + (1 - skill) * 0.04 + (spray ? 0.08 : 0),
  }
}

function slotSeed(seed, slot) {
  const s = Number.isFinite(seed) ? seed >>> 0 : 0
  const k = Number.isFinite(slot) ? slot >>> 0 : 0
  let h = (s ^ Math.imul(k + 1, 0x9e3779b1)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0
  return (h ^ (h >>> 16)) >>> 0
}

function idleInput(me) {
  return {
    forward: 0,
    strafe: 0,
    yaw: me.yaw,
    pitch: me.pitch,
    fire: false,
    aim: false,
    sprint: false,
    reload: false,
    revive: false,
  }
}

function sampleDrift(rng, rad) {
  if (rad <= 0) return [0, 0]
  const a = rng() * Math.PI * 2
  const r = rad * (0.45 + 0.9 * rng())
  return [Math.cos(a) * r, Math.sin(a) * r * 0.72]
}

function rayClear(o, tx, ty, tz, pad) {
  if (ty <= 0.08) return false
  const dx = tx - o.x
  const dy = ty - o.y
  const dz = tz - o.z
  const dist = Math.hypot(dx, dy, dz)
  if (dist < 1e-4) return true
  const d = { x: dx / dist, y: dy / dist, z: dz / dist }
  if (d.y < -1e-4 && -o.y / d.y < dist - 0.05) return false
  return rayBoxes(o, d) >= dist - pad
}

function aimPoint(o, z, cfg, dist) {
  const T = TYPES[z.type] || TYPES.walker
  const s = T.scale
  const y0 = riseOffset(z) * s
  const fx = Math.sin(z.yaw)
  const fz = Math.cos(z.yaw)
  const head = {
    x: z.x + fx * 0.14 * s,
    y: y0 + 1.52 * s,
    z: z.z + fz * 0.14 * s,
    r: 0.25 * s,
    head: true,
  }
  const chestY = y0 + cfg.chestFrac * s
  const chestOk = y0 + 1.42 * s > 0.25 && chestY > 0.12
  const chest = chestOk ? { x: z.x, y: chestY, z: z.z, r: 0.34 * s, head: false } : null
  const preferHead = dist <= cfg.headRange
  const first = preferHead ? head : chest
  const second = preferHead ? chest : head
  if (first && rayClear(o, first.x, first.y, first.z, first.r * 0.65)) return { ...first, dist }
  if (second && rayClear(o, second.x, second.y, second.z, second.r * 0.65)) return { ...second, dist }
  return null
}

/** The enemies this player could know about: on screen, close enough to hear, or seen a moment ago. */
function awareOf(mem, me, enemies, cfg, now) {
  if (cfg.sight >= Math.PI) return enemies
  const known = []
  const noticedAt = new Map()
  for (const z of enemies) {
    const dx = me.x - z.x, dz = me.z - z.z
    const noticed = Math.hypot(dx, dz) < EARSHOT || Math.abs(wrap(Math.atan2(dx, dz) - me.yaw)) <= cfg.sight
    const at = noticed ? now : mem.noticedAt.get(z.id)
    if (at === undefined || now - at > RECALL) continue
    noticedAt.set(z.id, at)
    known.push(z)
  }
  mem.noticedAt = noticedAt
  return known
}

function updateSight(mem, o, enemies, cfg, now) {
  const visible = []
  const aliveIds = new Set()
  let nearest = Infinity, runnerDist = Infinity
  for (const z of enemies) {
    aliveIds.add(z.id)
    const dist = Math.hypot(z.x - o.x, z.z - o.z)
    if (z.st !== 'rise' || z.t >= 0.5) {
      nearest = Math.min(nearest, dist)
      if (z.type === 'runner') runnerDist = Math.min(runnerDist, dist)
    }
    const pt = aimPoint(o, z, cfg, dist)
    if (pt) {
      if (!mem.seenAt.has(z.id)) mem.seenAt.set(z.id, now)
      mem.lostAt.delete(z.id)
      visible.push({ z, pt })
    } else if (mem.seenAt.has(z.id)) {
      const lost = mem.lostAt.get(z.id)
      if (lost === undefined) mem.lostAt.set(z.id, now)
      else if (now - lost > 0.2) {
        mem.seenAt.delete(z.id)
        mem.lostAt.delete(z.id)
      }
    }
  }
  for (const id of mem.seenAt.keys()) {
    if (!aliveIds.has(id)) {
      mem.seenAt.delete(id)
      mem.lostAt.delete(id)
    }
  }
  if (visible.length) mem.lastVisibleAt = now
  return { visible, nearest, runnerDist }
}

function pickTarget(mem, me, visible, allies, cfg, now) {
  const curYaw = wrap(me.yaw)
  let best = null
  let bestScore = -1
  for (const item of visible) {
    const { z, pt } = item
    const seen = mem.seenAt.get(z.id)
    if (seen === undefined || now - seen < cfg.reaction) continue
    const d = Math.max(1.0, pt.dist)
    let score = 10 / d
    if (z.type === 'runner') score *= d < 8 ? 1.7 : 1.35
    else if (z.type === 'brute') score *= d < 8 ? 1.45 : 0.9
    if (z.st === 'coil') score *= 3
    if (z.st === 'rise') score *= 0.65
    else if (z.st === 'atk' && d < 4) score *= 1.35
    const yawTo = Math.atan2(-(pt.x - me.x), -(pt.z - me.z))
    const ang = Math.abs(wrap(yawTo - curYaw))
    if (ang < 1.0) score *= 1.45
    else if (ang > 1.75 && d > 6.0) score *= 0.28
    for (const a of allies) {
      if (a.state === 'down' && Math.hypot(z.x - a.x, z.z - a.z) < 4) {
        score *= 1.25
        break
      }
    }
    if (z.id === mem.targetId) {
      score *= z.hp <= 45 ? 1.7 : 1.4
    }
    if (score > bestScore) {
      bestScore = score
      best = item
    }
  }
  if (best && best.z.id !== mem.targetId) {
    const hadTarget = mem.targetId !== 0
    mem.targetId = best.z.id
    mem.targetSwitchAt = hadTarget ? now : now - cfg.reaction
  } else if (!best) {
    mem.targetId = 0
  }
  return best
}

function isDesignatedRescuer(me, downed, allies) {
  const myD2 = (me.x - downed.x) ** 2 + (me.z - downed.z) ** 2
  for (const a of allies) {
    if (a.state !== 'up') continue
    const d2 = (a.x - downed.x) ** 2 + (a.z - downed.z) ** 2
    if (d2 + 0.25 < myD2 || (Math.abs(d2 - myD2) <= 0.25 && a.slot < me.slot)) return false
  }
  return true
}

function pickObjective(me, allies, crates, errands, zone, enemies, phase, cfg, mem, now) {
  if (me.state === 'down') {
    let best = null
    let bd = Infinity
    for (const a of allies) {
      if (a.state !== 'up') continue
      const d = Math.hypot(a.x - me.x, a.z - me.z)
      if (d < bd) {
        bd = d
        best = a
      }
    }
    return best ? { kind: 'crawl', x: best.x, z: best.z, stop: 1.3 } : { kind: 'none', x: me.x, z: me.z, stop: 0 }
  }

  let rescue = null
  let rescueD = Infinity
  for (const a of allies) {
    if (a.state !== 'down') continue
    const d = Math.hypot(a.x - me.x, a.z - me.z)
    if (d < rescueD && (cfg.always || d <= REVIVE_REACH - 0.1 || isDesignatedRescuer(me, a, allies))) {
      rescueD = d
      rescue = a
    }
  }
  if (rescue) {
    return { kind: 'revive', x: rescue.x, z: rescue.z, stop: REVIVE_REACH - 0.55, ally: rescue, dist: rescueD }
  }

  let errand = null
  for (const e of errands) {
    if ((phase === 'break' || e.want >= 1) && e.want > (errand?.want ?? 0)) errand = e
  }
  if (errand) {
    mem.strayed = true
    return { kind: 'crate', x: errand.x, z: errand.z, stop: 0.35, hold: errand.hold, route: errand.hold }
  }

  let bestCrate = null
  let crateScore = 0
  for (const c of crates) {
    const needMed = c.kind === 'med' && (me.hp < cfg.healAt || (phase === 'break' && me.hp < 90))
    const needOc = c.kind === 'oc' && me.oc < 2 && (cfg.kite || phase === 'break')
    if (!needMed && !needOc) continue
    const d = Math.hypot(c.x - me.x, c.z - me.z)
    const maxD = phase === 'break' ? 24 : cfg.kite ? (needMed && me.hp < 45 ? 16 : 12) : 8
    if (d > maxD) continue
    let crowd = 0
    for (const z of enemies) {
      if (Math.hypot(z.x - c.x, z.z - c.z) < 3.2) crowd++
    }
    if (crowd >= 2 && me.hp > 35) continue
    const s = (needMed ? 1.3 : 1.0) / Math.max(1.5, d)
    if (s > crateScore) {
      crateScore = s
      bestCrate = c
    }
  }
  if (bestCrate) {
    return { kind: 'crate', x: bestCrate.x, z: bestCrate.z, stop: 0.35 }
  }

  if (zone) {
    const ang = (me.slot % 4) * (Math.PI / 2) + 0.4
    const r = ZONE_R * 0.42
    let gx = zone.x + Math.cos(ang) * r
    let gz = zone.z + Math.sin(ang) * r
    if (!circleFree(gx, gz, P_RADIUS + 0.25)) {
      gx = zone.x
      gz = zone.z
    }
    return { kind: 'zone', x: gx, z: gz, stop: 1.0 }
  }

  if (!cfg.kite) {
    if (enemies.length && now - mem.lastVisibleAt > 1.8) {
      return { kind: 'seek', x: 0, z: 0, stop: 2.2 }
    }
    if (mem.strayed && phase === 'break') {
      if (Math.hypot(mem.anchorX - me.x, mem.anchorZ - me.z) > 2.6) return { kind: 'crate', x: mem.anchorX, z: mem.anchorZ, stop: 2.6, route: true }
      mem.strayed = false
    }
    return { kind: 'hold', x: mem.anchorX, z: mem.anchorZ, stop: 2.6 }
  }

  if (enemies.length && now - mem.lastVisibleAt > 1.8) {
    return { kind: 'seek', x: 0, z: 0, stop: 2.5 }
  }
  if (cfg.always) {
    let mate = null
    let md = Infinity
    for (const a of allies) {
      const d = a.state === 'up' ? Math.hypot(a.x - me.x, a.z - me.z) : Infinity
      if (d < md) {
        md = d
        mate = a
      }
    }
    if (md > ESCORT && mate) return { kind: 'escort', x: mate.x, z: mate.z, stop: ESCORT }
  }
  return { kind: 'kite', x: 0, z: 0, stop: 0 }
}

function holdBackStep(me, enemies, holdBack) {
  let rx = 0
  let rz = 0
  if (holdBack) {
    let bestZ = null
    let bd = Infinity
    for (const z of enemies) {
      if (z.st === 'rise' && z.t < 0.45) continue
      const d = Math.hypot(z.x - me.x, z.z - me.z)
      if (d < bd) {
        bd = d
        bestZ = z
      }
    }
    if (bestZ && bd > 1e-3) {
      rx = (me.x - bestZ.x) / bd
      rz = (me.z - bestZ.z) / bd
    }
  } else {
    const cl = Math.hypot(me.x, me.z) || 1
    rx = -me.x / cl
    rz = -me.z / cl
  }
  if (circleFree(me.x + rx * 1.1, me.z + rz * 1.1, P_RADIUS + 0.12)) {
    return { mx: rx, mz: rz, revive: false, sprint: false }
  }
  const lx = -rz
  const lz = rx
  if (circleFree(me.x + lx * 1.1, me.z + lz * 1.1, P_RADIUS + 0.12)) {
    return { mx: lx, mz: lz, revive: false, sprint: false }
  }
  return { mx: -lx, mz: -lz, revive: false, sprint: false }
}

function nearbyThreats(me, enemies, cfg) {
  const threats = []
  const scale = (cfg.kite ? 1.15 : 0.75) * cfg.spacing
  for (const z of enemies) {
    if (z.st === 'rise' && z.t < 0.45) continue
    const ex = z.x - me.x, ez = z.z - me.z
    const d = Math.hypot(ex, ez)
    const radius = cfg.spacing * (cfg.kite
      ? (z.type === 'runner' ? 10.5 : z.type === 'brute' ? 8.5 : 7.2)
      : (z.type === 'runner' ? 3.8 : z.type === 'brute' ? 3.6 : 3.2))
    if (d >= radius || d < 1e-3) continue
    const danger = (z.type === 'runner' ? 6 : z.type === 'brute' ? 4.8 : 3.6) * (z.st === 'coil' ? 3 : 1)
    threats.push({ ex, ez, d, weight: ((radius - d) / radius) * danger * scale })
  }
  return threats
}

function nearbyAllies(me, allies) {
  const friends = []
  for (const a of allies) {
    if (a.state !== 'up') continue
    const ax = a.x - me.x, az = a.z - me.z
    const d = Math.hypot(ax, az)
    if (d < 2.6 && d > 1e-3) friends.push({ ax, az, d })
  }
  return friends
}

/** Cut back the way you came, once you have had time to hear the shriek. */
function dodge(me, enemies, cfg, mem) {
  for (const z of enemies) {
    const since = z.st === 'coil' ? z.t - LEAPER.lock : z.st === 'leap' ? z.t + LEAPER.coil - LEAPER.lock : -1
    if (since < cfg.reaction) continue
    const ex = me.x - z.x, ez = me.z - z.z
    if (Math.hypot(ex, ez) > LEAPER.far || Math.abs(wrap(Math.atan2(ex, ez) - z.yaw)) > 0.6) continue
    // It decided from where I was going at the shriek, so keep to one answer until it lands.
    if (mem.dodging?.id !== z.id) {
      const pace = Math.hypot(mem.moveX, mem.moveZ)
      const [mx, mz] = pace > 0.4 ? [-mem.moveX / pace, -mem.moveZ / pace] : [Math.cos(z.yaw), -Math.sin(z.yaw)]
      mem.dodging = { id: z.id, mx, mz }
    }
    return { mx: mem.dodging.mx, mz: mem.dodging.mz, revive: false, sprint: false }
  }
  mem.dodging = null
  return null
}

const flow = createFlow()
/** Which way to go when cover stands between here and there. Heading straight for it can end against a sandbag. */
function around(me, goal) {
  const way = { x: 0, z: 0 }
  flow.buildFlow([goal])
  return flow.flowDir(me.x, me.z, way) ? [way.x, way.z] : null
}

function chooseMove(me, enemies, allies, obj, cfg, mem, now, nearest) {
  const dxObj = obj.x - me.x
  const dzObj = obj.z - me.z
  const distObj = Math.hypot(dxObj, dzObj)

  if (obj.kind === 'revive' && obj.dist <= REVIVE_REACH - 0.15) {
    const urgent = obj.ally.bleed < 8
    const safe = nearest > 2.3 || (me.hp > 40 && nearest > 1.45)
    if (safe || urgent || cfg.always) return { mx: 0, mz: 0, revive: true, sprint: false }
  }

  if (me.state === 'down') {
    if (distObj <= obj.stop) return { mx: 0, mz: 0, revive: false, sprint: false }
    return { mx: dxObj / distObj, mz: dzObj / distObj, revive: false, sprint: false }
  }

  const cut = dodge(me, enemies, cfg, mem)
  if (cut) return cut

  if (!cfg.kite) {
    if (nearest < 2.2) mem.holdBack = true
    else if (nearest > 3.1) mem.holdBack = false
    if (obj.kind === 'hold') {
      const nearEdge = Math.max(Math.abs(me.x), Math.abs(me.z)) > ARENA - 2.2
      if (!mem.holdBack && !nearEdge) return { mx: 0, mz: 0, revive: false, sprint: false }
      return holdBackStep(me, enemies, mem.holdBack)
    }
    if (obj.kind === 'zone' && distObj <= obj.stop && !mem.holdBack) {
      return { mx: 0, mz: 0, revive: false, sprint: false }
    }
  }

  const kiteZoneCalm = cfg.kite && obj.kind === 'zone' && distObj <= 1.2 && nearest > 6.2
  if (kiteZoneCalm || (obj.kind === 'kite' && !enemies.length)) {
    return { mx: 0, mz: 0, revive: false, sprint: false }
  }

  const centerDist = Math.hypot(me.x, me.z)
  let tx = centerDist > 0.5 ? (-me.z / centerDist) * mem.orbitDir : mem.orbitDir
  let tz = centerDist > 0.5 ? (me.x / centerDist) * mem.orbitDir : 0

  if (cfg.kite && now - mem.orbitFlipAt > 3.2) {
    let aheadDanger = 0
    let behindDanger = 0
    for (const z of enemies) {
      const ex = z.x - me.x
      const ez = z.z - me.z
      const d = Math.hypot(ex, ez)
      if (d > 8 || d < 0.2) continue
      const dot = (ex * tx + ez * tz) / d
      const w = (8 - d) * (z.type === 'runner' ? 1.5 : 1)
      if (dot > 0.35) aheadDanger += w
      else if (dot < -0.35) behindDanger += w
    }
    if (aheadDanger > behindDanger + 7.5) {
      mem.orbitDir = -mem.orbitDir
      mem.orbitFlipAt = now
      tx = -tx
      tz = -tz
    }
  }
  const hasGoal = obj.kind !== 'kite' && distObj > obj.stop
  const goalClear = hasGoal && segmentClear(me.x, me.z, obj.x, obj.z, P_RADIUS + 0.18)
  let gx = hasGoal ? dxObj / distObj : 0
  let gz = hasGoal ? dzObj / distObj : 0
  if (hasGoal && obj.route && !goalClear) [gx, gz] = around(me, obj) ?? [gx, gz]

  const candidates = hasGoal ? [[gx, gz], ...DIRS] : DIRS
  let bestX = 0
  let bestZ = 0
  let bestScore = -1e9
  const prevLen = Math.hypot(mem.moveX, mem.moveZ)
  const wallLimit = ARENA - 1.4
  const threats = nearbyThreats(me, enemies, cfg)
  const friends = nearbyAllies(me, allies)

  for (const [ux, uz] of candidates) {
    const px1 = me.x + ux * 1.1
    const pz1 = me.z + uz * 1.1
    const px2 = me.x + ux * 2.4
    const pz2 = me.z + uz * 2.4
    let score = 0

    if (!circleFree(px1, pz1, P_RADIUS + 0.14) || !segmentClear(me.x, me.z, px1, pz1, P_RADIUS + 0.08)) {
      score -= 14
    } else if (!circleFree(px2, pz2, P_RADIUS + 0.14) || !segmentClear(me.x, me.z, px2, pz2, P_RADIUS + 0.08)) {
      score -= 4.5
    }

    const edge = Math.max(Math.abs(px2), Math.abs(pz2))
    if (edge > wallLimit) score -= (edge - wallLimit) * 3.5

    for (const { ex, ez, d, weight } of threats) {
      const toward = (ex * ux + ez * uz) / d
      score -= toward * weight
      if (d < 5 && toward > 0) score -= toward * (5 - d) * (cfg.kite ? 2.8 : 1.1)
    }

    for (const { ax, az, d } of friends) {
      score -= ((ax * ux + az * uz) / d) * ((2.6 - d) / 2.6) * 1.8
    }

    if (hasGoal) {
      const pull = obj.kind === 'revive' ? 5.8 : obj.kind === 'crate' ? 4.2 : obj.kind === 'zone' ? 4.0 : 2.8
      const dotGoal = gx * ux + gz * uz
      score += dotGoal * (goalClear ? pull : pull * 0.85)
    }

    if (cfg.kite) {
      const orbitPull = obj.kind === 'zone' ? 1.1 : 2.1
      score += (tx * ux + tz * uz) * orbitPull
      const nextR = Math.hypot(px2, pz2)
      if (nextR > 13.5) score -= (nextR - 13.5) * 0.9
      else if (nextR < 4.0 && obj.kind === 'kite') score -= (4.0 - nextR) * 0.45
    }

    if (prevLen > 0.2) {
      score += ((mem.moveX * ux + mem.moveZ * uz) / prevLen) * 1.25
    }

    if (score > bestScore) {
      bestScore = score
      bestX = ux
      bestZ = uz
    }
  }

  const urgentRun = (obj.kind === 'revive' && distObj > 3.2)
    || (obj.kind === 'crate' && distObj > 4.0)
    || (obj.kind === 'zone' && distObj > 5.0 && nearest > 5.5)
    || (obj.kind === 'seek' && distObj > 4.0)
  return { mx: bestX, mz: bestZ, revive: false, sprint: urgentRun }
}

function toWasd(mx, mz, yaw, prevFwd, prevStr) {
  const len = Math.hypot(mx, mz)
  if (len < 0.15) return [0, 0]
  const ux = mx / len
  const uz = mz / len
  const fx = -Math.sin(yaw)
  const fz = -Math.cos(yaw)
  const rx = Math.cos(yaw)
  const rz = -Math.sin(yaw)
  const lf = ux * fx + uz * fz
  const ls = ux * rx + uz * rz
  const fHi = prevFwd === 0 ? 0.42 : 0.3
  const sHi = prevStr === 0 ? 0.42 : 0.3
  const fwd = lf > fHi ? 1 : lf < -fHi ? -1 : 0
  const str = ls > sHi ? 1 : ls < -sHi ? -1 : 0
  return [fwd, str]
}

function stepYaw(mem, cur, target, rate, maxSpeed, dt) {
  let diff = wrap(target - cur)
  if (Math.abs(diff) > 2.35) {
    if (!mem.turnSign) mem.turnSign = diff >= 0 ? 1 : -1
    if (Math.sign(diff) !== mem.turnSign) diff += mem.turnSign * Math.PI * 2
  } else if (Math.abs(diff) < 1.5) {
    mem.turnSign = 0
  }
  const want = diff * (1 - Math.exp(-rate * dt))
  const step = clamp(want, -maxSpeed * dt, maxSpeed * dt)
  return wrap(cur + step)
}

function stepPitch(cur, target, rate, maxSpeed, dt) {
  const diff = target - cur
  const want = diff * (1 - Math.exp(-rate * dt))
  const step = clamp(want, -maxSpeed * dt, maxSpeed * dt)
  return clamp(cur + step, -1.2, 1.2)
}

function aimDir(yaw, pitch) {
  const cp = Math.cos(pitch)
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp }
}

/** Stand still and hold E once the bot is where its errand wants it. */
function runErrand(controls, obj, me) {
  if (obj.hold && Math.hypot(obj.x - me.x, obj.z - me.z) < 0.9) Object.assign(controls, { forward: 0, strafe: 0, sprint: false, revive: true })
}

/**
 * Bring up the second gun when it suits the crowd, and put it away once it hasn't for a while.
 * Returns whether to swap, and the gun in hand as the rest of the bot reads it, with its magazine on the carbine's scale.
 */
function chooseGun(view, enemies, mem, now) {
  const { me } = view, { gun, held } = me
  if (!gun) return { me, swap: false }
  const near = []
  for (const z of enemies) {
    if (z.st !== 'rise' || z.t > 0.5) near.push({ brute: z.type === 'brute', d: Math.hypot(z.x - me.x, z.z - me.z), a: Math.atan2(z.x - me.x, z.z - me.z) })
  }
  const G = WEAPONS[gun], within = d => near.filter(n => n.d < d).length
  let want = false
  if (G.shells) want = within(6) >= (held ? 1 : 2) && !(held && me.mag <= 0)
  else {
    const lane = near.filter(n => n.d > 4).map(n => n.a).sort((a, b) => a - b)
    want = !within(7) && (near.some(n => n.brute) || lane.some((a, i) => lane[i + 2] - a < 0.09))
  }
  if (held ? me.mag + me.reserve <= 0 : me.spare + me.reserve <= 0) want = false
  // A slow rifle in a crowd is what ends a run, so it goes away at once and stays away for a while.
  const settled = G.shells === want ? 0.6 : 3
  const swap = me.state === 'up' && want !== !!held && now - mem.swapAt > settled
  if (swap) mem.swapAt = now
  if (!held) return { me, swap }
  const share = me.reserve > 0 ? me.mag / gunStats(me.up, gun).mag : 1
  // Firing stops a shell reload, so with something close there is no reason to wait for it.
  return { swap, me: { ...me, reload: G.shells && me.mag > 0 && within(7) ? 0 : me.reload, mag: me.mag > 0 ? Math.max(1, Math.round(share * gunStats(me.up).mag)) : 0 } }
}

function nextBuy(mem, cfg, me, phase, obj) {
  if (!cfg.buys.length || (cfg.shop === 'break' && phase !== 'break')) return null
  // The cash is for whatever is at the end of this walk.
  if (obj.hold) return null
  while (mem.buys.length && price(me, mem.buys[0]) === Infinity) mem.buys.shift()
  const sensible = i => price(me, i) < Infinity && !(UPGRADES[i].charge && price(me, i) > me.cash / 2)
  let item = mem.buys.find(sensible)
  if (item === undefined) {
    const open = UPGRADES.map((_, i) => i).filter(sensible)
    if (!open.length) return null
    item = open.reduce((a, b) => (price(me, b) < price(me, a) ? b : a))
  }
  if (me.cash < price(me, item)) return null
  const next = mem.buys.indexOf(item)
  if (next >= 0) mem.buys.splice(next, 1)
  return item
}

export function makeAgent(profile, seed = 0, slot = 0) {
  const cfg = resolveProfile(profile)
  const rng = createRng(slotSeed(seed, slot))
  const [initY, initP] = sampleDrift(rng, cfg.errRad)
  const [nextY, nextP] = sampleDrift(rng, cfg.errRad)
  const mem = {
    prevTime: null,
    targetId: 0,
    targetSwitchAt: -9,
    seenAt: new Map(),
    lostAt: new Map(),
    lastVisibleAt: -9,
    errFromYaw: initY,
    errFromPitch: initP,
    errToYaw: nextY,
    errToPitch: nextP,
    errStartAt: 0,
    errDur: 0.55 + rng() * 0.3,
    turnSign: 0,
    orbitDir: rng() < 0.5 ? 1 : -1,
    orbitFlipAt: -9,
    holdBack: false,
    moveX: 0,
    moveZ: 0,
    fwd: 0,
    str: 0,
    adsOn: false,
    adsAt: -9,
    sprintOn: false,
    sprintAt: -9,
    anchorX: null,
    anchorZ: null,
    lookYaw: null,
    noticedAt: new Map(),
    buys: [...cfg.buys],
    strayed: false,
    swapAt: -9,
  }

  return function act(view) {
    let { me } = view
    if (cfg.idle || !me || me.state === 'dead' || view.phase === 'over' || view.phase === 'lobby') {
      return me ? idleInput(me) : {
        forward: 0, strafe: 0, yaw: 0, pitch: 0,
        fire: false, aim: false, sprint: false, reload: false, revive: false,
      }
    }

    const now = Number.isFinite(view.time) ? view.time : (view.tick || 0) * DT_DEFAULT
    const dt = mem.prevTime === null ? DT_DEFAULT : clamp(now - mem.prevTime, 1 / 240, 0.2)
    if (mem.prevTime === null) mem.errStartAt = now
    mem.prevTime = now
    if (mem.anchorX === null) {
      mem.anchorX = me.x
      mem.anchorZ = me.z
      mem.lookYaw = wrap(me.yaw)
    }

    const enemies = awareOf(mem, me, view.enemies || [], cfg, now)
    const hands = chooseGun(view, enemies, mem, now)
    me = hands.me
    const allies = view.allies || []
    const crates = view.crates || []
    const up = me.up || NO_UP
    const st = gunStats(up)
    const eye = { x: me.x, y: me.eye, z: me.z }

    const { visible, nearest, runnerDist } = updateSight(mem, eye, enemies, cfg, now)
    const target = pickTarget(mem, me, visible, allies, cfg, now)
    const obj = pickObjective(me, allies, crates, (view.errands || []).filter(e => !e.gun || e.gun === cfg.gun), view.zone || null, enemies, view.phase, cfg, mem, now)
    const move = chooseMove(me, enemies, allies, obj, cfg, mem, now, nearest)

    const blend = 1 - Math.exp(-9 * dt)
    mem.moveX += (move.mx - mem.moveX) * blend
    mem.moveZ += (move.mz - mem.moveZ) * blend

    const reviving = move.revive
    let wantReload = false
    if (!reviving && me.reload <= 0 && me.mag < st.mag) {
      if (me.oc > 0) {
        wantReload = false
      } else if (me.mag <= 0) {
        wantReload = true
      } else if (!cfg.topUp) {
        wantReload = false
      } else if (view.phase === 'break') {
        wantReload = true
      } else if (!target && !visible.length && me.mag < st.mag * 0.65) {
        wantReload = true
      } else if (me.mag <= Math.max(4, Math.floor(st.mag * 0.2)) && nearest > 6.5) {
        wantReload = true
      }
    }

    if (now - mem.errStartAt >= mem.errDur) {
      mem.errFromYaw = mem.errToYaw
      mem.errFromPitch = mem.errToPitch
      const [ey, ep] = sampleDrift(rng, cfg.errRad)
      mem.errToYaw = ey
      mem.errToPitch = ep
      mem.errStartAt = now
      mem.errDur = 0.5 + rng() * 0.35
    }
    const u = clamp((now - mem.errStartAt) / mem.errDur, 0, 1)
    const sm = u * u * (3 - 2 * u)
    const nerves = cfg.panic === 1 ? 1 : 1 + (cfg.panic - 1) * clamp((5 - nearest) / 3, 0, 1)
    const errYaw = (mem.errFromYaw + (mem.errToYaw - mem.errFromYaw) * sm) * nerves
    const errPitch = (mem.errFromPitch + (mem.errToPitch - mem.errFromPitch) * sm) * nerves

    const curYaw = wrap(me.yaw)
    const curPitch = clamp(me.pitch, -1.45, 1.45)
    let goalYaw = mem.lookYaw
    let goalPitch = 0
    let targetDist = Infinity
    let targetRadius = 0.25

    if (target) {
      const pt = target.pt
      const dx = pt.x - eye.x
      const dy = pt.y - eye.y
      const dz = pt.z - eye.z
      const horiz = Math.hypot(dx, dz) || 1e-4
      const trueYaw = Math.atan2(-dx, -dz)
      const truePitch = Math.atan2(dy, horiz)
      goalYaw = wrap(trueYaw + errYaw)
      goalPitch = clamp(truePitch + errPitch - (me.kick || 0) * 0.012 * cfg.kickComp, -1.2, 1.2)
      targetDist = pt.dist
      targetRadius = pt.r
      mem.lookYaw = trueYaw
    } else if (cfg.sight < Math.PI && view.left > 0 && view.phase === 'wave') {
      goalYaw = wrap(curYaw + 0.8)
      mem.lookYaw = curYaw
    } else if (Math.hypot(move.mx, move.mz) > 0.2) {
      goalYaw = Math.atan2(-move.mx, -move.mz)
      goalPitch = 0
      mem.lookYaw = goalYaw
    } else {
      const cx = (view.zone ? view.zone.x : 0) - me.x
      const cz = (view.zone ? view.zone.z : 0) - me.z
      if (Math.hypot(cx, cz) > 1.5) goalYaw = Math.atan2(-cx, -cz)
      goalPitch = 0
    }

    const yaw = stepYaw(mem, curYaw, goalYaw, cfg.turnRate, cfg.maxTurn, dt)
    const pitch = stepPitch(curPitch, goalPitch, cfg.pitchRate, cfg.maxPitch, dt)

    const [forward, strafe] = toWasd(move.mx, move.mz, yaw, mem.fwd, mem.str)
    mem.fwd = forward
    mem.str = strafe

    const wantSprintRaw = me.state === 'up' && !reviving && forward === 1 && move.sprint && (!target || me.reload > 0 || nearest > 9)
    if (wantSprintRaw !== mem.sprintOn && (now - mem.sprintAt >= 0.4 || !wantSprintRaw)) {
      mem.sprintOn = wantSprintRaw
      mem.sprintAt = now
    }
    const sprint = mem.sprintOn && forward === 1 && !reviving

    const canShoot = !reviving && !wantReload && !sprint && me.reload <= 0 && (me.mag > 0 || me.oc > 0)
    let fire = false
    if (target && canShoot) {
      const switchWait = cfg.reaction * 0.4
      if (now - mem.targetSwitchAt >= switchWait) {
        const effPitch = pitch + (me.kick || 0) * 0.012
        const goalErrYaw = Math.abs(wrap(yaw - goalYaw))
        const goalErrPitch = Math.abs(pitch - goalPitch)
        const angSize = Math.atan2(targetRadius, Math.max(0.8, targetDist))
        const tol = angSize + cfg.fireMargin
        if (goalErrYaw <= tol && goalErrPitch <= tol * 1.15) {
          const d = aimDir(yaw, effPitch)
          const boxT = rayBoxes(eye, d)
          const lowT = rayBoxes(eye, aimDir(yaw, effPitch - 0.01))
          if (boxT >= targetDist - targetRadius * 0.6 && lowT >= targetDist - targetRadius) {
            fire = true
          }
        }
      }
    }

    const wantAdsRaw = me.state !== 'dead' && !reviving && !sprint && !wantReload && me.reload <= 0 && !!target
      && runnerDist > 7.0
      && (mem.adsOn
        ? (targetDist > cfg.adsMin - 2.4 && nearest > 4.6)
        : (targetDist > cfg.adsMin && nearest > 6.2))
    if (wantAdsRaw !== mem.adsOn && (now - mem.adsAt >= 0.6 || !canShoot || nearest < 4.6 || runnerDist <= 7.0)) {
      mem.adsOn = wantAdsRaw
      mem.adsAt = now
    }
    const aim = mem.adsOn && !sprint && !reviving && me.reload <= 0 && !wantReload

    const controls = {
      forward,
      strafe,
      yaw,
      pitch,
      fire,
      aim,
      sprint,
      reload: wantReload,
      revive: reviving,
    }
    if (hands.swap) controls.swap = true
    runErrand(controls, obj, me)
    const buy = nextBuy(mem, cfg, me, view.phase, obj)
    if (buy !== null) controls.buy = buy
    return controls
  }
}
