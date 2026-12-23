/**
 * Says whether the game is as hard as it should be: `node lab/balance.js [--row D] [--jobs N] [--runs N]`.
 *
 * Plays whole runs with every kind of bot and compares what happened with the range each should land in. Seeds start at
 * 5000, so two builds meet the same encounters. `--runs` plays fewer seeds a row, for a quick look while tuning.
 * It exits with 1 when a row fails. Bots never get scared, so a pass means "not broken", and people decide the rest.
 */
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { playRuns } from './pool.js'
import { startRun } from './runner.js'

const SEED = 5000
const LONGEST = 90
/** Someone who has never held a mouse and keyboard this way. */
export const STRANGER = { reactionMs: 1500, aimError: 20, movement: 'hold', fov: 80, panic: 3, spray: true, reload: 'empty' }
/** The best aim there is, and feet that never stop. */
const CIRCLER = { reactionMs: 95, aimError: 1, movement: 'kite', buys: [0, 2, 0, 2] }

/** Every set of runs, longest first so no core is left finishing one alone. */
const SETS = {
  mixed: { runs: 20, players: 4, profile: 'mixed' },
  pair: { runs: 20, profile: ['cautious', 'marksman'] },
  marksman: { runs: 40, profile: 'marksman' },
  circler: { runs: 20, profile: CIRCLER },
  medic: { runs: 40, profile: ['rookie', 'medic'] },
  rookies: { runs: 60, profile: ['rookie', 'rookie'] },
  uplink: { runs: 60, profile: ['rookie', 'rookie'], mode: 'uplink' },
  noDrops: { runs: 60, profile: ['rookie', 'rookie'], drops: false },
  noLockers: { runs: 60, profile: ['rookie', 'rookie'], lockers: false },
  rookie: { runs: 100, profile: 'rookie' },
  early: { runs: 100, profile: 'rookie', waves: 3 },
  earlyPair: { runs: 100, profile: ['rookie', 'rookie'], waves: 3 },
  stranger: { runs: 200, profile: STRANGER, waves: 1 },
}

const sorted = list => [...list].sort((a, b) => a - b)
const at = (list, share) => sorted(list)[Math.min(list.length - 1, Math.floor(share * list.length))]
export const median = list => (at(list, 0.5) + sorted(list)[Math.ceil(list.length / 2) - 1]) / 2
const top = list => Math.max(...list)
const share = (list, test) => list.filter(test).length / list.length
const waves = runs => runs.map(r => r.wave)
const minutes = runs => runs.map(r => r.seconds / 60)
const unspent = runs => runs.reduce((sum, r) => sum + r.unspent, 0) / runs.reduce((sum, r) => sum + r.earned, 0)

const n = v => String(Math.round(v * 10) / 10)
const pc = v => `${Math.round(v * 100)}%`
/** One measured number and where it must land. */
const within = (what, value, low, high, show = n) => ({
  ok: value >= low && value <= high, got: `${what} ${show(value)}`,
  want: low === -Infinity ? `at most ${show(high)}` : high === Infinity ? `at least ${show(low)}` : `${show(low)} to ${show(high)}`,
})
const strong = (name, runs) => [
  within(name + 'median wave', median(waves(runs)), 22, 30), within('highest', top(waves(runs)), -Infinity, 35),
  within('median minutes', median(minutes(runs)), 16, 28), within('longest', top(minutes(runs)), -Infinity, 40),
]

export const ROWS = {
  A: { asks: 'A slow first-timer clears wave 1', sets: ['stranger'], check: ([runs]) => [within('cleared', share(runs, r => r.cleared >= 1), 0.98, Infinity, pc)] },
  B: {
    asks: 'Nobody strong is in danger early', sets: ['early', 'earlyPair'],
    check: sets => sets.flatMap((runs, i) => [
      within(`${['alone', 'as a pair'][i]}, cleared wave 3`, share(runs, r => r.cleared >= 3), 0.95, Infinity, pc),
      within('no down before it', share(runs, r => r.firstDown === null || r.firstDown >= 3), 0.9, Infinity, pc),
    ]),
  },
  C: {
    asks: 'A rookie alone has a real run', sets: ['rookie'],
    check: ([runs]) => [within('median wave', median(waves(runs)), 8, 12), within('median minutes', median(minutes(runs)), 6, 10)],
  },
  D: {
    asks: 'A rookie squad’s typical run', sets: ['rookies'],
    check: ([runs]) => [
      within('median wave', median(waves(runs)), 11, 16), within('median minutes', median(minutes(runs)), 10, 16),
      within('done in 24 minutes', share(minutes(runs), m => m <= 24), 0.9, Infinity, pc),
    ],
  },
  E: {
    asks: 'A squad with one good friend', sets: ['medic'],
    check: ([runs]) => [within('median wave', median(waves(runs)), 14, 22), within('median minutes', median(minutes(runs)), 14, 24)],
  },
  F: { asks: 'A strong player still loses', sets: ['marksman'], check: ([runs]) => strong('', runs) },
  G: { asks: 'A strong squad still loses', sets: ['mixed', 'pair'], check: ([four, two]) => [...strong('four, ', four), ...strong('two, ', two)] },
  H: {
    asks: 'Nobody lives by running in a circle', sets: [], circles: [12, 20, 30],
    check: (_, circles) => circles.map(({ wave, fell }) => within(`down by ${LONGEST} s on wave ${wave}`, share(fell, Boolean), 0.9, Infinity, pc)),
  },
  I: {
    asks: 'Circling with a gun is not a free win', sets: ['circler'],
    check: ([runs]) => [within('highest wave', top(waves(runs)), -Infinity, 36), within('median minutes', median(minutes(runs)), -Infinity, 32)],
  },
  J: {
    asks: 'Money never runs out of uses', sets: ['rookies', 'marksman'],
    check: sets => sets.map((runs, i) => within(`${['rookies', 'marksman'][i]} unspent`, unspent(runs), -Infinity, 0.2, pc)),
  },
  K: {
    asks: 'The Pack teaches, it does not wall', sets: ['rookie'],
    check: ([runs]) => {
      const met = runs.filter(r => r.wave >= 8)
      return [within(`cleared, of the ${met.length} who met it`, met.length ? share(met, r => r.cleared >= 8) : 0, 0.7, Infinity, pc)]
    },
  },
  L: {
    asks: 'Drops and guns are help, not a win button', sets: ['rookies', 'noDrops', 'noLockers'],
    check: ([all, ...less]) => less.map((runs, i) => within(`waves lost without ${['drops', 'lockers'][i]}`, median(waves(all)) - median(waves(runs)), -3, 3)),
  },
  M: {
    asks: 'Uplink is not the easy mode', sets: ['rookies', 'uplink'],
    check: ([survival, uplink]) => [within('waves further than Survival', median(waves(uplink)) - median(waves(survival)), -3, 3)],
  },
}

/** Sprint round a 5 m ring and never fire. */
export function circle({ me }) {
  const a = Math.atan2(me.z, me.x) + 0.35
  return { forward: 1, sprint: true, pitch: 0, yaw: Math.atan2(me.x - Math.cos(a) * 5, me.z - Math.sin(a) * 5) }
}

/** Whether someone circling from full health, on this wave as a run deals it, goes down in time. */
export function fallsCircling(wave, seed) {
  const game = startRun({ seed, agents: [circle], waves: 50 })
  const { world } = game, [p] = world.players.values()
  Object.assign(world, { wave: wave - 1, timer: 0 })
  while (!p.downs && world.time < LONGEST) game.step()
  return p.downs > 0
}

/** Play the runs these rows need, once each, and judge every row. */
export async function judge(names = Object.keys(ROWS), { jobs = 1, runs = Infinity } = {}) {
  const need = Object.keys(SETS).filter(set => names.some(name => ROWS[name].sets.includes(set)))
  const tasks = need.flatMap(set => {
    const { runs: all, players, ...task } = SETS[set]
    const squad = players ?? (Array.isArray(task.profile) ? task.profile.length : 1)
    return Array.from({ length: Math.min(all, runs) }, (_, i) => ({ set, task: { waves: 50, ...task, players: squad, seed: SEED + i } }))
  })
  const results = await playRuns(tasks.map(t => t.task), { jobs })
  const played = set => results.filter((_, i) => tasks[i].set === set)
  return names.map(name => {
    const { asks, sets, circles = [], check } = ROWS[name]
    const rings = circles.map(wave => ({ wave, fell: Array.from({ length: Math.min(20, runs) }, (_, i) => fallsCircling(wave, SEED + i)) }))
    const checks = check(sets.map(played), rings)
    return { name, asks, checks, ok: checks.every(c => c.ok) }
  })
}

export const line = ({ name, asks, checks, ok }) =>
  `${ok ? 'pass' : 'FAIL'}  ${name}  ${asks}: ${checks.map(c => `${c.got} (${c.want})${c.ok ? '' : ' <<'}`).join(', ')}`

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { row: { type: 'string' }, jobs: { type: 'string' }, runs: { type: 'string' } } })
  if (values.row && !ROWS[values.row]) throw new Error(`Choose a row from ${Object.keys(ROWS).join(' ')}`)
  const jobs = Number(values.jobs ?? availableParallelism()), runs = Number(values.runs ?? Infinity)
  if (!(runs >= 1)) throw new Error('Choose 1 or more runs')
  const rows = await judge(values.row ? [values.row] : undefined, { jobs, runs })
  for (const row of rows) console.log(line(row))
  const failed = rows.filter(r => !r.ok).map(r => r.name)
  console.log(`Seeds from ${SEED}. ${failed.length ? `Rows ${failed.join(', ')} failed.` : 'Every row passed.'}`)
  process.exitCode = failed.length ? 1 : 0
}
