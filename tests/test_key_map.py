"""Exercise the actual keyboard editor with two known switch records."""

import struct
import sys
import threading
import unittest
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from launcher import Handler, ThreadingHTTPServer


class KeyMapTests(unittest.TestCase):
    def test_map_shows_active_depths_and_previews_valid_edits(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        records = {}
        for position, mode in [("2-2", 1), ("2-3", 0)]:
            raw = bytearray(64)
            struct.pack_into("<B7H", raw, 4, mode, 2000, 2000, 275, 325, 425, 0, 0)
            struct.pack_into("<H", raw, 23, 3600)
            records[position] = raw.hex()
        batches = []

        def device(route):
            request = route.request.post_data_json
            action, data = request["action"], request["data"]
            if action == "connect":
                result = dict(session=1, profile=0, count=1, minimum=1, firmware="test", keys=[[2, 2, 26],[2, 3, 8]], effects={"0":20}, names=["Test"], groups={}, factoryCodes=[], shortcutKeys=[])
            elif action == "snapshot":
                batches.append(data["positions"])
                result = {f"{r}-{c}": records[f"{r}-{c}"] for r,c in data["positions"]}
            elif action == "telemetry":
                result = {"depth":0,"scan":None,"frame":None}
            else:
                self.fail(f"Unexpected device call: {action}")
            route.fulfill(json={"value":result})

        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome")
            page = browser.new_page()
            page.route("**/api", device)
            page.goto("http://" + server.host)
            w, e = page.locator('[data-pos="2-2"]'), page.locator('[data-pos="2-3"]')
            expect(w).to_have_attribute("data-value","0.275")
            expect(e).to_have_attribute("data-value","2")
            page.get_by_role("radio",name="Re-press").check()
            expect(w).to_have_attribute("data-value","0.325")
            expect(e).to_have_attribute("data-value","Off")
            page.get_by_role("radio",name="Release",exact=True).check()
            expect(w).to_have_attribute("data-value","0.425")
            self.assertEqual(len(batches),1)
            page.locator("#release").fill("0.731")
            expect(w).to_have_attribute("data-value","0.731")
            expect(page.locator("#mapScale")).to_contain_text("Preview")
            page.locator("#release").fill("0.7319")
            expect(w).to_have_attribute("data-value","0.425")
            browser.close()
