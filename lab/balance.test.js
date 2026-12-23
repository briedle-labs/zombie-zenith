import assert from 'node:assert/strict'
import test from 'node:test'
import { STRANGER, fallsCircling, line, median } from './balance.js'
import { playRun } from './runner.js'

test('a slow first-timer clears wave 1 on twenty seeds', () => {
  for (let seed = 5000; seed < 5020; seed++) assert.equal(playRun({ seed, profile: STRANGER, waves: 1 }).cleared, 1, `seed ${seed}`)
})

test('a rookie alone gets a real run, and a strong player still loses', () => {
  for (const [profile, low, high] of [['rookie', 8, 16], ['marksman', 18, 35]]) {
    const { wave, outcome } = playRun({ seed: 5000, profile, waves: 50 })
    assert.equal(outcome, 'wipe')
    assert.ok(wave >= low && wave <= high, `the ${profile} fell on wave ${wave}`)
  }
})

test('nobody lives by running in a circle', () => {
  assert.equal(fallsCircling(20, 5000), true)
})

test('a run can leave the drops or the lockers out, and counts its money', () => {
  const kinds = options => {
    const seen = new Set()
    const { earned, unspent } = playRun({ seed: 5000, profile: 'marksman', waves: 6, emit: ev => seen.add(ev.k), ...options })
    assert.ok(unspent < earned)
    return ['drop', 'gun'].map(k => seen.has(k))
  }
  assert.deepEqual([kinds({}), kinds({ drops: false }), kinds({ lockers: false })], [[true, true], [false, true], [true, false]])
})

test('a row that misses its range says so', () => {
  assert.equal(median([9, 1, 4, 5]), 4.5)
  const checks = [{ ok: true, got: 'wave 9', want: '8 to 12' }, { ok: false, got: 'minutes 12', want: '6 to 10' }]
  assert.equal(line({ name: 'C', asks: 'A run', checks, ok: false }), 'FAIL  C  A run: wave 9 (8 to 12), minutes 12 (6 to 10) <<')
})
