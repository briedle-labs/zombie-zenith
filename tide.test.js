import assert from 'node:assert/strict'
import test from 'node:test'
import { createCombat, newPlayer, newWorld } from './combat.js'
import { startRun } from './lab/runner.js'
import { createBody, stepBody, syncBody } from './operator.js'
import { TIDE, isPack, tide } from './parts/tide.js'
import { LEAPER, TYPES, buildQueue, createRng, riseOffset, waveRecipe } from './rules.js'
import { pack, unpack } from './wire.js'

const TICK = 1 / 60
const planned = (n, players = 1) => tide(waveRecipe(n, players), n, players)
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`)

/** A run fighting exactly these zombies. Bodies move like real players, and `drive(body, p, W, i)` holds the controls. */
function fight({ wave = 9, walkers = 0, leapers = 0, players = 1, seed = 1, drive = () => ({}) }) {
  const W = newWorld('survival')
  const events = []
  const C = createCombat(W, { emit: ev => events.push(ev), seed })
  for (let i = 0; i < players; i++) W.players.set(i + 1, newPlayer(i + 1, 'P' + i, i))
  C.begin()
  W.wave = wave
  W.phase = 'wave'
  W.rec = { ...planned(wave, players), sides: null, squad: 0, maxAlive: 40, interval: 0.6, count: walkers + leapers, leapers, brutes: 0, runners: 0 }
  W.queue = buildQueue(W.rec, createRng(seed))
  const bodies = [...W.players.values()].map(p => createBody(p, seed))
  function step() {
    for (const [i, p] of [...W.players.values()].entries()) {
      stepBody(W, bodies[i], drive(bodies[i], p, W, i), TICK)
      syncBody(p, bodies[i])
    }
    C.stepWorld(TICK)
  }
  return { W, C, events, bodies, step }
}

/** Run a ring round the middle. `way` is 1 or -1. */
function ring(me, way = 1, radius = 5) {
  const a = Math.atan2(me.z, me.x) + 0.35 * way
  return { forward: 1, sprint: true, pitch: 0, yaw: Math.atan2(me.x - Math.cos(a) * radius, me.z - Math.sin(a) * radius) }
}

const only = W => [...W.zombies.values()][0]
function until(f, done, limit = 60 * 30) {
  for (let i = 0; i < limit; i++) {
    f.step()
    if (done(f.W)) return
  }
  assert.fail('it never happened')
}

test('waves 1 to 7 stay as they are, and so does the recipe the Lab plays', () => {
  for (let n = 1; n < 8; n++) for (let players = 1; players <= 4; players++) {
    const rec = waveRecipe(n, players)
    assert.equal(tide(rec, n, players), rec)
  }
  // Every number of all fifty waves for one to four players, folded into one. Computers disagree about the last digits of a power.
  const steady = (_, v) => (typeof v === 'number' ? +v.toPrecision(9) : v)
  let sum = 0
  for (let n = 1; n <= 50; n++) for (let players = 1; players <= 4; players++) {
    for (const c of JSON.stringify(waveRecipe(n, players), steady)) sum = (Math.imul(sum, 31) + c.charCodeAt(0)) | 0
  }
  assert.equal(sum, 1135356812)
})

test('from wave 8 the horde grows faster than it used to, and every wave is harder than the last', () => {
  for (const field of ['hpMul', 'speedMul', 'dmgMul']) {
    for (let n = 8; n < 50; n++) {
      if (n < 26) assert.ok(planned(n)[field] > waveRecipe(n, 1)[field], `${field} on wave ${n}`)
      assert.ok(planned(n + 1)[field] > planned(n)[field], `${field} after wave ${n}`)
    }
  }
  near(planned(20).hpMul, 5.82, 0.01)
})

test('every fifth wave from the eighth is Leapers only, and the others bring a few', () => {
  for (const n of [8, 13, 18]) {
    const rec = planned(n)
    assert.deepEqual([rec.leapers, rec.brutes, rec.runners, rec.pay], [rec.count, 0, 0, 1])
    assert.deepEqual(new Set(buildQueue(rec, createRng(n))), new Set(['leaper']))
  }
  assert.deepEqual([planned(8).count, planned(18).count], [12, 25])
  const nine = planned(9)
  assert.deepEqual([nine.count, nine.leapers, nine.squad], [38, 2, 5])
  near(nine.pay, 0.71, 0.01)
  for (let n = 9; n <= 50; n++) for (let players = 1; players <= 4; players++) {
    const rec = planned(n, players)
    assert.equal(buildQueue(rec, createRng(n)).length, rec.count, `wave ${n} for ${players}`)
  }
})

test('waves stop getting longer at 20', () => {
  assert.equal(planned(25).count, planned(20).count)
})

/** Deal one real wave, shooting nobody, and report where everything rose. */
function risings(wave, seed) {
  const W = newWorld('survival'), squads = []
  let at = 0
  const C = createCombat(W, { seed, emit: ev => { if (ev.k === 'squad') squads.push({ ...ev, at, spots: [] }) } })
  W.players.set(1, newPlayer(1, 'A', 0))
  C.begin()
  W.wave = wave - 1
  for (let i = 0; i < 60 * 240 && (W.wave < wave || W.queue.length); i++) {
    const before = W.nextId
    at = W.time
    C.stepWorld(TICK)
    W.players.get(1).hp = 100
    for (let id = before; id < W.nextId; id++) {
      const z = W.zombies.get(id)
      if (z) squads.at(-1).spots.push([z.x, z.z])
    }
    for (const z of W.zombies.values()) if (z.st === 'walk') C.damageZombie(z.id, 1e6, false, 1)
  }
  return squads
}

test('a squad comes over one fence together, and the same seed sends the same squads', () => {
  for (const wave of [9, 10, 14]) {
    const squads = risings(wave, 7)
    assert.equal(squads.reduce((sum, s) => sum + s.spots.length, 0), planned(wave).count)
    for (const { side, spots, at } of squads) {
      const [axis, edge] = [[1, -17], [0, 17], [1, 17], [0, -17]][side]
      assert.ok(spots.every(p => p[axis] === edge), `wave ${wave} at ${at} left its fence`)
      const along = spots.map(p => p[1 - axis])
      assert.ok(Math.max(...along) - Math.min(...along) <= 7)
    }
    assert.ok(squads.slice(0, -1).every(s => s.spots.length === planned(wave).squad))
    for (let i = 1; i < squads.length; i++) assert.ok(squads[i].at - squads[i - 1].at > 1, 'time to breathe')
    if (wave !== 9) for (let i = 1; i < squads.length; i++) assert.notEqual(squads[i].side, squads[i - 1].side)
    assert.deepEqual(risings(wave, 7), squads)
  }
  assert.notDeepEqual(risings(9, 8), risings(9, 7))
})

test('running one circle for ever no longer works', () => {
  const drive = body => ring(body)
  const lasted = mix => Array.from({ length: 8 }, (_, seed) => {
    const f = fight({ ...mix, seed, drive })
    while (f.W.time < 60 && f.W.phase === 'wave') f.step()
    return f.W.time
  })
  const chased = lasted({ walkers: 20, leapers: 4 })
  assert.ok(chased.every(t => t < 60), `with Leapers: ${chased.map(Math.round)}`)
  const before = lasted({ walkers: 24 })
  assert.ok(before.filter(t => t >= 60).length > 4, `without: ${before.map(Math.round)}`)
})

test('from wave 9 a zombie runs on into its swing, so walking away no longer saves you', () => {
  const swings = wave => {
    const f = fight({ wave, drive: () => ({ forward: 1, yaw: 0 }) })
    const [p] = f.W.players.values()
    f.W.rec = planned(wave)
    // Walking north with a runner a stride behind.
    f.W.zombies.set(1, { id: 1, n: 0, type: 'runner', x: p.x, z: p.z + 1.1, hp: 100, st: 'walk', t: 0, atkCd: 0, vx: 0, vz: -6, stun: 0, yaw: Math.PI, speed: TYPES.runner.speed * f.W.rec.speedMul })
    for (let i = 0; i < 40; i++) f.step()
    return f.events.filter(e => e.k === 'hurt').length
  }
  assert.deepEqual([planned(7).lunge, planned(9).lunge], [undefined, TIDE.lunge])
  assert.deepEqual([swings(7), swings(9)], [0, 1])
})

test('however late it gets, one hit leaves a healthy player standing and the next one does not', () => {
  const f = fight({ wave: 40 }), [p] = f.W.players.values()
  f.W.rec = planned(40)
  assert.ok(TYPES.brute.dmg * f.W.rec.dmgMul > 200)
  f.W.zombies.set(1, { id: 1, n: 0, type: 'brute', x: p.x, z: p.z + 1.2, hp: 1e6, st: 'walk', t: 0, atkCd: 0, vx: 0, vz: 0, stun: 0, yaw: Math.PI, speed: 1 })
  const hp = []
  for (let i = 0; i < 400 && hp.length < 2; i++) {
    f.step()
    if (f.events.filter(e => e.k === 'hurt').length > hp.length) hp.push(Math.round(p.hp))
  }
  assert.deepEqual([hp[0], hp[1] <= 0], [10, true])
})

test('turning back after the shriek makes it miss, and carrying on does not', () => {
  const leaps = reaction => {
    let heard = Infinity, way = 1, turnAt = Infinity, landed = 0, hits = 0
    const f = fight({
      leapers: 1, seed: 3,
      drive(body, p, W) {
        if (W.time >= turnAt) {
          way = -way
          turnAt = Infinity
        }
        return ring(body, way)
      },
    })
    for (let seen = 0; landed < 30;) {
      f.step()
      f.W.players.get(1).hp = 100
      for (; seen < f.events.length; seen++) {
        const { k } = f.events[seen]
        if (k === 'shriek') turnAt = f.W.time + reaction
        else if (k === 'land') landed++
        else if (k === 'hurt') hits++
      }
    }
    return hits / landed
  }
  assert.ok(leaps(0.4) <= 0.1, `hit ${leaps(0.4)}`)
  assert.ok(leaps(Infinity) >= 0.6, `hit ${leaps(Infinity)}`)
})

test('one Leaper at a time goes for each player', () => {
  const f = fight({ leapers: 12, players: 2, drive: body => ring(body, body.id === 1 ? 1 : -1, 4 + body.id) })
  let both = 0
  for (let i = 0; i < 60 * 40; i++) {
    f.step()
    for (const p of f.W.players.values()) p.hp = 100
    const prey = [...f.W.zombies.values()].filter(z => z.st === 'coil' || z.st === 'leap').map(z => z.prey)
    assert.equal(new Set(prey).size, prey.length)
    if (prey.length === 2) both++
  }
  assert.ok(both > 60, 'each player gets their own')
})

test('a headshot or enough damage during the coil stops the leap', () => {
  const coiling = () => {
    const f = fight({ leapers: 1 })
    until(f, W => only(W)?.st === 'coil')
    return f
  }
  const shots = {
    'a headshot': [f => f.C.damageZombie(only(f.W).id, 1, true, 1), 'walk'],
    'a graze': [f => f.C.damageZombie(only(f.W).id, 5, false, 1), 'leap'],
    'two body shots': [f => [34, 34].forEach(n => f.C.damageZombie(only(f.W).id, n, false, 1)), 'walk'],
  }
  for (const [name, [shoot, next]] of Object.entries(shots)) {
    const f = coiling()
    shoot(f)
    until(f, W => only(W).st !== 'coil', 60)
    assert.equal(only(f.W).st, next, name)
  }
})

test('a Leaper in the air clears the props, ignores a shockwave, and lands even with nobody left to hit', () => {
  const f = fight({ leapers: 1, players: 2, drive: (body, p, W, i) => (i ? {} : { forward: 1, yaw: 0 }) })
  until(f, W => only(W)?.st === 'leap')
  const z = only(f.W), { tx, tz } = z
  f.C.respawn(f.W.players.get(1))
  let top = 0
  for (const p of f.W.players.values()) p.away = 5
  for (let i = 0; i < 60 && z.st === 'leap'; i++) {
    f.step()
    top = Math.max(top, riseOffset(z))
  }
  near(top, LEAPER.height, 0.02)
  assert.equal(z.st, 'land')
  near(Math.hypot(z.x - tx, z.z - tz), 0, 0.1)
})

test('clearing a Pack overclocks everyone and refills every bought gun', () => {
  const W = newWorld('survival')
  const C = createCombat(W, { seed: 2 })
  for (const id of [1, 2]) W.players.set(id, newPlayer(id, 'P' + id, id - 1))
  C.begin()
  for (const [wave, refills] of [[8, 1], [9, 1], [13, 2]]) {
    W.wave = wave - 1
    while (W.phase === 'break') C.stepWorld(TICK)
    for (const p of W.players.values()) p.oc = 0
    W.queue.length = 0
    W.zombies.clear()
    C.stepWorld(TICK)
    assert.equal(W.phase, 'break')
    assert.deepEqual([...W.players.values()].map(p => p.oc), isPack(wave) ? [12, 12] : [0, 0])
    assert.equal(W.resupply, refills)
  }
})

test('a guest sees the coil, the leap and the landing, each from its start', () => {
  const f = fight({ leapers: 1 })
  const guest = newWorld('survival')
  const started = {}
  for (let i = 0; i < 60 * 30 && !started.land; i++) {
    f.step()
    const e = only(guest)
    if (e) e.t += TICK
    if (i % 3) continue
    const was = e?.st
    unpack(guest, JSON.parse(JSON.stringify(pack(f.W))))
    const now = only(guest)
    if (now && now.st !== was) started[now.st] = now.t
  }
  assert.equal(only(guest).type, 'leaper')
  for (const st of ['coil', 'leap', 'land']) assert.ok(started[st] <= 0.06, `${st} started at ${started[st]}`)
})

test('the Lab still plays the waves its codes were saved with', () => {
  const W = newWorld('survival', { wave: 13, seed: 1 })
  const C = createCombat(W, {})
  W.players.set(1, newPlayer(1, 'A', 0))
  C.begin()
  assert.deepEqual([W.rec.leapers, W.rec.squad, W.queue.includes('leaper')], [undefined, undefined, false])
})

test('a run meets the Pack on wave 8', () => {
  const game = startRun({ seed: 1, profile: 'marksman', waves: 8 })
  const seen = new Set()
  while (!game.done && !(game.world.wave === 8 && game.world.phase === 'wave' && !game.world.queue.length)) {
    game.step()
    if (game.world.wave === 8) for (const z of game.world.zombies.values()) seen.add(z.type)
  }
  assert.deepEqual([...seen], ['leaper'])
  assert.equal(TYPES.leaper.score, 200)
})
