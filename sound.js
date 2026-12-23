let ctx = null
let master = null
let sfx = null
let amb = null
let noiseBuf = null
let volume = 0.8
let ambLevel = 0.6
let uplinkOsc = null
let uplinkGain = null

/** Turn sound on. Browsers allow this only during a click or key press. */
export function initAudio() {
  prepareAudio()
  if (ctx?.state === 'suspended') ctx.resume()
}

/** Building the sound system can block for 200 ms, so do it while nobody is waiting on a click. */
export function prepareAudio() {
  if (ctx) return
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return
  ctx = new AC()
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -14
  comp.knee.value = 10
  comp.ratio.value = 5
  comp.attack.value = 0.003
  comp.release.value = 0.2
  master = ctx.createGain()
  master.gain.value = volume
  master.connect(comp).connect(ctx.destination)
  sfx = ctx.createGain()
  sfx.connect(master)
  amb = ctx.createGain()
  amb.gain.value = 0
  amb.gain.setTargetAtTime(ambLevel, ctx.currentTime, 1.2)
  amb.connect(master)
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const d = noiseBuf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  startAmbience()
  startUplinkHum()
}

export function setVolume(v) {
  volume = v
  if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05)
}

export function setAmbience(level) {
  ambLevel = level
  if (amb) amb.gain.setTargetAtTime(level, ctx.currentTime, 0.8)
}

const now = () => ctx.currentTime
const lastPlayed = {}
/** True when the same sound started too recently for another copy to add anything but noise. */
function crowded(name, gap) {
  const t = now()
  if (t - (lastPlayed[name] ?? -1) < gap) return true
  lastPlayed[name] = t
  return false
}
let announcement = null
/** Radio calls and jingles share one voice. A new one fades out whatever was still playing. */
function announce() {
  if (announcement) announcement.gain.setTargetAtTime(0, now(), 0.05)
  announcement = out(0, 1)
  return announcement
}
const rnd = (a, b) => a + Math.random() * (b - a)

function out(pan = 0, gain = 1) {
  const g = ctx.createGain()
  g.gain.value = gain
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner()
    p.pan.value = Math.max(-1, Math.min(1, pan))
    g.connect(p).connect(sfx)
  } else g.connect(sfx)
  return g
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
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(gain, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(f).connect(g).connect(dest)
  src.start(t, Math.random() * 1.5)
  src.stop(t + dur + 0.05)
}

function tone(dest, t, dur, { type = 'sine', freq = 440, to = 0, gain = 0.5, attack = 0.004 } = {}) {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(gain, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(dest)
  o.start(t)
  o.stop(t + dur + 0.05)
}

export const sfxPlay = {
  shot(power = 1) {
    if (!ctx) return
    const t = now()
    const o = out(0, 0.9)
    const k = rnd(0.93, 1.07)
    noise(o, t, 0.07, { type: 'highpass', freq: 2400 * k, gain: 0.55 * power })
    noise(o, t, 0.12, { type: 'bandpass', freq: 1100 * k, q: 0.8, gain: 0.9 * power })
    tone(o, t, 0.13, { freq: 165 * k, to: 42, gain: 0.9 * power })
    noise(o, t + 0.03, 0.45, { type: 'lowpass', freq: 700, gain: 0.16 * power, attack: 0.02 })
  },
  remoteShot(pan, vol) {
    if (!ctx || vol < 0.02 || crowded('remoteShot', 0.04)) return
    const t = now()
    const o = out(pan, vol * 0.7)
    noise(o, t, 0.1, { type: 'bandpass', freq: 900, q: 0.7, gain: 0.8 })
    tone(o, t, 0.1, { freq: 130, to: 45, gain: 0.6 })
  },
  empty() {
    if (!ctx) return
    const t = now()
    const o = out(0, 0.5)
    tone(o, t, 0.03, { type: 'square', freq: 1900, gain: 0.25 })
    tone(o, t + 0.07, 0.03, { type: 'square', freq: 1500, gain: 0.18 })
  },
  reload(duration) {
    if (!ctx) return
    const t = now()
    const o = out(0.15, 0.6)
    tone(o, t + 0.05, 0.05, { type: 'square', freq: 700, to: 300, gain: 0.3 })
    noise(o, t + 0.12, 0.18, { type: 'bandpass', freq: 3000, q: 2, gain: 0.25, sweep: 1500 })
    tone(o, t + duration * 0.62, 0.05, { type: 'square', freq: 520, to: 260, gain: 0.35 })
    noise(o, t + duration * 0.62, 0.08, { type: 'highpass', freq: 3500, gain: 0.3 })
    tone(o, t + duration * 0.9, 0.06, { type: 'square', freq: 900, to: 380, gain: 0.32 })
    noise(o, t + duration * 0.9, 0.12, { type: 'bandpass', freq: 2200, q: 3, gain: 0.3 })
  },
  hit(head) {
    if (!ctx) return
    const t = now()
    const o = out(0, 0.55)
    if (head) {
      tone(o, t, 0.28, { freq: 2650, gain: 0.32 })
      tone(o, t, 0.2, { freq: 3980, gain: 0.18 })
      noise(o, t, 0.08, { type: 'lowpass', freq: 500, gain: 0.5 })
    } else {
      tone(o, t, 0.05, { type: 'triangle', freq: 1500, gain: 0.25 })
      noise(o, t, 0.06, { type: 'lowpass', freq: 380, gain: 0.45 })
    }
  },
  kill(head) {
    if (!ctx || crowded('kill', 0.03)) return
    const t = now()
    const o = out(0, 0.6)
    tone(o, t, 0.24, { freq: 125, to: 44, gain: 0.8 })
    noise(o, t, 0.2, { type: 'lowpass', freq: 600, gain: 0.5, sweep: 150 })
    if (head) {
      noise(o, t, 0.07, { type: 'highpass', freq: 5200, gain: 0.16 })
      tone(o, t + 0.02, 0.16, { type: 'triangle', freq: 1320, gain: 0.2 })
      tone(o, t + 0.08, 0.36, { type: 'triangle', freq: 1980, gain: 0.17 })
    } else tone(o, t + 0.02, 0.1, { type: 'triangle', freq: 990, gain: 0.22 })
  },
  groan(pan, vol, pitch = 1) {
    if (!ctx || vol < 0.03 || crowded('groan', 0.18)) return
    const t = now()
    const dur = rnd(0.8, 1.5)
    const o = out(pan, vol * 0.5)
    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    const base = rnd(70, 105) * pitch
    osc.frequency.setValueAtTime(base * 1.25, t)
    osc.frequency.exponentialRampToValueAtTime(base * 0.75, t + dur)
    const lfo = ctx.createOscillator()
    lfo.frequency.value = rnd(4, 8)
    const lfoG = ctx.createGain()
    lfoG.gain.value = base * 0.08
    lfo.connect(lfoG).connect(osc.frequency)
    const f1 = ctx.createBiquadFilter()
    f1.type = 'bandpass'
    f1.frequency.setValueAtTime(rnd(450, 700), t)
    f1.frequency.linearRampToValueAtTime(rnd(300, 500), t + dur)
    f1.Q.value = 4
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.9, t + 0.15)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    osc.connect(f1).connect(g).connect(o)
    noise(o, t, dur, { type: 'bandpass', freq: 900, q: 1.5, gain: 0.12, attack: 0.2 })
    osc.start(t)
    lfo.start(t)
    osc.stop(t + dur + 0.05)
    lfo.stop(t + dur + 0.05)
  },
  swipe(pan, vol) {
    if (!ctx) return
    const t = now()
    const o = out(pan, vol)
    noise(o, t, 0.22, { type: 'bandpass', freq: 600, q: 2, gain: 0.5, sweep: 2400, attack: 0.05 })
  },
  hurt() {
    if (!ctx) return
    const t = now()
    const o = out(0, 0.8)
    tone(o, t, 0.25, { freq: 95, to: 38, gain: 0.9 })
    noise(o, t, 0.2, { type: 'lowpass', freq: 420, gain: 0.7 })
    tone(o, t + 0.02, 0.7, { freq: 3100, gain: 0.035, attack: 0.05 })
  },
  step(sprint) {
    if (!ctx) return
    const t = now()
    const o = out(rnd(-0.1, 0.1), sprint ? 0.32 : 0.22)
    noise(o, t, 0.09, { type: 'lowpass', freq: rnd(280, 460), gain: 0.8 })
    noise(o, t + 0.01, 0.05, { type: 'bandpass', freq: 2600, q: 2, gain: 0.08 })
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
  staticBurst(dur = 0.4, gainV = 0.25, o = out()) {
    const t = now()
    noise(o, t, dur, { type: 'bandpass', freq: 2200, q: 0.6, gain: gainV, attack: 0.01 })
    noise(o, t, dur * 0.8, { type: 'highpass', freq: 5000, gain: gainV * 0.5, attack: 0.01 })
  },
  waveStart(n) {
    if (!ctx) return
    const t = now()
    const o = announce()
    this.staticBurst(0.35, 0.22, o)
    this.morse(n % 5 === 0 ? '-.-- -.--' : '.-- .-', 820, 0.13, 0.35, o)
    tone(o, t + 0.2, 1.6, { type: 'sawtooth', freq: 55, gain: 0.125, attack: 0.3 })
    tone(o, t + 0.2, 1.6, { type: 'sawtooth', freq: 82.4, gain: 0.08, attack: 0.3 })
  },
  waveClear() {
    if (!ctx) return
    const t = now()
    const o = announce()
    ;[523, 659, 784].forEach((f, i) => tone(o, t + i * 0.11, 0.3, { type: 'triangle', freq: f, gain: 0.15 }))
    tone(o, t + 0.33, 1.1, { type: 'triangle', freq: 1046, gain: 0.15, attack: 0.01 })
    tone(o, t + 0.33, 1.2, { freq: 131, gain: 0.2, attack: 0.02 })
    this.morse('-.-.', 900, 0.08, 1.1, o)
  },
  pickup() {
    if (!ctx) return
    const t = now()
    const o = out(0, 0.5)
    ;[660, 880, 1320].forEach((f, i) => tone(o, t + i * 0.06, 0.18, { type: 'triangle', freq: f, gain: 0.3 }))
  },
  transmit() {
    if (!ctx) return
    const t = now()
    const o = announce()
    ;[392, 494, 587, 784].forEach((f, i) => tone(o, t + i * 0.05, 1.4, { type: 'triangle', freq: f, gain: 0.108, attack: 0.04 }))
    this.morse('... --- ...', 1040, 0.08, 0.2, o)
  },
  down() {
    if (!ctx) return
    const t = now()
    const o = out(0, 0.6)
    tone(o, t, 0.9, { type: 'sawtooth', freq: 300, to: 70, gain: 0.25 })
    this.staticBurst(0.6, 0.2)
  },
  revive() {
    if (!ctx) return
    const t = now()
    const o = out(0, 0.5)
    tone(o, t, 0.5, { type: 'triangle', freq: 330, to: 880, gain: 0.3 })
  },
  heartbeat() {
    if (!ctx) return
    const t = now()
    const o = out(0, 0.7)
    tone(o, t, 0.12, { freq: 62, to: 40, gain: 0.8 })
    tone(o, t + 0.2, 0.12, { freq: 55, to: 38, gain: 0.55 })
  },
  death() {
    if (!ctx) return
    const t = now()
    const o = out(0, 0.9)
    noise(o, t, 2.6, { type: 'bandpass', freq: 2000, q: 0.4, gain: 0.35, attack: 0.6 })
    tone(o, t, 2.8, { type: 'sawtooth', freq: 48, gain: 0.3, attack: 0.2 })
    tone(o, t + 0.1, 2.2, { freq: 1000, gain: 0.05, attack: 0.3 })
  },
  ui() {
    if (!ctx) return
    tone(out(0, 0.3), now(), 0.04, { type: 'square', freq: 1400, gain: 0.12 })
  },
  buy() {
    if (!ctx) return
    const t = now()
    const o = out(0, 0.55)
    tone(o, t, 0.06, { type: 'square', freq: 1250, gain: 0.18 })
    tone(o, t + 0.07, 0.3, { type: 'triangle', freq: 1870, gain: 0.25 })
    noise(o, t + 0.02, 0.25, { type: 'bandpass', freq: 5200, q: 3, gain: 0.12 })
    tone(o, t, 0.2, { freq: 110, to: 60, gain: 0.5 })
  },
  deny() {
    if (!ctx) return
    const t = now()
    const o = out(0, 0.45)
    tone(o, t, 0.09, { type: 'square', freq: 220, gain: 0.2 })
    tone(o, t + 0.11, 0.12, { type: 'square', freq: 165, gain: 0.2 })
  },
  shock(pan = 0, vol = 1) {
    if (!ctx) return
    const t = now()
    const o = out(pan, vol)
    tone(o, t, 0.6, { freq: 90, to: 32, gain: 0.9 })
    noise(o, t, 0.5, { type: 'bandpass', freq: 300, q: 0.8, gain: 0.6, sweep: 3800 })
    tone(o, t + 0.05, 0.9, { type: 'triangle', freq: 660, to: 990, gain: 0.12, attack: 0.05 })
  },
  respawn() {
    if (!ctx) return
    const o = announce()
    this.staticBurst(0.3, 0.18, o)
    this.morse('.-.', 980, 0.1, 0.25, o)
  },
}

/** Tools for a sound that lives with its own feature. */
const kit = { now, rnd, out, noise, tone, announce, crowded }
/** Add sounds to `sfxPlay`. Each one gets the kit first, then whatever its caller passes. */
export function addSounds(sounds) {
  for (const [name, play] of Object.entries(sounds)) {
    if (sfxPlay[name]) throw new Error('There is already a sound called ' + name)
    sfxPlay[name] = (...args) => { if (ctx) play(kit, ...args) }
  }
}

function startAmbience() {
  const t = now()
  const wind = ctx.createBufferSource()
  wind.buffer = noiseBuf
  wind.loop = true
  const wf = ctx.createBiquadFilter()
  wf.type = 'bandpass'
  wf.frequency.value = 420
  wf.Q.value = 0.6
  const lfo = ctx.createOscillator()
  lfo.frequency.value = 0.09
  const lfoG = ctx.createGain()
  lfoG.gain.value = 220
  lfo.connect(lfoG).connect(wf.frequency)
  const wg = ctx.createGain()
  wg.gain.value = 0.22
  const gl = ctx.createOscillator()
  gl.frequency.value = 0.13
  const glG = ctx.createGain()
  glG.gain.value = 0.1
  gl.connect(glG).connect(wg.gain)
  wind.connect(wf).connect(wg).connect(amb)
  const drone = ctx.createOscillator()
  drone.type = 'sine'
  drone.frequency.value = 49
  const dg = ctx.createGain()
  dg.gain.value = 0.05
  drone.connect(dg).connect(amb)
  wind.start(t)
  lfo.start(t)
  gl.start(t)
  drone.start(t)
  const crackle = () => {
    if (!ctx) return
    if (amb.gain.value > 0.05) noise(amb, now(), rnd(0.05, 0.25), { type: 'bandpass', freq: rnd(1500, 4000), q: 1, gain: rnd(0.02, 0.06) })
    setTimeout(crackle, rnd(400, 2600))
  }
  crackle()
}

function startUplinkHum() {
  uplinkOsc = ctx.createOscillator()
  uplinkOsc.type = 'triangle'
  uplinkOsc.frequency.value = 220
  uplinkGain = ctx.createGain()
  uplinkGain.gain.value = 0
  const f = ctx.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.value = 900
  uplinkOsc.connect(f).connect(uplinkGain).connect(sfx)
  uplinkOsc.start()
}

export function setUplink(active, charge) {
  if (!uplinkOsc) return
  uplinkOsc.frequency.setTargetAtTime(180 + charge * 260, ctx.currentTime, 0.1)
  uplinkGain.gain.setTargetAtTime(active ? 0.05 : 0, ctx.currentTime, 0.15)
}
