import { pipeline } from 'node:stream/promises'
import { parseArgs } from 'node:util'
import { PRESETS, decodeSetup, setup } from '../lab.js'
import { UPGRADES } from '../rules.js'
import { CREWS, PROFILES } from './agents.js'
import { tally } from './batch.js'
import { fights } from './jobs.js'
import { playRuns } from './pool.js'
import { mean, search } from './search.js'

const help = `Zombie Zenith • Combat Lab

  node lab/cli.js run --preset pincer --players 2 --runs 20
  node lab/cli.js compare --wave 5 --players 2 --seed 731 --runs 100
  node lab/cli.js run --code DA1-... --json
  node lab/cli.js survive --profile rookie,medic --runs 20 --jobs 3
  node lab/cli.js search --profile rookie --jobs 3

run         Play one setup on consecutive seeds.
compare     Play A and B on the same seeds. Default A is Hollow Point I.
            Default B is Drum Mag I. Use --a and --b to set all six upgrade
            levels, such as --a 1,0,0,0,0,0, or pass a setup code to either.
            Both sides use A's seed and any explicit overrides below.
survive     Play whole runs from wave 1, buying gear between waves. Reports how far each squad got.
            Takes --mode, --seed, --runs, --jobs, --waves (stop after 1..50, default 25), --players and --profile.
search      Find the habits and buying order that take one kind of player furthest, then test them on new seeds.
            Takes the same options. --runs sets the number of new seeds (default 40).

Setup       --preset ${PRESETS.map(p => p.id).join('|')} or --code DA1-...
Override    --wave 1..50   --mode survival|uplink   --seed 0..4294967295
            --mix walkers,runners,brutes   --up six,levels,in,armory,key,order
            --entry wave|all|north|east|south|west   --pace 0.5|1|2|4   --cash 0..50000
Squad       --players 1..4   --profile ${Object.keys(PROFILES).join('|')}
            or ${Object.keys(CREWS).join('|')}, or one name per player, such as rookie,medic.
            casual, steady and sharp never spend cash. Set their gear with --up.
            --agent ./my-policy.mjs   Load a trusted local makeAgent export.
Experiment  --runs N   --max-ticks N   --json for one report or --jsonl per seed
            --jobs N   Split the seeds across up to N cores. The results stay the same.`

function number(value, flag) {
  if (!/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) {
    throw new Error(`Expected a number for --${flag}`)
  }
  return Number(value)
}

function levels(value, flag) {
  return value.split(',').map(token => number(token, flag))
}

function variant(base, value, flag, overrides) {
  if (/^DA1-/i.test(value)) return setup({ ...decodeSetup(value), ...overrides })
  return setup({ ...base, up: levels(value, flag) })
}

function describe(label, stats) {
  const duration = s => s === null ? 'n/a' : s.toFixed(1) + 's'
  console.log(`${label}  ${stats.clears}/${stats.runs} cleared · ${stats.wipes} wiped · ${stats.timeouts} timed out`)
  console.log(`   Mean clear ${duration(stats.meanClearSeconds)} · mean wipe ${duration(stats.meanWipeSeconds)} · ${stats.meanDowns.toFixed(2)} downs per fight`)
}

async function* lines(results) {
  for await (const result of results) yield JSON.stringify(result) + '\n'
}

function squad(v, fallback) {
  const names = (v.profile ?? fallback).split(',')
  const players = number(v.players ?? String(names.length), 'players')
  if (names.length > 1 && names.length !== players) throw new Error('Give one --profile name per player')
  return { profile: names.length > 1 ? names : names[0], players }
}

const armory = buys => buys.map(i => UPGRADES[i].name.toLowerCase()).join(', ')

const advice = {
  movement: plan => (plan.movement === 'kite' ? 'keep moving' : 'hold a spot'),
  reload: plan => (plan.reload === 'early' ? 'top up early' : 'reload when empty'),
  spray: plan => (plan.spray ? 'fire early' : 'line up shots'),
  headRange: plan => (plan.headRange ? 'aim for heads' : 'aim for the body'),
  shop: plan => (plan.shop === 'any' ? 'buy the moment you can' : 'buy between waves'),
}
const habits = plan => Object.values(advice).map(say => say(plan)).join(' · ')

async function wholeRuns(command, v) {
  const allowed = new Set(['mode', 'seed', 'runs', 'jobs', 'waves', 'players', 'profile', 'json'])
  const extra = Object.keys(v).find(flag => !allowed.has(flag))
  if (extra) throw new Error(`--${extra} does not apply to ${command}`)
  const { profile, players } = squad(v, 'rookie')
  const mode = v.mode ?? 'survival', seed = number(v.seed ?? '0', 'seed'), jobs = number(v.jobs ?? '1', 'jobs')
  const waves = number(v.waves ?? '25', 'waves'), runs = number(v.runs ?? (command === 'search' ? '40' : '10'), 'runs')
  if (!Number.isSafeInteger(runs) || runs < 1) throw new RangeError('Choose 1 or more runs')
  if (command === 'search') {
    if (Array.isArray(profile)) throw new Error('Search one kind of player at a time')
    const report = await search({
      player: profile, players, mode, waves, seed, jobs, check: runs,
      onRound: r => console.error(`Tried ${r.plans} plans. The best clears ${r.best.toFixed(1)} waves.`),
    })
    if (v.json) return console.log(JSON.stringify(report))
    const { found, usual, pairs } = report.check
    console.log(`Zombie Zenith · ${players} × ${profile} · ${mode} · ${runs} new seeds, up to wave ${waves}`)
    for (const [label, plan, results] of [['Found', report.best, found], ['Usual', report.usual, usual]]) {
      console.log(`${label}  ${mean(results.map(r => r.cleared)).toFixed(1)} waves cleared\n   ${habits(plan)}\n   Buy ${armory(plan.buys)}`)
    }
    const gain = Object.entries(report.check.alone).map(([habit, results]) => [habit, mean(results.map(r => r.cleared)) - mean(usual.map(r => r.cleared))])
    for (const [habit, waves] of gain.sort((a, b) => b[1] - a[1])) {
      console.log(`   Only change to "${habit === 'buys' ? 'buy ' + armory(report.best.buys) : advice[habit](report.best)}": ${waves < 0 ? '' : '+'}${waves.toFixed(1)} waves`)
    }
    console.log(`The found plan went further on ${pairs.further} seeds, the same on ${pairs.same} and less far on ${pairs.shorter}.`)
    return
  }
  const results = await playRuns(Array.from({ length: runs }, (_, i) => ({ seed: (seed + i) >>> 0, mode, waves, players, profile })), { jobs })
  if (v.json) return console.log(JSON.stringify({ profile, players, mode, waves, results }))
  const cleared = results.map(r => r.cleared).sort((a, b) => a - b)
  const total = field => results.reduce((s, r) => s + r.team[field], 0)
  console.log(`Zombie Zenith · ${players} player${players === 1 ? '' : 's'} · ${[profile].flat().join(', ')} · ${mode} · seeds from ${seed}`)
  console.log(`Waves cleared: ${mean(cleared).toFixed(1)} on average, from ${cleared[0]} to ${cleared.at(-1)}`)
  console.log(`${results.filter(r => r.outcome === 'survived').length}/${runs} still standing after wave ${waves} · ${total('downs')} downs · ${total('rescues')} rescues`)
}

async function main() {
  const flags = ['waves', 'preset', 'code', 'wave', 'mode', 'seed', 'mix', 'up', 'entry', 'pace', 'cash',
    'players', 'profile', 'agent', 'runs', 'jobs', 'max-ticks', 'a', 'b']
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(flags.map(f => [f, { type: 'string' }])),
      help: { type: 'boolean', short: 'h' }, json: { type: 'boolean' }, jsonl: { type: 'boolean' },
    },
  })
  if (v.help || process.argv.length === 2) return console.log(help)
  const [command] = positionals
  if (!['run', 'compare', 'survive', 'search'].includes(command) || positionals.length !== 1) throw new Error('Choose run, compare, survive or search')
  if (command === 'survive' || command === 'search') return wholeRuns(command, v)
  if ('waves' in v) throw new Error('Use --waves with survive or search')
  if (v.code !== undefined && v.preset !== undefined) throw new Error('Choose one of --code and --preset')
  if (v.json && v.jsonl) throw new Error('Choose one output format')
  if (v.agent !== undefined && v.profile !== undefined) throw new Error('Choose one of --agent and --profile')
  if (command !== 'compare' && ('a' in v || 'b' in v)) throw new Error('Use compare with --a and --b')
  if (command === 'compare' && 'up' in v) throw new Error('Use --a and --b to specify comparison kits')
  const preset = PRESETS.find(p => p.id === v.preset)
  if (v.preset !== undefined && !preset) throw new Error('Unknown preset ' + v.preset)
  const base = v.code !== undefined ? decodeSetup(v.code) : preset?.setup
  const patch = {}
  for (const key of ['mode', 'entry']) if (key in v) patch[key] = v[key]
  for (const key of ['wave', 'seed', 'pace', 'cash']) if (key in v) patch[key] = number(v[key], key)
  for (const key of ['mix', 'up']) if (key in v) patch[key] = levels(v[key], key)
  const { profile, players } = squad(v, 'steady')
  const options = {
    players, profile,
    runs: number(v.runs ?? '1', 'runs'), jobs: number(v.jobs ?? '1', 'jobs'), agent: v.agent,
  }
  if ('max-ticks' in v) options.maxTicks = number(v['max-ticks'], 'max-ticks')
  let input = setup({ ...base, ...patch })
  if (command === 'compare') {
    options.against = variant(input, v.b ?? '0,1,0,0,0,0', 'b', patch)
    input = variant(input, v.a ?? '1,0,0,0,0,0', 'a', patch)
  }
  if (v.jsonl) return pipeline(lines(fights(input, options)), process.stdout)
  const report = tally(await Array.fromAsync(fights(input, options)))
  const experiment = { players: options.players, controller: v.agent ?? v.profile ?? 'steady' }
  if (v.json) return console.log(JSON.stringify({ ...experiment, ...report }))
  console.log(`Zombie Zenith · ${experiment.players} player${experiment.players === 1 ? '' : 's'} · ${experiment.controller} · first seed ${input.seed}`)
  if (!v.agent && (input.cash || options.against?.cash) && [profile].flat().some(p => !CREWS[p] && !PROFILES[p]?.buys)) {
    console.log('Casual, Steady and Sharp bots do not spend cash. Choose their starting gear directly.')
  }
  describe('A', report.a)
  if (report.b) {
    describe('B', report.b)
    const { both, onlyA, onlyB, neither, unfinished } = report.pairs
    console.log(`Cleared by both ${both} · only A ${onlyA} · only B ${onlyB} · neither ${neither} · unfinished ${unfinished}`)
  }
  const pick = report.results.find(({ a, b }) =>
    b && a.outcome !== b.outcome && a.outcome !== 'timeout' && b.outcome !== 'timeout') ?? report.results[0]
  console.log(`Try seed ${pick.seed} in Combat Lab with the same squad size.`)
  for (const [label, r] of [['A', pick.a], ['B', pick.b]]) {
    if (r) console.log(`${label}  ${r.code}  ${r.outcome} · ${r.seconds.toFixed(1)}s · ${r.team.kills} kills · ${r.team.hits}/${r.team.shots} hits`)
  }
}

main().catch(error => {
  console.error('Combat Lab:', error.message)
  process.exitCode = 1
})
