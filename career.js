const count = n => Number.isSafeInteger(n) && n >= 0 && n <= 1e9
const validId = id => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)

export function progress({ kills, rescues, clears }) {
  const xp = 10 * kills + 100 * rescues + 50 * clears
  const level = Math.floor((1 + Math.sqrt(1 + 4 * xp / 50)) / 2)
  return { level, xp, into: xp - 50 * level * (level - 1), need: 100 * level }
}

function stats(raw) {
  if (!raw || !validId(raw.id)) return null
  const { id, best, kills, rescues, clears } = raw
  if (![best, kills, rescues, clears].every(count)) return null
  return { id, best, kills, rescues, clears }
}

export function friendCard(raw, name) {
  const data = stats(raw)
  if (!data || typeof name !== 'string' || !/^[A-Z0-9-]{1,10}$/.test(name)) return null
  return { ...data, name }
}

function compareRuns(a, b) {
  return b.wave - a.wave || b.kills - a.kills || b.rescues - a.rescues || b.seconds - a.seconds
}

export class Career {
  constructor(saved, best = 0) {
    this.me = stats(saved?.me) || { id: crypto.randomUUID(), best: 0, kills: 0, rescues: 0, clears: 0 }
    if (count(best)) this.me.best = Math.max(this.me.best, best)
    this.friends = []
    this.squads = []
    // Leaving for the title keeps this tab's seat. The host can
    // restore the same counters even after an intervening game elsewhere.
    this.runs = new Map()
    if (Array.isArray(saved?.friends)) this.remember(saved.friends)
    if (Array.isArray(saved?.squads)) for (const item of saved.squads) this.record(item)
  }

  /** The runs this tab has already earned from. A refresh keeps them, so a restored seat is not paid twice. */
  counted() {
    return [...this.runs].slice(-4)
  }

  resume(saved) {
    if (!Array.isArray(saved)) return
    for (const item of saved) {
      const [run, last] = Array.isArray(item) ? item : []
      if (typeof run !== 'string' || !last || ![last.kills, last.rescues, last.clears].every(count)) continue
      this.runs.set(run, { kills: last.kills, rescues: last.rescues, clears: last.clears })
    }
  }

  save() {
    return { me: this.me, friends: this.friends, squads: this.squads }
  }

  sync(saved) {
    if (saved?.me?.id !== this.me.id) return false
    const other = new Career(saved)
    if (other.me.id !== this.me.id) return false
    for (const key of ['kills', 'rescues', 'clears', 'best']) {
      this.me[key] = Math.max(this.me[key], other.me[key])
    }
    this.friends = other.friends
    this.squads = other.squads
    return true
  }

  advance(run, wave, player) {
    if (!player || !count(wave) || !wave) return false
    if (!this.runs.has(run)) this.runs.set(run, { kills: 0, rescues: 0, clears: 0 })
    const last = this.runs.get(run)
    let changed = wave > this.me.best
    if (changed) this.me.best = wave
    for (const key of ['kills', 'rescues', 'clears']) {
      const n = player[key]
      if (!count(n) || n <= last[key]) continue
      this.me[key] += n - last[key]
      last[key] = n
      changed = true
    }
    return changed
  }

  remember(cards) {
    let changed = false
    for (const raw of cards) {
      const card = friendCard(raw, raw?.name)
      if (!card || card.id === this.me.id) continue
      const old = this.friends.find(p => p.id === card.id)
      if (old) {
        for (const key of ['best', 'kills', 'rescues', 'clears']) card[key] = Math.max(old[key], card[key])
        if (Object.keys(card).every(k => card[k] === old[k])) continue
        Object.assign(old, card)
      } else this.friends.push(card)
      changed = true
    }
    return changed
  }

  record(item) {
    if (!item) return false
    const { ids, mode, wave, seconds, kills, rescues } = item
    if (!Array.isArray(ids) || ids.length < 2 || ids.length > 4 || new Set(ids).size !== ids.length) return false
    if (!ids.includes(this.me.id) || !ids.every(id => id === this.me.id || this.friends.some(p => p.id === id))) return false
    if (!['survival', 'uplink'].includes(mode) || !wave || ![wave, seconds, kills, rescues].every(count)) return false
    const run = { ids, mode, wave, seconds, kills, rescues }
    const old = this.squads.find(s => s.mode === mode && ids.length === s.ids.length && s.ids.every(id => ids.includes(id)))
    if (old) {
      if (compareRuns(run, old) >= 0) return false
      Object.assign(old, run)
    } else this.squads.push(run)
    this.squads.sort(compareRuns)
    return true
  }

  forget(id) {
    this.friends = this.friends.filter(p => p.id !== id)
    this.squads = this.squads.filter(s => !s.ids.includes(id))
  }
}

function totals(world) {
  let kills = 0, rescues = 0
  for (const p of world.players.values()) {
    kills += p.kills
    rescues += p.rescues
  }
  return { seconds: Math.floor(world.time), kills, rescues }
}

export class RoomBoard {
  constructor(world) {
    this.starters = new Set(world.players.keys())
  }

  rosterChanged(world) {
    // A short disconnect only suspends the record. Adding a different
    // player means the new lineup needs a fresh start to earn one.
    for (const id of world.players.keys()) {
      if (!this.starters.has(id)) this.starters.clear()
    }
  }

  packet(world) {
    if (!world.wave || !world.players.get(1)?.sharing) return null
    const cards = []
    for (const p of world.players.values()) {
      if (!p.sharing) continue
      const card = friendCard(p.card, p.name)
      if (card && !cards.some(c => c.id === card.id)) cards.push(card)
    }
    if (cards.length < 2) return null
    let record = null
    if (cards.length === world.players.size && cards.length === this.starters.size) {
      record = { ids: cards.map(p => p.id), mode: world.mode, wave: world.wave, ...totals(world) }
    }
    return { t: 'friends', cards, record }
  }
}
