import { OVERCLOCK, laterPattern } from '../rules.js'
import { spook } from '../leaper.js'

/**
 * The knobs. The late climb starts at wave `late`, and waves stop getting longer at wave `longest`.
 * From wave 9 a zombie runs at `lunge` times its speed while it swings, until the hit lands.
 */
export const TIDE = { late: 8, health: 1.08, speed: 0.015, damage: 0.2, lunge: 1.5, crowd: 1.4, longest: 20 }

export const isPack = n => n >= 8 && n % 5 === 3

/** What wave `n` becomes in a run. Waves 1 to 7 teach, so they stay as they are. */
export function tide(rec, n, players) {
  if (n < 8) return rec
  const co = 1 + 0.55 * (players - 1)
  const late = Math.max(0, n - TIDE.late + 1)
  const long = 4 + 2.6 * Math.min(n, TIDE.longest)
  // `maxAlive` and `interval` have levelled off by the longest wave, so they need no change.
  const next = {
    ...rec, pay: 1,
    hpMul: (1 + 0.06 * (n - 1)) * TIDE.health ** late,
    speedMul: 1 + Math.min(0.3, 0.022 * (n - 1)) + TIDE.speed * late,
    dmgMul: 1 + Math.min(0.6, 0.04 * (n - 1)) + TIDE.damage * late,
  }
  if (isPack(n)) {
    const leapers = Math.round(long * co * 0.5)
    return {
      ...next, tag: 'SOMETHING FAST ON THE ICE', pack: true, sides: null, count: leapers, leapers, brutes: 0, runners: 0,
      maxAlive: Math.min(16, Math.round((3 + 0.45 * n) * co)), interval: rec.interval * 1.6,
    }
  }
  const P = laterPattern(n)
  const std = Math.round(long * (P.horde ? 1.5 : 1) * co)
  const brutes = P.brutes ? Math.max(1, Math.round((n / 4) * P.brutes * co)) : 0
  const count = Math.round(std * TIDE.crowd)
  return {
    ...next, count, pay: std / count,
    runners: Math.round((std - brutes) * Math.min(0.6, P.runners + (n - 5) * 0.015)),
    brutes: Math.round(brutes * TIDE.crowd),
    leapers: Math.min(8, Math.round((2 + (n - 9) / 3) * co)),
    squad: Math.min(8, 3 + Math.floor(n / 4)),
    lunge: TIDE.lunge,
  }
}

/** The Pack, squads and the late climb. Lab fights keep the plain waves until setup codes can carry these. */
export const create = W => (W.lab ? {} : {
  recipe: rec => tide(rec, W.wave, W.players.size),
  hit(dmg, z, p, head) {
    if (z.st === 'coil') spook(z, dmg, head, W.rec.hpMul)
    return dmg
  },
  cleared() {
    if (!W.rec.pack) return
    for (const p of W.players.values()) p.oc = OVERCLOCK
    W.resupply = (W.resupply || 0) + 1
  },
})
