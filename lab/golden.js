/**
 * Says whether an existing fight changed: `node lab/golden.js [commit]`.
 *
 * Plays the same seeded fights in this working copy and in a commit, by default the one where you left origin/main.
 * Every tick, event and result must match. Fields that only the working copy has are ignored, so adding one is fine.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SQUAD = ['marksman', 'medic', 'cautious', 'rookie']
const RUNS = [
  { mode: 'survival', seed: 731, waves: 6, profile: SQUAD },
  { mode: 'uplink', seed: 12, waves: 5, profile: SQUAD.slice(0, 2) },
  { mode: 'survival', seed: 5, waves: 8, profile: ['rookie'] },
]
const SEEN = ['phase', 'wave', 'timer', 'time', 'tx', 'left', 'nextId', 'zone', 'crateT', 'supplies', 'zombies', 'players', 'crates']

/** Where `after` stops matching `before`, or null. Anything only `after` has is ignored, except extra list entries. */
export function firstDifference(before, after, path = '') {
  if (Object.is(before, after)) return null
  if (before instanceof Map && after instanceof Map) return firstDifference([...before.values()], [...after.values()], path)
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return `${path}: ${show(before)} became ${show(after)}`
  if (Array.isArray(before) && before.length !== after.length) return `${path}: ${before.length} entries became ${after.length}`
  for (const key of Object.keys(before)) {
    const found = firstDifference(before[key], after[key], path ? `${path}.${key}` : key)
    if (found) return found
  }
  return null
}
const show = v => (typeof v === 'object' ? JSON.stringify(v) : String(v))

async function fights(root) {
  const load = file => import(pathToFileURL(join(root, file)).href)
  const { start, startRun } = await load('lab/runner.js')
  const { PRESETS } = await load('lab.js')
  const list = new Map()
  const add = (name, make) => {
    const events = []
    list.set(name, { events, game: make(e => events.push(e)) })
  }
  for (const p of PRESETS) add('lab ' + p.id, emit => start(p.setup, { players: 2, profile: 'steady', emit }))
  for (const run of RUNS) add(`${run.mode} seed ${run.seed}`, emit => startRun({ ...run, emit }))
  return list
}

function compare(before, after) {
  const state = W => Object.fromEntries(SEEN.map(field => [field, W[field]]))
  for (let tick = 1; !before.game.done; tick++) {
    before.game.step()
    after.game.step()
    const found = firstDifference(state(before.game.world), state(after.game.world))
      ?? firstDifference(before.events, after.events, 'events')
      ?? firstDifference(before.game.done, after.game.done, 'done')
    if (found) return `tick ${tick}, ${found}`
    before.events.length = after.events.length = 0
  }
  return firstDifference(before.game.result(), after.game.result(), 'result')
}

async function main(commit) {
  const here = resolve(fileURLToPath(new URL('..', import.meta.url)))
  const git = (...args) => execFileSync('git', args, { cwd: here, encoding: 'utf8' }).trim()
  const base = git('rev-parse', '--short', commit ?? git('merge-base', 'HEAD', 'origin/main'))
  const old = mkdtempSync(join(tmpdir(), 'zombie-zenith-golden-'))
  try {
    git('archive', '--format=tar', '-o', join(old, 'old.tar'), base)
    execFileSync('tar', ['-xf', 'old.tar'], { cwd: old })
    const before = await fights(old), after = await fights(here)
    let changed = 0
    for (const [name, fight] of before) {
      const found = after.has(name) ? compare(fight, after.get(name)) : 'the fight is gone'
      if (found) changed++
      console.log(`${found ? 'CHANGED' : 'same   '} ${name.padEnd(20)} ${found ?? fight.game.tick + ' ticks'}`)
    }
    console.log(changed ? `${changed} of ${before.size} fights changed since ${base}.` : `All ${before.size} fights match ${base} tick for tick.`)
    process.exitCode = changed ? 1 : 0
  } finally {
    rmSync(old, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv[2])
