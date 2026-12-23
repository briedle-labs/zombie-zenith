# Solo Survival

Players can start from the title with a click or Enter, shoot the first attacker and return to a best wave that survives a reload.

## Sub-features

- **S1** Start and fight.
- **S2** Reload and restart.
- **S3** Reopen the record and start from the keyboard.
- **S4** Learn the controls from the lines on screen.

## How to get to it (user POV)

Leave Survival selected. Click **Play solo** or press **Enter** with focus outside the fields and buttons. Hold right mouse to aim and left to fire. Use **R** to reload. Press **Esc** for **Restart** or **Title**. The best wave appears on the play button.

## Driving it with control-dead-air

Preconditions: A standard build with fresh records. Leave the first attacker in the starting crosshair.

- **S1** `uv run --script tools/control-dead-air.py drive survival` clicks **Play solo** and fires. Compare `first-wave` and `first-kill` for fewer than 32 rounds, one kill and matching positive cash and score.
- **S2** `uv run --script tools/control-dead-air.py drive survival` presses **R**, then **Esc**. Look for 32 rounds and **Paused**. **Restart** clears kills and cash.
- **S3** `uv run --script tools/control-dead-air.py drive survival` returns to **Title** and reloads. **Best wave 01** belongs only to solo Survival. Switching to Uplink hides it. Returning to Survival and pressing **Enter** after reload starts with seven enemies and no ring objective.
- **S4** `uv run --script tools/look-dead-air.py opening --out output/look` starts a first run in a fresh browser. `opening-move` says how to move, `opening-fire` says how to shoot and `opening-done` shows neither after a kill.

## Gotchas

Enter in the room code field submits a join request. A title screen with a saved record before the first run cannot prove that this run wrote it. If the opening shot misses, inspect `first-wave` and the failure screen.
