import { BEAT, BEATS, DEAD_AIR, danger, isDeadAir, mood, pulseNote, rot, waltz } from './broadcast.js'
import { bruteSteps, distress, nextGroan, nextWarning, place } from './ears.js'
import { waveRecipe } from './rules.js'

const TOWER = { x: 6, z: -19 }
const CALM = Object.freeze({ power: 1, alarm: 0, silent: false })
const STEADY = 50
const rand = (a, b) => a + Math.random() * (b - a)

/**
 * Plays what a player would hear going on around them. It only reads the world, and only what a snapshot
 * carries, so a guest hears the same as the host. `mood` and `beat` are for the lights and the red edge.
 */
export class Hearing {
  mood = CALM
  beat = 0
  /** The friend whose beacon just sounded. */
  ping = null
  /** How hard the ground shook this frame. */
  tremor = 0

  /** `sound` is everything sound.js exports. Tests pass a stand-in. */
  constructor(sound) {
    this.sound = sound
    this.#clear()
  }

  #clear() {
    Object.assign(this, { mood: CALM, beat: 0, ping: null, tremor: 0 })
    this.time = this.breathAt = this.warnAt = this.pingAt = this.heartAt = this.heat = this.half = 0
    this.groanAt = 1
    this.crackleAt = 2
    this.creakAt = 12
    this.heard = new Map()
    this.tracks = new Map()
    this.seen = new Map()
    this.phase = null
    this.since = Infinity
    this.left = null
    this.pips = null
    this.queued = null
    this.on = false
  }

  /** Forget the last run. */
  reset() {
    this.#clear()
    this.sound.radioOff()
    this.sound.setCondition(false, 100)
    this.sound.setRescue(0)
  }

  /** A zombie's voice. Everything that groans goes through here, so a warning isn't wasted on one just heard. */
  groan(z, ear) {
    const at = this.#at(z, ear)
    if (at[2] > 26) return
    this.heard.set(z.id, this.time)
    this.sound.sfxPlay.groan(at, z.type, z.id)
  }

  /** It died. The world may already have forgotten it, so use where it was last seen. */
  die(id, ear) {
    const z = this.seen.get(id)
    if (!z) return
    this.seen.delete(id)
    const at = this.#at(z, ear)
    if (at[2] < 26) this.sound.sfxPlay.choke(at, z.type, id)
  }

  #at = (o, ear) => place(o.rx - ear.x, o.rz - ear.z, ear.yaw)

  update(dt, W, ear, me) {
    this.time += dt
    this.since += dt
    this.beat = Math.max(0, this.beat - dt * 3.5)
    this.tremor = 0
    const pips = W.phase === 'break' && !W.wave && !W.lab ? Math.ceil(W.timer) : null
    if (pips !== null && pips !== this.pips && pips <= 3 && pips > 0) this.sound.sfxPlay.onAir(pips)
    if (pips === null && this.pips !== null && W.phase === 'wave' && W.wave === 1) this.sound.sfxPlay.onAir(0)
    this.pips = pips
    if (W.phase !== this.phase) {
      if (W.phase === 'wave' && this.phase === 'break') this.since = 0
      if (W.phase === 'wave') this.sound.windBack()
      this.phase = W.phase
      this.left = null
    }
    this.mood = mood(W, this.since)
    this.sound.aimRadio(this.#towerPan(ear))
    this.#broadcast(dt, W, ear)
    this.#horde(W, ear)
    this.#squad(W, ear, me)
    this.#body(me)
    if (this.time > this.creakAt) {
      this.creakAt = this.time + rand(18, 45)
      if (!this.mood.silent) this.sound.sfxPlay.creak(place(rand(-22, 22), rand(-22, 22), ear.yaw))
    }
  }

  #towerPan(ear) { return place(TOWER.x - ear.x, TOWER.z - ear.z, ear.yaw)[0] }

  #broadcast(dt, W, ear) {
    if (W.phase === 'wave' && !W.lab) return this.#pulse(dt, W, ear)
    if (W.phase !== 'break' || W.lab) return this.#radio(false)
    // Guests get the timer 20 times a second. Run on our own clock between, or the tune stumbles.
    this.left = this.left === null || Math.abs(this.left - dt - W.timer) > 0.15 ? W.timer : this.left - dt
    const end = isDeadAir(W.wave + 1) ? DEAD_AIR : 0.35
    if (this.left <= end) return this.#radio(false, end === DEAD_AIR)
    this.#radio(true, false, W.wave)
    // Count back from the wave, so the last bar always lands on it.
    const at = BEATS - this.left / BEAT, now = Math.floor(at)
    for (const beat of this.queued === null ? [now, now + 1] : [now + 1]) {
      if (this.queued !== null && beat <= this.queued) continue
      this.queued = beat
      for (const note of waltz(((beat % BEATS) + BEATS) % BEATS, W.wave, Math.random)) {
        const delay = (beat + note.at - at) * BEAT
        if (delay > -0.1 && delay < this.left - end) this.sound.radioNote(note, BEAT, delay)
      }
    }
    if (this.time > this.crackleAt) {
      this.crackleAt = this.time + rand(1.5, 5)
      this.sound.radioCrackle()
    }
  }

  #radio(on, silence = false, wave = 0) {
    if (on === this.on) return
    this.on = on
    this.queued = null
    if (on) this.sound.radioOn(rot(wave).wow)
    else this.sound.radioOff(silence)
  }

  #pulse(dt, W, ear) {
    let nearest = Infinity
    for (const z of W.zombies.values()) if (!z.pdead) nearest = Math.min(nearest, Math.hypot(z.rx - ear.x, z.rz - ear.z))
    const goal = danger({ alive: W.zombies.size, most: waveRecipe(W.wave, W.players.size).maxAlive, nearest, wave: W.wave })
    this.heat += (goal - this.heat) * Math.min(1, dt / 2)
    const half = Math.floor(this.since / (BEAT / 2))
    if (Number.isFinite(half) && half !== this.half) {
      this.half = half
      this.sound.pulse(pulseNote(half), half, this.heat)
    }
  }

  #horde(W, ear) {
    const zombies = [...W.zombies.values()]
    this.seen = new Map(zombies.filter(z => !z.pdead).map(z => [z.id, z]))
    for (const z of bruteSteps(zombies, this.tracks)) {
      const at = this.#at(z, ear)
      this.sound.sfxPlay.bruteStep(at)
      this.tremor += 0.25 * Math.max(0, 1 - at[2] / 10)
    }
    if (W.phase === 'wave' && this.time > this.warnAt) {
      const z = nextWarning(zombies, ear, this.heard, this.time, waveRecipe(W.wave, W.players.size).speedMul)
      // The breath is a jolt. Heard twice in a row it is only noise, so the ones after it just growl.
      const jolt = this.time > this.breathAt
      this.warnAt = this.time + (z ? (jolt ? 0.5 : 0.9) : 0.05)
      if (z && jolt) {
        this.breathAt = this.time + 2.5
        this.heard.set(z.id, this.time)
        this.sound.sfxPlay.behind(this.#at(z, ear), z.type, z.id)
      } else if (z) this.groan(z, ear)
    }
    if (this.time > this.groanAt) {
      const z = nextGroan(zombies, ear, Math.random())
      this.groanAt = this.time + rand(0.95, 2.75) / Math.sqrt(Math.max(1, zombies.length / 4))
      if (z) this.groan(z, ear)
    }
    if (this.heard.size > 200) for (const id of this.heard.keys()) if (!W.zombies.has(id)) this.heard.delete(id)
  }

  #squad(W, ear, me) {
    const call = me && W.phase !== 'over' ? distress(W.players.values(), { id: me.id, x: ear.x, z: ear.z }) : null
    const helped = me?.state === 'down' && me.revive > 0 ? me : call?.helped ? call.friend : null
    this.sound.setRescue(helped ? helped.revive : 0)
    this.ping = call && this.time - this.pingAt < 0.25 ? call.friend.id : null
    if (!call || call.helped || this.time - this.pingAt < call.gap) return
    this.pingAt = this.time
    this.sound.sfxPlay.mateBeacon(this.#at(call.friend, ear))
  }

  #body(me) {
    this.sound.setCondition(me?.state === 'down', me?.hp ?? 100)
    if (me?.state !== 'up' || me.hp >= STEADY || this.time < this.heartAt) return
    this.heartAt = this.time + 0.44 + me.hp * 0.0096
    this.beat = 1
    this.sound.sfxPlay.heartbeat()
  }
}
