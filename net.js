import { Peer } from 'peerjs'
import { ALPHABET } from './invite.js'

const PREFIX = 'deadair-v1-'
const SILENCE_MS = 9000

function makeCode() {
  let c = ''
  for (let i = 0; i < 4; i++) c += ALPHABET[(Math.random() * ALPHABET.length) | 0]
  return c
}

function describe(err) {
  const type = err && err.type
  if (type === 'peer-unavailable') return 'No room with that code. Check it with your friend.'
  if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed')
    return 'Cannot reach the matchmaking server. Check your internet connection.'
  if (type === 'browser-incompatible') return 'This browser does not support WebRTC.'
  return 'Connection failed (' + (type || 'unknown') + ').'
}

// Host: onReady(code), onMessage(id, msg), onLeave(id, goodbye), onError(text). A lost connection has no goodbye.
export function hostRoom({ onReady, onMessage, onLeave, onError }) {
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
    peer.once('open', () => {
      if (closed) return
      clearTimeout(opening)
      ready = true
      onReady(code)
    })
    peer.on('connection', conn => {
      conn.on('open', () => {
        if (closed || conns.size >= 3) {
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
      conn.on('close', () => drop(conn.peer))
      conn.on('error', () => drop(conn.peer))
    })
    peer.on('disconnected', () => {
      // Lost the signaling socket only; live data channels keep working. Rejoin
      // so new friends can still find this room code.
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
    decline(id) {
      const conn = conns.get(id)
      if (!conn) return
      conns.delete(id)
      seen.delete(id)
      if (conn.open) conn.send({ t: 'bye', reason: 'version' })
      setTimeout(() => conn.close(), 300)
    },
    send(id, msg) {
      const c = conns.get(id)
      if (c && c.open) try { c.send(msg) } catch {}
    },
    broadcast(msg, except) {
      for (const [id, c] of conns) if (id !== except && c.open) try { c.send(msg) } catch {}
    },
    count: () => conns.size,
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

// Client: onOpen(), onMessage(msg), onClose(text)
export function joinRoom(code, { onOpen, onMessage, onClose }) {
  const peer = new Peer({ debug: 0 })
  let conn = null
  let opened = false
  let done = false
  let last = performance.now()

  const finish = text => {
    if (done) return
    done = true
    clearTimeout(timer)
    clearInterval(watchdog)
    try { peer.destroy() } catch {}
    onClose(text)
  }
  const timer = setTimeout(() => finish('Timed out. Check the code or try another host.'), 15000)
  const watchdog = setInterval(() => {
    if (opened && performance.now() - last > SILENCE_MS) finish('Host stopped responding.')
  }, 1000)

  peer.on('open', () => {
    if (done) return
    conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' })
    conn.on('open', () => {
      if (done) return
      opened = true
      last = performance.now()
      clearTimeout(timer)
      onOpen()
    })
    conn.on('data', msg => {
      if (done || !msg || typeof msg !== 'object') return
      last = performance.now()
      if (msg.t === 'bye') return finish(msg.reason === 'version' ? 'Your build differs from the host’s. Reload the page and join again.' : 'The host closed the room.')
      if (msg.t === 'full') return finish('That room is full (4 players).')
      onMessage(msg)
    })
    conn.on('close', () => finish('Lost the connection to the host.'))
    conn.on('error', () => finish('Lost the connection to the host.'))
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
      clearTimeout(timer)
      clearInterval(watchdog)
      if (conn?.open) try { conn.send({ t: 'leave', quit }) } catch {}
      setTimeout(() => { try { peer.destroy() } catch {} }, 150)
    },
  }
}
