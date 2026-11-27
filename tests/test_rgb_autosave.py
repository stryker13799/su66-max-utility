"""Browser regression for the RGB editor. Requires Playwright and desktop Chrome."""

import sys
import threading
import unittest
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from launcher import Handler, ThreadingHTTPServer


class RGBEditorTests(unittest.TestCase):
    def test_complete_hex_is_saved_once_after_correcting_an_incomplete_edit(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        palette = [0] * 32
        writes = []
        exports = []
        profile = {"sourceSlot": 0, "system": 0, "name": "Original", "lighting": {"0": {"palette": palette}}}
        replies = {
            "connect": dict(
                session=1,
                profile=0,
                count=4,
                minimum=1,
                firmware="test",
                keys=[[2, 2, 26]],
                effects={"0": 20},
                names=[""] * 4,
                groups={},
                factoryCodes=[],
                shortcutKeys=[],
            ),
            "telemetry": {"depth": 0, "scan": None, "frame": None},
            "snapshot": {"2-2": "00" * 23 + "100e" + "00" * 39},
            "hw_light": dict(
                base=[3, 0, 80, 0, 0, 1],
                palette=palette,
                correction=[0, 0, 0],
                custom=None,
                overrides={"2-2": None},
                dual=True,
            ),
        }

        def device(route):
            req = route.request.post_data_json
            action, data = req["action"], req["data"]
            if action == "hw_light_palette":
                writes.append(data["color"])
                offset = data["slot"] * 4
                palette[offset : offset + 3] = bytes.fromhex(data["color"][1:])[::-1]
                result = True
            elif action == "profile_export":
                exports.append(action)
                result = profile
            elif action == "profile_import":
                self.assertEqual(data["expected"], profile)
                self.assertEqual(data["backup"]["name"], profile["name"])
                palette[:] = data["backup"]["lighting"]["0"]["palette"]
                result = {"ok": True}
            else:
                result = replies[action]
            route.fulfill(json={"value": result})

        with sync_playwright() as pw:
            page = pw.chromium.launch(channel="chrome").new_page()
            page.route("**/api", device)
            page.goto("http://" + server.host)
            page.locator('[data-tab="lighting"]').click()
            color = page.get_by_label("Active color hex code")
            color.fill("#451e31")
            color.press("End")
            color.press("Backspace")
            page.wait_for_timeout(400)
            self.assertEqual(writes, [])
            color.press("1")
            expect(page.locator("#saveStatus")).to_have_attribute("data-state", "saved")
            color.press("Tab")
            page.wait_for_timeout(400)
            self.assertEqual(writes, ["#451e31"])
            self.assertEqual(palette[4:7], [0x31, 0x1E, 0x45])
            self.assertEqual(exports, [])
            profile["name"] = "Renamed on another device"
            page.locator("#undo").click()
            expect(page.locator("#message")).to_contain_text("undone and verified")
            self.assertEqual(palette[4:7], [0, 0, 0])
            page.locator("#redo").click()
            expect(page.locator("#message")).to_contain_text("restored and verified")
            self.assertEqual(palette[4:7], [0x31, 0x1E, 0x45])
            palette[4] = 99
            page.locator("#undo").click()
            expect(page.locator("#message")).to_contain_text("changed outside")
            self.assertEqual(palette[4], 99)


if __name__ == "__main__":
    unittest.main()
