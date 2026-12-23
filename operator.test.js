import assert from 'node:assert/strict'
import test from 'node:test'
import { EYE, MAG, RELOAD } from './rules.js'
import { createBody, refit, stepBody, strides, syncBody, viewPose } from './operator.js'

const DT = 1 / 60
const HEAD = 102
const near = (a, b, within = 1e-6) => assert.ok(Math.abs(a - b) <= within, `${a} is not within ${within} of ${b}`)
const player = (over = {}) => ({ id: 1, slot: 0, x: 0, z: 9, yaw: 0, pitch: 0, state: 'up', up: [0, 0, 0, 0, 0, 0], oc: 0, ...over })
const walker = (id, x, z, over = {}) => ({ id, type: 'walker', x, z, yaw: 0, hp: 100, st: 'walk', t: 0, ...over })
const world = (players, zombies = []) => ({
  phase: 'wave', players: new Map(players.map(p => [p.id, p])), zombies: new Map(zombies.map(z => [z.id, z])),
})
function arrange(over = {}, zombies = [], seed = 731) {
  const p = player(over)
  const W = world([p], zombies)
  const body = createBody(p, seed)
  const step = (input = {}, guest = false) => stepBody(W, body, input, DT, guest)
  const run = (input, seconds) => Array.from({ length: Math.round(seconds / DT) }, () => step(input))
  return { p, W, body, step, run }
}
const shotsIn = steps => steps.filter(s => s.shot).length

test('a round fired at a head or a body reports the zombie, its distance and the damage', () => {
  const zombie = walker(7, 0, 4)
  const { body, step } = arrange({}, [zombie])
  const { shot } = step({ fire: true })
  assert.equal(shot.hits.length, 1)
  assert.equal(shot.hits[0].zombie, zombie)
  assert.equal(shot.hits[0].head, true)
  assert.equal(shot.hits[0].dmg, HEAD)
  near(shot.hits[0].t, 4.61, 0.02)
  assert.deepEqual([shot.stopped, shot.end, shot.kind], [true, shot.hits[0].t, 'none'])
  assert.deepEqual([body.mag, body.shots, body.hits], [MAG - 1, 1, 1])

  const low = arrange({}, [walker(7, 0, 4)]).step({ pitch: -0.2, fire: true }).shot
  assert.deepEqual([low.hits[0].head, low.hits[0].dmg], [false, 34])
  const throat = arrange({}, [walker(7, 0, 8)]).step({ pitch: -0.294, fire: true }).shot
  assert.equal(throat.hits[0].head, true)
})

test('a round meets the arms of a brute, and passes a walker at the same width', () => {
  const beside = type => arrange({}, [walker(7, 0.6, 3, { type })]).step({ pitch: -0.1, fire: true }).shot.hits
  assert.equal(beside('brute').length, 1)
  assert.equal(beside('walker').length, 0)
})

test('a zombie pressed against the gun is hit at no distance, from any height', () => {
  for (const guest of [false, true]) {
    for (const [gap, eye] of [[0.3, EYE], [0.15, EYE], [0.02, 0.55]]) {
      const runner = walker(7, 0, 9 - gap, { type: 'runner', rx: 0, rz: 9 - gap, ryaw: 0 })
      const { body, step } = arrange({}, [runner, walker(8, 0, 4, { rx: 0, rz: 4, ryaw: 0 })])
      body.eye = eye
      const { shot } = step({ fire: true }, guest)
      assert.deepEqual([shot.hits.length, shot.hits[0].zombie.id, shot.hits[0].t, shot.end], [1, 7, 0, 0])
    }
  }
  const chest = arrange({}, [walker(7, 0, 8.7, { yaw: Math.PI })]).step({ pitch: -1.2, fire: true }).shot
  assert.equal(chest.hits[0].head, false)
  assert.ok(chest.hits[0].t < 0.3)
  const back = arrange({}, [walker(7, 0, 8.7, { yaw: Math.PI })]).step({ yaw: Math.PI, fire: true }).shot
  assert.equal(back.hits.length, 0)
})

test('a turn steers the shot fired on the same step', () => {
  const { step } = arrange({}, [walker(1, 0, 4), walker(2, 3, 9)])
  assert.equal(step({ yaw: -Math.PI / 2, fire: true }).shot.hits[0].zombie.id, 2)
})

test('Piercer carries a round through the nearest zombies and counts one hit for the trigger pull', () => {
  const row = () => [walker(3, 0, 2), walker(1, 0, 5), walker(2, 0, 3.5)]
  const pierce = n => arrange({ up: [0, 0, 0, 0, n, 0] }, row())
  const damage = s => s.shot.hits.map(h => [h.zombie.id, h.dmg])
  const one = pierce(1)
  const two = one.step({ fire: true })
  assert.deepEqual(damage(two), [[1, HEAD], [2, 71]])
  assert.equal(two.shot.stopped, true)
  assert.equal(two.shot.end, two.shot.hits[1].t)
  assert.deepEqual([one.body.shots, one.body.hits], [1, 1])
  assert.deepEqual(damage(pierce(2).step({ fire: true })), [[1, HEAD], [2, 71], [3, 50]])

  const through = arrange({ up: [0, 0, 0, 0, 1, 0] }, [walker(1, 0, 5)]).step({ fire: true }).shot
  assert.equal(through.stopped, false)
  assert.ok(through.end > through.hits[0].t)
})

test('cover stops a low round and lets a round over the top through', () => {
  const behind = () => arrange({ x: 6.8, z: 11 }, [walker(1, 6.8, 7)])
  const low = behind().step({ pitch: -0.4, fire: true }).shot
  assert.deepEqual([low.kind, low.hits.length, low.stopped], ['box', 0, false])
  // 2.30 m, not the 1.85 m of the walking box: the round passes over the sandbags and meets the wall drawn behind them.
  near(low.end, 2.12 / Math.cos(0.4), 0.02)
  assert.equal(behind().step({ fire: true }).shot.hits.length, 1)
  const floor = arrange().step({ pitch: -0.5, fire: true }).shot
  assert.equal(floor.kind, 'ground')
  near(floor.end, EYE / Math.sin(0.5), 0.05)
})

test('the trigger holds ten rounds a second, and Hair Trigger and overclock raise the rate', () => {
  near(shotsIn(arrange().run({ fire: true }, 2)), 20, 1)
  near(shotsIn(arrange({ up: [0, 0, 4, 0, 0, 0] }).run({ fire: true }, 1.5)), 24, 1)
  const hot = arrange({ oc: 5 }, [walker(1, 0, 4)])
  const steps = hot.run({ fire: true }, 2)
  near(shotsIn(steps), 30, 1)
  assert.equal(steps[0].shot.hits[0].dmg, 128)
  assert.equal(hot.body.mag, MAG)
})

test('R reloads with the bought magazine and hands, and no round leaves meanwhile', () => {
  const { body, step, run } = arrange({ up: [0, 2, 0, 2, 0, 0] })
  assert.equal(body.mag, 56)
  assert.equal(step({ reload: true }).reload, 0)
  step({ fire: true })
  assert.equal(body.mag, 55)
  near(step({ reload: true }).reload, RELOAD * 0.6)
  assert.equal(shotsIn(run({ fire: true }, 0.7)), 0)
  assert.equal(body.mag, 55)
  run({}, 0.2)
  assert.deepEqual([body.mag, body.reload], [56, 0])
})

test('an empty magazine reloads 180 ms after the trigger is let go, at once if it is held', () => {
  const rest = arrange()
  rest.body.mag = 1
  assert.ok(rest.step({ fire: true }).shot)
  const waited = Array.from({ length: 30 }, () => rest.step().reload)
  near(waited.findIndex(r => r > 0) + 1, 0.18 / DT, 1)
  assert.deepEqual(waited.filter(Boolean), [RELOAD])

  const held = arrange()
  held.body.mag = 1
  held.step({ fire: true })
  assert.equal(held.step({ fire: true }).reload, RELOAD)

  const bought = arrange()
  bought.body.mag = 1
  bought.step({ fire: true })
  bought.p.up = [0, 1, 0, 0, 0, 0]
  refit(bought.body, bought.p.up)
  assert.equal(bought.body.mag, 44)
  assert.equal(shotsIn(bought.run({ fire: true }, 0.12)), 1)
  assert.ok(bought.run({}, 0.5).every(s => s.reload === 0))
})

test('overclock ends a reload, blocks new ones and fills an empty magazine once', () => {
  for (const guest of [false, true]) {
    const { p, body, step } = arrange()
    Object.assign(body, { mag: 5 })
    step({ reload: true }, guest)
    assert.ok(body.reload > 0)
    p.oc = 12
    const hot = Array.from({ length: 60 }, () => step({ fire: true, reload: true }, guest))
    assert.ok(hot[0].shot)
    assert.ok(hot.every(s => s.reload === 0))
    assert.deepEqual([body.reload, body.mag], [0, 5])

    p.oc = 0
    Object.assign(body, { mag: 1, fireCd: 0 })
    step({ fire: true }, guest)
    assert.ok(body.autoReload > 0)
    p.oc = 12
    step({}, guest)
    assert.deepEqual([body.mag, body.autoReload], [MAG, 0])
  }
})

test('each way of moving reaches its own top speed', () => {
  const speed = (input, over) => {
    const { body, run } = arrange(over)
    run(input, 1)
    return Math.hypot(body.vx, body.vz)
  }
  near(speed({ forward: 1 }), 5.4, 0.01)
  near(speed({ forward: 1, strafe: 1 }), 5.4, 0.01)
  near(speed({ forward: 0.1 }), 5.4, 0.01)
  near(speed({ forward: 1, sprint: true }), 8.4, 0.01)
  near(speed({ forward: 1, sprint: true, fire: true }), 5.4, 0.01)
  near(speed({ forward: -1, sprint: true }), 5.4, 0.01)
  near(speed({ forward: 0.1, strafe: 1, sprint: true }), 5.4, 0.01)
  near(speed({ forward: 1, aim: true }), 5.4 * 0.65, 0.01)
  near(speed({ forward: 1, sprint: true }, { state: 'down' }), 1.1, 0.01)
  assert.equal(speed({ forward: 1 }, { state: 'dead' }), 0)
})

test('W follows the aim and D goes to its right', () => {
  const east = arrange()
  east.run({ yaw: -Math.PI / 2, forward: 1 }, 0.5)
  assert.ok(east.body.x > 1.5)
  near(east.body.z, 9)
  const right = arrange()
  right.run({ strafe: 1 }, 0.5)
  assert.ok(right.body.x > 1.5)
  near(right.body.z, 9)
})

test('cover and zombies block the way', () => {
  const wall = arrange({ x: 6.8, z: 11 })
  wall.run({ forward: 1 }, 1)
  near(wall.body.z, 9.65)
  const crowd = arrange({}, [walker(1, 0, 6)])
  crowd.run({ forward: 1 }, 2)
  assert.ok(crowd.body.z > 6.4)
  const flank = arrange({}, [walker(1, 3, 9)])
  flank.run({ strafe: 1 }, 2)
  assert.ok(flank.body.x < 2.6)
  const pinned = arrange({ x: 6.8, z: 9.65 }, [walker(1, 6.8, 10.1)])
  pinned.run({}, 0.5)
  near(pinned.body.z, 9.65)
})

test('a slow frame is no way through a zombie, and does not slow the gun', () => {
  const play = (over, input, zombies = []) => {
    const { W, body } = arrange(over, zombies)
    let shots = 0
    for (let t = 0; t < 24; t++) for (const dt of strides(1 / 20)) if (stepBody(W, body, input, dt).shot) shots++
    return { body, shots }
  }
  for (let k = 0; k < 40; k++) {
    const { body } = play({ x: 0.02, z: 9 + k * 0.011 }, { forward: 1, sprint: true }, [walker(1, 0, 4)])
    assert.ok(body.z > 3.6 || Math.abs(body.x) > 0.45, `went through from ${9 + k * 0.011}`)
  }
  near(play({ up: [0, 0, 4, 0, 0, 0], oc: 9 }, { fire: true }).shots, 29, 1)
  assert.deepEqual(strides(1 / 60), [1 / 60])
})

test('aim, stride and recoil move the view and the shot together', () => {
  const { body, step, run } = arrange()
  run({ yaw: 0.9, pitch: 0.4, forward: 1, fire: true }, 0.45)
  body.fireCd = 0
  const view = viewPose(body, 'up')
  assert.notEqual(view.y, body.eye)
  assert.ok(view.pitch > body.pitch)
  const { shot } = step({ fire: true, forward: 1 })
  assert.deepEqual(shot.o, { x: view.x, y: view.y, z: view.z })
  const ahead = [-Math.sin(view.yaw) * Math.cos(view.pitch), Math.sin(view.pitch), -Math.cos(view.yaw) * Math.cos(view.pitch)]
  const off = Math.hypot(shot.d.x - ahead[0], shot.d.y - ahead[1], shot.d.z - ahead[2])
  assert.ok(off > 0 && off < 0.0025 + 0.028 + 0.011, `${off} radians off the crosshair`)
})

test('a stray round drifts to the right of the player whichever way they face', () => {
  for (const yaw of [0, 1, -Math.PI / 2, 3]) {
    const { body, step } = arrange()
    const draws = [0, 1, 0.5]
    body.random = () => draws.shift()
    const { d } = step({ yaw, fire: true }).shot
    near(d.x * Math.cos(yaw) - d.z * Math.sin(yaw), 0.0025)
    near(d.y, 0)
  }
})

test('a shot kicks the view up, and the kick settles onto a small climb', () => {
  const { body, step, run } = arrange()
  step({ fire: true })
  assert.ok(viewPose(body, 'up').pitch > 0.009)
  run({}, 1)
  near(viewPose(body, 'up').pitch, 0.0018)
})

test('aiming tightens the spread, and a downed player shoots wide and low', () => {
  const widest = (input, over) => {
    const { body, run, step } = arrange(over)
    run({ ...input, fire: false }, 1)
    let off = 0
    for (let i = 0; i < 60; i++) {
      Object.assign(body, { bloom: 0, kick: 0, pitch: 0, yaw: 0, fireCd: 0, mag: MAG })
      const { d } = step({ ...input, fire: true }).shot
      off = Math.max(off, Math.hypot(d.x, d.y))
    }
    return off
  }
  const hip = widest({})
  const aimed = widest({ aim: true })
  const down = widest({}, { state: 'down' })
  assert.ok(hip > 0.002 && hip <= 0.00251)
  assert.ok(aimed > 0.0005 && aimed <= 0.00076)
  assert.ok(down > 0.01 && down <= 0.0146)

  const fallen = arrange({ state: 'down' })
  fallen.run({}, 2)
  const view = viewPose(fallen.body, 'down')
  near(view.y, 0.55, 0.01)
  near(view.roll, 0.22)
})

test('a dead player holds still and keeps their eye height until the fight ends', () => {
  const { p, W, body, run } = arrange()
  p.state = 'dead'
  assert.ok(run({ forward: 1, fire: true, reload: true, revive: true }, 0.5).every(s => !s.shot && !s.reload))
  assert.deepEqual([body.x, body.z, body.eye], [0, 9, EYE])
  W.phase = 'over'
  run({}, 3)
  near(body.eye, 0.3, 0.01)
})

test('holding E helps the nearest downed teammate in reach and lowers the gun', () => {
  const { W, body, step } = arrange()
  for (const [id, x, state] of [[2, 1.9, 'down'], [3, -1.2, 'down'], [5, 2, 'down'], [4, 0.5, 'up']]) W.players.set(id, player({ id, x, state }))
  assert.equal(step({ revive: true, fire: true }).shot, null)
  assert.equal(body.reviving, 3)
  assert.ok(step({ fire: true }).shot)
  assert.equal(body.reviving, 0)
  W.players.get(3).x = -2.2
  step({ revive: true })
  assert.equal(body.reviving, 2)
  W.players.get(2).x = W.players.get(5).x = 2.2
  step({ revive: true })
  assert.equal(body.reviving, 0)
})

test('a guest shoots at smoothed zombies and through ones it has already killed', () => {
  const zombie = walker(1, 5, 0, { rx: 0, rz: 4, ryaw: 0 })
  const { step, body } = arrange({}, [zombie])
  assert.equal(step({ fire: true }).shot.hits.length, 0)
  body.fireCd = 0
  assert.equal(step({ yaw: 0, pitch: 0, fire: true }, true).shot.hits.length, 1)
  zombie.pdead = 1
  body.fireCd = 0
  assert.equal(step({ yaw: 0, pitch: 0, fire: true }, true).shot.hits.length, 0)
})

test('a seed repeats a fight exactly, and each slot has its own shots', () => {
  const script = i => ({ yaw: Math.sin(i / 40), pitch: 0, forward: 1, strafe: i % 90 < 45 ? 1 : -1, fire: i % 50 < 40, aim: i % 120 > 80 })
  const make = (seed, slot) => arrange({ slot }, [walker(1, 0, 4), walker(2, 3, 2)], seed)
  const play = (...fights) => {
    const logs = fights.map(() => [])
    for (let i = 0; i < 300; i++) fights.forEach((f, k) => logs[k].push(f.step(script(i)).shot))
    return logs.map((log, k) => ({ log, body: { ...fights[k].body, random: null } }))
  }
  const [alone] = play(make(731, 0))
  const [first, slot, seed] = play(make(731, 0), make(731, 1), make(732, 0))
  assert.ok(alone.log.filter(Boolean).length > 20)
  assert.deepEqual(first, alone)
  assert.notDeepEqual(slot.log, alone.log)
  assert.notDeepEqual(seed.log, alone.log)
  assert.notDeepEqual(slot.log, seed.log)
})

test('syncBody publishes a living player and leaves a dead one where the world put them', () => {
  const { p, body, step } = arrange()
  step({ yaw: 1, pitch: 0.2, forward: 1, fire: true })
  syncBody(p, body)
  assert.deepEqual([p.x, p.z, p.yaw, p.pitch, p.firing, p.reviving], [body.x, body.z, body.yaw, body.pitch, true, 0])
  Object.assign(p, { state: 'dead', x: 3, z: -4 })
  syncBody(p, body)
  assert.deepEqual([body.x, body.z], [3, -4])
})

test('a respawn puts the body at its spawn, still and loaded', () => {
  const { body, step, run } = arrange()
  run({ forward: 1, fire: true }, 0.5)
  step({ reload: true })
  refit(body, [0, 1, 0, 0, 0, 0], [4, 5])
  assert.deepEqual([body.x, body.z, body.vx, body.vz, body.reload, body.mag], [4, 5, 0, 0, 0, 44])
})
