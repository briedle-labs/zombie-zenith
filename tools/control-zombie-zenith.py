#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright==1.66.1", "psutil==7.2.2"]
# ///
"""Play the packaged Zombie Zenith game in disposable Chrome profiles on Windows or a Linux cloud worker."""

import argparse
import ctypes
import ctypes.wintypes as win
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from collections.abc import Generator
from contextlib import contextmanager, suppress
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

import psutil
from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import Dialog, Page, expect, sync_playwright
from playwright.sync_api import TimeoutError as PlaywrightTimeout

ROOT = Path(__file__).resolve().parents[1]
WINDOWS = sys.platform == "win32"
EVIDENCE = Path(
    os.environ.get("ZOMBIE_ZENITH_EVIDENCE")
    or Path(os.environ["LOCALAPPDATA"] if WINDOWS else Path.home() / ".cache") / "zombie-zenith-verify"
)
# A cloud worker has no graphics card, so Chrome draws on the processor there.
CHROME = {"channel": "chrome"} if WINDOWS else {"executable_path": shutil.which("google-chrome")}
GRAPHICS = [] if WINDOWS else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
# Without a graphics card a full picture takes most of a second, and the game never advances more than 0.05
# seconds a frame. Drawing a small canvas under the full-size page keeps matches close to real time. The
# waits below are limits, so a longer one gives a slow machine time without changing what must happen.
PATIENCE = 1 if WINDOWS else 6
SKETCH = [] if WINDOWS else ["--webgl-antialiasing-mode=none"]
SMALL_CANVAS = "Object.defineProperty(window, 'devicePixelRatio', {get: () => 0.2});"
LOW_EFFECTS = "localStorage.setItem('deadair.fx', JSON.stringify('low'))"
PLAYERS = {
    "doctor": 1,
    "lab": 1,
    "custom": 1,
    "watch": 1,
    "labroom": 2,
    "labthree": 3,
    "labfour": 4,
    "labdrop": 2,
    "wipe": 1,
    "debrief": 1,
    "survival": 1,
    "settings": 1,
    "uplink": 1,
    "room": 2,
    "capacity": 5,
    "career": 1,
    "friends": 2,
    "invite": 2,
    "rescue": 2,
    "rejoin": 2,
}

# Headless Chrome can confine the real Windows cursor.
POINTER_LOCK = """
(() => {
  let target = null;
  const change = () => document.dispatchEvent(new Event('pointerlockchange'));
  Object.defineProperty(document, 'pointerLockElement', {get: () => target});
  Object.defineProperty(Element.prototype, 'requestPointerLock', {
    value: async function simulatedPointerLock() {
      await new Promise(resolve => setTimeout(resolve, 0));
      target = this;
      change();
    }, configurable: false, writable: false
  });
  document.exitPointerLock = () => {
    if (!target) return;
    target = null;
    setTimeout(change, 0);
  };
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') document.exitPointerLock();
  });
})();
"""


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def limit(ms: float) -> float:
    """The longest wait for something that takes this many milliseconds at most on a PC with a graphics card."""
    return ms * PATIENCE


def hold(page: Page, ms: float) -> None:
    """Let this much time pass in the match. Slow frames make the match run behind the clock on the wall."""
    if WINDOWS:
        page.wait_for_timeout(ms)
        return
    page.evaluate(
        """ms => new Promise(resolve => {
            let last = performance.now(), passed = 0;
            requestAnimationFrame(function step(now) {
                passed += Math.min(50, Math.max(0, now - last));
                last = now;
                if (passed >= ms) resolve();
                else requestAnimationFrame(step);
            });
        })""",
        ms,
    )


def cursor() -> tuple[int, int, int, int]:
    if not WINDOWS:
        return 0, 0, 0, 0
    rect = win.RECT()
    if not ctypes.windll.user32.GetClipCursor(ctypes.byref(rect)):
        raise ctypes.WinError()
    return rect.left, rect.top, rect.right, rect.bottom


@contextmanager
def playtest_slot() -> Generator[None, None, None]:
    if not WINDOWS:
        yield
        return
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.restype = win.HANDLE
    kernel.CreateMutexW.argtypes = [ctypes.c_void_p, win.BOOL, win.LPCWSTR]
    kernel.CloseHandle.argtypes = kernel.ReleaseMutex.argtypes = [win.HANDLE]
    gate = kernel.CreateMutexW(None, True, r"Local\ZombieZenithPlaytest")
    if not gate:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        if ctypes.get_last_error() == 183:
            raise RuntimeError("Another Zombie Zenith playtest is running. Retry after it exits.")
        try:
            yield
        finally:
            kernel.ReleaseMutex(gate)
    finally:
        kernel.CloseHandle(gate)


@contextmanager
def served(game: Path) -> Generator[str, None, None]:
    """Serve the packaged game from this PC, because an invite link needs a web address."""
    page = game.read_bytes()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            found = self.path == "/"
            self.send_response(200 if found else 404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            if found:
                self.wfile.write(page)

        def log_message(self, format: str, *args: object) -> None:
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://localhost:{server.server_port}/"
    finally:
        server.shutdown()
        server.server_close()


class Proof:
    def __init__(self, journey: str) -> None:
        stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S.%fZ")
        self.path = EVIDENCE / f"{stamp}-{journey}"
        self.path.mkdir(parents=True)
        self.steps: list[str] = []
        self.bounds = cursor()
        print(self.path, flush=True)

    def log(self, message: str) -> None:
        self.steps.append(message)
        print(message, flush=True)
        with (self.path / "steps.txt").open("a", encoding="utf-8") as out:
            print(message, file=out)

    def see(self, page: Page, label: str) -> None:
        require(cursor() == self.bounds, "Windows cursor bounds changed")
        page.screenshot(path=self.path / f"{label}.png")
        snapshot = page.locator("body").aria_snapshot()
        require(bool(snapshot.strip()), f"Empty screen at {label}")
        (self.path / f"{label}.aria.txt").write_text(snapshot, encoding="utf-8")
        self.log(f"Captured {label}")


def title(page: Page) -> None:
    require(
        page.evaluate("Element.prototype.requestPointerLock.name === 'simulatedPointerLock'"),
        "Pointer safety check failed. Refusing input.",
    )
    expect(page).to_have_title("ZOMBIE ZENITH")
    for control in ["#btnSolo", "#btnLab", "#btnHost", "#joinCode", "#joinForm button"]:
        page.locator(control).click(trial=True)
    try:
        page.wait_for_function("""() => {
            const gl = document.querySelector('#view').getContext('webgl2');
            if (!gl || gl.isContextLost()) return false;
            const pixels = new Uint8Array(4 * 128);
            gl.readPixels(gl.drawingBufferWidth / 2, gl.drawingBufferHeight / 2, 128, 1,
                          gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            return new Set(pixels).size > 4;
        }""")
    except PlaywrightTimeout as error:
        raise AssertionError(
            "The title opened without a rendered WebGL scene. Check Chrome WebGL and use the built HTML file."
        ) from error
    page.evaluate("document.fonts.ready.then(() => true)")


def playing(page: Page, proof: Proof) -> None:
    page.wait_for_function("document.pointerLockElement === document.querySelector('#view')")
    expect(page.locator("#pause")).to_be_hidden()
    expect(page.locator("#hud")).to_be_visible()
    require(cursor() == proof.bounds, "Windows cursor bounds changed during play")


def pause(page: Page, heading: str = "PAUSED") -> None:
    page.keyboard.press("Escape")
    expect(page.locator("#pauseTitle")).to_be_visible()
    expect(page.locator("#pauseTitle")).to_have_text(heading)


def first_kill(page: Page, proof: Proof, prefix: str = "") -> int:
    expect(page.locator("#waveSub")).to_have_text(re.compile(r"\d+ LEFT"))
    for field in ["#mag", "#score", "#cash", "#kills"]:
        expect(page.locator(field)).to_be_visible()
    expect(page.locator("#kills")).to_have_text("0 KILLS")
    expect(page.locator("#mag")).to_have_text("32")
    proof.see(page, prefix + "first-wave")
    proof.log("Hold right mouse to aim at the first attacker, then left mouse until one kill")
    page.mouse.down(button="right")
    hold(page, 700)
    page.mouse.down()
    try:
        expect(page.locator("#kills")).to_have_text("1 KILL")
    finally:
        page.mouse.up()
        page.mouse.up(button="right")
    shots = 32 - int(page.locator("#mag").inner_text())
    score = int(page.locator("#score").inner_text())
    require(shots > 0 and score >= 110, f"Expected ammo spent and kill points, got {shots=} {score=}")
    proof.log(f"One kill, rounds fired {shots}, score {score}")
    proof.see(page, prefix + "first-kill")
    return score


def open_board(page: Page, button: str = "#btnFriends") -> None:
    page.locator(button).click()
    expect(page.get_by_role("dialog")).to_be_visible()
    expect(page.locator("#friendsBody .is-you")).to_have_count(1)
    expect(page.locator("#friendsTable")).to_be_visible()
    for row in page.locator("#friendsBody tr").all():
        aligned = row.evaluate("""row => row.cells.length === 6 && Array.from(row.cells).every(
            cell => cell.getBoundingClientRect().top === row.cells[0].getBoundingClientRect().top)""")
        require(aligned, "Career cells must line up under their headers")


def career(page: Page, proof: Proof) -> None:
    proof.log("Set the callsign to ECHO, open the board and check the starting career")
    page.locator("#callsign").fill("ECHO")
    open_board(page)
    mine = page.locator("#friendsBody .is-you")
    expect(mine.locator(".kills")).to_have_text("0")
    expect(mine.locator(".rescues")).to_have_text("0")
    expect(page.locator("#myLevel")).to_have_text("01")
    expect(page.locator("#friendsBody tr")).to_have_count(1)
    proof.see(page, "fresh-board")
    page.keyboard.press("Escape")
    expect(page.locator("#btnFriends")).to_be_focused()
    page.locator("#btnSolo").click()
    playing(page, proof)
    first_kill(page, proof)
    proof.log("Leave a live run after one kill, then reopen the same file")
    pause(page)
    page.locator("#btnQuit").click()
    title(page)
    page.reload()
    title(page)
    open_board(page)
    expect(mine.locator(".kills")).to_have_text("1")
    expect(mine.locator(".best")).to_have_text("1")
    expect(page.locator("#myCareerNote")).to_contain_text("10 XP TOTAL")
    expect(page.locator("#myCallsign")).to_have_text("ECHO")
    proof.see(page, "saved-career")
    page.locator("#btnFriendsClose").click()
    proof.log("Change the callsign, start again, score once, restart and return to the title")
    page.locator("#callsign").fill("NORTH")
    page.locator("#btnSolo").click()
    playing(page, proof)
    first_kill(page, proof, "second-")
    pause(page)
    page.locator("#btnRestart").click()
    playing(page, proof)
    expect(page.locator("#kills")).to_have_text("0 KILLS")
    pause(page)
    page.locator("#btnQuit").click()
    title(page)
    page.reload()
    title(page)
    open_board(page)
    expect(page.locator("#friendsBody tr")).to_have_count(1)
    expect(mine.locator(".op")).to_contain_text("NORTH")
    expect(mine.locator(".kills")).to_have_text("2")
    expect(page.locator("#myCareerNote")).to_contain_text("20 XP TOTAL")
    expect(page.locator("#squadStats")).to_be_hidden()
    proof.see(page, "renamed-career")
    proof.log("Career retained exactly two kills, 20 XP and one row through a rename and restart")


def check_friends(host: Page, guest: Page, proof: Proof) -> None:
    for p, name in zip([host, guest], ["SIERRA", "BRAVO"], strict=True):
        title(p)
        p.reload()
        title(p)
        open_board(p)
        expect(p.locator("#friendsBody tr")).to_have_count(2)
        expect(p.locator("#friendsBody .is-you .op")).to_contain_text(name)
        expect(p.locator("#friendsBody tr").filter(has_text="BRAVO").locator(".kills")).to_have_text("0")
        expect(p.locator("#friendsBody tr").filter(has_text="SIERRA").locator(".kills")).to_have_text("1")
        expect(p.locator("#squadPicker option")).to_have_text("SURVIVAL · SIERRA + BRAVO")
        expect(p.locator("#squadWave")).to_have_text("01")
        expect(p.locator("#squadKills")).to_have_text("1")
        expect(p.locator("#squadRescues")).to_have_text("0")
        expect(p.locator("#shareStatsToggle")).to_be_hidden()
        proof.see(p, "saved-" + name)
        sort = p.locator("button[data-sort=kills]")
        sort.click()
        expect(p.locator("#friendsTable th[aria-sort]")).to_have_attribute("aria-sort", "descending")
        expect(p.locator("#friendsBody tr").first).to_contain_text("SIERRA")
        sort.click()
        expect(p.locator("#friendsTable th[aria-sort]")).to_have_attribute("aria-sort", "ascending")
        expect(p.locator("#friendsBody tr").first).to_contain_text("BRAVO")
        expect(p.locator("#friendsBody .rank")).to_have_text(["02", "01"])
        p.keyboard.press("Escape")
    proof.log("Squad and individual records persisted on both devices. Kill order reversed correctly.")
    guest.once("dialog", lambda d: d.accept())
    open_board(guest)
    guest.get_by_role("button", name="Forget SIERRA on this device").click()
    guest.reload()
    title(guest)
    open_board(guest)
    expect(guest.locator("#friendsBody tr")).to_have_count(1)
    expect(guest.locator("#friendsBody .is-you .op")).to_contain_text("BRAVO")
    expect(guest.locator("#squadStats")).to_be_hidden()
    host.reload()
    title(host)
    open_board(host)
    expect(host.locator("#friendsBody tr")).to_have_count(2)
    expect(host.locator("#squadStats")).to_be_visible()
    proof.see(guest, "forgotten")
    proof.log("Forgetting a friend removed the shared run on this device alone")


def room(pages: list[Page], proof: Proof, *, share_stats: bool = False) -> None:
    host, guest = pages[:2]
    squad = pages[:4]
    names = ["SIERRA", "BRAVO", "JULIET", "ALPHA"][: len(squad)]
    for player, name in zip(squad, names, strict=True):
        player.locator("#callsign").fill(name)
        player.locator("#callsign").blur()
    proof.log("SIERRA clicks Host co-op")
    host.locator("#btnHost").click()
    code = host.locator("#codeText")
    expect(code).to_have_text(re.compile("^[A-Z0-9]{4}$"), timeout=limit(20000))
    room_code = code.inner_text()
    proof.see(host, "invite")
    for i, player in enumerate(squad[1:], start=1):
        field = player.get_by_label("Room code")
        field.fill(room_code)
        if i == 1:
            proof.log("BRAVO submits the room code with Enter")
            field.press("Enter")
        else:
            proof.log(f"{names[i]} submits the code with Join")
            player.locator("#joinForm button").click()
        expect(player.locator("#roster li")).to_have_count(i + 1, timeout=limit(20000))
    roster = [re.compile(rf"^{name}\b") for name in names]
    for player in squad:
        expect(player.locator("#roster")).to_be_visible()
        expect(player.locator("#roster li")).to_have_text(roster, timeout=limit(10000))
    proof.see(host, "squad")
    proof.see(guest, "guest-lobby")

    for p in squad:
        expect(p.locator("#lobbyShareStats")).to_have_attribute("aria-checked", "false")
    if share_stats:
        proof.log("BRAVO opts in first. Wait for SIERRA, then verify the unplayed lobby stays private.")
        guest.locator("#lobbyShareStats").click()
        expect(guest.locator("#sharingNote")).to_contain_text("Waiting for the host")
        host.locator("#lobbyShareStats").click()
        for p in squad:
            expect(p.locator("#lobbyShareStats")).to_have_attribute("aria-checked", "true")
            expect(p.locator("#roster .sharing")).to_have_count(2)
        proof.see(host, "opt-in")
        open_board(guest, "#btnLobbyFriends")
        expect(guest.locator("#friendsBody tr")).to_have_count(1)
        expect(guest.locator("#squadStats")).to_be_hidden()
        proof.see(guest, "unplayed")
        guest.locator("#btnFriendsClose").click()
    if len(pages) == 5:
        extra = pages[-1]
        proof.log("Fifth player clicks Join with the same code")
        extra.get_by_label("Room code").fill(room_code)
        proof.see(extra, "fifth-ready")
        extra.locator("#joinForm button").click()
        extra.wait_for_function(
            """() => !document.querySelector('#lost').hidden ||
            document.querySelector('#menuMsg').textContent.includes('full')""",
            timeout=limit(20000),
        )
        proof.see(extra, "fifth-result")
        expect(extra.locator("#lost")).to_be_hidden()
        expect(extra.locator("#menuMsg")).to_have_text("That room is full (4 players).")
        title(extra)
        for player in squad:
            expect(player.locator("#roster li")).to_have_text(roster)
        proof.log("Fifth player can retry at the title. All four squad members remain.")

    proof.log("Host clicks Start and each guest clicks Deploy")
    host.locator("#btnStart").click()
    playing(host, proof)
    for player in squad[1:]:
        deploy = player.get_by_role("button", name="Deploy")
        deploy.click(timeout=limit(15000))
        playing(player, proof)
    for player, name in zip(squad, names, strict=True):
        expect(player.locator("#room")).to_be_visible()
        expect(player.locator("#roomCode")).to_have_text(room_code)
        expect(player.locator("#roomInfo")).to_have_text(f"{len(squad)} OPERATORS")
        expect(player.locator("#meName")).to_have_text(name)
        for teammate in names:
            if teammate != name:
                expect(player.locator("#team")).to_contain_text(teammate)
        expect(player.locator("#cash")).to_have_text("$0")
    if len(squad) == 4:
        for player, name in zip(squad, names, strict=True):
            expect(player.locator("#waveSub")).to_have_text(re.compile(r"^[1-9]\d* LEFT$"))
            proof.see(player, f"deployed-{name}")
        proof.log("All four stand still until the squad falls. Each card must fit with four players and four titles.")
        for player, name in zip(squad, names, strict=True):
            expect(player.locator("#over")).to_be_visible(timeout=limit(150000))
            results_fit(player, len(squad))
            proof.see(player, f"results-{name}")
        cards = [player.locator("#board small").all_inner_texts() for player in squad]
        require(all(card == cards[0] for card in cards), f"The players saw different titles: {cards}")
        proof.log(f"All four saw the titles {cards[0]}")
        return

    score = first_kill(host, proof)
    expect(guest.locator("#cash")).to_have_text(re.compile(r"^\$[1-9]\d*$"))
    share = int(guest.locator("#cash").inner_text()[1:])
    require(share in (50, 75), f"Expected half the first kill award, got {share}")
    expect(host.locator("#cash")).to_have_text(f"${score - share}")
    expect(guest.locator("#kills")).to_have_text("0 KILLS")
    proof.log(f"BRAVO received ${share} from SIERRA's kill")
    proof.see(guest, "guest-share")
    if not share_stats:
        one_more(host, guest, proof)
    proof.log("Host presses Escape and clicks End room")
    pause(host, "MENU")
    if share_stats:
        open_board(host, "#btnPauseFriends")
        expect(host.locator("#friendsBody tr")).to_have_count(2)
        expect(host.locator("#squadKills")).to_have_text("1")
        expect(host.locator("#squadTime")).not_to_have_text("00:00")
        proof.see(host, "sharing")
        host.locator("#btnFriendsClose").click()
    host.locator("#btnQuit").click()
    expect(guest.locator("#lostSub")).to_have_text("The host closed the room.")
    proof.see(guest, "closed")
    guest.locator("#btnLostQuit").click()
    title(guest)
    expect(guest.locator("#roomBest")).to_have_text("BEST WAVE 01")
    expect(guest.locator("#soloBest")).to_have_text("")
    proof.see(guest, "returned")
    if share_stats:
        check_friends(host, guest, proof)
    else:
        open_board(guest)
        expect(guest.locator("#friendsBody tr")).to_have_count(1)
        expect(guest.locator("#squadStats")).to_be_hidden()
        proof.see(guest, "private")


def results_fit(page: Page, players: int) -> None:
    """The card shows one title per player and needs no scrolling."""
    rows = page.locator("#board small")
    expect(rows).to_have_count(players)
    for row in rows.all():
        expect(row).to_have_text(re.compile(r"[A-Z]"))
    spare = page.locator(".card.over").evaluate("el => el.clientHeight - el.scrollHeight")
    require(spare >= 0, f"The results card is {-spare} pixels too tall")


def one_more(host: Page, guest: Page, proof: Proof) -> None:
    proof.log("Both stand still until the squad falls")
    for page in (host, guest):
        expect(page.locator("#over")).to_be_visible(timeout=limit(150000))
        expect(page.locator("#overTitle")).to_have_text("WAVE 1")
        expect(page.locator("#overLeft")).to_have_text(re.compile(r"^\d+ ZOMBIES? FROM CLEARING WAVE 1$"))
        expect(page.locator("#overEnd")).to_have_text(re.compile(r"^AN? (WALKER|RUNNER|BRUTE) GOT (SIERRA|BRAVO)$"))
        results_fit(page, 2)
    for field in ("#overLeft", "#overEnd"):
        require(host.locator(field).inner_text() == guest.locator(field).inner_text(), f"The two cards disagree in {field}")
    titles = [page.locator("#board small").all_inner_texts() for page in (host, guest)]
    require(titles[0] == titles[1], f"The two cards show different titles: {titles}")
    votes, mine = host.locator("#overVotes"), guest.locator("#board tr").filter(has_text="BRAVO")
    expect(votes).to_have_text("0 OF 1 WANT ONE MORE")
    proof.see(host, "results")
    proof.see(guest, "guest-results")

    proof.log("BRAVO presses R, takes it back and presses R again")
    hold(guest, 800)
    for count, mark in ((1, "READY"), (0, ""), (1, "READY")):
        guest.keyboard.press("r")
        expect(votes).to_have_text(f"{count} OF 1 WANT ONE MORE")
        expect(mine.locator(".mark")).to_have_text(mark)
        expect(host.locator("#board tr").filter(has_text="BRAVO").locator(".mark")).to_have_text(mark)
    expect(host.locator("#over")).to_be_visible()
    proof.log("SIERRA picks Uplink, and BRAVO sees the choice move")
    host.locator("[data-next=uplink]").click()
    expect(guest.locator("[data-next=uplink]")).to_have_attribute("aria-checked", "true")
    expect(guest.locator("[data-next=uplink]")).to_be_disabled()
    proof.see(guest, "ready")
    room_code = host.locator("#roomCode").inner_text()
    proof.log("SIERRA presses R. Both are ready, so Uplink starts and BRAVO never sees Deploy.")
    host.keyboard.press("r")
    for page in (host, guest):
        expect(page.locator("#waveSub")).to_have_text(re.compile(r"^ON AIR IN [2-4]$"))
        playing(page, proof)
        expect(page.locator("#over")).to_be_hidden()
        expect(page.locator("#objText")).to_contain_text("UPLINK")
        expect(page.locator("#roomCode")).to_have_text(room_code)
        expect(page.locator("#roomInfo")).to_have_text("2 OPERATORS")
    proof.see(guest, "next-run")
    expect(host.locator("#waveSub")).to_have_text(re.compile(r"\d+ LEFT"), timeout=limit(8000))


# Turn the mouse toward the red mark that shows where a hit came from, as a player would.
TURN_TO_HITS = """() => {
    const marks = [...document.querySelector('#dirs').children], before = marks.map(() => 0);
    requestAnimationFrame(function look() {
        marks.forEach((mark, i) => {
            const shown = Number(mark.style.opacity);
            if (shown > before[i]) {
                let turn = parseFloat(mark.style.transform.slice(7)) / 0.0022;
                for (; Math.abs(turn) > 1; turn -= Math.sign(turn) * Math.min(200, Math.abs(turn)))
                    window.dispatchEvent(new MouseEvent('mousemove', {movementX: Math.sign(turn) * Math.min(200, Math.abs(turn))}));
            }
            before[i] = shown;
        });
        if (!window.stopTurning) requestAnimationFrame(look);
    });
}"""


def debrief(page: Page, proof: Proof) -> None:
    page.locator("#btnSolo").click()
    playing(page, proof)
    expect(page.locator("#waveSub")).to_have_text(re.compile(r"\d+ LEFT"))
    cash = page.locator("#cash")
    held = lambda: int(cash.inner_text().replace("$", "").replace(",", ""))
    proof.log("Fire ahead, turning toward each hit, until there is enough cash for an upgrade. Then stand still and lose.")
    page.mouse.down()
    page.evaluate(TURN_TO_HITS)
    deadline = time.monotonic() + limit(60)
    while held() < 400:
        require(time.monotonic() < deadline and not page.locator("#over").is_visible(), "Fell before earning $400")
        page.wait_for_timeout(50)
    page.mouse.up()
    page.evaluate("window.stopTurning = true")
    proof.log(f"Holding {cash.inner_text()}")
    expect(page.locator("#over")).to_be_visible(timeout=limit(150000))
    expect(page.locator("#overTip")).to_have_text(f"You died holding ${held():,}. Press 1–6 to spend it, even mid-wave.")
    expect(page.locator("#nextRun")).to_be_hidden()
    results_fit(page, 1)
    proof.see(page, "advice")
    hold(page, 800)
    proof.log("Press R. A solo run restarts at once.")
    page.keyboard.press("r")
    playing(page, proof)
    expect(page.locator("#kills")).to_have_text("0 KILLS")
    expect(cash).to_have_text("$0")


def survival(page: Page, proof: Proof) -> None:
    proof.log("Click Play solo in Survival")
    page.locator("#btnSolo").click()
    playing(page, proof)
    expect(page.locator("#waveNum")).to_have_text("01")
    score = first_kill(page, proof)
    expect(page.locator("#cash")).to_have_text(f"${score}")
    proof.log("Press R to reload, then Escape")
    page.keyboard.press("r")
    expect(page.locator("#mag")).to_have_text("32")
    pause(page)
    proof.see(page, "reloaded-paused")
    proof.log("Choose Restart")
    page.locator("#btnRestart").click()
    playing(page, proof)
    expect(page.locator("#kills")).to_have_text("0 KILLS")
    expect(page.locator("#cash")).to_have_text("$0")
    proof.see(page, "restart")
    proof.log("Press Escape, choose Title and reload")
    pause(page)
    page.locator("#btnQuit").click()
    title(page)
    page.reload()
    title(page)
    expect(page.locator("#soloBest")).to_have_text("BEST WAVE 01")
    expect(page.locator("#roomBest")).to_have_text("")
    proof.see(page, "best")
    proof.log("Select Uplink, then Survival and press Enter on the reloaded title")
    page.locator("[data-mode=uplink]").click()
    expect(page.locator("#soloBest")).to_have_text("")
    proof.see(page, "separate-record")
    page.locator("[data-mode=survival]").click()
    page.reload()
    title(page)
    page.keyboard.press("Enter")
    playing(page, proof)
    expect(page.locator("#waveSub")).to_have_text("7 LEFT")
    expect(page.locator("#objText")).to_be_hidden()
    proof.see(page, "enter")


def uplink(page: Page, proof: Proof) -> None:
    proof.log("Select Uplink and reload")
    mode = page.locator("[data-mode=uplink]")
    mode.click()
    page.reload()
    title(page)
    expect(mode).to_have_attribute("aria-checked", "true")
    proof.see(page, "uplink-selected")
    proof.log("Press Enter to play solo")
    page.keyboard.press("Enter")
    playing(page, proof)
    status = page.locator("#objText")
    expect(status).to_have_text("UPLINK 0% · HOLD THE RING")
    expect(page.locator("#markers .uplink")).to_be_visible()
    proof.see(page, "outside-ring")
    proof.log("Walk forward with W to the orange ring, then hold position")
    page.keyboard.down("w")
    try:
        expect(status).to_have_text(re.compile("^TRANSMITTING"))
    finally:
        page.keyboard.up("w")
    expect(status).to_have_text(re.compile(r"^TRANSMITTING [1-9]\d*%"))
    expect(page.locator("#markers .uplink")).to_be_hidden()
    proof.log(status.inner_text())
    proof.see(page, "inside-ring")
    proof.log("Back out with S")
    page.keyboard.down("s")
    try:
        expect(status).to_contain_text("HOLD THE RING")
    finally:
        page.keyboard.up("s")
    expect(page.locator("#markers .uplink")).to_be_visible()
    proof.see(page, "left-ring")


def check_look(page: Page, proof: Proof, button: str, inverted: bool) -> None:
    start = page.locator(button)
    box = start.bounding_box()
    if box is None:
        raise AssertionError(f"Launch control missing: {button}")
    start.click()
    playing(page, proof)
    expect(page.locator("#waveSub")).to_have_text("7 LEFT")
    marker = page.locator("#markers .uplink")
    expect(marker).to_be_visible()
    label = "inverted" if inverted else "normal"
    proof.see(page, f"{label}-level")
    y = marker.evaluate("el => el.getBoundingClientRect().top")
    x = box["x"] + box["width"] / 2
    center = box["y"] + box["height"] / 2
    proof.log(f"Move the mouse down 80 pixels with {label} look")
    page.mouse.move(x, center + 80)
    page.wait_for_function(
        """([y, sign]) => {
        const marker = document.querySelector('#markers .uplink');
        return marker && sign * (marker.getBoundingClientRect().top - y) > 20;
    }""",
        arg=[y, 1 if inverted else -1],
        timeout=limit(3000),
    )
    after = marker.evaluate("el => el.getBoundingClientRect().top")
    proof.log(f"Uplink marker top moved from {y:.1f} to {after:.1f} pixels")
    proof.see(page, f"{label}-pull")
    page.mouse.move(x, center)
    pause(page)


def settings(page: Page, proof: Proof, invert: bool) -> None:
    menu = page.locator("#menuInvertY")
    switch = page.locator("#pauseInvertY")
    expect(menu, "The title is missing Invert Y. Check the game version.").to_be_visible()
    expect(menu).to_have_attribute("aria-checked", str(invert).lower())
    proof.log("Set callsign ECHO, choose Uplink, toggle Invert Y at the title and reload")
    page.locator("#callsign").fill("ECHO")
    page.locator("[data-mode=uplink]").click()
    menu.click()
    page.reload()
    title(page)
    expect(menu).to_have_attribute("aria-checked", str(not invert).lower())
    expect(page.locator("#callsign")).to_have_value("ECHO")
    proof.see(page, "saved-title")
    check_look(page, proof, "#btnSolo", not invert)
    expect(switch).to_have_attribute("aria-checked", str(not invert).lower())
    proof.see(page, "pause")
    proof.log("Toggle Invert Y with Space in the pause menu and resume")
    switch.press("Space")
    expect(switch).to_have_attribute("aria-checked", str(invert).lower())
    check_look(page, proof, "#btnResume", invert)
    proof.log("Raise sensitivity, lower volume, switch to low effects, return to Title and reload")
    page.locator("#sens").press("ArrowRight")
    page.locator("#vol").press("ArrowLeft")
    page.locator("#btnFx").click()
    proof.see(page, "adjusted")
    page.locator("#btnQuit").click()
    title(page)
    page.reload()
    title(page)
    expect(menu).to_have_attribute("aria-checked", str(invert).lower())
    expect(page.locator("#callsign")).to_have_value("ECHO")
    proof.log("Open Play solo again and read the saved controls under Escape")
    page.locator("#btnSolo").click()
    playing(page, proof)
    pause(page)
    expect(switch).to_have_attribute("aria-checked", str(invert).lower())
    expect(page.locator("#sensOut")).to_have_text("1.05")
    expect(page.locator("#volOut")).to_have_text("75")
    expect(page.locator("#btnFx")).to_contain_text("LOW")
    proof.see(page, "saved-pause")


def lab_open(page: Page, proof: Proof, label: str = "lab-setup") -> None:
    page.get_by_role("button", name="Combat Lab", exact=True).click()
    expect(page.locator("#labDialog")).to_be_visible()
    proof.see(page, label)


def lab_load(page: Page, code: str) -> None:
    page.locator("#labCode").fill(code)
    page.locator("#labLoad").click()
    expect(page.locator("#labError")).to_be_hidden()
    expect(page.locator("#labCode")).to_have_value(code)


def clean_records(page: Page) -> None:
    expect(page.locator("#soloBest")).to_have_text("")
    expect(page.locator("#roomBest")).to_have_text("")
    expect(page.locator("#titleCareerMeta")).to_contain_text("0 / 100 XP")


def hit_target(page: Page, proof: Proof) -> None:
    playing(page, proof)
    expect(page.locator("#waveSub")).to_have_text("1 LEFT", timeout=limit(12000))
    expect(page.locator("#mag")).to_have_text("44")
    page.mouse.down(button="right")
    hold(page, 820)
    page.mouse.down()
    try:
        expect(page.locator("#over")).to_be_visible(timeout=limit(20000))
    finally:
        page.mouse.up()
        page.mouse.up(button="right")
    expect(page.locator("#overTitle")).to_have_text("WAVE CLEARED")
    expect(page.locator("#btnOverFriends")).to_be_hidden()
    expect(page.locator("#stats div").nth(1).locator("b")).to_have_text("1")


def solo_lab(page: Page, proof: Proof) -> None:
    clean_records(page)
    lab_open(page, proof)
    page.locator("#labCode").fill("DA1-AAAAA")
    page.locator("#labLoad").click()
    expect(page.locator("#labError")).to_be_visible()
    proof.see(page, "rejected-bad-code")
    lab_load(page, "DA1-2TTE-CHBJ-03R")
    expect(page.locator("#labWave")).to_have_value("1")
    page.locator("#labSolo").click()
    hit_target(page, proof)
    expect(page.locator("#labResultCode")).to_have_value("DA1-2TTE-CHBJ-03R")
    proof.see(page, "one-target")
    page.locator("#btnAgain").click()
    hit_target(page, proof)
    expect(page.locator("#labComparison")).to_contain_text("Same setup")
    proof.see(page, "retry")
    page.locator("#btnEditLab").click()
    expect(page.locator("#labDialog")).to_be_visible()
    page.locator("#labSeed").fill("301")
    page.locator("#labSolo").click()
    hit_target(page, proof)
    expect(page.locator("#labComparison")).to_contain_text("731 to 301")
    proof.see(page, "changed-one-thing")
    page.locator("#btnNextLab").click()
    playing(page, proof)
    expect(page.locator("#waveNum")).to_have_text("02")
    expect(page.locator("#waveSub")).to_have_text("9 LEFT", timeout=limit(12000))
    expect(page.locator("#mag")).to_have_text("44")
    pause(page)
    page.locator("#btnQuit").click()
    page.reload()
    title(page)
    clean_records(page)
    lab_open(page, proof, "saved-setup")
    expect(page.locator("#labWave")).to_have_value("2")
    expect(page.locator("#labSeed")).to_have_value("301")
    lab_load(page, "DA1-4H2J-KXA0-KB")
    page.locator("#labSolo").click()
    playing(page, proof)
    expect(page.locator("#waveNum")).to_have_text("11")
    expect(page.locator("#over")).to_be_visible(timeout=limit(60000))
    expect(page.locator("#overTitle")).to_have_text("SQUAD DOWN")
    proof.see(page, "wipe")
    page.locator("#btnOverQuit").click()
    clean_records(page)
    proof.see(page, "untouched")
    page.locator("#btnSolo").click()
    playing(page, proof)
    first_kill(page, proof, "real-")
    pause(page)
    page.locator("#btnQuit").click()
    expect(page.locator("#titleCareerMeta")).to_contain_text("10 / 100 XP")
    expect(page.locator("#soloBest")).to_have_text("BEST WAVE 01")
    proof.see(page, "normal-progress")
    proof.log("PASS Clear, retry, edit, next wave, reload, wipe, practice isolation and normal XP.")


def custom_lab(page: Page, proof: Proof) -> None:
    lab_open(page, proof)
    page.locator("[data-preset=horde]").click()
    page.locator("[data-lab-mode=uplink]").click()
    page.locator('[data-lab-players="3"]').click()
    page.locator("#labWave").fill("27")
    page.locator('[data-lab-entry="west"]').click()
    page.locator('[data-lab-pace="0.5"]').click()
    page.locator("#labMixDrawer summary").click()
    page.locator("[data-lab-mixmode=custom]").click()
    page.locator("#labWalkers").fill("600")
    expect(page.locator("#labError")).to_be_visible()
    page.locator("#labSolo").click()
    expect(page.locator("#labDialog")).to_be_visible()
    page.locator("#labWalkers").fill("4")
    page.locator("#labRunners").fill("5")
    page.locator("#labBrutes").fill("6")
    expect(page.locator("#labMixTotal")).to_contain_text("TOTAL 15")
    expect(page.locator("#labTotalCount")).to_have_text("15")
    proof.see(page, "custom-mix")
    page.locator("#labMixDrawer summary").click()
    page.locator("#labGearDrawer summary").click()
    page.get_by_role("button", name="Increase SECOND WIND").click()
    page.locator("#labCash").fill("4567")
    page.locator("#labSeed").fill("4294967295")
    custom_code = "DA1-XQ6G-FE0X-NBV8-D4G9-SR9SD"
    expect(page.locator("#labCode")).to_have_value(custom_code)
    proof.see(page, "custom-loadout")
    page.locator("#labGearDrawer summary").click()
    page.locator("[data-preset=rush]").click()
    lab_load(page, custom_code)
    expect(page.locator("#labWave")).to_have_value("27")
    expect(page.locator("#labMixSummary")).to_contain_text("4W 5R 6B")
    expect(page.locator("#labGearSummary")).to_contain_text("3 UPGRADES")
    expect(page.locator("#labSeed")).to_have_value("4294967295")
    expect(page.locator("#labHeroEntry")).to_contain_text("West")
    expect(page.locator("#labHeroTag")).to_have_text("INCOMING FROM THE WEST")
    expect(page.locator("#labHeroEntry")).to_contain_text("0.5×")
    expect(page.locator("#labBotProfile")).to_have_value("steady")
    for width, height in [(1280, 720), (800, 500), (640, 480), (1440, 900)]:
        page.set_viewport_size({"width": width, "height": height})
        page.locator("#labCode").scroll_into_view_if_needed()
        proof.see(page, f"size-{width}")
        preview = page.locator(".lab-stage").bounding_box()
        controls = page.locator(".lab-controls").bounding_box()
        assert preview and controls
        require(
            controls["x"] >= preview["x"] + preview["width"]
            or controls["y"] >= preview["y"] + preview["height"],
            f"Controls overlap the preview at {width}x{height}: {preview}, {controls}",
        )
        for target in ("#labDialog", "#labSolo", "#labHost", "#labWatch"):
            expect(page.locator(target)).to_be_in_viewport(ratio=0.95)
    page.locator("#labSolo").click()
    playing(page, proof)
    expect(page.locator("#waveNum")).to_have_text("27")
    expect(page.locator("#mag")).to_have_text("44")
    expect(page.locator("#cash")).to_have_text("$4,567")
    expect(page.locator("#waveSub")).to_have_text("15 LEFT", timeout=limit(12000))
    expect(page.locator("#bannerSub")).to_have_text("INCOMING FROM THE WEST")
    proof.see(page, "custom-fight")
    pause(page)
    page.locator("#btnQuit").click()
    title(page)
    clean_records(page)
    proof.log(
        "PASS Entered a custom Uplink setup by hand and reloaded its code, checked four sizes and carried gear into play."
    )


def compare_bots(proof: Proof) -> dict:
    scenario = ["--a", "DA1-2B8YF", "--b", "DA1-E288N", "--players", "2", "--seed", "731", "--runs", "2"]
    runs = []
    for workers in (1, 2):
        command = ["node", "lab/cli.js", "compare", *scenario, "--jobs", str(workers), "--json"]
        proof.log(" ".join(command))
        result = subprocess.run(
            command, check=False, cwd=ROOT, text=True, encoding="utf-8", capture_output=True, timeout=limit(60)
        )
        evidence = proof.path / f"node-{workers}"
        evidence.with_suffix(".json").write_text(result.stdout, encoding="utf-8")
        evidence.with_suffix(".stderr.txt").write_text(result.stderr, encoding="utf-8")
        proof.log(f"Node exit {result.returncode}")
        require(result.returncode == 0, f"Node comparison failed: {result.stderr}")
        runs.append(json.loads(result.stdout))

    require(runs[0] == runs[1], "Changing the worker count changed the comparison")
    pairs = runs[0]["results"]
    require([row["seed"] for row in pairs] == [731, 732], "Missing or unordered trial")
    for pair in pairs:
        for side in ("a", "b"):
            fight = pair[side]
            require(fight["seed"] == pair["seed"], "Unpaired seed")
            require(fight["outcome"] == "clear" and fight["team"]["kills"] == 40, "Expected 40 kills")
            require(len(fight["players"]) == 2 and fight["team"]["shots"] > 0, "Expected two active bots")
    first = pairs[0]["a"]
    require(first["code"] == "DA1-2B8YF", "Wrong first challenge")
    proof.log(
        f"Two identical paired trials with one and two workers. First fight took {first['ticks']} ticks."
    )
    return first


def check_playback(page: Page, expected: dict) -> None:
    expect(page.locator("#overTitle")).to_have_text("WAVE CLEARED")
    expect(page.locator("#labResultCode")).to_have_value(expected["code"])
    figures = page.locator("#stats div b")
    seconds = figures.first.inner_text()
    require(
        seconds.endswith("s") and abs(float(seconds[:-1]) - expected["seconds"]) <= 0.05001,
        f"Playback took {seconds}, Node took {expected['seconds']}s",
    )
    expect(figures.nth(1)).to_have_text(str(expected["team"]["kills"]))
    expect(figures.nth(3)).to_have_text(str(expected["team"]["damageTaken"]))
    for bot in expected["players"]:
        row = page.locator("#board tr").filter(has_text=bot["name"])
        expect(row.locator("td")).to_have_text(
            [
                bot["name"],
                str(bot["kills"]),
                str(bot["heads"]),
                f"{bot['hits']}/{bot['shots']}",
                str(bot["downs"]),
                str(bot["rescues"]),
            ]
        )


def watch_crew(page: Page, proof: Proof) -> None:
    command = ["node", "lab/cli.js", "run", "--code", "DA1-2B8YF", "--players", "2", "--profile", "mixed", "--json"]
    proof.log(" ".join(command))
    result = subprocess.run(
        command, check=True, cwd=ROOT, text=True, encoding="utf-8", capture_output=True, timeout=limit(60)
    )
    (proof.path / "node-mixed.json").write_text(result.stdout, encoding="utf-8")
    fight = json.loads(result.stdout)["results"][0]["a"]
    require(fight["outcome"] == "clear", "Expected the mixed crew to clear the drill")
    lab_open(page, proof, "crew-setup")
    lab_load(page, fight["code"])
    page.locator('[data-lab-players="2"]').click()
    page.get_by_label("Bot players").select_option(label="Mixed crew")
    page.locator("#labWatch").click()
    expect(page.locator("#watchName")).to_have_text("MARKSMAN · BOT-01")
    page.locator("#watchSeat").click()
    expect(page.locator("#watchName")).to_have_text("MEDIC · BOT-02")
    page.locator("#watchSpeed").click()
    page.locator("#watchSpeed").click()
    proof.see(page, "crew")
    expect(page.locator("#over")).to_be_visible(timeout=limit(60000))
    check_playback(page, fight)
    proof.see(page, "crew-results")
    proof.log("PASS the mixed crew's 3D fight matched Node")


def watch_lab(page: Page, proof: Proof) -> None:
    expected = compare_bots(proof)
    clean_records(page)
    lab_open(page, proof)
    lab_load(page, expected["code"])
    page.locator('[data-lab-players="2"]').click()
    expect(page.locator("#labWatchMeta")).to_have_text("2P")
    page.locator('[data-lab-players="2"]').evaluate(
        "el => Promise.all(el.getAnimations().map(a => a.finished))"
    )
    proof.see(page, "two-bots")
    expect(page.locator("#labSpecLoadout")).to_be_in_viewport(ratio=1, timeout=limit(1800))
    page.locator("#labWatch").click()
    expect(page.locator("#watchBar")).to_be_visible()
    expect(page.locator("#pause")).to_be_hidden()
    page.locator("#watchPause").click()
    expect(page.locator("#watchPause")).to_have_text("Resume")
    page.locator("#watchSeat").click()
    expect(page.locator("#watchName")).to_contain_text("BOT-02")
    page.locator("#watchSpeed").click()
    page.locator("#watchSpeed").click()
    expect(page.locator("#watchSpeed")).to_have_text("4×")
    page.locator("#watchPause").click()
    expect(page.locator("#waveSub")).to_have_text(re.compile(r"\d+ LEFT"), timeout=limit(12000))
    expect(page.locator("#kills")).not_to_have_text("0 KILLS", timeout=limit(15000))
    proof.see(page, "in-action")
    expect(page.locator("#over")).to_be_visible(timeout=limit(60000))
    proof.see(page, "watch-results")
    proof.log(
        "Result "
        + page.locator("#stats").inner_text().replace("\n", " ")
        + " | "
        + page.locator("#board").inner_text().replace("\n", " ")
    )
    check_playback(page, expected)
    page.locator("#btnNextLab").click()
    playing(page, proof)
    expect(page.locator("#waveSub")).to_have_text("26 LEFT", timeout=limit(12000))
    pause(page)
    page.locator("#btnQuit").click()
    clean_records(page)
    proof.see(page, "watch-exit")
    proof.log(
        "PASS 3D playback matched Node in time, kills and both players' shots and hits. Solo rescales to one player."
    )
    watch_crew(page, proof)


def join_lab(pages: list[Page], proof: Proof, setup: str) -> tuple[str, list[str]]:
    host, guest = pages[:2]
    names = ["SIERRA", "BRAVO", "JULIET", "ALPHA"][: len(pages)]
    for player, name in zip(pages, names, strict=True):
        player.locator("#callsign").fill(name)
        player.locator("#callsign").blur()
    lab_open(host, proof)
    lab_load(host, setup)
    host.locator("#labHost").click()
    code = host.locator("#codeText")
    expect(code).to_have_text(re.compile("^[A-Z0-9]{4}$"), timeout=limit(20000))
    room_code = code.inner_text()
    for i, player in enumerate(pages[1:], start=2):
        field = player.get_by_label("Room code")
        field.fill(room_code)
        field.press("Enter")
        expect(player.locator("#roster li")).to_have_count(i, timeout=limit(20000))
    for player in pages:
        expect(player.locator("#roster li")).to_have_count(len(pages), timeout=limit(10000))
        expect(player.locator("#labBrief")).to_be_visible()
        expect(player.locator("#shareInLobby")).to_be_hidden()
        expect(player.locator("#labPreview")).to_contain_text("SEED 731")
        expect(player.locator("#labGear")).to_contain_text("44 rounds")
    expect(guest.locator("#labLobbyEdit")).to_be_hidden()
    proof.see(host, "host-lobby")
    proof.see(guest, "guest-lobby")
    return room_code, names


def deploy_guest(page: Page, proof: Proof, *, aim: bool = False) -> None:
    deploy = page.get_by_role("button", name="Deploy", exact=True)
    expect(deploy).to_be_visible(timeout=limit(15000))
    box = deploy.bounding_box()
    deploy.click()
    playing(page, proof)
    if aim:
        if box is None:
            raise AssertionError("Deploy button missing")
        # BRAVO spawns to the right of SIERRA. Turn left from the click to face the first attacker.
        page.mouse.move(box["x"] + box["width"] / 2 - 94, box["y"] + box["height"] / 2)


def private_board(page: Page, proof: Proof, label: str) -> None:
    open_board(page)
    expect(page.locator("#friendsBody tr")).to_have_count(1)
    expect(page.locator("#friendsBody .is-you .kills")).to_have_text("0")
    expect(page.locator("#squadStats")).to_be_hidden()
    proof.see(page, label)
    page.keyboard.press("Escape")


def lab_room(pages: list[Page], proof: Proof) -> None:
    host, guest = pages[:2]
    room_code, names = join_lab(pages, proof, "DA1-2TTE-CHBJ-03R")
    for attempt in range(2):
        host.locator("#btnAgain" if attempt else "#btnStart").click()
        playing(host, proof)
        for i, player in enumerate(pages[1:], start=1):
            deploy = player.get_by_role("button", name="Deploy", exact=True)
            expect(deploy).to_be_visible(timeout=limit(15000))
            expect(host.locator("#waveSub")).to_have_text("DEPLOYING")
            if i == len(pages) - 1 and not attempt:
                proof.see(host, "waiting")
                proof.see(player, "join")
            deploy_guest(player, proof, aim=bool(attempt) and i == 1)
        for player in pages:
            expect(player.locator("#roomCode")).to_have_text(room_code)
            expect(player.locator("#roomInfo")).to_have_text(f"{len(pages)} OPERATORS")
        hit_target(guest if attempt else host, proof)
        for player, name in zip(pages, names, strict=True):
            expect(player.locator("#over")).to_be_visible(timeout=limit(12000))
            expect(player.locator("#overTitle")).to_have_text("WAVE CLEARED")
            expect(player.locator("#labResultCode")).to_have_value("DA1-2TTE-CHBJ-03R")
            expect(player.locator("#board tr")).to_have_count(len(pages) + 1)
            for member in names:
                expect(player.locator("#board")).to_contain_text(member)
            shooter = "BRAVO" if attempt else "SIERRA"
            row = player.locator("#board tr").filter(has_text=shooter)
            expect(row.locator("td").nth(1)).to_have_text("1")
            expect(row.locator("td").nth(3)).to_have_text(re.compile(r"^1/[1-9]\d*$"))
            if attempt:
                expect(player.locator("#labComparison")).to_contain_text("Same setup")
            expect(player.locator("#btnOverFriends")).to_be_hidden()
            if player != host:
                expect(player.locator("#btnAgain")).to_be_disabled()
                expect(player.locator("#btnEditLab")).to_be_hidden()
            proof.see(player, f"result-{attempt + 1}-{name}")
    host.locator("#btnEditLab").click()
    expect(host.locator("#labDialog")).to_be_visible()
    host.locator("#labSeed").fill("301")
    host.locator("#labApply").click()
    for player in pages:
        expect(player.locator("#labPreview")).to_contain_text("SEED 301", timeout=limit(10000))
        expect(player.locator("#codeText")).to_have_text(room_code)
    proof.see(guest, "updated-in-place")
    host.locator("#btnStart").click()
    for player in pages[1:]:
        deploy_guest(player, proof)
    hit_target(host, proof)
    for player in pages:
        expect(player.locator("#over")).to_be_visible(timeout=limit(12000))
        expect(player.locator("#labComparison")).to_contain_text("731 to 301")
    proof.see(guest, "compare")
    for player in reversed(pages):
        player.locator("#btnOverQuit").click()
        title(player)
        clean_records(player)
    proof.see(host, "clean-title")
    private_board(guest, proof, "guest-board")
    private_board(host, proof, "host-board")
    proof.log(f"PASS {len(pages)} players, fresh deploy on retry, host edits, unchanged room and records.")


def early_lab(pages: list[Page], proof: Proof) -> None:
    host, first, late = pages
    code, names = join_lab(pages, proof, "DA1-2TTE-CHBJ-03R")
    host.locator("#btnStart").click()
    playing(host, proof)
    deploy_guest(first, proof)
    expect(host.locator("#waveSub")).to_have_text("DEPLOYING")
    expect(late.get_by_role("button", name="Deploy", exact=True)).to_be_visible()
    proof.see(host, "waiting-on-one")
    host.keyboard.press("Enter")
    expect(host.locator("#waveSub")).to_have_text("1 LEFT", timeout=limit(16000))
    proof.see(host, "started-early")
    deploy_guest(late, proof)
    hit_target(host, proof)
    for player, name in zip(pages, names, strict=True):
        expect(player.locator("#overTitle")).to_have_text("WAVE CLEARED", timeout=limit(12000))
        expect(player.locator("#board tr")).to_have_count(4)
        for who in names:
            expect(player.locator("#board")).to_contain_text(who)
        proof.see(player, "results-" + name)
    host.locator("#btnNextLab").click()
    playing(host, proof)
    for player in pages[1:]:
        deploy_guest(player, proof)
    for player in pages:
        expect(player.locator("#waveNum")).to_have_text("02")
        expect(player.locator("#roomCode")).to_have_text(code)
        expect(player.locator("#roomInfo")).to_have_text("3 OPERATORS")
        expect(player.locator("#mag")).to_have_text("44")
        expect(player.locator("#waveSub")).to_have_text("19 LEFT", timeout=limit(20000))
    proof.see(late, "next-wave")
    proof.log("Three on wave 2: " + late.locator("#waveSub").inner_text())
    for page in reversed(pages):
        pause(page, "MENU")
        page.locator("#btnQuit").click()
        title(page)
        clean_records(page)
    proof.log("PASS Three seats. Host shortcut, late deploy, same invite, standard next wave, no records.")


def departure_lab(pages: list[Page], proof: Proof) -> None:
    host, guest = pages[:2]
    join_lab(pages, proof, "DA1-2WAS-XDPF-8FD")
    host.locator("#btnStart").click()
    playing(host, proof)
    deploy_guest(guest, proof, aim=True)
    expect(guest.locator("#waveSub")).to_have_text("11 LEFT", timeout=limit(15000))
    guest.mouse.down(button="right")
    hold(guest, 820)
    guest.mouse.down()
    try:
        expect(guest.locator("#kills")).to_have_text("1 KILL", timeout=limit(10000))
    finally:
        guest.mouse.up()
        guest.mouse.up(button="right")
    proof.see(guest, "guest-kill")
    pause(guest, "MENU")
    expect(guest.locator("#btnPauseFriends")).to_be_hidden()
    guest.locator("#btnQuit").click()
    title(guest)
    clean_records(guest)
    proof.see(host, "after-departure")
    expect(host.locator("#over")).to_be_visible(timeout=limit(85000))
    expect(host.locator("#overTitle")).to_have_text("SQUAD DOWN")
    proof.see(host, "departure-result")
    expect(host.locator("#stats div").nth(1).locator("b")).to_have_text("1")
    expect(host.locator("#board")).to_contain_text("BRAVO")
    expect(host.locator("#board tr").filter(has_text="BRAVO")).to_contain_text("LEFT")
    expect(host.locator("#labComparison")).to_contain_text("Squad changed mid-wave")
    host.locator("#btnOverQuit").click()
    title(host)
    clean_records(host)
    proof.log("PASS A departing guest keeps the kill on the host scorecard.")


def wipe_camera(page: Page, proof: Proof) -> None:
    page.locator("[data-mode=uplink]").click()
    page.locator("#btnSolo").click()
    playing(page, proof)
    expect(page.locator("#waveSub")).to_have_text("7 LEFT", timeout=limit(12000))
    marker = page.locator("#markers .uplink")
    expect(marker).to_be_visible()
    proof.see(page, "standing")
    proof.log("Waiting for an ordinary Uplink wipe without moving.")
    before = page.wait_for_function(
        """() => {
            if (document.querySelector('#waveSub').textContent !== 'SIGNAL LOST') return false
            const marker = document.querySelector('#markers .uplink')
            return new Promise(resolve => {
                let peak = 0
                function sample() {
                    peak = Math.max(peak, marker.getBoundingClientRect().top)
                    if (!document.querySelector('#over').hidden) resolve(peak)
                    else requestAnimationFrame(sample)
                }
                sample()
            })
        }""",
        timeout=limit(130000),
    ).json_value()
    expect(page.locator("#over")).to_be_visible(timeout=limit(15000))
    after = marker.evaluate("el => el.getBoundingClientRect().top")
    proof.log(f"Uplink marker top moved from {before:.1f} to {after:.1f} after the wipe.")
    proof.see(page, "game-over")
    require(before - after > 25, "Camera did not drop to the ground on squad wipe.")
    proof.log("PASS Uplink camera dropped during the final fade.")


def second_wind(page: Page, proof: Proof) -> None:
    lab_open(page, proof)
    lab_load(page, "DA1-MTAY-FMAN-JR2T-TECG-XG05T")
    page.locator("#labSolo").click()
    playing(page, proof)
    expect(page.locator("#waveSub")).to_have_text("1 LEFT", timeout=limit(12000))
    cash, card = page.locator("#cash"), page.locator("#cards .upg").nth(5)
    expect(cash).to_have_text("$3,200")
    page.keyboard.press("6")
    expect(cash).to_have_text("$1,700")
    page.keyboard.down("Tab")
    expect(card).to_contain_text("HELD")
    proof.log("SIERRA buys Second Wind for $1,500 and stands still until it is used")
    expect(page.locator("#bannerSub")).to_contain_text("NO MORE UNTIL THE WAVE IS CLEAR", timeout=limit(40000))
    expect(card).to_contain_text("NEXT WAVE")
    proof.see(page, "sold-out")
    page.keyboard.press("6")
    hold(page, 300)
    expect(cash).to_have_text("$1,700")
    page.keyboard.up("Tab")
    proof.log("A second one is refused in the same wave with $1,700 in hand")
    expect(page.locator("#over")).to_be_visible(timeout=limit(40000))
    expect(page.locator("#overTitle")).to_have_text("SQUAD DOWN")
    page.locator("#btnOverQuit").click()
    title(page)


def rejoin(pages: list[Page], proof: Proof) -> None:
    host, guest = pages
    for player, name in ((host, "SIERRA"), (guest, "BRAVO")):
        player.locator("#callsign").fill(name)
        player.locator("#callsign").blur()
    host.locator("#btnHost").click()
    code = host.locator("#codeText")
    expect(code).to_have_text(re.compile("^[A-Z0-9]{4}$"), timeout=limit(20000))
    link = "https://zombie-zenith.pages.dev/#" + code.inner_text()
    proof.log("BRAVO pastes a whole invite link into the code box")
    field = guest.get_by_label("Room code")
    field.fill(link)
    expect(field).to_have_value(code.inner_text())
    field.press("Enter")
    expect(host.locator("#roster li")).to_have_count(2, timeout=limit(20000))
    host.locator("#btnStart").click()
    playing(host, proof)
    guest.get_by_role("button", name="Deploy").click(timeout=limit(15000))
    playing(guest, proof)
    first_kill(host, proof)
    expect(guest.locator("#cash")).to_have_text(re.compile(r"^\$[1-9]\d*$"))
    proof.log("BRAVO sweeps the yard with fire until a shot scores")
    guest.mouse.down(button="right")
    guest.mouse.down()
    deadline = time.monotonic() + limit(10)
    turn = 0
    while guest.locator("#score").inner_text() == "0":
        require(time.monotonic() < deadline, "BRAVO never hit anything")
        turn += 1
        guest.mouse.move(400 + 50 * (turn % 4) * (1 if turn % 8 < 4 else -1), 250)
        hold(host, 250)
    guest.mouse.up()
    guest.mouse.up(button="right")
    # Let the last shots reach the host and its answer come back.
    hold(host, 500)
    hold(guest, 500)

    def owned() -> list[str]:
        return [guest.locator(field).inner_text() for field in ("#cash", "#score", "#kills")]

    before = owned()
    proof.see(guest, "before-refresh")
    proof.log(f"BRAVO has cash, score and kills {before} and refreshes. Chrome must ask first.")
    asked: list[str] = []

    def answer(dialog: Dialog) -> None:
        asked.append(dialog.type)
        dialog.accept()

    guest.on("dialog", answer)
    guest.reload()
    require(asked == ["beforeunload"], f"Expected one question before leaving, got {asked}")
    title(guest)
    guest.locator("#callsign").fill("BRAVO-2")
    guest.locator("#callsign").blur()
    guest.get_by_label("Room code").fill(code.inner_text())
    guest.get_by_label("Room code").press("Enter")
    expect(guest.locator("#hud")).to_be_visible(timeout=limit(20000))
    expect(guest.locator("#cash")).to_have_text(before[0])
    require(owned() == before, f"The refresh changed {before} to {owned()}")
    expect(host.locator("#roomInfo")).to_have_text("2 OPERATORS")
    expect(host.locator("#team")).to_contain_text("BRAVO-2")
    proof.see(guest, "rejoined")
    proof.log(f"BRAVO-2 is back with {owned()}")

    proof.log("A duplicate of BRAVO's tab joins the same room as a third player")
    with guest.expect_popup() as opened:
        guest.evaluate("() => { window.open(location.href) }")
    copy = opened.value
    copy.wait_for_load_state()
    require(bool(copy.evaluate("sessionStorage.length")), "The new tab must start with a copy of the first tab's storage")
    copy.get_by_label("Room code").fill(code.inner_text())
    copy.get_by_label("Room code").press("Enter")
    expect(host.locator("#roomInfo")).to_have_text("3 OPERATORS", timeout=limit(20000))
    expect(guest.locator("#lost")).to_be_hidden()
    proof.see(host, "three")
    copy.close()

    proof.log("In a practice room with cash, BRAVO buys DRUM MAG and refreshes. A new seat would have the cash back and no upgrade.")
    pause(host, "MENU")
    host.locator("#btnQuit").click()
    guest.locator("#btnLostQuit").click()
    room_code, _ = join_lab(pages, proof, "DA1-D0EV-1RPN-FQ2T-TECH-BJ049")
    host.locator("#btnStart").click()
    playing(host, proof)
    deploy_guest(guest, proof)
    # Keys do nothing until the host has heard that everyone deployed.
    expect(guest.locator("#waveSub")).to_have_text("1 LEFT")
    expect(guest.locator("#cash")).to_have_text("$2,000")
    guest.keyboard.press("2")
    expect(guest.locator("#cash")).to_have_text("$1,300")
    expect(guest.locator("#mag")).to_have_text("56")
    guest.reload()
    title(guest)
    guest.get_by_label("Room code").fill(room_code)
    guest.get_by_label("Room code").press("Enter")
    expect(guest.locator("#hud")).to_be_visible(timeout=limit(20000))
    expect(guest.locator("#cash")).to_have_text("$1,300")
    expect(guest.locator("#mag")).to_have_text("56")
    proof.see(guest, "gear")
    proof.log("PASS The refresh kept the name, gear, cash and score, and a second tab got its own seat.")


def rescue(pages: list[Page], proof: Proof) -> None:
    host, guest = pages
    second_wind(host, proof)
    _, names = join_lab(pages, proof, "DA1-2TTE-CHBJ-03R")
    host.locator("#btnStart").click()
    playing(host, proof)
    deploy_guest(guest, proof)
    proof.log("Both stand still until the only zombie puts one of them down")
    timer = re.compile(r"^DOWN · (\d+)s")

    def seconds(page: Page) -> int | None:
        text = page.locator("#promptText").inner_text() if page.locator("#prompt").is_visible() else ""
        match = timer.match(text)
        return int(match[1]) if match else None

    deadline = time.monotonic() + limit(60)
    while not (fallen := [i for i, page in enumerate(pages) if seconds(page) is not None]):
        require(time.monotonic() < deadline, "Nobody went down")
        host.wait_for_timeout(100)
    down, helper = pages[fallen[0]], pages[1 - fallen[0]]
    # SIERRA starts on the left and BRAVO on the right, just too far apart to help.
    crawl = "d" if down == host else "a"
    before, health = seconds(down), int(helper.locator("#hpNum").inner_text())
    proof.log(f"{names[fallen[0]]} is down with {before} seconds and crawls toward the other player")
    proof.see(down, "down")
    down.keyboard.down(crawl)
    # The host runs the match, so its clock decides how long the fallen player has left.
    hold(host, 4000)
    down.keyboard.up(crawl)
    after, hurt = seconds(down), int(helper.locator("#hpNum").inner_text())
    proof.log(f"About 4 seconds later the timer shows {after} and the helper went from {health} to {hurt} health")
    require(before is not None and after is not None and 3 <= before - after <= 7, "The timer must lose only the time that passed")
    require(hurt < health, "The zombie must turn on the player who is standing")
    proof.see(helper, "helper")
    helper.keyboard.down("e")
    expect(helper.locator("#feed")).to_contain_text(f"YOU REVIVED {names[fallen[0]]}", timeout=limit(8000))
    helper.keyboard.up("e")
    expect(down.locator("#feed")).to_contain_text("GOT YOU UP")
    require(seconds(down) is None, "The rescued player must be standing")
    proof.see(down, "rescued")
    proof.log("PASS Second Wind sold out for the wave, zombies ignored the downed player and the rescue worked.")


def invite(pages: list[Page], proof: Proof, address: str) -> None:
    host, guest = pages
    expect(host.locator("#btnInvite")).to_be_hidden()
    host.locator("#callsign").fill("SIERRA")
    host.locator("#callsign").blur()
    host.context.grant_permissions(["clipboard-read", "clipboard-write"])
    proof.log("SIERRA clicks Host co-op, then Copy invite link")
    host.locator("#btnHost").click()
    code = host.locator("#codeText")
    expect(code).to_have_text(re.compile("^[A-Z0-9]{4}$"), timeout=limit(20000))
    host.locator("#btnCopyLink").click()
    expect(host.locator("#btnCopyLink")).to_contain_text("Copied")
    link = host.evaluate("navigator.clipboard.readText()")
    require(link == address + "#" + code.inner_text(), "The copied link must open this game and room")
    proof.see(host, "invite-link")

    proof.log("A phone opens the link and is told to use a computer")
    browser = host.context.browser
    require(browser is not None, "Lost the browser")
    phone = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    try:
        page = phone.new_page()
        page.add_init_script(POINTER_LOCK)
        page.goto(link)
        expect(page.locator("#needsPc")).to_be_visible()
        for control in ["#btnSolo", "#btnInvite", "#btnHost", "#btnLab"]:
            expect(page.locator(control)).to_be_hidden()
        page.locator("#btnSendLink").click(trial=True)
        proof.see(page, "phone")
    finally:
        phone.close()

    proof.log("BRAVO opens the link, picks a callsign and presses Enter")
    guest.goto(link)
    guest.reload()
    title(guest)
    expect(guest.locator("#btnInvite")).to_contain_text(code.inner_text())
    guest.locator("#callsign").fill("BRAVO")
    guest.locator("#callsign").blur()
    proof.see(guest, "invited")
    guest.keyboard.press("Enter")
    roster = [re.compile(r"^SIERRA\b"), re.compile(r"^BRAVO\b")]
    for player in pages:
        expect(player.locator("#roster li")).to_have_text(roster, timeout=limit(20000))
    expect(guest.locator("#btnCopyLink")).to_be_hidden()
    proof.see(guest, "joined")
    host.locator("#btnStart").click()
    playing(host, proof)
    guest.get_by_role("button", name="Deploy").click(timeout=limit(15000))
    playing(guest, proof)
    first_kill(host, proof)
    expect(guest.locator("#cash")).to_have_text(re.compile(r"^\$[1-9]\d*$"))
    proof.see(guest, "guest-share")
    pause(host, "MENU")
    host.locator("#btnQuit").click()
    expect(guest.locator("#lostSub")).to_have_text("The host closed the room.")
    guest.locator("#btnLostQuit").click()

    proof.log("BRAVO tries the old link after the room closed")
    guest.locator("#btnInvite").click()
    expect(guest.locator("#menuMsg")).to_contain_text("No room with that code", timeout=limit(20000))
    title(guest)
    proof.see(guest, "expired")


def run(journey: str, game: Path, proof: Proof, invert: bool, address: str) -> None:
    count = PLAYERS[journey]
    offline = count == 1
    pages: list[Page] = []
    errors: list[str] = []
    requests: list[str] = []
    expect.set_options(timeout=limit(5000))
    with playtest_slot(), sync_playwright() as pw:
        browser = pw.chromium.launch(
            **CHROME,
            headless=True,
            args=[
                *GRAPHICS,
                *SKETCH,
                "--disable-background-timer-throttling",
                "--disable-renderer-backgrounding",
                "--disable-backgrounding-occluded-windows",
            ],
        )
        process = None
        try:
            info = browser.new_browser_cdp_session().send("SystemInfo.getProcessInfo")
            pid = next(p["id"] for p in info["processInfo"] if p["type"] == "browser")
            process = psutil.Process(pid)
            proof.log(f"Chrome {browser.version} PID {pid}, {count} profiles, offline={offline}")
            width, height = (1280, 720) if offline else (800, 500)
            for _ in range(count):
                page = browser.new_page(offline=offline, viewport={"width": width, "height": height})
                pages.append(page)
                page.set_default_timeout(limit(12000))
                page.add_init_script(POINTER_LOCK)
                if not WINDOWS:
                    page.add_init_script(SMALL_CANVAS)
                page.on("pageerror", lambda err: errors.append(str(err)))
                page.on(
                    "request",
                    lambda req: (
                        requests.append("HTTP") if req.url.startswith(("http:", "https:")) else None
                    ),
                )
                page.on("websocket", lambda _: requests.append("WebSocket"))
                page.goto(address, wait_until="commit")
                # The settings journey starts from the standard effects and switches them itself.
                if not WINDOWS and journey != "settings":
                    page.wait_for_load_state()
                    # Save this once in the loaded page. Touching storage in an init script makes Chrome lose
                    # everything the game saved on about half of all reloads.
                    page.evaluate(LOW_EFFECTS)
                    page.reload(wait_until="commit")
            for page in pages:
                page.wait_for_load_state()
                title(page)
            require(not errors, f"Page errors at startup: {errors}")
            proof.see(pages[0], "title")
            if journey == "lab":
                solo_lab(pages[0], proof)
            elif journey == "custom":
                custom_lab(pages[0], proof)
            elif journey == "watch":
                watch_lab(pages[0], proof)
            elif journey in ("labroom", "labfour"):
                lab_room(pages, proof)
            elif journey == "labthree":
                early_lab(pages, proof)
            elif journey == "labdrop":
                departure_lab(pages, proof)
            elif journey == "wipe":
                wipe_camera(pages[0], proof)
            elif journey == "debrief":
                debrief(pages[0], proof)
            elif journey == "survival":
                survival(pages[0], proof)
            elif journey == "settings":
                settings(pages[0], proof, invert)
            elif journey == "uplink":
                uplink(pages[0], proof)
            elif journey == "career":
                career(pages[0], proof)
            elif journey == "rejoin":
                rejoin(pages, proof)
            elif journey == "rescue":
                rescue(pages, proof)
            elif journey == "invite":
                invite(pages, proof, address)
            elif journey in ("room", "capacity", "friends"):
                room(pages, proof, share_stats=journey == "friends")
            proof.log(f"HTTP requests and WebSockets observed: {len(requests)}")
            require(not offline or not requests, f"Unexpected offline traffic: {requests}")
            require(not errors, f"Page errors: {errors}")
        except Exception:
            for index, page in enumerate(pages, start=1):
                with suppress(Exception):
                    proof.see(page, f"failure-{index}")
            raise
        finally:
            browser.close()
            if process is not None:
                process.wait(timeout=10)
                proof.log(f"Chrome PID {process.pid} exited")
            require(cursor() == proof.bounds, "Windows cursor bounds changed at shutdown")
            if WINDOWS:
                proof.log(f"Windows cursor bounds unchanged {proof.bounds}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    doctor = commands.add_parser("doctor", help="check a fresh title screen")
    drive = commands.add_parser("drive", help="check the title and play one journey")
    drive.add_argument("journey", choices=[key for key in PLAYERS if key != "doctor"])
    drive.add_argument("--invert-y", action="store_true", help="expect the personal default in settings")
    drive.add_argument("--url", help="play the invite journey on a published copy of the same file")
    for command in (doctor, drive):
        command.add_argument(
            "--file", type=Path, help="check a specific packaged file instead of this build"
        )
    args = parser.parse_args()
    journey = getattr(args, "journey", "doctor")
    invert = getattr(args, "invert_y", False)
    if invert and journey != "settings":
        parser.error("--invert-y only applies to drive settings")
    url = getattr(args, "url", None)
    if url and journey != "invite":
        parser.error("--url only applies to drive invite")
    game = (args.file or ROOT / "Zombie Zenith.html").resolve()
    proof = Proof(journey)
    proof.log(f"Arguments {sys.argv[1:]}")
    result = 1
    try:
        if not args.file:
            inputs = [
                *(
                    path
                    for folder in (ROOT, ROOT / "art", ROOT / "view", ROOT / "lab", ROOT / "parts", ROOT / "screen")
                    for path in folder.glob("*.js")
                    if not path.name.endswith(".test.js")
                    and path.name not in {"cli.js", "balance.js", "batch.js", "jobs.js", "worker.js", "pool.js", "search.js", "golden.js"}
                ),
                ROOT / "lab/controls.html",
                ROOT / "lab/controls.css",
                *(ROOT / "screen").glob("*.css"),
                ROOT / "package.json",
                *ROOT.glob("pnpm-*.yaml"),
                ROOT / "pack.mjs",
                ROOT / "index.html",
            ]
            require(
                game.is_file() and all(f.stat().st_mtime_ns <= game.stat().st_mtime_ns for f in inputs),
                "Missing or stale Zombie Zenith.html. Install and build it as README.md says.",
            )
        digest = hashlib.sha256(game.read_bytes()).hexdigest()
        proof.log(f"{game} SHA256 {digest}")
        if journey != "invite":
            run(journey, game, proof, invert, game.as_uri())
        elif url:
            run(journey, game, proof, invert, url)
        else:
            with served(game) as address:
                run(journey, game, proof, invert, address)
        require(hashlib.sha256(game.read_bytes()).hexdigest() == digest, "Game changed during the drive")
        result = 0
    except (
        AssertionError,
        PlaywrightError,
        psutil.Error,
        OSError,
        RuntimeError,
        ValueError,
        subprocess.SubprocessError,
    ) as exc:
        proof.log(f"{type(exc).__name__}: {exc}")
    finally:
        report = {"journey": journey, "exit": result, "steps": proof.steps}
        (proof.path / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("PASS" if not result else "FAIL")
    return result


if __name__ == "__main__":
    sys.exit(main())
