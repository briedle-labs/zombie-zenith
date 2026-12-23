import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import { batch, trials } from './batch.js'
import { fights } from './jobs.js'

const last = 2 ** 32 - 1
const one = { wave: 1, mix: [1, 0, 0], seed: last - 2 }
const dir = mkdtempSync(join(tmpdir(), 'zombie-zenith-jobs-'))
after(() => rmSync(dir, { recursive: true, force: true }))

function policy(name, source) {
  const path = join(dir, name)
  writeFileSync(path, source)
  return path
}

async function read(stream) {
  const results = []
  try {
    for await (const result of stream) results.push(result)
  } catch (error) {
    return { results, error: error.message }
  }
  return { results }
}

test('split comparisons match one job across the seed wraparound, with fair pairs', async () => {
  const options = { players: 2, runs: 9, maxTicks: 600, against: { ...one, seed: 7, mix: [2, 1, 0], up: [0, 1, 0, 0, 0, 0] } }
  const serial = batch(one, options)
  const { results } = await read(fights(one, { ...options, jobs: 3 }))
  assert.deepEqual(results, serial.results)
  assert.deepEqual(results.map(r => r.seed), [last - 2, last - 1, last, 0, 1, 2, 3, 4, 5])
  for (const { seed, a, b } of results) assert.deepEqual([a.seed, b.seed], [seed, seed])
  assert.ok(new Set(results.map(r => r.a.ticks)).size > 1)
  assert.ok(serial.a.meanKills > 0)
})

test('the command prints the same bytes for any number of jobs', () => {
  const cli = args => execFileSync(process.execPath, [fileURLToPath(new URL('./cli.js', import.meta.url)), ...args])
  const args = ['compare', '--wave', '1', '--mix', '1,0,0', '--runs', '5', '--max-ticks', '300', '--jsonl', '--jobs']
  const serial = cli([...args, '1'])
  assert.equal(serial.toString().trimEnd().split('\n').length, 5)
  assert.deepEqual(cli([...args, '4']), serial)
})

test('a one-line node -e script can split a batch', () => {
  const script = `import { fights } from ${JSON.stringify(new URL('./jobs.js', import.meta.url).href)}
    for await (const { seed } of fights({ wave: 1, seed: 0 }, { runs: 3, jobs: 2, maxTicks: 1 })) console.log(seed)`
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script])
  assert.equal(out.toString(), '0\n1\n2\n')
})

test('more jobs than fights still plays each seed once', async () => {
  const { results } = await read(fights(one, { runs: 2, jobs: 8, maxTicks: 60 }))
  assert.deepEqual(results, [...trials(one, { runs: 2, maxTicks: 60 })])
})

test('a failing agent delivers every earlier seed, then its own error', async () => {
  const agent = policy('fails.mjs', `export const makeAgent = ({ seed }) => () => {
    if (seed === 5) throw new Error('lost at 5')
    return { fire: true }
  }`)
  const options = { agent, runs: 40, maxTicks: 5 }
  const split = await read(fights({ ...one, seed: 0 }, { ...options, jobs: 3 }))
  assert.equal(split.error, 'lost at 5')
  assert.deepEqual(split.results.map(r => r.seed), [0, 1, 2, 3, 4])
  assert.deepEqual(split, await read(fights({ ...one, seed: 0 }, options)))
})

test('unusable agents and job counts fail instead of falling back to the default bot', async () => {
  const empty = policy('empty.mjs', 'export const bot = 1')
  const quits = policy('quits.mjs', 'export const makeAgent = () => () => process.exit(0)')
  const fail = options => read(fights(one, { runs: 4, maxTicks: 5, jobs: 2, ...options }))
  assert.match((await fail({ agent: empty })).error, /must export makeAgent/)
  assert.match((await fail({ agent: join(dir, 'missing.mjs') })).error, /Cannot find module/)
  if (availableParallelism() > 1) assert.match((await fail({ agent: quits })).error, /exited/)
  assert.match((await fail({ makeAgent: () => () => ({}) })).error, /file path/)
  assert.match((await fail({ profile: 'godmode' })).error, /godmode/)
  for (const jobs of [0, 1.5, NaN]) assert.match((await fail({ jobs })).error, /jobs/)
})

test('a reader can stop early or abort an enormous batch', async () => {
  const huge = { runs: 2 ** 32, jobs: 3, maxTicks: 5 }
  for await (const { seed } of fights(one, huge)) {
    assert.equal(seed, one.seed)
    break
  }
  const stop = new AbortController()
  const stream = fights(one, { ...huge, signal: stop.signal })
  await stream.next()
  stop.abort()
  try {
    await assert.rejects(stream.next(), { name: 'AbortError' })
  } finally {
    await stream.return()
  }
})
