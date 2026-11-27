"""Exercise a palette edit followed immediately by an onboard profile change."""

import threading
import unittest

from playwright.sync_api import expect, sync_playwright

from desktop.launcher import Handler, ThreadingHTTPServer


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
        connections = []
        guarded_writes = []
        switch_during_rename = False
        fail_color_readback = False
        plugged_in = True

        def device(route):
            nonlocal current
            request = route.request.post_data_json
            action, data = request["action"], request["data"]
            if not plugged_in:
                return route.fulfill(json={"offline": True, "error": "Keyboard disconnected."})
            if action == "rename" and switch_during_rename:
                current = 0
            if action == "connect":
                connections.append(current)
                value = dict(session=1, profile=current, count=2, minimum=1, firmware="test",
                             keys=[[2, 2, 26]], effects={"0": 20}, names=["", "Two"],
                             groups={}, factoryCodes=[], shortcutKeys=[])
            elif current != data["profile"]:
                if action == "rename":
                    guarded_writes.append(data["profile"])
                return route.fulfill(json={"refresh": True, "activeProfile": current,
                                           "error": "The active profile changed. Reopen the original profile to continue."})
            elif action == "hw_light_palette":
                self.assertEqual(data["original"], palettes[current])
                self.assertEqual(data["slot"], 1)
                palettes[current][4:7] = bytes.fromhex(data["color"][1:])[::-1]
                writes.append(current)
                if fail_color_readback:
                    return route.fulfill(json={"error":"Recovery needs attention. Restoration readback differed."})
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
            page.evaluate("""() => {
                window.chooserShown = false;
                new MutationObserver(() => {
                    if (!document.getElementById('offlinePanel').hidden) window.chooserShown = true;
                }).observe(document.getElementById('offlinePanel'), {attributes:true, attributeFilter:['hidden']});
            }""")
            current = 0  # Onboard shortcut selects the previous slot outside the editor.
            expect(picker).to_have_value("0", timeout=5000)
            expect(color).to_have_value("#3174ad")
            self.assertEqual(writes, [0])
            self.assertFalse(page.evaluate("window.chooserShown"))
            expect(page.locator("#message")).to_contain_text("Switched to Profile 1 on the keyboard.")
            name.fill("Unfinished name")
            current = 1
            expect(picker).to_have_value("1")
            expect(name).to_have_value("Two")
            expect(page.locator("#message")).to_contain_text("Unapplied edits to Profile 1")
            self.assertEqual(guarded_writes, [])
            name.fill("Interrupted save")
            switch_during_rename = True
            name.press("Enter")
            expect(picker).to_have_value("0")
            expect(name).to_have_value("")
            expect(page.locator("#message")).to_contain_text("Check 2 · Two before editing it again.")
            self.assertEqual(guarded_writes, [1])
            self.assertEqual(connections, [0])
            self.assertFalse(page.evaluate("window.chooserShown"))
            fail_color_readback = True
            color.fill("#745633")
            expect(page.locator("#saveStatus")).to_have_attribute("title","Recovery needs attention. Restoration readback differed.")
            current = 1
            expect(picker).to_have_value("1")
            expect(page.locator("#message")).to_contain_text("A save was interrupted. Check Profile 1")
            plugged_in = False
            expect(page.locator("#offlinePanel")).to_be_visible()
            expect(page.locator("#offlineReason")).to_have_text("Keyboard disconnected.")
