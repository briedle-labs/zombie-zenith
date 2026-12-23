export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt))
export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a))
export const angleDamp = (a, b, k, dt) => a + wrap(b - a) * (1 - Math.exp(-k * dt))

export const r2 = v => Math.round(v * 100) / 100

export function createRng(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const ARENA = 17.6
export const EYE = 1.6
export const P_RADIUS = 0.35
export const Z_RADIUS = 0.36
export const WALK = 5.4
export const SPRINT = 8.4
export const MAG = 32
export const RELOAD = 1.35
export const FIRE_GAP = 0.1
export const BASE_DMG = 34
export const HEAD_MULT = 3
export const RISE = 1.0
export const BREAK = 10
export const REVIVE_TIME = 3
export const REVIVE_REACH = 2.15
export const BLEED = 30
export const SHOCK_R = 4.5
export const ZONE_R = 3.2
export const TX_TIME = 20
export const OVERCLOCK = 12
export const RECONNECT = 12
export const SLOTS = [[-1.2, 9], [1.2, 9], [-2.4, 10.6], [2.4, 10.6]]
export const STAGED = [[-1.2, -2.5], [2.6, -4.2]]

/** `girth` is the radius that stops a bullet, arms included, before `scale`. */
export const TYPES = {
  walker: { hp: 100, speed: 2.3, dmg: 14, reach: 1.25, cd: 1.1, scale: 1, girth: 0.34, score: 100, anim: 1, pitch: 1, tint: [1, 1, 1] },
  runner: { hp: 60, speed: 5.0, dmg: 9, reach: 1.15, cd: 0.85, scale: 0.93, girth: 0.34, score: 150, anim: 2.1, pitch: 1.35, tint: [1.08, 0.92, 0.88] },
  brute: { hp: 450, speed: 1.9, dmg: 28, reach: 1.65, cd: 1.6, scale: 1.34, girth: 0.5, score: 400, anim: 0.72, pitch: 0.6, tint: [0.72, 0.68, 0.86] },
  // It never swipes. `dmg` is what a leap does.
  leaper: { hp: 80, speed: 4.2, dmg: 18, reach: 1.15, cd: 0.9, scale: 0.96, girth: 0.34, score: 200, anim: 2.1, pitch: 1.7, tint: [1, 1, 1] },
}

/**
 * A leap in seconds and metres. It coils when someone is `near`, and picks its landing spot `lock` seconds in, with a shriek.
 * It flies up to `far` and hurts whoever is within `wide` of the landing. `nerve` is the share of its health that stops a coil.
 */
export const LEAPER = { near: 9, coil: 0.6, lock: 0.3, leap: 0.5, far: 9.5, wide: 1.3, land: 0.9, rest: 3.2, balked: 1.6, nerve: 0.35, height: 1.1 }

export const UPGRADES = [
  { name: 'HOLLOW POINT', info: '+25% DAMAGE', costs: [500, 900, 1800, 4000, 8000] },
  { name: 'DRUM MAG', info: '+12 ROUNDS', costs: [400, 700, 1100, 1600] },
  { name: 'HAIR TRIGGER', info: '+15% RATE', costs: [600, 1000, 2500, 6000] },
  { name: 'QUICK HANDS', info: '-20% RELOAD', costs: [400, 800, 1300] },
  { name: 'PIERCER', info: 'PIERCE +1', costs: [1200, 2400] },
  { name: 'SECOND WIND', info: 'SELF-REVIVE', costs: [1500], climb: 1000, charge: true },
]
export const NO_UP = Object.freeze(UPGRADES.map(() => 0))

export const upgradeCost = (up, i) => ((up[i] || 0) >= UPGRADES[i].costs.length ? Infinity : UPGRADES[i].costs[up[i] || 0])
/** What the next level costs this player right now. Second Wind sells out until the squad clears a wave, then costs more. */
export function price(p, i) {
  const { charge, climb } = UPGRADES[i]
  if (!charge) return upgradeCost(p.up, i)
  return p.windBought ? Infinity : upgradeCost(p.up, i) + climb * (p.winds || 0)
}
/** What a player who joins on wave `n` has to spend: about 60% of what each of the others has earned. */
export const joinCash = n => (n > 1 ? 200 * (n - 1) ** 2 : 0)
/** What the armory card promises. Bought while down, Second Wind is spent on the spot. */
export const upgradeInfo = (i, state) => (UPGRADES[i].charge && state === 'down' ? 'GET UP NOW' : UPGRADES[i].info)

/**
 * Every gun. The first is the one you always have. The others are found in the yard and run dry.
 *   gap, reload      seconds a shot, and a reload. With `shells`, a reload is one shell and firing stops it
 *   spread, move     radians off the sight, standing still and added at a walk. `bloom` adds up as you hold the trigger
 *   cone             how wide the other `pellets` fly around the first
 *   steady           how much of all that is left when aimed
 *   pierce           bodies a round goes through before the last. Each takes `keep` of its force, or with `through`,
 *                    a round that kills goes on with what it has left and any other body stops it
 *   full, far, thin  full damage to `full` metres, falling to `thin` of it by `far`
 *   climb            how far a shot lifts the aim
 *   claims           the most hits a host accepts from a guest for one shot
 */
const CARBINE = {
  id: 'carbine', name: 'KR-07 CARBINE', short: 'CARBINE', cost: 0, dmg: BASE_DMG, head: HEAD_MULT, pellets: 1, gap: FIRE_GAP, mag: MAG, reserve: Infinity,
  reload: RELOAD, shells: false, spread: 0.0025, move: 0.011, bloom: 0.0045, cone: 0, steady: 0.3, pierce: 0, keep: 0.7, through: false,
  full: 90, far: 91, thin: 1, stun: 0.14, headStun: 0.3, climb: 0.0018, fov: 54, low: 6, claims: 4,
}
export const WEAPONS = [
  CARBINE,
  {
    ...CARBINE, id: 'squelch', name: 'SQUELCH 12', short: 'SQUELCH', ammo: 'SHELLS', cost: 1200, dmg: 42, head: 1.5, pellets: 10, gap: 0.65, mag: 8, reserve: 30,
    reload: 0.35, shells: true, spread: 0, move: 0.006, bloom: 0, cone: 0.085, steady: 0.75, pierce: 2, through: true,
    full: 7, far: 16, thin: 0.35, stun: 0.45, headStun: 0.45, climb: 0.012, fov: 60, low: 2, claims: 12,
  },
  {
    ...CARBINE, id: 'longwave', name: 'LONGWAVE', short: 'LONGWAVE', ammo: 'ROUNDS', cost: 2000, dmg: 400, head: 2.5, gap: 0.8, mag: 6, reserve: 27,
    reload: 1.6, spread: 0.02, move: 0.02, bloom: 0, steady: 0.02, pierce: 4, through: true, stun: 0.3, headStun: 0.3, climb: 0.018, fov: 30, low: 2, claims: 12,
  },
]
/** Seconds to put one gun away and bring the other up. */
export const SWAP = 0.35

/** Upgrades belong to the player and work on whichever gun is in hand. `dmg` multiplies the gun's own. */
export const gunStats = (up, gun = 0) => {
  const G = WEAPONS[gun], drum = 1 + 0.375 * up[1]
  return {
    dmg: 1 + 0.25 * up[0],
    mag: gun ? Math.round(G.mag * drum) : G.mag + 12 * up[1],
    reserve: Math.round(G.reserve * drum),
    gap: G.gap / (1 + 0.15 * up[2]),
    reload: G.reload * (1 - 0.2 * up[3]),
    pierce: G.pierce + up[4],
  }
}
export function gunName(up) {
  const total = up[0] + up[1] + up[2] + up[3] + up[4]
  return total >= 16 ? 'KR-07 ZENITH' : total >= 10 ? 'KR-07 CARBINE MK IV' : total >= 6 ? 'KR-07 CARBINE MK III' : total >= 2 ? 'KR-07 CARBINE MK II' : 'KR-07 CARBINE'
}
/** The line under the ammo: the gun in hand, and what Q brings up. */
export function gunLine(up, body) {
  const { pierce } = gunStats(up)
  if (body.held) return `${WEAPONS[body.held].name} · Q CARBINE`
  const { short } = WEAPONS[body.gun]
  if (body.gun) return `${gunName(up)} · ${body.spare + body.reserve ? `Q ${short} ${body.spare}+${body.reserve}` : short + ' EMPTY'}`
  return `${gunName(up)} · AUTO${pierce ? ' · AP' : ''}`
}

const PATTERNS = {
  open: { tag: 'THEY HEARD THE BROADCAST', runners: 0, brutes: 0, sides: null },
  second: { tag: 'SOME OF THEM CAN RUN', runners: 0.1, brutes: 0, sides: null },
  runners: { tag: 'RUNNERS ON THE RIDGE', runners: 0.55, brutes: 0, sides: null },
  north: { tag: 'THE NORTH SLOPE IS CRAWLING', runners: 0.2, brutes: 0, sides: [0] },
  heavy: { tag: 'SOMETHING HEAVY IS CLIMBING', runners: 0.15, brutes: 1, sides: null },
  horde: { tag: 'HORDE ON EVERY FREQUENCY', runners: 0.3, brutes: 1, sides: null, horde: true },
  pincer: { tag: 'PINCER FROM EAST AND WEST', runners: 0.3, brutes: 0.5, sides: [1, 3] },
}
const EARLY = ['open', 'second', 'north', 'heavy', 'horde']
const LATER = ['pincer', 'runners', 'heavy', 'north']
/** The shape of any wave after the fifth, as `waveRecipe` picks it. */
export const laterPattern = n => PATTERNS[n % 5 === 0 ? 'horde' : LATER[(n - 6) % 4]]
/** The dead start out stiff and few at a time. They loosen up wave by wave and reach full strength here. */
export const LIMBER = 8
export function waveRecipe(n, players) {
  const key = n <= 5 ? EARLY[n - 1] : n % 5 === 0 ? 'horde' : LATER[(n - 6) % 4]
  const P = PATTERNS[key]
  const co = 1 + (players - 1) * 0.55
  const count = Math.round((4 + n * 2.6) * (P.horde ? 1.5 : 1) * co)
  const brutes = P.brutes ? Math.max(1, Math.round((n / 4) * P.brutes * co)) : 0
  const late = Math.max(0, n - 25)
  const warmth = Math.min(1, (n - 1) / (LIMBER - 1))
  const from = cold => cold + (1 - cold) * warmth
  const runners = Math.round((count - brutes) * Math.min(0.6, P.runners + Math.max(0, n - 5) * 0.015))
  return {
    tag: P.tag, count, brutes, runners, sides: P.sides,
    maxAlive: Math.min(36, Math.round((6 + n * 1.5) * co * (P.horde ? 1.3 : 1) * from(0.5))),
    interval: Math.max(0.28, ((1.25 - n * 0.06) * (P.horde ? 0.6 : 1)) / Math.sqrt(co)),
    hpMul: (1 + (n - 1) * 0.06) * 1.1 ** late,
    speedMul: (1 + Math.min(0.3, (n - 1) * 0.022) + late * 0.02) * from(0.6),
    dmgMul: (1 + Math.min(0.6, (n - 1) * 0.04) + late * 0.05) * from(0.4),
  }
}

export function buildQueue(rec, random) {
  const leapers = rec.leapers || 0
  const walkers = rec.count - rec.brutes - rec.runners - leapers
  const q = []
  for (let i = 0; i < walkers; i++) q.push('walker')
  for (let i = 0; i < rec.runners; i++) q.push('runner')
  for (let i = q.length - 1; i > 0; i--) {
    const j = (random() * (i + 1)) | 0
    ;[q[i], q[j]] = [q[j], q[i]]
  }
  for (let i = 0; i < rec.brutes; i++) q.splice(Math.floor(q.length * (0.4 + 0.6 * random())), 0, 'brute')
  // Dealt last, so a wave without any keeps the order it always had.
  for (let i = 0; i < leapers; i++) q.splice(Math.floor((q.length + 1) * random()), 0, 'leaper')
  return q
}

/** How far a zombie is above the snow, or below it. Shots, bots and the picture all use this. */
export function riseOffset(z) {
  if (z.st === 'rise') return -1.75 * Math.pow(1 - clamp(z.t / RISE, 0, 1), 2)
  return z.st === 'leap' ? LEAPER.height * Math.sin(Math.PI * clamp(z.t / LEAPER.leap, 0, 1)) : 0
}
