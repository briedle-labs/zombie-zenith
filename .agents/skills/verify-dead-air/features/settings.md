# Saved controls and callsign

Each player can pick a name and look direction before starting, adjust controls during play and keep those choices when reopening the game.

## Sub-features

- **P1** Change the title preference and callsign.
- **P2** Change direction while paused and measure aim.
- **P3** Reopen the other settings.
- **P4** Check the alternative default.

## How to get to it (user POV)

Use **Callsign** and **Invert Y** on the title. Start solo and press **Esc** for sensitivity, Invert Y, volume and effects. Click a switch or focus it and press **Space**. **Resume** returns to the game.

## Driving it with control-dead-air

Preconditions: A fresh standard build for P1 through P3. For P4 build the alternative in a disposable checkout.

- **P1** `uv run --script tools/control-dead-air.py drive settings` checks that Invert Y starts off, enters ECHO, selects Uplink and clicks the switch. Reload shows ECHO and Invert Y on.
- **P2** `uv run --script tools/control-dead-air.py drive settings` pulls down, pauses, presses **Space** on the switch, resumes and repeats. The Uplink marker moves down with inversion and up without it. Check the two pairs of level and pull screenshots.
- **P3** `uv run --script tools/control-dead-air.py drive settings` changes both sliders and effects. After **Title**, reload and another start, the pause menu shows 1.05 sensitivity, 75 volume, low effects and the saved direction.
- **P4** `npm run build -- --invert-y` followed by `uv run --script tools/control-dead-air.py drive settings --invert-y` starts on. The title choice of off must survive reload. Restore the standard file with `npm run build`.

## Gotchas

A switch label alone cannot prove aim. Check the direction of the marker after the same mouse movement. Reopening the same file in the same profile proves local recall. Another profile starts fresh. The volume readout cannot prove audible sound.
