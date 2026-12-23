import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { askOldAddress, takeRecords } from './moved.js'

const NEW = 'https://zombie-zenith.pages.dev/', OLD = 'https://dead-air-game.pages.dev/'
const answer = /<script>(.*)<\/script>/s.exec(readFileSync(new URL('moved/index.html', import.meta.url), 'utf8'))[1]
const MOVED = { 'deadair.moved': 'true' }
const career = best => JSON.stringify({ me: { id: 'x', best } })

/** Run a page's script at `url` and return where the browser ends up. Records live in `storage`, as in localStorage. */
function visit(script, url, storage, referrer = '', now = Date.UTC(2026, 11, 24)) {
  let at = new URL(url)
  const localStorage = storage && Object.defineProperties(storage, {
    getItem: { value: key => storage[key] ?? null, configurable: true },
    setItem: { value: (key, value) => { storage[key] = value }, configurable: true },
  })
  class Clock extends Date { static now() { return now } }
  const location = { origin: at.origin, pathname: at.pathname, hash: at.hash, replace: to => { at = new URL(to) } }
  const history = { replaceState: (_, __, to) => { at = new URL(to, at) } }
  const page = { location, history, document: { referrer }, Date: Clock }
  Object.defineProperty(page, 'localStorage', { get: () => localStorage ?? assert.fail('blocked') })
  runInNewContext(script, page)
  return at.href
}
const ask = (url, here, now) => visit(`(${askOldAddress})()`, url, here, '', now)
const take = (url, here, referrer) => visit(`(${takeRecords})()`, url, here, referrer)

for (const room of ['', '#K7QX']) {
  test(`a first visit to ${room || 'the title'} brings the records over and ends at the same link`, () => {
    const there = { 'deadair.career': career(9), 'deadair.name': '"KILOY 100%"', other: 'x' }, here = {}
    const old = ask(NEW + room, here)
    assert.equal(old, OLD + room)
    const back = visit(answer, old, there)
    assert.equal(ask(back, here), back, 'asked twice')
    here['deadair.career'] = career(0)
    assert.equal(take(back, here, OLD), NEW + room)
    assert.deepEqual({ ...here }, { ...MOVED, 'deadair.career': career(9), 'deadair.name': '"KILOY 100%"' })
    assert.equal(ask(NEW + room, here), NEW + room)
  })
}

test('a new player and one with old records both reach the game from the old link', () => {
  for (const there of [{}, { 'deadair.career': career(4) }]) {
    const here = {}
    assert.equal(take(visit(answer, OLD, there), here, OLD), NEW)
    assert.deepEqual({ ...here }, { ...MOVED, ...there })
  }
})

test('the better career wins, and a second old invite changes nothing but the room', () => {
  for (const [best, kept] of [[2, 30], [40, 40]]) {
    const here = { 'deadair.career': career(best) }
    take(visit(answer, OLD, { 'deadair.career': career(30) }), here, OLD)
    assert.deepEqual({ ...here }, { ...MOVED, 'deadair.career': career(kept) })
  }
  const there = { 'deadair.career': career(0), 'deadair.music': '0' }, here = {}
  take(visit(answer, OLD, there), here, OLD)
  here['deadair.music'] = '1'
  assert.equal(take(visit(answer, OLD + '#K7QX', there), here, OLD), NEW + '#K7QX')
  assert.equal(here['deadair.music'], '1')
})

test('a link from anywhere else brings nothing, and the next visit still fetches the records', () => {
  const back = visit(answer, OLD, { 'deadair.career': career(30) })
  for (const [url, referrer] of [[back, 'https://evil.example/'], [back, ''], [NEW + '#moved=.%7B%7D', ''], [NEW + '#moved=.%7Bbad', OLD]]) {
    const here = {}
    assert.equal(ask(url, here), url)
    assert.equal(take(url, here, referrer), NEW)
    assert.deepEqual({ ...here }, {})
    here['deadair.career'] = career(0)
    assert.equal(ask(NEW, here), OLD)
    take(back, here, OLD)
    assert.equal(here['deadair.career'], career(30))
  }
})

test('an old address that cannot read its records is asked again next time, room code and all', () => {
  const here = {}, there = { 'deadair.career': career(30) }
  assert.equal(take(visit(answer, OLD + '#K7QX', null), here, OLD), NEW + '#K7QX')
  assert.deepEqual({ ...here }, {})
  assert.equal(ask(NEW, here), OLD)
  take(visit(answer, OLD, there), here, OLD)
  assert.deepEqual({ ...here }, { ...MOVED, ...there })
})

test('the game opens without asking when storage is blocked, and from February 2027 on', () => {
  assert.equal(ask(NEW, null), NEW)
  assert.equal(ask(NEW, {}, Date.UTC(2027, 1, 1) - 1), OLD)
  assert.equal(ask(NEW, {}, Date.UTC(2027, 1, 1) + 1), NEW)
})
