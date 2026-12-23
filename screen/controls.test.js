import assert from 'node:assert/strict'
import test from 'node:test'
import { keyTable } from './controls.js'

const piece = (code, does) => ({ keys: [{ code, cap: code, does, press() {} }] })

test('a feature adds its key to the ones every player has', () => {
  const caps = keyTable([piece('KeyF', 'mark'), {}]).map(key => key.cap)
  assert.deepEqual([caps[0], caps.at(-1)], ['WASD', 'KeyF'])
})

test('no key does two things', () => {
  assert.throws(() => keyTable([piece('KeyJ', 'dance'), piece('KeyJ', 'sing')]), /Two controls use KeyJ/)
  for (const code of ['KeyE', 'KeyR', 'KeyW', 'Digit6', 'Mouse0']) assert.throws(() => keyTable([piece(code, 'dance')]), /Two controls/)
})

test('a reserved key waits for the feature it was promised to', () => {
  assert.throws(() => keyTable([piece('KeyQ', 'mark')]), /reserved for "swap gun"/)
  keyTable([piece('KeyQ', 'swap gun'), piece('Mouse1', 'mark'), piece('KeyV', 'shove'), piece('KeyG', 'throw'), piece('Digit7', 'give cash')])
})
