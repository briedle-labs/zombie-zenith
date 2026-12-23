import test from 'node:test'
import assert from 'node:assert/strict'
import { Hearing } from './hearing.js'

/** Stands in for sound.js and writes down what was asked for. */
function listen() {
  const log = []
  const note = name => (...args) => { log.push([name, ...args]) }
  const sound = new Proxy({ sfxPlay: new Proxy({}, { get: (_, name) => note(name) }) }, { get: (own, name) => own[name] ?? note(name) })
  const hearing = new Hearing(sound)
  const count = name => log.filter(l => l[0] === name).length
  return { log, hearing, count }
}
const person = (id, more) => ({ id, rx: 0, rz: 0, state: 'up', hp: 100, bleed: 0, revive: 0, ...more })
// Only what a guest gets in a snapshot. A zombie there has no speed.
const zombie = (id, rx, rz, more) => ({ id, type: 'walker', rx, rz, st: 'walk', pdead: 0, ...more })
const guest = more => ({ phase: 'wave', wave: 3, timer: 0, lab: null, zombies: new Map(), players: new Map([['me', person('me')]]), ...more })
const ear = { x: 0, z: 0, yaw: 0 }

/** Run the world for a while. Guests see the timer move only 20 times a second. */
function run(hearing, W, seconds) {
  let left = W.timer
  for (let i = 1; i <= seconds * 60; i++) {
    left -= 1 / 60
    if (i % 3 === 0) W.timer = left
    hearing.update(1 / 60, W, ear, W.players.get('me'))
  }
}

test('a guest hears the whole waltz, each note once, then the set powers down', () => {
  const { hearing, log, count } = listen()
  run(hearing, guest({ phase: 'break', wave: 1, timer: 10 }), 9.9)
  assert.equal(count('radioNote'), 39)
  assert.deepEqual(log.filter(l => l[0] === 'radioOn' || l[0] === 'radioOff').map(l => l[0]), ['radioOn', 'radioOff'])
})

test('before every fifth wave the music, wind and lights go, and come back with it', () => {
  const { hearing, log, count } = listen()
  const W = guest({ phase: 'break', wave: 4, timer: 10 })
  run(hearing, W, 6.5)
  assert.equal(hearing.mood.power, 1)
  run(hearing, W, 2)
  assert.deepEqual(log.filter(l => l[0] === 'radioOff'), [['radioOff', true]])
  assert.equal(hearing.mood.power, 0)
  Object.assign(W, { phase: 'wave', wave: 5 })
  run(hearing, W, 0.5)
  assert.ok(count('windBack') && hearing.mood.power === 1 && hearing.mood.alarm > 0.8)
})

test('something about to reach your back is heard first', () => {
  const { hearing, log } = listen()
  run(hearing, guest({ zombies: new Map([[1, zombie(1, 0, 3)], [2, zombie(2, 0, -3)]]) }), 0.1)
  const [[, at, type, id]] = log.filter(l => l[0] === 'behind')
  assert.deepEqual([type, id], ['walker', 1])
  assert.ok(at[3] < -0.9)
})

test('a whole horde at your back is a jolt now and then, not a wall of breath', () => {
  const { hearing, count } = listen()
  const horde = Array.from({ length: 14 }, (_, i) => zombie(i, i % 5 - 2, 2 + i % 3))
  run(hearing, guest({ zombies: new Map(horde.map(z => [z.id, z])) }), 10)
  assert.ok(count('behind') >= 3 && count('behind') <= 5, count('behind') + ' breaths')
  // The rest of them still growl, but only as often as you can tell them apart.
  assert.ok(count('groan') > 5 && count('groan') < 25, count('groan') + ' groans')
})

test('a killed zombie chokes once, even after the world forgets it', () => {
  const { hearing, count } = listen()
  const W = guest({ zombies: new Map([[1, zombie(1, 0, -5)]]) })
  run(hearing, W, 0.1)
  W.zombies.clear()
  hearing.die(1, ear)
  hearing.die(1, ear)
  assert.equal(count('choke'), 1)
})

test('a fallen friend beeps until someone kneels beside them', () => {
  const { hearing, count, log } = listen()
  const friend = person('b', { rx: 6, state: 'down', hp: 0, bleed: 28 })
  const W = guest()
  W.players.set('b', friend)
  run(hearing, W, 4)
  assert.equal(count('mateBeacon'), 2)
  friend.revive = 0.5
  run(hearing, W, 2)
  assert.equal(count('mateBeacon'), 2)
  assert.deepEqual(log.filter(l => l[0] === 'setRescue').at(-1), ['setRescue', 0.5])
})

test('the heart starts under 50 health and quickens', () => {
  const beats = hp => {
    const { hearing, count } = listen()
    const W = guest()
    W.players.get('me').hp = hp
    run(hearing, W, 10)
    return count('heartbeat')
  }
  assert.equal(beats(60), 0)
  assert.ok(beats(45) > 8 && beats(10) > beats(45) + 5)
})

test('the Lab has no music or dead air', () => {
  const { hearing, count } = listen()
  run(hearing, guest({ lab: {}, phase: 'break', wave: 4, timer: 1.1 }), 1)
  assert.equal(count('radioNote') + count('radioOn') + count('radioOff'), 0)
  assert.equal(hearing.mood.power, 1)
})

test('the break before the first wave has music too', () => {
  const { hearing, count } = listen()
  run(hearing, guest({ phase: 'break', wave: 0, timer: 10 }), 9.9)
  assert.equal(count('radioNote'), 39)
  // And three pips to say it is about to start.
  assert.equal(count('onAir'), 3)
})
