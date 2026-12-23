import { gunSound } from './gun-sounds.js'
import { RECORDINGS } from './recordings.js'

let ctx = null
let volume = 0.8
let musicLevel = 0.7
let ambLevel = 0.6
let paused = false
// The buses, from the speakers back. See buildAudio.
let master = null
let world = null
let self = null
let muffle = null
let sfx = null
let crowd = null
let crowdTone = null
let guns = null
let gunEdge = null
let gunsOut = null
let tails = null
let tannoy = null
let bed = null
let bedTone = null
let amb = null
let music = null
let radio = null
let room = null
let hall = null
let slap = null
let clipCurve = null
let noiseBuf = null
let pinkBuf = null
let uplinkOsc = null
let uplinkGain = null
const takes = {}

/** Turn sound on. Browsers allow this only during a click or key press. */
export function initAudio() {
  prepareAudio()
  rest()
}

/** Building the sound system can block for 200 ms, so do it while nobody is waiting on a click. */
export function prepareAudio() {
  if (ctx) return
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return
  buildAudio(new AC())
}

const bus = (to, level = 1) => {
  const g = ctx.createGain()
  g.gain.value = level
  if (to) g.connect(to)
  return g
}

/** Wire up every bus. Takes the context so an OfflineAudioContext can render the real thing for listening. */
export function buildAudio(context) {
  ctx = context
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -5
  limiter.knee.value = 5
  limiter.ratio.value = 12
  limiter.attack.value = 0.002
  limiter.release.value = 0.12
  // Chrome boosts everything to make up for the compression. Take that back out, so quiet stays quiet.
  limiter.connect(bus(ctx.destination, 0.76))
  master = bus(limiter, volume)
  // The world goes dull when you are on the ground. Your own heart and the pain don't.
  self = bus(master)
  muffle = filter('lowpass', 20000)
  muffle.connect(master)
  world = bus(muffle)
  sfx = bus(world)
  // Voices further off. They dip a little under gunfire.
  crowdTone = filter('lowpass', 20000)
  crowdTone.connect(sfx)
  crowd = bus(crowdTone)
  // Every gun shares one compressor, so four of them firing are thicker and not four times as loud.
  const press = ctx.createDynamicsCompressor()
  press.threshold.value = -12
  press.knee.value = 12
  press.ratio.value = 4
  press.attack.value = 0.005
  press.release.value = 0.08
  gunsOut = bus(sfx)
  press.connect(bus(gunsOut, 0.82))
  gunEdge = filter('peaking', 2700, 0.6)
  gunEdge.connect(press)
  guns = bus(gunEdge)
  tails = bus(world)
  clipCurve = Float32Array.from({ length: 513 }, (_, i) => Math.tanh((i / 256 - 1) * 3))
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const d = noiseBuf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  pinkBuf = pinkNoise(7)
  room = reverb(0.6, 2800, 0.018, 0.9)
  hall = reverb(2.4, 1700, 0.03, 0.9)
  slap = slapback(1600, 0.2, [[0.055, -0.8], [0.08, 0.8]])
  // Wind and music play through the bed, which dips so anything that matters can be heard.
  bedTone = filter('lowpass', 20000)
  bedTone.connect(world)
  bed = bus(bedTone)
  amb = bus(bed, 0)
  amb.gain.setTargetAtTime(ambLevel, ctx.currentTime, 1.2)
  music = bus(bed, musicLevel)
  radio = loudspeaker(music)
  tannoy = loudspeaker(sfx, 350, 3000)
  tannoy.level.gain.value = 1.9
  send(tannoy.pan, hall, 0.5)
  startAmbience()
  startUplinkHum()
  // Chrome fetches its ear shapes on first use and plays nothing until they arrive. Ask for them now.
  allRound(0, 1)
  return loadTakes()
}

/** Run only while there is something to hear. A paused or muted game costs nothing. */
function rest() {
  if (!ctx) return
  const on = !paused && volume > 0
  master.gain.cancelScheduledValues(now())
  master.gain.setTargetAtTime(on ? volume : 0, now(), 0.04)
  clearTimeout(rest.timer)
  if (on) {
    if (ctx.state !== 'running') ctx.resume()
  } else rest.timer = setTimeout(() => ctx.suspend(), 250)
}

/** Fade out and stop the clock while a solo run is paused. */
export function setPaused(on) {
  if (paused === on) return
  paused = on
  rest()
}

/** Noise with as much energy in each octave, so it sounds like weather and not like a detuned radio. */
function pinkNoise(seconds) {
  const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate)
  const d = buf.getChannelData(0)
  let a = 0, b = 0, c = 0
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1
    a = 0.99765 * a + w * 0.099046
    b = 0.963 * b + w * 0.2965164
    c = 0.57 * c + w * 1.0526913
    d[i] = (a + b + c + w * 0.1848) * 0.12
  }
  return buf
}

/** A room made of fading noise, different in each ear. Returns the node to send into. */
function reverb(seconds, cutoff, preDelay, level) {
  const n = Math.ceil(seconds * 1.2 * ctx.sampleRate)
  const buf = ctx.createBuffer(2, n, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    let y = 0
    for (let i = 0; i < n; i++) {
      const t = i / ctx.sampleRate
      // The tail gets darker as it fades, as it does in a cold metal building.
      const k = 1 - Math.exp((-2 * Math.PI * cutoff * (1 - 0.6 * Math.min(1, t / seconds))) / ctx.sampleRate)
      y += k * (Math.random() * 2 - 1 - y)
      d[i] = y * Math.exp((-6.9 * t) / seconds)
    }
  }
  const input = ctx.createGain()
  const delay = ctx.createDelay(0.1)
  delay.delayTime.value = preDelay
  const verb = ctx.createConvolver()
  verb.buffer = buf
  const low = ctx.createBiquadFilter()
  low.type = 'lowpass'
  low.frequency.value = cutoff
  const wet = ctx.createGain()
  wet.gain.value = level
  // No low end comes back, or rapid fire turns to mud.
  input.connect(delay).connect(verb).connect(low).connect(filter('highpass', 250)).connect(wet).connect(tails)
  return input
}

/** One hard echo in each ear, a beat apart. Sound coming back off the buildings. */
function slapback(cutoff, level, taps) {
  const input = filter('lowpass', cutoff)
  for (const [time, pan] of taps) {
    const delay = ctx.createDelay(0.5)
    delay.delayTime.value = time
    input.connect(delay).connect(bus(panner(pan, tails), level))
  }
  return input
}

/** The old set on the tower. Notes go into `input`, and the tape's wobble and sag reach them through `tape`. */
function loudspeaker(to, low = 280, high = 3200) {
  const input = filter('highpass', low)
  const horn = filter('peaking', 1100, 0.8, 3)
  const warm = ctx.createWaveShaper()
  warm.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 1.6) / 1.6)
  const level = bus(null, 0)
  const pan = ctx.createStereoPanner()
  input.connect(horn).connect(warm).connect(filter('lowpass', high)).connect(level).connect(pan).connect(to)
  const tape = bus(), wow = bus(tape, 8)
  sway(wow, 0.4, 1)
  sway(wow, 0.13, 0.5)
  const sag = ctx.createConstantSource()
  sag.offset.value = 0
  sag.connect(tape)
  sag.start()
  return { input, level, pan, tape, wow, sag }
}

/** Decode the recordings in the background. Until one is ready, its sound is synthesized or left out. */
function loadTakes() {
  return Promise.all(Object.entries(RECORDINGS).map(([name, data]) => addTake(name, data).catch(e => console.warn('Could not decode', name, e))))
}

/** Add a recording, given as a base64 MP3. */
export async function addTake(name, data) {
  const buffer = await ctx.decodeAudioData(Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer)
  // MP3 pads the front with silence and browsers disagree on trimming it. Start where the sound does.
  const first = buffer.getChannelData(0).findIndex(v => Math.abs(v) > 0.01)
  takes[name] = { buffer, start: Math.max(0, first / buffer.sampleRate - 0.001) }
}

const dips = new Map()
/** Dip one bus by `db` for `hold` seconds. The deepest dip still running wins. */
function dip(node, db, hold) {
  const t = now(), last = dips.get(node), deep = last && t < last.end
  const next = { db: deep ? Math.max(last.db, db) : db, end: Math.max(deep ? last.end : 0, t + hold) }
  dips.set(node, next)
  node.gain.cancelScheduledValues(t)
  node.gain.setTargetAtTime(10 ** (-next.db / 20), t, 0.01)
  node.gain.setTargetAtTime(1, next.end, 0.15)
}
/**
 * Make room: wind and music drop by `db`, and far voices by up to 3. `gunfire` also drops guns and echoes,
 * for the few things a player must hear while shooting.
 */
function duck(db, hold = 0.08, gunfire = 0) {
  dip(bed, db, hold)
  dip(crowd, Math.max(Math.min(3, db), gunfire), hold)
  if (!gunfire) return
  dip(guns, gunfire, hold)
  dip(tails, gunfire, hold)
}

export function setVolume(v) {
  volume = v
  rest()
}

export function setMusic(v) {
  musicLevel = v
  if (music) music.gain.setTargetAtTime(v, now(), 0.05)
}

export function setAmbience(level) {
  ambLevel = level
  if (amb) amb.gain.setTargetAtTime(level, now(), 0.8)
}

let ground = false
let dread = 0
/** On the ground the world goes dull. Close to death the wind and music sink under your heartbeat. */
export function setCondition(down, hp) {
  if (!ctx) return
  if (down !== ground) {
    ground = down
    muffle.frequency.setTargetAtTime(down ? 700 : 20000, now(), down ? 0.1 : 0.17)
  }
  const next = !down && hp > 0 && hp < 35 ? 1 : 0
  if (next !== dread) {
    dread = next
    bedTone.frequency.setTargetAtTime(dread ? 900 : 20000, now(), 0.25)
    amb.gain.setTargetAtTime(ambLevel * (dread ? 0.5 : 1), now(), 0.25)
    crowdTone.frequency.setTargetAtTime(dread ? 1400 : 20000, now(), 0.25)
  }
}

const now = () => ctx.currentTime
/** While the clock is stopped, sounds would pile up and all play at once when it starts. */
const awake = () => ctx && !paused && volume > 0
const lastPlayed = {}
/** True when the same sound started too recently for another copy to add anything but noise. */
function crowded(name, gap) {
  const t = now()
  if (t - (lastPlayed[name] ?? -1) < gap) return true
  lastPlayed[name] = t
  return false
}
let announcement = null
/** Big moments share one voice. A new one fades out whatever was still playing. */
function announce(wet = 0.45, dur = 3, gain = 1) {
  if (announcement) announcement.gain.setTargetAtTime(0, now(), 0.05)
  announcement = out(0, gain, 0, dur)
  send(announcement, hall, wet)
  return announcement
}
const rnd = (a, b) => a + Math.random() * (b - a)
const pick = list => list[Math.floor(Math.random() * list.length)]
const pitchOf = midi => 440 * 2 ** ((midi - 69) / 12)

const MOST_VOICES = 24
const playing = []
/** At most 24 sounds at once. When it's full, the quietest one makes way or the new one stays silent. */
function admit(g, loud, dur) {
  const t = now()
  for (let i = playing.length - 1; i >= 0; i--) if (playing[i].end < t) playing.splice(i, 1)
  if (playing.length >= MOST_VOICES) {
    const quiet = playing.reduce((a, b) => (b.loud < a.loud ? b : a))
    if (quiet.loud >= loud) return false
    quiet.g.gain.setTargetAtTime(0, t, 0.02)
    playing.splice(playing.indexOf(quiet), 1)
  }
  playing.push({ g, loud, end: t + dur })
  return true
}

function panner(pan, to) {
  const p = ctx.createStereoPanner()
  p.pan.value = Math.max(-1, Math.min(1, pan))
  p.connect(to)
  return p
}

/** Where a sound comes out. A little always goes to the room, so nothing sits dry inside the player's head. */
function out(pan = 0, gain = 1, wet = 0.12, dur = 1, to = sfx) {
  const g = bus(null, gain)
  if (!admit(g, gain, dur)) return g
  g.connect(pan ? panner(pan, to) : to)
  if (wet) send(g, room, wet)
  return g
}

/** Over the station's loudspeaker, for news the whole squad gets. */
function station(gain = 1, dur = 2) {
  const g = bus(null, gain)
  if (admit(g, gain, dur)) g.connect(tannoy.input)
  return g
}

/** A sound inside the player's own body, which nothing can muffle. */
const inside = gain => bus(self, gain)

const send = (from, to, level) => from.connect(bus(to, level))

/**
 * Out in the yard. `place` is what `spatial` in game.js returns. Further away is duller and echoes more.
 * `round` places it all the way round the head, which costs more, so it is for things that can kill you.
 */
function outside([pan, vol, d = 0, ahead = 1], { gain = 1, dur = 1, round = false, bright = 9000, echo = 0.3, to = sfx } = {}) {
  const g = bus(null, vol * gain * (ahead < 0 ? 1 + 0.18 * ahead : 1))
  if (!admit(g, vol * gain, dur)) return g
  const clear = Math.max(700, bright / (1 + d * 0.25)), back = Math.max(0, -ahead)
  const low = filter('lowpass', Math.min(clear, clear * (1600 / Math.max(1600, clear)) ** back))
  // Both the sound and its echo come from that side, or the echo pulls it back to the middle.
  const side = panner(pan, to)
  send(side, hall, Math.min(0.9, echo + d * 0.03))
  g.connect(low)
  let last = low
  if (back > 0.2) last = low.connect(filter('peaking', 3800, 0.9, -5 * back))
  last.connect(round ? allRound(pan, ahead, side) : side)
  return g
}

function allRound(pan, ahead, to = sfx) {
  const p = ctx.createPanner()
  p.panningModel = 'HRTF'
  p.rolloffFactor = 0
  p.positionX.value = pan
  p.positionZ.value = -ahead
  p.connect(to)
  return p
}

/** Play a recording. False if it hasn't been decoded, or there isn't one yet. */
function take(dest, t, name, { gain = 1, rate = 1, attack = 0 } = {}) {
  const clip = takes[name]
  if (!clip) return false
  const src = ctx.createBufferSource()
  src.buffer = clip.buffer
  src.playbackRate.value = rate
  const g = bus(dest, gain)
  if (attack) {
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(gain, t + attack)
  }
  src.connect(g)
  src.start(t, clip.start)
  return true
}

/** Zombie voices, varied in speed and colour on every use. `under` is a second throat an octave or so below. */
const VOICES = {
  walker: { takes: [1, 2, 3, 4, 5, 6, 7].map(n => 'walker-' + n), rate: [0.9, 1.12], gain: 0.54, colour: [450, 1500], bright: 12000 },
  runner: { takes: [1, 2, 3, 4, 5].map(n => 'runner-' + n), rate: [0.95, 1.18], gain: 0.56, colour: [1500, 2600], bright: 13000 },
  leaper: { takes: ['runner-1', 'runner-3'], rate: [1.3, 1.5], gain: 0.5, colour: [2000, 3000], bright: 13000 },
  brute: { takes: ['brute-1', 'brute-2'], under: { 'brute-1': 'brute-2', 'brute-2': 'brute-1' }, rate: [0.82, 0.95], gain: 0.42, colour: [180, 320], bright: 5000, chest: true },
}
const recent = {}
/** Pick a recording, never one of the last few. */
function another(kind, names) {
  const used = recent[kind] ??= []
  const name = pick(names.filter(n => !used.includes(n)))
  used.push(name)
  if (used.length > names.length / 2) used.shift()
  return name
}

/** Close ones stay hot. Past three metres they drop away faster than the rest of the world. */
const recede = d => 10 ** (-(1.5 + Math.min(9, 0.55 * Math.max(0, d - 3))) / 20)

const speaking = new Map()
const screams = []
/** Two screams at once are frightening. A third is only noise, so it sits back. */
function crowdOut(t) {
  while (screams.length && screams[0] < t) screams.shift()
  screams.push(t + 0.9)
  return screams.length > 2 ? 0.65 : 1
}

function voice(type, place, t, id) {
  const v = VOICES[type] ?? VOICES.walker
  const d = place[2]
  const o = outside(place, { gain: v.gain * recede(d) * crowdOut(t), dur: 2.2, round: true, bright: v.bright, echo: 0.2, to: d > 3 ? crowd : sfx })
  const colour = filter('peaking', rnd(...v.colour), 1.2, v.chest ? 5 : rnd(-6, 6))
  colour.connect(o)
  const name = another(type, v.takes), rate = rnd(...v.rate)
  if (!take(colour, t, name, { rate })) {
    // A rough breath stands in until the recordings are ready.
    noise(colour, t, rnd(0.6, 1), { freq: rnd(420, 700) * rate, q: 3, gain: 0.8, attack: 0.12, sweep: 260 })
  }
  if (v.under) take(colour, t + 0.03, v.under[name], { rate: rate * 0.7, gain: 0.7 })
  if (v.chest) tone(o, t, 1.6, { freq: rnd(56, 64), to: 42, gain: 0.4, attack: 0.15 })
  if (id === undefined) return
  speaking.set(id, { o, end: t + 2.2 })
  if (speaking.size > 40) for (const [k, s] of speaking) if (s.end < t) speaking.delete(k)
}

function noise(dest, t, dur, { type = 'bandpass', freq = 1000, q = 1, gain = 1, attack = 0.002, sweep = 0 } = {}) {
  const src = ctx.createBufferSource()
  src.buffer = noiseBuf
  src.loop = true
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.setValueAtTime(freq, t)
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweep), t + dur)
  f.Q.value = q
  src.connect(f).connect(envelope(dest, t, dur, gain, attack))
  src.start(t, Math.random() * 1.5)
  src.stop(t + dur + 0.05)
}

/** `bend` is how long the slide to `to` takes. Left out, it lasts the whole note. */
function tone(dest, t, dur, { type = 'sine', freq = 440, to = 0, bend = dur, gain = 0.5, attack = 0.004, detune = null } = {}) {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + bend)
  detune?.connect(o.detune)
  o.connect(envelope(dest, t, dur, gain, attack))
  o.start(t)
  o.stop(t + dur + 0.05)
}

function envelope(dest, t, dur, gain, attack) {
  const g = bus(dest)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(gain, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  return g
}

/** Send a layer through the clipper for bite. Returns the node to play into. */
function driven(dest) {
  const w = ctx.createWaveShaper()
  w.curve = clipCurve
  w.connect(dest)
  return w
}

/** A brute comes down like a wall, and lets out what was left in it. */
function fallen(place, t) {
  const o = outside([place[0], Math.max(0.6, place[1]), Math.min(place[2], 8), place[3]], { gain: 1.3, dur: 1.8, echo: 0.35 })
  tone(driven(bus(o, 0.8)), t + 0.12, 0.6, { freq: 85, to: 28, bend: 0.45, gain: 1, attack: 0.004 })
  tone(o, t + 0.12, 0.2, { type: 'triangle', freq: 170, to: 70, gain: 0.6 })
  take(o, t + 0.14, 'snow', { rate: 0.45, gain: 1.4 })
  take(o, t + 0.2, 'brute-1', { rate: 0.55, gain: 0.7 })
  duck(3, 0.6, 2)
}

export const sfxPlay = {
  /** Fire a gun from `gun-sounds.js`. */
  shot(power = 1, kind = 'carbine') {
    if (!awake()) return
    const gun = gunSound(kind)
    // From the fourth round of a held burst the gun eases off, and again after a second, or a long fight wears the ears out.
    const t = now()
    held = t - firedAt < 0.2 ? held + 1 : 1
    if (held === 1) burstAt = t
    firedAt = t
    const ease = held < 4 ? 0 : t - burstAt < 1 ? 1 : 2
    if (gun.cut) lastShot?.gain.setTargetAtTime(0, t, 0.03)
    const o = lastShot = out(0, gun.gain * power * rnd(0.89, 1.12) * EASE[ease], gun.room, 0.4, guns)
    o.connect(slap)
    if (gun.roll) send(o, hall, gun.roll)
    overlap(t - friendAt < 1)
    playGun(gun, o, -2 * ease)
    duck(gun.duck ?? 3)
  },
  /** A friend's gun, over there. */
  remoteShot(place, kind = 'carbine') {
    if (!awake() || place[1] < 0.02 || crowded('remoteShot', 0.04)) return
    const gun = gunSound(kind)
    // While you are firing, theirs step back behind yours.
    const t = now(), busy = t - firedAt < 0.35
    friendAt = t
    overlap(busy)
    playGun(gun, outside(place, { gain: gun.gain * rnd(0.85, 1.05) * (busy ? 0.67 : 1), dur: 0.4, bright: busy ? 2400 : gun.far ?? 4500, echo: 0.45, to: guns }), 0, true)
  },
  /** The last six rounds tick upwards as they leave. The dry click comes after the final one. */
  lowAmmo(left) {
    if (!awake() || left > 5) return
    if (left <= 0) return this.empty()
    const o = out(0, 1, 0.05, 0.1), t = now() + 0.035
    noise(o, t, 0.02, { freq: 3600 + 300 * (5 - left), q: 3, gain: 0.7, attack: 0.001 })
    tone(o, t, 0.03, { type: 'square', freq: 1700 + 150 * (5 - left), gain: 0.12 })
  },
  empty() {
    if (!awake()) return
    const t = now() + 0.09
    const o = out(0, 1.1, 0.12, 0.3)
    take(o, t, 'rifle-bolt', { gain: 0.45, rate: 1.3 })
    noise(o, t, 0.018, { freq: 4200, q: 2, gain: 0.5, attack: 0.001 })
    tone(o, t, 0.03, { type: 'square', freq: 1500, to: 900, gain: 0.12 })
  },
  reload(duration) {
    if (!awake()) return
    const t = now()
    const o = out(0.15, 0.6, 0.15, duration)
    tone(o, t + 0.05, 0.05, { type: 'square', freq: 700, to: 300, gain: 0.3 })
    noise(o, t + 0.12, 0.18, { type: 'bandpass', freq: 3000, q: 2, gain: 0.25, sweep: 1500 })
    tone(o, t + duration * 0.62, 0.05, { type: 'square', freq: 520, to: 260, gain: 0.35 })
    noise(o, t + duration * 0.62, 0.08, { type: 'bandpass', freq: 3200, gain: 0.3 })
    take(o, t + duration * 0.9, 'rifle-bolt', { gain: 0.8, rate: rnd(0.95, 1.05) })
    tone(o, t + duration * 0.9, 0.06, { type: 'square', freq: 900, to: 380, gain: 0.2 })
  },
  hit(head) {
    if (!awake()) return
    // The body speaks in the gap after the shot, or the gun hides it.
    const t = now() + (head ? 0.03 : 0.06)
    const o = out(0, 0.78, 0.1, 0.3)
    take(o, t, 'flesh', { gain: head ? 0.7 : 1.1, rate: rnd(0.85, 1.15) })
    if (head) {
      tone(o, t, 0.24, { freq: 2650 * rnd(0.99, 1.01), gain: 0.28 })
      tone(o, t, 0.16, { freq: 3800, gain: 0.2 })
      noise(o, t, 0.02, { freq: 3800, q: 2, gain: 0.5, attack: 0.001 })
      noise(o, t, 0.08, { type: 'lowpass', freq: 500, gain: 0.5 })
    } else {
      tone(o, t, 0.06, { type: 'triangle', freq: 1500 * rnd(0.95, 1.05), gain: 0.5 })
      noise(o, t, 0.07, { freq: 180, q: 0.8, gain: 1 })
    }
  },
  kill(head) {
    if (!awake() || crowded('kill', 0.03)) return
    const t = now() + 0.02
    const o = out(0, 0.7, 0.14, 0.5)
    const crunch = driven(o)
    tone(o, t, 0.16, { freq: 130, to: 55, bend: 0.045, gain: 0.8 })
    noise(crunch, t, 0.07, { freq: rnd(1100, 1500), q: 0.8, gain: 0.5 })
    take(o, t, 'flesh', { gain: 1.2, rate: rnd(0.6, 0.72) })
    // The signature: one crisp tick, just behind the crunch.
    for (const [f, g] of [[2600, 0.16], [4100, 0.07]]) tone(o, t + 0.028, 0.11, { freq: f, gain: g * (head ? 1.6 : 1), attack: 0.002 })
    if (head) {
      tone(o, t + 0.03, 0.18, { type: 'triangle', freq: 1320, gain: 0.2 })
      tone(o, t + 0.09, 0.36, { type: 'triangle', freq: 1980, gain: 0.16 })
    } else tone(o, t + 0.07, 0.16, { type: 'triangle', freq: 660, to: 440, gain: 0.34 })
  },
  /** A zombie's voice, by type. Give its id and `choke` can cut it off. */
  groan(place, type = 'walker', id) {
    if (!awake() || place[1] < 0.03 || crowded('groan', 0.18)) return
    voice(type, place, now(), id)
  },
  /** It dies mid-word. */
  choke(place, type = 'walker', id) {
    if (!awake()) return
    const t = now()
    speaking.get(id)?.o.gain.setTargetAtTime(0, t, 0.02)
    speaking.delete(id)
    if (type === 'brute') fallen(place, t)
    if (crowded('choke', 0.09)) return
    const o = outside(place, { gain: 0.55 * recede(place[2]), dur: 0.6, round: true, echo: 0.2 })
    const rate = { runner: 1.2, leaper: 1.45, brute: 0.62 }[type] ?? 0.95
    take(o, t + 0.05, another('choke', ['choke-1', 'choke-2']), { rate: rate * rnd(0.92, 1.1) })
  },
  /** Turn around. A dry breath on your neck, then its voice. */
  behind(place, type = 'walker', id) {
    if (!awake()) return
    const t = now()
    const o = bus(null, 1.2)
    admit(o, 1.2, 0.6)
    o.connect(allRound(place[0], Math.min(place[3], -0.6)))
    if (take(o, t, 'breath', { rate: rnd(0.8, 0.95), gain: 1.3 })) take(o, t + 0.2, 'choke-2', { rate: rnd(0.8, 0.95), gain: 0.4 })
    else {
      const throat = bus(o, 0.7)
      sway(throat.gain, rnd(18, 24), 0.3, t + 0.4)
      noise(throat, t, 0.32, { freq: 1700, q: 0.9, gain: 1, attack: 0.16, sweep: 900 })
      noise(throat, t, 0.3, { freq: 620, q: 3, gain: 0.7, attack: 0.14, sweep: 420 })
    }
    tone(o, t, 0.25, { freq: 90, to: 40, gain: 0.7, attack: 0.01 })
    noise(o, t, 0.2, { freq: 2800, q: 9, gain: 0.12, attack: 0.03 })
    const [pan, , d, ahead] = place
    voice(type, [pan, 1 / (1 + d * 0.6 * 0.16), d * 0.6, ahead], t + 0.45, id)
    duck(4, 0.4, 4)
  },
  bruteStep(place) {
    if (!awake() || place[2] > 16) return
    const t = now()
    const o = outside(place, { gain: 1.5, dur: 0.4, bright: 6000 })
    const near = Math.max(0.2, 1 - place[2] / 18)
    // Half again above the thump, or small speakers play nothing.
    tone(driven(bus(o, 0.6)), t, 0.24, { freq: 95, to: 30, bend: 0.16, gain: near, attack: 0.003 })
    tone(o, t, 0.12, { type: 'triangle', freq: 190, to: 90, gain: 0.4 * near })
    take(o, t + 0.012, 'snow', { gain: 0.9 * near, rate: rnd(0.62, 0.78) })
    for (const f of [580, 1180]) tone(o, t + 0.02, 0.18, { freq: f * rnd(0.97, 1.03), gain: 0.05 })
    duck(3 * near, 0.12)
  },
  swipe(place) {
    if (!awake()) return
    const o = outside(place, { gain: 1.8, dur: 0.3, round: true })
    noise(o, now(), 0.16, { freq: 2400, q: 2.5, gain: 1, attack: 0.01, sweep: 550 })
    noise(o, now(), 0.2, { freq: 500, q: 1.5, gain: 0.7, attack: 0.03 })
  },
  hurt(dmg = 14) {
    if (!awake()) return
    const t = now()
    const o = inside(1.13)
    tone(driven(bus(o, 0.8)), t, 0.2, { freq: 140, to: 42, bend: 0.08, gain: 0.9, attack: 0.001 })
    noise(driven(bus(o, 0.75)), t, 0.09, { freq: 2100, q: 0.6, gain: 0.9, attack: 0.001 })
    take(o, t, 'flesh', { gain: 0.9, rate: 0.8 })
    if (dmg >= 20) tone(o, t + 0.03, 0.5, { freq: 3800, gain: 0.03, attack: 0.05 })
    bedTone.frequency.setTargetAtTime(700, t, 0.01)
    bedTone.frequency.setTargetAtTime(dread ? 900 : 20000, t + 0.3, 0.15)
    duck(6, 0.5, 6)
  },
  step(sprint) {
    if (!awake()) return
    const t = now()
    const o = out(rnd(-0.12, 0.12), sprint ? 0.3 : 0.2, 0.08, 0.2)
    noise(o, t, 0.09, { type: 'lowpass', freq: rnd(280, 460), gain: 0.6 })
    take(o, t, 'snow', { gain: 0.35, rate: rnd(1.05, 1.35) })
  },
  morse(pattern, freq = 760, gainV = 0.16, start = 0, o = out()) {
    let t = now() + start
    const unit = 0.07
    for (const c of pattern) {
      if (c === ' ') { t += unit * 3; continue }
      const len = c === '-' ? unit * 3 : unit
      tone(o, t, len, { type: 'sine', freq, gain: gainV, attack: 0.005 })
      t += len + unit
    }
  },
  staticBurst(dur = 0.4, gainV = 0.25, o = out(), t = now()) {
    noise(o, t, dur, { type: 'bandpass', freq: 1500, q: 0.7, gain: gainV, attack: 0.01 })
  },
  /** Dread arrives before they do. Every fifth wave gets the siren instead of the horn. */
  waveStart(n) {
    if (!awake()) return
    const t = now()
    const o = announce(0.5, 4, 0.75)
    tone(driven(bus(o, 0.5)), t, 0.9, { freq: 70, to: 32, bend: 0.6, gain: 0.9, attack: 0.01 })
    // A hollow toll, like a steel door across the ice.
    for (const [f, len, g] of [[196, 2.6, 0.2], [392 * 1.03, 1.9, 0.12], [196 * 2.76, 1.3, 0.09], [196 * 5.4, 0.6, 0.03]]) tone(o, t + 0.03, len, { freq: f, gain: g, attack: 0.003 })
    if (n % 5 === 0) return siren(t)
    const horn = filter('lowpass', 180, 2)
    horn.frequency.setValueAtTime(180, t)
    horn.frequency.exponentialRampToValueAtTime(950, t + 0.8)
    horn.frequency.exponentialRampToValueAtTime(240, t + 1.9)
    horn.connect(driven(bus(o, 0.42)))
    for (const f of [73.4, 73.9, 77.8, 55]) {
      const saw = ctx.createOscillator()
      saw.type = 'sawtooth'
      saw.frequency.value = f * rnd(0.996, 1.004)
      const g = bus(horn, 0.0001)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.35)
      g.gain.setValueAtTime(0.3, t + 1.1)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.3)
      saw.connect(g)
      saw.start(t)
      saw.stop(t + 2.4)
    }
    duck(5, 0.8)
  },
  /** A long breath out, straight into the waltz. */
  waveClear() {
    if (!awake()) return
    const t = now()
    const o = announce(0.6, 3, 0.75)
    tone(o, t, 0.8, { freq: 80, to: 45, bend: 0.7, gain: 0.42, attack: 0.01 })
    const bell = filter('lowpass', 2400)
    bell.connect(o)
    ;[440, 587.3, 523.3].forEach((f, i) => {
      const at = t + 0.12 + i * 0.3, len = i === 2 ? 2.2 : 1.1
      tone(bell, at, len, { type: 'triangle', freq: f, gain: 0.13, attack: 0.012, detune: radio.tape })
      tone(bell, at, len * 0.35, { freq: f * 2.76, gain: 0.03, detune: radio.tape })
    })
  },
  pickup() {
    if (!awake()) return
    const t = now()
    const o = out(0, 0.5, 0.15)
    ;[660, 880, 1320].forEach((f, i) => tone(o, t + i * 0.06, 0.18, { type: 'triangle', freq: f, gain: 0.3 }))
  },
  transmit() {
    if (!awake()) return
    const t = now()
    const o = announce(0.4, 2)
    ;[392, 494, 587, 784].forEach((f, i) => tone(o, t + i * 0.05, 1.4, { type: 'triangle', freq: f, gain: 0.108, attack: 0.04 }))
    this.morse('... --- ...', 1040, 0.06, 0.2, o)
  },
  /** You fall. */
  down() {
    if (!awake()) return
    const t = now()
    const o = inside(0.6)
    tone(o, t, 0.9, { type: 'triangle', freq: 260, to: 60, gain: 0.35 })
    // Knees, then the rest of you, on frozen ground.
    tone(driven(bus(o, 1)), t, 0.3, { freq: 110, to: 35, bend: 0.18, gain: 1, attack: 0.002 })
    take(o, t, 'flesh', { rate: 0.55, gain: 1.6 })
    take(o, t + 0.09, 'snow', { rate: 0.7, gain: 0.8 })
    tone(o, t + 0.05, 0.25, { freq: 3600, gain: 0.05, attack: 0.02 })
    duck(6, 0.6, 4)
  },
  /** You get up. */
  revive() {
    if (!awake()) return
    tone(out(0, 0.5, 0.2, 0.6), now(), 0.5, { type: 'triangle', freq: 330, to: 880, gain: 0.3 })
  },
  /** A friend falls: their radio breaks up, the mic hits the snow, and two falling tones carry over the fight. */
  mateDown(place) {
    if (!awake()) return
    const t = now()
    const [pan, , d, ahead] = place
    // Bad news has to arrive however far away they are.
    const near = [pan, Math.max(0.6, place[1]), Math.min(d, 8), ahead]
    const o = outside(near, { gain: 5, dur: 1.4, echo: 0.35, bright: 14000 })
    noise(o, t, 0.05, { freq: 2100, q: 0.8, gain: 0.7, attack: 0.002 })
    tone(o, t + 0.04, 0.22, { freq: 95, to: 45, gain: 0.8 })
    const set = filter('bandpass', 1300, 0.4)
    set.connect(o)
    // Sent twice, in case a shotgun covers the first.
    for (const [f, at] of [[880, 0.12], [622, 0.32], [880, 0.62], [622, 0.82]]) {
      tone(set, t + at, 0.24, { type: 'triangle', freq: f, gain: 0.7, attack: 0.008 })
      tone(set, t + at, 0.22, { type: 'square', freq: f, gain: 0.22, attack: 0.008 })
    }
    duck(4, 1, 5)
    // Its first two tones need more room still.
    dip(gunsOut, 3, 0.6)
  },
  /** One beep from a friend who is still down. Follow it. */
  mateBeacon(place) {
    if (!awake()) return
    const o = outside([place[0], Math.max(0.45, place[1]), Math.min(place[2], 12), place[3]], { gain: 0.67, dur: 0.3, round: true })
    tone(o, now(), 0.16, { type: 'triangle', freq: 1050, gain: 0.7, attack: 0.006 })
  },
  /** They bled out. The line goes flat, then to noise. */
  mateLost(place) {
    if (!awake()) return
    const o = outside([place[0], Math.max(0.5, place[1]), Math.min(place[2], 10), place[3]], { gain: 1.45, dur: 1.2, bright: 14000 })
    const t = now()
    // A carrier with nobody on it, held level, then the squelch closes.
    const line = bus(o, 0)
    line.gain.setTargetAtTime(0.5, t, 0.008)
    line.gain.setTargetAtTime(0, t + 0.75, 0.003)
    tone(line, t, 2.5, { type: 'triangle', freq: 720, gain: 1, attack: 0.005 })
    noise(o, t + 0.75, 0.04, { freq: 2100, q: 0.7, gain: 1.4, attack: 0.001 })
    duck(3, 0.8, 2)
  },
  heartbeat() {
    if (!awake()) return
    const t = now()
    // A little harder while you are shooting over it.
    const o = inside(t - firedAt < 0.5 ? 1.34 : 1.06)
    for (const [at, f, to, len, g] of [[0, 100, 42, 0.16, 0.9], [0.15, 82, 38, 0.2, 0.62]]) {
      tone(o, t + at, len, { freq: f, to, gain: g })
      // Small speakers can't play a heart. They can play the knock of it.
      tone(o, t + at, 0.08, { type: 'triangle', freq: f * 3, to: f * 1.6, gain: g * 0.75 })
    }
    noise(o, t + 0.03, 0.28, { freq: 250, q: 0.8, gain: 0.1, attack: 0.06 })
  },
  death() {
    if (!awake()) return
    const t = now()
    const o = announce(0.6, 4)
    noise(o, t, 2.6, { type: 'bandpass', freq: 700, q: 0.6, gain: 0.3, attack: 0.6, sweep: 180 })
    tone(driven(bus(o, 0.35)), t, 2.8, { type: 'triangle', freq: 55, to: 36, gain: 0.6, attack: 0.1 })
    tone(o, t + 0.1, 2.4, { type: 'triangle', freq: 220, to: 104, gain: 0.12, attack: 0.3 })
  },
  /** Studio pips before a run goes on air: three short, then a long one. */
  onAir(left) {
    if (!awake()) return
    tone(station(0.7, 0.6), now(), left ? 0.1 : 0.45, { freq: left ? 1000 : 1200, gain: 0.35, attack: 0.004 })
  },
  /** The results are up. The station says goodnight. */
  signOff() {
    if (!awake()) return
    const o = station(0.6, 2)
    for (const [i, f] of [440, 349.2, 293.7].entries()) tone(o, now() + i * 0.24, i === 2 ? 1.2 : 0.4, { type: 'triangle', freq: f, gain: 0.4, attack: 0.02 })
  },
  ui() {
    if (!awake()) return
    tone(out(0, 0.3, 0), now(), 0.04, { type: 'triangle', freq: 1400, gain: 0.16 })
  },
  buy() {
    if (!awake()) return
    const t = now()
    const o = out(0, 0.55, 0.15, 0.4)
    const warm = filter('lowpass', 3500)
    warm.connect(o)
    for (const f of [1800, 3800]) noise(o, t, 0.035, { freq: f, q: 3, gain: 0.22, attack: 0.001 })
    tone(warm, t + 0.01, 0.06, { type: 'square', freq: 1250, gain: 0.18 })
    tone(warm, t + 0.08, 0.3, { type: 'triangle', freq: 1870, gain: 0.27 })
    tone(o, t, 0.2, { freq: 110, to: 60, gain: 0.5 })
  },
  deny() {
    if (!awake()) return
    const t = now()
    const o = out(0, 0.45)
    tone(o, t, 0.09, { type: 'triangle', freq: 220, gain: 0.4 })
    tone(o, t + 0.11, 0.12, { type: 'triangle', freq: 165, gain: 0.4 })
  },
  shock(place) {
    if (!awake()) return
    const t = now()
    const o = outside(place, { gain: 0.8, dur: 1 })
    tone(o, t, 0.6, { freq: 90, to: 32, gain: 0.9 })
    noise(o, t, 0.5, { type: 'bandpass', freq: 300, q: 0.8, gain: 0.5, sweep: 2600 })
    tone(o, t + 0.05, 0.9, { type: 'triangle', freq: 660, to: 990, gain: 0.12, attack: 0.05 })
  },
  /** A leaper winds up. The rise lasts 0.3 seconds and ends where `leaperShriek` begins. */
  leaperCoil(place) {
    if (!awake()) return
    const o = outside(place, { gain: 0.9, dur: 0.5, round: true, echo: 0.2 })
    const throat = filter('bandpass', 1300, 1.2)
    throat.connect(filter('peaking', 2700, 0.9, 2)).connect(o)
    duck(3, 0.6, 2)
    tone(throat, now(), 0.36, { type: 'sawtooth', freq: 300, to: 1300, bend: 0.3, gain: 0.5, attack: 0.2 })
    take(o, now(), 'choke-1', { rate: 1.5, gain: 0.5 })
  },
  /** It has picked its landing spot. This is the cue to turn back, so it cuts through gunfire. */
  leaperShriek(place, mine) {
    if (!awake()) return
    const [pan, vol, d, ahead] = place
    // Always clear, wherever it is: missing this one costs you.
    const o = outside([pan, Math.max(0.75, vol), Math.min(d, 4), Math.max(-0.3, ahead)], { gain: mine ? 2 : 1.4, dur: 0.7, round: true, bright: 12000 })
    take(o, now(), 'runner-1', { rate: rnd(1.25, 1.35) })
    take(o, now(), 'runner-3', { rate: rnd(1.4, 1.5), gain: 0.6 })
    const edge = filter('lowpass', 2600)
    edge.connect(o)
    tone(edge, now(), 0.28, { type: 'sawtooth', freq: 1750, to: 900, gain: 0.12, attack: 0.004 })
    duck(6, 0.45, mine ? 7 : 4)
  },
  leaperLand(place) {
    if (!awake()) return
    const o = outside(place, { gain: 1.1, dur: 0.4 })
    tone(o, now(), 0.16, { freq: 110, to: 45, gain: 0.8 })
    take(o, now(), 'snow', { rate: 0.8, gain: 1.2 })
  },
  /** The Lineman's boots. Heavier than a brute, with his tools shaking. */
  linemanStep(place) {
    if (!awake() || place[2] > 30) return
    const o = outside(place, { gain: 2, dur: 0.6, bright: 7000 })
    const near = Math.max(0.35, 1 - place[2] / 32)
    tone(driven(bus(o, 0.7)), now(), 0.34, { freq: 80, to: 27, bend: 0.2, gain: near, attack: 0.003 })
    tone(o, now(), 0.16, { type: 'triangle', freq: 160, to: 75, gain: 0.45 * near })
    take(o, now() + 0.01, 'snow', { rate: 0.5, gain: near })
    take(o, now() + 0.07, 'rifle-bolt', { rate: rnd(0.45, 0.6), gain: 0.3 * near })
    duck(4 * near, 0.15)
  },
  linemanRoar(place, id) {
    if (!awake()) return
    voice('brute', [place[0], Math.max(0.6, place[1]), Math.min(place[2], 5), place[3]], now(), id)
    duck(4, 0.8)
  },
  /** His transformer winds up for `seconds`, then cuts dead: he has locked on. Call the result to stop it early. */
  linemanAim(place, seconds) {
    if (!awake()) return () => {}
    const t = now(), end = t + seconds
    const o = outside([place[0], Math.max(0.6, place[1]), Math.min(place[2], 8), place[3]], { gain: 0.6, dur: seconds, round: true })
    const swell = bus(o, 0)
    const feed = filter('lowpass', 1800)
    feed.connect(swell)
    swell.gain.setValueAtTime(0.05, t)
    swell.gain.exponentialRampToValueAtTime(0.5, end - 0.02)
    swell.gain.linearRampToValueAtTime(0, end)
    for (const [type, k, g] of [['sawtooth', 1, 0.6], ['square', 2.01, 0.25], ['sine', 0.5, 0.6]]) {
      const w = ctx.createOscillator()
      w.type = type
      w.frequency.setValueAtTime(120 * k, t)
      w.frequency.exponentialRampToValueAtTime(330 * k, end)
      w.connect(bus(feed, g))
      w.start(t)
      w.stop(end + 0.05)
    }
    return () => swell.gain.setTargetAtTime(0, now(), 0.02)
  },
  /** He hits something that doesn't move. */
  linemanCrash(place) {
    if (!awake()) return
    const t = now()
    const o = outside([place[0], Math.max(0.6, place[1]), place[2], place[3]], { gain: 1.2, dur: 1.6, bright: 11000, echo: 0.5 })
    tone(driven(bus(o, 0.6)), t, 0.4, { freq: 100, to: 32, gain: 1, attack: 0.001 })
    for (const [f, len, g] of [[310, 1.2, 0.3], [487, 0.9, 0.24], [823, 0.7, 0.18], [1370, 0.45, 0.12], [2210, 0.25, 0.08]]) tone(o, t, len, { freq: f * rnd(0.98, 1.02), gain: g, attack: 0.001 })
    noise(driven(bus(o, 0.4)), t, 0.12, { freq: 900, q: 0.6, gain: 1, attack: 0.001 })
    // The breaker on his back pops and spits.
    for (let i = 0; i < 6; i++) noise(o, t + 0.12 + i * rnd(0.05, 0.1), 0.03, { freq: rnd(2000, 3400), q: 1.5, gain: i ? rnd(0.15, 0.4) : 0.8, attack: 0.001 })
    tone(o, t + 0.12, 0.35, { type: 'square', freq: 120, to: 60, gain: 0.2 })
    duck(6, 0.4)
  },
  /** Metal settling somewhere in the dark. */
  creak(place) {
    if (!awake()) return
    const o = outside(place, { gain: 0.35, dur: 1.5, bright: 5000, echo: 0.8 })
    let t = now()
    const f = rnd(240, 420)
    for (let i = 0; i < 9; i++) {
      for (const [k, g] of [[1, 0.3], [2.3, 0.16], [3.9, 0.06]]) tone(o, t, 0.1, { freq: f * k * (1 + i * 0.018), gain: g * rnd(0.4, 1), attack: 0.006 })
      t += rnd(0.03, 0.12)
    }
  },
  respawn() {
    if (!awake()) return
    // Its own voice: the wave clears in the same instant, and would cut it off.
    const o = out(0, 0.9, 0.2, 1)
    this.staticBurst(0.25, 0.1, o)
    this.morse('.-.', 980, 0.1, 0.25, o)
  },
}

/** Tools for a sound that lives with its own feature. docs/building.md shows how to use them. */
const kit = {
  now, rnd, pick, another, crowded,
  // Where it comes from.
  out, outside, inside, station, announce,
  // What it is made of.
  noise, tone, take, voice, voices: VOICES,
  // What shapes it.
  bus, filter, driven, send, sway, duck,
  get room() { return room }, get hall() { return hall },
}
/** Add sounds to `sfxPlay`. Each one gets the kit first, then whatever its caller passes. */
export function addSounds(sounds) {
  for (const [name, play] of Object.entries(sounds)) {
    if (sfxPlay[name]) throw new Error('There is already a sound called ' + name)
    sfxPlay[name] = (...args) => { if (awake()) play(kit, ...args) }
  }
}

function startAmbience() {
  const t = now()
  const wind = filter('peaking', 265, 1.1, -3)
  wind.connect(bus(amb, 0.6))
  // Rumble, moving separately in each ear.
  for (const [pan, rate, hz] of [[-0.9, 1, 0.07], [0.9, 0.93, 0.11]]) {
    const level = ctx.createGain()
    level.gain.value = 0.72
    sway(level.gain, hz, 0.28)
    const p = ctx.createStereoPanner()
    p.pan.value = pan
    pinkSource(rate).connect(filter('lowpass', 230)).connect(filter('lowpass', 230)).connect(level).connect(p).connect(wind)
  }
  // Two howls that wander in pitch and swell at their own pace.
  for (const [pan, rate, low, high, q, drift, swell] of [[-0.55, 0.97, 260, 540, 8, 0.043, 0.061], [0.6, 1.04, 420, 780, 9, 0.031, 0.083]]) {
    const band = filter('bandpass', (low + high) / 2, q)
    sway(band.frequency, drift, (high - low) * 0.3)
    sway(band.frequency, drift * 2.7, (high - low) * 0.18)
    const level = ctx.createGain()
    level.gain.value = 2
    sway(level.gain, swell, 1.1)
    sway(level.gain, swell * 2.3, 0.7)
    const p = ctx.createStereoPanner()
    p.pan.value = pan
    pinkSource(rate).connect(band).connect(filter('lowpass', 1100)).connect(level).connect(p).connect(wind)
  }
  // Echo from the bed, so it follows the ambience level and dips with everything else.
  send(bedTone, hall, 0.4)
  // The generator, more felt than heard.
  const hum = ctx.createOscillator()
  hum.type = 'triangle'
  hum.frequency.value = 60
  const level = ctx.createGain()
  level.gain.value = 0.045
  hum.connect(filter('lowpass', 240)).connect(level).connect(amb)
  hum.start(t)
}

const muffled = (dest, freq) => {
  const f = filter('lowpass', freq)
  f.connect(dest)
  return f
}

let held = 0
let firedAt = -9
let friendAt = -9
let burstAt = -9
/** How far a held burst sits back. The compressor gives most of it back, so the last step is a big one. */
const EASE = [1, 0.84, 0.54]
/** Two guns at once are harsh where the ear is keenest, so take a little off there. */
const overlap = on => gunEdge.gain.setTargetAtTime(on ? -4 : 0, now(), 0.03)
let lastShot = null
/** Play a recipe. `edge` trims the harsh band in dB. `far` leaves out what only the shooter would hear. */
function playGun(gun, o, edge = 0, far = false) {
  const t = now()
  // Every shot is a little different. A hose of identical shots is the giveaway.
  const pitch = rnd(0.96, 1.04), colour = rnd(0.9, 1.1)
  // The gun's own shape, then the easing off of a long burst.
  const body = bus()
  let last = body
  for (const [freq, q, gain] of gun.eq ?? []) last = last.connect(filter('peaking', freq, q, gain))
  last.connect(filter('peaking', 3400, 0.9, edge)).connect(o)
  const bite = driven(body), tint = filter('lowpass', 9000 * colour)
  tint.connect(body)
  for (const { n, name, at = 0, dur, drive, near, dull, ...sound } of gun.layers) {
    if (near && far) continue
    const dest = drive ? bite : body
    if (n === 'take') take(dull ? muffled(tint, dull) : tint, t + at, name, { ...sound, rate: (sound.rate ?? 1) * pitch })
    else if (n === 'noise') noise(dest, t + at, dur, { ...sound, freq: sound.freq * colour, sweep: (sound.sweep ?? 0) * colour })
    else tone(dest, t + at, dur, { ...sound, freq: sound.freq * pitch, to: (sound.to ?? 0) * pitch })
  }
}

/** A hand-cranked siren across the ice: slow to rise, slow to die, mostly echo. */
function siren(t) {
  const horn = filter('highpass', 320)
  const o = out(-0.15, 0.145, 0, 7)
  horn.connect(filter('peaking', 950, 1, 4)).connect(filter('lowpass', 2000)).connect(driven(o))
  send(o, hall, 1.1)
  o.connect(slapback(1700, 0.55, [[0.14, -0.9], [0.23, 0.9]]))
  const blow = bus(horn, 0)
  blow.gain.setValueAtTime(0.0001, t)
  blow.gain.exponentialRampToValueAtTime(0.42, t + 0.9)
  blow.gain.setValueAtTime(0.42, t + 3.4)
  blow.gain.exponentialRampToValueAtTime(0.0001, t + 6.2)
  sway(blow.gain, 15, 0.05, t + 6)
  for (const [type, k] of [['sawtooth', 1], ['triangle', 1.006]]) {
    const w = ctx.createOscillator()
    w.type = type
    w.frequency.setValueAtTime(150 * k, t)
    w.frequency.exponentialRampToValueAtTime(440 * k, t + 1.8)
    w.frequency.setValueAtTime(440 * k, t + 3.2)
    w.frequency.exponentialRampToValueAtTime(165 * k, t + 5.7)
    w.connect(blow)
    w.start(t)
    w.stop(t + 6.3)
  }
}

/** Bring the tower's music up. `wow` is how badly the tape wobbles, in cents. */
export function radioOn(wow) {
  if (!ctx) return
  radio.on = true
  const t = now()
  radio.sag.offset.cancelScheduledValues(t)
  radio.sag.offset.setValueAtTime(0, t)
  radio.wow.gain.value = wow
  radio.level.gain.cancelScheduledValues(t)
  radio.level.gain.setTargetAtTime(1.78, t, 0.5)
}

/** The set loses power: the tune sags and a relay clicks. Before dead air the wind drops too. */
export function radioOff(silence = false) {
  if (!ctx) return
  if (silence) amb.gain.setTargetAtTime(ambLevel * 0.5, now(), 0.2)
  if (!radio.on) return
  radio.on = false
  const t = now()
  radio.sag.offset.setTargetAtTime(-1400, t, 0.16)
  radio.level.gain.cancelScheduledValues(t)
  radio.level.gain.setTargetAtTime(0, t + 0.08, 0.09)
  if (!awake()) return
  const o = out(radio.pan.pan.value, 0.35, 0.3, 0.6)
  noise(o, t + 0.3, 0.02, { freq: 1300, q: 2, gain: 0.6 })
  tone(o, t + 0.3, 0.05, { freq: 240, to: 110, gain: 0.5 })
}

/** The wind comes back after dead air. */
export function windBack() {
  if (amb) amb.gain.setTargetAtTime(ambLevel, now(), 0.6)
}

/** Keep the radio where the tower is as the player turns. */
export function aimRadio(pan) {
  if (radio) for (const set of [radio, tannoy]) set.pan.pan.setTargetAtTime(pan * 0.8, now(), 0.08)
}

/** Queue one note of the waltz, `delay` seconds from now. */
export function radioNote({ part, midi, len }, beat, delay) {
  if (!awake()) return
  const t = now() + Math.max(0, delay), freq = pitchOf(midi), detune = radio.tape
  if (part === 'melody') {
    tone(radio.input, t, len * beat + 0.25, { type: 'triangle', freq, gain: 0.45, attack: 0.02, detune })
    tone(radio.input, t, len * beat * 0.6, { freq: freq * 2, gain: 0.13, attack: 0.012, detune })
  } else if (part === 'bass') tone(radio.input, t, 0.7, { type: 'triangle', freq, gain: 0.36, attack: 0.012, detune })
  else tone(radio.input, t, 0.35, { type: 'triangle', freq, gain: 0.12, attack: 0.012, detune })
}

/** A soft crackle between stations. */
export function radioCrackle() {
  if (awake()) noise(radio.input, now(), rnd(0.05, 0.18), { freq: rnd(900, 1600), q: 1, gain: rnd(0.02, 0.05), attack: 0.02 })
}

/** One half beat of the music under a wave. `heat` runs from 0 to 1 and brings in more of it. */
export function pulse(midi, half, heat) {
  if (!awake()) return
  const t = now()
  if (heat > 0.25) {
    const low = filter('lowpass', 180)
    low.connect(music)
    tone(low, t, 0.3, { type: 'triangle', freq: pitchOf(midi), gain: 0.55 * heat, attack: 0.008 })
  }
  if (heat > 0.5) noise(panner(half % 2 ? 0.7 : -0.7, music), t, 0.05, { freq: half % 4 === 3 ? 3100 : 2500, q: 6, gain: 0.3 * heat, attack: 0.003 })
  if (heat > 0.75 && half % 8 === 0) {
    for (const [m, pan] of [[62, -0.7], [63, 0.7], [69, 0]]) {
      const bow = filter('lowpass', 1400)
      bow.connect(panner(pan, music))
      tone(bow, t, 3.4, { type: 'sawtooth', freq: pitchOf(m), gain: 0.035 * heat, attack: 1.4 })
    }
  }
}

/** A slow sine that nudges `param` up and down by `depth`. */
function sway(param, hz, depth, stop = 0) {
  const o = ctx.createOscillator()
  o.frequency.value = hz
  o.connect(bus(null, depth)).connect(param)
  o.start()
  if (stop) o.stop(stop)
}

function filter(type, freq, q = 0.7, gain = 0) {
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = q
  f.gain.value = gain
  return f
}

function pinkSource(rate) {
  const src = ctx.createBufferSource()
  src.buffer = pinkBuf
  src.loop = true
  src.playbackRate.value = rate
  src.start(now(), Math.random() * 6)
  return src
}

function startUplinkHum() {
  uplinkOsc = ctx.createOscillator()
  uplinkOsc.type = 'triangle'
  uplinkOsc.frequency.value = 220
  uplinkGain = bus(sfx, 0)
  uplinkOsc.connect(filter('lowpass', 900)).connect(uplinkGain)
  uplinkOsc.start()
}

export function setUplink(active, charge) {
  if (!uplinkOsc) return
  uplinkOsc.frequency.setTargetAtTime(180 + charge * 260, ctx.currentTime, 0.1)
  uplinkGain.gain.setTargetAtTime(active ? 0.05 : 0, ctx.currentTime, 0.15)
}

const LOCK_ON = [330, 330, 440, 440, 550, 550, 660, 660]
let locked = 0
/** The radio finds a signal as someone is helped up: paired pips that climb in steps. 0 when nobody is. */
export function setRescue(progress) {
  const step = Math.min(LOCK_ON.length, Math.ceil(progress * LOCK_ON.length))
  if (step > locked && awake()) {
    const o = out(0, 0.5, 0.25, 0.3), set = filter('bandpass', 1000, 0.5), t = now(), freq = LOCK_ON[step - 1]
    set.connect(o)
    tone(set, t, 0.15, { type: 'square', freq, gain: 0.3, attack: 0.006 })
    tone(set, t, 0.18, { type: 'triangle', freq: freq * 2, gain: 0.5, attack: 0.006 })
    noise(set, t, 0.025, { freq: 1800, gain: 0.25 })
  }
  locked = step
}
