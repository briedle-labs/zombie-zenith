# Career and level

Your career follows the same game file and browser profile. A different callsign changes the name on your row. [Combat Lab](lab.md) and [bot replay](bots.md) leave your XP and best wave unchanged.

## Sub-features

- **C1** Open the board from a fresh title.
- **C2** Keep progress after leaving a live run.
- **C3** Carry a career across a rename, a new run and a restart.

## How to get to it (user POV)

Enter a callsign and open **Friends board**. Press **Esc** to close it. Select **Play solo**, take down the first attacker, press **Esc**, and choose **Title**. Reopen the file and check your row. Change the callsign and play again.

## Driving it with control-dead-air

Preconditions: A fresh offline profile and a working 3D title. The driver starts both runs in the same tab.

- **C1** `uv run --script tools/control-dead-air.py drive career` enters ECHO and opens the board. Expect one aligned row, level 1, no kills and no rescues. Esc returns focus to the board button.
- **C2** `uv run --script tools/control-dead-air.py drive career` gets one kill, leaves mid-wave and reloads. ECHO has one kill, wave 1 and 10 XP.
- **C3** `uv run --script tools/control-dead-air.py drive career` plays as NORTH, gets another kill, restarts and reloads. The restarted run shows zero kills. The board still has just one player, now NORTH with two kills, 20 XP and no squad record.

## Gotchas

A new browser profile starts a new career. Moving the file may do the same. **Session only** means the browser couldn’t save. When checking upgrades, replace a disposable older copy in place and preserve its profile. An older best wave carries over without backdating XP.
