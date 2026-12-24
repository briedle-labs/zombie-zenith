import assert from 'node:assert/strict'
import test from 'node:test'
import { batch } from './batch.js'

const one = { wave: 1, mix: [1, 0, 0], seed: 4294967295 }

test('a clear and a wipe on one seed count as a single split result', () => {
  const makeAgent = () => view => ({ fire: view.me.cash > 0 && view.enemies.some(e => e.st === 'walk') })
  const { pairs, a, b } = batch(one, { makeAgent, against: { ...one, cash: 500 } })
  assert.equal(a.wipes, 1)
  assert.equal(b.clears, 1)
  assert.equal(pairs.onlyB, 1)
  assert.ok(b.meanClearSeconds < a.meanWipeSeconds)
})
