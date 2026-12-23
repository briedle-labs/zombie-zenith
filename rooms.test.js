// Real game.js and net.js, one worker per player, on a fake page with a fake PeerJS. See tools/page.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { hostRoom, join, knock, playing, tab } from './tools/page/tab.mjs'

const roster = `return [...G.W.players.values()].map(p => [p.id, p.name, p.up.join(''), p.cash, p.score, p.kills])`
const wipe = `for (const p of G.W.players.values()) p.state = 'dead'; await until(() => G.screen === 'over')`

// The page's clock runs fast, so a player starved of processor time looks like one who dropped. Two at a time leaves room.
describe('rooms', { concurrency: 2 }, () => {
  test('a refresh gives back the seat, gear and score, under the new callsign, and pays no XP twice', async t => {
    const [host, guest] = await playing(t, ['KILO'])
    await host.run(`G.W.wave = 9; Object.assign(G.W.players.get(2), { up: [3, 4, 2, 1, 1, 1], gun: 1, cash: 2400, score: 21000, kills: 140 })`)
    await guest.run('await until(() => G.career.me.kills === 140)')
    const { storage, session } = await guest.run(`page.win.fire('pagehide'); await sleep(100); return { storage: page.storage, session: page.session }`)
    guest.close()
    storage['deadair.name'] = '"KILOY"'

    const back = await tab(t, { storage, session, hash: '#' + host.code })
    await back.run(`$('btnInvite').click(); await until(() => G.screen === 'game'); await sleep(200)`)
    assert.deepEqual((await host.run(roster))[1], [2, 'KILOY', '342111', 2400, 21000, 140])
    assert.equal(await back.run('return G.career.me.kills'), 140)
    // The bought gun comes back in hand, and the carbine waits with its bigger magazine: 32 and four drums of 12.
    assert.deepEqual(await back.run('return [G.me.gun, G.me.held, G.me.spare]'), [1, 1, 80])
    assert.equal(await host.run('return G.W.board.starters.size'), 2, 'the squad can still set a record')
  })

  test('a guest who leaves the lobby to fix their callsign comes back with the new one', async t => {
    const host = await hostRoom(t, 'BEN')
    const guest = await join(t, host, 'MOTH-3')
    await guest.run(`$('btnCancel').click(); await sleep(200); $('callsign').value = 'kilo'; $('callsign').fire('change')
      $('joinCode').value = '${host.code}'; $('joinForm').fire('submit'); await until(() => G.W?.players.size > 1)`)
    assert.deepEqual((await host.run(roster)).map(p => p[1]), ['BEN', 'KILO'])
  })

  test('a new guest is told to ask an older host to refresh, and leaves nobody behind in the room', async t => {
    const host = await hostRoom(t, 'BEN', { patch: [[`t: 'welcome', v: PROTOCOL,`, `t: 'welcome',`]] })
    const guest = await knock(t, host, 'KILO')
    await guest.run(`await until(() => G.screen === 'menu')`)
    assert.match(await guest.run(`return $('menuMsg').textContent`), /^BEN’s game is older than yours\. Ask them to refresh/)
    await host.run('await until(() => G.W.players.size === 1)')
  })

  test('a guest on another version is turned away and told which side is behind', async t => {
    const host = await hostRoom(t, 'BEN')
    for (const [protocol, words] of [[1, /^Your game is older than BEN’s\. Refresh the page\.$/], [99, /^BEN’s game is older than yours/]]) {
      const guest = await knock(t, host, 'KILO', { protocol })
      await guest.run(`await until(() => G.screen === 'menu')`)
      assert.match(await guest.run(`return $('menuMsg').textContent`), words)
    }
    assert.equal(await host.run('return G.W.players.size'), 1)
  })

  test('a player whose browser crashed in a full squad gets in without asking twice', async t => {
    const [host, , , crashed] = await playing(t, ['KILO', 'JO', 'SAM'])
    const session = await crashed.run('globalThis.cut = true; return page.session')
    crashed.close()
    // The restored tab still has its seat, so the host swaps it for the dead connection at once.
    const back = await join(t, host, 'SAM', { session })
    assert.deepEqual((await host.run(roster)).map(p => p[0]), [1, 2, 3, 4])

    // A new tab has no seat. It waits for the dead connection to time out.
    // Open it first: on a busy computer that takes longer than the host waits.
    const fresh = await tab(t, { storage: { 'deadair.name': '"SAM"' } })
    await back.run('globalThis.cut = true')
    back.close()
    await fresh.run(`$('joinCode').value = '${host.code}'; $('joinForm').fire('submit'); await until(() => $('lobbyMsg').textContent.includes('Trying again')); await until(() => G.W?.players.size === 4, 14000)`)
  })

  test('a fifth friend is told the room is full, and the squad never notices', async t => {
    const [host] = await playing(t, ['KILO', 'JO', 'SAM'])
    const fifth = await knock(t, host, 'LATE')
    await fifth.run(`await until(() => G.screen === 'menu', 16000)`)
    assert.equal(await fifth.run(`return $('menuMsg').textContent`), 'That room is full (4 players).')
    assert.equal(await host.run('return G.W.players.size'), 4)
  })

  test('joining a beaten squad saves no best wave, and the results stay up when the host goes', async t => {
    const [host, guest] = await playing(t, ['KILO'])
    await host.run('G.W.wave = 12; await sleep(200)')
    await host.run(wipe)
    const wave = String(await host.run('return G.W.wave'))
    await guest.run(`await until(() => G.screen === 'over')`)
    const late = await join(t, host, 'LATE')
    await late.run(`await until(() => G.screen === 'over')`)
    const saved = `return [page.storage['deadair.best.survival.room'], $('overBest').textContent]`
    assert.deepEqual(await late.run(saved), [undefined, 'WAITING FOR THE HOST TO START THE NEXT RUN'])
    assert.deepEqual(await guest.run(saved), [wave, 'NEW BEST · WAVE ' + wave])

    await host.run(`$('btnOverQuit').click()`)
    await guest.run(`await until(() => $('btnAgain').textContent === 'The host closed the room')`)
    assert.deepEqual(await guest.run(`return [G.screen, G.lostOpen, $('over').hidden, $('btnAgain').disabled]`), ['over', false, false, true])
    assert.equal(await guest.run(`page.key('KeyR'); await sleep(100); return page.doc.pointerLockElement`), null, 'R does nothing with nobody to go again with')
    await guest.run(`$('btnOverQuit').click(); $('btnSolo').click(); G.W.players.get(1).state = 'dead'; await until(() => G.screen === 'over')`)
    assert.match(await guest.run(`await sleep(50); return $('btnAgain').textContent`), /^One more/)
  })

  test('a friend who joins on wave 6 has $5,000 to spend, and is on their own after 20 seconds without Deploy', async t => {
    const host = await hostRoom(t, 'BEN')
    await host.run(`$('btnStart').click(); await until(() => G.W.phase === 'wave'); G.W.wave = 6`)
    const late = await join(t, host, 'LATE')
    await late.run(`await until(() => G.screen === 'game')`)
    assert.equal(await late.run('return G.W.players.get(G.me.id).cash'), 5000)
    // The page's clock runs ten times fast, so leave a busy computer room to be slow in.
    assert.ok(await host.run('return G.W.players.get(2).away') > 2)
    const inv = await host.run('G.W.players.get(2).away = 0.3; await until(() => G.W.players.get(2).away === 0); return G.W.players.get(2).inv')
    assert.ok(inv > 0, 'they get a moment to look round')
    assert.equal(await late.run('return G.inputActive()'), false, 'they never clicked Deploy')
  })

  test('a friend who cannot get in learns why, and so does the host', async t => {
    const nobody = await tab(t)
    await nobody.run(`$('joinCode').value = 'K7QX'; $('joinForm').fire('submit'); await until(() => G.screen === 'menu')`)
    assert.match(await nobody.run(`return $('menuMsg').textContent`), /^The host’s computer isn’t answering/)

    const host = await hostRoom(t, 'BEN')
    await host.run('globalThis.blocked = true')
    const guest = await knock(t, host, 'KILO')
    await guest.run(`await until(() => $('lobbyMsg').textContent.startsWith('The host answered'))`)
    const lobby = `return $('lobbyMsg').textContent`
    assert.equal(await host.run(lobby), 'KILO is connecting…')
    await guest.run(`await until(() => G.screen === 'menu')`)
    assert.match(await guest.run(`return $('menuMsg').textContent`), /^Your network and the host’s won’t connect/)
    await host.run(`[...peers.values()].flatMap(p => [...p.connections.values()])[0].emit('close')`)
    assert.equal(await host.run(lobby), 'KILO couldn’t get in. Ask them to try again or to host.')
  })

  test('a guest who cannot keep up skips snapshots instead of falling behind', async t => {
    const [host, guest] = await playing(t, ['KILO'])
    await host.run(`globalThis.connection = [...peers.values()].flatMap(p => [...p.connections.values()])[0]; connection.dataChannel.bufferedAmount = 1e6; await sleep(150)`)
    const seen = 'return G.W.time'
    const before = await guest.run(seen)
    await host.run('await sleep(300)')
    assert.equal(await guest.run(seen), before)
    await host.run('connection.dataChannel.bufferedAmount = 0; await sleep(300)')
    assert.ok(await guest.run(seen) > before)
  })

  test('Enter starts the game from the callsign box and from the chosen mode', async t => {
    const page = await tab(t, { hash: '#K7QX' })
    assert.equal(await page.run(`page.key('Enter', $('callsign')); return $('codeText').textContent`), 'K7QX')
    const solo = await tab(t)
    const [other, chosen] = [1, 0].map(i => `page.key('Enter', page.doc.modes[${i}]); return G.screen`)
    assert.equal(await solo.run(other), 'menu', 'Enter on the other mode only picks it')
    assert.equal(await solo.run(chosen), 'game')
  })

  test('a whole invite link works in the code box, and a code nobody can have never connects', async t => {
    const page = await tab(t)
    const type = text => page.run(`$('joinCode').value = '${text}'; $('joinCode').fire('input'); return $('joinCode').value`)
    assert.equal(await type('https://zombie-zenith.pages.dev/#k7qx'), 'K7QX')
    await type('HOST')
    assert.deepEqual(await page.run(`$('joinForm').fire('submit'); return [G.screen, $('menuMsg').textContent]`),
      ['menu', 'Check the code. Room codes never use I, L, O, 0 or 1.'])
  })

  test('a run asks before the page closes, ignores the side buttons and turns as far as the mouse moved', async t => {
    const page = await tab(t)
    const held = `[page.win.fire('beforeunload'), page.win.fire('mousedown', { button: 3 }), page.win.fire('mouseup', { button: 4 })].map(e => !!e.defaultPrevented)`
    assert.deepEqual(await page.run('return ' + held), [false, true, true])
    assert.deepEqual(await page.run(`$('btnSolo').click(); await until(() => G.inputActive()); return ` + held), [true, true, true])
    const [steps, flick] = await page.run(`
      G.W.phase = 'break'; G.me.yaw = 0
      for (let i = 0; i < 10; i++) page.win.fire('mousemove', { movementX: 100, movementY: 0 })
      const steps = G.me.yaw; G.me.yaw = 0
      page.win.fire('mousemove', { movementX: 1000, movementY: 0 })
      return [steps, G.me.yaw]`)
    assert.ok(Math.abs(steps - flick) < 1e-9, `${steps} in ten events, ${flick} in one`)
    await page.run(wipe)
    assert.equal((await page.run('return ' + held))[0], false, 'the results can be closed without a question')
  })
})
