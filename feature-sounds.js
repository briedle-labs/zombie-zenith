/**
 * Sounds for the pieces in `screen/`. They live here, away from pages and meshes, so tests and
 * tools/hear-zombie-zenith.py can play them. Each one gets the kit from sound.js first.
 */

const metal = (kit, o, t, notes) => { for (const [freq, dur, gain] of notes) kit.tone(o, t, dur, { freq: freq * kit.rnd(0.985, 1.015), gain, attack: 0.001 }) }

export const lockers = {
  /** Sling, cloth and a latch. Heavier for the second gun. */
  gunSwap(kit, gun) {
    const t = kit.now(), o = kit.out(0.1, 0.7, 0.12, 0.4), heavy = gun ? 0.75 : 1
    kit.noise(o, t, 0.12, { freq: 900 * heavy, q: 0.8, gain: 0.25, attack: 0.03 })
    kit.take(o, t, 'snow', { rate: 1.5 * heavy, gain: 0.25 })
    kit.take(o, t + 0.16, 'pump-home', { rate: 1.15 * heavy, gain: 0.5 })
    kit.tone(o, t + 0.16, 0.06, { type: 'triangle', freq: 420 * heavy, to: 210, gain: 0.25 })
  },
  /** The pump, back then home. `gap` is the time to the next shot, so a faster gun pumps faster. */
  pump(kit, gap) {
    const t = kit.now(), o = kit.filter('peaking', 2600, 0.7, 3), k = Math.max(0.2, gap) / 0.65
    o.connect(kit.out(0.08, 1.1, 0.15, 0.8))
    for (const [at, name, freq, gain] of [[0.35, 'pump-back', 420, 1], [0.52, 'pump-home', 560, 1.2]]) {
      if (!kit.take(o, t + at * k, name, { rate: kit.rnd(0.86, 0.96), gain })) kit.noise(o, t + at * k, 0.06, { freq: 2600, gain: 0.3 })
      // The weight of it in your hand.
      kit.tone(o, t + at * k, 0.07, { type: 'triangle', freq, to: freq / 2, gain: 0.3 })
    }
  },
  /** One shell pushed home against the spring. */
  shell(kit, seconds) {
    const t = kit.now() + seconds * 0.7, o = kit.filter('peaking', 1800, 0.9, 3)
    // Brass and plastic, not a coin.
    const dull = kit.filter('lowpass', 5000)
    o.connect(dull)
    dull.connect(kit.out(0.1, 0.8, 0.12, seconds + 0.2))
    if (!kit.take(o, t, 'shell', { rate: kit.rnd(0.9, 1.1), gain: 0.9 })) kit.noise(o, t, 0.05, { freq: 1500, q: 1.5, gain: 0.35 })
    kit.tone(o, t + 0.05, 0.06, { type: 'triangle', freq: 300, to: 170, gain: 0.35 })
  },
  /** A steel door thrown open, for everyone near it. */
  locker(kit, place) {
    const t = kit.now(), o = kit.outside(place, { gain: 1, dur: 1 })
    kit.take(o, t, 'pump-home', { rate: 0.6, gain: 0.8 })
    metal(kit, o, t, [[196, 0.5, 0.3], [431, 0.35, 0.16], [707, 0.25, 0.1]])
    kit.noise(o, t + 0.05, 0.3, { freq: 520, q: 2, gain: 0.4, attack: 0.04 })
    kit.take(o, t + 0.34, 'pump-back', { rate: 0.5, gain: 0.9 })
    kit.tone(o, t + 0.34, 0.14, { freq: 120, to: 60, gain: 0.5 })
  },
}

export const pack = {
  /** They answer each other from beyond the fence they are about to cross. */
  packSquad(kit, [pan, , d, ahead]) {
    const t = kit.now(), o = kit.outside([pan, 0.6, Math.max(12, d ?? 12), ahead ?? 1], { gain: 0.7, dur: 1.6, echo: 0.8 })
    for (const [at, rate, gain] of [[0, 0.8, 0.8], [0.32, 0.95, 0.5]]) kit.take(o, t + at, 'runner-4', { rate: rate * kit.rnd(0.96, 1.04), gain })
    kit.tone(o, t, 0.6, { type: 'triangle', freq: 392, to: 370, gain: 0.12, attack: 0.05 })
  },
}

/** A gain that swells, holds and lets go, for anything blown or humming. Plain notes only fade. */
function held(kit, to, start, len, level, swell) {
  const g = kit.bus(to, 0)
  g.gain.setTargetAtTime(level, start, swell)
  g.gain.setTargetAtTime(0, start + len, 0.12)
  return g
}

/** Every drop is heard by the whole squad, so all five come over the station's loudspeaker. A relay opens it and the guns give way. */
function broadcast(kit, level, dur) {
  const o = kit.station(level * 1.4, dur)
  kit.noise(o, kit.now(), 0.025, { freq: 1500, q: 1.2, gain: 0.5, attack: 0.001 })
  kit.duck(4, 0.8, 5)
  return o
}

export const drops = {
  /** HOT MIC: it rings with feedback, someone thumps it twice, and it stays live. */
  'drop-mic'(kit) {
    const t = kit.now(), o = broadcast(kit, 0.9, 1.6)
    kit.tone(o, t + 0.02, 0.28, { freq: 1800, gain: 0.3, attack: 0.06 })
    kit.tone(o, t + 0.02, 0.28, { freq: 1812, gain: 0.18, attack: 0.08 })
    for (const at of [0.3, 0.47]) {
      kit.tone(o, t + at, 0.12, { freq: 330, to: 140, gain: 0.8, attack: 0.002 })
      kit.noise(o, t + at, 0.05, { freq: 700, q: 0.8, gain: 0.6 })
    }
    kit.noise(o, t + 0.68, 0.1, { freq: 1700, q: 1, gain: 0.35 })
    kit.tone(o, t + 0.72, 0.75, { freq: 1320, gain: 0.16, attack: 0.3 })
    kit.tone(o, t + 0.72, 0.75, { freq: 1333, gain: 0.12, attack: 0.35 })
  },
  /** PRIME TIME: the drawer, the bell, the coins. */
  'drop-prime'(kit) {
    const t = kit.now(), o = broadcast(kit, 0.8, 1.2)
    kit.take(o, t, 'pump-home', { rate: 0.8, gain: 0.9 })
    for (const [f, gain] of [[1568, 0.3], [2349, 0.16]]) kit.tone(o, t + 0.09, 0.8, { type: 'triangle', freq: f, gain, attack: 0.002 })
    for (let i = 0; i < 6; i++) kit.tone(o, t + 0.26 + i * 0.055 + kit.rnd(0, 0.02), 0.09, { freq: 2300 + (i % 3) * 260, gain: 0.13, attack: 0.001 })
  },
  /** OVERCLOCK: the big breaker goes over, the generator spins up and settles. */
  'drop-oc'(kit) {
    const t = kit.now(), o = broadcast(kit, 0.85, 1.8)
    kit.take(o, t, 'pump-home', { rate: 0.42, gain: 2 })
    kit.noise(o, t, 0.09, { freq: 700, q: 0.8, gain: 1, attack: 0.001 })
    // The thump of it is in the ground, not in the loudspeaker.
    kit.tone(kit.out(0, 0.9, 0.3, 0.4), t, 0.26, { freq: 105, to: 42, gain: 0.9, attack: 0.002 })
    const motor = kit.driven(kit.bus(o, 0.3))
    for (const [k, gain] of [[1, 0.5], [1.503, 0.25], [0.5, 0.5]]) kit.tone(motor, t + 0.08, 0.95, { type: 'sawtooth', freq: 180 * k, to: 720 * k, bend: 0.65, gain, attack: 0.25 })
    for (let i = 0; i < 7; i++) kit.noise(o, t + 0.1 + i * 0.08 + kit.rnd(0, 0.05), 0.012, { freq: kit.rnd(1400, 2600), q: 1, gain: kit.rnd(0.15, 0.4), attack: 0.001 })
    // It settles into the hum of a station with power to spare. One pitch: any tune here sounds like a prize.
    const mains = kit.driven(held(kit, o, t + 0.5, 1.1, 0.28, 0.2))
    for (const [freq, gain] of [[120, 0.5], [240.6, 0.3], [360, 0.25], [480.9, 0.12]]) kit.tone(mains, t + 0.45, 4, { type: 'sawtooth', freq, gain, attack: 0.05 })
    const floor = held(kit, kit.out(0, 0.5, 0.2, 2), t + 0.5, 1.1, 0.5, 0.2)
    kit.tone(floor, t + 0.45, 4, { freq: 120, gain: 0.6, attack: 0.05 })
  },
  /** CLEAR THE AIR: the tower howls with feedback, then one blow empties the yard. */
  'drop-air'(kit) {
    const t = kit.now(), o = broadcast(kit, 0.8, 2), howl = kit.bus(o, 0.8)
    kit.sway(howl.gain, 11, 0.25, t + 0.8)
    for (const [f, gain] of [[1180, 0.2], [1767, 0.11], [2360, 0.05]]) kit.tone(howl, t, 0.75, { freq: f, gain, attack: 0.5 })
    kit.noise(o, t, 0.75, { freq: 500, q: 0.8, gain: 0.5, attack: 0.6, sweep: 2400 })
    const yard = kit.out(0, 1.27, 0.5, 1.6)
    kit.tone(kit.driven(kit.bus(yard, 0.7)), t + 0.74, 0.8, { freq: 95, to: 30, bend: 0.4, gain: 1, attack: 0.002 })
    kit.take(yard, t + 0.74, 'shotgun', { rate: 0.5, gain: 0.8 })
    kit.duck(6, 1.4, 6)
  },
  /** ROLL CALL: a bugle over the ice, for whoever is still out there. Two long notes, an open fifth apart. */
  'drop-call'(kit) {
    const t = kit.now(), o = broadcast(kit, 0.8, 4)
    kit.send(o, kit.hall, 0.5)
    for (const [at, freq, len] of [[0.05, 293.7, 0.8], [0.95, 440, 1.7]]) {
      const start = t + at, brass = kit.filter('lowpass', 500, 1)
      brass.connect(held(kit, o, start, len, 0.34, 0.07))
      // Brass opens up as the breath gets behind it.
      brass.frequency.setTargetAtTime(1900, start, 0.09)
      brass.frequency.setTargetAtTime(1000, start + len * 0.6, 0.3)
      // Cold lips: the note scoops up to pitch, and wavers once it is there.
      const waver = kit.bus()
      kit.sway(waver, 4.6, 11, start + len + 1)
      kit.sway(waver, 1.3, 7, start + len + 1)
      for (const [k, gain] of [[1, 0.6], [1.004, 0.4]]) kit.tone(brass, start, len * 4, { type: 'sawtooth', freq: freq * k * 0.945, to: freq * k, bend: 0.14, gain, attack: 0.03, detune: waver })
      kit.noise(o, start, 0.22, { freq: 1100, q: 0.8, gain: 0.14, attack: 0.05 })
    }
  },
}

let hum = null
export const mast = {
  /** Mains hum climbing for as long as the hold has left. */
  mastHum(kit, place, seconds) {
    hum?.gain.setTargetAtTime(0, kit.now(), 0.03)
    const t = kit.now()
    hum = kit.outside(place, { gain: 0.7, dur: seconds + 0.4, bright: 4000 })
    const coil = kit.driven(kit.bus(hum, 0.35))
    kit.tone(coil, t, seconds + 0.4, { type: 'triangle', freq: 60, to: 150, gain: 0.8, attack: 0.15 })
    kit.tone(coil, t, seconds + 0.4, { type: 'sawtooth', freq: 120, to: 300, gain: 0.3, attack: 0.3 })
  },
  mastHush(kit) {
    hum?.gain.setTargetAtTime(0, kit.now(), 0.08)
    hum = null
  },
  /** A relay the size of a fist slamming shut, and the steel above it answering. */
  mastClunk(kit, place) {
    const t = kit.now(), o = kit.outside(place, { gain: 1.3, dur: 1.4, echo: 0.5 })
    kit.take(o, t, 'pump-home', { rate: 0.45, gain: 1.4 })
    kit.noise(o, t + 0.01, 0.14, { freq: 420, q: 1.5, gain: 0.8 })
    kit.tone(o, t, 0.24, { freq: 110, to: 38, gain: 0.9 })
    kit.tone(o, t, 0.1, { type: 'triangle', freq: 220, to: 120, gain: 0.5 })
    metal(kit, o, t + 0.02, [[233, 1.1, 0.16], [391, 0.8, 0.1], [642, 0.5, 0.06]])
    kit.duck(3, 0.3)
  },
}
