import test from 'node:test'
import assert from 'node:assert/strict'
import { drops, lockers, mast, pack } from './feature-sounds.js'
import { DROPS } from './parts/drops.js'

/** A kit that only writes down what it was asked to play. */
function workshop(recordings) {
  const log = [], param = { setTargetAtTime() {} }, node = { gain: param, frequency: param, connect() {} }
  const note = name => (...args) => { log.push([name, ...args.slice(1)]); return name === 'take' ? recordings : node }
  const kit = new Proxy({ now: () => 1, rnd: (a, b) => (a + b) / 2, driven: () => node, bus: () => node, station: (...a) => { log.push(['station', ...a]); return node } }, { get: (own, name) => own[name] ?? note(name) })
  return { kit, log }
}
const place = [0.2, 0.7, 5, 0.9]

test('every drop has its own sound, and all of them come over the station', () => {
  const heard = Object.keys(DROPS).map(kind => {
    const { kit, log } = workshop(true)
    drops['drop-' + kind](kit)
    assert.equal(log[0][0], 'station', kind)
    return JSON.stringify(log)
  })
  assert.equal(new Set(heard).size, heard.length)
})

test('nothing is silent while the recordings decode', () => {
  const calls = { ...lockers, ...mast }
  const args = { gunSwap: [1], pump: [0.65], shell: [0.35], locker: [place], mastHum: [place, 2], mastClunk: [place] }
  for (const [name, more] of Object.entries(args)) {
    const { kit, log } = workshop(false)
    calls[name](kit, ...more)
    assert.ok(log.some(([k]) => k === 'tone' || k === 'noise'), name)
  }
  const { kit, log } = workshop(false)
  pack.packSquad(kit, place)
  assert.ok(log.some(([k]) => k === 'tone'))
})

test('the pump is home before the next shot, however fast the gun is', () => {
  for (const gap of [0.65, 0.4, 0.27]) {
    const { kit, log } = workshop(true)
    lockers.pump(kit, gap)
    assert.ok(Math.max(...log.filter(l => l[0] === 'take').map(l => l[1])) < 1 + gap * 0.9)
  }
})
