/**
 * What features show and play. One line each, in any order. Each module exports any of these:
 *   events: { kind(g, ev, mine) }   react to an event from the fight
 *   keys: [{ code, cap, does, press(g) }]   one press, listed on the title and pause screens
 *   sounds: { name(kit, ...args) }  played with g.sfx.name(...)
 *   hud(g, dt)     draw on the display. Ask for markers here, every frame
 *   view(g, dt)    move things in the yard. dt is 0 while the fight is paused
 *   reset(g)       a run starts or the player leaves. g.W can be null
 *   warm()         objects to draw once behind the title, so play never waits for them
 */
export * as drops from './drops.js'
export * as lockers from './lockers.js'
export * as mast from './mast.js'
export * as pack from './pack.js'
