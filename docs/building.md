# Add a feature

Most features are two new files and one line in each of two lists. `game.js` and `combat.js` stay as they are.

## A rule piece

Create `parts/<name>.js` and export it from `parts/index.js`, which documents every hook. Rules run on the host, in solo games and in the Lab.

```js
export const pack = W => W.gate && [W.gate.open]              // what guests need, 20 times a second
export function unpack(W, value) { W.gate = value ? { open: value[0] } : null }
export const spots = W => (W.gate && !W.gate.open ? [{ id: 'gate', x: 4, z: 2, reach: 2, label: 'OPEN THE GATE' }] : [])
export const create = (W, api) => (W.lab ? {} : {
  begin() { W.gate = { open: 0 } },
  step(dt, up, using) { if (using('gate').length) W.gate.open = 1 },
})
```

- `spots` works for guests, so use only what `unpack` sets. Rescue always beats a spot, and the gun is lowered.
- Set up `W.<name>` in `begin`. A run can restart in the same world.
- Return `{}` when `W.lab` is set, until setup codes can carry the feature. Saved challenges must not change.
- Draw random numbers only from `api.draws('new purpose', n)`. Never use `Math.random` or the clock.
- Pieces run in alphabetical order. Never rely on another piece having run first in the same tick.

## A display piece

Create `screen/<name>.js` and export it from `screen/index.js`, which documents every hook. Styles go in `screen/<name>.css`.

```js
export const events = { gate(g, ev, mine) { g.banner('GATE OPEN', ''); g.sfx.gate() } }   // from api.emit({ k: 'gate' })
export const sounds = { gate: kit => kit.tone(kit.out(), kit.now(), 0.3, { freq: 220 }) }
export const keys = [{ code: 'KeyF', cap: 'F', does: 'mark', press: g => g.act('mark', g.me.yaw) }]
```

`g.act(name, value)` reaches `acts[name](p, value)` in a rule piece, for guests too. Check `value`: a guest can send anything. For the results screen use `overActs` instead.

## A sound

`kit` in `sounds` is the workshop from `sound.js`. `spatial(x, z)` on `g` gives the `place` a sound comes from.

```js
export const sounds = {
  hiss(kit, place) {
    const o = kit.outside(place, { gain: 0.8, round: true })   // behind, distance and echo are handled
    kit.take(o, kit.now(), 'runner-1', { rate: kit.rnd(1.1, 1.2) })
    kit.tone(o, kit.now(), 0.2, { freq: 90, to: 40, gain: 0.6 })
    kit.duck(3, 0.2)                                            // wind and music dip by 3 dB
  },
}
```

- `outside` is for the yard. `round: true` places it all the way round the head, for things that can kill you. `out` is for the player's own hands and menus. `inside` is for their body. `station` is the tower's loudspeaker, for news the whole squad gets.
- `voice(type, place, when, id)` speaks in a zombie's voice. Add a new enemy with `kit.voices.leaper = { takes, rate, gain, colour, bright }`.
- `sfx.leaperCoil`, `leaperShriek` and `leaperLand`, and `sfx.linemanStep`, `linemanRoar`, `linemanAim` and `linemanCrash` are ready to use.
- Put the sounds themselves in `feature-sounds.js`, so `tools/hear-zombie-zenith.py` can play them. Add `--only` and `--without` to check that one still stands clear in `wave20`.
- A gun is a recipe in `gun-sounds.js`. Play it with `sfx.shot(power, kind)` and `sfx.remoteShot(place, kind)`.
- Recordings need a CC0 page and a row in [sounds.md](sounds.md). Listen with `tools/hear-zombie-zenith.py`.

## Keys

| Key | Use |
| --- | --- |
| **E** | Always a hold. Rescue first, then the nearest spot. Ask for about 0.4 seconds for a quick choice |
| **Q**, mouse wheel | Swap guns. The wheel needs its own listener |
| **F**, middle mouse | Mark |
| **V** | Shove |
| **G** | Throw |
| **7** | Give cash to the squad |

`screen/controls.js` holds the table and refuses a second use of any key.

## Traps

1. **Guests' shots are capped.** The `shot` branch in `game.js` caps damage near a carbine headshot and keeps four hits. A shotgun needs both raised.
2. **Guests predict kills.** If `hit` lowers damage only on the host, zombies fall and stand up again for a guest. Raising it is fine.
3. **Order-sensitive draws.** `body.random` gives exactly three draws per carbine shot, and `draws('queue')` deals each wave. Draw new enemy types after the brutes, and only when there are any.
4. **Player fields** need a default in `READY` in `combat.js`, or they survive a restart, and a line in `wire.js`, or guests never see them. Rows without a `receive` arrive as numbers.
5. **Types and states travel as list positions.** Add new ones at the end of `TYPES` and of the lists in `wire.js`.
6. **Markers** last one frame. Ask for yours in `hud`, every frame.
7. **`marker` takes HTML.** Use names from `W.players`, never `ev.name`.
8. **New meshes stall** the first time they appear. Return them from `warm()`.
9. **The arena is shared** by every fight in the process, so a gate that changes `arena.js` opens in all of them.
10. **A perk is not a seventh `UPGRADES` entry.** Setup codes, bots and the Lab screen expect six.
11. **`game.js` mistakes in drawing and sound only show in a browser.** `rooms.test.js` runs `game.js` with one worker per player on a fake page. It covers menus, rooms and results. Drawing and sound are replaced by a stand-in that accepts anything. If your piece calls a page method the fake lacks, add it to `tools/page/dom.mjs`.
12. **A refreshed player starts with an empty page.** The host keeps their seat, gear and score. `welcome` hands back upgrades and the bought gun, with full ammo. Anything else a guest must remember goes in the snapshot, `welcome` or `sessionStorage`.

Raise `PROTOCOL` in `wire.js` when an older build could no longer read a snapshot or message. Host and guest both check it and say who must refresh.

## Files that collide

`parts/index.js` and `screen/index.js` merge by themselves in a local merge or rebase, so rebase before you publish. Give each of these to one builder at a time:

| Work | Shared files |
| --- | --- |
| Guns | `rules.js` gunStats, `operator.js`, `combat.js` READY, `wire.js`, `game.js` weaponEffects and `shot`, `view/gun.js`, `lab/agents.js` |
| Enemies | `rules.js`, `operator.js` traceShot, `combat.js` stepZombies, `view/horde.js`, `lab/agents.js` aimPoint |
| Fence or gates | `combat.js` edgeSpawn and stepZombies, `arena.js` and its callers, `art/station.js` |
| Drops | `parts/supplies.js`, `view/fx.js`, `lab/agents.js` |
| Rooms | `game.js` onHostMessage and onClientMessage, `net.js` |
| Results and title | `screen/results.js`, `game.js` showOver, updateOver and setScreen, `index.html` |

Before you finish, run the tests you added or changed, `node lab/golden.js` to prove existing fights are unchanged, and the [playtests](../.claude/skills/verify-zombie-zenith/SKILL.md).
