# Four seats and a full room

`drive capacity` needs memory for five Chrome profiles with WebGL.

- **F1 Fill the room:** every lobby lists SIERRA, BRAVO, JULIET and ALPHA.
- **F2 Refuse a fifth player:** after **Join**, compare `fifth-ready` and `fifth-result`. For about 12 seconds the lobby says it is trying again, in case someone just dropped. Then **That room is full (4 players).** appears at the usable title. A **Signal Lost** overlay is a failure even if it shows the right reason. The four rosters stay intact.
- **F3 Deploy:** each `deployed` screenshot shows the same room, four operators and three teammates.

A refusal before the fourth player joins does not verify the limit. A connection timeout or dropped lobby is a failure. The drive ends by letting all four players fall. Every `results` card must fit without scrolling and show the same four titles.
