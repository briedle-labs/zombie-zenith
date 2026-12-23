import assert from 'node:assert/strict'
import test from 'node:test'
import { createCombat, newPlayer, newWorld } from '../combat.js'
import { recipe } from '../lab.js'
import { scorecard } from './result.js'
import { mayAct, readyToStart, stage, deploy, launch, memberChanged } from './room.js'

function host() {
  return {
    lab: {}, run: 'next', phase: 'break',
    players: new Map([[1, { id: 1 }], [2, { id: 2 }], [3, { id: 3 }]]),
  }
}

test('a retry discards previous input until everyone has deployed into this attempt', () => {
  const w = host()
  stage(w)
  assert.equal(w.phase, 'staging')
  assert.equal(mayAct(w, { run: 'next' }), false)
  deploy(w, 1, 'next', true)
  deploy(w, 2, 'next', true)
  deploy(w, 3, 'last', true)
  assert.equal(readyToStart(w), false)
  deploy(w, 2, 'next', false)
  deploy(w, 3, 'next', true)
  assert.equal(readyToStart(w), false)
  deploy(w, 2, 'next', true)
  assert.equal(readyToStart(w), true)
  w.phase = 'wave'
  assert.equal(mayAct(w, { run: 'last' }), false)
  assert.equal(mayAct(w, { run: 'next' }), true)
  w.phase = 'over'
  assert.equal(mayAct(w, { run: 'next' }), false)
})

test('an absent or departed player cannot block the host, and ordinary rooms need no ready protocol', () => {
  const w = host()
  stage(w)
  assert.equal(readyToStart(w, true), false)
  deploy(w, 1, 'next', true)
  assert.equal(readyToStart(w, true), true)
  w.players.delete(2)
  w.players.delete(3)
  assert.equal(readyToStart(w), true)
  const normal = { ...host(), lab: null }
  stage(normal)
  assert.equal(normal.phase, 'break')
  assert.equal(mayAct(normal, {}), true)
})

function room() {
  const w = newWorld('survival', { wave: 5 })
  const combat = createCombat(w)
  w.run = 'attempt'
  w.players.set(1, newPlayer(1, 'ALPHA', 0))
  w.players.set(2, newPlayer(2, 'BRAVO', 1))
  combat.begin()
  stage(w)
  deploy(w, 1, w.run, true)
  return { w, combat }
}

test('deployment sizes the wave for the actual squad and drops waiting-room leavers', () => {
  const { w, combat } = room()
  w.players.delete(2)
  const third = newPlayer(3, 'CHARLIE', 2)
  w.players.set(3, third)
  w.players.set(4, newPlayer(4, 'DELTA', 3))
  assert.equal(launch(w, combat), false)
  deploy(w, 3, w.run, true)
  deploy(w, 4, w.run, true)
  assert.ok(launch(w, combat))
  assert.equal(w.left, recipe(w.lab, 3).count)
  assert.equal(w.phase, 'break')
  const result = scorecard(w, 1)
  assert.deepEqual(result.players.map(p => p.name), ['ALPHA', 'CHARLIE', 'DELTA'])
  assert.ok(!result.squadChanged)
})

test('a disconnect preserves team stats, a reconnect never counts them twice and a late arrival changes the lineup', () => {
  const { w, combat } = room()
  launch(w, combat, true)
  const guest = w.players.get(2)
  Object.assign(guest, { shots: 5, kills: 3, hits: 4, rescues: 2 })
  w.players.delete(guest.id)
  memberChanged(w, guest)
  const partial = scorecard(w, 700)
  assert.equal(partial.team.kills, 3)
  assert.equal(partial.team.shots, 5)
  assert.equal(partial.team.rescues, 2)
  assert.equal(partial.players[1].departed, true)
  assert.equal(partial.squadChanged, true)
  w.players.set(guest.id, guest)
  memberChanged(w, guest)
  const joiner = newPlayer(3, 'CHARLIE', 2)
  w.players.set(3, joiner)
  memberChanged(w, joiner)
  guest.kills++
  w.phase = 'over'
  const final = scorecard(w, 900)
  assert.equal(final.players.length, 3)
  assert.ok(!final.players[1].departed)
  assert.equal(final.team.kills, 4)
  assert.equal(final.squadChanged, true)
  const visitor = newPlayer(4, 'DELTA', 3)
  w.players.set(4, visitor)
  memberChanged(w, visitor)
  assert.deepEqual(scorecard(w, 900), final)
})
