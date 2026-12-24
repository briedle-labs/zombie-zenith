# Bot playback and simulations

Needs Node.js 24 and a checkout that matches the game file. Run from the repo root. For custom policies, see [the experiment guide](../../../../lab/README.md).

- **A1 Compare upgrades:** `node lab/cli.js compare --a DA1-2B8YF --b DA1-E288N --players 2 --seed 731 --runs 2 --jobs 2 --json` plays both sides on seeds 731 and 732. Each side clears 40 targets per fight.
- **A2 Playback:** `drive watch` requires the same Node results from one and two workers (`node-1.json`, `node-2.json`). `two-bots` shows the loadout and 2P. `in-action` shows BOT-02, 4× speed and a kill.
- **A3 Scorecard:** `drive watch` matches it to the first Node fight: elapsed time to the displayed tenth of a second, team kills, damage taken and every operator row. Starting solo shows 26 left and leaves XP at zero.
- **A4 Mixed crew:** `drive watch` picks **Mixed crew**. BOT-01 reads MARKSMAN and BOT-02 MEDIC, and the scorecard matches `node-mixed.json`.
- **A5 Whole runs:** `node lab/cli.js survive --profile rookie,medic --runs 4 --waves 5 --jobs 2` prints the same numbers when repeated.

Scripted results do not measure network latency or human difficulty.
