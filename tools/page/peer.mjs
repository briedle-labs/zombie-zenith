// A PeerJS look-alike between workers. It sends JSON as PeerJS does.
const bus = new BroadcastChannel('peers')
bus.unref()
const peers = globalThis.peers = new Map()
/** Set `globalThis.cut` to lose this player's network without a goodbye, or `blocked` so nobody's line to them opens. */
const post = message => { if (!globalThis.cut) bus.postMessage(message) }

class Emitter {
  listeners = {}
  on(kind, listener) { (this.listeners[kind] ??= []).push(listener) }
  once(kind, listener) { this.on(kind, listener) }
  emit(kind, ...args) { for (const listener of this.listeners[kind] ?? []) listener(...args) }
}

class Connection extends Emitter {
  /** Tests raise bufferedAmount to stand in for a slow upload. */
  dataChannel = { bufferedAmount: 0 }
  open = false
  constructor(owner, peer, id, metadata) {
    super()
    Object.assign(this, { owner, peer, id, metadata })
  }
  tell(kind, text) { post({ kind, to: this.peer, from: this.owner.id, id: this.id, text, metadata: this.metadata }) }
  send(message) { this.tell('data', JSON.stringify(message)) }
  close() {
    if (!this.open) return
    this.open = false
    this.tell('close')
    this.emit('close')
  }
}

bus.onmessage = ({ data: { kind, to, from, id, text, metadata } }) => {
  const peer = peers.get(to)
  if (globalThis.cut || !peer) return
  if (kind === 'offer') {
    const made = new Connection(peer, from, id, metadata)
    peer.connections.set(id, made)
    peer.emit('connection', made)
    made.tell('answer')
    if (globalThis.blocked) return
    made.open = true
    made.tell('open')
    made.emit('open')
    return
  }
  const connection = peer.connections.get(id)
  if (kind === 'answer') connection.peerConnection = { remoteDescription: {} }
  else if (kind === 'open') {
    connection.open = true
    connection.emit('open')
  } else if (kind === 'data') connection?.emit('data', JSON.parse(text))
  else if (connection?.open) {
    connection.open = false
    connection.emit('close')
  }
}

export class Peer extends Emitter {
  connections = new Map()
  destroyed = false
  disconnected = false
  constructor(id) {
    super()
    this.id = typeof id === 'string' ? id : crypto.randomUUID()
    peers.set(this.id, this)
    setTimeout(() => this.destroyed || this.emit('open', this.id), 5)
  }
  connect(to, { metadata }) {
    const connection = new Connection(this, to, crypto.randomUUID(), metadata)
    this.connections.set(connection.id, connection)
    connection.tell('offer')
    return connection
  }
  reconnect() {}
  destroy() {
    this.destroyed = true
    for (const connection of this.connections.values()) connection.close()
    peers.delete(this.id)
  }
}
