# Bot playback and simulations

Run paired fights without graphics, then watch one of the fights in 3D. Use the same build, setup, squad size and bot profile to repeat it.

## Sub-features

- **A1** Compare upgrades over the same seeds.
- **A2** Pause, swap viewpoints and change playback speed.
- **A3** Check the scorecard and take control in a new solo fight.
- **A4** Watch a crew with a different personality in each seat.

## How to get to it (user POV)

Open **Combat Lab**, load `DA1-2B8YF`, choose **2P** and **Steady**, then click **Watch bots**. Choose **Pause**, **Next view**, then **4×** and **Resume**. Read the scorecard, then choose **Play this solo**. See [the experiment guide](../../../../lab/README.md) for custom policies.

## Driving it with control-dead-air

Preconditions: Node.js 24, a checkout that matches the game file and a new offline Chrome profile. Each command below runs from the repository root.

- **A1** `node lab/cli.js compare --a DA1-2B8YF --b DA1-E288N --players 2 --seed 731 --runs 2 --jobs 2 --json` plays both sides for seeds 731 and 732. Each side should clear 40 targets per fight.
- **A2** `uv run --script tools/control-dead-air.py drive watch` compares the full Node results for one and two workers. Check the saved `node-1.json` and `node-2.json`. In `two-bots` check the loadout and 2P selection. In `in-action` check BOT-02, 4× speed and a kill.
- **A3** `uv run --script tools/control-dead-air.py drive watch` checks the scorecard against the first Node fight. Compare elapsed time to the displayed tenth of a second, team kills, damage taken and every operator row. Starting solo must show 26 left and leave XP at zero.
- **A4** The same drive picks **Mixed crew**. BOT-01 must read MARKSMAN and BOT-02 MEDIC. The scorecard must match the Node fight saved as `node-mixed.json`.
- **A4** `node lab/cli.js survive --profile rookie,medic --runs 4 --waves 5 --jobs 2` plays whole runs. Repeating it must print the same numbers.

## Gotchas

Bot speed affects viewing time. Scripted results do not measure network latency or human difficulty. A custom policy must run in Node. Keep the script alongside the setup code.
