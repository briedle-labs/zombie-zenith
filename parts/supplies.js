import { OVERCLOCK, r2 } from '../rules.js'
import { circleFree } from '../arena.js'

/** What a player can walk over. `wants` says who picks it up, and `take` is what it does. */
export const PICKUPS = {
  med: {
    label: 'MEDKIT', got: '+60 HEALTH', grabbed: 'A MEDKIT',
    wants: p => p.hp < 100,
    take(p) { p.hp = Math.min(100, p.hp + 60) },
  },
  oc: {
    label: 'OVERCLOCK', got: `OVERCLOCK · ${OVERCLOCK}s`, grabbed: 'OVERCLOCK',
    wants: () => true,
    take(p) { p.oc = OVERCLOCK },
  },
}

export const pack = W => (W.crates.size ? [...W.crates.values()].map(c => [c.id, c.x, c.z, c.kind]) : undefined)
export function unpack(W, list = []) {
  W.crates = new Map(list.map(([id, x, z, kind]) => [id, { id, x, z, kind }]))
}

export function create(W, { emit, draws, between }) {
  function crateSpot(random) {
    const players = [...W.players.values()]
    for (let tries = 0; tries < 24; tries++) {
      const x = between(-14, 14, random), z = between(-14, 14, random)
      if (!circleFree(x, z, 0.9)) continue
      if (players.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < 36)) continue
      if ([...W.crates.values()].some(c => (c.x - x) ** 2 + (c.z - z) ** 2 < 9)) continue
      return [x, z]
    }
    return null
  }

  function spawnCrate(kind, random, at = null) {
    if (W.crates.size >= 4 && kind !== 'oc') return
    const spot = at || crateSpot(random)
    if (!spot) return
    const id = W.nextId++
    if (W.crates.size >= 4) W.crates.delete(W.crates.keys().next().value)
    W.crates.set(id, { id, x: r2(spot[0]), z: r2(spot[1]), kind })
  }

  if (W.mode !== 'survival') return {}
  return {
    killed(z) {
      if (draws('drop', z.n)() < 0.05) spawnCrate('med', null, [z.x, z.z])
    },
    step(dt, up) {
      W.crateT -= dt
      if (W.crateT <= 0) {
        const n = W.supplies++
        // In a run, orange means a drop for the whole squad. Saved Lab challenges keep the mix they were made with.
        spawnCrate(W.lab && draws('supply', n)() < 0.35 ? 'oc' : 'med', draws('supply place', n))
        W.crateT = between(15, 22, draws('supply wait', n))
      }
      for (const c of [...W.crates.values()]) {
        const p = up.find(q => PICKUPS[c.kind].wants(q) && (q.x - c.x) ** 2 + (q.z - c.z) ** 2 < 1.3 * 1.3)
        if (!p) continue
        PICKUPS[c.kind].take(p, W)
        W.crates.delete(c.id)
        emit({ k: 'pickup', p: p.id, name: p.name, kind: c.kind })
      }
    },
  }
}
