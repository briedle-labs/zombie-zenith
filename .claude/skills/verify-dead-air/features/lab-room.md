# Practice with friends

Invite up to three friends to retry a challenge together in the same room. The host chooses the setup. Practice leaves the friends board alone.

## Sub-features

- **R4** Join a practice room and deploy together.
- **R5** Retry and compare attempts without reconnecting.
- **R6** Keep a departing operator's contribution.
- **R7** Start early and advance without a new invite.

## How to get to it (user POV)

Open **Combat Lab**, load `DA1-2TTE-CHBJ-03R` and choose **Host co-op**. Friends on the same build enter the four-character room code on the title. Click **Start** and have each guest choose **Deploy**. After a clear, choose **Retry**. Change the seed through **Change setup → Apply to room** and start again.

## Driving it with control-dead-air

Preconditions: Internet access, PeerJS signaling and working WebRTC between two to four isolated profiles. Only use the room this run creates.

- **R4** `uv run --script tools/control-dead-air.py drive labroom` joins as BRAVO. Both players see seed 731, a 44-round magazine and no sharing switch. Look for **Deploying** on the host while the guest sees **Deploy**.
- **R5** `uv run --script tools/control-dead-air.py drive labfour` launches four players. SIERRA takes the first kill and BRAVO the retry. Every scorecard must credit the shooter and show all four names. Only the host can retry or edit. After the host changes the seed, the room code stays the same and results show **731 to 301**. Both checked friends boards show one row, zero kills and no squad record.
- **R6** `uv run --script tools/control-dead-air.py drive labdrop` joins an 11-enemy challenge. BRAVO takes the first kill and leaves. After the wipe, SIERRA still sees one team kill, **BRAVO · LEFT** and **Squad changed mid-wave**.
- **R7** `uv run --script tools/control-dead-air.py drive labthree` presses **Enter** while JULIET is still choosing **Deploy**. After the late deployment and a clear, the host picks **Next wave**. All three copies show the same room, wave 2, 44 rounds and 19 enemies.

## Gotchas

The host can wait for the entire squad or press **Enter** to start early. A practice retry needs a new **Deploy** from every guest. A setup code describes the fight. Only a room code connects players.
