import test from 'node:test'
import assert from 'node:assert/strict'
import { isDeadAir, mood } from './broadcast.js'

test('the station goes dark only in the last seconds before every fifth wave', () => {
  const lights = (wave, timer) => mood({ phase: 'break', wave, timer })
  assert.deepEqual([4, 9, 14].map(w => lights(w, 1).power), [0, 0, 0])
  assert.deepEqual([3, 5, 8].map(w => lights(w, 1).power), [1, 1, 1])
  assert.equal(lights(4, 5).power, 1)
  assert.ok(lights(4, 2.7).power > 0 && lights(4, 2.7).power < 1)
  assert.equal(mood({ phase: 'break', wave: 4, timer: 1, lab: {} }).power, 1)
  assert.equal(isDeadAir(0), false)
})
