import assert from 'node:assert/strict'
import test from 'node:test'
import { createCombat, newPlayer, newWorld } from './combat.js'
import { advice, ending, headline, titles } from './debrief.js'
import { setup } from './lab.js'
import { playRun } from './lab/runner.js'
import { nextMode, votes } from './parts/again.js'
import { NO_UP, createRng } from './rules.js'
import { pack, unpack } from './wire.js'

const STEP = 1 / 60
function open(squad = 1, lab = null) {
  const W = newWorld('survival', lab)
  for (let id = 1; id <= squad; id++) W.players.set(id, newPlayer(id, 'P' + id, id - 1))
  const events = []
  const combat = createCombat(W, { seed: 5, emit: e => events.push(e) })
  combat.begin()
  return { W, combat, events, players: [...W.players.values()] }
}
/** Put a zombie in front of each named player, already swinging, and let the blows land. One hit is enough for a player who is hurt. */
function maul({ W, combat }, type, ...victims) {
  Object.assign(W, { phase: 'wave', wave: 3, spawnT: 99, rec: { count: 40, dmgMul: 50 } })
  let id = 900
  for (const p of victims) {
    Object.assign(p, { inv: 0, hp: 50 })
    W.zombies.set(id, { id: id++, type, x: p.x, z: p.z - 0.8, yaw: 0, st: 'atk', t: 0.4, atkCd: 9, vx: 0, vz: 0, stun: 0, struck: false, speed: 1, hp: 100 })
  }
  combat.stepWorld(STEP)
}
const guestOf = W => {
  const guest = newWorld('survival')
  unpack(guest, JSON.parse(JSON.stringify(pack(W))))
  return guest
}

const nobody = { kills: 0, heads: 0, rescues: 0, downs: 1, damageTaken: 0, cash: 0 }
const crew = (...rows) => rows.map((row, slot) => ({ ...nobody, id: slot + 1, slot, ...row }))
const MINIMUM = {
  GUARDIAN: p => p.rescues >= 2, UNTOUCHED: (p, wave) => p.downs === 0 && wave >= 5, DEADEYE: p => p.kills >= 20 && p.heads / p.kills >= 0.4,
  'FLOOR INSPECTOR': p => p.downs >= 3, 'CHEW TOY': p => p.damageTaken >= 300, 'DIED RICH': p => p.cash >= 2000, 'STILL ON AIR': () => true,
}

test('no two players share a title, and nobody gets one they did not earn', () => {
  const random = createRng(4)
  const upTo = n => Math.floor(random() * (n + 1))
  const seen = new Set()
  for (let i = 0; i < 400; i++) {
    const wave = 1 + upTo(12)
    const squad = crew(...Array.from({ length: 4 }, () => {
      const kills = upTo(60)
      return { kills, heads: upTo(kills), rescues: upTo(4), downs: upTo(6), damageTaken: upTo(900), cash: upTo(5000) }
    }))
    const given = titles(squad, wave).map(t => t.split(' · ')[0])
    const special = given.filter(t => t !== 'STILL ON AIR')
    assert.equal(new Set(special).size, special.length)
    given.forEach((t, slot) => assert.ok(MINIMUM[t](squad[slot], wave), `${t} went to ${JSON.stringify(squad[slot])} on wave ${wave}`))
    for (const t of given) seen.add(t)
  }
  assert.deepEqual([...seen].sort(), Object.keys(MINIMUM).sort())
})

test('titles say what earned them, go to the best and settle ties by slot', () => {
  const squad = crew({ rescues: 4, downs: 5 }, { rescues: 2, kills: 50, heads: 31 }, { downs: 5 }, { damageTaken: 1240.4, cash: 4200 })
  assert.deepEqual(titles(squad, 9), ['GUARDIAN · 4 RESCUES', 'DEADEYE · 62% HEADSHOTS', 'FLOOR INSPECTOR · DOWN 5 TIMES', 'CHEW TOY · TOOK 1,240 DAMAGE'])
  const tied = crew({ cash: 4200 }, { cash: 4200 })
  assert.deepEqual(titles(tied, 2), ['DIED RICH · $4,200 UNSPENT', 'STILL ON AIR'])
  assert.deepEqual(titles(tied.toReversed(), 2), ['STILL ON AIR', 'DIED RICH · $4,200 UNSPENT'])
})

test('the last one standing is untouched if only the end of the run got them', () => {
  assert.deepEqual(titles(crew({}, {}), 5, 2), ['STILL ON AIR', 'UNTOUCHED · UNTIL THE END'])
  assert.deepEqual(titles(crew({}, { downs: 2 }), 5, 2), ['STILL ON AIR', 'STILL ON AIR'])
  assert.deepEqual(titles(crew({}, {}), 4, 2), ['STILL ON AIR', 'STILL ON AIR'])
  assert.deepEqual(titles(crew({}), 9, 1), ['STILL ON AIR'])
})

test('bots get titles in the results of a run', () => {
  const { players } = playRun({ seed: 3, waves: 2, profile: ['rookie', 'medic'] })
  assert.equal(players.length, 2)
  for (const p of players) assert.match(p.title, /^[A-Z ]+( · .+)?$/)
})

const broke = { up: [...NO_UP], cash: 0, kills: 20, heads: 10, windBought: false }
const steady = { shots: 100, hits: 60 }
// Yaw 0 looks toward negative z.
const front = { type: 'runner', from: [0, -1], x: 0, z: 0, yaw: 0, reloading: false }

test('advice: spend the cash', () => {
  const back = { ...front, from: [0, 1] }
  assert.equal(advice(steady, { ...broke, cash: 9160 }, back), 'You died holding $9,160. Press 1–6 to spend it, even mid-wave.')
  assert.equal(advice(steady, { ...broke, cash: 399 }, front), '')
  assert.equal(advice(steady, { ...broke, cash: 9160, up: [5, 4, 4, 3, 2, 0], windBought: true }, front), '')
})

test('advice: check your back', () => {
  const at = (degrees, yaw = 0) => ({ ...front, yaw, from: [-Math.sin(yaw + (degrees * Math.PI) / 180), -Math.cos(yaw + (degrees * Math.PI) / 180)] })
  const behind = 'A runner got you from behind. Keep moving and check your back.'
  for (const yaw of [0, 2, -3]) {
    assert.equal(advice(steady, broke, at(105, yaw)), behind)
    assert.equal(advice(steady, broke, at(-105, yaw)), behind)
    assert.equal(advice(steady, broke, at(95, yaw)), '')
  }
  assert.equal(advice(steady, broke, { ...at(180), reloading: true }), behind)
})

test('advice: reload between fights', () => {
  assert.equal(advice({ shots: 100, hits: 1 }, broke, { ...front, reloading: true }), 'Caught reloading. Press R between fights.')
})

test('advice: steady your aim', () => {
  assert.equal(advice({ shots: 70, hits: 10 }, { ...broke, heads: 0 }, front), '1 shot in 7 landed. Hold right click to steady your aim.')
  assert.equal(advice({ shots: 9, hits: 0 }, broke, null), 'None of your shots landed. Hold right click to steady your aim.')
  assert.equal(advice({ shots: 100, hits: 25 }, broke, front), '')
})

test('advice: go for the head', () => {
  assert.equal(advice(steady, { ...broke, heads: 2 }, front), 'Heads take triple damage.')
  assert.equal(advice(steady, { ...broke, heads: 3 }, front), '')
})

test('advice: nothing to say', () => {
  assert.equal(advice(steady, broke, front), '')
  assert.equal(advice({ shots: 0, hits: 0 }, { ...broke, kills: 0, heads: 0 }, null), '')
})

test('the card says how close it was', () => {
  const at = (left, best, wave = 15) => headline({ wave, left, rec: { count: 100 } }, best)
  assert.deepEqual(at(15, 12), { wave: 'WAVE 15', left: '15 ZOMBIES FROM CLEARING WAVE 15', close: true, best: 'NEW BEST · WAVE 15' })
  assert.deepEqual([at(25, 17).close, at(25, 17).best], [true, '2 WAVES SHORT OF YOUR BEST'])
  assert.deepEqual([at(40, 16).close, at(40, 16).best], [false, '1 WAVE SHORT OF YOUR BEST'])
  assert.deepEqual([at(1, 15).left, at(1, 15).best], ['1 ZOMBIE FROM CLEARING WAVE 15', 'LEVEL WITH YOUR BEST · WAVE 15'])
})

test('the fight says what got each player, and what ended the run', () => {
  const fight = open(2)
  const [ann, bo] = fight.players
  maul(fight, 'brute', ann)
  assert.deepEqual(fight.events.find(e => e.k === 'down'), { k: 'down', p: 1, name: 'P1', type: 'brute' })
  assert.ok(!fight.events.some(e => e.k === 'fell'))
  fight.W.zombies.clear()
  maul(fight, 'runner', bo)
  const fell = fight.events.filter(e => e.k === 'fell')
  assert.deepEqual(fell, [{ k: 'fell', p: 2, name: 'P2', type: 'runner', from: [bo.x, bo.z - 0.8] }])
  assert.equal(fight.W.phase, 'over')
  assert.equal(ending(fell[0]), 'A RUNNER GOT P2')
})

test('asking for one more waits for the results, and a new run starts with nobody ready', () => {
  const { W, combat, players: [host, guest] } = open(2)
  for (const phase of ['break', 'wave']) {
    W.phase = phase
    combat.act(guest, 'again', true)
    assert.equal(W.again.size, 0)
  }
  W.phase = 'over'
  combat.act(guest, 'again', true)
  assert.deepEqual(votes(W), { ready: 1, of: 1, all: false })
  combat.act(guest, 'again', false)
  combat.act(guest, 'again', 'yes')
  assert.equal(W.again.size, 0)
  combat.act(guest, 'again', true)
  combat.act(host, 'again', true)
  assert.equal(votes(W).all, true)
  combat.begin()
  assert.equal(W.again.size, 0)
})

test('a friend who leaves no longer counts', () => {
  const { W, combat, players } = open(3)
  W.phase = 'over'
  for (const p of players.slice(0, 2)) combat.act(p, 'again', true)
  assert.deepEqual(votes(W), { ready: 1, of: 2, all: false })
  W.players.delete(3)
  assert.deepEqual(votes(W), { ready: 1, of: 1, all: true })
  W.players.delete(2)
  assert.deepEqual(votes(W), { ready: 0, of: 0, all: true })
  assert.deepEqual([...guestOf(W).again], [1])
})

test('only the host picks the next mode, and the finished run keeps its own', () => {
  const { W, combat, players: [host, guest] } = open(2)
  W.phase = 'over'
  combat.act(guest, 'next', 'uplink')
  combat.act(host, 'next', 'lab')
  assert.equal(nextMode(W), 'survival')
  combat.act(host, 'next', 'uplink')
  assert.deepEqual([nextMode(W), W.mode], ['uplink', 'survival'])
})

test('guests see who is ready, the next mode and the same card as the host', () => {
  const fight = open(2)
  const { W, combat, players: [host, guest] } = fight
  Object.assign(host, { state: 'dead', downs: 1 })
  maul(fight, 'walker', guest)
  combat.act(guest, 'again', true)
  combat.act(host, 'next', 'uplink')
  W.left = 7
  const copy = guestOf(W)
  assert.deepEqual([[...copy.again], nextMode(copy)], [[2], 'uplink'])
  assert.deepEqual(headline(copy, 0), headline(W, 0))
  assert.equal(headline(copy, 0).close, true)
  const card = w => titles([...w.players.values()], 5, w.fell)
  assert.deepEqual(card(copy), card(W))
  assert.ok(card(copy).includes('UNTOUCHED · UNTIL THE END'))
  combat.begin()
  unpack(copy, JSON.parse(JSON.stringify(pack(W))))
  assert.equal(copy.again.size, 0)
})

test('the opening countdown can be longer', () => {
  const { W, combat } = open()
  assert.equal(W.timer, 1.1)
  combat.begin(4)
  assert.equal(W.timer, 4)
})

test('the Lab keeps its own retry', () => {
  const { W, combat, players: [p] } = open(1, setup({ wave: 1, seed: 1 }))
  W.phase = 'over'
  combat.act(p, 'again', true)
  assert.equal(W.again, undefined)
  assert.equal(pack(W).x.again, undefined)
})
