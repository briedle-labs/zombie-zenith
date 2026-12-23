import test from 'node:test'
import assert from 'node:assert/strict'
import { LIMBER, upgradeCost } from '../rules.js'
import { PROFILES, makeAgent, seats } from './agents.js'
import { playRuns } from './pool.js'
import { playRun, run, startRun } from './runner.js'
import { compareRuns, search, usual } from './search.js'

const rookies = { seed: 731, profile: ['rookie', 'rookie'], waves: 3 }

test('a seed repeats a whole run, on one core or several, and another seed changes it', async () => {
  const tasks = [rookies, { ...rookies, seed: 732 }, { ...rookies, mode: 'uplink' }]
  const alone = tasks.map(task => playRun(task))
  assert.deepEqual(await playRuns(tasks, { jobs: 2 }), alone)
  assert.notDeepEqual(alone[0].players, alone[1].players)
  assert.equal(alone[2].mode, 'uplink')
})

test('a run reports the wave a squad reached and the waves it cleared', () => {
  const lost = playRun({ seed: 1, profile: 'idle' })
  assert.deepEqual([lost.outcome, lost.wave, lost.cleared], ['wipe', 1, 0])
  const kept = playRun({ seed: 1, profile: 'steady', waves: 2 })
  assert.deepEqual([kept.outcome, kept.wave, kept.cleared], ['survived', 2, 2])
  const short = playRun({ seed: 1, profile: 'steady', maxTicks: 100 })
  assert.deepEqual([short.outcome, short.cleared], ['timeout', 0])
})

test('a squad buys between waves with money it earned, in the order each player prefers', () => {
  const game = startRun({ seed: 9, profile: ['rookie', 'marksman'], waves: 4 })
  while (!game.done) {
    const before = [...game.world.players.values()].map(p => ({ cash: p.cash, up: p.up }))
    const phase = game.world.phase, count = game.world.players.size
    game.step()
    for (const [i, p] of [...game.world.players.values()].entries()) {
      const item = p.up.findIndex((n, k) => n > before[i].up[k])
      if (item < 0) continue
      assert.equal(phase, 'break')
      assert.ok(before[i].cash >= upgradeCost(before[i].up, item))
    }
    assert.equal(count, 2)
  }
  const { bought } = game.result()
  assert.equal(bought.find(b => b.slot === 0).item, PROFILES.rookie.buys[0])
  assert.equal(bought.find(b => b.slot === 1).item, PROFILES.marksman.buys[0])
})

test('the original bots still fight exactly as they did before personalities', () => {
  const fight = run({ wave: LIMBER, seed: 731, up: [1, 0, 0, 0, 0, 0] }, { players: 2, profile: 'steady' })
  assert.deepEqual([fight.outcome, fight.team.kills, fight.seconds.toFixed(1)], ['clear', 38, '33.8'], 'fitted cover and the wider brute moved this from 32.8')
})

test('someone who has never played gets through the first wave', () => {
  const stranger = { reactionMs: 1500, aimError: 20, movement: 'hold', fov: 80, panic: 3, spray: true, reload: 'empty' }
  // Each of these openings killed this player before the first waves were slowed.
  for (const seed of [1, 6, 18, 22, 31, 36, 37]) assert.equal(playRun({ seed, profile: stranger, waves: 1 }).cleared, 1, `seed ${seed}`)
})

test('a personality misses what is behind it until it is close enough to hear', () => {
  const view = z => ({
    tick: 0, time: 0, phase: 'wave', wave: 5, left: 1, allies: [], crates: [], zone: null,
    me: { id: 1, slot: 0, x: 0, z: 0, yaw: 0, pitch: 0, eye: 1.6, hp: 100, state: 'up', up: [0, 0, 0, 0, 0, 0], cash: 0, oc: 0, mag: 32, reload: 0, kick: 0, ads: 0 },
    enemies: [{ id: 5, type: 'runner', x: 0, z, yaw: Math.PI, hp: 60, st: 'walk', t: 1 }],
  })
  const moves = (profile, z) => {
    const { forward, strafe } = Array.from({ length: 30 }, (_, i) => ({ ...view(z), tick: i, time: i / 60 })).map(makeAgent(profile, 3, 0)).at(-1)
    return forward !== 0 || strafe !== 0
  }
  const { fov, ...allSeeing } = PROFILES.cautious
  assert.equal(moves(allSeeing, 6), true)
  assert.equal(moves({ ...allSeeing, fov }, 6), false)
  assert.equal(moves({ ...allSeeing, fov }, 2), true)
})

test('a crew fills the squad, and a named list must match it', () => {
  assert.deepEqual(seats('mixed', 2), ['marksman', 'medic'])
  assert.deepEqual(seats('steady', 3), ['steady', 'steady', 'steady'])
  assert.throws(() => seats(['rookie'], 2))
  assert.throws(() => seats(['rookie', 'medic', 'sharp'], 2))
  assert.throws(() => makeAgent({ ...PROFILES.rookie, buys: [6] }))
  assert.throws(() => makeAgent({ ...PROFILES.rookie, fov: 0 }))
})

test('the search is repeatable and tests the winner on seeds it never trained on', async () => {
  const options = { player: 'rookie', waves: 1, seed: 40, plans: 4, trials: 1, check: 2 }
  const a = await search(options)
  assert.deepEqual(await search(options), a)
  assert.deepEqual(a.check.found.map(r => r.seed), a.check.usual.map(r => r.seed))
  assert.ok(a.check.found.every(r => r.seed >= 40 + 1 + 2 + 4))
  assert.deepEqual(a.usual, usual('rookie'))
  await assert.rejects(search({ player: 'idle' }), /plays/)
})

test('between plans that get equally far, the one with fewer downs wins', () => {
  const result = (cleared, downs, damageTaken = 0) => ({ cleared, team: { downs, damageTaken } })
  assert.ok(compareRuns([result(9, 5)], [result(8, 0)]) < 0)
  assert.ok(compareRuns([result(8, 1)], [result(8, 0)]) > 0)
  assert.ok(compareRuns([result(8, 1, 40)], [result(8, 1, 90)]) < 0)
})
