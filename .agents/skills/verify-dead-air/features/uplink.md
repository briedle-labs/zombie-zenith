# Uplink ring

Players walk into the orange ring to charge the signal. Stepping out changes the objective back to holding the ring.

## Sub-features

- **U1** Select and reopen Uplink.
- **U2** Start and stop transmitting.
- **U3** See the camera fall on a wipe.

## How to get to it (user POV)

Choose **Uplink** on the title. Click **Play solo** or press **Enter** after reopening the file. Face the starting marker, walk forward with **W**, then back out with **S**. In another run, stand still and let the squad fall.

## Driving it with control-dead-air

Preconditions: A fresh solo game with the first ring ahead and no other operator inside it.

- **U1** `uv run --script tools/control-dead-air.py drive uplink` selects Uplink, reloads and presses **Enter**. Confirm Uplink stays selected and the first wave says **Uplink 0% · Hold the ring**.
- **U1** `uv run --script tools/control-dead-air.py drive settings` uses the **Play solo** button. The Uplink marker appears above the same ring.
- **U2** `uv run --script tools/control-dead-air.py drive uplink` walks in and stops. Compare `outside-ring` and `inside-ring`. **Transmitting** must rise above zero. Backing out restores the marker and **Hold the ring** in `left-ring`.
- **U3** `uv run --script tools/control-dead-air.py drive wipe` starts solo Uplink and stays still. The ring marker must move up by more than 25 pixels as the viewpoint drops before the results appear. Compare `standing`, `game-over` and the measured position in `steps.txt`.

## Gotchas

Wait through standby. A visible marker proves neither movement nor progress. The opening charge does not establish a completed transmission or a team revival.
