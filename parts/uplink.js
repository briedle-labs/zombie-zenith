import { OVERCLOCK, TX_TIME, ZONE_R } from '../rules.js'
import { ZONE_SPOTS } from '../arena.js'

export const pack = W => (W.zone ? [W.zone.x, W.zone.z, Math.round(W.zone.charge * 1000) / 1000, W.zone.hot, W.tx] : undefined)
export function unpack(W, v) {
  W.zone = v ? { x: v[0], z: v[1], charge: v[2], hot: v[3] } : null
  W.tx = v ? v[4] : 0
}

/** Hold the ring to send a transmission, which lifts the whole squad and moves the ring. */
export function create(W, { emit, earn, reinforce, draws, pick }) {
  const inZone = p => !!W.zone && (p.x - W.zone.x) ** 2 + (p.z - W.zone.z) ** 2 < ZONE_R * ZONE_R
  return {
    begin() {
      if (W.mode === 'uplink') W.zone = { x: 0, z: 0, charge: 0, hot: 0 }
    },
    worth: (points, z, p) => (inZone(p) ? points * 2 : points),
    // Saved Lab challenges keep the double cash they were made with.
    pay: (cash, z, p) => (W.lab && inZone(p) ? cash * 2 : cash),
    step(dt, up) {
      const zn = W.zone
      if (!zn) return
      zn.hot = up.filter(inZone).length
      if (W.phase === 'wave') {
        if (zn.hot) zn.charge += (dt / TX_TIME) * (1 + 0.4 * (zn.hot - 1))
        else zn.charge = Math.max(0, zn.charge - dt / 45)
      }
      if (zn.charge < 1) return
      W.tx++
      reinforce()
      for (const p of W.players.values()) {
        if (p.state !== 'up') continue
        p.hp = 100
        p.oc = OVERCLOCK
        earn(p, 500)
      }
      const far = ZONE_SPOTS.filter(([x, z]) => (x - zn.x) ** 2 + (z - zn.z) ** 2 > 64)
      const [nx, nz] = far.length ? pick(far, draws('zone', W.tx)) : [0, 0]
      Object.assign(zn, { x: nx, z: nz, charge: 0 })
      emit({ k: 'tx', n: W.tx })
    },
  }
}
