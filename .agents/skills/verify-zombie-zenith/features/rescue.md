# Going down and getting back up

`drive rescue` covers:

- **D1 Second Wind:** a solo Lab fight starts with $3,200, buys one and stands still. The card reads **HELD**, then **NEXT WAVE** once used. Pressing **6** again leaves $1,700, though the next one costs $2,500 anyway, so **NEXT WAVE** is the proof that it sold out. The attempt ends in **Squad down**.
- **D2 Going down:** in a room with one zombie, whoever falls first crawls for 4 seconds. The timer loses only the time that passed, and the other player loses health.
- **D3 Rescue:** the helper holds **E** and sees **YOU REVIVED**. The rescued player is standing.

`npm test` covers the restock after a clear, buying Second Wind while down, the 12-second wait for a dropped friend, the paused timer and the waves after 25.

## Record it

After a change to going down or rescues, record the drive on a clean commit:

```sh
uv run --script tools/journey.py drive rescue
```

In Mono, `python -IB mono.py check zombie-zenith --journey rescue --evidence DIR` from the root runs the same thing and keeps its logs. It needs Chrome, Node.js with npm, and uv, and takes about 2 minutes.

It builds the checkout into a scratch folder, so `Zombie Zenith.html` stays as it is. It then runs the drive through `local-rooms.py` and reads the saved screens again. A pass needs all 11 checks: `build`, `second-wind`, `lobby`, `down`, `timer`, `rescue`, `drive`, `local-signaling`, `chrome-closed`, `same-game` and `cleanup`.

`summary.json`, in the folder it prints, holds the commit, local changes, each check and what the drive doesn't cover.

| `outcome` | Meaning |
| --- | --- |
| `pass` | Every check passed on source that didn't change |
| `fail` | The game or the cleanup failed a check |
| `incomplete` | It never got an answer: Chrome is missing, the build failed, another playtest is running or someone stopped it |
| `uncertain` | The commit or the project's files changed during the drive |

If something killed the drive, run `uv run --script tools/journey.py cleanup --run ID` with the ID it printed. It stops only processes that name that run's scratch folder.
