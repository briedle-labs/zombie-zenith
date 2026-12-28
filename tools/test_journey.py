"""`journey.py drive rescue` never records a pass it did not see. A stand-in plays the game here."""

import importlib.util
import json
import pathlib
import sys

import pytest

TOOLS = pathlib.Path(__file__).resolve().parent
DIGEST = "ab" * 32
SCREENS = {
    "sold-out": "$1,700 1 HOLLOW POINT 6 SECOND WIND SELF-REVIVE ◇ NEXT WAVE",
    "host-lobby": "OPERATORS 2/4 · MODE SURVIVAL SIERRA · HOST · YOU BRAVO",
    "guest-lobby": "OPERATORS 2/4 · MODE SURVIVAL SIERRA · HOST BRAVO · YOU",
    "down": "DOWN · 30s · CRAWL TO YOUR SQUAD",
    "helper": "HOLD E · REVIVE SIERRA",
    "rescued": "BRAVO GOT YOU UP BRAVO 72 SIERRA 50",
}
SAID = f"""Zombie-Zenith.html SHA256 {DIGEST}
Chrome 159.0 PID 7, 2 profiles, offline=False
A second one is refused in the same wave with $1,700 in hand
SIERRA is down with 30 seconds and crawls toward the other player
About 4 seconds later the timer shows 26 and the helper went from 100 to 89 health
Chrome PID 7 exited
PASS
Signaling connections answered on this machine: 2
"""


class Desk:
    def __init__(self, folder: pathlib.Path, monkeypatch: pytest.MonkeyPatch):
        spec = importlib.util.spec_from_file_location("journey_under_test", TOOLS / "journey.py")
        assert spec and spec.loader
        self.journey = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.journey)
        self.evidence, self.scratch, self.game = folder / "evidence", folder / "scratch", folder / "game.py"
        self.scratch.mkdir()
        self.states = [{"revision": "c0", "changedPaths": [], "sourceSha256": "f0"} for _ in range(2)]
        self.plays()
        states = iter(self.states)
        monkeypatch.setattr(self.journey, "EVIDENCE", self.evidence)
        monkeypatch.setattr(self.journey, "ROOMS", self.game)
        monkeypatch.setattr(self.journey, "build", lambda scratch, log: DIGEST)
        monkeypatch.setattr(self.journey, "owned", lambda scratch: [])
        monkeypatch.setattr(self.journey, "source", lambda: next(states))
        monkeypatch.setattr(self.journey.tempfile, "tempdir", str(self.scratch))

    def plays(self, said: str = SAID, code: int = 0, **screens: str) -> None:
        """What the stand-in prints, saves and exits with. An empty screen was never captured."""
        saved = {name: text for name, text in (SCREENS | screens).items() if text}
        self.game.write_text(
            f"""import os, pathlib, sys
proof = pathlib.Path(os.environ["ZOMBIE_ZENITH_EVIDENCE"], "stamp-rescue")
proof.mkdir(parents=True)
for name, text in {saved!r}.items():
    (proof / (name + ".aria.txt")).write_text(text, encoding="utf-8")
pathlib.Path(os.environ["TEMP"], "chrome-profile").mkdir()
print({said!r}, end="")
sys.exit({code})
""",
            encoding="utf-8",
        )

    def drive(self) -> tuple[int, dict]:
        code = self.journey.main(["drive", "rescue"])
        [path] = self.evidence.glob("*/summary.json")
        return code, json.loads(path.read_text(encoding="utf-8"))


def failed(record: dict) -> list[str]:
    return [check["name"] for check in record["checks"] if not check["pass"]]


@pytest.fixture
def desk(tmp_path, monkeypatch):
    return Desk(tmp_path, monkeypatch)


def test_a_rescue_that_was_seen_passes_and_leaves_nothing(desk, capfd):
    code, record = desk.drive()
    assert (code, record["pass"], record["outcome"], record["failureReasons"]) == (0, True, "pass", [])
    assert (record["project"], record["journey"], record["revision"]) == ("zombie-zenith", "rescue", "c0")
    assert record["dirty"] is False
    assert sorted(check["name"] for check in record["checks"]) == sorted(desk.journey.CHECKS)
    assert record["missingCoverage"]
    [folder] = desk.evidence.iterdir()
    assert all(path.is_file() for path in folder.iterdir()), "publishing needs a flat folder"
    assert not list(desk.scratch.glob("zombie-zenith-*"))  # capfd keeps its own files there
    said = capfd.readouterr().out
    assert f"run: {folder.name}\n" in said
    assert said.rstrip().endswith(f"record: {folder / 'summary.json'}")


def test_exit_0_does_not_hide_what_the_screens_show(desk):
    desk.plays(rescued="DOWN · 26s BRAVO 72", helper="")
    code, record = desk.drive()
    assert (code, record["pass"], record["outcome"]) == (1, False, "fail")
    assert failed(record) == ["rescue"]
    assert record["missingRequiredChecks"] == ["down"]


@pytest.mark.parametrize(
    ("error", "outcome"),
    [
        ("AssertionError: Nobody went down", "fail"),
        ("RuntimeError: Another Zombie Zenith playtest is running. Retry after it exits.", "incomplete"),
    ],
)
def test_a_busy_pc_is_not_a_broken_game(desk, error, outcome):
    said = f"{error}\nFAIL\nSignaling connections answered on this machine: 0\n"
    desk.plays(said=said, code=1, **dict.fromkeys(SCREENS, ""))
    code, record = desk.drive()
    assert (code, record["pass"], record["outcome"]) == (1, False, outcome)
    assert error in " ".join(record["failureReasons"])


def test_a_failed_cleanup_is_not_a_pass(desk, monkeypatch):
    def locked(path, **_):
        raise PermissionError(f"in use: {path}")

    monkeypatch.setattr(desk.journey.shutil, "rmtree", locked)
    code, record = desk.drive()
    assert (code, record["outcome"], failed(record)) == (1, "fail", ["cleanup"])


@pytest.mark.parametrize(("key", "now"), [("revision", "c1"), ("sourceSha256", "f1"), ("sourceSha256", None)])
def test_a_source_change_during_the_drive_is_uncertain(desk, key, now):
    desk.states[1][key] = now
    code, record = desk.drive()
    assert (code, record["pass"], record["outcome"]) == (1, False, "uncertain")


if __name__ == "__main__":
    sys.exit(pytest.main([__file__]))
