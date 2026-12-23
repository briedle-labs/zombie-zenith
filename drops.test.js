import assert from 'node:assert/strict'
import test from 'node:test'
import { createCombat, newPlayer, newWorld } from './combat.js'
import { createBody, stepBody } from './operator.js'
import { OVERCLOCK, gunStats, r2 } from './rules.js'
import * as PARTS from './parts/index.js'
import { pack, unpack } from './wire.js'

const DT = 1 / 60
const FAR = { x: 14, z: 14 }

/** A run at the start of a wave, with nobody arriving on their own. */
function arrange({ seed = 7, squad = 1, mode = 'survival', wave = 3 } = {}) {
  const W = newWorld(mode), events = []
  for (let id = 1; id <= squad; id++) W.players.set(id, newPlayer(id, 'P' + id, id - 1))
  const combat = createCombat(W, { seed, emit: ev => events.push(ev) })
  combat.begin()
  const next = n => {
    Object.assign(W, { phase: 'break', timer: 0, wave: n - 1 })
    W.zombies.clear()
    combat.stepWorld(DT)
    W.spawnT = Infinity
  }
  const run = seconds => { for (let i = 0; i < Math.round(seconds / DT); i++) combat.stepWorld(DT) }
  const put = (n, type = 'walker', at = {}) => {
    const z = { id: 1000 * W.wave + n, n, type, hp: 100, x: 0, z: 0, rx: 0, rz: 0, yaw: 0, st: 'rise', t: -1e9, atkCd: 9, vx: 0, vz: 0, stun: 0, speed: 0, ...at }
    W.zombies.set(z.id, z)
    return z
  }
  const kill = (n, at) => combat.damageZombie(put(n, 'walker', at).id, 100, false, 1)
  const team = [...W.players.values()]
  for (const p of team) Object.assign(p, FAR)
  next(wave)
  events.length = 0
  return { W, combat, events, team, next, run, put, kill }
}

/** Leave a drop of this kind at the taker's feet and let them have it. */
function take(fight, kind, p = fight.team[0]) {
  fight.W.drops.set(-1, { id: -1, x: p.x, z: p.z, kind, t: 22 })
  fight.combat.stepWorld(DT)
}

/** Play waves with a kill every `gap` seconds, and list every drop as [wave, kill, kind, when]. */
function harvest(seed, { from = 1, to = 12, gap = 0.5 } = {}) {
  const fight = arrange({ seed, wave: from })
  const { W, run, kill, next } = fight
  const found = []
  for (let n = from; n <= to; n++) {
    if (n > from) next(n)
    const total = W.rec.count
    for (let i = 0; i < total; i++) {
      const before = new Set(W.drops.keys())
      kill(i, { x: (i % 12) - 6 })
      for (const d of W.drops.values()) if (!before.has(d.id)) found.push([n, i, d.kind, W.time])
      run(gap)
    }
  }
  return found
}

test('the same seed leaves the same drops at the same kills', () => {
  const first = harvest(3)
  assert.ok(first.length > 5)
  assert.deepEqual(harvest(3), first)
  assert.notDeepEqual(harvest(4), first)
})

test('waves 1 and 2 drop nothing, and the fifth kill of wave 3 always leaves HOT MIC and nothing else', () => {
  for (const seed of [1, 2, 3]) {
    assert.deepEqual(harvest(seed, { to: 3 }).map(d => d.slice(0, 3)), [[3, 4, 'mic']])
  }
})

test('no wave leaves more than two, and no two come within eight seconds', () => {
  let most = 0
  for (const seed of [1, 2, 3, 4, 5]) {
    const found = harvest(seed, { to: 14, gap: 1.5 })
    for (let n = 1; n <= 14; n++) most = Math.max(most, found.filter(d => d[0] === n).length)
    found.slice(1).forEach((d, i) => assert.ok(d[3] - found[i][3] >= 8 - 1e-6))
  }
  assert.equal(most, 2)
})

test('no kind comes round again until all five have', () => {
  const kinds = harvest(9, { to: 16 }).map(d => d[2])
  assert.ok(kinds.length >= 10)
  assert.equal(new Set(kinds.slice(0, 5)).size, 5)
  assert.equal(new Set(kinds.slice(5, 10)).size, 5)
})

test('a drop lasts 22 seconds of the wave, and waits through a break', () => {
  const { W, run, kill } = arrange()
  for (let i = 0; i < 5; i++) kill(i)
  assert.equal(W.drops.size, 1)
  W.queue = ['walker']
  run(10)
  Object.assign(W, { phase: 'break', timer: 60 })
  run(30)
  assert.ok(Math.abs([...W.drops.values()][0].t - 12) < 0.05)
  W.phase = 'wave'
  run(11.9)
  assert.equal(W.drops.size, 1)
  run(0.2)
  assert.equal(W.drops.size, 0)
})

test('a new run in the same world starts clean', () => {
  const fight = arrange()
  take(fight, 'mic')
  take(fight, 'oc')
  for (let i = 0; i < 5; i++) fight.kill(i)
  fight.combat.begin()
  const { drops, live, prime, resupply } = fight.W
  assert.deepEqual([drops.size, live, prime, resupply], [0, 0, 0, 0])
})

test('HOT MIC makes any hit kill, except on a brute, for 15 seconds of the wave', () => {
  const fight = arrange({ wave: 20 })
  const { W, combat, run, put } = fight
  W.queue = ['walker']
  take(fight, 'mic')
  const walker = put(1, 'walker', { hp: 214 }), brute = put(2, 'brute', { hp: 963 })
  combat.damageZombie(walker.id, 1, false, 1)
  combat.damageZombie(brute.id, 1, false, 1)
  assert.equal(W.zombies.has(walker.id), false)
  assert.equal(brute.hp, 960)
  W.phase = 'break'
  W.timer = 60
  run(20)
  W.phase = 'wave'
  run(14.8)
  assert.ok(W.live > 0)
  run(0.3)
  const late = put(3, 'walker', { hp: 214 })
  combat.damageZombie(late.id, 1, false, 1)
  assert.equal(late.hp, 213)
})

test('PRIME TIME doubles the cash of a kill and leaves its score alone', () => {
  const fight = arrange()
  const [p] = fight.team
  const paid = n => {
    const { cash, score } = p
    fight.kill(n)
    return [p.cash - cash, p.score - score]
  }
  assert.deepEqual(paid(1), [110, 110])
  take(fight, 'prime')
  assert.deepEqual(paid(2), [210, 110])
})

test('CLEAR THE AIR kills everything but the brutes in one message, and nobody is credited', () => {
  const fight = arrange({ squad: 2, wave: 10 })
  const { W, events, put, team } = fight
  for (let i = 0; i < 10; i++) put(i, i % 2 ? 'walker' : 'runner')
  const brute = put(10, 'brute', { hp: Math.round(450 * W.rec.hpMul) })
  const full = brute.hp
  const cash = team.map(p => p.cash)
  take(fight, 'air')
  assert.deepEqual([...W.zombies.keys()], [brute.id])
  assert.ok(Math.abs(brute.hp - full * 0.4) < 1e-6)
  assert.deepEqual(events.map(ev => [ev.k, ev.ids?.length, ev.cash]), [['drop', 10, 400]])
  assert.deepEqual(team.map((p, i) => [p.kills, p.cash - cash[i]]), [[0, 400], [0, 400]])
  assert.equal(W.drops.size, 0)
})

test('ROLL CALL brings the downed and the bled out to the taker, and heals everyone', () => {
  const fight = arrange({ squad: 4 })
  const { events, team } = fight
  const [first, taker, down, out] = team
  Object.assign(first, { x: -12, z: 14, hp: 20 })
  Object.assign(taker, { hp: 30 })
  Object.assign(down, { x: -10, z: -14, hp: 0, state: 'down', bleed: 9 })
  Object.assign(out, { x: -10, z: 10, hp: 0, state: 'dead' })
  take(fight, 'call', taker)
  assert.deepEqual(team.map(p => [p.state, p.hp]), Array(4).fill(['up', 100]))
  for (const p of [down, out]) {
    assert.ok(Math.hypot(p.x - taker.x, p.z - taker.z) < 2)
    // Their own screens have to move them too.
    assert.deepEqual(events.find(ev => ev.k === 'respawn').spawns[p.id], [p.x, p.z])
  }
  assert.ok(Math.hypot(down.x - out.x, down.z - out.z) > 0.9)
})

test('OVERCLOCK charges every gun and calls for a resupply', () => {
  const fight = arrange({ squad: 3 })
  take(fight, 'oc')
  take(fight, 'oc')
  assert.equal(fight.W.resupply, 2)
  for (const p of fight.team) assert.equal(p.oc, OVERCLOCK)
})

test('OVERCLOCK fills the second gun of everyone in the squad', () => {
  const fight = arrange({ squad: 2 })
  const bodies = fight.team.map((p, i) => createBody(Object.assign(p, { gun: i + 1 }), 1))
  const step = () => bodies.forEach(body => stepBody(fight.W, body, {}, DT))
  step()
  for (const body of bodies) body.reserve = 1
  step()
  assert.deepEqual(bodies.map(b => b.reserve), [1, 1])
  take(fight, 'oc')
  step()
  assert.deepEqual(bodies.map(b => b.reserve), fight.team.map(p => gunStats(p.up, p.gun).reserve))
})

test('only someone standing can take a drop', () => {
  const fight = arrange({ squad: 2 })
  const [p, friend] = fight.team
  Object.assign(friend, { x: 0, z: 0 })
  Object.assign(p, { state: 'down', bleed: 30 })
  take(fight, 'mic', p)
  assert.equal(fight.W.drops.size, 1)
  Object.assign(friend, { x: p.x + 1.2, z: p.z })
  fight.combat.stepWorld(DT)
  assert.deepEqual([fight.W.drops.size, fight.events.at(-1).p], [0, friend.id])
})

test('a guest sees the drops, their seconds and both timers', () => {
  const fight = arrange()
  const { W, kill, run } = fight
  const guest = newWorld('survival')
  const sync = () => unpack(guest, JSON.parse(JSON.stringify(pack(W))))
  sync()
  assert.deepEqual([guest.drops.size, guest.live, guest.prime, guest.resupply], [0, 0, 0, 0])
  W.queue = ['walker']
  for (const kind of ['mic', 'prime', 'oc']) take(fight, kind)
  for (let i = 0; i < 5; i++) kill(i)
  run(1.23)
  sync()
  assert.deepEqual([...guest.drops.values()], [...W.drops.values()].map(d => ({ ...d, t: r2(d.t) })))
  assert.equal(guest.drops.size, 1)
  assert.deepEqual([guest.live, guest.prime, guest.resupply], [r2(W.live), r2(W.prime), 1])
})

test('bots run in for a close drop, and cross the yard for ROLL CALL when a friend is down', () => {
  const { W, team } = arrange({ squad: 2 })
  const [p, friend] = team
  Object.assign(p, { x: -15, z: -15 })
  const drop = (id, x, z, kind) => W.drops.set(id, { id, x, z, kind, t: 20 })
  drop(1, -5, -15, 'prime')
  drop(2, -12, -15, 'mic')
  drop(3, 15, 15, 'call')
  const goals = () => PARTS.drops.errands(W, p)
  assert.deepEqual(goals(), [{ x: -12, z: -15, hold: false, want: 1 }, { x: -5, z: -15, hold: false, want: 1 }])
  friend.state = 'down'
  assert.deepEqual(goals()[0], { x: 15, z: 15, hold: false, want: 1 })
})

test('the timed supply crate is always a medkit, and clearing a wave leaves none', () => {
  for (let seed = 1; seed < 12; seed++) {
    const { W, combat } = arrange({ seed })
    W.queue = []
    combat.stepWorld(DT)
    assert.deepEqual([W.phase, W.crates.size], ['break', 0])
    W.crateT = 0
    combat.stepWorld(DT)
    assert.deepEqual([...W.crates.values()].map(c => c.kind), ['med'])
  }
})

test('Uplink has drops too, and the Lab has none', () => {
  const { W, kill } = arrange({ mode: 'uplink' })
  for (let i = 0; i < 5; i++) kill(i)
  assert.equal(W.drops.size, 1)
  assert.deepEqual(PARTS.drops.create({ lab: {} }, {}), {})
})
