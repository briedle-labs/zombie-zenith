import assert from 'node:assert/strict'
import test from 'node:test'
import { claimSeat } from './seat.js'

/** Tabs of one browser. Closing one gives up its locks, as leaving a page does. */
function browser() {
  const held = new Map()
  return (saved = {}) => {
    const locks = {
      async request(name, options, granted) {
        assert.equal(options.ifAvailable, true)
        if (held.has(name)) return granted(null)
        held.set(name, locks)
        return granted({ name })
      },
    }
    const storage = () => ({ getItem: key => saved[key] ?? null, setItem: (key, value) => { saved[key] = value } })
    return {
      saved,
      claim: () => claimSeat({ storage, locks, pause: 5 }),
      close() { for (const [name, owner] of held) if (owner === locks) held.delete(name) },
    }
  }
}

test('a refresh keeps the seat, even when the old page lets go late', async () => {
  const tab = browser()
  const before = tab()
  const seat = await before.claim()
  assert.match(seat, /^[0-9a-f]{12}$/)
  const after = tab(before.saved)
  setTimeout(before.close, 10)
  assert.equal(await after.claim(), seat)
})

test('a duplicated tab gets its own seat and leaves the first one alone', async () => {
  const tab = browser()
  const first = tab()
  const seat = await first.claim()
  const copy = tab({ ...first.saved })
  const other = await copy.claim()
  assert.notEqual(other, seat)
  assert.equal(copy.saved['deadair.seat'], other)
  assert.equal(first.saved['deadair.seat'], seat)
})

test('a browser without locks or storage still gets a seat', async () => {
  const refused = () => { throw new Error('storage is off') }
  assert.ok(await claimSeat({ storage: refused }))
  assert.ok(await claimSeat({ storage: refused, locks: { request: async () => { throw new DOMException('no', 'SecurityError') } } }))
})
