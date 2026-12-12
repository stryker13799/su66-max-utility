"""Browser regression for the RGB editor. Requires Playwright and desktop Chrome."""

import threading
import unittest

from playwright.sync_api import expect, sync_playwright

from desktop.launcher import Handler, ThreadingHTTPServer


class RGBEditorTests(unittest.TestCase):
    def test_quick_lighting_and_polling_use_their_own_hardware_settings(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        state = {"base":[2,1,80,10,1,5], "rate":3, "rates":[3,0], "dual":True}
        writes = []
        frames = []
        emit_frames = True

        def device(route):
            req = route.request.post_data_json
            action, data = req["action"], req["data"]
            if action == "connect":
                result = dict(session=1, profile=0, count=1, minimum=1, firmware="test",
                              keys=[[2,2,26],[2,3,8]], effects={"0":20}, names=["Test"],
                              groups={}, factoryCodes=[], shortcutKeys=[])
            elif action == "hw_quick":
                result = state
            elif action == "snapshot":
                result = {f"{r}-{c}":"00"*23+"100e"+"00"*39 for r,c in data["positions"]}
            elif action == "telemetry":
                frame = None
                if data["frameZone"] == 0 and emit_frames:
                    color = ("#ffffff","#000000")[len(frames)%2]
                    frames.append(color)
                    frame = {"keys":{"2-2":color,"2-3":color},"strip":[],"output":{"0":[2,state["base"][2]]}}
                result = {"depth":0,"scan":None,"frame":frame}
            elif action == "hw_light_base":
                self.assertEqual(data["original"],state["base"])
                self.assertEqual(data["area"],0)
                state["base"] = data["values"]
                writes.append(action)
                result = True
            elif action == "hw_global":
                self.assertEqual((data["name"],data["original"]),("rate",state["rate"]))
                state["rate"] = data["value"]
                writes.append(action)
                result = state["rate"]
            else:
                self.fail(f"Unexpected device action: {action}")
            route.fulfill(json={"value":result})

        with sync_playwright() as pw:
            page = pw.chromium.launch(channel="chrome").new_page()
            page.route("**/api", device)
            page.goto("http://" + server.host)
            expect(page.locator("#quickRate")).to_have_value("3")
            expect(page.locator('.key[style*="--key-rgb"]').first).to_be_visible()
            cap = page.locator('.key[data-pos="2-3"]')
            colors = cap.evaluate("""async el => {
              const inks=new Set(), lights=new Set();
              for(let i=0;i<25;i++){
                inks.add(getComputedStyle(el).color); lights.add(el.style.getPropertyValue('--key-rgb'));
                await new Promise(r=>setTimeout(r,24));
              }
              return [inks.size,lights.size];
            }""")
            self.assertEqual(colors, [1,2])
            emit_frames = False
            expect(page.locator("#rgbCaption")).to_contain_text("last lighting frame")
            expect(page.get_by_role("button",name="Waiting for RGB")).to_be_disabled()
            emit_frames = True
            expect(page.get_by_role("button", name="Pause RGB preview", exact=True)).to_be_enabled()
            page.get_by_role("button",name="Pause RGB preview").click()
            held = cap.evaluate("e=>e.style.getPropertyValue('--key-rgb')")
            page.wait_for_timeout(120)
            self.assertEqual(cap.evaluate("e=>e.style.getPropertyValue('--key-rgb')"),held)
            page.get_by_role("button",name="Resume RGB preview").click()
            selected = page.locator("#selected")
            expect(selected).to_have_text("W selected")
            expect(selected).to_be_hidden()
            expect(page.get_by_role("group", name="Applies to W")).to_be_visible()
            page.locator("#selectAll").click()
            expect(selected).to_have_text("2 keys selected")
            expect(page.get_by_role("group", name="Applies to W, E")).to_be_visible()
            expect(page.locator("#trackingPrefix")).to_be_visible()
            scope = page.locator(".toolbar #scope")
            page.set_viewport_size({"width":390, "height":700})
            page.locator("#quickEffect").evaluate("control => control.closest('#quickHardware').scrollIntoView()")
            expect(scope).to_have_text("2 keys selected")
            expect(scope).to_be_in_viewport()
            page.set_viewport_size({"width":1280, "height":720})
            page.locator("#clearSelection").click()
            expect(page.locator("#selected")).to_have_text("0 keys selected")
            page.locator("#quickEffect").select_option("4")
            preview = page.locator("#quickBrightness")
            preview.evaluate("""slider => {
                slider.value = 41;
                slider.dispatchEvent(new Event("input", {bubbles:true}));
            }""")
            expect(page.locator("#rgbCaption")).to_contain_text("Brightness preview", timeout=1200)
            preview.dispatch_event("change")
            page.locator("#quickSpeed").fill("35")
            page.locator("#quickRate").select_option("0")
            expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
            self.assertEqual(state["base"],[2,4,41,35,1,5])
            self.assertEqual(state["rate"],0)
            self.assertIn("hw_light_base",writes)
            self.assertEqual(writes.count("hw_global"),1)
            page.locator("#reload").click()
            expect(page.locator("#quickBrightness")).to_have_value("41")
            expect(page.locator("#quickSpeed")).to_have_value("35")
            expect(page.locator("#quickRate")).to_have_value("0")
            page.unroute_all(behavior="wait")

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
                firmware="0.1.3.0",
                keys=[[2, 2, 26]],
                effects={"0": 20, "1": 5},
                names=[""] * 4,
                groups={},
                factoryCodes=[],
                shortcutKeys=[],
            ),
            "telemetry": {"depth": 0, "scan": None, "frame": None},
            "hw_quick": {"base":[3,0,80,0,0,1],"rate":3,"rates":[0,3],"dual":True},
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
            elif action == "hw_light_base":
                self.assertEqual(data["original"], replies["hw_light"]["base"])
                replies["hw_light"]["base"] = data["values"]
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
            expect(page.locator(".selection")).to_be_hidden()
            expect(page.locator("#pauseRgb")).to_be_visible()
            expect(page.locator("#brightness")).to_be_in_viewport()
            expect(page.locator("#mapScale")).to_be_hidden()
            expect(page.locator("#tuningOverview")).to_be_hidden()
            expect(page.locator(".key-reading:visible")).to_have_count(0)
            self.assertTrue(page.locator("#keyboard").evaluate("board => board.inert"))
            page.get_by_role("button", name="Per-key colors", exact=True).click()
            expect(page.locator("#hwPaintColor")).to_be_visible()
            expect(page.locator("#brightness")).to_be_hidden()
            expect(page.locator("#effect")).to_be_hidden()
            self.assertFalse(page.locator("#keyboard").evaluate("board => board.inert"))
            page.get_by_role("button", name="Effects", exact=True).click()
            expect(page.locator("#effect")).to_be_visible()
            self.assertFalse(writes)
            gallery = page.locator(".effect-gallery")
            gallery.locator("summary").press("Enter")
            expect(gallery.locator(".effect-grid button")).to_have_count(20)
            play = gallery.get_by_role("button", name="Play previews")
            sample = gallery.locator(".effect-grid .effect-sample").first
            sample.hover()
            self.assertEqual(sample.evaluate("el => getComputedStyle(el).animationName"), "none")
            play.click()
            expect(gallery.get_by_role("button", name="Pause previews")).to_have_attribute("aria-pressed", "true")
            expect(gallery.get_by_role("button",name="Effect 20 · Dark at rest")).to_be_visible()
            gallery.get_by_role("button",name="Effect 3 · Moving rows").press("Enter")
            expect(page.locator("#effect")).to_have_value("2")
            expect(page.locator("#saveStatus")).to_have_attribute("data-state","saved")
            self.assertEqual(replies["hw_light"]["base"], [3, 2, 80, 0, 0, 1])
            expect(gallery.locator("summary")).to_be_focused()
            page.locator("#area").select_option("1")
            expect(gallery).to_have_count(0)
            expect(page.locator("#effect option")).to_have_count(5)
            page.locator("#area").select_option("0")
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

            # A full gesture previews locally and commits the final color once.
            plane = page.locator(".palette-plane")
            plane.scroll_into_view_if_needed()
            rect = plane.bounding_box()
            before = len(writes)
            page.mouse.move(rect["x"] + 20, rect["y"] + 20)
            page.mouse.down()
            page.mouse.move(rect["x"] + 60, rect["y"] + 35, steps=5)
            page.wait_for_timeout(450)
            self.assertEqual(len(writes), before)
            preview = color.input_value().lower()
            page.mouse.up()
            expect(page.locator("#saveStatus")).to_have_attribute("data-state", "saved")
            self.assertEqual(writes[before:], [preview])
            self.assertEqual(bytes(palette[4:7]), bytes.fromhex(preview[1:])[::-1])
            hue = page.get_by_role("slider", name="Palette hue")
            hue.press("ArrowRight")
            expect(page.locator("#saveStatus")).to_have_attribute("data-state", "saved")
            self.assertEqual(len(writes), before + 2)
            page.unroute_all(behavior="wait")


if __name__ == "__main__":
    unittest.main()
