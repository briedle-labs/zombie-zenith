import { titles } from '../debrief.js'
import { encodeSetup } from '../lab.js'

export const TICK = 1 / 60

const totals = ['kills', 'heads', 'shots', 'hits', 'downs', 'rescues', 'damageTaken']

function rows(world) {
  const players = []
  const team = Object.fromEntries(totals.map(key => [key, 0]))
  for (const p of (world.labRoster ?? world.players).values()) {
    const row = { name: p.name, slot: p.slot, hp: Math.round(p.hp), state: p.state }
    if (!world.players.has(p.id)) row.departed = true
    for (const key of totals) {
      row[key] = Math.round(p[key] ?? 0)
      team[key] += row[key]
    }
    players.push(row)
  }
  return { team, players }
}

export function scorecard(world, ticks) {
  const outcome = world.won ? 'clear' : world.phase === 'over' ? 'wipe' : 'timeout'
  const { team, players } = rows(world)
  return {
    ...(world.squadChanged ? { squadChanged: true } : {}),
    code: encodeSetup(world.lab), seed: world.lab.seed, outcome, ticks, seconds: ticks * TICK,
    left: world.left, transmissions: world.tx, team, players,
  }
}

/** One full run. `wave` is the highest wave the squad reached, like the best wave on the title screen. */
export function runcard(world, ticks, seed) {
  const outcome = world.phase === 'over' ? 'wipe' : world.phase === 'break' ? 'survived' : 'timeout'
  const cleared = outcome === 'survived' ? world.wave : Math.max(0, world.wave - 1)
  const { team, players } = rows(world)
  titles([...world.players.values()], world.wave, world.fell).forEach((title, i) => { players[i].title = title })
  return { seed, mode: world.mode, outcome, wave: world.wave, cleared, ticks, seconds: ticks * TICK, transmissions: world.tx, team, players }
}
