import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { GUN_SOUNDS } from './gun-sounds.js'
import { WEAPONS } from './rules.js'

test('every gun in the game has a recipe that can be played', () => {
  for (const { id } of WEAPONS) assert.ok(Object.hasOwn(GUN_SOUNDS, id), id)
  for (const [kind, gun] of Object.entries(GUN_SOUNDS)) {
    assert.ok(gun.gain > 0 && gun.room >= 0 && gun.far > 0, kind)
    // Silence is safe while recordings decode, but a gun made only of recordings would fire silently.
    assert.ok(gun.layers.some(l => l.n !== 'take'), kind + ' needs a synthesized layer')
    for (const l of gun.layers) {
      assert.ok(l.gain > 0, kind)
      if (l.n === 'take') assert.ok(existsSync(new URL(`./sounds/${l.name}.mp3`, import.meta.url)), l.name)
      else assert.ok(['noise', 'tone'].includes(l.n) && l.freq > 0 && l.dur > 0, kind)
    }
  }
})
