#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright==1.66.1", "psutil==7.2.2", "numpy==2.3.5"]
# ///
"""Render the game's own sound code in a real browser, then save it and measure how loud it is."""

from __future__ import annotations

import argparse
import array
import base64
import importlib.util
import json
import math
import subprocess
import sys
import wave
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    import numpy as np

HERE = Path(__file__).resolve().parent
RATE = 48000
SCRIPT = (HERE / "hear-zombie-zenith.js").read_text(encoding="utf-8")


def _drive():
    if "drive" in sys.modules:
        return sys.modules["drive"]
    spec = importlib.util.spec_from_file_location("drive", HERE / "control-zombie-zenith.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules["drive"] = module
    spec.loader.exec_module(module)
    return module


def bundle(repo: Path) -> str:
    """Build the checkout's sound code the way pack.mjs does. Every run of it is a fresh copy, called S."""
    fresh = "buildAudio" in (repo / "sound.js").read_text(encoding="utf-8")
    entry = "export * from './sound.js'\n" + ("export { Hearing } from './hearing.js'\n" if fresh else "")
    entry += "export * as FEATURES from './feature-sounds.js'\n" if (repo / "feature-sounds.js").exists() else ""
    options = {
        "stdin": {"contents": entry, "resolveDir": str(repo)},
        "bundle": True, "write": False, "format": "iife", "globalName": "S", "loader": {".mp3": "base64"},
    }  # fmt: skip
    script = f"import {{build}} from 'esbuild'\nprocess.stdout.write((await build({json.dumps(options)})).outputFiles[0].text)"
    result = subprocess.run(["node", "--input-type=module"], input=script.encode(), capture_output=True, cwd=HERE.parent)
    _drive().require(result.returncode == 0, result.stderr.decode())
    return result.stdout.decode()


def weight(audio: np.ndarray, cut: float = 0) -> np.ndarray:
    """K-weighting from ITU-R BS.1770, and optionally nothing under `cut` Hz, like a laptop's speakers."""
    import numpy as np

    z = np.exp(-2j * np.pi * np.fft.rfftfreq(len(audio), 1 / RATE) / RATE)
    shelf = (1.53512485958697 - 2.69169618940638 * z + 1.19839281085285 * z**2) / (1 - 1.69065929318241 * z + 0.73248077421585 * z**2)
    high = (1 - 2 * z + z**2) / (1 - 1.99004745483398 * z + 0.99007225036621 * z**2)
    curve = shelf * high
    if cut:
        ratio = (np.fft.rfftfreq(len(audio), 1 / RATE) / cut) ** 4
        curve = curve * ratio / np.sqrt(1 + ratio**2)
    return np.fft.irfft(np.fft.rfft(audio, axis=0) * curve[:, None], len(audio), axis=0)


def loudest(audio: np.ndarray, cut: float = 0) -> float:
    """The loudest 400 ms, in LUFS."""
    import numpy as np

    power = np.cumsum((weight(audio, cut) ** 2).sum(axis=1))
    span = int(0.4 * RATE)
    return float(-0.691 + 10 * np.log10(np.max(power[span:] - power[:-span]) / span + 1e-12))


def save(path: Path, audio: np.ndarray) -> None:
    import numpy as np

    with wave.open(str(path), "wb") as file:
        file.setnchannels(2)
        file.setsampwidth(2)
        file.setframerate(RATE)
        file.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())


DEFAULT_TOLERANCE = 512


def load_pcm(path: Path) -> tuple[int, array.array]:
    with wave.open(str(path), "rb") as file:
        frames = file.readframes(file.getnframes())
        channels = file.getnchannels()
    samples = array.array("h")
    samples.frombytes(frames)
    if sys.byteorder != "little":
        samples.byteswap()
    return channels, samples


def compare_dirs(before: Path, after: Path, *, tolerance: int = DEFAULT_TOLERANCE) -> tuple[int, list[dict[str, object]]]:
    """Compare matching 16-bit PCM WAV renders across two folders within a sample tolerance."""
    before_wavs = {p.stem: p for p in sorted(before.glob("*.wav"))}
    after_wavs = {p.stem: p for p in sorted(after.glob("*.wav"))}
    rows: list[dict[str, object]] = []
    failed = False
    for name in sorted(before_wavs.keys() | after_wavs.keys()):
        if name not in before_wavs or name not in after_wavs:
            rows.append({"cue": name, "status": "MISSING", "max_diff": None, "rms_diff": None})
            failed = True
            continue
        lhs_ch, lhs = load_pcm(before_wavs[name])
        rhs_ch, rhs = load_pcm(after_wavs[name])
        if lhs_ch != rhs_ch or len(lhs) != len(rhs):
            rows.append({"cue": name, "status": "SHAPE", "max_diff": None, "rms_diff": None})
            failed = True
            continue
        max_diff = 0
        sq_sum = 0
        for a, b in zip(lhs, rhs):
            d = abs(a - b)
            if d > max_diff:
                max_diff = d
            sq_sum += d * d
        rms_diff = math.sqrt(sq_sum / len(lhs)) if lhs else 0.0
        ok = max_diff <= tolerance
        if not ok:
            failed = True
        rows.append({"cue": name, "status": "OK" if ok else "DIFF", "max_diff": max_diff, "rms_diff": round(rms_diff, 2)})
    return (1 if failed else 0), rows


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cues", nargs="*", help="cues to render, or none for all of them")
    parser.add_argument("--repo", type=Path, default=HERE.parent, help="checkout to listen to, such as one of v0.6.0")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--compare", type=Path, help="compare rendered WAVs (or --out with --compare-only) against this baseline folder")
    parser.add_argument("--compare-only", action="store_true", help="compare existing WAVs in --out against --compare without rendering")
    parser.add_argument("--tolerance", type=int, default=DEFAULT_TOLERANCE, help="max allowed 16-bit PCM sample delta (default: %(default)s)")
    parser.add_argument("--reel", metavar="NAME", help="also join the cues into one file")
    parser.add_argument("--still", action="store_true", help="no wind or music, to measure one sound alone")
    parser.add_argument("--only", nargs="*", default=[], help="play only these sounds, such as leaperShriek")
    parser.add_argument("--without", nargs="*", default=[], help="leave these sounds out, to see what they compete with")
    parser.add_argument("--takes", type=Path, help="folder of extra MP3 recordings. One named like a slot fills it")
    args = parser.parse_args()
    if args.out is None:
        parser.error("--out is required")
    if not args.compare_only:
        import numpy as np
        from playwright.sync_api import sync_playwright

        drive = _drive()
        args.out.mkdir(parents=True, exist_ok=True)
        code = bundle(args.repo.resolve())
        takes = {p.stem: base64.b64encode(p.read_bytes()).decode() for p in args.takes.glob("*.mp3")} if args.takes else None
        rows, reel, clock = {}, [], 0.0
        with sync_playwright() as pw:
            browser = pw.chromium.launch(**drive.CHROME, headless=True)
            page = browser.new_page()
            page.add_script_tag(content=SCRIPT)
            names = page.evaluate("Object.keys(CUES)")
            if unknown := set(args.cues) - set(names):
                parser.error(f"choose from {', '.join(names)}, not {', '.join(sorted(unknown))}")
            print(f"{'cue':<12}{'LUFS':>7}{'peak':>7}{'laptop':>8}{'peak':>7}   starts")
            for name in args.cues or names:
                data = page.evaluate("([code, ...rest]) => render(new Function(code + ';return S'), ...rest)", [code, name, takes, args.still, args.only, args.without])
                audio = np.frombuffer(base64.b64decode(data), "<i2").reshape(-1, 2) / 32767
                save(args.out / f"{name}.wav", audio)
                small = np.fft.rfft(audio, axis=0)
                ratio = (np.fft.rfftfreq(len(audio), 1 / RATE) / 200) ** 4
                small = np.fft.irfft(small * (ratio / np.sqrt(1 + ratio**2))[:, None], len(audio), axis=0)
                peak = lambda x: 20 * float(np.log10(np.abs(x).max() + 1e-9))  # noqa: E731
                rows[name] = {"lufs": loudest(audio), "peak": peak(audio), "laptop": loudest(audio, 200), "laptop_peak": peak(small), "starts": clock}
                row = rows[name]
                print(f"{name:<12}{row['lufs']:>7.1f}{row['peak']:>7.1f}{row['laptop']:>8.1f}{row['laptop_peak']:>7.1f}   {clock:.1f} s", flush=True)
                reel.append(audio)
                clock += len(audio) / RATE
            browser.close()
        if args.reel:
            save(args.out / f"{args.reel}.wav", np.concatenate(reel))
        (args.out / "hear.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
    if args.compare:
        status, compared = compare_dirs(args.compare, args.out, tolerance=args.tolerance)
        print(f"{'cue':<12}{'status':<8}{'max_diff':>10}{'rms_diff':>10}  (tolerance={args.tolerance})")
        for entry in compared:
            print(f"{entry['cue']:<12}{entry['status']:<8}{str(entry['max_diff']):>10}{str(entry['rms_diff']):>10}")
        return status
    return 0


if __name__ == "__main__":
    sys.exit(main())
