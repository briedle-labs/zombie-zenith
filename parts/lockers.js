import { WEAPONS, gunStats } from '../rules.js'

/** Where to stand for each gun, and what it hangs over. */
export const LOCKERS = [
  { id: 'squelch', gun: 1, x: 7.4, z: -5.1, on: 'sandbags' },
  { id: 'longwave', gun: 2, x: -8.0, z: 1.4, on: 'supplies' },
]
const REACH = 2
const HOLD = 0.4

export const lockersLit = W => !W.lab && (W.wave > 1 || (W.wave === 1 && W.phase === 'break'))
const ammoCost = W => Math.max(500, 100 * W.wave)
/** What this player pays here: the gun, or more ammo if they own it. */
export const costAt = (W, p, gun) => (p.gun === gun ? ammoCost(W) : WEAPONS[gun].cost)

/** Nothing here for this player to load. Only their own machine knows, because ammo never travels. */
const full = (p, body, gun) => {
  if (p.gun !== gun || body.gun !== gun) return false
  const { mag, reserve } = gunStats(p.up, gun)
  return body.reserve >= reserve && (body.held ? body.mag : body.spare) >= mag
}

function label(W, p, gun) {
  const { name, ammo } = WEAPONS[gun], cost = costAt(W, p, gun)
  const what = p.gun === gun ? ammo : p.gun ? `SWAP ${WEAPONS[p.gun].name} FOR ${name}` : name
  return `${what} · ${p.cash < cost ? 'NEED ' : ''}$${cost.toLocaleString('en-US')}`
}

export const spots = (W, p, body = p) => (lockersLit(W) ? LOCKERS.map(({ id, gun, x, z }) => ({
  id, x, z, reach: REACH, ...(full(p, body, gun) ? { label: WEAPONS[gun].ammo + ' · FULL', off: true } : { label: label(W, p, gun), bar: (+W.lockers?.[p.id] || 0) / HOLD }),
})) : [])

/** A bot buys its gun once its bullets hurt, unless the Mast is within its means, and more ammo when it is down to a third. It picks its own gun from these. */
export function errands(W, p) {
  if (!lockersLit(W) || W.phase !== 'break') return []
  return LOCKERS.filter(({ gun }) => p.cash >= costAt(W, p, gun) && (p.gun ? p.gun === gun && p.reserve < gunStats(p.up, gun).reserve / 3 : p.up[0] > 0))
    .map(({ gun, x, z }) => ({ x, z, hold: true, want: p.gun ? 0.7 : 0.5, gun }))
}

export const pack = W => (W.lockers && Object.keys(W.lockers).length ? W.lockers : undefined)
export function unpack(W, value) { W.lockers = value ?? {} }

/** Hold E at a lit locker to buy its gun, or more to feed it. */
export const create = (W, { emit }) => {
  if (W.lab) return {}
  // Whoever just bought has to let go of E before they can buy again.
  const served = new Set()
  return {
    begin() {
      W.lockers = {}
      served.clear()
    },
    step(dt, up, using) {
      const held = {}, holding = new Set()
      for (const { id, gun } of lockersLit(W) ? LOCKERS : []) {
        for (const p of using(id)) {
          holding.add(p.id)
          const cost = costAt(W, p, gun)
          if (served.has(p.id) || p.cash < cost) continue
          const time = (W.lockers[p.id] || 0) + dt
          if (time < HOLD) {
            held[p.id] = Math.round(time * 1e4) / 1e4
            continue
          }
          served.add(p.id)
          p.cash -= cost
          const ammo = p.gun === gun ? 1 : 0
          p.gun = gun
          emit({ k: 'gun', p: p.id, name: p.name, gun, ammo })
        }
      }
      for (const id of served) if (!holding.has(id)) served.delete(id)
      W.lockers = held
    },
  }
}
