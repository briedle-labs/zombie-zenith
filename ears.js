import { TYPES } from './rules.js'

/** Half of what a player sees at 16:9, as a cosine. Anything wider is off screen. */
const IN_VIEW = Math.cos(52 * Math.PI / 180)
const LEAD = 1.5
const HUSH = 1.6
const STRIDE = 1.1

/**
 * Where a sound comes from: [left or right, loudness, metres, ahead].
 * `ahead` runs from 1 in front to -1 behind, so the two never sound the same.
 */
export function place(dx, dz, yaw) {
  const d = Math.hypot(dx, dz)
  if (d <= 0.5) return [0, 1 / (1 + d * 0.16), d, 1]
  const right = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d
  const ahead = -(dx * Math.sin(yaw) + dz * Math.cos(yaw)) / d
  return [right * 0.8, 1 / (1 + d * 0.16), d, ahead]
}

const hunting = z => (z.st === 'walk' || z.st === 'atk') && !z.pdead

/**
 * The unseen, silent zombie that will reach the player soonest, or null.
 * `heard` maps a zombie's id to when it last made a sound. `pace` is the wave's speed multiplier,
 * because guests' zombies don't carry their own speed.
 */
export function nextWarning(zombies, me, heard, now, pace = 1) {
  let next = null, soonest = LEAD
  for (const z of zombies) {
    if (!hunting(z) || now - (heard.get(z.id) ?? -Infinity) < HUSH) continue
    const [, , d, ahead] = place(z.rx - me.x, z.rz - me.z, me.yaw)
    if (ahead > IN_VIEW) continue
    const type = TYPES[z.type]
    const eta = Math.max(0, d - type.reach) / (type.speed * pace)
    if (eta < soonest) {
      soonest = eta
      next = z
    }
  }
  return next
}

/** Any zombie may groan, but the near ones do it most. `roll` is a random number from 0 to 1. */
export function nextGroan(zombies, me, roll) {
  const list = [...zombies].filter(z => !z.pdead)
  const weight = z => 1 / (Math.hypot(z.rx - me.x, z.rz - me.z) + 2) ** 2
  let left = roll * list.reduce((sum, z) => sum + weight(z), 0)
  for (const z of list) if ((left -= weight(z)) <= 0) return z
  return list.at(-1) ?? null
}

/** The brutes that put a foot down since the last call. `tracks` is a Map this function keeps for itself. */
export function bruteSteps(zombies, tracks) {
  const steps = [], seen = new Set()
  for (const z of zombies) {
    if (z.type !== 'brute' || !hunting(z)) continue
    seen.add(z.id)
    const last = tracks.get(z.id) ?? { x: z.rx, z: z.rz, walked: 0 }
    last.walked += Math.hypot(z.rx - last.x, z.rz - last.z)
    last.x = z.rx
    last.z = z.rz
    if (last.walked >= STRIDE) {
      last.walked %= STRIDE
      steps.push(z)
    }
    tracks.set(z.id, last)
  }
  for (const id of tracks.keys()) if (!seen.has(id)) tracks.delete(id)
  return steps
}

/** The nearest friend on the ground, whether someone is with them, and how long to wait between their beeps. */
export function distress(players, me) {
  let friend = null, near = Infinity
  for (const p of players) {
    if (p.id === me.id || p.state !== 'down') continue
    const d = Math.hypot(p.rx - me.x, p.rz - me.z)
    if (d < near) {
      near = d
      friend = p
    }
  }
  return friend && { friend, helped: friend.revive > 0, gap: 0.5 + Math.min(1, Math.max(0, friend.bleed) / 20) }
}
