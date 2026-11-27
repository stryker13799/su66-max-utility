"""Browser regression for keyboard settings and physical switch calibration."""

import sys
import threading
import unittest
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from launcher import Handler, ThreadingHTTPServer


class DeviceSettingsTests(unittest.TestCase):
    def test_general_saves_before_switching_and_calibration_requires_finish(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        general = {"rate": 0, "rates": [0, 3], "shake": 1, "sleep": 5, "system": 0}
        preset = "304c100e004c"
        switch = {"switches": {"2-2": preset}, "presets": {preset: "Cullinan"}, "calibrating": False}
        writes = []

        def device(route):
            message = route.request.post_data_json
            action, data = message["action"], message["data"]
            if action == "hw_global":
                self.assertEqual((data["name"], data["original"], data["value"]), ("sleep", 5, 10))
                general["sleep"] = data["value"]
                result = data["value"]
                writes.append(result)
            elif action == "hw_calibration":
                switch["calibrating"] = data["enter"]
                result = data["enter"]
                writes.append(result)
            else:
                result = {
                    "connect": dict(session=1, profile=0, count=2, minimum=1, firmware="test",
                                    keys=[[2, 2, 26]], effects={"0": 20}, names=["One", "Two"],
                                    groups={}, factoryCodes=[], shortcutKeys=[]),
                    "hw_quick": {"base": [3, 0, 80, 0, 0, 1], "dual": True, **general},
                    "snapshot": {"2-2": "00" * 23 + "100e" + "00" * 39},
                    "telemetry": {"depth": 0, "scan": None, "frame": None},
                    "hw_device": switch,
                    "hw_general": general,
                    "hw_calibration_status": {"status": {"2-2": 0}, "travel": 0, "adc": 0},
                }[action]
            route.fulfill(json={"value": result})

        with sync_playwright() as pw:
            page = pw.chromium.launch(channel="chrome").new_page(viewport={"width": 1280, "height": 900})
            page.route("**/api", device)
            page.goto("http://" + server.host)
            page.locator('[data-space="settings"]').click()
            expect(page.locator("#stage")).to_be_hidden()
            page.locator("#hw-sleep").select_option("10")
            page.locator('[data-tab="switches"]').click()
            expect(page.locator("#hwSwitch")).to_have_value(preset)
            expect(page.locator("#stage")).to_be_visible()
            self.assertEqual(writes, [10])
            page.once("dialog", lambda dialog: dialog.accept())
            page.get_by_role("button", name="Start calibration").click()
            finish = page.get_by_role("button", name="Finish calibration")
            expect(finish).to_be_enabled()
            page.locator('[data-tab="device"]').click()
            expect(finish).to_be_focused()
            self.assertEqual(writes, [10, True])
            finish.click()
            expect(page.get_by_role("button", name="Start calibration")).to_be_enabled()
            page.locator('[data-tab="device"]').click()
            expect(page.locator("#hw-sleep")).to_have_value("10")
            self.assertEqual(writes, [10, True, False])
