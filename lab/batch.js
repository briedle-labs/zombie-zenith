import { decodeSetup, setup } from '../lab.js'
import { run } from './runner.js'

function read(value) {
  return typeof value === 'string' ? decodeSetup(value) : setup(value)
}

export function experiment(input, options = {}) {
  const base = read(input)
  const { runs = 1, players = 1, against } = options
  if (!Number.isSafeInteger(runs) || runs < 1 || runs > 2 ** 32) throw new RangeError('Choose 1 to 4294967296 runs')
  if (!Number.isInteger(players) || players < 1 || players > 4) throw new RangeError('Choose 1 to 4 players')
  return { ...options, base, runs, players, against: against === undefined ? against : read(against) }
}

export function* trials(input, options) {
  const { base, against, runs, players, profile, maxTicks, makeAgent } = experiment(input, options)
  function play(s, seed) {
    const agents = makeAgent && Array.from({ length: players }, (_, slot) => makeAgent({ seed, slot, players }))
    return run({ ...s, seed }, { players, profile, maxTicks, agents })
  }
  for (let i = 0; i < runs; i++) {
    const seed = (base.seed + i) >>> 0
    const a = play(base, seed)
    yield against ? { seed, a, b: play(against, seed) } : { seed, a }
  }
}

function summarize(results) {
  const clears = results.filter(r => r.outcome === 'clear')
  const wipes = results.filter(r => r.outcome === 'wipe')
  const timeouts = results.length - wipes.length - clears.length
  const mean = (rows, value) => rows.length ? rows.reduce((s, r) => s + value(r), 0) / rows.length : null
  return {
    runs: results.length, clears: clears.length, wipes: wipes.length, timeouts,
    meanClearSeconds: mean(clears, r => r.seconds),
    meanWipeSeconds: mean(wipes, r => r.seconds),
    meanDowns: mean(results, r => r.team.downs),
    meanDamageTaken: mean(results, r => r.team.damageTaken),
    meanKills: mean(results, r => r.team.kills),
  }
}

export function tally(results) {
  const a = summarize(results.map(r => r.a))
  if (!results[0].b) return { a, results }
  const b = summarize(results.map(r => r.b))
  const pairs = { both: 0, onlyA: 0, onlyB: 0, neither: 0, unfinished: 0 }
  for (const { a, b } of results) {
    if (a.outcome === 'timeout' || b.outcome === 'timeout') pairs.unfinished++
    else if (a.outcome === 'clear') b.outcome === 'clear' ? pairs.both++ : pairs.onlyA++
    else b.outcome === 'clear' ? pairs.onlyB++ : pairs.neither++
  }
  return { a, b, pairs, results }
}

export function batch(input, options) {
  return tally(Array.from(trials(input, options)))
}
