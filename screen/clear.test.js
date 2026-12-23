import test from 'node:test'
import assert from 'node:assert/strict'
import { TOO_CLOSE, ghostOpacity, labelShows, tipFits } from './clear.js'

test('aiming clears every label off the sight except a friend who is down', () => {
  for (const cls of ['crate', 'drop mic', 'uplink', 'fence', 'ally']) {
    assert.equal(labelShows(cls, 0, 1), 0)
    assert.equal(labelShows(cls, 0.15, 1), 0)
    assert.equal(labelShows(cls, 0.4, 1), 1)
  }
  assert.equal(labelShows('down', 0, 1), 1)
})

test('from the hip a label near the crosshair thins out but can still be read', () => {
  assert.equal(labelShows('crate', 0, 0), 0.65)
  assert.equal(labelShows('crate', 0.2, 0), 1)
})

test('a friend gets fainter the closer they stand', () => {
  assert.ok(ghostOpacity(0.6) < ghostOpacity(TOO_CLOSE) && ghostOpacity(TOO_CLOSE) < ghostOpacity(4))
  assert.ok(ghostOpacity(0.6) > 0)
})

test('a tip waits while anyone is down, a drop is out or the player is nearly dead', () => {
  const me = { hp: 80, state: 'up' }, friend = { hp: 80, state: 'up' }
  const W = { players: new Map([[1, me], [2, friend]]), drops: new Map() }
  assert.equal(tipFits(W, me), true)
  assert.equal(tipFits(W, { ...me, hp: 20 }), false)
  W.drops.set(1, {})
  assert.equal(tipFits(W, me), false)
  W.drops.clear()
  friend.state = 'down'
  assert.equal(tipFits(W, me), false)
})
