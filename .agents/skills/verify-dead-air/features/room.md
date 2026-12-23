# Two-player co-op

A host shares a code. A friend joins, deploys and receives a share of kill cash even when the host takes the shot.

## Sub-features

- **R1** Host and join a private room.
- **R2** Deploy and share a reward.
- **R3** End the room and return to the title.
- **R4** Join from an invite link, on a computer or a phone.

## How to get to it (user POV)

Choose **Host co-op** on the title. For a host who started in Combat Lab, follow [practice rooms](lab-room.md). On a second copy enter the four-character code and press **Enter** or click **Join**. A host playing from a web address can also click **Copy invite link**. A friend who opens it clicks **Join room** or presses **Enter**. The host clicks **Start**. The guest clicks **Deploy**. The host can press **Esc** and choose **End room**.

## Driving it with control-dead-air

Preconditions: Internet access, reachable PeerJS signaling and a working WebRTC connection between the two new profiles.

- **R1** `uv run --script tools/control-dead-air.py drive room` hosts as SIERRA and submits the code with Enter as BRAVO. Both rosters must list both names.
- **R1** `uv run --script tools/control-dead-air.py drive capacity` uses the **Join** button for the next two guests. All four names appear on every roster.
- **R2** `uv run --script tools/control-dead-air.py drive room` starts and deploys. Both screens show the same code, two operators and the teammate. After SIERRA's kill BRAVO has half the kill reward and zero kills. Both cash balances together equal SIERRA's score.
- **R3** `uv run --script tools/control-dead-air.py drive room` ends the room. BRAVO sees **The host closed the room** and returns to a title with a co-op best wave and no solo record.
- **R4** `uv run --script tools/control-dead-air.py drive invite` serves the build from this PC, copies the link and opens it as BRAVO. The link must name the room. A phone sees **Play this one on a computer** and no play buttons. After the room closes, the same link says there is no room with that code.
- **R4** After `npm run share`, run the same drive with `--url https://dead-air-game.pages.dev/` to play the published copy.

## Gotchas

A copy opened from a file has no **Copy invite link** button, because friends cannot open a path on someone else's PC. An offline host can offer solo play. Only a real code and both peers in the same run count. Esc opens a menu during co-op while the wave keeps running.
