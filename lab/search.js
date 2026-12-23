import { UPGRADES, createRng } from '../rules.js'
import { PROFILES } from './agents.js'
import { playRuns } from './pool.js'

const ITEMS = UPGRADES.map((_, i) => i)
// Everything a player can decide. Aim, reaction time and awareness stay with the player.
const HABITS = {
  movement: ['hold', 'kite'],
  reload: ['early', 'empty'],
  spray: [false, true],
  headRange: [0, 15],
  shop: ['break', 'any'],
}

const pick = (list, random) => list[Math.floor(random() * list.length)]
const key = plan => JSON.stringify([...Object.keys(HABITS), 'buys'].map(k => plan[k]))

function randomPlan(random) {
  const plan = Object.fromEntries(Object.entries(HABITS).map(([k, options]) => [k, pick(options, random)]))
  return { ...plan, buys: Array.from({ length: 6 }, () => pick(ITEMS, random)) }
}

function mutate(plan, random) {
  const next = { ...plan, buys: [...plan.buys] }
  if (random() < 0.4) {
    const habit = pick(Object.keys(HABITS), random)
    next[habit] = pick(HABITS[habit], random)
  } else next.buys[Math.floor(random() * next.buys.length)] = pick(ITEMS, random)
  return next
}

/** The habits and buying order a built-in bot starts with. */
export function usual(name) {
  const p = PROFILES[name]
  if (!p || p.movement === 'idle') throw new Error('Search needs a bot that plays: ' + Object.keys(PROFILES).filter(n => n !== 'idle').join(', '))
  return {
    movement: p.movement, reload: p.reload ?? 'early', spray: p.spray ?? false,
    headRange: p.headRange ?? (p.aimError <= 1.6 ? 15.5 : 0), shop: p.shop ?? 'break', buys: [...(p.buys ?? [])],
  }
}

export const mean = list => list.reduce((s, n) => s + n, 0) / list.length

/** Further is better. Between plans that get equally far, fewer downs and then less damage wins. */
export function compareRuns(a, b) {
  const average = (runs, value) => mean(runs.map(value))
  return average(b, r => r.cleared) - average(a, r => r.cleared)
    || average(a, r => r.team.downs) - average(b, r => r.team.downs)
    || average(a, r => r.team.damageTaken) - average(b, r => r.team.damageTaken)
}

/**
 * Look for the habits and buying order that take one kind of player furthest.
 * Every plan in a round meets the same seeds. The winner then meets the player's usual plan on seeds the search never used.
 * `alone` replays those seeds with the usual plan and a single change, to show which habit did the work.
 */
export async function search({
  player = 'rookie', players = 1, mode = 'survival', waves = 20, seed = 0, jobs = 1, plans = 24, trials = 4, check = 40, onRound = () => {},
} = {}) {
  for (const [name, value, min] of [['plans', plans, 4], ['trials', trials, 1], ['check', check, 1]]) {
    if (!Number.isSafeInteger(value) || value < min) throw new RangeError(`Choose ${min} or more for ${name}`)
  }
  const random = createRng(seed)
  const start = usual(player)
  const field = new Map()
  const add = plan => { if (!field.has(key(plan))) field.set(key(plan), { plan, runs: [] }) }
  add(start)
  while (field.size < plans) add(field.size % 2 ? randomPlan(random) : mutate(start, random))
  let used = 0
  const play = async (entries, runs) => {
    const tasks = entries.flatMap(({ plan }) => Array.from({ length: runs }, (_, i) => ({
      seed: (seed + used + i) >>> 0, mode, waves, profile: Array(players).fill({ ...PROFILES[player], ...plan }),
    })))
    used += runs
    const results = await playRuns(tasks, { jobs })
    return entries.map((_, i) => results.slice(i * runs, (i + 1) * runs))
  }
  const score = async (entries, runs) => {
    const groups = await play(entries, runs)
    entries.forEach((entry, i) => entry.runs.push(...groups[i]))
    entries.sort((a, b) => compareRuns(a.runs, b.runs))
    onRound({ plans: entries.length, best: mean(entries[0].runs.map(r => r.cleared)) })
    return entries
  }

  const first = await score([...field.values()], trials)
  const leaders = first.slice(0, Math.ceil(plans / 4))
  const known = field.size
  for (let tries = 0; field.size < known + leaders.length * 2 && tries < 500; tries++) add(mutate(pick(leaders, random).plan, random))
  const children = [...field.values()].slice(known)
  // New plans play the opening seeds too, so nobody advances on an easier draw.
  used = 0
  await score(children, trials)
  const second = await score([...leaders, ...children].sort((a, b) => compareRuns(a.runs, b.runs)).slice(0, Math.ceil(plans / 3)), trials * 2)
  const [winner] = await score(second.slice(0, 3), trials * 4)

  const changed = [...Object.keys(HABITS), 'buys'].filter(k => JSON.stringify(winner.plan[k]) !== JSON.stringify(start[k]))
  const singles = changed.map(k => ({ plan: { ...start, [k]: winner.plan[k] } }))
  const [found, before, ...single] = await play([winner, { plan: start }, ...singles], check)
  const alone = Object.fromEntries(changed.map((k, i) => [k, single[i]]))
  const pairs = { further: 0, same: 0, shorter: 0 }
  found.forEach((r, i) => pairs[r.cleared > before[i].cleared ? 'further' : r.cleared < before[i].cleared ? 'shorter' : 'same']++)
  return { player, players, mode, waves, seed, best: winner.plan, usual: start, searched: field.size, check: { found, usual: before, alone, pairs } }
}
