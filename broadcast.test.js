import test from 'node:test'
import assert from 'node:assert/strict'
import { BEAT, BEATS, danger, isDeadAir, mood, pulseNote, rot, waltz } from './broadcast.js'
import { BREAK } from './rules.js'

const whole = wave => Array.from({ length: BEATS }, (_, beat) => waltz(beat, wave, () => 0.99).map(n => ({ ...n, beat: beat + n.at }))).flat()

test('the waltz fills the break exactly and ends before the wave lands', () => {
  assert.ok(Math.abs(BEATS * BEAT - BREAK) < 1e-9)
  const tune = whole(1)
  assert.equal(tune.filter(n => n.part === 'melody').length, 11)
  assert.equal(tune.filter(n => n.part === 'bass').length, 4)
  assert.equal(tune.filter(n => n.part === 'chord').length, 24)
  assert.ok(Math.max(...tune.filter(n => n.part !== 'bass').map(n => n.beat + n.len)) <= BEATS)
})

test('the tape sinks, wobbles and drops notes as the night goes on', () => {
  for (const [early, late] of [[4, 5], [9, 10], [14, 15], [19, 20]]) {
    assert.ok(rot(late).shift < rot(early).shift && rot(late).wow > rot(early).wow && rot(late).gaps > rot(early).gaps)
  }
  assert.equal(whole(20)[0].midi, whole(1)[0].midi - 4)
  assert.deepEqual(waltz(0, 20, () => 0), [])
  assert.ok(whole(24).some(n => n.part === 'melody'))
  assert.ok(whole(25).length && !whole(25).some(n => n.part === 'melody'))
})

test('the station goes dark only in the last seconds before every fifth wave', () => {
  const lights = (wave, timer) => mood({ phase: 'break', wave, timer })
  assert.deepEqual([4, 9, 14].map(w => lights(w, 1).power), [0, 0, 0])
  assert.deepEqual([3, 5, 8].map(w => lights(w, 1).power), [1, 1, 1])
  assert.equal(lights(4, 5).power, 1)
  assert.ok(lights(4, 2.7).power > 0 && lights(4, 2.7).power < 1)
  assert.equal(mood({ phase: 'break', wave: 4, timer: 1, lab: {} }).power, 1)
  assert.equal(isDeadAir(0), false)
})

test('power returns red, then warms', () => {
  const lights = since => mood({ phase: 'wave', wave: 5 }, since)
  assert.equal(lights(0).power, 0)
  assert.ok(lights(0.3).power === 1 && lights(0.3).alarm > 0.9)
  assert.ok(lights(4).alarm < 0.5)
  assert.equal(lights(7).alarm, 0)
  // Someone who joins mid-wave didn't see it begin.
  assert.equal(mood({ phase: 'wave', wave: 5 }).alarm, 0)
  assert.equal(mood({ phase: 'wave', wave: 6 }, 0).power, 1)
})

test('danger rises with the horde, its closeness and the wave', () => {
  const calm = { alive: 2, most: 20, nearest: 15, wave: 3 }
  assert.ok(danger({ ...calm, alive: 20 }) > danger(calm))
  assert.ok(danger({ ...calm, nearest: 3 }) > danger(calm))
  assert.ok(danger({ ...calm, wave: 12 }) > danger(calm))
  assert.equal(danger({ alive: 40, most: 20, nearest: 1, wave: 30 }), 1)
  assert.equal(pulseNote(9), pulseNote(1))
})
