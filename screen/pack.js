import { isPack } from '../parts/tide.js'
import { OVERCLOCK } from '../rules.js'
import { pack as SOUNDS } from '../feature-sounds.js'

const FENCES = ['NORTH', 'EAST', 'SOUTH', 'WEST']
const SHOWN = 3
let squads = []

export const events = {
  coil(g, ev, mine) { g.sfx.leaperCoil(g.spatial(...ev.at), mine) },
  shriek(g, ev, mine) { g.sfx.leaperShriek(g.spatial(...ev.at), mine) },
  land(g, ev, mine) { g.sfx.leaperLand(g.spatial(...ev.at), mine) },
  clear(g, ev) { if (isPack(ev.n)) g.feed(`THE PACK IS DEAD · OVERCLOCK ${OVERCLOCK}s`, 'pts') },
  squad(g, ev) {
    squads.push({ side: ev.side, at: ev.at, until: g.clock + SHOWN })
    g.sfx.packSquad(g.spatial(...ev.at))
  },
}

export const sounds = SOUNDS

export function hud(g) {
  squads = squads.filter(s => s.until > g.clock)
  if (g.W.phase !== 'wave') return
  // The newest call from each fence is enough.
  for (const [side, name] of FENCES.entries()) {
    const last = squads.findLast(s => s.side === side)
    if (last) g.marker('fence' + side, 'fence', `<div class="ic"></div><span>${name} FENCE</span>`, last.at[0], 2.2, last.at[1], true)
  }
}

export function reset() { squads = [] }
