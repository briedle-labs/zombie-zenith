import { OVERCLOCK, TYPES, r2 } from '../rules.js'
import { circleFree } from '../arena.js'

/** Every drop, in the order the wire numbers them. Add new ones at the end. `line` is what the squad reads when one is taken. */
export const DROPS = {
  mic: { name: 'HOT MIC', secs: 15, line: () => 'ONE HIT KILLS · 15s' },
  prime: { name: 'PRIME TIME', secs: 25, line: () => 'DOUBLE CASH · 25s' },
  oc: { name: 'OVERCLOCK', line: () => `EVERY GUN · ${OVERCLOCK}s · AMMO REFILLED` },
  air: { name: 'CLEAR THE AIR', line: cash => `+$${cash} EACH` },
  call: { name: 'ROLL CALL', line: () => 'EVERYBODY UP' },
}
const KINDS = Object.keys(DROPS)

const FROM = 3
const FIRST_KILL = 5
const PER_WAVE = 2
const APART = 8
const LIFE = 22
const REACH = 1.3
export const BLINK = 6

const near = (a, b, r) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < r * r

export function pack(W) {
  if (!W.drops?.size && !W.live && !W.prime && !W.resupply) return undefined
  return [W.resupply, r2(W.live), r2(W.prime), [...W.drops.values()].map(d => [d.id, d.x, d.z, KINDS.indexOf(d.kind), r2(d.t)])]
}
export function unpack(W, [resupply, live, prime, list = []] = []) {
  Object.assign(W, { resupply: +resupply || 0, live: +live || 0, prime: +prime || 0 })
  W.drops = new Map(list.filter(row => KINDS[row[3]]).map(([id, x, z, kind, t]) => [+id, { id: +id, x: +x, z: +z, kind: KINDS[kind], t: +t || 0 }]))
}

/** Bots run in for anything close, and for ROLL CALL from anywhere while a friend is down. */
export function errands(W, p) {
  const missing = [...W.players.values()].some(q => q !== p && q.state !== 'up')
  const far = d => (d.x - p.x) ** 2 + (d.z - p.z) ** 2
  const call = d => missing && d.kind === 'call'
  return [...(W.drops?.values() ?? [])].filter(d => call(d) || near(d, p, 16))
    .sort((a, b) => call(b) - call(a) || far(a) - far(b))
    .map(({ x, z }) => ({ x, z, hold: false, want: 1 }))
}

/** Some of the dead leave something behind. Whoever runs in for it helps the whole squad. */
export const create = (W, { emit, draws, earn, pick, reinforce, standUp }) => {
  if (W.lab) return {}
  let bag, bags, kills, left, last

  function nextKind() {
    if (!bag.length) {
      const random = draws('drop bag', bags++)
      const rest = [...KINDS]
      while (rest.length) bag.push(...rest.splice(rest.indexOf(pick(rest, random)), 1))
      // Every run opens with the one that needs no explaining.
      if (bags === 1) bag = ['mic', ...bag.filter(kind => kind !== 'mic')]
    }
    return bag.shift()
  }

  function clearTheAir() {
    const hit = [...W.zombies.values()].filter(z => {
      if (z.type === 'brute') z.hp -= Math.round(TYPES.brute.hp * W.rec.hpMul) * 0.6
      return z.type !== 'brute' || z.hp <= 0
    })
    const cash = 40 * W.wave
    for (const p of W.players.values()) earn(p, cash)
    return { cash, ids: hit.map(z => z.id) }
  }

  function rollCall(taker) {
    const spawns = {}
    for (const p of W.players.values()) {
      if (p.state === 'up') continue
      const others = [...W.players.values()].filter(q => q.state === 'up')
      const spots = Array.from({ length: 8 }, (_, a) => ({ x: taker.x + Math.cos(a) * 1.6, z: taker.z + Math.sin(a) * 1.6 }))
      const { x, z } = spots.find(s => circleFree(s.x, s.z, 0.5) && !others.some(q => near(q, s, 1))) ?? taker
      Object.assign(p, { x, z, rx: x, rz: z })
      standUp(p, 100, null)
      spawns[p.id] = [x, z]
    }
    if (Object.keys(spawns).length) emit({ k: 'respawn', spawns })
    // Friends who lost their connection while down come back standing too.
    reinforce()
    for (const p of W.players.values()) p.hp = 100
  }

  function take({ id, kind }, p) {
    W.drops.delete(id)
    const ev = { k: 'drop', p: p.id, name: p.name, kind }
    if (kind === 'mic') W.live = DROPS.mic.secs
    else if (kind === 'prime') W.prime = DROPS.prime.secs
    else if (kind === 'oc') {
      W.resupply++
      for (const q of W.players.values()) q.oc = OVERCLOCK
    } else if (kind === 'air') Object.assign(ev, clearTheAir())
    else rollCall(p)
    // The display still needs to see where the dead stood, and one message beats thirty.
    emit(ev)
    for (const dead of ev.ids ?? []) W.zombies.delete(dead)
  }

  return {
    begin() {
      Object.assign(W, { drops: new Map(), live: 0, prime: 0, resupply: 0 })
      bag = []
      bags = kills = left = 0
      last = -Infinity
    },
    recipe() {
      kills = 0
      left = PER_WAVE
    },
    hit(dmg, z) {
      if (!(W.live > 0)) return dmg
      // Rounded up, or a later piece could round the last sliver of health back to nothing.
      return z.type === 'brute' ? dmg * 3 : Math.max(dmg, Math.ceil(z.hp))
    },
    pay: cash => (W.prime > 0 ? cash * 2 : cash),
    killed(z) {
      kills++
      if (W.wave < FROM || left <= 0 || W.time - last < APART) return
      // The first wave with drops has just the one, so a new player learns what they are.
      if (W.wave === FROM ? kills !== FIRST_KILL : draws('airtime', z.n)() >= 4 / W.rec.count) return
      if ([...W.drops.values()].some(d => near(d, z, REACH))) return
      left--
      last = W.time
      W.drops.set(z.id, { id: z.id, x: r2(z.x), z: r2(z.z), kind: nextKind(), t: LIFE })
    },
    step(dt, up) {
      const running = W.phase === 'wave'
      if (running) {
        W.live = Math.max(0, W.live - dt)
        W.prime = Math.max(0, W.prime - dt)
      }
      for (const d of [...W.drops.values()]) {
        const p = up.find(q => near(q, d, REACH))
        if (p) take(d, p)
        else if (running && (d.t -= dt) <= 0) W.drops.delete(d.id)
      }
    },
  }
}
