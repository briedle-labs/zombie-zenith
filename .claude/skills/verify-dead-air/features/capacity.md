# Four seats and a full room

Four friends can play together. A fifth player gets a clear reason and can try another code without disturbing the squad.

## Sub-features

- **F1** Fill the room.
- **F2** Refuse an extra player at the title.
- **F3** Deploy all four players.

## How to get to it (user POV)

Choose **Host co-op**. Three friends submit the invite code with **Enter** or **Join**. A fifth person tries the same code. The host clicks **Start** and all three guests click **Deploy**.

## Driving it with control-dead-air

Preconditions: Internet access, working WebRTC and enough memory for five Chrome profiles with WebGL.

- **F1** `uv run --script tools/control-dead-air.py drive capacity` joins three guests. Every lobby lists SIERRA, BRAVO, JULIET and ALPHA.
- **F2** `uv run --script tools/control-dead-air.py drive capacity` clicks **Join** in the fifth profile. Compare `fifth-ready` and `fifth-result`. **That room is full (4 players).** appears at the usable title with no **Signal Lost** overlay. The four rosters stay intact.
- **F3** `uv run --script tools/control-dead-air.py drive capacity` starts the game and deploys the guests. Each `deployed` screenshot shows the same room, four operators and three teammates.

## Gotchas

A refusal before the fourth player joins cannot verify the limit. A connection timeout or a dropped lobby is a failure. Check the fifth screen even when the reason text is correct. The old overlay repeated the same message.
