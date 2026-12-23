---
name: verify-dead-air
description: "Use before reporting a change to Dead Air as done, or to drive Dead Air in Chrome. Check the packaged 3D game, Survival, Uplink, saved controls, Invert Y, career XP, private friends and squad records, co-op for two to four players, and Combat Lab practice, bot playback and headless simulations."
---

# Verify Dead Air

## Launch

Use Windows or a Linux cloud worker, desktop Chrome, Node.js with npm, and uv. From a disposable checkout at the repo root, build the [single-file game](../../../README.md).

```powershell
npm ci
npm run build
uv run --script tools/control-dead-air.py doctor
```

The build replaces `Dead Air.html` in that checkout. Never build over a player's copy. Each command after the build opens the file directly in a fresh headless Chrome, then closes it. No account or seed data is needed. Only `drive invite` starts a server, on this PC, for as long as it runs. Run one playtest at a time.

## Doctor

Run `uv run --script tools/control-dead-air.py doctor` first if anything looks wrong. It checks the package exists and is at least as recent as the source inputs, including Lab scripts, markup and styles. It reads the title, Solo, Combat Lab, Host, room code and Join controls, and samples a rendered WebGL frame without starting a run. Require `PASS` and exit 0. Every drive repeats these checks.

For a release saved in Downloads, append `--file "$HOME\Downloads\Dead-Air.html"` to either command. This skips the source age check. Match the printed SHA-256 to the intended artifact before using the evidence.

## Drive

Choose the changed paths in the [feature map](features/README.md). Run every relevant entry point. For a packaging or shared input change, run the whole list.

```powershell
uv run --script tools/control-dead-air.py drive survival
uv run --script tools/control-dead-air.py drive uplink
uv run --script tools/control-dead-air.py drive settings
uv run --script tools/control-dead-air.py drive career
uv run --script tools/control-dead-air.py drive room
uv run --script tools/control-dead-air.py drive invite
uv run --script tools/control-dead-air.py drive rescue
uv run --script tools/control-dead-air.py drive friends
uv run --script tools/control-dead-air.py drive capacity
uv run --script tools/control-dead-air.py drive lab
uv run --script tools/control-dead-air.py drive custom
uv run --script tools/control-dead-air.py drive watch
uv run --script tools/control-dead-air.py drive labroom
uv run --script tools/control-dead-air.py drive labthree
uv run --script tools/control-dead-air.py drive labfour
uv run --script tools/control-dead-air.py drive labdrop
uv run --script tools/control-dead-air.py drive wipe
```

Room, invite, rescue, friends, capacity, labroom, labthree, labfour and labdrop use temporary rooms over the real PeerJS service and WebRTC. Other drives use offline Chrome. Keep the room codes private. The driver uses the same controls as a player. Never set game state, seed records or bypass the lobby to get a pass.

For a simulation or playback change use Node.js 24 and the matching game build. `drive watch` compares two paired trials in Node with one and two workers. It saves stdout, stderr and exit status, then compares the 3D scorecard with the first fight. See [bot playback](features/bots.md) for the standalone command.

For changes to combat, XP or squad records also run `npm test`. It covers deterministic fights, level boundaries, repeated snapshots, rejoining a run, lineup changes and storage across tabs. Use the live drives to check what each player actually sees and keeps.

## Linux cloud worker

A fresh Claude cloud worker already has Node.js, uv and `google-chrome`. From the repo root:

```sh
npm ci                                                 # 2 s
npm test                                               # 4 s, 101 tests
npm run build                                          # 1 s
uv run --script tools/control-dead-air.py doctor       # 10 s, plus a one-time 52 MB Playwright download
for j in survival uplink settings career room invite rescue friends capacity lab custom watch labroom labthree labfour labdrop wipe; do
  uv run --script tools/control-dead-air.py drive $j || echo "FAILED $j"
done                                                   # 27 min
uv run --script tools/look-dead-air.py title aim close dusk night late uplink --out output/look   # 3 min 15 s
```

Run the loop in the background, because it outlasts a foreground command. One solo drive takes 35 to 80 seconds and a two-player room takes 1 to 2 minutes. `labthree` takes 2 minutes, `capacity` 4 and `labfour` 5. Run one at a time, since each uses most of the four processors. Rooms reached the public PeerJS server and WebRTC with no setup. Evidence goes to `~/.cache/dead-air-verify/`.

There is no graphics card, so on Linux the driver draws the scene on a small canvas with Effects on Low and gives every wait six times as long. The blurry scenery in its pictures is expected. The checks are the same as on Windows. `look-dead-air.py` sharpens the canvas for each picture, so judge art there. Leave `--time` to a PC with a graphics card.

In a new check, wrap time limits in `limit()` and use `hold()` when match time must pass. Never write `localStorage` from an init script on a page that reloads. Chrome then drops saved records on about half of the reloads.

## Look and speed

For a change to scenery, characters, effects or the on-screen display, photograph the scenes it touches and compare them with the same scenes from the last release. Add `--low` to see Effects set to Low. Page errors make it fail.

```powershell
uv run --script tools/look-dead-air.py title aim close yard yard-night dusk night late uplink --out output/look
uv run --script tools/look-dead-air.py late --time 20 --size 2560x1440 --scale 1.5 --out output/time
```

`--time` measures an uncapped wave 20 bot fight and takes the whole graphics card. A busy PC adds long frames to any build, so time the old and new packages in turn and compare those. The game lowers its own resolution when the card falls behind, so check the canvas width before trusting a faster result.

## Evidence

Open the run directory printed under `%LOCALAPPDATA%\dead-air-verify\`. Read `report.json` for the invocation, file digest, actions, observed results, exit code and cleanup. Inspect the before and after PNGs with their matching `.aria.txt` snapshots. Check what changed on screen and the side effect, such as a preference after reload or the guest's cash after a host kill. Offline runs fail on observed HTTP requests or WebSockets. Report the command, result and evidence path for each journey.

A drive that observed nothing fails. Zero rows or an empty table is a broken harness, not a pass.

A check is trusted once it has gone red. The capacity drive caught a fifth player stuck at Signal Lost in the build before the fix. For a regression, run the same drive on the failing package and the new build.

An entry point you could not reach is reported as unreached, with the command tried and the missing precondition, never as verified through another entry point.

Chrome can confine the Windows cursor even when headless. The driver substitutes pointer lock and its Escape release before loading the game. It still uses mouse input and measures visible aim. Leave native cursor capture, sound, feel and connectivity between different homes to a human playtest.

## Cleanup

On success or failure the driver closes its own Chrome and temporary profiles, waits for its recorded PID to exit and checks the Windows cursor bounds. It uses a private debugging pipe. If interrupted, check `steps.txt` and verify the recorded PID still belongs to that run before stopping it. Never stop Chrome by name. Keep the evidence.

## Helpers

[look-dead-air.py](../../../tools/look-dead-air.py) takes pictures and times frames. [control-dead-air.py](../../../tools/control-dead-air.py) contains the drives and pins the Python dependencies. Run `uv run --script tools/control-dead-air.py drive --help` for options. To test the alternative starting preference, run `npm run build -- --invert-y` and `uv run --script tools/control-dead-air.py drive settings --invert-y`, then rebuild the standard game with `npm run build`.
