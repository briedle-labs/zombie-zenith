import test from 'node:test'
import assert from 'node:assert/strict'
import { bruteSteps, distress, nextGroan, nextWarning, place } from './ears.js'

const me = { id: 'me', x: 0, z: 0, yaw: 0 }
const zombie = (id, rx, rz, more) => ({ id, type: 'walker', rx, rz, st: 'walk', pdead: 0, ...more })

test('ahead, behind, left and right all sound different', () => {
  const [ahead, behind, right, left] = [[0, -5], [0, 5], [5, 0], [-5, 0]].map(([x, z]) => place(x, z, 0))
  assert.ok(ahead[3] > 0.99 && behind[3] < -0.99)
  assert.ok(right[0] > 0.7 && left[0] < -0.7)
  assert.equal(ahead[2], 5)
  // Turn to face it and what was behind is ahead.
  assert.ok(place(0, 5, Math.PI)[3] > 0.99)
})

test('nearer is louder', () => {
  assert.ok(place(0, -2, 0)[1] > place(0, -10, 0)[1])
})

test('warns about the unseen zombie that arrives first', () => {
  const horde = [zombie(1, 0, -1.5), zombie(2, 0, 4), zombie(3, 3, 1), zombie(4, 0, 30)]
  assert.equal(nextWarning(horde, me, new Map(), 10).id, 3)
  // A runner covers more ground.
  horde.push(zombie(5, -1, 5, { type: 'runner' }))
  assert.equal(nextWarning(horde, me, new Map(), 10).id, 5)
})

test('stays quiet about zombies that are visible, just heard, rising or dead', () => {
  const behind = more => [zombie(1, 0, 2, more)]
  assert.equal(nextWarning(behind(), me, new Map(), 10).id, 1)
  assert.equal(nextWarning([zombie(1, 0, -2)], me, new Map(), 10), null)
  assert.equal(nextWarning(behind(), me, new Map([[1, 9]]), 10), null)
  assert.equal(nextWarning(behind(), me, new Map([[1, 8]]), 10).id, 1)
  assert.equal(nextWarning(behind({ st: 'rise' }), me, new Map(), 10), null)
  assert.equal(nextWarning(behind({ pdead: 5 }), me, new Map(), 10), null)
})

test('later waves are warned about from further away', () => {
  const horde = [zombie(1, 0, 4.9)]
  assert.equal(nextWarning(horde, me, new Map(), 10), null)
  assert.equal(nextWarning(horde, me, new Map(), 10, 1.3).id, 1)
})

test('near zombies groan most, and dead ones never', () => {
  const horde = [zombie(1, 0, 20), zombie(2, 0, 2), zombie(3, 0, 1, { pdead: 5 })]
  const near = Array.from({ length: 100 }, (_, i) => nextGroan(horde, me, i / 100)).filter(z => z.id === 2)
  assert.ok(near.length > 90 && near.length < 100)
  assert.equal(nextGroan([], me, 0.5), null)
})

test('a brute steps once per stride, wherever it walks', () => {
  const tracks = new Map(), brute = zombie(1, 0, 0, { type: 'brute' })
  let steps = 0
  for (let i = 0; i <= 100; i++) {
    brute.rx = i * 0.1
    steps += bruteSteps([brute, zombie(2, i, 0)], tracks).length
  }
  assert.equal(steps, 9)
  bruteSteps([], tracks)
  assert.equal(tracks.size, 0)
})

test('a fallen friend beeps faster as time runs out, until someone reaches them', () => {
  const friend = (id, rx, more) => ({ id, rx, rz: 0, state: 'down', bleed: 28, revive: 0, ...more })
  assert.equal(distress([friend('me', 0), friend('a', 3, { state: 'up' })], me), null)
  assert.equal(distress([friend('a', 9), friend('b', 3)], me).friend.id, 'b')
  assert.equal(distress([friend('a', 9)], me).gap, 1.5)
  assert.ok(distress([friend('a', 9, { bleed: 5 })], me).gap < 0.8)
  assert.equal(distress([friend('a', 9)], me).helped, false)
  assert.equal(distress([friend('a', 9, { revive: 0.2 })], me).helped, true)
})
