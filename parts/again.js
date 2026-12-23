const MODES = ['survival', 'uplink']

// The wave's size and the last to fall ride along, because a guest's results card needs them.
export const pack = W => (W.phase === 'over' && !W.lab ? [[...W.again ?? []].filter(id => W.players.has(id)), nextMode(W), W.rec?.count, W.fell] : undefined)
export function unpack(W, value) {
  const [ids, next, count, fell] = value ?? [[]]
  W.again = new Set(ids)
  W.next = next
  W.rec = count ? { count } : null
  W.fell = fell
}

export const nextMode = W => W.next ?? W.mode

/** How many of the host's friends want another run, and if the whole squad does. */
export function votes(W) {
  const friends = [...W.players.keys()].filter(id => id !== 1)
  const ready = friends.filter(id => W.again?.has(id)).length
  return { ready, of: friends.length, all: ready === friends.length && !!W.again?.has(1) }
}

/** Everyone says when they want another run, and the host picks the mode. The Lab has its own retry buttons. */
export const create = W => (W.lab ? {} : {
  begin() {
    W.again = new Set()
    W.next = undefined
    W.fell = 0
  },
  overActs: {
    again(p, on) {
      if (on === true) W.again.add(p.id)
      else W.again.delete(p.id)
    },
    next(p, mode) {
      if (p.id === 1 && MODES.includes(mode)) W.next = mode
    },
  },
})
