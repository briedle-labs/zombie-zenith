import test from 'node:test'
import assert from 'node:assert/strict'
import { createCoach } from './coach.js'

const calm = {
  up: true, hp: 100, nearest: Infinity, walked: 0, kills: 0, headshots: 0, buys: 0, cash: 0, affordable: 0,
  sprinting: false, resting: false, outsideRing: false, transmissions: 0, busy: false,
}
const opened = learned => {
  const saves = []
  const ask = createCoach(learned, ids => saves.push(ids))
  return { saves, ask: moment => ask({ ...calm, ...moment }) }
}

test('a first run teaches moving, then shooting, then headshots, one line at a time', () => {
  const { ask, saves } = opened([])
  assert.match(ask({}), /W A S D/)
  assert.match(ask({ nearest: 11 }), /W A S D/, 'a distant zombie can wait')
  assert.match(ask({ nearest: 7 }), /Left click/, 'a close one cannot')
  assert.match(ask({ nearest: 11, walked: 4 }), /Left click/)
  assert.equal(ask({ walked: 4, kills: 1 }), '')
  assert.match(ask({ walked: 9, kills: 2, nearest: 9 }), /head/)
  assert.equal(ask({ walked: 9, kills: 3, headshots: 1, nearest: 9 }), '')
  assert.deepEqual(saves.at(-1).toSorted(), ['fire', 'head', 'move'])
})

test('the shop line waits for money and stays until the second purchase', () => {
  const { ask } = opened(['move', 'fire', 'head'])
  assert.equal(ask({ resting: true }), '')
  assert.match(ask({ resting: true, cash: 1030, affordable: 3 }), /\$1,030/)
  assert.equal(ask({ cash: 1030, affordable: 3 }), '', 'a fight is no time to shop')
  assert.match(ask({ resting: true, cash: 900, affordable: 1, buys: 1 }), /\$900/)
  assert.equal(ask({ resting: true, cash: 900, affordable: 1, buys: 2 }), '')
})

test('someone who is hurt and crowded is told how to get out before anything else', () => {
  const { ask } = opened([])
  assert.match(ask({ hp: 40, nearest: 2 }), /Shift/)
  assert.doesNotMatch(ask({ hp: 40, nearest: 2, up: false }), /Shift/)
  assert.match(ask({ hp: 40, nearest: 2, busy: true }), /Shift/, 'a reload prompt does not hide it')
  ask({ sprinting: true })
  assert.doesNotMatch(ask({ hp: 40, nearest: 2 }), /Shift/)
})

test('the ring line waits outside the ring, and only an urgent line shares the screen with a prompt', () => {
  const { ask } = opened(['move', 'fire', 'head'])
  assert.match(ask({ outsideRing: true }), /orange ring/)
  assert.equal(ask({ outsideRing: true, busy: true }), '')
  assert.equal(ask({}), '')
  assert.match(ask({ outsideRing: true }), /orange ring/, 'stepping out before the first transmission brings it back')
})

test('lessons learned on this browser never come back, and bad saved data starts afresh', () => {
  assert.equal(opened(['move', 'fire', 'head', 'spend', 'sprint', 'ring']).ask({ hp: 9, nearest: 1, outsideRing: true }), '')
  assert.match(opened('nonsense').ask({}), /W A S D/)
})
