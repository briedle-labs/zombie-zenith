const KEY = 'deadair.seat'
const TRIES = 8
const PAUSE_MS = 200

/**
 * The secret that gives this tab its place back in a room, even after a refresh. A duplicated tab copies it, so
 * the first tab holds a lock on it and the copy makes its own.
 */
export async function claimSeat({ storage, locks, make = () => crypto.randomUUID().slice(0, 13).replace('-', ''), pause = PAUSE_MS }) {
  let seat = ''
  try { seat = storage().getItem(KEY) || '' } catch {}
  // After a refresh the old page may need a moment to let go. Count answers rather than time, because the title
  // freezes for seconds on a slow computer and a deadline could pass before a granted lock is delivered.
  let mine = false
  for (let i = 0; seat && !mine && i < TRIES; i++) {
    if (i) await new Promise(resolve => setTimeout(resolve, pause))
    mine = await hold(locks, seat)
  }
  if (!mine) {
    seat = make()
    await hold(locks, seat)
  }
  try { storage().setItem(KEY, seat) } catch {}
  return seat
}

/** Keep a lock until this page goes away. False only when another page has it. */
function hold(locks, seat) {
  return new Promise(resolve => {
    if (!locks) return resolve(true)
    locks.request('deadair.seat.' + seat, { ifAvailable: true }, lock => {
      resolve(!!lock)
      return lock && new Promise(() => {})
    }).catch(() => resolve(true))
  })
}
