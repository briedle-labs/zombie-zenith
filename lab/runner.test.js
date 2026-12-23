import test from 'node:test'
import assert from 'node:assert/strict'
import { run, start } from './runner.js'
import { setup, encodeSetup } from '../lab.js'

const target = { wave: 1, mix: [1, 0, 0], seed: 0 }
const shoot = view => ({ fire: view.enemies.some(e => e.st === 'walk') })

test('an agent fires through the same first-person sight and earns a real headshot', () => {
  const result = run(target, { agents: [shoot] })
  assert.equal(result.outcome, 'clear')
  assert.equal(result.left, 0)
  assert.equal(result.team.shots, 1)
  assert.equal(result.team.hits, 1)
  assert.equal(result.team.kills, 1)
  assert.equal(result.team.heads, 1)
  assert.ok(result.ticks > 60)
  assert.equal(result.code, encodeSetup(setup(target)))
})

test('an idle squad can lose, and a time limit never scores as a win or a wipe', () => {
  const loss = run(target, { players: 2, profile: 'idle' })
  assert.equal(loss.outcome, 'wipe')
  assert.equal(loss.players.length, 2)
  assert.equal(loss.left, 1)
  assert.equal(loss.team.kills, 0)
  assert.ok(loss.team.damageTaken >= 200)
  const short = run(target, { maxTicks: 2 })
  assert.equal(short.outcome, 'timeout')
  assert.equal(short.ticks, 2)
  assert.equal(short.left, 1)
})

test('a setup code reproduces a whole encounter even with simultaneous independent runs', () => {
  const a = { wave: 3, seed: 954, mix: [4, 2, 1], up: [2, 0, 0, 0, 0, 0] }
  const b = { ...a, seed: 342, mode: 'uplink' }
  const opts = { players: 2, profile: 'steady' }
  const first = run(a, opts)
  const other = run(b, opts)
  assert.notEqual(first.outcome, 'timeout')
  assert.ok(first.team.shots > 0 && first.team.kills > 0)
  assert.notDeepEqual(first.players, other.players)
  const x = start(first.code, opts)
  const y = start(b, opts)
  while (!x.done || !y.done) {
    if (!x.done) x.step()
    if (!y.done) y.step()
  }
  assert.deepEqual(x.result(), first)
  assert.deepEqual(y.result(), other)
})

test('the observation cannot grant weapons or remove enemies', () => {
  const cheat = view => {
    view.me.up[0] = 5
    view.me.hp = 100
    view.enemies.length = 0
    return {}
  }
  const real = run(target, { agents: [cheat] })
  const baseline = run(target, { agents: [() => ({})] })
  assert.deepEqual(real, baseline)
  assert.equal(real.outcome, 'wipe')
})

test('reject invalid squad sizes, budgets and actions before returning misleading data', () => {
  for (const players of [0, 1.5, 5]) assert.throws(() => start(target, { players }))
  for (const maxTicks of [0, NaN, Infinity]) assert.throws(() => start(target, { maxTicks }))
  assert.throws(() => run(target, { agents: [() => ({ pitch: NaN })] }))
  assert.throws(() => run(target, { agents: [() => ({ shoot: true })] }))
  assert.throws(() => run(target, { agents: [async () => ({})] }))
})
