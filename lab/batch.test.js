import assert from 'node:assert/strict'
import test from 'node:test'
import { batch, trials } from './batch.js'
import { decodeSetup } from '../lab.js'

const one = { wave: 1, mix: [1, 0, 0], seed: 4294967295 }

test('each scripted player starts fresh on matching seeds, including zero', () => {
  const calls = []
  const makeAgent = ({ slot, seed }) => {
    calls.push([slot, seed])
    return () => ({ fire: true })
  }
  const { a, b, pairs, results } = batch(one, {
    players: 2, runs: 2, makeAgent, maxTicks: 3, against: { ...one, seed: 2, cash: 500 },
  })
  assert.equal(a.timeouts, 2)
  assert.equal(b.timeouts, 2)
  assert.equal(a.meanClearSeconds, null)
  assert.deepEqual(pairs, { both: 0, onlyA: 0, onlyB: 0, neither: 0, unfinished: 2 })
  assert.equal(calls.length, 8)
  assert.deepEqual(calls.slice(-4), [[0, 0], [1, 0], [0, 0], [1, 0]])
  for (const { seed, a, b } of results) {
    assert.equal(a.seed, b.seed)
    assert.equal(decodeSetup(a.code).seed, seed)
    assert.deepEqual(decodeSetup(b.code), { ...decodeSetup(a.code), cash: 500 })
  }
})

test('a clear and a wipe on one seed count as a single split result', () => {
  const makeAgent = () => view => ({ fire: view.me.cash > 0 && view.enemies.some(e => e.st === 'walk') })
  const { pairs, a, b } = batch(one, { makeAgent, against: { ...one, cash: 500 } })
  assert.equal(a.wipes, 1)
  assert.equal(b.clears, 1)
  assert.equal(pairs.onlyB, 1)
  assert.ok(b.meanClearSeconds < a.meanWipeSeconds)
})

test('trial streams are lazy and reject empty experiments', () => {
  assert.throws(() => batch(one, { runs: 0 }), /runs/)
  const stream = trials(one, { runs: 5000, maxTicks: 1 })
  assert.equal(stream.next().value.seed, 4294967295)
  assert.equal(stream.next().value.seed, 0)
  stream.return()
})
