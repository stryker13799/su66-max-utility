"""Exercise a palette edit followed immediately by an onboard profile change."""

import threading
import unittest

from playwright.sync_api import expect, sync_playwright

from launcher import Handler, ThreadingHTTPServer


class ProfileColorTest(unittest.TestCase):
    def test_slot_switch_waits_for_pending_color_and_external_change_reloads_it(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        current = 0
        palettes = [[0] * 32 for _ in range(2)]
        writes = []

        def device(route):
            nonlocal current
            request = route.request.post_data_json
            action, data = request["action"], request["data"]
            if action == "connect":
                value = dict(session=1, profile=current, count=2, minimum=1, firmware="test",
                             keys=[[2, 2, 26]], effects={"0": 20}, names=["", "Two"],
                             groups={}, factoryCodes=[], shortcutKeys=[])
            elif current != data["profile"]:
                return route.fulfill(json={"refresh": True, "error": "The active onboard profile changed."})
            elif action == "hw_light_palette":
                self.assertEqual(data["original"], palettes[current])
                self.assertEqual(data["slot"], 1)
                palettes[current][4:7] = bytes.fromhex(data["color"][1:])[::-1]
                writes.append(current)
                value = True
            elif action == "profile":
                current = value = data["slot"]
            else:
                value = {
                    "hw_quick": dict(base=[3, 0, 50, 0, 0, 1], dual=True, rate=0, rates=[0]),
                    "hw_light": dict(base=[3, 0, 50, 0, 0, 1], palette=palettes[current]),
                    "snapshot": {"2-2": "00" * 23 + "100e" + "00" * 39},
                    "shortcuts": [],
                    "telemetry": dict(depth=None, scan=None, frame=None),
                }[action]
            route.fulfill(json={"value": value})

        with sync_playwright() as pw:
            page = pw.chromium.launch(channel="chrome").new_page()
            page.route("**/api", device)
            page.goto("http://" + server.host)
            page.locator('[data-tab="profiles"]').click()
            color = page.locator("#profileColor")
            picker = page.locator("#profile")
            hex_field = page.locator("#profileColorHex")
            hex_field.fill("#abcd")
            dialogs = []
            def keep_edit(dialog):
                dialogs.append(dialog.message)
                dialog.dismiss()
            page.once("dialog", keep_edit)
            picker.select_option("1")
            expect(picker).to_have_value("0")
            expect(hex_field).to_have_value("#abcd")
            self.assertEqual(len(dialogs), 1)
            name = page.locator("#profileName")
            name.fill("Draft")
            name.fill("")
            hex_field.fill("#3185bc")
            expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
            expect(hex_field).to_be_focused()
            writes.clear()
            color.fill("#3174ad")
            second_slot = page.locator("#profileSlots button").nth(1)
            second_slot.focus()
            second_slot.press("Enter")
            expect(picker).to_have_value("1")
            expect(color).to_have_value("#000000")
            expect(second_slot).to_be_focused()
            self.assertEqual(writes, [0])
            current = 0  # Onboard shortcut selects the previous slot outside the editor.
            expect(picker).to_have_value("0", timeout=5000)
            expect(color).to_have_value("#3174ad")
            self.assertEqual(writes, [0])
