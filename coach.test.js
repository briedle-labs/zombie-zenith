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

test('someone who is hurt and crowded is told how to get out before anything else', () => {
  const { ask } = opened([])
  assert.match(ask({ hp: 40, nearest: 2 }), /Shift/)
  assert.doesNotMatch(ask({ hp: 40, nearest: 2, up: false }), /Shift/)
  assert.match(ask({ hp: 40, nearest: 2, busy: true }), /Shift/, 'a reload prompt does not hide it')
  ask({ sprinting: true })
  assert.doesNotMatch(ask({ hp: 40, nearest: 2 }), /Shift/)
})

test('lessons learned on this browser never come back, and bad saved data starts afresh', () => {
  assert.equal(opened(['move', 'fire', 'head', 'spend', 'sprint', 'ring']).ask({ hp: 9, nearest: 1, outsideRing: true }), '')
  assert.match(opened('nonsense').ask({}), /W A S D/)
})

test('the shop line waits for money and stays until the second purchase', () => {
  const { ask } = opened(['move', 'fire', 'head'])
  assert.equal(ask({ resting: true }), '')
  assert.match(ask({ resting: true, cash: 1030, affordable: 3 }), /\$1,030/)
  assert.equal(ask({ cash: 1030, affordable: 3 }), '', 'a fight is no time to shop')
  assert.match(ask({ resting: true, cash: 900, affordable: 1, buys: 1 }), /\$900/)
  assert.equal(ask({ resting: true, cash: 900, affordable: 1, buys: 2 }), '')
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
