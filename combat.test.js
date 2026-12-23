import test from 'node:test'
import assert from 'node:assert/strict'
import { SHELTER, newWorld, newPlayer, createCombat, departed } from './combat.js'
import { setup } from './lab.js'
import { createBody, stepBody, syncBody } from './operator.js'
import { tide } from './parts/tide.js'
import { LIMBER, P_RADIUS, SLOTS, STAGED, TYPES, Z_RADIUS, upgradeInfo, waveRecipe } from './rules.js'

const STEP = 1 / 60

function open(W, players = 1, ghosts = new Map()) {
  const events = []
  for (let id = 1; id <= players; id++) W.players.set(id, newPlayer(id, 'P' + id, id - 1))
  // The same seed every time, so no test waits on lucky zombies.
  const combat = createCombat(W, { emit: e => events.push(e), ghosts, seed: W.lab?.seed ?? 1 })
  return { W, events, ghosts, spawns: combat.begin(), ...combat }
}
const lab = (patch, players, ghosts) => open(newWorld('survival', setup(patch)), players, ghosts)

function until(fight, done, each = () => {}, seconds = 120) {
  for (let t = 0; t < seconds * 60; t++) {
    if (done()) return
    fight.stepWorld(STEP)
    each()
  }
  assert.fail(`nothing happened in ${seconds} seconds`)
}

const protect = fight => fight.W.players.forEach(p => { p.hp = 100; p.inv = 1 })
const killAll = fight => [...fight.W.zombies.keys()].forEach(id => fight.damageZombie(id, 9999, false, 1))
const clearFromCentre = fight => {
  fight.W.players.forEach(p => { p.x = p.z = 0 })
  killAll(fight)
}
const unseeded = t => t.mock.method(Math, 'random', () => { throw new Error('a Lab fight used Math.random') })

function arrivals(fight, each = () => clearFromCentre(fight)) {
  const seen = new Map()
  until(fight, () => fight.W.phase === 'over', () => {
    for (const z of fight.W.zombies.values()) {
      if (!seen.has(z.id)) seen.set(z.id, { type: z.type, x: z.x, z: z.z, speed: z.speed, at: fight.W.time })
    }
    protect(fight)
    each()
  })
  return [...seen.values()]
}

test('Survival opens on two staged targets, pays for the clear and calls wave two', () => {
  const fight = open(newWorld('survival'), 2)
  const { W, events, spawns } = fight
  const [ann, bo] = W.players.values()
  assert.deepEqual(spawns, { 1: SLOTS[0], 2: SLOTS[1] })
  assert.deepEqual([W.mode, W.lab, W.won, W.phase, W.wave], ['survival', null, false, 'break', 0])
  const seen = new Map()
  until(fight, () => events.some(e => e.k === 'clear'), () => {
    for (const z of W.zombies.values()) seen.set(z.id, [z.x, z.z])
    if (W.phase === 'wave') bo.state = 'dead'
    killAll(fight)
  })
  assert.deepEqual([...seen.values()].slice(0, 2), STAGED)
  assert.deepEqual([W.phase, W.timer, W.won, W.wave], ['break', 10, false, 1])
  assert.deepEqual([ann.clears, bo.clears, bo.state, bo.hp], [1, 1, 'up', 100])
  assert.equal(events.find(e => e.k === 'clear').bonus, 40)
  assert.ok(events.some(e => e.k === 'respawn' && e.spawns[2]))
  assert.ok([...W.crates.values()].every(c => c.kind === 'med'))
  until(fight, () => W.wave === 2)
  assert.equal(W.phase, 'wave')
})

test('a Lab fight waits at wave zero, then opens at its own wave with fresh gear and cash', () => {
  const choice = setup({ wave: 7, cash: 2400, up: [1, 0, 0, 0, 1, 0] })
  const fight = open(newWorld('survival', choice))
  const { W, events } = fight
  const p = W.players.get(1)
  assert.deepEqual([W.phase, W.wave, W.left], ['break', 0, 22])
  assert.deepEqual([p.cash, p.up], [2400, [1, 0, 0, 0, 1, 0]])
  fight.buyUpgrade(p, 4)
  assert.deepEqual([p.cash, p.up], [0, [1, 0, 0, 0, 2, 0]])
  until(fight, () => W.phase === 'wave')
  assert.deepEqual([W.wave, events.find(e => e.k === 'wave').n], [7, 7])

  const again = newWorld('survival', choice)
  again.players = W.players
  createCombat(again).begin()
  assert.deepEqual([p.cash, p.up], [2400, [1, 0, 0, 0, 1, 0]])
  assert.equal(newWorld('survival', setup({ mode: 'uplink' })).mode, 'uplink')
})

test('clearing a Lab fight stops it there, with no bonus and nobody picked up', () => {
  const fight = lab({ wave: 3, mix: [1, 0, 0] }, 2)
  const { W, events } = fight
  const [ann, bo] = W.players.values()
  until(fight, () => W.zombies.size)
  Object.assign(bo, { state: 'down', bleed: 30 })
  killAll(fight)
  fight.stepWorld(STEP)
  assert.deepEqual([W.phase, W.won, W.left], ['over', true, 0])
  assert.deepEqual([ann.cash, ann.score, ann.clears], [60, 110, 0])
  assert.deepEqual([bo.state, bo.cash, bo.clears], ['down', 50, 0])
  assert.ok(!events.some(e => e.k === 'clear' || e.k === 'respawn'))
  const { time } = W
  fight.stepWorld(STEP)
  assert.equal(W.time, time)
})

test('a wipe is a loss that counts damage and downs until the next attempt', () => {
  const fight = lab({ wave: 1, mix: [1, 0, 0] })
  const p = fight.W.players.get(1)
  until(fight, () => fight.W.phase === 'over')
  assert.deepEqual([fight.W.won, fight.W.left, p.state, p.downs, p.damageTaken], [false, 1, 'dead', 1, 100])
  fight.begin()
  assert.deepEqual([p.state, p.hp, p.downs, p.damageTaken], ['up', 100, 0, 0])
})

test('zombies walk around cover and keep up when their target moves', () => {
  const fight = lab({ wave: 1, mix: [1, 0, 0] })
  const { W, events } = fight
  const p = W.players.get(1)
  const reach = z => {
    Object.assign(p, { x: -0.6, z, hp: 100 })
    events.length = 0
    until(fight, () => events.some(e => e.k === 'hurt'), () => {}, 20)
  }
  until(fight, () => W.zombies.size)
  Object.assign([...W.zombies.values()][0], { x: -0.6, z: -14 })
  reach(-8)
  reach(-15)
})

test('Second Wind and a teammate both get a player back into a Lab fight', () => {
  const solo = lab({ wave: 1, mix: [1, 0, 0], up: [0, 0, 0, 0, 0, 1] })
  const p = solo.W.players.get(1)
  until(solo, () => solo.events.some(e => e.k === 'wind'))
  assert.deepEqual([p.state, p.hp, p.up[5], p.downs, solo.W.phase], ['up', 60, 0, 1, 'wave'])
  until(solo, () => solo.W.phase === 'over')
  assert.deepEqual([p.downs, solo.W.won], [2, false])

  const duo = lab({ mix: [0, 0, 1] }, 2)
  const [ann, bo] = duo.W.players.values()
  Object.assign(bo, { state: 'down', hp: 0, bleed: 30, x: ann.x + 1, z: ann.z })
  ann.reviving = bo.id
  until(duo, () => bo.state === 'up', () => {}, 3.1)
  assert.deepEqual([bo.hp, ann.rescues, ann.cash], [50, 1, 300])
})

test('movement, extra shots, crates and a full arena leave the seeded arrivals alone', t => {
  unseeded(t)
  const choice = { wave: 5, seed: 99, mix: [16, 6, 2], entry: 'all' }
  const quick = arrivals(lab(choice))
  const busy = lab(choice)
  let tick = 0
  const slow = arrivals(busy, () => {
    const p = busy.W.players.get(1)
    p.x = Math.sin(tick / 40) * 6
    p.z = Math.cos(tick / 25) * 6
    for (const z of busy.W.zombies.values()) busy.damageZombie(z.id, 0.01, tick % 3 === 0, 1)
    if (busy.W.time > 33 && tick % 50 === 0) killAll(busy)
    tick++
  })
  const kinds = list => list.map(({ at, ...z }) => z)
  const waits = list => list.slice(1).map((z, i) => Math.round((z.at - list[i].at) / STEP))
  assert.equal(quick.length, 24)
  assert.deepEqual(kinds(slow), kinds(quick))
  const capGap = busy.W.rec.maxAlive - 1
  const [normal, stalled] = [waits(quick), waits(slow)]
  assert.ok(stalled[capGap] > normal[capGap])
  assert.deepEqual(stalled.toSpliced(capGap, 1), normal.toSpliced(capGap, 1))
  assert.notDeepEqual(kinds(arrivals(lab({ ...choice, seed: 100 }))), kinds(quick))
})

test('standing on an entry point moves only the arrivals it blocks', () => {
  const choice = { wave: 5, seed: 4, mix: [12, 0, 0], entry: 'all' }
  const clear = arrivals(lab(choice))
  const fight = lab(choice)
  const camp = clear[3]
  const near = ({ x, z }) => Math.hypot(x - camp.x, z - camp.z) < 9
  const blocked = arrivals(fight, () => {
    killAll(fight)
    Object.assign(fight.W.players.get(1), { x: camp.x, z: camp.z })
  })
  assert.ok(clear.some(z => !near(z)))
  blocked.forEach((z, i) => {
    assert.ok(!near(z))
    if (!near(clear[i])) assert.deepEqual(z, clear[i])
    else assert.deepEqual([z.type, z.speed, z.at], [clear[i].type, clear[i].speed, clear[i].at])
  })
})

test('a chosen direction holds when the squad covers that whole edge, even on wave one', () => {
  const edges = { north: ['z', -17], east: ['x', 17], south: ['z', 17], west: ['x', -17] }
  for (const [entry, [axis, edge]] of Object.entries(edges)) {
    const fight = lab({ wave: 1, mix: [6, 0, 0], entry }, 4)
    const guard = () => fight.W.players.forEach(p => {
      p.x = p.z = p.slot * 8 - 12
      p[axis] = edge
    })
    guard()
    const list = arrivals(fight, () => { guard(); killAll(fight) })
    assert.deepEqual(list.map(z => z[axis]), Array(6).fill(edge), entry)
    assert.ok(fight.W.won)
  }
  const opening = lab({ wave: 1, mix: [3, 0, 0] })
  const [first, second] = arrivals(opening, () => killAll(opening))
  assert.deepEqual([[first.x, first.z], [second.x, second.z]], STAGED)
})

test('nothing climbs out of the ground under a player who walked up to the first zombie', () => {
  const fight = open(newWorld('survival'))
  const p = fight.W.players.get(1)
  until(fight, () => fight.W.zombies.size === 1)
  ;[p.x, p.z] = STAGED[1]
  p.inv = 9
  until(fight, () => fight.W.zombies.size === 2)
  const [first, second] = fight.W.zombies.values()
  assert.ok(first.st === 'walk')
  assert.ok(Math.hypot(second.x - p.x, second.z - p.z) >= 5)
})

test('someone who freezes on wave one has time to work out the controls, but not for ever', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const W = newWorld('survival')
    W.players.set(1, newPlayer(1, 'P1', 0))
    const { begin, stepWorld } = createCombat(W, { seed })
    begin()
    while (W.phase !== 'over' && W.time < 90) stepWorld(STEP)
    assert.equal(W.wave, 1)
    assert.ok(W.time > 20 && W.time < 60, `seed ${seed} ended after ${W.time.toFixed(1)} seconds`)
  }
})

test('zombies leave a friend alone until they click Deploy, though not for ever', () => {
  const start = () => {
    const fight = open(newWorld('survival'), 2)
    const [ann, bo] = fight.W.players.values()
    Object.assign(ann, { x: -14, z: 14 })
    bo.away = SHELTER
    fight.W.wave = 3
    return { ...fight, ann, bo }
  }
  const late = start()
  until(late, () => !late.bo.away, () => { late.ann.hp = 100 }, SHELTER + 1)
  assert.deepEqual([late.bo.hp, late.bo.damageTaken], [100, 0])
  until(late, () => late.bo.damageTaken > 0, () => { late.ann.hp = 100 }, 60)

  const prompt = start()
  until(prompt, () => prompt.W.time > 8, () => { prompt.ann.hp = 100 })
  prompt.arrive(prompt.bo)
  assert.deepEqual([prompt.bo.away, prompt.bo.inv], [0, 2.5])
  prompt.bo.inv = 1
  prompt.arrive(prompt.bo)
  assert.equal(prompt.bo.inv, 1, 'every later message says ready too, and must not keep them safe')
})

test('a friend who never clicks cannot keep a lost run going', () => {
  const fight = open(newWorld('survival'), 2)
  const [ann, bo] = fight.W.players.values()
  bo.away = SHELTER
  ann.state = 'dead'
  until(fight, () => fight.W.phase === 'over', () => {}, 240)
})

test('supply crates keep their schedule however the players move and shoot', t => {
  unseeded(t)
  const supplies = shuffle => {
    const fight = lab({ mix: [0, 0, 1], seed: 12 })
    const list = new Map()
    until(fight, () => fight.W.time > 55, () => {
      protect(fight)
      if (shuffle) {
        fight.W.players.get(1).x = Math.sin(fight.W.time)
        for (const id of fight.W.zombies.keys()) fight.damageZombie(id, 0.01, false, 1)
      }
      for (const c of fight.W.crates.values()) if (!list.has(c.id)) list.set(c.id, [c.kind, fight.W.time])
    })
    return [...list.values()]
  }
  const still = supplies(false)
  assert.ok(still.length >= 3)
  assert.deepEqual(supplies(true), still)
})

test('Uplink transmits, brings back the squad and hops to the same seeded spots', t => {
  unseeded(t)
  const hops = (players, ghosts) => {
    const fight = lab({ mode: 'uplink', mix: [0, 0, 1], seed: 8 }, players, ghosts)
    const { W } = fight
    const spots = []
    until(fight, () => W.tx === 3, () => {
      protect(fight)
      if (spots.length < W.tx) spots.push([W.zone.x, W.zone.z])
      for (const p of W.players.values()) if (p.state === 'up') Object.assign(p, { x: W.zone.x, z: W.zone.z })
      if (players > 1 && W.tx === 0) W.players.get(2).state = 'dead'
    })
    return { ...fight, spots }
  }
  const away = { player: { ...newPlayer(9, 'AWAY', 3), state: 'dead' }, redeploy: false }
  const solo = hops(1)
  const squad = hops(3, new Map([['token', away]]))
  assert.equal(new Set(solo.spots.map(String)).size, 3)
  assert.deepEqual(squad.spots, solo.spots)
  assert.ok(squad.W.time < solo.W.time)
  assert.equal(solo.W.players.get(1).score, 1500)
  assert.equal(squad.W.players.get(2).state, 'up')
  assert.equal(away.redeploy, true)
  assert.equal(squad.W.crates.size, 0)
})

test('fights stepped side by side match the same fights run alone', () => {
  const start = seed => lab({ seed, wave: 6 }, 2)
  const look = ({ W }) => [[...W.zombies.values()], [...W.players.values()], [...W.crates.values()], W.time]
  const run = (...fights) => {
    for (let i = 0; i < 900; i++) for (const fight of fights) fight.stepWorld(STEP)
    return fights.map(look)
  }
  const [a, b] = run(start(1), start(2))
  assert.deepEqual([a, b], [...run(start(1)), ...run(start(2))])
  assert.notDeepEqual(a, b)
})

test('buying Second Wind while down gets the player up at once and is still their one for the wave', () => {
  const fight = open(newWorld('survival'), 2)
  const { W, events } = fight
  const [ann, bo] = W.players.values()
  until(fight, () => W.phase === 'wave')
  Object.assign(bo, { state: 'down', hp: 0, bleed: 12, cash: 3200 })
  fight.buyUpgrade(bo, 5)
  assert.deepEqual([bo.state, bo.hp, bo.inv, bo.cash, bo.up[5], bo.windBought], ['up', 60, 2.5, 1700, 0, true])
  const told = events.filter(e => e.p === bo.id).map(({ k, lvl, sold }) => ({ k, lvl, sold }))
  assert.deepEqual(told, [{ k: 'buy', lvl: 0, sold: undefined }, { k: 'wind', lvl: undefined, sold: 1 }])
  fight.buyUpgrade(bo, 5)
  assert.deepEqual([bo.cash, bo.up[5]], [1700, 0])
  assert.equal(ann.rescues, 0)

  Object.assign(bo, { state: 'down', hp: 0, bleed: 12 })
  fight.buyUpgrade(bo, 0)
  assert.deepEqual([bo.state, bo.up[0]], ['down', 1])
})

const drop = ({ W, ghosts }, p, goodbye) => {
  W.players.delete(p.id)
  ghosts.set(p.name, departed(p, W.time, goodbye))
}

/** How long the run lasts once its last player standing goes away. */
function outlasts(goodbye) {
  const fight = open(newWorld('survival'), 2)
  const [ann, bo] = fight.W.players.values()
  until(fight, () => fight.W.zombies.size)
  Object.assign(ann, { state: 'down', hp: 0, bleed: 30 })
  drop(fight, bo, goodbye)
  const from = fight.W.time
  until(fight, () => fight.W.phase === 'over', () => {}, 13)
  return { seconds: Math.round(fight.W.time - from), told: fight.events.some(e => e.k === 'hold') }
}

test('a lost connection holds the run', () => {
  assert.deepEqual(outlasts(undefined), { seconds: 12, told: true })
})

test('a refresh says goodbye and still holds the run', () => {
  assert.deepEqual(outlasts({ t: 'leave', quit: false }), { seconds: 12, told: true })
  assert.deepEqual(outlasts({ t: 'leave' }), { seconds: 12, told: true })
})

test('pressing Leave is final, so nobody waits', () => {
  assert.deepEqual(outlasts({ t: 'leave', quit: true }), { seconds: 0, told: false })
})

test('a run waits twelve seconds for the last player standing to reconnect', () => {
  const start = () => {
    const fight = open(newWorld('survival'), 3)
    const [ann, bo, cy] = fight.W.players.values()
    until(fight, () => fight.W.zombies.size)
    Object.assign(ann, { state: 'down', hp: 0, bleed: 30 })
    Object.assign(cy, { state: 'down', hp: 0, bleed: 5 })
    drop(fight, bo)
    return { ...fight, ann, bo, cy }
  }
  const lost = start()
  const from = lost.W.time
  until(lost, () => lost.W.phase === 'over', () => {}, 13)
  assert.ok(Math.abs(lost.W.time - from - 12) < 0.05, `held for ${lost.W.time - from} seconds`)
  assert.deepEqual(lost.events.filter(e => e.k === 'hold'), [{ k: 'hold', name: 'P2' }])
  assert.ok(Math.abs(lost.ann.bleed - 18) < 0.05, 'the bleed timer keeps running')
  assert.ok(lost.events.some(e => e.k === 'bled' && e.p === lost.cy.id))

  const back = start()
  until(back, () => back.W.time > from + 9, () => {}, 13)
  back.ghosts.clear()
  back.W.players.set(back.bo.id, back.bo)
  until(back, () => back.W.time > from + 14, () => { back.bo.hp = 100 }, 13)
  assert.deepEqual([back.W.phase, back.ann.state], ['wave', 'down'])
})

test('a player who falls while a friend is reconnecting goes down, and nobody waits for a friend who had fallen', () => {
  const fight = open(newWorld('survival'), 2)
  const [ann, bo] = fight.W.players.values()
  until(fight, () => fight.W.zombies.size)
  drop(fight, bo)
  fight.ghosts.get(bo.name).left = Infinity
  until(fight, () => ann.state !== 'up', () => { ann.hp = Math.min(ann.hp, 1) })
  assert.deepEqual([ann.state, fight.W.phase], ['down', 'wave'])
  fight.events.length = 0
  bo.state = 'down'
  fight.stepWorld(STEP)
  assert.equal(fight.W.phase, 'over')
  assert.ok(!fight.events.some(e => e.k === 'hold'))
})

test('friends who come back together each get their own ground', () => {
  const fight = open(newWorld('survival'), 4)
  const { W, events } = fight
  until(fight, () => W.phase === 'wave')
  for (const id of [2, 3, 4]) W.players.get(id).state = 'dead'
  until(fight, () => W.phase === 'break', () => { protect(fight); killAll(fight) })
  const spots = [...Object.values(events.find(e => e.k === 'respawn').spawns), [W.players.get(1).x, W.players.get(1).z]]
  assert.equal(spots.length, 4)
  spots.forEach((a, i) => spots.slice(i + 1).forEach(b => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 1)))
})

test('a friend who reconnects after the clear finds Second Wind back in stock', () => {
  const fight = open(newWorld('survival'), 2)
  const { W } = fight
  const bo = W.players.get(2)
  until(fight, () => W.phase === 'wave')
  Object.assign(bo, { cash: 9000 })
  fight.buyUpgrade(bo, 5)
  bo.up = [0, 0, 0, 0, 0, 0]
  drop(fight, bo)
  until(fight, () => W.phase === 'break', () => { protect(fight); killAll(fight) })
  W.players.set(bo.id, bo)
  fight.buyUpgrade(bo, 5)
  assert.equal(bo.up[5], 1)
})

test('the armory says Second Wind gets a downed player up now', () => {
  assert.equal(upgradeInfo(5, 'down'), 'GET UP NOW')
  assert.equal(upgradeInfo(5, 'up'), 'SELF-REVIVE')
  assert.equal(upgradeInfo(0, 'down'), upgradeInfo(0, 'up'))
})

test('zombies leave a downed player alone and go for whoever is standing', () => {
  const fight = lab({ wave: 5, mix: [3, 0, 0] }, 2)
  const { W, events } = fight
  const [ann, bo] = W.players.values()
  until(fight, () => W.zombies.size === 3 && [...W.zombies.values()].every(z => z.st !== 'rise'))
  Object.assign(ann, { x: 12, z: 12 })
  Object.assign(bo, { state: 'down', hp: 0, bleed: 30, x: 0, z: 0 })
  for (const z of W.zombies.values()) Object.assign(z, { x: 0.5, z: 0.5, st: 'walk' })
  events.length = 0
  for (let t = 0; t < 120; t++) fight.stepWorld(STEP)
  assert.ok(Math.abs(bo.bleed - 28) < 0.05, `the timer lost ${30 - bo.bleed} seconds in 2`)
  assert.ok([...W.zombies.values()].every(z => Math.hypot(z.x - ann.x, z.z - ann.z) < 14))
  until(fight, () => events.some(e => e.k === 'hurt'), () => {}, 20)
  assert.ok(events.filter(e => e.k === 'hurt').every(e => e.p === ann.id))
})

test('the timer waits while a teammate is helping, so a late rescue still counts', () => {
  const fight = lab({ mix: [0, 0, 1] }, 2)
  const [ann, bo] = fight.W.players.values()
  Object.assign(bo, { state: 'down', hp: 0, bleed: 0.5, x: ann.x + 1, z: ann.z })
  ann.reviving = bo.id
  until(fight, () => bo.state !== 'down', () => {}, 3.1)
  assert.deepEqual([bo.state, ann.rescues], ['up', 1])
  Object.assign(bo, { state: 'down', hp: 0, bleed: 0.5 })
  ann.reviving = 0
  until(fight, () => bo.state !== 'down', () => {}, 1)
  assert.equal(bo.state, 'dead')
})

test('each player can buy one Second Wind per wave, and clearing the wave restocks it', () => {
  const fight = open(newWorld('survival'), 2)
  const { W } = fight
  const [ann, bo] = W.players.values()
  for (const p of [ann, bo]) p.cash = 9000
  until(fight, () => W.phase === 'wave')
  fight.buyUpgrade(ann, 5)
  assert.deepEqual([ann.up[5], ann.cash], [1, 7500])
  ann.up = [0, 0, 0, 0, 0, 0]
  fight.buyUpgrade(ann, 5)
  assert.deepEqual([ann.up[5], ann.cash], [0, 7500])
  fight.buyUpgrade(ann, 0)
  fight.buyUpgrade(bo, 5)
  assert.deepEqual([ann.up[0], bo.up[5]], [1, 1])
  until(fight, () => W.phase === 'break', () => { protect(fight); killAll(fight) })
  ann.cash = 9000
  fight.buyUpgrade(ann, 5)
  assert.deepEqual([ann.up[5], ann.cash], [1, 6500])
  fight.begin()
  ann.cash = 9000
  fight.buyUpgrade(ann, 5)
  assert.equal(ann.up[5], 1)
})

test('the dead start out walking, thin on the ground and soft, then speed up every wave', () => {
  for (const players of [1, 2, 3, 4]) {
    const waves = Array.from({ length: LIMBER }, (_, i) => waveRecipe(i + 1, players))
    const share = r => r.runners / r.count
    assert.ok(TYPES.walker.speed * waves[0].speedMul < 1.5, 'wave one is a stroll')
    assert.equal(waves[0].runners, 0)
    assert.ok(waves.slice(1, 4).every(r => r.runners > 0 && share(r) < 0.25), 'a few can run')
    for (const [i, now] of waves.entries()) {
      if (!i) continue
      assert.ok(now.speedMul > waves[i - 1].speedMul && now.dmgMul > waves[i - 1].dmgMul, `wave ${i + 1}`)
    }
  }
  const full = ({ speedMul, dmgMul, maxAlive }) => [speedMul, dmgMul, maxAlive].map(v => Number(v.toFixed(3)))
  assert.deepEqual(full(waveRecipe(LIMBER, 1)), [1.154, 1.28, 18])
  assert.deepEqual(full(waveRecipe(20, 2)), [1.3, 1.6, 36])
})

test('every wave after 25 is harder than the one before, without end', () => {
  for (const players of [1, 4]) {
    for (let n = 26; n <= 120; n++) {
      const [was, now] = [waveRecipe(n - 1, players), waveRecipe(n, players)]
      for (const key of ['hpMul', 'speedMul', 'dmgMul']) assert.ok(now[key] > was[key], `${key} stalled at wave ${n}`)
    }
  }
})

test('nothing that attacks you ends up standing inside you', () => {
  for (const type of ['walker', 'runner', 'brute']) for (const wave of [2, 8, 12, 25]) {
    const fight = open(newWorld('survival')), T = TYPES[type]
    const { W } = fight
    const [p] = W.players.values(), body = createBody(p, 1)
    Object.assign(W, { wave, phase: 'wave', rec: tide(waveRecipe(wave, 1), wave, 1), queue: [] })
    W.zombies.set(1, { id: 1, n: 0, type, x: p.x, z: p.z - 5, hp: 100, st: 'walk', t: 0, atkCd: 0, vx: 0, vz: 0, stun: 0, yaw: 0, speed: T.speed * W.rec.speedMul * 1.1 })
    let closest = Infinity
    for (let i = 0; i < 60 * 8; i++) {
      stepBody(W, body, {}, STEP)
      syncBody(p, body)
      fight.stepWorld(STEP)
      p.hp = 100
      for (const z of W.zombies.values()) closest = Math.min(closest, Math.hypot(z.x - p.x, z.z - p.z))
    }
    assert.ok(p.damageTaken > 0, `a ${type} on wave ${wave} never hit`)
    assert.ok(closest > P_RADIUS + Z_RADIUS * T.scale - 0.01, `a ${type} on wave ${wave} came within ${closest.toFixed(2)} m`)
  }
})
