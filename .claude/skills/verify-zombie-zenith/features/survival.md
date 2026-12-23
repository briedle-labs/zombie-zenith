# Solo Survival

S1 to S3 are `drive survival` on a standard build with fresh records.

- **S1 Fight:** clicks **Play solo** and fires. `first-wave` to `first-kill` shows fewer than 32 rounds, one kill and matching positive cash and score.
- **S2 Reload and restart:** **R**, then **Esc**, shows 32 rounds and **Paused**. **Restart** clears kills and cash.
- **S3 Saved record:** returns to **Title** and reloads. **Best wave 01** belongs only to solo Survival, so switching to Uplink hides it. Back in Survival, **Enter** starts with seven enemies and no ring objective.
- **S4 First-run hints:** `uv run --script tools/look-zombie-zenith.py opening --out output/look`. `opening-move` says how to move, `opening-fire` how to shoot, and `opening-done` shows neither after a kill.

Enter in the room code field submits a join request. A record already saved before the first run cannot prove this run wrote it. If the opening shot misses, inspect `first-wave` and the failure screen.

- **First-run hints:** `look-zombie-zenith.py opening --out output/look` must show `opening-move` and `opening-fire`, and neither hint in `opening-done` after a kill.
- **Results card:** `drive debrief` earns at least $400, then stands still and loses. `advice` must name the cash left, and **R** starts a new run at once.
