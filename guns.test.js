import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { circleFree } from './arena.js'
import { createCombat, newPlayer, newWorld } from './combat.js'
import { createCoach } from './coach.js'
import { makeAgent } from './lab/agents.js'
import { startRun } from './lab/runner.js'
import { arm, claimedHits, createBody, nearestSpot, refit, stepBody, syncBody } from './operator.js'
import * as PARTS from './parts/index.js'
import { LOCKERS } from './parts/lockers.js'
import { WEAPONS, gunLine, gunStats, waveRecipe } from './rules.js'
import { pack, unpack } from './wire.js'

const DT = 1 / 60
/** Ticks, shots, hits and every round of one seeded wave, recorded before there was a second gun. */
const CARBINE_BEFORE = [828, 36, 10, '8b6c9ba8bb6fb6e8']
const [SQUELCH, LONGWAVE] = [1, 2]
const near = (a, b, within = 1e-6) => assert.ok(Math.abs(a - b) <= within, `${a} is not within ${within} of ${b}`)

/** A solo fight with a second gun in hand and no wave to disturb it. */
function arrange({ gun = 0, wave = 10, seed = 731, at = [0, 9], ...over } = {}) {
  const W = newWorld('survival')
  const p = newPlayer(1, 'P1', 0)
  W.players.set(1, p)
  const events = []
  const combat = createCombat(W, { seed: 5, emit: e => {
    events.push(e)
    if (e.k === 'gun') arm(body, p.up, e.gun)
  } })
  combat.begin()
  Object.assign(W, { phase: 'break', wave, timer: 1e9, rec: waveRecipe(wave, 1) })
  Object.assign(p, { x: at[0], z: at[1], gun, ...over })
  const body = createBody(p, seed)
  const step = (input = {}, guest = false) => {
    const event = stepBody(W, body, input, DT, guest)
    syncBody(p, body)
    for (const h of event.shot?.hits ?? []) if (!guest) combat.damageZombie(h.zombie.id, h.dmg, h.head, 1, h.stun)
    combat.stepWorld(DT)
    return event
  }
  const run = (input, seconds) => Array.from({ length: Math.round(seconds / DT) }, () => step(input))
  const zombie = (id, x, z, more = {}) => {
    const e = { id, n: id, type: 'walker', x, z, rx: x, rz: z, yaw: 0, ryaw: 0, hp: 154, st: 'walk', t: 0, vx: 0, vz: 0, atkCd: 9, stun: 0, speed: 0, ...more }
    W.zombies.set(id, e)
    return e
  }
  if (gun) run({}, 0.4)
  return { W, p, body, combat, events, step, run, zombie }
}
const shotsIn = steps => steps.filter(s => s.shot).length

test('the carbine fires exactly the shots it always has', () => {
  const game = startRun({ seed: 731, waves: 1, profile: 'marksman', onFire: (p, body, { shot }) => {
    if (shot) sum.update(JSON.stringify([game.tick, shot.d, shot.end, shot.hits.map(h => [h.zombie.id, h.dmg, h.head])]))
  } })
  const sum = createHash('sha256')
  while (!game.done) game.step()
  const [p] = game.world.players.values()
  assert.deepEqual([game.tick, p.shots, p.hits, sum.digest('hex').slice(0, 16)], CARBINE_BEFORE)
})

test('a shot takes the same draws as before, and the numbers in the table', () => {
  const { body, step } = arrange()
  let drawn = 0
  const random = body.random
  body.random = () => { drawn++; return random() }
  step({ fire: true })
  assert.equal(drawn, 3)
  const up = [2, 2, 2, 2, 2, 0]
  assert.deepEqual(gunStats(up), { dmg: 1.5, mag: 56, reserve: Infinity, gap: 0.1 / 1.3, reload: 1.35 * 0.6, pierce: 2 })
  assert.deepEqual([1, 2].map(gun => gunStats(up, gun)), [
    { dmg: 1.5, mag: 14, reserve: 53, gap: 0.65 / 1.3, reload: 0.35 * 0.6, pierce: 4 },
    { dmg: 1.5, mag: 11, reserve: 47, gap: 0.8 / 1.3, reload: 1.6 * 0.6, pierce: 6 },
  ])
})

test("a guest's blast does what the host's does at the same range, all the way through the host's limit", () => {
  for (const [gun, z, pitch] of [[SQUELCH, 5, -0.12], [SQUELCH, -3, -0.03], [LONGWAVE, 5, 0]]) {
    const hosting = arrange({ gun }), visiting = arrange({ gun })
    for (const game of [hosting, visiting]) game.zombie(7, 0, z, { hp: 5000 })
    const mine = hosting.step({ fire: true, pitch }).shot.hits
    const theirs = visiting.step({ fire: true, pitch }, true).shot.hits
    assert.equal(mine.length, 1)
    const claims = theirs.map(h => [h.zombie.id, h.dmg, h.head ? 1 : 0])
    assert.deepEqual(claimedHits(visiting.p, gun, claims), mine.map(h => ({ id: 7, dmg: h.dmg, head: h.head, stun: h.stun })))
    near(hosting.W.zombies.get(7).stun, WEAPONS[gun].stun - DT)
  }
})

test('the blast is full to 7 metres and thins to about a third by 16', () => {
  const at = z => {
    const game = arrange({ gun: SQUELCH, at: [0, 16] })
    // A wall of a zombie, so every pellet lands at any range.
    game.zombie(7, 0, z, { type: 'brute', hp: 1e6 })
    const { shot } = game.step({ fire: true, pitch: -0.02 })
    return shot.hits[0].dmg / shot.rays.filter(ray => ray.stopped).length
  }
  assert.ok(at(12) >= 42)
  assert.ok(at(1) < at(5), 'thinner further out')
  near(at(-1), 42 * 0.35, 8)
})

test('one LONGWAVE headshot kills three queued wave-10 walkers and is spent by a brute', () => {
  const game = arrange({ gun: LONGWAVE })
  for (const [id, z] of [[1, 5], [2, 3.5], [3, 2]]) game.zombie(id, 0, z)
  const { shot } = game.step({ fire: true, aim: true })
  assert.deepEqual(shot.hits.map(h => h.head), [true, true, true])
  assert.equal(game.W.zombies.size, 0)
  assert.equal(game.p.kills, 3)

  const wall = arrange({ gun: LONGWAVE })
  wall.zombie(1, 0, 5, { type: 'brute', hp: 5000 })
  wall.zombie(2, 0, 2)
  assert.deepEqual(wall.step({ fire: true, pitch: -0.02 }).shot.hits.map(h => h.zombie.id), [1])
})

test('a blast that hits three zombies is three hits, not one for every pellet', () => {
  const game = arrange({ gun: SQUELCH, cash: 0 })
  for (const [id, x] of [[1, -0.35], [2, 0], [3, 0.35]]) game.zombie(id, x, 4.5, { hp: 5000 })
  const { shot } = game.step({ fire: true, pitch: -0.12 })
  assert.equal(shot.hits.length, 3)
  assert.equal(shot.rays.length, 10)
  assert.equal(game.p.cash, 30)
  assert.equal(game.body.hits, 1)
})

const E = { revive: true }
const [bags, crates] = LOCKERS

test('a locker sells its gun to whoever holds E beside it with the money', () => {
  for (const { x, z } of LOCKERS) assert.ok(circleFree(x, z, 0.5))
  const game = arrange({ at: [bags.x, bags.z], cash: 1200 })
  const { p, body, events } = game
  assert.equal(nearestSpot(game.W, p, body).label, 'SQUELCH 12 · $1,200')
  game.run(E, 0.3)
  assert.equal(p.gun, 0)
  game.run(E, 0.2)
  assert.deepEqual([p.gun, p.cash, body.held, body.mag, body.reserve], [SQUELCH, 0, SQUELCH, 8, 30])
  assert.deepEqual(events.find(e => e.k === 'gun'), { k: 'gun', p: 1, name: 'P1', gun: SQUELCH, ammo: 0 })
})

test('three metres is too far, a dollar short is refused, and the other gun replaces the first', () => {
  const far = arrange({ at: [bags.x, bags.z + 3], cash: 9000 })
  far.run(E, 1)
  assert.deepEqual([far.p.gun, far.p.cash], [0, 9000])

  const poor = arrange({ at: [bags.x, bags.z], cash: 1199 })
  assert.equal(nearestSpot(poor.W, poor.p, poor.body).label, 'SQUELCH 12 · NEED $1,200')
  poor.run(E, 1)
  assert.deepEqual([poor.p.gun, poor.p.cash], [0, 1199])

  const swap = arrange({ gun: LONGWAVE, at: [bags.x, bags.z], cash: 5000 })
  assert.equal(nearestSpot(swap.W, swap.p, swap.body).label, 'SWAP LONGWAVE FOR SQUELCH 12 · $1,200')
  swap.run(E, 3)
  assert.deepEqual([swap.p.gun, swap.p.cash, swap.body.mag, swap.body.reserve], [SQUELCH, 3800, 8, 30], 'one hold buys one thing')
})

test('ammo costs $500 at first and $100 a wave later, and a full gun buys none', () => {
  for (const [wave, cost] of [[3, 500], [8, 800], [12, 1200]]) {
    const game = arrange({ gun: LONGWAVE, wave, at: [crates.x, crates.z], cash: 2000 })
    const { body, p } = game
    assert.deepEqual((({ label, off }) => [label, off])(nearestSpot(game.W, p, body)), ['ROUNDS · FULL', true])
    game.run(E, 1)
    assert.equal(p.cash, 2000)
    Object.assign(body, { mag: 1, reserve: 3 })
    assert.equal(nearestSpot(game.W, p, body).label, `ROUNDS · $${cost.toLocaleString('en-US')}`)
    game.run(E, 1)
    assert.deepEqual([p.cash, body.mag, body.reserve], [2000 - cost, 6, 27])
  }
})

test('lockers light in the break after wave 1, never in the Lab', () => {
  const { W, p } = arrange({ at: [bags.x, bags.z] })
  const open = change => !!nearestSpot(Object.assign(W, change), p)
  assert.equal(open({ wave: 0, phase: 'break' }), false)
  assert.equal(open({ wave: 1, phase: 'wave' }), false)
  assert.equal(open({ wave: 1, phase: 'break' }), true)
  assert.equal(open({ wave: 2, phase: 'wave' }), true)
  assert.equal(open({ lab: {} }), false)
})

test('a rise in W.resupply fills the second gun once and leaves the carbine alone', () => {
  const { W, body, step } = arrange({ gun: SQUELCH })
  Object.assign(body, { mag: 2, spare: 5, reserve: 1 })
  step()
  assert.deepEqual([body.mag, body.spare, body.reserve], [2, 5, 1])
  W.resupply = 1
  step()
  assert.deepEqual([body.mag, body.spare, body.reserve], [8, 5, 30])
  Object.assign(body, { mag: 2, reserve: 1 })
  step()
  assert.deepEqual([body.mag, body.reserve], [2, 1])
})

test('buying an upgrade fills the carbine and nothing else', () => {
  const { p, body } = arrange({ gun: SQUELCH })
  Object.assign(body, { mag: 2, spare: 5, reserve: 1, reload: 0.2 })
  refit(body, p.up)
  assert.deepEqual([body.mag, body.spare, body.reserve, body.reload], [2, 32, 1, 0.2])
})

test('Q takes 0.35 seconds, cancels a reload and is remembered until the next step', () => {
  const { body, p, step, run } = arrange({ gun: LONGWAVE })
  body.mag = 2
  step({ reload: true })
  assert.ok(body.reload > 0)
  body.swapRequested = true
  step()
  assert.deepEqual([body.held, body.mag, body.spare, body.reload, p.held], [0, 32, 2, 0, 0])
  near(run({ fire: true }, 1).findIndex(s => s.shot) * DT, 0.35, 0.04)
  step({ swap: true })
  assert.deepEqual([body.held, body.mag, body.reserve], [LONGWAVE, 2, 27])
})

test('a dry second gun gives the carbine back, and so does going down', () => {
  const { body, run, step } = arrange({ gun: SQUELCH })
  Object.assign(body, { mag: 1, reserve: 0 })
  assert.ok(step({ fire: true }).shot)
  run({ fire: true }, 0.7)
  assert.equal(body.held, 0)
  assert.ok(body.mag > 0 && body.mag < 32)
  step({ swap: true })
  assert.equal(body.held, 0, 'nothing to bring up')

  const fallen = arrange({ gun: SQUELCH })
  fallen.p.state = 'down'
  stepBody(fallen.W, fallen.body, { swap: true }, DT)
  assert.deepEqual([fallen.body.held, fallen.body.gun], [0, SQUELCH])
})

test('shells go in one at a time until the trigger stops it, and rounds come out of the reserve', () => {
  const { body, run, step } = arrange({ gun: SQUELCH })
  Object.assign(body, { mag: 0, reserve: 5 })
  step({ reload: true })
  run({}, 0.8)
  assert.deepEqual([body.mag, body.reserve], [2, 3])
  assert.ok(body.reload > 0)
  assert.ok(step({ fire: true }).shot)
  assert.deepEqual([body.mag, body.reload], [1, 0])

  const long = arrange({ gun: LONGWAVE })
  Object.assign(long.body, { mag: 1, reserve: 3 })
  long.step({ reload: true })
  long.run({}, 1.5)
  assert.equal(long.body.mag, 1)
  long.run({}, 0.2)
  assert.deepEqual([long.body.mag, long.body.reserve], [4, 0])
})

test('overclock spends nothing from either gun', () => {
  const { p, body, run } = arrange({ gun: SQUELCH })
  Object.assign(p, { oc: 9 })
  assert.ok(shotsIn(run({ fire: true }, 2)) >= 4)
  assert.deepEqual([body.mag, body.reserve], [8, 30])
})

test('the host keeps a guest to the gun they own', () => {
  const ten = Array.from({ length: 10 }, (_, i) => [i + 1, 1e9, 1])
  const claim = (owned, gun) => claimedHits({ gun: owned, up: [0, 0, 0, 0, 0, 0] }, gun, ten)
  const cap = (gun, head) => WEAPONS[gun].dmg * WEAPONS[gun].pellets * head * 1.25 + 1
  assert.deepEqual([claim(0, 0).length, claim(0, 0)[0].dmg], [4, cap(0, 3)])
  assert.deepEqual([claim(SQUELCH, SQUELCH).length, claim(SQUELCH, SQUELCH)[0].dmg], [10, cap(1, 1.5)])
  for (const bogus of [LONGWAVE, 9, '1', undefined, -1]) assert.deepEqual(claim(SQUELCH, bogus), claim(0, 0))
})

test('everyone learns who owns and holds what, and a new run takes it back', () => {
  const { W, p, combat } = arrange({ gun: LONGWAVE })
  const guest = newWorld('survival')
  const sync = () => unpack(guest, JSON.parse(JSON.stringify(pack(W))))
  sync()
  assert.deepEqual([guest.players.get(1).gun, guest.players.get(1).held], [LONGWAVE, LONGWAVE])
  combat.begin()
  sync()
  assert.deepEqual([p.gun, p.held, guest.players.get(1).gun], [0, 0, 0])
})

test('the display names the gun in hand and what Q brings up', () => {
  const { p, body, step } = arrange({ gun: SQUELCH })
  assert.equal(gunLine(p.up, body), 'SQUELCH 12 · Q CARBINE')
  step({ swap: true })
  assert.equal(gunLine(p.up, body), 'KR-07 CARBINE · Q SQUELCH 8+30')
  Object.assign(body, { spare: 0, reserve: 0 })
  assert.equal(gunLine(p.up, body), 'KR-07 CARBINE · SQUELCH EMPTY')
  assert.equal(gunLine([0, 0, 0, 0, 1, 0], { gun: 0, held: 0 }), 'KR-07 CARBINE · AUTO · AP')
})

test('a bot crosses the yard for the gun it likes, then goes back when it runs low', () => {
  for (const [profile, gun] of [['rookie', SQUELCH], ['marksman', LONGWAVE]]) {
    const act = makeAgent(profile, 3)
    const shopping = arrange({ cash: 2500, up: [1, 0, 0, 0, 0, 0], at: [0, 0] })
    const errands = () => PARTS.lockers.errands(shopping.W, shopping.p)
    for (let tick = 0; tick < 480 && !shopping.p.gun; tick++) {
      const { body, p } = shopping
      const input = act({ tick, time: tick * DT, phase: 'break', wave: 10, left: 0, me: { ...body, ...p, mag: body.mag }, enemies: [], errands: errands() })
      delete input.buy
      shopping.step(input)
    }
    assert.equal(shopping.p.gun, gun, profile)
    shopping.p.cash = 5000
    shopping.step()
    assert.equal(errands().length, 0)
    shopping.body.reserve = 8
    shopping.step()
    assert.deepEqual(errands().map(e => e.gun), [gun])
  }
})

test('a bot brings the shotgun up for a crowd and waits three seconds to put it away', () => {
  const act = makeAgent('rookie', 3)
  const game = arrange({ gun: SQUELCH })
  game.step({ swap: true })
  let tick = 0
  const swaps = (enemies, seconds) => {
    const at = []
    for (const end = tick + seconds / DT; tick < end; tick++) {
      const { swap = false } = act({ tick, time: tick * DT, phase: 'wave', wave: 10, left: 9, me: { ...game.p, ...game.body }, enemies })
      game.step({ swap })
      if (swap) at.push(tick * DT)
    }
    return at
  }
  const crowd = [1, 2].map(id => ({ id, type: 'walker', x: id - 1.5, z: 5, yaw: 0, hp: 100, st: 'walk', t: 1 }))
  assert.deepEqual(swaps(crowd.slice(1), 1), [])
  const [up] = swaps(crowd, 0.5)
  assert.equal(game.body.held, SQUELCH)
  const [away] = swaps([], 4)
  assert.ok(away - up >= 3)
  assert.equal(game.body.held, 0)
})

test('a player learns where to buy a second gun, then how to put it away', () => {
  const ask = createCoach(['move', 'fire', 'head', 'spend', 'sprint'], () => {})
  const moment = { up: true, hp: 100, nearest: Infinity, walked: 9, kills: 9, resting: true, lockers: true, cash: 1199, gun: 0, held: 0 }
  assert.equal(ask(moment), '')
  assert.match(ask({ ...moment, cash: 1200 }), /gun sign/)
  assert.match(ask({ ...moment, gun: 1, held: 1 }), /<b>Q<\/b>/)
  assert.equal(ask({ ...moment, gun: 1, held: 0 }), '')
  assert.equal(ask({ ...moment, gun: 1, held: 1 }), '')
})
