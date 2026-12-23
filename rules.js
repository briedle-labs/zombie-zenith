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
}

export const UPGRADES = [
  { name: 'HOLLOW POINT', info: '+25% DAMAGE', costs: [500, 900, 1400, 2000, 2800] },
  { name: 'DRUM MAG', info: '+12 ROUNDS', costs: [400, 700, 1100, 1600] },
  { name: 'HAIR TRIGGER', info: '+15% RATE', costs: [600, 1000, 1500, 2200] },
  { name: 'QUICK HANDS', info: '-20% RELOAD', costs: [400, 800, 1300] },
  { name: 'PIERCER', info: 'PIERCE +1', costs: [1200, 2400] },
  { name: 'SECOND WIND', info: 'SELF-REVIVE', costs: [1500], charge: true },
]
export const NO_UP = Object.freeze(UPGRADES.map(() => 0))

export const upgradeCost = (up, i) => ((up[i] || 0) >= UPGRADES[i].costs.length ? Infinity : UPGRADES[i].costs[up[i] || 0])
/** What the next level costs this player right now. Second Wind sells out until the squad clears a wave. */
export const price = (p, i) => (UPGRADES[i].charge && p.windBought ? Infinity : upgradeCost(p.up, i))
/** What the armory card promises. Bought while down, Second Wind is spent on the spot. */
export const upgradeInfo = (i, state) => (UPGRADES[i].charge && state === 'down' ? 'GET UP NOW' : UPGRADES[i].info)
export const gunStats = up => ({
  dmg: 1 + 0.25 * up[0],
  mag: MAG + 12 * up[1],
  gap: FIRE_GAP / (1 + 0.15 * up[2]),
  reload: RELOAD * (1 - 0.2 * up[3]),
  pierce: up[4],
})
export function gunName(up) {
  const total = up[0] + up[1] + up[2] + up[3] + up[4]
  return total >= 16 ? 'KR-07 DEAD AIR' : total >= 10 ? 'KR-07 CARBINE MK IV' : total >= 6 ? 'KR-07 CARBINE MK III' : total >= 2 ? 'KR-07 CARBINE MK II' : 'KR-07 CARBINE'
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
  const walkers = rec.count - rec.brutes - rec.runners
  const q = []
  for (let i = 0; i < walkers; i++) q.push('walker')
  for (let i = 0; i < rec.runners; i++) q.push('runner')
  for (let i = q.length - 1; i > 0; i--) {
    const j = (random() * (i + 1)) | 0
    ;[q[i], q[j]] = [q[j], q[i]]
  }
  for (let i = 0; i < rec.brutes; i++) q.splice(Math.floor(q.length * (0.4 + 0.6 * random())), 0, 'brute')
  return q
}

export const riseOffset = z => (z.st === 'rise' ? -1.75 * Math.pow(1 - clamp(z.t / RISE, 0, 1), 2) : 0)
