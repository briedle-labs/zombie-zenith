# Run Combat Lab experiments

Use Node.js 24 from the repository root. You can run fights from a fresh checkout with no browser, GPU, build or dependency install. The [browser game](../README.md#combat-lab) and [runner](runner.js) use the same [combat simulation](../combat.js), [weapon and movement code](../operator.js) and [arena](../arena.js).

## Compare a pair of upgrades

```sh
node lab/cli.js compare --players 2 --profile steady --wave 26 --seed 41000 --runs 500 --jobs 3
```

This plays 1,000 fights. Both squads get seeds 41000 through 41499, in order. A starts with Hollow Point I, B with Drum Mag I. Read **only A** and **only B** to see when the upgrade changed who cleared. Mean clear time includes wins only. An unfinished pair has at least one timeout.

The command prints a setup code for each side of a split result when one exists. Paste either code into **Combat Lab**, click **Load**, set **2P** and **Steady**, and select **Watch bots**. Pause, switch viewpoints or take the same challenge into a room.

Keep the build, setup, controller, squad size and tick limit with each experiment. A setup code carries the mode, wave, seed, enemy counts, entry, pace, gear and cash. The game remembers the last setup you used on that browser. A code contains no personal data. The four-character code for joining friends is separate.

Lab fights play the waves their codes were saved with. They have no Leapers, zombie squads, drops, gun lockers or Mast. Whole runs, below, have all of them.

## Build unusual fights

```sh
node lab/cli.js run --code DA1-2B8YF --players 2
node lab/cli.js run --preset rush --players 4 --profile casual --runs 20 --json
node lab/cli.js run --mode uplink --wave 12 --mix 0,18,3 --entry west --pace 2 --players 3 --up 2,1,0,1,0,1
node lab/cli.js compare --a DA1-2B8YF --b DA1-E288N --players 2 --seed 731 --runs 25 --jsonl
node lab/cli.js --help
```

- The three mix counts are walkers, runners and brutes. Their total can be 1–600. Omit the mix for a standard wave that scales with the squad. Pace changes the gaps between arrivals. The arena still limits how many enemies can be alive at once.
- The six levels follow the [armory](../README.md#armory) key order. Use `--up` for a run. In a comparison, `--a` and `--b` each accept a complete setup code or six levels. Shared options such as `--wave` and `--mix` apply to both. Both use A’s seed unless you supply `--seed`. Seeds wrap from 4294967295 to 0.
- **casual**, **steady** and **sharp** use the starting gear and never buy. Casual holds position. The other two move. **idle** is a control that never acts and is not in the Watch menu. For players with habits, see [personalities](#play-whole-runs-with-different-kinds-of-players). These are scripted policies. Their results do not predict a group of friends’ win rate.
- Each tick advances 1/60 second, including the countdown. The default time limit is 54,000 ticks (15 simulated minutes). A clear, wipe or timeout ends a fight. A hit means a shot that struck at least one enemy. A piercing shot can earn multiple kills. Downs include Second Wind uses. A rescue requires a teammate's help.
- `--json` returns the summary and all results in memory. For large runs use `--jsonl` to stream one object per seed with `seed`, `a` and optional `b`. Each result includes the setup code, outcome, tick count, time, remaining enemies, transmissions and team and individual statistics.
- One job runs in process. Larger `--jobs` values share independent seeds across up to that many CPU workers, bounded by available cores and the number of seeds. Each worker caches routes through the fixed map. More jobs use more memory and can take longer on short runs.

## Play whole runs with different kinds of players

```sh
node lab/cli.js survive --profile rookie,medic --runs 20 --jobs 3
```

`survive` starts at wave 1 and plays until the squad falls or clears `--waves` (25 unless you change it). Players earn cash, shop between waves and get back up when a wave is cleared, as they do in the game. Waves never stop getting harder, so raise `--waves` to 50 to see where a strong squad falls. It reports waves cleared, downs and rescues. A seed fixes the encounters.

| Profile | How it plays |
| --- | --- |
| **rookie** | Holds a spot, reacts slowly, fires early, panics up close and reloads only when empty. |
| **cautious** | Keeps extra distance, grabs medkits early and saves for Second Wind first. |
| **marksman** | Aims for heads from far away, lets zombies get closer and buys damage. |
| **medic** | Stays near a teammate and goes for every rescue, safe or not. |

Give one name per player, one name for the whole squad, or **mixed** for one of each. These four only know about enemies on screen, within earshot or seen in the last moment. The three skill profiles see in every direction, so they do better than a person with the same aim. The numbers behind each profile are our guesses until we have scores from real players.

## Check the balance

```sh
node lab/balance.js
node lab/balance.js --row D
```

This plays about 860 whole runs with every kind of player, and one line says whether each question about the game's difficulty has the right answer. It exits with 1 if one does not. It takes about 5 minutes on four cores. `--jobs` sets how many cores to use, and `--runs 20` plays only the first 20 seeds of each set for a quick look. Seeds start at 5000, so two builds meet the same encounters. The knobs to turn are `TIDE` in [tide.js](../parts/tide.js), `LOUDER` in [mast.js](../parts/mast.js), `PER_WAVE` in [drops.js](../parts/drops.js) and each `reserve` in [rules.js](../rules.js). Never tune with waves 1 to 7.

`playRun({ drops: false })` and `playRun({ lockers: false })` leave that part out. They exist for this check only.

## Look for a better plan

```sh
node lab/cli.js search --profile rookie --waves 20 --jobs 3
```

`search` keeps one kind of player's aim, reactions and awareness. It changes the things a person can choose, which are movement, reloading, trigger discipline, aiming for heads, when to shop and the buying order. The winner then plays against that player's usual habits on seeds the search never used. The report also makes each change alone, so you can see which advice did the work. It finds the best plan it tried, which may not be the best one there is.

If several plans clear every wave, the one with fewer downs wins. Raise `--waves` to tell them apart. A search with the default settings plays several hundred runs and takes a minute or two.

## Check that existing fights are unchanged

```sh
node lab/golden.js
```

This plays the same eight seeded fights in your working copy and in the commit where you left `origin/main`, side by side. It compares every tick and event, then names the first difference in each fight. Fields you added are ignored. Pass any commit or branch to compare against that instead. It exits with 1 if a fight changed.

## Drive one player at a time

Save this as a local `.mjs` file at the repository root and run it with Node.

```js
import { start } from './lab/runner.js'

const fight = start({ wave: 1, mix: [1, 0, 0], seed: 0 })
while (!fight.done) {
  const view = fight.observe(0)
  const fire = view.enemies.some(enemy => enemy.st === 'walk')
  fight.step([{ fire }])
}
console.log(fight.result())
```

This first attacker rises in front of you. The example waits for it to start walking, then fires straight ahead. Each call to `step` takes one action per seat and advances one tick. Omit the actions to run the configured controllers. Call `run(setupOrCode, options)` from the same module to play the entire fight.

`observe(slot)` returns a copy of the current tick, time, phase, wave, remaining count, player, allies, enemies, crates, Uplink zone and `spot`, the nearest thing to hold E on. `errands` lists the places a rule piece thinks this player might walk to, such as a locker, the Mast or a drop, as `{ x, z, hold, want }`. Slots start at zero. The player is `view.me`. Scripts can see enemies behind cover. Built-in bots check sight lines. A shot still has to clear obstacles and hit an enemy.

| Optional action | Meaning |
| --- | --- |
| `forward`, `strafe` | Movement direction from −1 to 1. Positive moves forward or right. The simulation converts these to keyboard directions. |
| `yaw`, `pitch` | Absolute angles in radians. Zero looks north. Positive yaw turns left and positive pitch looks up. |
| `fire`, `aim`, `sprint`, `reload`, `revive` | Boolean controls for this tick. Hold revive near a downed teammate, or at a `spot`. |
| `swap` | Boolean. Bring up the other gun, if the player has bought one. |
| `buy` | Armory index 0–5. The player must have enough cash. Second Wind sells out once bought, until the squad clears a wave. |
| `act` | `[name, value]`, a one-off request that a rule piece answers. |

## Run your own squad

```sh
node lab/cli.js run --agent ./lab/example.mjs --players 2 --cash 500 --runs 20 --jobs 2
```

[The example](example.mjs) gives each player a Steady controller. At the start, alternating seats try to buy extra damage or a larger magazine. Supply a trusted local module that exports `makeAgent({ seed, slot, players })`. The factory runs once per player per fight and returns a synchronous function from observation to action. Keep changing state inside the factory. Each worker imports its own module instance. Randomness from the clock, shared state between runs or unseeded random numbers will break repeatability. Send diagnostics to stderr to keep JSON readable.

For code that lives in the same process, pass an `agents` array to `start` or `run`. You can also use a profile object such as `{ reactionMs: 180, aimError: 2, movement: 'kite' }`. See [profiles](agents.js) for the presets. [Batch and trials](batch.js) accept a `makeAgent` factory. [The async fights iterator](jobs.js) also accepts a module path as `agent`, a job count and an abort signal.

The game can rerun the built-in profiles directly. For custom scripts, save the policy with your experiment. Opening its setup in the game lets you play that situation with your own decisions.
