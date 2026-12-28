#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright==1.66.1", "psutil==7.2.2"]
# ///
"""Record one co-op playtest as a journey that says what it saw, on which source, and what it left out.

`drive rescue` builds this checkout into a scratch folder, plays it through local-rooms.py, reads the
screens back and removes the scratch folder. The game file you play is never touched. It exits 0 only on
a pass. `cleanup --run ID` is for a drive that was killed.
"""

import argparse
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
from contextlib import suppress
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ROOMS = ROOT / ".agents/skills/verify-zombie-zenith/scripts/local-rooms.py"
EVIDENCE = (
    Path(os.environ["LOCALAPPDATA"] if sys.platform == "win32" else Path.home() / ".cache") / "zombie-zenith-verify"
)
LIMIT = 780  # Seconds. Mono stops a drive after 900, which would leave no time to clean up.
CHECKS = (
    *("build", "second-wind", "lobby", "down", "timer", "rescue"),
    *("drive", "local-signaling", "chrome-closed", "same-game", "cleanup"),
)
GAPS = [
    "the public PeerJS service, its relays and play between different homes",
    "the published web copy: this drive builds and plays the checkout",
    "bleeding out, spectating, rooms of three or four, and waves after the first",
    "sound, feel and Chrome's own pointer lock, which the driver simulates",
]
# What the driver prints when the game, rather than the machine, let it down.
VERDICTS = ("AssertionError", "TimeoutError")


def git(*args: str) -> bytes | None:
    with suppress(OSError, subprocess.SubprocessError):
        command = ["git", "--no-optional-locks", "-C", str(ROOT), *args]
        return subprocess.run(command, check=True, capture_output=True, timeout=60).stdout
    return None


def source() -> dict:
    """The commit, the local changes and a digest of the project's files. None where Git can't tell."""
    head, status = git("rev-parse", "HEAD"), git("status", "--porcelain", "--untracked-files=all")
    names = git("ls-files", "-coz", "--exclude-standard")
    digest = None
    if names is not None:
        total = hashlib.sha256()
        for name in sorted(set(names.split(b"\0")) - {b""}):
            path = ROOT / os.fsdecode(name)
            total.update(name + b"\0" + (hashlib.sha256(path.read_bytes()).digest() if path.is_file() else b"gone"))
        digest = total.hexdigest()
    return {
        "revision": head.decode().strip() if head else None,
        "changedPaths": None if status is None else [line[3:] for line in status.decode().splitlines()],
        "sourceSha256": digest,
    }


def doubts(before: dict, after: dict) -> list[str]:
    """Why the recorded commit may not be what this drive played."""
    found = [f"unknown source state: Git could not read {key}" for key in before if None in (before[key], after[key])]
    if before["revision"] != after["revision"]:
        found.append(f"HEAD changed during the drive: {before['revision']} to {after['revision']}")
    if before["sourceSha256"] != after["sourceSha256"]:
        found.append("the project's files changed during the drive")
    return found


def owned(scratch: Path) -> list:
    """Every process that this run started. Only they name its scratch folder in their command."""
    import psutil

    mark, found = os.path.normcase(scratch), {}
    for process in psutil.process_iter(["cmdline"]):
        if process.pid != os.getpid() and mark in os.path.normcase(" ".join(process.info["cmdline"] or [])):
            with suppress(psutil.Error):
                found |= {one.pid: one for one in (process, *process.children(recursive=True))}
    return list(found.values())


def collect(scratch: Path, folder: Path) -> None:
    """Put the playtest's own files beside the record. Publishing takes one flat folder."""
    for path in scratch.glob("proof/*/*"):
        shutil.move(path, folder / path.name)


def clean(scratch: Path, folder: Path) -> tuple[bool, str]:
    """Stop what is left of a run and remove its scratch folder. Safe to repeat."""
    notes = []
    until = time.monotonic() + 3
    while (left := owned(scratch)) and time.monotonic() < until:
        time.sleep(0.2)  # A process that just ended takes a moment to go.
    if left:
        import psutil

        for process in left:
            with suppress(psutil.Error):
                process.kill()
        psutil.wait_procs(left, timeout=10)
        notes.append(f"stopped {len(left)} leftover processes")
    try:
        collect(scratch, folder)
        for last in (False, False, True):
            if scratch.exists():
                shutil.rmtree(scratch, ignore_errors=not last)
                time.sleep(0 if last or not scratch.exists() else 1)
    except OSError as error:
        notes.append(f"scratch folder left: {error}")
    alive = [process.pid for process in owned(scratch)]
    notes.append(f"processes left: {alive or 'none'}")
    notes.append(f"scratch folder {'still there' if scratch.exists() else 'gone'}")
    text = "; ".join(notes)
    (folder / "cleanup.txt").write_text(text + "\n", encoding="utf-8")
    return not alive and not scratch.exists(), text


def build(scratch: Path, log: Path) -> str:
    """Package this checkout into the scratch folder, and return the file's SHA-256."""
    game = scratch / "Zombie-Zenith.html"
    pnpm = json.loads((ROOT / "package.json").read_bytes())["packageManager"]
    with log.open("ab") as out:
        for command in (
            ["npx", "-y", pnpm, "install", "--frozen-lockfile", "--silent"],
            ["node", "pack.mjs", "--out", str(game)],
        ):
            program = shutil.which(command[0])
            if not program:
                raise RuntimeError(f"{command[0]} is not on PATH")
            command[0] = program
            code = subprocess.run(
                command, check=False, cwd=ROOT, stdin=subprocess.DEVNULL, stdout=out, stderr=out, timeout=240
            ).returncode
            if code:
                raise RuntimeError(f"{' '.join(command)} exited {code}. See {log.name}")
    return hashlib.sha256(game.read_bytes()).hexdigest()


def play(scratch: Path, log: Path) -> int:
    """Run the playtest to its end or its limit, showing what it prints."""
    temporary = scratch / "tmp"  # Chrome's profiles go here, so none can outlive the run.
    temporary.mkdir()
    env = os.environ | dict.fromkeys(("TEMP", "TMP", "TMPDIR"), str(temporary))
    env |= {"ZOMBIE_ZENITH_EVIDENCE": str(scratch / "proof"), "PYTHONIOENCODING": "utf-8", "PYTHONUNBUFFERED": "1"}
    command = [sys.executable, str(ROOMS), "drive", "rescue", "--file", str(scratch / "Zombie-Zenith.html")]
    until = time.monotonic() + LIMIT
    with log.open("wb") as out, log.open(encoding="utf-8", errors="replace") as said:
        child = subprocess.Popen(command, cwd=ROOT, env=env, stdin=subprocess.DEVNULL, stdout=out, stderr=out)
        try:
            while child.poll() is None:
                if time.monotonic() > until:
                    raise TimeoutError(f"the playtest was stopped after {LIMIT} seconds")
                time.sleep(0.2)
                print(said.read(), end="", flush=True)
        except KeyboardInterrupt:
            with suppress(subprocess.TimeoutExpired, KeyboardInterrupt):
                child.wait(timeout=10)  # Ctrl+C reached it too, and it closes its own Chrome.
            raise
        finally:
            print(said.read(), end="", flush=True)
    return child.returncode


def judge(folder: Path, code: int, digest: str) -> tuple[list[dict], str]:
    """What the saved screens and the transcript show, and why the playtest stopped early if it did.

    A check whose evidence is absent is left out, so it counts as missing and never as a pass.
    """
    checks: list[dict] = []

    def screen(name: str) -> str:
        path = folder / f"{name}.aria.txt"
        return " ".join(path.read_text(encoding="utf-8").split()) if path.is_file() else ""

    def check(name: str, ok: object, expected: str, observed: str) -> None:
        checks.append({"name": name, "pass": bool(ok), "expected": expected, "observed": observed})

    log = (folder / "drive.log").read_text(encoding="utf-8", errors="replace")
    if card := screen("sold-out"):
        sold = re.search(r"\$1,700\b.*SECOND WIND SELF-REVIVE \W*NEXT WAVE", card)
        refused = "A second one is refused in the same wave with $1,700 in hand" in log
        check("second-wind", sold and refused, "sold out until the next wave with $1,700 unspent",
              f"card sold out: {bool(sold)}; second purchase refused: {refused}")
    if (host := screen("host-lobby")) and (guest := screen("guest-lobby")):
        rosters = [[name for name in ("SIERRA", "BRAVO") if name in text] for text in (host, guest)]
        full = all("OPERATORS 2/4" in text for text in (host, guest))
        check("lobby", full and rosters == [["SIERRA", "BRAVO"]] * 2, "both players on both rosters",
              f"host sees {rosters[0]}, guest sees {rosters[1]}, 2/4 on both: {full}")
    fallen = ""
    if (down := screen("down")) and (helper := screen("helper")):
        timer = re.search(r"DOWN · (\d+)s", down)
        asked = re.search(r"HOLD E · REVIVE (SIERRA|BRAVO)\b", helper)
        fallen = asked[1] if asked else ""
        check("down", timer and asked, "one player down, and the other offered the rescue",
              f"timer {timer[1] + 's' if timer else 'absent'}; helper offered {fallen or 'nobody'}")
    start = re.search(r"is down with (\d+) seconds", log)
    later = re.search(r"timer shows (\d+) and the helper went from (\d+) to (\d+) health", log)
    if start and later:
        lost, before, after = int(start[1]) - int(later[1]), int(later[2]), int(later[3])
        check("timer", 3 <= lost <= 7 and after < before, "3 to 7 seconds lost in 4, and the zombie on the helper",
              f"{lost} seconds lost; helper's health {before} to {after}")
    if rescued := screen("rescued"):
        up = re.search(r"\b(SIERRA|BRAVO) GOT YOU UP\b", rescued)
        still = re.search(r"DOWN · \d+s", rescued)
        check("rescue", up and fallen and up[1] != fallen and not still, "standing, thanks to the other player",
              f"got up by {up[1] if up else 'nobody'}; still down: {bool(still)}")
    # A playtest that stopped before the lobby says 0. That is no observation, so it counts as missing.
    if answered := re.search(r"^Signaling connections answered on this machine: ([1-9]\d*)", log, re.MULTILINE):
        check("local-signaling", int(answered[1]) >= 2, "both players signaled on this machine", f"{answered[1]} connections")
    if opened := re.search(r"^Chrome \S+ PID (\d+)", log, re.MULTILINE):
        closed = f"Chrome PID {opened[1]} exited" in log
        check("chrome-closed", closed, "the playtest closed its own Chrome", f"PID {opened[1]} exited: {closed}")
    if played := re.search(r" SHA256 ([0-9a-f]{64})", log):
        check("same-game", played[1] == digest, f"SHA-256 {digest}", f"SHA-256 {played[1]}")

    errors = re.findall(r"^(\w+): (.*)", log, re.MULTILINE)
    problem = next((f"{kind}: {text}" for kind, text in errors if kind.endswith("Error")), "")
    if code == 0 or problem.startswith(VERDICTS):
        check("drive", code == 0, "exit 0", f"exit {code}{', ' + problem if problem else ''}")
        return checks, ""
    return checks, f"the playtest exited {code} without a verdict: {problem or 'see drive.log'}"


def drive(journey: str) -> int:
    run = f"{datetime.now(UTC):%Y%m%dT%H%M%SZ}-{journey}-{uuid.uuid4().hex[:6]}"
    folder, scratch = EVIDENCE / run, Path(tempfile.gettempdir()).resolve() / f"zombie-zenith-{run}"
    folder.mkdir(parents=True)
    scratch.mkdir()
    started, clock, before = datetime.now(UTC), time.monotonic(), source()
    checks: list[dict] = []
    record = {
        "schemaVersion": 1,
        "project": "zombie-zenith",
        "journey": journey,
        "run": run,
        "revision": before["revision"],
        "dirty": None,
        "startedAt": started.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "elapsedMs": 0,
        "pass": False,
        "outcome": "incomplete",
        "failureReasons": [f"the drive was killed before it finished. Run cleanup --run {run}"],
        "environment": {
            "OS": platform.platform(),
            "python": platform.python_version(),
            "mode": "two headless Chrome profiles over local WebRTC, with signaling answered on this machine",
            "scratch": str(scratch),
        },
        "sourceSha256": before["sourceSha256"],
        "checks": checks,
        "missingRequiredChecks": list(CHECKS),
        "missingCoverage": GAPS,
        "artifacts": [],
    }

    def save() -> None:
        (folder / "summary.json").write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")

    save()  # Until the end, the record on disk says incomplete.
    print(f"run: {run}\nrecord: {folder / 'summary.json'}", flush=True)

    stopped, code, digest = "", 1, ""
    played = None
    try:
        digest = record["gameSha256"] = build(scratch, folder / "build.log")
        checks.append({"name": "build", "pass": True, "expected": "a package of this checkout", "observed": digest})
        played = play(scratch, folder / "drive.log")
    except KeyboardInterrupt:
        stopped, code = "interrupted", 130
    except (OSError, RuntimeError, ValueError, KeyError, subprocess.SubprocessError) as error:
        stopped = f"{type(error).__name__}: {error}"
    try:
        tidy, observed = clean(scratch, folder)
    except Exception as error:  # noqa: BLE001 - whatever stopped it belongs in the record
        tidy, observed = False, f"{type(error).__name__}: {error}"
    if played is not None:
        seen, early = judge(folder, played, digest)
        checks += seen
        stopped = stopped or early
    checks.append({"name": "cleanup", "pass": tidy, "expected": "no process or scratch folder left", "observed": observed})

    after = source()
    failed = [check for check in checks if not check["pass"]]
    missing = [name for name in CHECKS if name not in {check["name"] for check in checks}]
    unsure = doubts(before, after)
    reasons = [f"check failed: {check['name']} ({check['observed']})" for check in failed]
    reasons += [f"the drive stopped early: {stopped}"] if stopped else []
    reasons += [f"required checks did not run: {', '.join(missing)}"] if missing else []
    reasons += unsure
    paths = [state["changedPaths"] for state in (before, after)]
    record |= {
        "dirty": None if None in paths else any(paths),
        "changedPaths": None if None in paths else sorted({path for state in paths for path in state}),
        "finishedAt": datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "elapsedMs": round((time.monotonic() - clock) * 1000),
        "pass": not reasons,
        "outcome": "fail" if failed else "incomplete" if stopped or missing else "uncertain" if unsure else "pass",
        "failureReasons": reasons,
        "missingRequiredChecks": missing,
        "artifacts": sorted(path.name for path in folder.iterdir()),
    }
    save()
    print(f"{journey}: {record['outcome']}, {len(checks) - len(failed)} of {len(CHECKS)} checks passed")
    for reason in reasons:
        print(f"- {reason}")
    print(f"record: {folder / 'summary.json'}")
    return code if reasons else 0


def cleanup(run: str) -> int:
    folder = EVIDENCE / run
    record = json.loads((folder / "summary.json").read_bytes())
    scratch = Path(record["environment"]["scratch"])
    if record["run"] != run or scratch.name != f"zombie-zenith-{run}":
        raise SystemExit(f"{folder} is not the record of run {run}. Nothing was removed.")
    tidy, observed = clean(scratch, folder)
    print(observed)
    return 0 if tidy else 1


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        with suppress(AttributeError):
            stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("drive", help="play and record one journey").add_argument("journey", choices=["rescue"])
    commands.add_parser("cleanup", help="stop and remove what a killed drive left").add_argument("--run", required=True)
    args = parser.parse_args(argv)
    return drive(args.journey) if args.command == "drive" else cleanup(args.run)


if __name__ == "__main__":
    sys.exit(main())
