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
            tab = page.locator('nav [data-tab="rt"]')
            tab.focus()
            tab.press("Enter")
            expect(page.locator("#profile")).to_be_enabled()
            expect(tab).to_be_focused()
            page.get_by_role("radio",name="Re-press").check()
            expect(w).to_have_attribute("data-value","0.325")
            expect(e).to_have_attribute("data-value","Off")
            page.get_by_role("radio",name="Release",exact=True).check()
            expect(w).to_have_attribute("data-value","0.425")
            self.assertEqual(sum(len(batch) == 2 for batch in batches),1)
            page.locator("#clearSelection").click()
            expect(page.locator("#chooseKey")).to_have_value("")
            page.locator("#reload").click()
            expect(w).to_have_attribute("data-value","0.425")
            w.click()
            expect(page.locator("#chooseKey")).to_have_value("2-2")
            page.locator("#release").fill("0.731")
            expect(w).to_have_attribute("data-value","0.731")
            expect(w).to_have_attribute("data-preview","")
            expect(w).to_have_attribute("aria-label","W, Release 0.731 mm, unsaved preview")
            self.assertFalse(e.evaluate("cap => cap.hasAttribute('data-preview')"))
            expect(page.locator("#mapScale")).to_contain_text("Preview")
            page.locator("#release").fill("0.7319")
            expect(w).to_have_attribute("data-value","0.425")
            self.assertFalse(w.evaluate("cap => cap.hasAttribute('data-preview')"))
            browser.close()

    def test_first_browser_connection_disables_chooser_until_worker_is_ready(self):
        server = ThreadingHTTPServer(("127.0.0.1",0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        with sync_playwright() as pw:
            page = pw.chromium.launch(channel="chrome").new_page()
            page.add_init_script("""window.pairs = 0; window.browserUSB = {
              pair: async () => { window.pairs++; },
              request: async () => {
                if (window.pairs) await new Promise(resolve => {window.ready = resolve});
                return {offline:true,error:'Keyboard unavailable'};
              }
            };""")
            page.goto("http://" + server.host)
            button = page.locator("#retryConnection")
            button.click()
            expect(button).to_be_disabled()
            expect(page.locator("#offlineReason")).to_contain_text("Opening the keyboard")
            button.evaluate("b => b.click()")
            self.assertEqual(page.evaluate("window.pairs"),1)
            page.evaluate("window.ready()")
            expect(button).to_be_enabled()
            expect(page.locator("#offlineReason")).to_have_text("Keyboard unavailable")
