import assert from 'node:assert/strict'
import test from 'node:test'
import { newPlayer, newWorld } from './combat.js'
import { startRun } from './lab/runner.js'
import { r2 } from './rules.js'
import { pack, unpack } from './wire.js'

const send = W => JSON.parse(JSON.stringify(pack(W)))

for (const mode of ['survival', 'uplink']) {
  test(`a guest who hears only snapshots sees the host's ${mode} fight`, () => {
    const game = startRun({ mode, seed: 9, waves: 2, profile: ['marksman', 'rookie'] })
    const host = game.world, guest = newWorld('survival')
    const kinds = new Set()
    while (!game.done) {
      game.step()
      if (game.tick % 3) continue
      unpack(guest, send(host))
      for (const field of ['phase', 'wave', 'left', 'mode', 'tx']) assert.equal(guest[field], host[field], field)
      assert.deepEqual([...guest.crates.values()], [...host.crates.values()])
      assert.deepEqual([...guest.zombies.values()].map(z => [z.id, z.type, z.st, z.x]), [...host.zombies.values()].map(z => [z.id, z.type, z.st, r2(z.x)]))
      for (const p of host.players.values()) {
        const q = guest.players.get(p.id)
        for (const field of ['name', 'slot', 'state', 'score', 'cash', 'kills', 'heads', 'downs', 'shots', 'hits', 'windBought', 'firing']) assert.equal(q[field], p[field], field)
        assert.deepEqual(q.up, p.up)
        assert.ok(Math.abs(q.hp - p.hp) <= 0.5)
      }
      if (host.zone) assert.ok(Math.abs(guest.zone.charge - host.zone.charge) < 1e-3)
      for (const c of guest.crates.values()) kinds.add(c.kind)
    }
    assert.equal(kinds.size > 0, mode === 'survival')
  })
}

test('nobody’s old crates, ring or zombies survive a snapshot that lacks them', () => {
  const guest = newWorld('uplink')
  guest.zone = { x: 1, z: 1, charge: 0.5, hot: 1 }
  guest.crates.set(4, { id: 4, x: 0, z: 0, kind: 'med' })
  guest.zombies.set(7, { id: 7 })
  unpack(guest, send(newWorld('survival')))
  assert.deepEqual([guest.zone, guest.crates.size, guest.zombies.size, guest.mode], [null, 0, 0, 'survival'])
})

test('a whole run draws every random number from its seed', t => {
  t.mock.method(Math, 'random', () => { throw new Error('the simulation used Math.random') })
  for (const mode of ['survival', 'uplink']) {
    const game = startRun({ mode, seed: 3, waves: 2, profile: 'steady', players: 2 })
    while (!game.done) game.step()
    assert.ok(game.result().team.kills > 0)
  }
})

test('a host cannot slip markup into the numbers a guest puts on screen', () => {
  const host = newWorld('survival')
  host.players.set(1, newPlayer(1, 'P1', 0))
  const s = send(host)
  s.w = s.p[0].sc = s.p[0].k = s.p[0].hd = s.p[0].rs = s.p[0].u[0] = '<img src=x>'
  const guest = newWorld('survival')
  unpack(guest, s)
  const p = guest.players.get(1)
  assert.deepEqual([guest.wave, p.score, p.kills, p.heads, p.rescues, p.up[0]], [0, 0, 0, 0, 0, 0])
})

test('a guest sees a new callsign on a player they already know', () => {
  const W = newWorld('survival')
  W.players.set(1, newPlayer(1, 'MOTH-3', 0))
  const copy = newWorld('survival')
  unpack(copy, pack(W))
  W.players.get(1).name = 'KILO'
  unpack(copy, pack(W))
  assert.equal(copy.players.get(1).name, 'KILO')
})
