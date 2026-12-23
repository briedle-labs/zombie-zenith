# Going down and getting back up

A downed player gets a fair chance at a rescue, and Second Wind cannot be bought over and over.

## Sub-features

- **D1** Buy Second Wind, use it and find it sold out until the wave is clear.
- **D2** Go down while a teammate stands. Zombies leave the downed player alone.
- **D3** Get rescued.

## How to get to it (user POV)

Take hits until your health runs out. Press **6** to buy Second Wind first, and hold **Tab** to see the armory during a wave. In co-op, crawl toward a teammate, who holds **E** beside you.

## Driving it with control-dead-air

Preconditions: Internet access, reachable PeerJS signaling and a working WebRTC connection between the two new profiles.

- **D1** `uv run --script tools/control-dead-air.py drive rescue` starts a solo Lab fight with $3,200, buys Second Wind and stands still. The card reads **HELD**, then **NEXT WAVE** once it is used. Pressing **6** again leaves $1,700. The attempt ends in **Squad down**.
- **D2** The same drive opens a room with one zombie. Whoever falls first crawls for 4 seconds. The timer must lose only the time that passed, and the other player must lose health.
- **D3** The helper holds **E** and sees **YOU REVIVED**. The rescued player is standing.

## Gotchas

A solo player has nobody to help, so running out of health ends the run. Clearing a wave restocks Second Wind and gets everyone up. `npm test` covers the restock, buying Second Wind while down, the 12-second wait for a dropped friend, the paused timer and the waves after 25.
