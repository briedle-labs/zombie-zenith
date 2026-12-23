// Poses the game for photographs. `node pack.mjs --stage` adds this to the end of game.js in `output/look.html`, so it
// can reach anything there. It is never part of the game people play.

import { arm as handOver } from './operator.js'

const DUSK = 0, NIGHT = 1
const LIGHT = { dusk: DUSK, night: NIGHT }
const noop = () => {}
let pretend = null

/** Nothing moves by itself. Each picture winds the clock on by hand. */
function takeOver() {
  if (pretend) return
  pretend = { requestAnimationFrame: window.requestAnimationFrame }
  window.requestAnimationFrame = f => { if (f !== frame) pretend.requestAnimationFrame.call(window, f) }
}
const draw = { on: true }
const sketch = o => {
  const real = o.render.bind(o)
  o.render = (...a) => { if (draw.on) real(...a) }
}
sketch(renderer)
if (composer) sketch(composer)

const tick = dt => frame(last + dt * 1000)
/** Let animations reach their pose. `again` puts back whatever the game changed. Only the last frame is drawn. */
function settle(n, dt, again = noop) {
  draw.on = false
  for (let i = n; i > 0; i--) {
    again((i - 1) * dt)
    if (i === 1) draw.on = true
    tick(dt)
  }
  draw.on = true
}

const view = (x, z, tx, tz, ty = 1.35) => ({ x, z, yaw: Math.atan2(x - tx, z - tz), pitch: Math.atan2(ty - EYE, Math.hypot(tx - x, tz - z)) })
const inFront = (at, metres, across = 0) => [
  at.x - Math.sin(at.yaw) * metres + Math.cos(at.yaw) * across, at.z - Math.cos(at.yaw) * metres - Math.sin(at.yaw) * across,
]
const clean = () => { for (const el of [...$('feed').children]) clearTimeout(el._timer) }

/** A zombie at (x, z) looking at (fx, fz). It arrives there at `pace` metres a second. */
const dead = (type, x, z, fx, fz, more = {}) => ({ type, x, z, face: Math.atan2(fx - x, fz - z), pace: TYPES[type].speed, st: 'walk', t: 0, ...more })

/**
 * Start a fight, then set the table: `at` is where the player stands and looks, `zombies` who is out there.
 * `set` changes anything else, and `hold` runs before every frame.
 */
async function pose({
  at = view(0, 9, 0, 0), light = DUSK, wave = 6, phase = 'wave', zombies = [], friends = [], set = noop, hold = noop, aim = false, gun = 0,
  hint = false, frames = 24, dt = 0.03, finish = noop, final = 0.016, news = false, mode = 'survival',
}) {
  takeOver()
  toTitle()
  settings.mode = mode
  settings.name = 'KESTREL-9'
  startSolo()
  await new Promise(done => setTimeout(done, 30))
  menuShift = 0
  applyViewShift()
  combat = { stepWorld: noop, damageZombie: noop, act: noop, buyUpgrade: noop, begin: noop, arrive: noop }
  const rec = myRec()
  Object.assign(W, { wave, phase, timer: 7, left: 23, zombies: new Map(), crates: new Map() })
  banners.length = 0
  $('banner').classList.remove('show')
  for (const [i, f] of friends.entries()) {
    const id = i + 2
    const p = Object.assign(newPlayer(id, f.name ?? ['ECHO-4', 'VOLT-7', 'RAVEN-2'][i], i + 1), { hp: 100, ...f })
    Object.assign(p, { rx: p.x, rz: p.z, ryaw: p.yaw })
    W.players.set(id, p)
  }
  if (friends.length) {
    role = 'host'
    roomCode = 'K7QX'
  }
  for (const [i, z] of zombies.entries()) {
    W.zombies.set(i + 1, { id: i + 1, n: i, hp: 100, atkCd: 1, vx: 0, vz: 0, stun: 0, speed: 0, yaw: z.face, ryaw: z.face, ...z, rx: z.x, rz: z.z })
  }
  if (gun) {
    rec.gun = gun
    handOver(me, rec.up, gun)
  }
  Object.assign(me, at, { raise: 0, swap: 0, eye: EYE })
  ui.lastCash = -1
  set(rec)
  aimDown = aim
  const still = left => {
    Object.assign(me, at, { vx: 0, vz: 0 })
    if (hint) ui.deployed = true
    else ui.deployed = false
    darkness = light
    for (const e of W.zombies.values()) {
      const z = zombies[e.id - 1]
      const back = z.st === 'walk' ? z.pace * left : 0
      Object.assign(e, { x: z.x - Math.sin(z.face) * back, z: z.z - Math.cos(z.face) * back, t: z.t, st: z.st })
    }
    hold(rec, left)
  }
  settle(frames, dt, still)
  if (!news) {
    // Jumping into the middle of a run sets off every announcement at once.
    banners.length = bannerFree = 0
    $('banner').classList.remove('show')
    $('feed').replaceChildren()
  }
  finish(rec)
  still(0)
  if (window.__look) Object.assign(window.__look, { calls: 0, tris: 0, on: true })
  settle(1, final, () => hold(rec, 0))
  if (window.__look) window.__look.on = false
  for (const a of document.getAnimations()) {
    if (!a.effect?.target?.closest?.('#banner, .feed')) continue
    a.pause()
    a.currentTime = 600
  }
}
const STAGE_LOCKERS = [{ id: 'squelch', x: 7.4, z: -5.1 }, { id: 'longwave', x: -8.0, z: 1.4 }]
const NAMES = ['carbine', 'squelch', 'longwave']
const target = view(0, 9, 0, 0)
const oneWalker = [dead('walker', 0.1, 1, 0, 9), dead('walker', -2.6, -3, 0, 9), dead('runner', 3.4, -5, 0, 9)]
const PICTURES = { guns: {}, signs: {}, drops: {}, mast: {}, leaper: {}, fence: {}, busy: {}, card: {}, friends: {} }

for (const [name, light] of Object.entries(LIGHT)) {
  const wave = light ? 6 : 2
  for (const [gun, id] of NAMES.entries()) {
    const base = { light, wave, gun, zombies: oneWalker, at: target }
    PICTURES.guns[`gun-${id}-hip-${name}`] = () => pose(base)
    PICTURES.guns[`gun-${id}-aimed-${name}`] = () => pose({ ...base, aim: true })
    const shoot = () => { mouseDown = true }
    PICTURES.guns[`gun-${id}-firing-${name}`] = () => pose({ ...base, finish: shoot, final: 0.012 })
    PICTURES.guns[`gun-${id}-firing-aimed-${name}`] = () => pose({ ...base, aim: true, finish: shoot, final: 0.012 })
    if (light) continue
    for (const part of gun === 1 ? [0.2, 0.75] : [0.25, 0.5, 0.63]) {
      const hold = () => { Object.assign(me, { reloadLen: gunStats(NO_UP, gun).reload, reload: gunStats(NO_UP, gun).reload * (1 - part), mag: 2 }) }
      PICTURES.guns[`gun-${id}-reload-${Math.round(part * 100)}`] = () => pose({ ...base, hold })
    }
    if (gun) for (const [part, left] of [['up', 0.12], ['down', 0.28]]) {
      PICTURES.guns[`gun-${id}-swap-${part}`] = () => pose({ ...base, hold: () => { me.swap = left } })
    }
  }

  const near = STAGE_LOCKERS.map(l => ({ l, at: view(l.x + (l.x > 0 ? -1.2 : 1.35), l.z + 1.2, l.x + (l.x > 0 ? 0.3 : -0.6), l.z - 1.2, 1.75) }))
  for (const { l, at } of near) {
    if (!light) PICTURES.signs[`sign-${l.id}-unlit-near`] = () => pose({ at, light, wave: 1 })
    PICTURES.signs[`sign-${l.id}-lit-near-${name}`] = () => pose({ at, light, wave: light ? 6 : 1, phase: 'break', frames: 50, set: rec => { rec.cash = 2400 } })
  }
  const far = { at: view(1, 12, 0, -3, 1.9), light }
  if (!light) PICTURES.signs['sign-both-unlit-far'] = () => pose({ ...far, wave: 1 })
  PICTURES.signs[`sign-both-lit-far-${name}`] = () => pose({ ...far, news: true, wave: light ? 6 : 1, phase: 'break', frames: 50, set: rec => { rec.cash = 2400 } })

  const drop = (kind, id, x, z, t = 17) => W.drops.set(id, { id, kind, x, z, t })
  const DROP_KINDS = ['mic', 'prime', 'oc', 'air', 'call']
  for (const kind of DROP_KINDS) {
    PICTURES.drops[`drop-${kind}-near-${name}`] = () => pose({ at: view(0, 5, 0, 2, 0.75), light, set: () => drop(kind, 1, 0, 2) })
    PICTURES.drops[`drop-${kind}-far-${name}`] = () => pose({ at: view(3, 14.5, 0, -9, 1.2), light, set: () => drop(kind, 1, 0, -9) })
  }
  PICTURES.drops[`drop-all-row-${name}`] = () => pose({
    at: view(0, 9, 0, 0, 1), light, set: () => DROP_KINDS.forEach((kind, i) => drop(kind, i + 1, (i - 2) * 1.9, 2)),
  })
  PICTURES.drops[`drop-crowd-${name}`] = () => pose({
    at: view(0, 9, 0, 0, 1.2), light, wave: 9, zombies: crowd(16, 5, 0, 0, 0, 9, 3.4),
    set: rec => { drop('mic', 90, 0, 1); Object.assign(W, { live: 11, prime: 17 }); rec.oc = 8 },
  })

  PICTURES.mast[`mast-near-${name}`] = () => pose({ at: view(5.4, -14.7, 5.9, -17.4, 1.7), light, wave: 6, phase: 'break', set: rec => { rec.cash = 8200 } })
  PICTURES.mast[`mast-poor-${name}`] = () => pose({ at: view(5.4, -14.7, 6.3, -17.4, 1.5), light, wave: 6, phase: 'break', set: rec => { rec.cash = 900 } })
  PICTURES.mast[`mast-far-${name}`] = () => pose({ at: view(1, 2, 5.9, -16.6, 2.4), light, wave: 6, phase: 'break', set: rec => { rec.cash = 8200 } })
}

/** `n` of the dead in front of (px, pz), the same ones every time. */
function crowd(n, spread, cx, cz, px, pz, near = 2.4, types = ['walker', 'walker', 'runner', 'walker', 'brute', 'runner']) {
  let seed = 7
  const roll = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const out = []
  for (let tries = 0; out.length < n && tries < 4000; tries++) {
    const x = cx + (roll() - 0.5) * 2 * spread, z = cz + (roll() - 0.5) * 2 * spread
    if (!circleFree(x, z, 0.5) || Math.hypot(x - px, z - pz) < near || out.some(o => Math.hypot(o.x - x, o.z - z) < 1)) continue
    out.push(dead(types[out.length % types.length], x, z, px, pz))
  }
  return out
}

const LEAPS = [['standing', 'walk', 0], ['coiled', 'coil', 0.35], ['air', 'leap', 0.25], ['landing', 'land', 0.2]]
for (const [name, light] of Object.entries(LIGHT)) {
  const at = view(0, 9, 0, 4, 1.1)
  for (const [side, turn] of [['front', 0], ['side', Math.PI / 2]]) {
    const row = LEAPS.map(([, st, t], i) => ({ ...dead('leaper', (i - 1.1) * 1.45, 4, 0, 9, { st, t }), face: turn, pace: 0.4 }))
    row.push({ ...dead('runner', -3.1, 4, 0, 9), face: turn, pace: 0.4 })
    PICTURES.leaper[`leaper-${side}-${name}`] = () => pose({ at, light, wave: 9, zombies: row })
  }
  PICTURES.leaper[`leaper-15m-${name}`] = () => pose({
    at: view(0, 12, 0, 0, 1.3), light, wave: 9,
    zombies: [dead('runner', -2.7, -3, 0, 12), dead('leaper', -0.9, -3, 0, 12), dead('leaper', 0.9, -3, 0, 12, { st: 'coil', t: 0.35 }), dead('walker', 2.7, -3, 0, 12)],
  })
}
PICTURES.leaper['leaper-pack-night'] = () => pose({
  at: view(0, 9, 0, 0, 1.2), light: NIGHT, wave: 8, hint: true,
  zombies: crowd(12, 7, 0, -1, 0, 9, 4, ['leaper']).map((z, i) => ({ ...z, ...(i % 4 === 1 ? { st: 'coil', t: 0.35 } : i % 4 === 3 ? { st: 'leap', t: 0.25 } : {}) })),
})

for (const [name, light] of Object.entries(LIGHT)) {
  PICTURES.fence[`fence-squad-${name}`] = () => pose({
    at: view(0, 2, -4, -17, 1.6), light, wave: 12,
    zombies: crowd(6, 1, 0, 0, 0, 2, 1).map((z, i) => ({ ...dead(i % 3 ? 'walker' : 'runner', -6.4 + i * 1.1, -16.4 + (i % 2) * 0.8, 0, 2), st: 'rise', t: 0.35 + i * 0.12 })),
    finish: () => handleEvent({ k: 'squad', side: 0, at: [-4, -17] }),
  })
}

const LONG = ['KESTREL-99', 'MIDNIGHT-8', 'WOLVERINE7', 'RAVENCLAW4']
function busy(rec) {
  Object.assign(rec, { hp: 22, oc: 9.4, cash: 12450, score: 48210, kills: 214, gun: 1, up: [3, 2, 2, 1, 1, 0], amp: 2 })
  settings.name = rec.name = LONG[0]
  Object.assign(W, { live: 11, prime: 17, left: 41 })
  W.drops.set(90, { id: 90, kind: 'air', x: 2.6, z: 3.2, t: 14 })
  W.crates.set(91, { id: 91, kind: 'med', x: -5, z: 1 })
}
const crowded = {
  at: view(0, 9, 0, 0, 1.3), light: NIGHT, wave: 20, hint: true, gun: 1,
  zombies: crowd(36, 8, 0, -1.5, 0, 9, 2.6, ['walker', 'runner', 'walker', 'walker', 'leaper', 'runner', 'brute', 'walker']),
  friends: [
    { name: LONG[1], x: -1.4, z: 7.4, yaw: 0.2, state: 'down', bleed: 17, hp: 0 },
    { name: LONG[2], x: 3.2, z: 6.5, yaw: 0.4, hp: 64, firing: true },
    { name: LONG[3], x: -4.6, z: 5, yaw: -0.5, hp: 31 },
  ],
  set: busy,
  finish(rec) {
    $('feed').replaceChildren()
    handleEvent({ k: 'squad', side: 1, at: [17, -4] })
    handleEvent({ k: 'squad', side: 0, at: [-6, -17] })
    ui.dirs[0] = { a: 2.4, life: 0.9 }
    feed(`${LONG[1]} IS DOWN · HOLD E NEAR THEM`, 'warn')
    feed(`${LONG[2]} GRABBED PRIME TIME`, 'team')
    feed(`${LONG[3]} BOUGHT LONGWAVE`, 'team')
    feed('+1240 PTS · 6 KILLS · 2 HEADSHOTS', 'head')
    banner('PRIME TIME', 'DOUBLE CASH · 25s')
    ui.flashT = 0.25
    clean()
  },
}
PICTURES.busy['busy'] = () => pose(crowded)
PICTURES.busy['busy-aimed'] = () => pose({ ...crowded, aim: true, finish(rec) { crowded.finish(rec); killFeedback(true) } })
PICTURES.busy['busy-break'] = () => pose({
  ...crowded, phase: 'break', wave: 5, zombies: [], friends: crowded.friends.map(f => ({ ...f, state: 'up', hp: 80 })),
  set(rec) { busy(rec); Object.assign(rec, { hp: 90, gun: 0 }); W.drops.get(90).kind = 'call' }, gun: 0, frames: 50,
  finish() {
    $('feed').replaceChildren()
    handleEvent({ k: 'clear', n: 5, bonus: 200 })
    feed(`${LONG[2]} BOUGHT HAIR TRIGGER`, 'team')
  },
})
PICTURES.busy['aim-labels'] = () => pose({
  light: NIGHT, wave: 9, aim: true, zombies: [dead('walker', 0.1, -2, 0, 9), dead('runner', -1.2, -4, 0, 9)], friends: [{ x: 1, z: 1, yaw: 0, hp: 70 }, { x: -1.4, z: -1, yaw: 0, state: 'down', bleed: 20, hp: 0 }],
  set() { W.crates.set(91, { id: 91, kind: 'med', x: 0.4, z: -9 }); W.drops.set(90, { id: 90, kind: 'mic', x: -0.6, z: -6, t: 14 }) },
})
PICTURES.busy['uplink'] = () => pose({
  light: NIGHT, wave: 7, mode: 'uplink', at: view(1, 5, -2, -4, 1.2), zombies: crowd(10, 6, 0, -4, 1, 5, 2.6),
  set(rec) { W.zone = { x: 0, z: 4, charge: 0.42, hot: 2 }; rec.hp = 74 },
})
for (const [name, light] of Object.entries(LIGHT)) {
  PICTURES.busy[`health-bright-${name}`] = () => pose({
    at: view(-6.5, 6.5, -9, 1, 0.1), light, wave: 3, friends: [{ x: -8.4, z: 5.6, yaw: 0.4 }], set(rec) { rec.hp = 38; W.crates.set(91, { id: 91, kind: 'med', x: -8.1, z: 4.6 }) },
  })
}

const HEAVY = { score: 148210, kills: 1214, heads: 512, rescues: 12, downs: 11, damageTaken: 12345, cash: 12450, state: 'dead' }
async function card({ solo = false, wave = 24, best = 25, votesIn = false, mode = 'uplink' }) {
  await pose({
    light: NIGHT, wave, mode, zombies: crowd(14, 6, 0, 0, 0, 9), friends: solo ? [] : LONG.slice(1).map((name, i) => ({ name, x: i * 1.3 - 1, z: 6, ...HEAVY, score: 90000 - i * 7777, downs: [9, 3, 1][i], rescues: [14, 2, 0][i], cash: 0 })),
    set(rec) { Object.assign(rec, HEAVY, { name: LONG[0] }) },
  })
  Object.assign(W, { phase: 'over', left: 7, time: 4503, tx: 12, rec: { count: 80 }, again: new Set(votesIn ? [2, 3] : []) })
  ui.fall = { type: 'leaper', name: LONG[0] }
  ui.priorBest = best
  ui.downed = null
  showOver()
  for (let i = 0; i < 3; i++) updateOver()
  settle(2, 0.03)
}
PICTURES.card['card-solo'] = () => card({ solo: true, mode: 'survival' })
PICTURES.card['card-four'] = () => card({ votesIn: true })

for (const [name, light] of Object.entries(LIGHT)) {
  const at = view(-14.5, 13, 0, 0, 1.4)
  for (const [label, metres, across] of [['1m', 1, 0.45], ['1m-centre', 1, 0], ['2m', 2, 0.5]]) {
    const [x, z] = inFront(target, metres, across)
    PICTURES.friends[`friend-${label}-${name}`] = () => pose({ light, wave: 3, at: target, friends: [{ x, z, yaw: 0.3 }], zombies: oneWalker })
  }
  PICTURES.friends[`friends-corner-${name}`] = () => pose({
    light, wave: 9, at, zombies: crowd(8, 4, -8, 6, -14.5, 13, 3.2),
    friends: [[0.85, -0.5], [0.95, 0.6], [1.5, 0.05]].map(([f, a]) => { const [x, z] = inFront(at, f, a); return { x, z, yaw: at.yaw, firing: true } }),
  })
}

window.__stage = {
  names: group => Object.keys(PICTURES[group]),
  pose: (group, name) => PICTURES[group][name](),
}
