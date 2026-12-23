# Dead Air verification map

Use the [launch and doctor instructions](../SKILL.md#launch) from the repo root. Start with a fresh standard build unless the recipe calls for the Invert Y build. Each command plays a whole journey in new, isolated profiles. Run a repeated command once per build and inspect all the listed outcomes.

| A change affects | Run | Needs internet during play |
| --- | --- | --- |
| [Survival, shooting, reloading or best waves](survival.md) | `drive survival` | No |
| [Uplink, the ring, signal progress or the camera on death](uplink.md) | `drive uplink` and `drive wipe` | No |
| [Callsign, Invert Y or saved settings](settings.md) | `drive settings` | No |
| [Personal career, XP or carryover between runs](career.md) | `drive career` | No |
| [Invites, shared rewards or ending a room](room.md) | `drive room` and `drive invite` | Yes |
| [Going down, rescues or Second Wind](rescue.md) | `drive rescue` | Yes |
| [Friends board, sharing or squad records](friends.md) | `drive friends` and `drive room` | Yes |
| [Ordinary four-player deployment or a full room](capacity.md) | `drive capacity` | Yes |
| [Combat Lab codes, loadouts, custom counts, retries and isolation](lab.md) | `drive lab` and `drive custom` | No |
| [Bot playback, controls and headless results](bots.md) | `drive watch` and `npm test` | No |
| Scenery, characters, effects, lighting or the on-screen display | [`look-dead-air.py`](../SKILL.md#look-and-speed) and `drive survival` | No |
| [Practice rooms, staging, retry, edits and departures](lab-room.md) | `drive labroom`, `drive labthree`, `drive labfour` and `drive labdrop` | Yes |

For room changes run all nine online drives. For aiming changes run settings, Survival and solo Lab. For board changes also run career, solo Lab and practice rooms. The driver opens only its own rooms. Keep the game file unchanged until it exits.

## Proof and gaps

Compare each action with the screenshots and accessibility snapshots next to `report.json`. Match the file hash to the build under test. Record failures and unreached entry points with the attempted command and missing condition. A blocked signaling service leaves co-op unverified even if all offline drives pass.

Ordinary drives cover the opening wave. Lab drives also start later waves and check starting equipment. The rescue drive covers one revival and one purchase. Save restocking after a clear, reconnects and play between different homes for targeted playtests.
