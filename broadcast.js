import { BREAK } from './rules.js'

/** The break is exactly four bars of a slow waltz. */
export const BEATS = 12
export const BEAT = BREAK / BEATS
/** Seconds of silence before every fifth wave. */
export const DEAD_AIR = 3
const POWER_DOWN = 0.6
const RED_LIGHT = 6

// Beat, MIDI note, length in beats.
const MELODY = [
  [0, 69, 1.5], [1.5, 65, 0.5], [2, 64, 1], [3, 65, 2], [5, 62, 1], [6, 64, 1.5],
  [7.5, 67, 0.5], [8, 70, 1], [9, 69, 1], [10, 68, 1], [11, 69, 0.6],
]
const BASS = [50, 46, 43, 45]
const CHORDS = [[57, 62, 65], [58, 62, 65], [58, 62, 64], [57, 61, 67]]
const PULSE = [38, 38, 41, 38, 44, 38, 43, 37]

/** How far the tape has gone: semitones down, cents of wobble, and the chance that a note is missing. */
export function rot(wave) {
  if (wave >= 20) return { shift: -4, wow: 45, gaps: 0.25, melody: wave < 25 }
  return { ...[
    { shift: 0, wow: 8, gaps: 0 }, { shift: -1, wow: 18, gaps: 0.05 },
    { shift: -2, wow: 28, gaps: 0.12 }, { shift: -3, wow: 38, gaps: 0.2 },
  ][Math.floor(Math.max(0, wave) / 5)], melody: true }
}

/** The waltz notes that start within one beat of the break. `random` decides which ones the tape has lost. */
export function waltz(beat, wave, random) {
  const { shift, gaps, melody } = rot(wave)
  const bar = Math.floor(beat / 3), third = beat % 3
  const notes = []
  if (melody) for (const [at, midi, len] of MELODY) if (Math.floor(at) === beat) notes.push({ part: 'melody', at: at - beat, midi, len })
  if (third === 0) notes.push({ part: 'bass', at: 0, midi: BASS[bar], len: 1.2 })
  else for (const midi of CHORDS[bar]) notes.push({ part: 'chord', at: 0, midi, len: 0.42 })
  return notes.filter(() => random() >= gaps).map(n => ({ ...n, midi: n.midi + shift }))
}

/** The pulse under a wave, counted in half beats. */
export const pulseNote = half => PULSE[half % PULSE.length]

export const isDeadAir = (wave, lab) => !lab && wave > 0 && wave % 5 === 0

/** What the station's lights and radio are doing. `since` is how long ago this wave began, if we saw it begin. */
export function mood({ phase, timer, wave, lab }, since = Infinity) {
  if (phase === 'break' && isDeadAir(wave + 1, lab) && timer < DEAD_AIR) {
    return { power: Math.max(0, 1 - (DEAD_AIR - timer) / POWER_DOWN), alarm: 0, silent: true }
  }
  if (phase === 'wave' && isDeadAir(wave, lab) && since < RED_LIGHT) {
    return { power: Math.min(1, since / 0.25), alarm: 1 - since / RED_LIGHT, silent: false }
  }
  return { power: 1, alarm: 0, silent: false }
}

/** How frightened the music should be, from 0 to 1. */
export function danger({ alive, most, nearest, wave }) {
  return Math.min(1, Math.max(0, 0.15 + 0.5 * alive / Math.max(1, most) + (nearest < 5 ? 0.25 : 0) + 0.02 * wave))
}
