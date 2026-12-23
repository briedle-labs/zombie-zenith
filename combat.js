import {
  clamp, damp, angleDamp, r2, createRng, P_RADIUS, Z_RADIUS, RISE, BREAK, REVIVE_TIME, REVIVE_REACH, BLEED, SHOCK_R, RECONNECT, SLOTS, STAGED,
  TYPES, UPGRADES, NO_UP, price, waveRecipe, buildQueue,
} from './rules.js'
import { circleFree, segmentClear, pushOut, createFlow } from './arena.js'
import { setup, recipe } from './lab.js'
import { nearestSpot } from './operator.js'
import { balk, createLeapers } from './leaper.js'
import * as PARTS from './parts/index.js'

// A friend who has not clicked Deploy yet is left alone, but not for the whole run.
export const SHELTER = 20
const LANDING = 2.5

const between = (a, b, random) => a + random() * (b - a)
const pick = (list, random) => list[(random() * list.length) | 0]

function keyedRng(seed, key) {
  let h = 2166136261 ^ seed
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 16), 2246822507)
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return createRng(h ^ (h >>> 16))
}

const READY = {
  shots: 0, hits: 0, hp: 100, state: 'up', score: 0, cash: 0, kills: 0, heads: 0, rescues: 0, clears: 0, downs: 0, damageTaken: 0,
  oc: 0, revive: 0, bleed: 0, inv: 0, away: 0, up: NO_UP, reviving: 0, using: '', firing: false, hurtT: 9, windBought: false,
  winds: 0, amp: 0, gun: 0, held: 0,
}

export function newWorld(mode, lab = null) {
  const locked = lab && setup(lab)
  return {
    mode: locked ? locked.mode : mode, lab: locked, won: false, run: 0, phase: 'lobby', timer: 0, wave: 0,
    queue: [], spawnT: 0, rec: null, staged: 0, left: 0,
    zombies: new Map(), players: new Map(), crates: new Map(), nextId: 1, crateT: 10, supplies: 0, flowT: 0, time: 0,
    zone: null, tx: 0,
  }
}

export function newPlayer(id, name, slot) {
  return {
    ...READY, id, name, slot: slot | 0, x: 0, z: 9, yaw: 0, pitch: 0, rx: 0, rz: 9, ryaw: 0, token: '', sharing: false, card: null,
  }
}

/** Keeps a player who went away. Only pressing Leave is final. After a refresh or a lost connection they may be back in seconds. */
export const departed = (player, time, goodbye) => ({ player, redeploy: false, left: time, quit: goodbye?.quit === true })

/** However late it gets, one hit never takes a healthy player down. The second one can. */
const HARDEST_HIT = 90

export function createCombat(W, { emit = () => {}, ghosts = new Map(), seed = W.lab?.seed, without = [] } = {}) {
  const { buildFlow, flowDir } = createFlow()
  const heading = { x: 0, z: 0 }
  let goals = null

  const seeded = seed !== undefined
  const stream = () => (W.lab ? '' : '@' + W.wave)
  const draws = (purpose, n = 0) => (seeded ? keyedRng(seed, purpose + ':' + n + stream()) : Math.random)

  const forcedEntry = () => !!W.lab && W.lab.entry !== 'wave'
  const earn = (p, n) => {
    if (!p) return
    p.cash += n
    p.score += n
  }
  const parts = Object.entries(PARTS).filter(([name]) => !without.includes(name)).map(([, part]) => part.create(W, { emit, draws, earn, reinforce, between, pick, killZombie, hurtPlayer, standUp }))
  const each = (hook, ...args) => { for (const part of parts) part[hook]?.(...args) }
  const through = (hook, value, ...args) => parts.reduce((v, part) => part[hook]?.(v, ...args) ?? v, value)
  const leapers = createLeapers(W, { emit, hurtPlayer })
  let muster = null
  const acts = Object.assign({}, ...parts.map(part => part.acts))
  const overActs = Object.assign({}, ...parts.map(part => part.overActs))

  /** `countdown` is how long the squad has before the first wave. */
  function begin(countdown = 1.1) {
    const spawns = {}
    for (const p of W.players.values()) {
      const [x, z] = SLOTS[p.slot % SLOTS.length]
      Object.assign(p, READY, { x, z, rx: x, rz: z, yaw: 0, pitch: 0, ryaw: 0 })
      if (W.lab) Object.assign(p, { cash: W.lab.cash, up: [...W.lab.up] })
      spawns[p.id] = [x, z]
    }
    W.phase = 'break'
    W.timer = countdown
    each('begin')
    if (W.lab) {
      loadWave(recipe(W.lab, W.players.size))
      W.left = W.queue.length
    }
    return spawns
  }

  function loadWave(rec) {
    W.rec = rec
    W.queue = buildQueue(rec, draws('queue'))
  }

  function startWave() {
    if (W.lab) W.wave = W.lab.wave
    else {
      W.wave++
      loadWave(through('recipe', waveRecipe(W.wave, W.players.size)))
    }
    W.phase = 'wave'
    W.spawnT = W.wave === 1 ? 0.5 : 0.8
    W.staged = W.wave === 1 && !forcedEntry() ? STAGED.length : 0
    emit({ k: 'wave', n: W.wave, tag: W.rec.tag })
  }

  function endWave() {
    W.phase = 'break'
    W.timer = BREAK
    const bonus = 40 * W.wave
    for (const p of W.players.values()) {
      p.clears++
      p.windBought = false
      earn(p, bonus)
    }
    for (const ghost of ghosts.values()) ghost.player.windBought = false
    reinforce()
    each('cleared')
    emit({ k: 'clear', n: W.wave, bonus })
  }

  function reinforce() {
    const spawns = {}
    for (const ghost of ghosts.values()) {
      if (ghost.player.state !== 'up') ghost.redeploy = true
    }
    for (const p of W.players.values()) {
      if (p.state === 'down') standUp(p, 50, null)
      else if (p.state === 'dead') spawns[p.id] = respawn(p)
    }
    if (Object.keys(spawns).length) emit({ k: 'respawn', spawns })
  }

  function spawnNear(except) {
    const standing = [...W.players.values()].filter(p => p !== except && p.state === 'up')
    const [up] = standing
    if (!up) return SLOTS[(except ? except.slot : 0) % SLOTS.length]
    for (let a = 0; a < 8; a++) {
      const x = up.x + Math.cos(a) * 1.6, z = up.z + Math.sin(a) * 1.6
      if (circleFree(x, z, 0.5) && standing.every(p => (p.x - x) ** 2 + (p.z - z) ** 2 > 1)) return [x, z]
    }
    return [up.x, up.z]
  }

  function respawn(p) {
    const [x, z] = spawnNear(p)
    Object.assign(p, { x, z, rx: x, rz: z })
    standUp(p, 100, null)
    return [x, z]
  }

  function standUp(p, hp, by) {
    Object.assign(p, { state: 'up', hp, inv: LANDING, revive: 0, bleed: 0, hurtT: 0 })
    shockwave(p.x, p.z)
    if (by) {
      by.rescues++
      earn(by, 300)
    }
  }

  /** The player has taken control, or run out of time to. The fight can touch them from here on. */
  function arrive(p) {
    if (!p.away) return
    Object.assign(p, { away: 0, inv: LANDING })
    shockwave(p.x, p.z)
  }

  function shockwave(x, z) {
    for (const e of W.zombies.values()) {
      if (e.st === 'leap') continue
      const dx = e.x - x, dz = e.z - z
      const d = Math.hypot(dx, dz)
      if (d > SHOCK_R || d < 1e-3) continue
      const k = (SHOCK_R - d) / SHOCK_R
      e.x += (dx / d) * k * 1.6
      e.z += (dz / d) * k * 1.6
      e.vx = (dx / d) * 6 * k
      e.vz = (dz / d) * 6 * k
      e.stun = 0.9
      if (e.st === 'atk') {
        e.st = 'walk'
        e.t = 0
      } else if (e.st === 'coil') balk(e)
      pushOut(e, Z_RADIUS * TYPES[e.type].scale)
    }
  }

  function buyUpgrade(p, i) {
    if (!UPGRADES[i] || p.state === 'dead') return
    const cost = price(p, i)
    if (p.cash < cost) return
    p.cash -= cost
    p.up = p.up.slice()
    p.up[i]++
    const { charge } = UPGRADES[i]
    if (charge) {
      p.windBought = true
      p.winds++
    }
    const getUp = charge && p.state === 'down'
    if (getUp) p.up[i]--
    emit({ k: 'buy', p: p.id, name: p.name, u: i, lvl: p.up[i] })
    if (getUp) secondWind(p)
  }

  const sideOf = ([x, z]) => (z === -17 ? 0 : x === 17 ? 1 : z === 17 ? 2 : 3)

  /** `avoid` is a fence to leave alone, if the wave has another. */
  function edgeSpawn(n, avoid) {
    const random = draws('place', n)
    const up = [...W.players.values()].filter(p => p.state === 'up')
    const { sides } = W.rec
    let farthest = null
    let best = -1
    for (let tries = 0; tries < 16; tries++) {
      const side = sides && (tries < 10 || forcedEntry()) ? pick(sides, random) : (random() * 4) | 0
      if (side === avoid && sides?.length !== 1) continue
      const u = between(-15.5, 15.5, random)
      const x = side === 1 ? 17 : side === 3 ? -17 : u
      const z = side === 0 ? -17 : side === 2 ? 17 : u
      if (!circleFree(x, z, 0.6)) continue
      const near = Math.min(...up.map(p => (p.x - x) ** 2 + (p.z - z) ** 2))
      if (near >= 81) return [x, z]
      if (near > best) {
        best = near
        farthest = [x, z]
      }
    }
    const canRedrawNextTick = !seeded
    return canRedrawNextTick ? null : farthest
  }

  /** Squad members rise beside the first of them, along the same fence. */
  function beside([x, z], n) {
    const random = draws('squad', n)
    for (let tries = 0; tries < 12; tries++) {
      const u = between(-3.5, 3.5, random)
      const spot = Math.abs(x) === 17 ? [x, clamp(z + u, -15.5, 15.5)] : [clamp(x + u, -15.5, 15.5), z]
      const crowded = [...W.zombies.values()].some(o => o.st === 'rise' && (o.x - spot[0]) ** 2 + (o.z - spot[1]) ** 2 < 0.8)
      if (!crowded && circleFree(...spot, 0.6)) return spot
    }
    return [x, z]
  }

  /** Some waves come over one fence together, then leave a gap before the next lot. */
  function spawnSquad(n) {
    const { squad, interval, maxAlive } = W.rec
    const place = n % squad
    if (place === 0) {
      // Wait until the whole squad fits, or they would trickle in one at a time.
      if (W.zombies.size + Math.min(squad, W.queue.length) > maxAlive) return
      const spot = edgeSpawn(n, n ? sideOf(muster) : -1)
      if (!spot) return
      muster = spot
      const [x, z] = spot
      emit({ k: 'squad', side: sideOf(spot), at: [r2(x), r2(z)] })
    }
    const [x, z] = place ? beside(muster, n) : muster
    spawnZombie(W.queue.shift(), x, z, n)
    W.spawnT = place < squad - 1 ? 0.12 : interval * squad * 0.9
  }

  function spawnNext() {
    const n = W.rec.count - W.queue.length
    if (W.rec.squad) return spawnSquad(n)
    const staged = W.staged > 0
    const mark = staged && STAGED[STAGED.length - W.staged]
    const taken = mark && [...W.players.values()].some(p => (p.x - mark[0]) ** 2 + (p.z - mark[1]) ** 2 < 25)
    const pos = mark && !taken ? mark : edgeSpawn(n)
    if (!pos) return
    spawnZombie(W.queue.shift(), pos[0], pos[1], n, staged && n === 0)
    if (staged) W.staged--
    W.spawnT = W.staged > 0 ? 2.2 / (W.lab?.pace ?? 1) : W.rec.interval * between(0.6, 1.4, draws('interval', n))
  }

  function spawnZombie(type, x, z, n, slow) {
    const T = TYPES[type]
    const id = W.nextId++
    const yaw = Math.atan2(-x, 9 - z)
    const hp = Math.round(T.hp * W.rec.hpMul)
    W.zombies.set(id, {
      id, n, type, x, z, rx: x, rz: z, yaw, ryaw: yaw, hp, st: 'rise', t: 0, atkCd: 0.6, vx: 0, vz: 0, stun: 0, struck: false,
      ...(type === 'leaper' && { leapCd: 0.4, soak: 0, prey: 0 }),
      speed: T.speed * W.rec.speedMul * (slow ? 0.8 : between(0.9, 1.1, draws('speed', n))),
    })
  }

  function damageZombie(id, dmg, head, byId, stun = head ? 0.3 : 0.14) {
    const z = W.zombies.get(id)
    if (!z) return
    const p = W.players.get(byId)
    z.hp -= through('hit', dmg, z, p, head)
    z.stun = stun
    earn(p, 10)
    if (z.hp <= 0) killZombie(z, p, head)
  }

  /** Remove a zombie and pay for it. Leave `p` out when nobody earned the kill. */
  function killZombie(z, p, head) {
    W.zombies.delete(z.id)
    let pts = TYPES[z.type].score * (head ? 1.5 : 1)
    let cash = 0
    if (p) {
      cash = Math.round(through('pay', Math.round(pts * (W.rec?.pay ?? 1)), z, p, head))
      pts = through('worth', pts, z, p, head)
    }
    pts = Math.round(pts)
    if (p) {
      p.score += pts
      const share = Math.floor(cash / W.players.size)
      for (const mate of W.players.values()) mate.cash += share
      p.cash += cash % W.players.size
      p.kills++
      if (head) p.heads++
    }
    each('killed', z, p, head)
    emit({ k: 'kill', id: z.id, by: p?.id, head: head ? 1 : 0, pts, cash })
  }

  function secondWind(p) {
    standUp(p, 60, null)
    emit({ k: 'wind', p: p.id, name: p.name, at: [r2(p.x), r2(p.z)], sold: p.windBought ? 1 : 0 })
  }

  /** A friend who went away while standing, and may still make it back. */
  const returning = () => [...ghosts.values()].findLast(g => !g.quit && g.player.state === 'up' && W.time - g.left < RECONNECT)

  function hurtPlayer(p, hit, z) {
    if (p.inv > 0 || p.state !== 'up') return
    const dmg = Math.min(hit, HARDEST_HIT)
    p.hurtT = 0
    emit({ k: 'hurt', p: p.id, from: [r2(z.x), r2(z.z)], dmg: Math.round(dmg) })
    p.damageTaken += Math.min(p.hp, dmg)
    p.hp -= dmg
    if (p.hp > 0) return
    p.hp = 0
    p.downs++
    if (p.up[5] > 0) {
      p.up = p.up.slice()
      p.up[5]--
      secondWind(p)
      return
    }
    if (returning() || [...W.players.values()].some(q => q !== p && q.state === 'up')) {
      p.state = 'down'
      p.bleed = BLEED
      p.revive = 0
      emit({ k: 'down', p: p.id, name: p.name, type: z.type })
    } else {
      p.state = 'dead'
      W.fell = p.id
      emit({ k: 'fell', p: p.id, name: p.name, type: z.type, from: [r2(z.x), r2(z.z)] })
    }
  }

  function route(z) {
    if (goals) {
      buildFlow(goals)
      goals = null
    }
    return flowDir(z.x, z.z, heading)
  }

  function glide(z, dt) {
    z.x += z.vx * dt
    z.z += z.vz * dt
    pushOut(z, Z_RADIUS * TYPES[z.type].scale)
  }

  /** Braking takes a fast zombie most of a metre, which is further than it has. Take away any speed that would carry it into its target. */
  function halt(z, ux, uz, room, dt) {
    const over = z.vx * ux + z.vz * uz - Math.max(0, room) / dt
    if (over <= 0) return
    z.vx -= ux * over
    z.vz -= uz * over
  }

  function stepZombies(dt, ups) {
    leapers.watch(dt, ups)
    W.flowT -= dt
    if (W.flowT <= 0 && ups.length) {
      goals = ups.map(({ x, z }) => ({ x, z }))
      W.flowT = 0.25
    }
    const list = [...W.zombies.values()]
    for (const z of list) {
      const T = TYPES[z.type]
      z.t += dt
      z.atkCd -= dt
      if (z.stun > 0) z.stun -= dt
      if (z.st === 'rise') {
        if (z.t >= RISE) { z.st = 'walk'; z.t = 0 }
        continue
      }
      let tgt = null
      let bd = Infinity
      for (const p of ups) {
        const d2 = (p.x - z.x) ** 2 + (p.z - z.z) ** 2
        if (d2 < bd) { bd = d2; tgt = p }
      }
      if (z.type === 'leaper' && leapers.step(z, tgt, Math.sqrt(bd), dt, ups)) {
        if (z.st !== 'leap') glide(z, dt)
        continue
      }
      if (!tgt) {
        z.st = 'idle'
        z.vx = damp(z.vx, 0, 6, dt)
        z.vz = damp(z.vz, 0, 6, dt)
        continue
      }
      const dx = tgt.x - z.x, dz = tgt.z - z.z
      const d = Math.hypot(dx, dz) || 1e-4
      if (z.st === 'atk') {
        if (!z.struck && z.t >= 0.36) {
          z.struck = true
          if (d < T.reach + 0.5) hurtPlayer(tgt, T.dmg * W.rec.dmgMul, z)
        }
        if (z.t >= 0.8) { z.st = 'walk'; z.t = 0 }
        z.yaw = angleDamp(z.yaw, Math.atan2(dx, dz), 10, dt)
        // Later on it throws itself into the swing, or nobody who keeps moving would ever be hit.
        const lunge = !z.struck && d > T.reach * 0.8 ? z.speed * (W.rec.lunge || 0) : 0
        z.vx = damp(z.vx, (dx / d) * lunge, 8, dt)
        z.vz = damp(z.vz, (dz / d) * lunge, 8, dt)
      } else {
        z.st = 'walk'
        if (d < T.reach && z.atkCd <= 0 && z.type !== 'leaper') {
          z.st = 'atk'
          z.t = 0
          z.struck = false
          z.atkCd = T.cd
          emit({ k: 'swipe', at: [r2(z.x), r2(z.z)] })
          continue
        }
        let mx = dx / d, mz = dz / d
        if (!(d < 5 && segmentClear(z.x, z.z, tgt.x, tgt.z, 0.3)) && route(z)) {
          mx = heading.x
          mz = heading.z
        }
        let sx = 0, sz = 0
        for (const o of list) {
          if (o === z || o.st === 'rise' || o.st === 'leap') continue
          const ox = z.x - o.x, oz = z.z - o.z
          const od2 = ox * ox + oz * oz
          if (od2 < 0.81 && od2 > 1e-6) {
            const od = Math.sqrt(od2)
            sx += (ox / od) * (0.9 - od)
            sz += (oz / od) * (0.9 - od)
          }
        }
        mx += sx * 1.6
        mz += sz * 1.6
        const ml = Math.hypot(mx, mz) || 1
        const sp = z.speed * (d < T.reach * 0.8 ? 0 : 1) * (z.stun > 0 ? 0.25 : 1)
        z.vx = damp(z.vx, (mx / ml) * sp, 7, dt)
        z.vz = damp(z.vz, (mz / ml) * sp, 7, dt)
        if (d < 3) z.yaw = angleDamp(z.yaw, Math.atan2(dx, dz), 8, dt)
        else if (Math.abs(z.vx) + Math.abs(z.vz) > 0.05) z.yaw = angleDamp(z.yaw, Math.atan2(z.vx, z.vz), 8, dt)
      }
      if (!W.lab) halt(z, dx / d, dz / d, d - P_RADIUS - Z_RADIUS * T.scale, dt)
      glide(z, dt)
    }
  }

  function stepWorld(dt) {
    if (W.phase !== 'wave' && W.phase !== 'break') return
    W.time += dt
    const ups = []
    for (const p of W.players.values()) {
      p.hurtT += dt
      if (p.oc > 0 && W.phase === 'wave') p.oc = Math.max(0, p.oc - dt)
      if (p.inv > 0) p.inv = Math.max(0, p.inv - dt)
      if (p.state !== 'up') continue
      if (p.away > dt) {
        p.away -= dt
        continue
      }
      arrive(p)
      ups.push(p)
      const regen = W.phase === 'break' ? 26 : p.hurtT > 4 ? 9 : 0
      p.hp = Math.min(100, p.hp + regen * dt)
    }
    for (const p of W.players.values()) {
      if (p.state !== 'down') continue
      const helper = ups.find(q => q.reviving === p.id && (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < (REVIVE_REACH + 0.25) ** 2)
      p.revive = helper ? p.revive + dt / REVIVE_TIME : Math.max(0, p.revive - dt * 0.5)
      if (!helper) p.bleed -= dt
      if (helper && p.revive >= 1) {
        standUp(p, 50, helper)
        emit({ k: 'revive', p: p.id, name: p.name, by: helper.name, byId: helper.id, at: [r2(p.x), r2(p.z)] })
      } else if (p.bleed <= 0) {
        p.state = 'dead'
        p.revive = 0
        emit({ k: 'bled', p: p.id, name: p.name })
      }
    }

    if (W.phase === 'break') {
      W.timer -= dt
      if (W.timer <= 0) startWave()
    } else if (W.phase === 'wave') {
      W.spawnT -= dt
      if (W.queue.length && W.spawnT <= 0 && W.zombies.size < W.rec.maxAlive) spawnNext()
      if (!W.queue.length && !W.zombies.size) {
        if (W.lab) {
          Object.assign(W, { phase: 'over', won: true, left: 0 })
          return
        }
        endWave()
      }
    }

    stepZombies(dt, ups)

    each('step', dt, ups, id => ups.filter(p => p.using === id && nearestSpot(W, p)?.id === id))

    W.left = W.queue.length + W.zombies.size
    if (W.players.size && [...W.players.values()].every(p => p.state !== 'up')) {
      const friend = returning()
      if (friend) {
        if (!friend.held) emit({ k: 'hold', name: friend.player.name })
        friend.held = true
        return
      }
      for (const p of W.players.values()) p.state = 'dead'
      W.phase = 'over'
    }
  }

  /** Do what a player asked for: solo, as host, from a guest's message or from a bot. */
  function act(p, name, value) {
    const allowed = W.phase === 'over' ? overActs : W.phase === 'wave' || W.phase === 'break' ? acts : {}
    if (Object.hasOwn(allowed, name)) allowed[name](p, value)
  }

  return { begin, stepWorld, damageZombie, buyUpgrade, act, spawnNear, respawn, arrive }
}
