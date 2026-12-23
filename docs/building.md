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

`g.act(name, value)` reaches `acts[name](p, value)` in a rule piece, for guests too. Check `value`: a guest can send anything.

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
11. **`game.js` mistakes only show in a browser.** `npm test` never loads it.

Raise `PROTOCOL` in `wire.js` when an older build could no longer read a snapshot or message.

## Files that collide

`parts/index.js` and `screen/index.js` merge by themselves in a local merge or rebase, so rebase before you publish. Give each of these to one builder at a time:

| Work | Shared files |
| --- | --- |
| Guns | `rules.js` gunStats, `operator.js`, `combat.js` READY, `wire.js`, `game.js` weaponEffects and `shot`, `view/gun.js`, `lab/agents.js` |
| Enemies | `rules.js`, `operator.js` traceShot, `combat.js` stepZombies, `view/horde.js`, `lab/agents.js` aimPoint |
| Fence or gates | `combat.js` edgeSpawn and stepZombies, `arena.js` and its callers, `art/station.js` |
| Drops | `parts/supplies.js`, `view/fx.js`, `lab/agents.js` |
| Rooms | `game.js` onHostMessage and onClientMessage, `net.js` |
| Results and title | `game.js` showOver and setScreen, `index.html` |

Before you finish, run `npm test`, `node lab/golden.js` to prove existing fights are unchanged, and the [playtests](../.claude/skills/verify-dead-air/SKILL.md).
