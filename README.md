# Zombie Zenith

The last radio tower on the ridge is still transmitting. Everything dead can hear it.

Survive the night at an alpine radio station in this 3D first-person game for one to four players. The horde hunts the squad. If everyone falls, the run ends.

## Play

1. Open **[zombie-zenith.pages.dev](https://zombie-zenith.pages.dev/)** in desktop Chrome or Edge with a mouse and keyboard.
2. To play without internet, download [**Zombie-Zenith.html**](https://github.com/briedle-labs/zombie-zenith/releases/latest/download/Zombie-Zenith.html) and open that instead.
3. Enter a callsign and choose **Survival** for your first run.
4. Select **Play solo** for an offline run, or follow the co-op steps below.

The game was called Dead Air until version 0.7.1. Its old address, dead-air-game.pages.dev, brings you here with your records.

## Get friends into a room

Friends need the link and a computer. There is nothing to install and no account. A phone shows a message to open the game on a computer.

1. One player opens [the game](https://zombie-zenith.pages.dev/), selects **Host co-op**, then **Copy invite link** and sends it to up to three friends.
2. Each friend opens the link and selects **Join room**. They can also type the four-character code on the title and select **Join**.
3. To keep a friends board, the host and each interested guest turn on **Share my stats** for this room. Look for **Sharing** beside their callsigns.
4. The host checks the roster and selects **Start**. Guests click **Deploy** to take control. You can also join a run already in progress. You start with cash to spend, and more of it the later you arrive.

The host’s computer runs the match. Closing the host window ends the session for everyone. **Esc** pauses solo. In a room the fight keeps going while you change settings.

Zombies leave a friend alone until they click **Deploy**, for up to 20 seconds.

The link opens only while the host keeps the room open. If you play from downloaded files, share the code instead and make sure everyone has the same build.

Co-op needs internet access. PeerJS introduces the browsers, which exchange game data over WebRTC. The game trusts friends to report their hits. Share room codes privately. If the game says two networks won’t connect, turn off any VPN or let another friend host. Some networks block peer connections. If you refresh the page in the middle of a run, join again to get your gear, cash and score back.

## Combat Lab

**Practice a single wave.** From the title, open **Combat Lab**. Pick **Runner Rush** to fight 30 runners, or choose **Enemy mix** to make your own. Pick a direction, change the spawn pace, then choose starting gear and cash. **Play solo** starts the fight. Practice leaves career XP, best waves and the friends board alone.

**Bring friends.** Select **Host co-op** and send the four-character room code. Everyone joins from the title and clicks **Deploy**. The host can press **Enter** to start before everyone has clicked. After the fight the host can retry, edit the setup or advance to the next wave without making a new room. **Next wave** keeps the seed, gear and starting cash and restores the standard mix, entry and pace.

**Watch the bots.** Paste `DA1-2B8YF`, select **Load**, choose **2P** and **Steady**, then **Watch bots**. Press **Space** to pause or **V** to switch views. Select the speed to cycle through 1×, 2× and 4×. Casual, Steady and Sharp differ only in skill. They use your gear and leave cash unspent. **Rookie**, **Cautious**, **Marksman** and **Medic** play like different people. They only know about zombies they could see or hear, and they buy their own upgrades before the wave. **Mixed crew** gives each seat a different one.

**Share a challenge.** Copy the `DA1-` setup code and tell your friends the squad size. A standard wave scales to the players who deploy. Custom counts stay fixed. A seed repeats the game's random choices, and your decisions still matter. To repeat a bot fight, use the same build, squad size and bot profile.

Agents can [run or compare hundreds of fights without graphics](lab/README.md) and bring any setup back to the game.

## Friends board and career

Open **Friends board** on the title screen or after a run. Select **Best wave**, **Kills**, **Rescues** or **Lvl** to sort. Your career follows you across callsign changes, solo runs and rooms. Each kill earns 10 XP, each wave your squad clears earns you 50 XP, and holding **E** to get someone back up earns 100 XP. Automatic revives give no rescue credit. Level 2 takes 100 XP, level 3 takes another 200, and so on. Everyone starts a run with the same gear regardless of level.

**Sharing starts off in each new room.** You can also change it under **Esc → Friends board**. Once the host and at least one guest opt in and play, those players exchange a callsign, a random player ID and career totals. Only participating players receive these stats. Each browser keeps its own copy. The next time you play together with sharing on, those rows update. Your list of other friends stays private. Use **×** by a friend on the title screen’s board to remove their row and your records together from this browser.

Start a run with everyone sharing to set a **squad record**. Choose a lineup and mode to see the wave, time, kills and rescues from its best run. Higher waves win, with ties decided by kills, then rescues, then time survived. If a new player joins mid-run, start a fresh run together to set a record for the new lineup.

**The web copy** updates itself when you reload the page. Records stay in that browser and do not carry over from a downloaded file.

**Updating a downloaded copy** works best if you close the game and replace the old HTML file in place. Keep the same filename, folder and browser profile. Your best wave carries over from older versions. There’s no account or cloud backup. If you see **Session only**, your browser can’t save new progress.

## Two ways to play

**Survival** gives you the whole outpost to run through. Pick up teal medkits for health.

**Uplink** gives double score for kills inside the orange ring. Cash stays the same. Teammates in the ring speed up the transmission. Finish it to heal and revive the squad, earn a bonus and overclock every gun. Then find the next ring.

In either mode, aim for the head and watch each other’s backs. Zombies ignore a downed player, who has 30 seconds to crawl, fire and get help. The clock stops while a teammate holds **E**. A rescue pushes nearby zombies back. If you bleed out, you can watch a teammate and return when the squad clears the wave. If the last player standing refreshes the page or loses their connection, the run waits 12 seconds for them. If they press **Leave**, it doesn't.

**The first waves are for finding your feet.** Zombies start out walking, hit softly and come a few at a time. A few can run from wave 2. Every wave is quicker and busier than the last, and by wave 8 they are at full strength. Your first time through, a line near the bottom of the screen tells you what to do next and goes away once you’ve done it.

**Wave 8 is the Pack**: nothing but Leapers. A Leaper crouches, shrieks and jumps to where you are heading, so turn back when you hear it. A headshot while it crouches stops the jump. Clear the Pack to overclock every gun and refill the ones you bought. It comes back every fifth wave.

**From wave 9 the others come in squads**, over one fence at a time, with a moment to breathe in between. A marker shows which fence.

Survival and Uplink never run out of waves. From wave 8 every wave brings tougher, faster and harder-hitting zombies, until the squad falls.

In co-op, a kill adds points to the shooter’s score and splits the cash between everyone in the squad. Each player spends their own share. Hits and rescues also pay the player who made them.

Use the break between waves to buy upgrades. Spending your in-game cash keeps your score intact. Upgrades last for the run.

When everyone has fallen, the results card shows how close you came, what got you, a title for each player and one thing to try. Press **R** for one more. In a room everyone presses **R** when they are ready, and the host picks the mode. Your browser tracks your highest wave separately for each mode and for solo and co-op.

## Controls

| Action | Control |
| --- | --- |
| Move | **W A S D** |
| Sprint | Hold **Shift** while moving forward |
| Look | Move the mouse |
| Pull the mouse back to look up | Turn on **Invert Y** beside your callsign or under **Esc** |
| Aim down sights | Hold the right mouse button |
| Fire | Hold the left mouse button |
| Reload | **R** |
| Swap between the carbine and the gun you bought | **Q** or the mouse wheel |
| Revive a nearby teammate | Hold **E** for 3 seconds |
| Use a gun locker or the Mast | Hold **E** beside it |
| See the armory during a wave | Hold **Tab** |
| Buy an upgrade | Press **1**–**6** |
| Release the mouse and change settings | **Esc** |

Your browser saves Invert Y, sensitivity, volume, music, effects, callsign and personal records locally. Each player chooses their own settings. Reopen the same file in the same browser to keep them. Moving or renaming the file, clearing browser data or using private browsing can reset them.

If your graphics card can’t keep up, the game softens the picture to stay smooth and sharpens it again between waves. If aiming still feels sluggish, press **Esc** and set **Effects** to **Low**.

## Armory

| Key | Upgrade | Price of each level |
| --- | --- | --- |
| **1** | Hollow Point adds 25% damage per level | $500, $900, $1,800, $4,000, $8,000 |
| **2** | Drum Mag adds 12 rounds per level to the carbine, and three eighths of a magazine to a bought gun | $400, $700, $1,100, $1,600 |
| **3** | Hair Trigger increases fire rate by 15% per level | $600, $1,000, $2,500, $6,000 |
| **4** | Quick Hands cuts reload time by 20% per level | $400, $800, $1,300 |
| **5** | Piercer lets shots pass through another zombie | $1,200, $2,400 |
| **6** | Second Wind gets you back up once. Buy it while you are down to get up at once. Each player can buy one per wave | $1,500, then $1,000 more for each one you buy in a run |

The first five work on every gun you carry.

**Gun lockers** light up after wave 1. Hold **E** beside one to buy its gun. You carry one bought gun next to your carbine, and it runs dry. Come back to the same locker for more ammo, at $100 times the wave and never less than $500.

| Gun | Where | Price | Good for |
| --- | --- | --- | --- |
| **SQUELCH 12**, a shotgun | The sandbags, north-east of the middle | $1,200 | A crowd within a few metres |
| **LONGWAVE**, a rifle | The supply crates, to the west | $2,000 | A line of them, and brutes |

**The Mast** goes live after wave 5. Hold **E** under the tower at the north fence for 2 seconds to buy AMPLIFY. Each pass adds 20% of base damage to every gun you carry. The first costs $7,500 and each one after costs $5,000 more. You can always buy another.

**Drops.** From wave 3 some of the dead leave something glowing. Run over it within 22 seconds and the whole squad gets it.

| Drop | What it does |
| --- | --- |
| **HOT MIC** | Any hit kills for 15 seconds. Brutes take triple damage |
| **PRIME TIME** | Double cash for 25 seconds |
| **OVERCLOCK** | 12 seconds of faster, harder fire with no reloading, and every bought gun is refilled |
| **CLEAR THE AIR** | Kills everything but brutes, and pays everyone |
| **ROLL CALL** | Everybody gets up beside whoever took it, at full health |

## Build a copy

Run these commands in the repository with Node.js and npm installed.

```sh
npx -y pnpm@11.20.0 install --frozen-lockfile
npm test
npm run build
```

Open `Zombie Zenith.html`. The build includes Three.js, PeerJS, fonts and their licenses. The game draws its own scenery and characters. It synthesizes most of its sound and mixes in a few [public domain recordings](docs/sounds.md).

Use `npm run build -- --invert-y` to start with Invert Y on. A saved choice always takes priority.

`npm run share` builds the web copy and publishes it to [zombie-zenith.pages.dev](https://zombie-zenith.pages.dev/). It needs a Wrangler login to the Cloudflare account that hosts the game. It reads that account's ID from `CLOUDFLARE_ACCOUNT_ID`, or else from `cloudflare-account.txt` in Mono's state folder on Ben's PC. In the private copy it refuses uncommitted edits and a commit whose tests haven't passed. `npm run share -- --anyway` skips that check. To publish your own copy, set `CLOUDFLARE_ACCOUNT_ID` and change the project name in `tools/share.mjs`. The page asks search engines not to list it, and anyone with the link can play. On a first visit it asks the old address for saved records, as [moved.js](moved.js) explains. Keep that address up until February 2027.

To check a build on Windows, follow the [playtests](.agents/skills/verify-zombie-zenith/SKILL.md). They open fresh Chrome profiles and leave your settings and records alone.

To hear a change without playing, run `uv run --script tools/hear-zombie-zenith.py --out output/hear`. It renders every sound and a one-minute fight, and measures how loud each one is.

`game.js` runs the menus, rooms and main loop. `hearing.js` decides what a player hears, `sound.js` makes it, and `gun-sounds.js` holds a recipe for each gun. `art/` builds the scenery, zombies, squad and gun. `view/` draws them and their effects. The rules in `rules.js`, `combat.js`, `operator.js` and `arena.js` never depend on either folder. Features plug in through `parts/` for rules and `screen/` for what players see and press. Read [how to add one](docs/building.md). `coach.js` picks the line a new player sees.

See the [glossary](CONTEXT.md) and the decisions about [co-op](docs/adr/0001-survival-with-friends.md), [first-person 3D](docs/adr/0002-first-person-3d.md) and [the shared simulation](docs/adr/0003-shared-combat-simulation.md).

## Contribute

Open a pull request here, or push to `main` if you have access. Changes that land on `main` flow back to the private copy where most work happens within about 10 minutes, so the next update builds on yours.
