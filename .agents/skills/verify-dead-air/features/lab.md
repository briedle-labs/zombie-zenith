# Combat Lab

Practice one wave with the same gear, seed and enemy counts as often as you like. Keep real scores separate.

## Sub-features

- **L1** Pick a preset or load a challenge.
- **L2** Fight, retry, change one setting and advance.
- **L3** Carry a setup across a reload without earning XP.
- **L4** Set an unusual wave, enemy mix, loadout and starting cash.

## How to get to it (user POV)

Open **Combat Lab** on the title. Load `DA1-2TTE-CHBJ-03R` and click **Play solo**. Aim at the first attacker and fire. Select **Retry**, **Change setup** or **Next wave** on the results. To set exact counts, choose **Enemy mix → Custom counts**. To share the fight, send the setup code and the squad size. See [practice with friends](lab-room.md) and [bot playback](bots.md).

## Driving it with control-dead-air

Preconditions: A new, offline profile and a standard build. Allow time for a wipe.

- **L1** `uv run --script tools/control-dead-air.py drive lab` submits a bad code and then the one above. Look for an error, then wave 1, a 44-round magazine and one target.
- **L2** `uv run --script tools/control-dead-air.py drive lab` wins, retries, changes the seed to 301 and wins again. Check **Same setup**, then **731 to 301**. Next wave restores the standard nine enemies and keeps the magazine.
- **L3** `uv run --script tools/control-dead-air.py drive lab` reloads the game. Check wave 2 and seed 301. After a wave 11 wipe check **0 / 100 XP** and no best wave. One kill in ordinary Survival must then earn 10 XP and **Best wave 01**.
- **L4** `uv run --script tools/control-dead-air.py drive custom` sets an invalid total, corrects it to four walkers, five runners and six brutes, then reloads the resulting code. Check the preview and launch buttons at all four sizes. In solo Uplink check wave 27, 15 left, 44 rounds and $4,567.

## Gotchas

The preview player count also selects the number of bots. **Play solo** always starts with one operator. Standard counts scale with the squad. An exact mix stays fixed until **Next wave** restores standard spawns.
