"""Exercise the actual keyboard editor with two known switch records."""

import struct
import threading
import time
import unittest

from playwright.sync_api import expect, sync_playwright

from desktop.launcher import Handler, ThreadingHTTPServer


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
        saves = []

        def device(route):
            request = route.request.post_data_json
            action, data = request["action"], request["data"]
            if action == "connect":
                result = dict(session=1, profile=0, count=1, minimum=1, firmware="test", keys=[[2, 2, 26],[2, 3, 8]], effects={"0":20}, names=["Test"], groups={}, factoryCodes=[], shortcutKeys=[])
            elif action == "hw_quick":
                result = {"base":[3,1,80,0,0,0],"rate":3,"rates":[0,3],"dual":True}
            elif action == "snapshot":
                batches.append(data["positions"])
                if [2, 3] in data["positions"]:
                    time.sleep(0.38)
                result = {f"{r}-{c}": records[f"{r}-{c}"] for r,c in data["positions"]}
                if data.get("withBindings"):
                    result = {"records": result, "bindings": {"2-2": 3}}
            elif action == "layer":
                result = {"system":0,"mapping":{"2-2":[26,26],"2-3":[8,8]}}
            elif action == "telemetry":
                result = {"depth":0,"scan":None,"frame":None}
            elif action == "save_selection":
                saves.append(data["changes"])
                result = {}
                for pos in data["originals"]:
                    raw = bytearray.fromhex(records[pos])
                    for name, value in data["changes"].items():
                        struct.pack_into("<H",raw,{"press":11,"release":13}[name],value)
                    result[pos] = records[pos] = raw.hex()
            else:
                self.fail(f"Unexpected device call: {action}")
            route.fulfill(json={"value":result})

        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome")
            page = browser.new_page()
            page.route("**/api", device)
            page.goto("http://" + server.host)
            w, e = page.locator('[data-pos="2-2"]'), page.locator('[data-pos="2-3"]')
            expect(page.locator("#mapTools select")).to_have_count(0)
            actuation = page.locator("[data-reading=actuation]")
            press = page.locator("[data-reading=press]")
            release = page.locator("[data-reading=release]")
            expect(actuation).to_have_attribute("aria-pressed", "true")
            expect(page.locator("#matchKeys")).to_be_visible()
            expect(page.locator("#profile")).to_be_enabled()
            self.assertEqual(batches, [[[2, 2], [2, 3]]])
            overview = page.get_by_role("table", name="Keys with matching settings")
            rapid = overview.get_by_role("row").filter(has_text="Continuous RT")
            expect(rapid.locator("td")).to_have_text(["0.275 mm", "0.325 mm", "0.425 mm", "Continuous RT"])
            expect(overview.get_by_text("Rapid Trigger off")).to_be_visible()
            expect(w).to_have_accessible_description("Actuation 0.275 mm · Re-press 0.325 mm · Release 0.425 mm")
            expect(e).to_have_accessible_description("Actuation 2 mm · Rapid Trigger off")
            expect(w.locator(".key-reading")).to_have_text("0.275")
            expect(e.locator(".key-reading")).to_have_text("2")
            self.assertNotEqual(w.get_attribute("data-different"), e.get_attribute("data-different"))
            page.locator("#release").fill("0.405")
            expect(rapid.locator("[data-edited]")).to_have_text("0.405 mm")
            expect(w).to_have_accessible_description("Actuation 0.275 mm · Re-press 0.325 mm · Release 0.405 mm, unsaved preview")
            expect(w).to_have_attribute("data-preview", "")
            actuation.focus()
            expect(page.locator("#profile")).to_be_enabled()
            expect(actuation).to_be_focused()
            expect(w).to_have_accessible_name("W")
            expect(w).to_have_accessible_description("Actuation 0.275 mm · Re-press 0.325 mm · Release 0.405 mm")
            expect(w).to_have_attribute("data-value","0.275")
            expect(e).to_have_attribute("data-value","2")
            expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
            self.assertEqual(saves,[{"release":405}])
            page.locator("#release").fill("0.425")
            page.locator("#release").press("Enter")
            expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
            saves.clear()
            tab = page.locator('nav [data-tab="rt"]')
            tab.focus()
            tab.press("Enter")
            expect(page.locator("#profile")).to_be_enabled()
            expect(tab).to_be_focused()
            expect(press).to_have_attribute("aria-pressed", "true")
            expect(w.locator(".key-reading")).to_have_text("0.325")
            expect(e.locator(".key-reading")).to_be_hidden()
            expect(page.locator("#rtOffCount")).to_have_text("RT off on 1 key")
            expect(rapid.locator(".release")).to_have_text("0.425 mm")
            release.press("Space")
            expect(w.locator(".key-reading")).to_have_text("0.425")
            expect(e.locator(".key-reading")).to_be_hidden()
            expect(page.locator("#rtOffCount")).to_have_text("RT off on 1 key")
            page.locator("#press").fill("0.312")
            expect(release).to_have_attribute("aria-pressed", "true")
            expect(rapid.locator(".press")).to_have_text("0.312 mm")
            expect(w.locator(".key-reading")).to_have_text("0.425")
            expect(page.locator("#press-slider")).to_have_attribute("aria-describedby", "press-help")
            page.locator("#press").fill("0.325")
            requests = len(batches)
            left, right = w.bounding_box(), e.bounding_box()
            page.mouse.move(left["x"]+10,left["y"]+10)
            page.mouse.down()
            page.mouse.move(right["x"]+10,right["y"]+15,steps=3)
            page.mouse.up()
            expect(page.locator("#selected")).to_have_text("2 keys selected")
            expect(page.locator("#selectionBox")).to_be_hidden()
            w.dblclick()
            expect(page.locator("#selected")).to_have_text("W selected")
            self.assertEqual(len(batches),requests)
            page.locator("#clearSelection").click()
            expect(page.locator("#chooseKey")).to_have_value("")
            page.locator("#reload").click()
            expect(w).to_have_attribute("data-value","0.425")
            w.click()
            expect(page.locator("#chooseKey")).to_have_value("2-2")
            page.locator("#release").fill("0.731")
            expect(w).to_have_attribute("data-value","0.731")
            expect(w).to_have_attribute("data-preview","")
            expect(w).to_have_accessible_description("Actuation 0.275 mm · Re-press 0.325 mm · Release 0.731 mm, unsaved preview")
            self.assertFalse(e.evaluate("cap => cap.hasAttribute('data-preview')"))
            expect(page.locator("#mapPreview")).to_be_visible()
            page.locator("#release").fill("0.7319")
            expect(w).to_have_attribute("data-value","0.425")
            self.assertFalse(w.evaluate("cap => cap.hasAttribute('data-preview')"))
            expect(page.locator("#mapPreview")).to_be_hidden()
            page.locator("#release").fill("0.623")
            page.locator("#splitSensitivity").click()
            expect(page.locator("#release")).to_have_count(0)
            expect(page.locator("#press")).to_have_value("")
            expect(page.locator("#press-slider")).to_have_attribute("aria-valuetext","Mixed values, 0.325 to 0.623 mm")
            self.assertEqual(saves,[{"release":623}])
            page.locator("#press-slider").press("Home")
            expect(page.locator("#press")).to_have_value("0.001")
            expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
            press.click()
            page.locator("#press").fill("0.532")
            self.assertIsNone(page.locator("#press-slider").get_attribute("aria-valuetext"))
            expect(w).to_have_attribute("data-value","0.532")
            expect(w.locator(".key-reading")).to_have_text("0.532")
            expect(rapid.locator(".press,.release")).to_have_text(["0.532 mm","0.532 mm"])
            page.locator("#press").press("Enter")
            expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
            self.assertEqual(saves,[{"release":623},{"release":1,"press":1},{"release":532,"press":532}])
            page.locator('[data-tab="remap"]').click()
            fn2 = page.get_by_role("button",name="Fn 2",exact=True)
            fn2.focus()
            fn2.press("Enter")
            expect(fn2).to_have_attribute("aria-pressed","true")
            expect(page.locator("#profile")).to_be_enabled()
            expect(fn2).to_be_focused()
            expect(page.get_by_role("button",name="Edit W · Mod Tap")).to_be_visible()
            expect(page.locator("#code")).to_have_count(0)
            page.route("**/advanced.js", lambda route: route.fulfill(
                content_type="text/javascript", body="export const previousVersion = true;"
            ), times=1)
            page.get_by_role("button",name="Edit W · Mod Tap").click()
            recovery = page.locator("#fields").get_by_role("button", name="Reload page")
            expect(recovery).to_be_visible()
            expect(page.locator("#message")).to_have_text("Advanced Keys unavailable")
            with page.expect_navigation():
                recovery.click()
            expect(page.locator("#quickEffect")).to_be_enabled()
            profile = page.locator("#profile")
            for width in (320,390):
                page.set_viewport_size({"width":width,"height":800})
                keyboard = page.locator("#keyboard")
                expect(page.locator("#stage")).to_have_attribute("data-board-size", "fit")
                expect(keyboard).not_to_have_attribute("inert", "")
                touch_controls = page.locator(".toolbar :is(button,select):visible, #pauseRgb, #tuningOverview thead button, #chooseKey, #quickBoardSize, #quickHardware :is(button,select,input):visible")
                small_targets = touch_controls.evaluate_all("""elements => elements.filter(el => {
                    const box = el.getBoundingClientRect();
                    return box.width < 44 || box.height < 44;
                }).map(el => el.id || el.textContent)""")
                self.assertFalse(small_targets, small_targets)
                e.click()
                expect(e).to_have_attribute("aria-pressed", "true")
                expect(page.locator("#stage")).to_have_attribute("data-board-size", "fit")
                page.get_by_role("button",name="Enlarge keys").click()
                expect(page.locator("#stage")).to_have_attribute("data-board-size", "large")
                page.get_by_role("button",name="Fit keyboard").click()
                profile.evaluate("el => window.scrollBy(0, el.getBoundingClientRect().top + 8)")
                expect(page.locator("#pinnedProfile")).to_be_in_viewport()
                page.locator("#quickHardware").scroll_into_view_if_needed()
                expect(page.locator("#pinnedProfile")).to_be_in_viewport()
                toolbar = page.locator(".toolbar").bounding_box()
                self.assertLessEqual(toolbar["y"] + toolbar["height"], 64)
                expect(page.locator("#expandNav")).to_be_in_viewport()
                page.evaluate("window.scrollTo(0,0)")
                for retry in (False,True):
                    page.locator("#apply").evaluate("(button, retry) => { button.hidden = !retry; button.disabled = !retry; }", retry)
                    profile.evaluate("select => select.selectedOptions[0].textContent = 'Competitive Rapid Trigger'")
                    box = profile.bounding_box()
                    profile.click(position={"x":box["width"]-4,"y":box["height"]/2},trial=True)
                    page.locator("#profileShortcut").click(trial=True)
                    if retry:
                        page.locator("#apply").click(trial=True)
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
