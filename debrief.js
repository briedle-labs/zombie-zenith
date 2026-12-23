import { UPGRADES, price, wrap } from './rules.js'

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 'S'}`
const amount = n => n.toLocaleString('en-US')
const percent = (part, whole) => Math.round((100 * part) / whole)
const attacker = type => (type || 'zombie').toUpperCase()
const article = word => (/^[AEIOU]/i.test(word) ? 'An' : 'A')

export const WAITING = 'WAITING FOR THE HOST TO START THE NEXT RUN'

/** How the run compares with clearing the wave and with this player's best before it. Someone who only joined for the results has no `best`. */
export function headline(W, best) {
  const short = best - W.wave
  return {
    wave: `WAVE ${W.wave}`,
    left: W.left ? `${plural(W.left, 'ZOMBIE')} FROM CLEARING WAVE ${W.wave}` : '',
    close: W.left > 0 && W.left <= (W.rec?.count ?? 0) / 4,
    best: best === null ? WAITING : short < 0 ? `NEW BEST · WAVE ${W.wave}` : short ? `${plural(short, 'WAVE')} SHORT OF YOUR BEST` : `LEVEL WITH YOUR BEST · WAVE ${best}`,
  }
}

/** Who got the last player standing, from a `fell` or `down` event. */
export const ending = fall => (fall ? `${article(attacker(fall.type))} ${attacker(fall.type)} got ${fall.name}`.toUpperCase() : '')

/**
 * One thing to try next time, or nothing. `me` has the shots and hits, and `rec` the cash, gear and kills.
 * `last` is the hit that downed them: where it came `from`, where they stood and looked, and if they were `reloading`.
 */
export function advice(me, rec, last) {
  if (UPGRADES.some((_, i) => rec.cash >= price(rec, i))) return `You died holding $${amount(rec.cash)}. Press 1–6 to spend it, even mid-wave.`
  if (last) {
    const toward = Math.atan2(last.x - last.from[0], last.z - last.from[1])
    if (Math.abs(wrap(toward - last.yaw)) > (100 * Math.PI) / 180) {
      const by = attacker(last.type)
      return `${article(by)} ${by.toLowerCase()} got you from behind. Keep moving and check your back.`
    }
    if (last.reloading) return 'Caught reloading. Press R between fights.'
  }
  if (me.shots && me.hits / me.shots < 0.25) {
    const landed = me.hits ? `1 shot in ${Math.round(me.shots / me.hits)} landed` : 'None of your shots landed'
    return `${landed}. Hold right click to steady your aim.`
  }
  if (rec.kills && rec.heads / rec.kills < 0.15) return 'Heads take triple damage.'
  return ''
}

/** In order of who chooses first. A score of 0 or less means the player missed the minimum. */
const TITLES = [
  [p => (p.rescues >= 2 ? p.rescues : 0), p => `GUARDIAN · ${p.rescues} RESCUES`],
  [(p, wave) => (wave >= 5 && p.downs === 0 ? 1 : 0), p => `UNTOUCHED${p.excused ? ' · UNTIL THE END' : ''}`],
  [p => (p.kills >= 20 && p.heads / p.kills >= 0.4 ? p.heads / p.kills : 0), p => `DEADEYE · ${percent(p.heads, p.kills)}% HEADSHOTS`],
  [p => (p.downs >= 3 ? p.downs : 0), p => `FLOOR INSPECTOR · DOWN ${p.downs} TIMES`],
  [p => (p.damageTaken >= 300 ? p.damageTaken : 0), p => `CHEW TOY · TOOK ${amount(Math.round(p.damageTaken))} DAMAGE`],
  [p => (p.cash >= 2000 ? p.cash : 0), p => `DIED RICH · $${amount(p.cash)} UNSPENT`],
]

/**
 * One title each, in the order of `players`. Everybody falls when a run ends, so the last one standing in a squad,
 * whose id is `last`, can still be UNTOUCHED.
 */
export function titles(players, wave, last = 0) {
  const waiting = players.map((p, i) => {
    const excused = players.length > 1 && p.id === last && p.downs === 1
    return { i, p: excused ? { ...p, downs: 0, excused } : p }
  }).sort((a, b) => a.p.slot - b.p.slot)
  const given = players.map(() => 'STILL ON AIR')
  for (const [score, words] of TITLES) {
    let best = null
    for (const one of waiting) if (score(one.p, wave) > (best ? score(best.p, wave) : 0)) best = one
    if (!best) continue
    given[best.i] = words(best.p)
    waiting.splice(waiting.indexOf(best), 1)
  }
  return given
}
