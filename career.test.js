import test from 'node:test'
import assert from 'node:assert/strict'
import { Career, progress, RoomBoard, friendCard } from './career.js'

const fred = '11111111-1111-4111-8111-111111111111'
const fox = '22222222-2222-4222-8222-222222222222'
const jay = '33333333-3333-4333-8333-333333333333'
const counts = (kills, rescues = 0, clears = 0) => ({ kills, rescues, clears })

test('old best waves survive, without guessing earlier kills or awarding XP', () => {
  const career = new Career(null, 12)
  assert.equal(career.me.best, 12)
  assert.equal(career.me.kills, 0)
  assert.equal(progress(career.me).xp, 0)
  assert.equal(progress(career.me).level, 1)
  assert.equal(new Career(career.save(), 3).me.id, career.me.id)
  assert.equal(new Career(career.save(), 3).me.best, 12)
})

test('same run across replays of a snapshot, missed frames, reconnect and restart', () => {
  const book = new Career()
  assert.equal(book.advance(1, 0, counts(0)), false)
  assert.equal(book.advance(1, 1, counts(2)), true)
  assert.equal(book.advance(1, 1, counts(2)), false)
  book.advance(1, 3, counts(7, 1, 2))
  book.advance(1, 2, counts(4, 0, 1))
  book.advance(1, 3, counts(7, 1, 2))
  assert.deepEqual(book.me, { id: book.me.id, best: 3, ...counts(7, 1, 2) })
  book.advance(2, 1, counts(1))
  assert.deepEqual(new Career(book.save()).me, { id: book.me.id, best: 3, ...counts(8, 1, 2) })
})

test('a second tab picks up finished runs and local removals without replaying its own progress', () => {
  const book = new Career()
  book.advance('run', 1, counts(1))
  book.remember([{ id: fox, name: 'NORTH', best: 5, ...counts(10) }])
  const other = new Career(book.save())
  other.advance('elsewhere', 2, counts(3, 0, 1))
  other.forget(fox)
  assert.equal(book.sync(other.save()), true)
  assert.equal(book.friends.length, 0)
  assert.equal(book.advance('run', 1, counts(1)), false)
  book.advance('run', 1, counts(2))
  assert.deepEqual(book.me, { id: book.me.id, best: 2, ...counts(5, 0, 1) })
  assert.equal(book.sync(new Career().save()), false)
  assert.equal(book.me.kills, 5)
})

test('a manual rescue counts like ten kills, clears earn XP and levels do not reset', () => {
  assert.equal(progress(counts(0, 1)).xp, progress(counts(10)).xp)
  assert.deepEqual(progress(counts(4, 0, 1)), { level: 1, xp: 90, into: 90, need: 100 })
  assert.deepEqual(progress(counts(5, 0, 1)), { level: 2, xp: 100, into: 0, need: 200 })
  assert.deepEqual(progress(counts(0, 3)), { level: 3, xp: 300, into: 0, need: 300 })
})

test('renaming a friend updates one row and identical callsigns stay separate', () => {
  const book = new Career()
  book.remember([{ id: fox, name: 'OLD', best: 4, ...counts(6) }])
  book.remember([{ id: fox, name: 'NORTH', best: 5, ...counts(7) }, { id: jay, name: 'NORTH', best: 1, ...counts(0) }])
  const again = new Career(JSON.parse(JSON.stringify(book.save())))
  assert.equal(again.friends.length, 2)
  assert.equal(again.friends.find(p => p.id === fox).kills, 7)
  assert.ok(again.friends.every(p => p.name === 'NORTH'))
  assert.deepEqual(Object.keys(again.me).sort(), ['best', 'clears', 'id', 'kills', 'rescues'])
})

test('invalid storage or remote counters cannot change my progress', () => {
  const book = new Career({ me: { id: 'no', kills: -4 }, friends: 'broken', squads: {} }, 3)
  const mine = { ...book.me }
  const card = { name: 'FOX', id: fox, best: 5, ...counts(3) }
  book.remember([null, { ...card, kills: Infinity }, { ...card, id: mine.id },
    { ...card, name: '<img>' }, { ...card, kills: -1 }, { ...card, rescues: 0.5 }])
  assert.deepEqual(book.me, mine)
  assert.deepEqual(book.friends, [])
  assert.deepEqual(book.squads, [])
})

test('squad record keeps one real run per lineup and mode, never a mix of personal bests', () => {
  const book = new Career()
  const ids = [book.me.id, fox]
  book.remember([{ id: fox, name: 'NORTH', best: 5, ...counts(10) }, { id: jay, name: 'SOUTH', best: 1, ...counts(4) }])
  const run = { ids, mode: 'survival', wave: 4, seconds: 89, kills: 28, rescues: 3 }
  book.record(run)
  book.record({ ...run, ids: [fox, book.me.id], wave: 3, kills: 55, seconds: 120 })
  assert.deepEqual(book.squads, [run])
  book.record({ ...run, wave: 5, kills: 25, seconds: 61, rescues: 0 })
  book.record({ ...run, mode: 'uplink' })
  book.record({ ...run, ids: [...ids, jay] })
  const again = new Career(book.save())
  assert.equal(again.squads.length, 3)
  const top = again.squads.find(s => s.wave === 5)
  assert.deepEqual([top.kills, top.seconds, top.rescues], [25, 61, 0])
  again.forget(fox)
  assert.deepEqual(again.squads, [])
  assert.deepEqual(again.friends.map(p => p.id), [jay])
  assert.deepEqual(again.me, book.me)
})

function player(id, name, profile, sharing = true) {
  return { id, name, sharing, ...counts(0), card: { id: profile, best: 5, ...counts(12) } }
}

test('private stats need the host and at least one playing guest to opt in', () => {
  const a = player(1, 'FRED', fred)
  const b = player(2, 'FOX', fox, false)
  const c = player(3, 'JAY', jay, false)
  const world = { wave: 0, time: 0, mode: 'survival', players: new Map([[1, a], [2, b], [3, c]]) }
  const board = new RoomBoard(world)
  assert.equal(board.packet(world), null)
  world.wave = 1
  assert.equal(board.packet(world), null)
  b.sharing = true
  a.sharing = false
  assert.equal(board.packet(world), null)
  a.sharing = true
  b.card.friends = [c.card]
  b.card.squads = [{ ids: [jay] }]
  const packet = board.packet(world)
  assert.deepEqual(packet.cards.map(p => p.name), ['FRED', 'FOX'])
  assert.equal(packet.record, null)
  assert.equal(JSON.stringify(packet).includes(jay), false)
  assert.deepEqual(Object.keys(packet.cards[1]).sort(), ['best', 'clears', 'id', 'kills', 'name', 'rescues'])
  assert.equal(friendCard({ ...b.card, id: '<script>' }, 'FOX'), null)
})

test('returning to an earlier host after a different game only adds new work', () => {
  const book = new Career()
  book.advance('one', 4, counts(6, 2, 3))
  book.advance('two', 1, counts(3))
  assert.equal(book.advance('one', 4, counts(6, 2, 3)), false)
  book.advance('one', 5, counts(7, 2, 4))
  assert.deepEqual(book.me, { id: book.me.id, best: 5, ...counts(10, 2, 4) })
  assert.deepEqual(Object.keys(book.save()).sort(), ['friends', 'me', 'squads'])
})

test('a returning starter keeps the same run, a late reinforcement cannot inherit the squad record', () => {
  const a = player(1, 'FRED', fred)
  const b = player(2, 'FOX', fox)
  const c = player(3, 'JAY', jay)
  const world = { wave: 0, time: 0, mode: 'uplink', players: new Map([[1, a], [2, b]]) }
  const board = new RoomBoard(world)
  world.wave = 1
  world.time = 16.4
  a.kills = 8
  b.rescues = 1
  assert.deepEqual(board.packet(world).record, { ids: [fred, fox], mode: 'uplink', wave: 1, seconds: 16, kills: 8, rescues: 1 })
  world.players.delete(2)
  board.rosterChanged(world)
  world.players.set(2, b)
  board.rosterChanged(world)
  world.time = 20.8
  a.kills++
  assert.deepEqual(board.packet(world).record, { ids: [fred, fox], mode: 'uplink', wave: 1, seconds: 20, kills: 9, rescues: 1 })
  world.wave = 9
  world.players.set(3, c)
  board.rosterChanged(world)
  assert.equal(board.packet(world).cards.length, 3)
  assert.equal(board.packet(world).record, null)
  world.players.delete(3)
  board.rosterChanged(world)
  assert.equal(board.packet(world).record, null)
  const again = new RoomBoard(world)
  world.wave = 1
  assert.ok(again.packet(world).record)
  world.players.set(3, c)
  const trio = new RoomBoard(world)
  assert.equal(trio.packet(world).record.ids.length, 3)
  c.card.id = a.card.id
  assert.equal(trio.packet(world).record, null)
})

test('a refresh in the middle of a run is not paid twice, and junk in its place is ignored', () => {
  const before = new Career(null)
  before.advance('run', 3, { kills: 40, rescues: 1, clears: 2 })
  const after = new Career(before.save())
  after.resume(JSON.parse(JSON.stringify(before.counted())))
  after.advance('run', 3, { kills: 41, rescues: 1, clears: 2 })
  assert.deepEqual([after.me.kills, after.me.rescues, after.me.clears], [41, 1, 2])
  for (const junk of [null, 'x', [null], [['run']], [['run', { kills: -1, rescues: 0, clears: 0 }]]]) {
    const career = new Career(null)
    career.resume(junk)
    assert.equal(career.runs.size, 0)
  }
})
