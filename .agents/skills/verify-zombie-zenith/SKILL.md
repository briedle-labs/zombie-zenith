---
name: verify-zombie-zenith
description: "Use before reporting a change to Zombie Zenith as done, or to drive Zombie Zenith in Chrome: Survival, Uplink, settings, career, co-op rooms, friends board, Combat Lab, bot playback and simulations."
---

# Verify Zombie Zenith

## Launch

Needs Windows or a Linux cloud worker, desktop Chrome, Node.js with npm (24 for simulations and `drive watch`) and uv. From the root of a disposable checkout, build the [single-file game](../../../README.md).

```sh
npx -y pnpm@11.20.0 install --frozen-lockfile
npm run build
uv run --script tools/control-zombie-zenith.py doctor
```

The build replaces `Zombie Zenith.html`. Never build over a player's copy. Run one playtest at a time and leave the game file unchanged until it exits.

## Doctor

`doctor` checks that the package is at least as recent as its sources, the title controls work and WebGL renders. Require `PASS` and exit 0. Every drive repeats it.

For a downloaded release, append `--file "$HOME\Downloads\Zombie-Zenith.html"` to `doctor` or `drive`. This skips the source age check, so match the printed SHA-256 to the intended artifact.

## Drive

Pick journeys from the [feature map](features/README.md) and run every relevant entry point. Run all 19 for a packaging or shared input change.

```sh
uv run --script tools/control-zombie-zenith.py drive survival
```

- **Offline:** `survival uplink settings career lab custom watch wipe debrief`
- **Online**, in temporary rooms over the real PeerJS service and WebRTC: `room invite rescue rejoin friends capacity labroom labthree labfour labdrop`

Keep room codes private, and use only rooms the run creates. Only `drive invite` starts a server, on this machine while it runs. Never set game state, seed records or bypass the lobby to get a pass.

For combat, XP or squad record changes also run `npm test`. For simulation or playback changes see [bot playback](features/bots.md).

To test the alternative default, run `npm run build -- --invert-y`, then `drive settings --invert-y`, then restore the standard game with `npm run build`.

## Linux cloud worker

Node.js, uv and `google-chrome` are already there. All 19 drives take 27 minutes one at a time, so loop them in the background and record each failure.

- Seven `look-zombie-zenith.py` scenes take 3 min 15 s. Solo drives take 35 to 80 seconds, two-player rooms 1 to 2 minutes, `labthree` 2, `capacity` 4 and `labfour` 5. The first run downloads 52 MB of Playwright.
- With no graphics card, the driver uses a small canvas, low Effects and waits six times as long. Judge art from `look-zombie-zenith.py`, and leave `--time` to a PC with a graphics card.
- In a new check, wrap time limits in `limit()` and use `hold()` when match time must pass. Never write `localStorage` from an init script on a page that reloads. Chrome then drops saved records on about half of the reloads.

## Look and speed

For scenery, character, effect or on-screen display changes, photograph the affected scenes and compare them with the last release. `--low` shows Effects on Low. Page errors make it fail.

```sh
uv run --script tools/look-zombie-zenith.py title aim close yard yard-night dusk night late uplink --out output/look
uv run --script tools/look-zombie-zenith.py late --time 20 --size 2560x1440 --scale 1.5 --out output/time
```

`--time` measures an uncapped wave 20 bot fight and takes the whole graphics card. Time the old and new packages in turn, because a busy PC adds long frames. The game lowers its resolution when the card falls behind, so check the canvas width before trusting a faster result.

## Late waves

The drives stay in the opening waves. The Pack, zombie squads, drops, gun lockers and the Mast need a run that lasts, because the Lab plays none of them. Check these by hand or with a bot at the controls, on both screens of a room:

- **Wave 3:** the fifth kill leaves HOT MIC. When one player takes it, the other sees the banner and the name in the feed.
- **After wave 1 and wave 5:** the locker signs light, then the Mast. Each purchase shows in the other player's feed. **Q** and the wheel swap guns, and the reserve counts down for its owner.
- **Wave 8:** a Leaper crouches, shrieks and flies in an arc on both screens. Clearing the wave overclocks everyone.
- **Wave 9 and later:** a fence marker appears where each zombie squad climbs.
- **Joining late:** a new friend who joins on wave 6 starts with $5,000.

`npm test` covers a friend who joins on wave 6, and the 20 seconds a friend is left alone before **Deploy**. No drive waits those 20 seconds out. Run `node lab/balance.js` after any change to how hard the game is.

## Evidence

Each run prints its directory, under `%LOCALAPPDATA%\zombie-zenith-verify\` or `~/.cache/zombie-zenith-verify/`. Read `report.json` for the actions, file digest, results, exit code and cleanup. Inspect the before and after PNGs with their `.aria.txt` snapshots, plus the side effect, such as a preference after reload.

- Report the command, result and evidence path for each journey.
- Offline runs fail on any HTTP request or WebSocket.
- A drive that observed nothing fails, as do zero rows or an empty table.
- For a regression, the same drive must fail on the old package and pass on the new build.
- Report an unreached entry point as unreached, with the command tried and the missing precondition, never as verified through another one.
- The driver simulates pointer lock because Chrome can confine the Windows cursor even when headless. Native cursor capture, sound, feel and play between different homes need a human playtest.

## Sound

[hear-zombie-zenith.py](../../../tools/hear-zombie-zenith.py) renders the game's sounds to WAV files and measures them.

## Cleanup

The driver closes its own Chrome and profiles, waits for its PID to exit and checks the Windows cursor bounds. If interrupted, find the PID in `steps.txt` and confirm it still belongs to that run before stopping it. Never stop Chrome by name. Keep the evidence.
