"""Tests for hear-zombie-zenith.py --compare tolerance checks."""

from __future__ import annotations

import array
import importlib.util
import pathlib
import sys
import tempfile
import unittest
import wave

TOOLS = pathlib.Path(__file__).resolve().parent


def _load_hear():
    spec = importlib.util.spec_from_file_location("hear_zz", TOOLS / "hear-zombie-zenith.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["hear_zz"] = module
    spec.loader.exec_module(module)
    return module


def _write_wav(path: pathlib.Path, samples: array.array, rate: int = 48000) -> None:
    out = array.array("h", samples)
    if sys.byteorder != "little":
        out.byteswap()
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes(out.tobytes())


class HearCompareTests(unittest.TestCase):
    def test_compare_accepts_render_jitter_within_tolerance_and_rejects_larger_delta(self) -> None:
        hear = _load_hear()
        with tempfile.TemporaryDirectory() as raw:
            root = pathlib.Path(raw)
            before, after = root / "before", root / "after"
            before.mkdir()
            after.mkdir()
            base = array.array("h", [5000, 0] * 4800)
            _write_wav(before / "wave13.wav", base)
            jitter = array.array("h", base)
            jitter[200] += 218
            _write_wav(after / "wave13.wav", jitter)

            self.assertEqual(hear.compare_dirs(before, after, tolerance=512)[0], 0)
            self.assertNotEqual(hear.compare_dirs(before, after, tolerance=100)[0], 0)


if __name__ == "__main__":
    unittest.main()
