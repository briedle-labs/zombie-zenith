/** Under the HIGH VOLTAGE sign on the north fence. */
export const MAST = { id: 'mast', x: 5.9, z: -16.6, reach: 2.2 }
const HOLD = 2
const LOUDER = 0.2

export const mastLive = W => !W.lab && (W.wave >= 6 || (W.wave === 5 && W.phase === 'break'))
export const amplifyCost = p => 7500 + 5000 * (p.amp || 0)

const ONES = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX']
export const level = n => (n > 20 ? String(n) : 'X'.repeat(Math.floor(n / 10)) + ONES[n % 10])

function label(p) {
  const cost = amplifyCost(p)
  return `AMPLIFY ${level((p.amp || 0) + 1)} · ${p.cash < cost ? 'NEED ' : ''}$${cost.toLocaleString('en-US')}`
}

export const spots = (W, p) => (mastLive(W) ? [{ ...MAST, label: label(p), bar: (+W.mast?.[p.id] || 0) / HOLD }] : [])

/** A little inside the fence, where a bot can stop without rubbing along it. */
export const errands = (W, p) => (mastLive(W) && W.phase === 'break' && p.up[0] >= 3 && p.cash >= amplifyCost(p)
  ? [{ x: MAST.x, z: MAST.z + 1.2, hold: true, want: 0.6 }] : [])

export const pack = W => (W.mast && Object.keys(W.mast).length ? W.mast : undefined)
export function unpack(W, value) { W.mast = value ?? {} }

/** Hold E under the tower to make every gun you carry hit harder. The next pass always costs more. */
export const create = (W, { emit }) => (W.lab ? {} : {
  begin() { W.mast = {} },
  hit(dmg, z, p) {
    if (!p?.amp) return dmg
    const bought = 1 + 0.25 * p.up[0]
    return Math.round((dmg * (bought + LOUDER * p.amp)) / bought)
  },
  step(dt, up, using) {
    const holding = using(MAST.id)
    const held = {}
    for (const p of W.players.values()) {
      const cost = amplifyCost(p)
      const charging = holding.includes(p) && p.cash >= cost
      const time = (W.mast[p.id] || 0) + (charging ? dt : -dt / 2)
      if (charging && time >= HOLD) {
        p.cash -= cost
        p.amp++
        emit({ k: 'amp', p: p.id, name: p.name, lvl: p.amp })
      } else if (time > 0) held[p.id] = Math.round(time * 1e4) / 1e4
    }
    W.mast = held
  },
})
