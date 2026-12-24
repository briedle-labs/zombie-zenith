# Zombie Zenith verification map

[Launch and doctor](../SKILL.md#launch) first. Here and in each feature page, `drive x` means `uv run --script tools/control-zombie-zenith.py drive x` from the repo root. For rows marked Yes, use [`local-rooms.py`](../SKILL.md#drive) in its place. Run a repeated drive once per build and inspect all its listed outcomes.

| A change affects | Run | Room drive |
| --- | --- | --- |
| [Survival, shooting, reloading or best waves](survival.md) | `drive survival` | No |
| [The results card or solo restart](survival.md) | `drive debrief` | No |
| [Everyone going again in the same room](room.md) | `drive room` | Yes |
| [Uplink, the ring, signal progress or the camera on death](uplink.md) | `drive uplink` and `drive wipe` | No |
| [Callsign, Invert Y or saved settings](settings.md) | `drive settings` | No |
| [Career, XP or carryover between runs](career.md) | `drive career` | No |
| [Invites, shared rewards or ending a room](room.md) | `drive room` and `drive invite` | Yes |
| [Refreshing, reconnecting or seats](room.md) | `drive rejoin` and `npm test` | Yes |
| [Going down, rescues or Second Wind](rescue.md) | `drive rescue` | Yes |
| [Friends board, sharing or squad records](friends.md) | `drive friends` and `drive room` | Yes |
| [Four-player deployment or a full room](capacity.md) | `drive capacity` | Yes |
| [Combat Lab codes, loadouts, custom counts, retries and isolation](lab.md) | `drive lab` and `drive custom` | No |
| [Bot playback, controls and headless results](bots.md) | `drive watch` and `npm test` | No |
| [Guns, lockers, the Mast, drops, Leapers, squads or late joins](late-waves.md) | `look-zombie-zenith.py` posed scenes and `npm test` | No |
| Scenery, characters, effects, lighting or the on-screen display | [`look-zombie-zenith.py`](../SKILL.md#look-and-speed) and `drive survival` | No |
| [Practice rooms, staging, retry, edits and departures](lab-room.md) | `drive labroom`, `drive labthree`, `drive labfour` and `drive labdrop` | Yes |

- **Room changes:** all ten room drives.
- **Aiming changes:** `settings`, `survival` and `lab`.
- **Board changes:** also `career`, `lab` and the practice rooms.

## Gaps

`local-rooms.py` leaves the public PeerJS service and its relays untested. Ordinary drives cover only the opening wave. Lab drives also start later waves and check starting equipment. `rescue` covers one revival and one purchase. Bleeding out and spectating, restocking after a clear, a cut network and play between different homes need targeted playtests.
