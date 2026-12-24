import assert from 'node:assert/strict'
import test from 'node:test'
import { createCombat, newPlayer, newWorld } from './combat.js'
import { setup } from './lab.js'
import { makeAgent } from './lab/agents.js'
import { nearestSpot } from './operator.js'
import { price, waveRecipe } from './rules.js'
import { pack, unpack } from './wire.js'

const DT = 1 / 60
const SIGN = { x: 5.9, z: -16.6 }

/** A fight in the break after wave 5, with everyone under the sign. */
function arrange({ squad = 1, mode = 'survival', cash = 0, wave = 5, lab = null } = {}) {
  const W = newWorld(mode, lab)
  const events = []
  for (let id = 1; id <= squad; id++) W.players.set(id, newPlayer(id, 'P' + id, id - 1))
  const combat = createCombat(W, { seed: 5, emit: e => events.push(e) })
  combat.begin()
  Object.assign(W, { phase: 'break', wave, timer: 99, rec: waveRecipe(wave, squad) })
  for (const p of W.players.values()) Object.assign(p, SIGN, { cash })
  const [p] = W.players.values()
  const hold = (seconds, who = [p]) => {
    for (const q of W.players.values()) q.using = who.includes(q) ? 'mast' : ''
    for (let t = 0; t < seconds - DT / 2; t += DT) combat.stepWorld(DT)
  }
  const zombie = (hp = 1000, type = 'walker') => {
    const z = { id: 7, n: 0, type, hp, x: 0, z: 0 }
    W.zombies.set(z.id, z)
    return z
  }
  return { W, combat, p, events, hold, zombie }
}
const send = W => JSON.parse(JSON.stringify(pack(W)))

test('each Second Wind bought in a run costs $1,000 more, and a new run starts over', () => {
  const { W, combat, p } = arrange()
  for (const cost of [1500, 2500, 3500]) {
    assert.equal(price(p, 5), cost)
    p.cash = cost
    combat.buyUpgrade(p, 5)
    assert.deepEqual([p.cash, p.up[5]], [0, 1])
    Object.assign(p, { up: [0, 0, 0, 0, 0, 0], windBought: false })
  }
  assert.equal(price(p, 5), 4500)
  combat.begin()
  assert.equal(price(W.players.get(p.id), 5), 1500)
})

test('two seconds under the tower buys a pass, and the next one costs $5,000 more', () => {
  const { W, p, events, hold } = arrange({ cash: 20000 })
  assert.equal(nearestSpot(W, p).label, 'AMPLIFY I · $7,500')
  hold(1.9)
  assert.deepEqual([p.amp, p.cash], [0, 20000])
  hold(0.2)
  assert.deepEqual([p.amp, p.cash], [1, 12500])
  assert.equal(nearestSpot(W, p).label, 'AMPLIFY II · $12,500')
  hold(2)
  assert.deepEqual([p.amp, p.cash], [2, 0])
  assert.deepEqual(events.filter(e => e.k === 'amp').map(e => [e.p, e.name, e.lvl]), [[1, 'P1', 1], [1, 'P1', 2]])
  assert.equal(nearestSpot(W, p).label, 'AMPLIFY III · NEED $17,500')
})

test('letting go drains the hold at half speed', () => {
  const { W, p, hold } = arrange({ cash: 7500 })
  const bar = () => nearestSpot(W, p).bar
  hold(1)
  assert.ok(Math.abs(bar() - 0.5) < 0.02)
  hold(1, [])
  assert.ok(Math.abs(bar() - 0.25) < 0.02)
  hold(1.6)
  assert.equal(p.amp, 1)
})

test('the Mast refuses a player who is 3 m away or $1 short', () => {
  for (const change of [{ x: SIGN.x - 3 }, { cash: 7499 }]) {
    const { W, p, hold } = arrange({ cash: 7500 })
    Object.assign(p, change)
    const { cash } = p
    hold(3)
    assert.deepEqual([p.amp, p.cash, pack(W).x.mast], [0, cash, undefined])
  }
})

test('the Mast opens in the break after wave 5, stays open, and never opens in the Lab', () => {
  const { W, p } = arrange({ wave: 5 })
  W.phase = 'wave'
  assert.equal(nearestSpot(W, p), null)
  const offered = [4, 5, 6].map(wave => {
    const at = arrange({ wave })
    return nearestSpot(at.W, at.p)?.id
  })
  assert.deepEqual(offered, [undefined, 'mast', 'mast'])
  const lab = arrange({ wave: 9, cash: 9000, lab: setup({ wave: 9 }) })
  lab.hold(3)
  assert.deepEqual([nearestSpot(lab.W, lab.p), lab.p.amp], [null, 0])
})

test('the Uplink ring doubles score and leaves cash alone', () => {
  const { W, combat, p, zombie } = arrange({ mode: 'uplink' })
  Object.assign(p, { x: W.zone.x, z: W.zone.z })
  combat.damageZombie(zombie(1).id, 34, false, p.id)
  assert.deepEqual([p.score, p.cash], [10 + 200, 10 + 100])
})

test('a guest sees the same prices, label and bar as the host, and pays from the host’s count', () => {
  const { W, hold } = arrange({ squad: 2, cash: 13000 })
  const bravo = W.players.get(2)
  Object.assign(bravo, { winds: 2, amp: 1 })
  hold(1, [bravo])
  const guest = newWorld('survival')
  unpack(guest, send(W))
  const seen = guest.players.get(2)
  assert.deepEqual([seen.winds, seen.amp, price(seen, 5)], [2, 1, 3500])
  assert.deepEqual(nearestSpot(guest, seen), nearestSpot(W, bravo))
  assert.ok(Math.abs(nearestSpot(guest, seen).bar - 0.5) < 0.02)
  hold(1.1, [bravo])
  assert.deepEqual([bravo.amp, bravo.cash, W.players.get(1).cash], [2, 500, 13000])
  unpack(guest, send(W))
  assert.deepEqual([guest.players.get(2).amp, nearestSpot(guest, guest.players.get(2)).bar], [2, 0])
})

test('a bot does not spend more than half its cash on a Second Wind', () => {
  const view = (cash, winds) => ({
    time: 0, tick: 0, phase: 'break', wave: 3, left: 0, allies: [], enemies: [], crates: [], errands: [], zone: null,
    me: { id: 1, slot: 0, x: 0, z: 8, yaw: 0, pitch: 0, eye: 1.6, hp: 100, state: 'up', up: [0, 0, 0, 0, 0, 0], windBought: false, winds, cash, oc: 0, mag: 32, reload: 0, kick: 0, ads: 0 },
  })
  const buys = (cash, winds) => makeAgent('cautious', 1, 0)(view(cash, winds)).buy
  assert.deepEqual([buys(3000, 0), buys(3000, 1), buys(2900, 0)], [5, 3, 3])
})
