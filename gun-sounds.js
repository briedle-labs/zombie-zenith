/**
 * What each gun sounds like. `sound.js` plays any recipe here with `sfxPlay.shot(power, kind)`.
 *
 * A layer is one of:
 *   n: 'noise'  freq, dur, gain, and optionally type, q, sweep, attack
 *   n: 'tone'   freq, dur, gain, and optionally type, to, bend, attack
 *   n: 'take'   name of a recording, gain, and optionally rate, attack. Silent until the recording is ready.
 * `at` delays a layer in seconds. `drive` sends it through the clipper for bite.
 * `gain` and `room` belong to the whole gun. `room` is how much of it rings off the station walls.
 * `duck` is how many dB the wind and music drop. `far` is where a friend's copy goes dull, in Hz.
 * `near` layers are only for the shooter. `dull` muffles a recording above that many Hz.
 * `eq` shapes the whole gun: [Hz, Q, dB] each. `roll` is how much rolls away over the mountains.
 * `cut` stops the last shot's tail when the next one fires, so a fast trigger stays clean.
 */
export const GUN_SOUNDS = {
  carbine: {
    gain: 1.5, room: 0.3, duck: 3, far: 4500,
    layers: [
      { n: 'tone', type: 'triangle', freq: 140, to: 50, bend: 0.045, dur: 0.16, attack: 0.001, gain: 0.8, drive: true },
      { n: 'take', name: 'rifle-crack', gain: 1.1 },
      { n: 'noise', type: 'highpass', freq: 1800, dur: 0.025, attack: 0.0005, gain: 0.3, drive: true, near: true },
      { n: 'noise', freq: 480, q: 1.1, dur: 0.12, gain: 0.45 },
      { n: 'take', name: 'rifle-bolt', at: 0.018, gain: 0.25, near: true },
      { n: 'noise', freq: 4200, q: 2, at: 0.018, dur: 0.014, attack: 0.0005, gain: 0.16, near: true },
    ],
  },
  // A door slammed in a chest.
  squelch: {
    gain: 1.5, room: 0.45, duck: 5, far: 3800, cut: true, eq: [[90, 0.8, 4.5], [3200, 0.9, -2]],
    layers: [
      { n: 'tone', type: 'triangle', freq: 125, to: 48, bend: 0.12, dur: 0.5, attack: 0.001, gain: 1, drive: true },
      { n: 'take', name: 'shotgun', rate: 0.94, gain: 1.15 },
      { n: 'take', name: 'shotgun', rate: 0.52, gain: 1, dull: 700 },
      { n: 'noise', freq: 520, q: 0.6, dur: 0.2, gain: 0.35 },
      { n: 'noise', type: 'lowpass', freq: 420, at: 0.05, dur: 0.35, attack: 0.02, gain: 0.2 },
    ],
  },
  // A whip crack, then the mountains answer. The answers start softly, or they sound like a bolt being worked.
  longwave: {
    gain: 1, room: 0.2, duck: 5, far: 5200, cut: true, roll: 0.55, eq: [[3000, 0.7, 2.5], [150, 0.9, -4]],
    layers: [
      { n: 'tone', type: 'triangle', freq: 230, to: 60, bend: 0.04, dur: 0.14, attack: 0.001, gain: 0.4, drive: true },
      { n: 'take', name: 'long-crack', rate: 1.15, gain: 1.4 },
      { n: 'take', name: 'rifle-crack', rate: 1.5, gain: 0.6 },
      { n: 'noise', type: 'highpass', freq: 3200, dur: 0.035, attack: 0.0005, gain: 0.55, drive: true, near: true },
      { n: 'take', name: 'long-crack', at: 0.28, rate: 0.6, attack: 0.09, gain: 0.26, dull: 1400 },
      { n: 'take', name: 'long-crack', at: 0.58, rate: 0.5, attack: 0.13, gain: 0.19, dull: 1000 },
      { n: 'take', name: 'long-crack', at: 0.95, rate: 0.42, attack: 0.18, gain: 0.13, dull: 700 },
    ],
  },
}

/** The recipe for a gun. An unknown gun sounds like the carbine. */
export const gunSound = kind => (Object.hasOwn(GUN_SOUNDS, kind) ? GUN_SOUNDS[kind] : GUN_SOUNDS.carbine)
