/**
 * Pieces of a fight that the simulation steps after the zombies. One line each, in any order: they run alphabetically.
 *
 * A part exports `create(W, api)` and, if guests need to see it, `pack(W)` and `unpack(W, value)`. If players can hold E on
 * something it also exports `spots(W, p)`, a list of `{ id, x, z, reach, label, bar }` worked out from what guests can see.
 * `errands(W, p)` lists `{ x, z, hold, want }`: where a bot should walk, whether to hold E there, and how much it wants to,
 * from 0 to 1. Bots go in a break, or during a wave if `want` is 1. They stop buying upgrades on the way to a hold.
 * `create` returns any of these:
 *   begin()                   a run or Lab attempt starts, after every player is reset
 *   recipe(rec)               change a Survival or Uplink wave before it is dealt
 *   step(dt, up, using)       one tick, with the players who are standing. `using(id)` lists who is holding E on a spot
 *   hit(dmg, z, p, head)      change the damage a bullet does
 *   worth(points, z, p, head) change what a kill scores
 *   pay(cash, z, p, head)     change the cash a kill gives the squad to split
 *   killed(z, p, head)        a zombie died. `p` is missing if nobody earned it
 *   cleared()                 the squad cleared a wave
 *   acts: { name(p, value) }  something a player asks for. Check `value`, because it can come from a guest
 *   overActs: { name(p, value) }  the same, on the results screen. `acts` are refused there, and these before it
 *
 * Draw random numbers only from `api.draws(purpose, n)`. A new purpose never disturbs the draws that exist.
 */
export * as drops from './drops.js'
export * as lockers from './lockers.js'
export * as again from './again.js'
export * as mast from './mast.js'
export * as supplies from './supplies.js'
export * as tide from './tide.js'
export * as uplink from './uplink.js'
