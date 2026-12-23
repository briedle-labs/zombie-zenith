/**
 * Pieces of a fight that the simulation steps after the zombies. One line each, in any order: they run alphabetically.
 *
 * A part exports `create(W, api)` and, if guests need to see it, `pack(W)` and `unpack(W, value)`. If players can hold E on
 * something it also exports `spots(W, p)`, a list of `{ id, x, z, reach, label, bar }` worked out from what guests can see.
 * `create` returns any of these:
 *   begin()                   a run or Lab attempt starts, after every player is reset
 *   recipe(rec)               change a Survival or Uplink wave before it is dealt
 *   step(dt, up, using)       one tick, with the players who are standing. `using(id)` lists who is holding E on a spot
 *   hit(dmg, z, p, head)      change the damage a bullet does
 *   worth(points, z, p, head) change what a kill pays
 *   killed(z, p, head)        a zombie died. `p` is missing if nobody earned it
 *   cleared()                 the squad cleared a wave
 *   acts: { name(p, value) }  something a player asks for. Check `value`, because it can come from a guest
 *
 * Draw random numbers only from `api.draws(purpose, n)`. A new purpose never disturbs the draws that exist.
 */
export * as supplies from './supplies.js'
export * as uplink from './uplink.js'
