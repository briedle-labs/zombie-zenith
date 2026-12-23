import assert from 'node:assert/strict'
import test from 'node:test'
import { FAILED, followJoin, versionNotice } from './joining.js'

/** What the friend reads after this many seconds on one step. */
function wait(follow, step, seconds) {
  let last
  for (let t = 0; t < seconds; t += 0.25) last = follow(0.25, step)
  return last
}

test('each step of a join says what is happening, and what to try when it takes too long', () => {
  const follow = followJoin('K7QX')
  assert.equal(wait(follow, 'server', 7).text, 'Tuning to K7QX…')
  assert.equal(wait(follow, 'host', 7).text, 'Calling the host…')
  assert.match(wait(follow, 'line', 1).text, /host answered/)
  assert.deepEqual(wait(follow, 'line', 10), { text: 'Still trying. Some networks take longer.', failed: false })
  assert.deepEqual(wait(follow, 'line', 2), { text: FAILED.line, failed: true })
  for (const step of ['server', 'host']) assert.deepEqual(wait(followJoin('K7QX'), step, 9), { text: FAILED[step], failed: true })
})

test('a page that froze for a long time does not give up on a host who answered meanwhile', () => {
  const follow = followJoin('K7QX')
  assert.equal(follow(30, 'host').failed, false)
  assert.equal(follow(0.25, 'line').failed, false)
})

test('a version notice names the side that must refresh, and a tab without a version counts as old', () => {
  assert.equal(versionNotice(2, 2, 'BEN'), '')
  assert.equal(versionNotice(2, 3, 'BEN'), 'Your game is older than BEN’s. Refresh the page.')
  for (const old of [undefined, 1, 'junk']) assert.match(versionNotice(2, old, ''), /^The host’s game is older than yours\. Ask them to refresh/)
})
