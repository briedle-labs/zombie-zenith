import assert from 'node:assert/strict'
import test from 'node:test'
import { createCombat, newPlayer, newWorld } from './combat.js'
import { startRun } from './lab/runner.js'
import { createBody, stepBody, syncBody } from './operator.js'
import { OVERCLOCK, TYPES, WEAPONS, gunStats } from './rules.js'

const DT = 1 / 60

/** A solo player at the start of wave `wave` as the game deals it, holding `gun`, with nobody arriving on their own. */
function arrange({ wave = 9, gun = 0, ...over } = {}) {
  const W = newWorld('survival'), events = []
  const p = newPlayer(1, 'P1', 0)
  W.players.set(1, p)
  const combat = createCombat(W, { seed: 7, emit: ev => events.push(ev) })
  combat.begin()
  Object.assign(W, { timer: 0, wave: wave - 1 })
  Object.assign(p, { gun, ...over })
  const body = createBody(p, 731)
  combat.stepWorld(DT)
  W.spawnT = Infinity
  const step = (input = {}) => {
    const { shot } = stepBody(W, body, input, DT)
    syncBody(p, body)
    for (const h of shot?.hits ?? []) combat.damageZombie(h.zombie.id, h.dmg, h.head, 1, h.stun)
    combat.stepWorld(DT)
    return shot
  }
  const run = (seconds, input) => { for (let i = 0; i < Math.round(seconds / DT); i++) step(input) }
  const zombie = (id, type = 'walker', more = {}) => {
    const z = { id, n: id, type, hp: 100, x: 0, z: 0, rx: 0, rz: 0, yaw: 0, st: 'rise', t: -1e9, atkCd: 9, vx: 0, vz: 0, stun: 0, speed: 0, ...more }
    W.zombies.set(id, z)
    return z
  }
  const take = kind => {
    W.drops.set(-1, { id: -1, x: p.x, z: p.z, kind, t: 22 })
    step()
  }
  return { W, combat, p, body, events, step, run, zombie, take }
}

test('a kill on wave 9 pays 0.71 of its points in cash and scores them all, and PRIME TIME doubles only the cash', () => {
  const { W, combat, p, zombie, take } = arrange()
  const kill = id => {
    const { cash, score } = p
    combat.damageZombie(zombie(id).id, 100, false, 1)
    return [p.cash - cash - 10, p.score - score - 10]
  }
  assert.equal(W.rec.pay.toFixed(2), '0.71')
  assert.deepEqual(kill(9001), [71, 100])
  take('prime')
  assert.deepEqual(kill(9002), [142, 100])
})

test('OVERCLOCK and a cleared Pack each charge the guns and fill a SQUELCH 12 in the hand', () => {
  const { reserve } = gunStats([0, 0, 0, 0, 0, 0], 1)
  const refills = {
    'the drop': f => f.take('oc'),
    'a cleared Pack': f => {
      f.W.queue.length = 0
      f.W.zombies.clear()
    },
  }
  for (const [name, refill] of Object.entries(refills)) {
    const f = arrange({ wave: 8, gun: 1 })
    const friend = newPlayer(2, 'P2', 1)
    f.W.players.set(2, friend)
    f.zombie(9001)
    f.run(0.5)
    Object.assign(f.body, { mag: 2, reserve: 1 })
    f.step()
    assert.deepEqual([f.body.held, f.body.mag, f.body.reserve], [1, 2, 1])
    refill(f)
    f.run(0.1)
    assert.deepEqual([f.body.held, f.body.mag, f.body.reserve, Math.round(f.p.oc)], [1, 8, reserve, OVERCLOCK], name)
    assert.equal(Math.round(friend.oc), OVERCLOCK)
    Object.assign(f.body, { mag: 2, reserve: 1 })
    f.step()
    assert.deepEqual([f.body.mag, f.body.reserve], [2, 1], 'one refill, not one every step')
  }
})

test('AMPLIFY II raises a blast and a rifle round by the same share as a carbine round', () => {
  const dealt = (gun, amp) => {
    const f = arrange({ gun, amp, up: [2, 0, 0, 0, 0, 0] })
    f.run(0.5)
    const z = f.zombie(9001, 'brute', { x: f.p.x, z: f.p.z - 4, hp: 1e6, st: 'walk', t: 0 })
    f.step({ fire: true, pitch: -0.1 })
    assert.ok(z.hp < 1e6)
    return 1e6 - z.hp
  }
  const share = gun => dealt(gun, 2) / dealt(gun, 0)
  for (const gun of WEAPONS.keys()) assert.ok(Math.abs(share(gun) - share(0)) < 0.01, `${WEAPONS[gun].name} by ${share(gun)}`)
  assert.ok(share(0) > 1.15)
})

test('HOT MIC kills a Leaper in the air, and the next one still leaps', () => {
  const f = arrange()
  const leaper = id => f.zombie(id, 'leaper', { x: 0, z: 3, hp: Math.round(TYPES.leaper.hp * f.W.rec.hpMul), st: 'walk', t: 0, leapCd: 0, soak: 0, prey: 0, speed: 4 })
  const airborne = z => {
    for (let i = 0; i < 300 && z.st !== 'leap'; i++) f.step()
    assert.equal(z.st, 'leap')
  }
  const first = leaper(9001)
  f.take('mic')
  airborne(first)
  f.combat.damageZombie(first.id, 1, false, 1)
  assert.equal(f.W.zombies.size, 0)
  assert.deepEqual(f.events.findLast(e => e.k === 'kill').id, first.id)
  airborne(leaper(9002))
})

test('a bot visits a locker and the Mast in one break and is back before the wave', () => {
  for (const [profile, gun] of [['rookie', 1], ['marksman', 2]]) for (const seed of [1, 2, 3]) {
    const game = startRun({ seed, profile })
    const { world, bodies: [body] } = game
    const [p] = world.players.values()
    Object.assign(world, { wave: 7, phase: 'break', timer: 10 })
    Object.assign(p, { cash: 12000, up: [3, 0, 0, 0, 0, 0] })
    while (world.phase === 'break') game.step()
    assert.deepEqual([p.gun, p.amp], [gun, 1], `${profile} ${seed}`)
    assert.ok(body.z > -10, `${profile} ${seed} is still at the fence, at ${body.z.toFixed(1)}`)
  }
})
