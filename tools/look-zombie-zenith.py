#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright==1.66.1", "psutil==7.2.2"]
# ///
"""Photograph the packaged game and time its frames, through the same menus a player uses."""

import argparse
import ctypes
import ctypes.wintypes as win
import importlib.util
import json
import random
import re
import subprocess
import sys
import time
from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, nullcontext
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("drive", HERE / "control-zombie-zenith.py")
drive = importlib.util.module_from_spec(spec)
sys.modules["drive"] = drive
spec.loader.exec_module(drive)

# Setup codes from the Combat Lab. (code, bots, seconds after the wave starts to take pictures)
FIGHTS = {
    "dusk": ("DA1-DRM2-T5", 1, (3, 7)),
    "night": ("DA1-27D5-P5K", 2, (6, 11)),
    "late": ("DA1-43RE-6WQ", 4, (6, 11)),
    "uplink": ("DA1-27D5-FDG", 2, (5, 10)),
}
# Three walkers, a runner and a brute, all from the side the player faces.
CLOSE = "DA1-8GM6-5X8J-CB4"
# Match seconds after the wave starts. The runner arrives long before the walkers, and the brute is last.
# The player only stands there, so later pictures cost health and by about 25 seconds the player is nearly dead.
RUNNER_NEAR, WALKERS_NEAR, BRUTE_NEAR = 11.7, 21.7, 22.7
# One distant walker, so there is time to turn and look in every direction.
AROUND = {"yard": "DA1-2TTE-CGYC-443", "yard-night": "DA1-2TTE-CGYC-TVZ"}
# Posed by tools/look-stage.js in a copy of the game made for pictures, so these need no fight to reach them.
STAGED = ["guns", "signs", "drops", "mast", "leaper", "fence", "busy", "card", "friends"]
STAGE = HERE.parent / "output" / "look.html"
# Everything has to fit a small laptop too.
SMALL = {"busy", "card"}
SCENES = ["title", "opening", "aim", "close", *AROUND, *FIGHTS, *STAGED]

COUNTERS = """(() => {
  const s = window.__look = {calls: 0, tris: 0, frames: [], on: false};
  const P = WebGL2RenderingContext.prototype, T = 4;
  for (const [name, at, inst] of [['drawElements', 1], ['drawArrays', 2], ['drawElementsInstanced', 1, 4], ['drawArraysInstanced', 2, 3]]) {
    const real = P[name];
    P[name] = function (...a) {
      if (s.on) { s.calls++; if (a[0] === T) s.tris += a[at] / 3 * (inst ? a[inst] : 1); }
      return real.apply(this, a);
    };
  }
  let last = 0;
  const tick = now => { if (s.on && last) s.frames.push(now - last); last = now; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
})();"""


# Without a graphics card a sharp frame takes about a second. Play on a small canvas and sharpen it for each
# picture. The game fits its canvas to the window whenever the window reports a new size.
QUICK_CANVAS = """(() => {
  const sharp = devicePixelRatio;
  let ratio = 0.2;
  Object.defineProperty(window, 'devicePixelRatio', {get: () => ratio});
  window.__sharpen = on => new Promise(done => {
    ratio = on ? sharp : 0.2;
    dispatchEvent(new Event('resize'));
    requestAnimationFrame(() => requestAnimationFrame(done));
  });
})();"""

PICTURE_SLOTS = 3
# The mutex was free, or its owner died holding it.
FREE = (0x00, 0x80)


@contextmanager
def gpu(slots: int) -> Generator[None, None, None]:
    """Wait for a share of the graphics card. Timing takes all of it and keeps playtests out."""
    if not drive.WINDOWS:
        yield
        return
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.restype = win.HANDLE
    kernel.CreateMutexW.argtypes = [ctypes.c_void_p, win.BOOL, win.LPCWSTR]
    kernel.WaitForSingleObject.argtypes = [win.HANDLE, win.DWORD]
    kernel.CloseHandle.argtypes = kernel.ReleaseMutex.argtypes = [win.HANDLE]
    # Windows frees a mutex when its owner is killed. A semaphore would lose that share for good.
    gates = [kernel.CreateMutexW(None, False, rf"Local\ZombieZenithLook{i}") for i in range(PICTURE_SLOTS)]
    held: list[int] = []
    deadline = time.monotonic() + 480
    try:
        while True:
            for gate in gates:
                if len(held) < slots and kernel.WaitForSingleObject(gate, 0) in FREE:
                    held.append(gate)
            if len(held) >= slots:
                break
            # Give a partial share back so two waiting jobs cannot block each other.
            while held:
                kernel.ReleaseMutex(held.pop())
            if time.monotonic() > deadline:
                raise RuntimeError("Other captures held the graphics card for 8 minutes")
            time.sleep(random.uniform(0.1, 0.6))
        yield
    finally:
        for gate in held:
            kernel.ReleaseMutex(gate)
        for gate in gates:
            kernel.CloseHandle(gate)


GPU = """() => { const g = document.querySelector('#view').getContext('webgl2');
  return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) }"""


def summary(page: Page, seconds: float) -> dict[str, float]:
    page.evaluate("() => { const s = __look; s.calls = s.tris = 0; s.frames = []; s.on = true; }")
    page.wait_for_timeout(seconds * 1000)
    raw = page.evaluate("() => { __look.on = false; return __look; }")
    frames = sorted(raw["frames"])
    count = len(frames)
    drive.require(count > 20, f"Only {count} frames in {seconds} seconds")
    return {
        "fps": round(1000 * count / sum(frames), 1),
        "median_ms": round(frames[count // 2], 2),
        "p99_ms": round(frames[int(count * 0.99)], 2),
        "worst_ms": round(frames[-1], 1),
        "over_33ms": sum(f > 33.4 for f in frames),
        "calls": round(raw["calls"] / count),
        "triangles": round(raw["tris"] / count),
    }


def start(page: Page, code: str, bots: int) -> None:
    page.locator("#btnLab").click()
    drive.lab_load(page, code)
    if bots:
        page.locator(f'[data-lab-players="{bots}"]').click()
        page.locator("#labWatch").click()
    else:
        page.locator("#labSolo").click()
    page.wait_for_function("/\\d+ LEFT/.test(document.querySelector('#waveSub').textContent)", timeout=drive.limit(20000))


def photograph(page: Page, scene: str, out: Path) -> None:
    def shot(label: str) -> None:
        if not drive.WINDOWS:
            page.evaluate("__sharpen(true)")
        page.screenshot(path=out / f"{label}.png")
        if not drive.WINDOWS:
            page.evaluate("__sharpen(false)")

    if scene == "title":
        drive.hold(page, 800)
        shot("title")
    elif scene == "opening":
        # A first Survival run in a browser that has never played, where the coaching lines appear.
        page.locator("#btnSolo").click()
        hint = page.locator("#hint")
        drive.expect(hint).to_contain_text("to move", timeout=drive.limit(8000))
        drive.hold(page, 500)
        shot("opening-move")
        # Step sideways and back, so the first zombie is still in the crosshair.
        for key in ("a", "d"):
            page.keyboard.down(key)
            drive.hold(page, 450)
            page.keyboard.up(key)
        drive.expect(hint).to_contain_text("to fire", timeout=drive.limit(5000))
        drive.hold(page, 500)
        shot("opening-fire")
        page.mouse.down()
        drive.expect(page.locator("#kills")).to_have_text("1 KILL", timeout=drive.limit(15000))
        page.mouse.up()
        drive.hold(page, 900)
        shot("opening-done")
    elif scene == "close":
        start(page, CLOSE, 0)
        passed = 0.0
        for i, moment in enumerate((RUNNER_NEAR, WALKERS_NEAR, BRUTE_NEAR), 1):
            drive.hold(page, (moment - passed) * 1000)
            passed = moment
            shot(f"close-{i}")
    elif scene == "aim":
        start(page, FIGHTS["dusk"][0], 0)
        shot("hip")
        page.mouse.down(button="right")
        drive.hold(page, 700)
        shot("sights")
        page.mouse.down()
        drive.hold(page, 260)
        shot("firing")
        page.mouse.up()
        page.mouse.up(button="right")
        page.keyboard.press("r")
        drive.hold(page, 550)
        shot("reload")
    elif scene in AROUND:
        start(page, AROUND[scene], 0)
        if scene == "yard-night":
            drive.hold(page, 4000)
        for heading in ("north", "east", "south", "west"):
            drive.hold(page, 100)
            shot(f"{scene}-{heading}")
            page.evaluate("() => { for (let i = 0; i < 4; i++) dispatchEvent(new MouseEvent('mousemove', {movementX: 178.5})) }")
    else:
        code, bots, moments = FIGHTS[scene]
        start(page, code, bots)
        begun, last = time.monotonic(), 0
        for i, moment in enumerate(moments, 1):
            passed = time.monotonic() - begun if drive.WINDOWS else last
            drive.hold(page, max(0, moment - passed) * 1000)
            last = moment
            shot(f"{scene}-{i}")


def photograph_staged(page: Page, scene: str, out: Path, only: str, counts: dict[str, object]) -> None:
    sizes = [(1920, 1080), (1280, 720)] if scene in SMALL else [(1920, 1080)]
    names = [name for name in page.evaluate("group => __stage.names(group)", scene) if re.search(only, name)]
    for width, height in sizes:
        page.set_viewport_size({"width": width, "height": height})
        for name in names:
            page.evaluate("([group, name]) => __stage.pose(group, name)", [scene, name])
            label = name if width == 1920 else f"{name}-{height}p"
            page.screenshot(path=out / f"{label}.jpg", quality=78)
            counts[label] = page.evaluate("() => ({calls: __look.calls, triangles: Math.round(__look.tris)})")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scenes", nargs="+", help=f"any of {', '.join(SCENES)}")
    parser.add_argument("--file", type=Path, default=HERE.parent / "Zombie Zenith.html")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--time", type=float, default=0, metavar="SECONDS", help="time frames in bot fights, uncapped")
    parser.add_argument("--size", default="1600x900", help="window size, WIDTHxHEIGHT")
    parser.add_argument("--scale", type=float, default=1, help="device pixel ratio")
    parser.add_argument("--low", action="store_true", help="play with Effects set to Low")
    parser.add_argument("--chrome", metavar="URL", help="take pictures in a debugging Chrome that is already open")
    parser.add_argument("--only", default="", metavar="REGEX", help="staged pictures whose names match")
    args = parser.parse_args()
    allowed = set(FIGHTS if args.time else SCENES)
    if unknown := set(args.scenes) - allowed:
        parser.error(f"choose from {sorted(allowed)}, not {sorted(unknown)}")
    if set(args.scenes) & set(STAGED):
        subprocess.run(["node", "pack.mjs", "--stage"], cwd=HERE.parent, check=True)
    args.out.mkdir(parents=True, exist_ok=True)
    width, height = map(int, args.size.split("x"))
    flags = ["--disable-background-timer-throttling", "--disable-renderer-backgrounding", *drive.GRAPHICS]
    if args.time:
        flags += ["--disable-gpu-vsync", "--disable-frame-rate-limit"]
    drive.expect.set_options(timeout=drive.limit(5000))
    errors: list[str] = []
    report: dict[str, object] = {}

    def visit(scenes: list[str]) -> None:
        with sync_playwright() as pw:
            shared = args.chrome and not args.time
            browser = (
                pw.chromium.connect_over_cdp(args.chrome)
                if shared
                else pw.chromium.launch(**drive.CHROME, headless=True, args=flags)
            )
            try:
                for scene in scenes:
                    context = browser.new_context(
                        offline=True, viewport={"width": width, "height": height}, device_scale_factor=args.scale
                    )
                    page = context.new_page()
                    page.set_default_timeout(drive.limit(20000))
                    page.add_init_script(drive.POINTER_LOCK + COUNTERS)
                    staged = scene in STAGED
                    if not drive.WINDOWS and not args.time and not staged:
                        page.add_init_script(QUICK_CANVAS)
                    if args.low:
                        page.add_init_script("localStorage.setItem('deadair.fx', JSON.stringify('low'))")
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
                    page.goto((STAGE if staged else args.file).resolve().as_uri(), wait_until="commit")
                    page.wait_for_load_state()
                    drive.title(page)
                    report.setdefault("gpu", page.evaluate(GPU))
                    if args.time:
                        code, bots, _ = FIGHTS[scene]
                        start(page, code, bots)
                        report[scene] = {"opening": summary(page, 4), "fight": summary(page, args.time)}
                        # Narrower than the window means the game lowered its resolution to keep up.
                        report[scene]["canvas_width"] = page.evaluate("() => document.querySelector('#view').width")
                    elif staged:
                        photograph_staged(page, scene, args.out, args.only, report.setdefault("drawn", {}))
                    else:
                        photograph(page, scene, args.out)
                    context.close()
            finally:
                if not shared:
                    browser.close()

    # Pictures can share the GPU. Frame times cannot.
    lanes = 1 if args.time else min(PICTURE_SLOTS, len(args.scenes))
    alone = drive.playtest_slot() if args.time else nullcontext()
    with gpu(PICTURE_SLOTS if args.time else lanes), alone, ThreadPoolExecutor(lanes) as pool:
        for done in [pool.submit(visit, args.scenes[i::lanes]) for i in range(lanes)]:
            done.result()
    report["errors"] = errors
    (args.out / "look.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(json.dumps(report, indent=1))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
