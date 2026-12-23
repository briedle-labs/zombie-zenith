# Friends board and squad records

The board keeps the latest stats from friends you have played with and your best run together for each lineup and mode.

## Sub-features

- **B1** Keep stats private by default.
- **B2** Opt in for this room and play together.
- **B3** Compare personal and team results after leaving.
- **B4** Sort by kills and forget someone locally.

## How to get to it (user POV)

[Host an ordinary co-op room and join it](room.md). [Practice rooms](lab-room.md) hide sharing and leave the board alone. On both copies switch on **Share my stats** before starting. Play until the first kill. Open **Esc → Friends board** during the run. End the room and reopen **Friends board** on the title. Select a column to sort or **×** beside a friend to remove them from this device.

## Driving it with control-dead-air

Preconditions: Two isolated Chrome profiles, internet access, reachable PeerJS signaling and a working WebRTC connection.

- **B1** `uv run --script tools/control-dead-air.py drive room` leaves both switches off. After the host ends the room, the guest’s board shows just their own row and no squad record.
- **B2** `uv run --script tools/control-dead-air.py drive friends` enables sharing as BRAVO then SIERRA. Both names show **Sharing**. BRAVO still sees only one row until play begins. After SIERRA’s first kill the host sees both rows, one team kill and elapsed time.
- **B3** `uv run --script tools/control-dead-air.py drive friends` reloads both copies. Each shows the correct **You** tag, one kill for SIERRA and zero for BRAVO. The same Survival pair reached wave 1 with a team kill and zero rescues.
- **B4** `uv run --script tools/control-dead-air.py drive friends` sorts twice by kills. The rows reverse while SIERRA remains first in rank. BRAVO confirms removal of SIERRA. After reload only BRAVO’s board loses the friend and shared run.

## Gotchas

The host and at least one guest must opt in. A squad record needs the full starting group to share. Joining a run late can add a friend. Start another run together to set a new lineup’s record. Esc leaves the co-op fight running.
