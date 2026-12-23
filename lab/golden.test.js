import assert from 'node:assert/strict'
import test from 'node:test'
import { firstDifference } from './golden.js'

test('names the first thing that changed in a fight', () => {
  const before = { players: new Map([[4, { hp: 100, up: [0, 1] }]]) }
  assert.equal(firstDifference(before, { players: new Map([[4, { hp: 100, up: [0, 1] }]]) }), null)
  assert.equal(firstDifference(before, { players: new Map([[4, { hp: 100, up: [0, 2] }]]) }), 'players.0.up.1: 1 became 2')
  assert.equal(firstDifference({ zone: null }, { zone: { x: 0 } }), 'zone: null became {"x":0}')
})

test('a new field is fine, but a missing field or another zombie is not', () => {
  assert.equal(firstDifference({ hp: 1 }, { hp: 1, gun: 'shotgun' }), null)
  assert.equal(firstDifference({ hp: 1 }, { gun: 'shotgun' }), 'hp: 1 became undefined')
  assert.equal(firstDifference({ zombies: [1] }, { zombies: [1, 2] }), 'zombies: 1 entries became 2')
})
