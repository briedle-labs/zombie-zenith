#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright==1.66.1", "psutil==7.2.2"]
# ///
"""Run a co-op drive with room signaling answered on this machine, so no public service sees the room.

Same arguments as tools/control-zombie-zenith.py. The game file is unchanged. Playwright answers the PeerJS
requests, the players still talk over real WebRTC, and Chrome can look up no other address.
"""

import importlib.util
import json
import sys
import uuid
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import Browser, Page, WebSocketRoute

DRIVER = Path(__file__).resolve().parents[4] / "tools" / "control-zombie-zenith.py"
SIGNALING = "0.peerjs.com"
# Chrome hides each player's address behind a random .local name, which the other player must look up.
ALONE = "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE *.local"

peers: dict[str, WebSocketRoute] = {}
answered: list[str] = []


def connect(line: WebSocketRoute) -> None:
    me = parse_qs(urlsplit(line.url).query)["id"][0]
    if me in peers:
        line.send(json.dumps({"type": "ID-TAKEN", "payload": {"msg": "ID is taken"}}))
        return
    peers[me] = line
    answered.append(me)

    def relay(raw: str | bytes) -> None:
        message = json.loads(raw)
        if message["type"] == "HEARTBEAT":
            return
        target = peers.get(message.get("dst"))
        if target:
            target.send(json.dumps({**message, "src": me}))
        elif message["type"] == "OFFER":
            # The public server says this after holding the offer for a few seconds.
            line.send(json.dumps({"type": "EXPIRE", "src": message["dst"], "dst": me}))

    def gone(code: int | None, reason: str | None) -> None:
        if peers.get(me) is line:
            del peers[me]

    line.on_message(relay)
    line.on_close(gone)
    line.send(json.dumps({"type": "OPEN"}))


def main() -> int:
    spec = importlib.util.spec_from_file_location("drive", DRIVER)
    drive = importlib.util.module_from_spec(spec)
    sys.modules["drive"] = drive
    spec.loader.exec_module(drive)
    drive.GRAPHICS.append(ALONE)
    new_page = Browser.new_page

    def new_local_page(browser: Browser, **options: object) -> Page:
        page = new_page(browser, **options)
        page.context.route(
            lambda url: urlsplit(url).hostname == SIGNALING,
            lambda route: route.fulfill(body=str(uuid.uuid4()), headers={"Access-Control-Allow-Origin": "*"}),
        )
        page.context.route_web_socket(lambda url: urlsplit(url).hostname == SIGNALING, connect)
        return page

    Browser.new_page = new_local_page
    result = drive.main()
    print(f"Signaling connections answered on this machine: {len(answered)}")
    return result


if __name__ == "__main__":
    sys.exit(main())
