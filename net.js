import { Peer } from 'peerjs'
import { ALPHABET } from './invite.js'
import { FAILED, callerNotice, followJoin, versionNotice } from './joining.js'
import { PROTOCOL, cleanName } from './wire.js'

const PREFIX = 'deadair-v1-'
const SILENCE_MS = 9000
// A friend's own attempt gives up before this.
const CALLER_MS = 21000
// Three friends, and room for as many again to say who they are. One may be a player whose old connection died.
const CALLERS = 6
// A slow upload queues snapshots faster than it sends them. Past this many bytes a guest waits for a newer one.
const BACKLOG = 16384

function makeCode() {
  let c = ''
  for (let i = 0; i < 4; i++) c += ALPHABET[(Math.random() * ALPHABET.length) | 0]
  return c
}

function describe(err) {
  const type = err && err.type
  if (type === 'peer-unavailable') return 'No room with that code. Check it with your friend.'
  if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') return FAILED.server
  if (type === 'browser-incompatible') return 'This browser does not support WebRTC.'
  return 'Connection failed (' + (type || 'unknown') + ').'
}

// Host: onReady(code), onMessage(id, msg), onLeave(id, goodbye), onError(text), onNotice(text) about friends who
// are still trying to get in, empty once that is over. A lost connection has no goodbye.
export function hostRoom({ onReady, onMessage, onLeave, onError, onNotice }) {
  const conns = new Map()
  const seen = new Map()
  let peer = null
  let ready = false
  let closed = false
  let attempts = 0
  const opening = setTimeout(() => onError('Timed out opening the room.'), 15000)

  const drop = (id, goodbye) => {
    const c = conns.get(id)
    if (!c) return
    conns.delete(id)
    seen.delete(id)
    try { c.close() } catch {}
    onLeave(id, goodbye)
  }

  const open = () => {
    const code = makeCode()
    peer = new Peer(PREFIX + code, { debug: 0 })
    peer.on('open', () => {
      if (closed) return
      if (ready) return onNotice('')
      clearTimeout(opening)
      ready = true
      onReady(code)
    })
    peer.on('connection', conn => {
      const name = conn.metadata?.name ? cleanName(conn.metadata.name) : 'A friend'
      onNotice(callerNotice.trying(name))
      let waiting = true
      const answered = text => {
        if (!waiting) return
        waiting = false
        clearTimeout(patience)
        if (!closed) onNotice(text)
      }
      const missed = () => answered(callerNotice.failed(name))
      const patience = setTimeout(missed, CALLER_MS)
      conn.on('open', () => {
        answered('')
        if (closed || conns.size >= CALLERS) {
          try { conn.send({ t: 'full' }) } catch {}
          setTimeout(() => conn.close(), 300)
          return
        }
        conns.set(conn.peer, conn)
        seen.set(conn.peer, performance.now())
      })
      conn.on('data', msg => {
        if (closed || conns.get(conn.peer) !== conn || !msg || typeof msg !== 'object') return
        if (msg.t === 'leave') return drop(conn.peer, msg)
        seen.set(conn.peer, performance.now())
        onMessage(conn.peer, msg)
      })
      for (const end of ['close', 'error']) {
        conn.on(end, () => {
          missed()
          drop(conn.peer)
        })
      }
    })
    peer.on('disconnected', () => {
      // Lost the signaling socket only; live data channels keep working. Rejoin
      // so new friends can still find this room code.
      if (closed) return
      if (ready) onNotice(callerNotice.offline)
      setTimeout(() => {
        if (!closed && peer && !peer.destroyed && peer.disconnected) peer.reconnect()
      }, 1500)
    })
    peer.on('error', err => {
      if (closed) return
      if (!ready && err.type === 'unavailable-id' && attempts++ < 6) {
        peer.destroy()
        open()
        return
      }
      if (!ready) onError(describe(err))
    })
  }
  open()

  const watchdog = setInterval(() => {
    const t = performance.now()
    for (const [id, last] of seen) if (t - last > SILENCE_MS) drop(id)
  }, 1000)

  return {
    /** Send one last message and hang up, without telling the fight that somebody left. */
    decline(id, msg) {
      const conn = conns.get(id)
      if (!conn) return
      conns.delete(id)
      seen.delete(id)
      if (conn.open) try { conn.send(msg) } catch {}
      setTimeout(() => conn.close(), 300)
    },
    send(id, msg) {
      const c = conns.get(id)
      if (c && c.open) try { c.send(msg) } catch {}
    },
    broadcast(msg, except) {
      for (const [id, c] of conns) if (id !== except && c.open) try { c.send(msg) } catch {}
    },
    /** Send a snapshot to every guest who has kept up with the last ones. */
    stream(msg) {
      for (const c of conns.values()) if (c.open && !(c.dataChannel?.bufferedAmount > BACKLOG)) try { c.send(msg) } catch {}
    },
    close() {
      closed = true
      clearTimeout(opening)
      clearInterval(watchdog)
      for (const c of conns.values()) try { c.send({ t: 'bye' }) } catch {}
      conns.clear()
      seen.clear()
      setTimeout(() => { try { peer && peer.destroy() } catch {} }, 150)
    },
  }
}

// Client: onStatus(text) until the line opens, onOpen(), onMessage(msg), onClose(text, why). `why` is 'full', 'closed' by the host, 'final' when trying again
// cannot help for another reason, or empty.
export function joinRoom(code, { name, onStatus, onOpen, onMessage, onClose }) {
  const peer = new Peer({ debug: 0 })
  let conn = null
  let opened = false
  let done = false
  let last = performance.now()

  const finish = (text, why = '') => {
    if (done) return
    done = true
    clearInterval(progress)
    clearInterval(watchdog)
    try { peer.destroy() } catch {}
    onClose(text, why)
  }
  // An offer needs an answer from the host's page before the two networks can try to meet.
  const step = () => (!conn ? 'server' : conn.peerConnection?.remoteDescription ? 'line' : 'host')
  const follow = followJoin(code)
  let looked = performance.now()
  const progress = setInterval(() => {
    const now = performance.now()
    const { text, failed } = follow((now - looked) / 1000, step())
    looked = now
    if (failed) finish(text)
    else onStatus(text)
  }, 250)
  const watchdog = setInterval(() => {
    if (opened && performance.now() - last > SILENCE_MS) finish('Host stopped responding.')
  }, 1000)

  peer.on('open', () => {
    if (done) return
    conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json', metadata: { name } })
    conn.on('open', () => {
      if (done) return
      opened = true
      last = performance.now()
      clearInterval(progress)
      onOpen()
    })
    conn.on('data', msg => {
      if (done || !msg || typeof msg !== 'object') return
      last = performance.now()
      if (msg.t === 'bye') {
        if (msg.reason === 'version') return finish(versionNotice(PROTOCOL, msg.v, msg.host && cleanName(msg.host)), 'final')
        return finish(msg.reason === 'moved' ? 'You joined this room from another tab.' : 'The host closed the room.', msg.reason === 'moved' ? 'final' : 'closed')
      }
      if (msg.t === 'full') return finish('That room is full (4 players).', 'full')
      onMessage(msg)
    })
    // Before the line opens there is no connection to lose. The two networks could not meet.
    for (const end of ['close', 'error']) conn.on(end, () => finish(opened ? 'Lost the connection to the host.' : FAILED[step()]))
  })
  // A PeerJS signaling outage leaves established WebRTC data channels alive.
  peer.on('error', err => {
    if (!opened || !conn?.open) finish(describe(err))
  })

  return {
    send(msg) {
      if (opened && !done && conn && conn.open) try { conn.send(msg) } catch {}
    },
    /** `quit` tells the host this player pressed Leave. A page that closes may only be refreshing. */
    close(quit = false) {
      if (done) return
      done = true
      clearInterval(progress)
      clearInterval(watchdog)
      if (conn?.open) try { conn.send({ t: 'leave', quit }) } catch {}
      setTimeout(() => { try { peer.destroy() } catch {} }, 150)
    },
  }
}
