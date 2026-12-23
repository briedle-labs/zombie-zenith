import { clamp } from '../rules.js'

/** How solid something looks as it moves from `from` to `to`: 0 at one end, 1 at the other. */
const ramp = (v, from, to) => clamp((v - from) / (to - from), 0, 1)

/**
 * How solid a label is, `off` screen heights from the crosshair, so that nothing covers what you shoot at. Aiming clears
 * the middle and only thins it out from the hip. A friend who is down always shows.
 */
export const labelShows = (cls, off, ads) => (cls === 'down' ? 1 : 1 - (0.35 + 0.65 * ads) * (1 - ramp(off, 0.09 + 0.09 * ads, 0.16 + 0.14 * ads)))

/** A beginner's tip waits while there is something more pressing to read or do. */
export const tipFits = (W, rec) => rec.hp >= 35 && !W.drops?.size && ![...W.players.values()].some(p => p !== rec && p.state === 'down')

/** A friend this many metres away stops being solid. Nearer in, the shape thins out too, or it would fill the screen. */
export const TOO_CLOSE = 1.5
export const ghostOpacity = d => 0.05 + 0.1 * ramp(d, 0.8, 3)
