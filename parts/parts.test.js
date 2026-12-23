import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

// Add one sample piece to the real list, the way a builder would. Each test file has its own process.
const SAMPLE = 'data:text/javascript,' + encodeURIComponent(`
  export const spots = (W, p) => W.bell ? [{ id: 'bell', x: W.bell.x, z: W.bell.z, reach: 2, label: 'RING THE BELL' }] : []
  export const pack = W => W.bell
  export const unpack = (W, value) => { W.bell = value }
  export const create = (W, api) => ({
    begin() { W.bell = { x: 0, z: 7, rung: 0 }; W.log = [] },
    step(dt, up, using) { W.bell.rung += dt * using('bell').length },
    hit: dmg => dmg * 2,
    worth: points => points + 1,
    killed(z, p) { W.log.push([z.id, p?.id]) },
    acts: { shout(p, value) { W.log.push([p.id, value]) } },
  })
`)
registerHooks({
  load(url, context, next) {
    const loaded = next(url, context)
    return url.endsWith('/parts/index.js') ? { ...loaded, source: `${loaded.source}\nexport * as sample from ${JSON.stringify(SAMPLE)}` } : loaded
  },
})
const { createCombat, newPlayer, newWorld } = await import('../combat.js')
const { createBody, nearestSpot, stepBody, syncBody } = await import('../operator.js')
const { pack, unpack } = await import('../wire.js')

const DT = 1 / 60
function arrange(squad = 1) {
  const W = newWorld('survival')
  for (let id = 1; id <= squad; id++) W.players.set(id, newPlayer(id, 'P' + id, id - 1))
  const combat = createCombat(W, { seed: 5 })
  combat.begin()
  const [p, friend] = W.players.values()
  Object.assign(p, { x: 0, z: 8 })
  const body = createBody(p, 1)
  const hold = (seconds, input = {}) => {
    const events = []
    for (let t = 0; t < seconds; t += DT) {
      events.push(stepBody(W, body, { revive: true, ...input }, DT))
      syncBody(p, body)
      combat.stepWorld(DT)
    }
    return events
  }
  return { W, combat, p, friend, body, hold }
}

test('holding E at a spot uses it, and the gun stays quiet', () => {
  const { W, body, hold } = arrange()
  const events = hold(0.5, { fire: true })
  assert.equal(body.using, 'bell')
  assert.ok(Math.abs(W.bell.rung - 0.5) < 0.03)
  assert.ok(events.every(e => !e.shot))
  body.z = 20
  hold(0.5)
  assert.equal(body.using, '')
  assert.ok(W.bell.rung < 0.53)
})

test('a rescue comes before a spot', () => {
  const { W, friend, body, hold } = arrange(2)
  Object.assign(friend, { state: 'down', bleed: 30, x: 0.5, z: 8 })
  hold(0.2)
  assert.deepEqual([body.reviving, body.using, W.bell.rung], [friend.id, '', 0])
})

test('the host ignores a guest who claims to use something out of reach', () => {
  const { W, combat, p } = arrange()
  Object.assign(p, { z: -10, using: 'bell' })
  combat.stepWorld(DT)
  assert.equal(W.bell.rung, 0)
})

test('a guest is offered the same spot as the host', () => {
  const { W, p } = arrange()
  const guest = newWorld('survival')
  unpack(guest, JSON.parse(JSON.stringify(pack(W))))
  assert.deepEqual(nearestSpot(guest, guest.players.get(p.id)), nearestSpot(W, p))
  assert.equal(nearestSpot(W, p).label, 'RING THE BELL')
})

test('a piece changes damage and pay, and hears about every kill', () => {
  const { W, combat, p } = arrange()
  W.zombies.set(7, { id: 7, n: 0, type: 'walker', hp: 100, x: 9, z: 9 })
  combat.damageZombie(7, 50, false, p.id)
  assert.equal(W.zombies.size, 0)
  assert.equal(p.score, 10 + 101)
  assert.deepEqual(W.log, [[7, p.id]])
})

test('a request reaches the piece that answers it, and nothing else', () => {
  const { W, combat, p } = arrange()
  combat.act(p, 'shout', 'hi')
  combat.act(p, 'constructor', 1)
  combat.act(p, 'nothing', 1)
  W.phase = 'over'
  combat.act(p, 'shout', 'late')
  assert.deepEqual(W.log, [[p.id, 'hi']])
})
