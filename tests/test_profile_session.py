import struct
import threading
import unittest

from playwright.sync_api import expect, sync_playwright

from desktop.launcher import Handler, ThreadingHTTPServer
from keycodes import GROUPS


class ProfileSessionTests(unittest.TestCase):
    def setUp(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.slot, self.session, self.system = 0, 1, 1
        self.maps = [{"2-2":26,"2-3":8} for _ in range(2)]
        self.fn_maps = [{"2-2":58,"2-3":59} for _ in range(2)]
        self.actuation = [800, 1200]
        self.backlight = [3,0,80,0,0,0]
        self.connected = True
        self.drop_save = False
        self.drop_action = None
        self.switch_on_export = False
        self.writes = []
        self.write_attempts = []
        self.clear_requests = []
        playwright = sync_playwright().start()
        self.addCleanup(playwright.stop)
        browser = playwright.chromium.launch(channel="chrome")
        self.addCleanup(browser.close)
        self.page = browser.new_page()
        self.page.route("**/api", self.device)
        self.page.goto("http://" + server.host)
        self.picker = self.page.locator("#profile")
        self.undo = self.page.locator("#undo")
        self.redo = self.page.locator("#redo")
        expect(self.picker).to_be_enabled()

    def records(self, target, address_list, layer):
        mapping = self.fn_maps[self.slot] if layer else self.maps[self.slot]
        result = {}
        for pos in address_list:
            raw = bytearray(64)
            struct.pack_into("<H", raw, 5, mapping[pos] if target == "remap" else self.actuation[self.slot])
            struct.pack_into("<H", raw, 23, 3600)
            result[pos] = raw.hex()
        return result

    def device(self, route):
        request = route.request.post_data_json
        action, data = request["action"], request["data"]
        if action in ("hw_light_base","hw_led","hw_light_clear","hw_global","save_selection","profile_import"):
            self.write_attempts.append(action)
        if action == "hw_light_clear":
            self.clear_requests.append((data["session"],data["area"]))
        if (self.drop_save and action == "save_selection") or action == self.drop_action:
            self.connected = False
            self.drop_save = False
            self.drop_action = None
        if not self.connected:
            return route.fulfill(json={"offline":True, "error":"Keyboard disconnected."})
        if action == "profile_export" and self.switch_on_export:
            self.slot = 1
            self.switch_on_export = False
        if action == "connect":
            value = dict(session=self.session, profile=self.slot, count=2, minimum=1, firmware="test",
                         keys=[[2,2,26],[2,3,8]], effects={"0":20,"1":5}, names=["Daily","Game"], groups=GROUPS,
                         factoryCodes=[], shortcutKeys=[])
        elif self.slot != data["profile"]:
            return route.fulfill(json={"activeProfile":self.slot,"error":"The active profile changed."})
        elif action == "layer":
            mapping = self.fn_maps[self.slot] if data["layer"] else self.maps[self.slot]
            factory = [58,59] if data["layer"] else [26,8]
            value = {"system":self.system,"mapping":{pos:[code,default] for (pos,code),default in zip(mapping.items(),factory)}}
        elif action == "snapshot":
            value = self.records(data["target"],[f"{r}-{c}" for r,c in data["positions"]],data["layer"])
            if data.get("withBindings"):
                value = {"records":value,"bindings":{}}
        elif action == "save_selection":
            if data["originals"] != self.records(data["target"],data["originals"],data["layer"]):
                return route.fulfill(json={"error":"A selected key changed on the keyboard. Reload the selection."})
            if data["target"] == "remap":
                self.assertEqual(data["system"],self.system)
                mapping = self.fn_maps[self.slot] if data["layer"] else self.maps[self.slot]
                for pos in data["originals"]:
                    mapping[pos] = data["changes"]["code"]
            else:
                self.actuation[self.slot] = data["changes"]["actuation"]
            self.writes.append((action,self.slot))
            value = self.records(data["target"],data["originals"],data["layer"])
        elif action == "profile":
            self.slot = value = data["slot"]
        elif action == "hw_light_base":
            self.assertEqual(data["original"], self.backlight)
            self.backlight = data["values"]
            self.writes.append((action,self.slot))
            value = True
        elif action == "profile_export":
            value = {"sourceSlot":self.slot,"system":self.system,"layers":[self.maps[self.slot]]}
        elif action == "profile_import":
            self.assertEqual(data["expected"],{"sourceSlot":self.slot,"system":self.system,"layers":[self.maps[self.slot]]})
            self.maps[self.slot] = data["backup"]["layers"][0]
            self.writes.append((action,self.slot))
            value = {"ok":True}
        else:
            value = {"hw_quick":{"base":self.backlight,"rate":0,"rates":[0,3],"dual":True},
                     "hw_light":{"base":self.backlight,"palette":[0]*32,"dual":True,"correction":[0,0,0],
                                 "custom":None,"overrides":{"2-2":None}},
                     "hw_general":{"rate":0,"rates":[0,3],"sleep":0,"system":self.system,"shake":0},
                     "telemetry":{"depth":0,"scan":None,"frame":None},"shortcuts":[]}[action]
        route.fulfill(json={"value":value})

    def test_undo_redo_survive_profile_changes_with_guarded_replay(self):
        page = self.page
        page.locator('[data-tab="remap"]').click()
        code = page.locator("#code")
        page.locator("#assignment-4").click()
        expect(self.undo).to_be_enabled()
        self.picker.select_option("1")
        expect(code).to_have_text("W")
        expect(self.undo).to_be_disabled()
        page.locator("#assignment-5").click()
        expect(self.undo).to_be_enabled()
        self.slot = 0  # Physical shortcut, detected by telemetry.
        expect(code).to_have_text("A")
        expect(self.undo).to_be_enabled()
        self.switch_on_export = True
        self.undo.click()
        expect(self.picker).to_have_value("1")
        self.assertEqual(self.writes,[("save_selection",0),("save_selection",1)])
        self.undo.click()
        expect(code).to_have_text("W")
        self.picker.select_option("0")
        self.undo.click()
        expect(code).to_have_text("W")
        self.picker.select_option("1")
        self.redo.click()
        expect(code).to_have_text("B")
        self.picker.select_option("0")
        self.maps[0]["2-2"] = 7
        before = self.writes.copy()
        self.redo.click()
        expect(page.locator("#message")).to_contain_text("changed outside")
        self.assertEqual(self.writes,before)

    def test_unplug_during_autosave_then_idle_unplug(self):
        page = self.page
        distance = page.locator("#actuation")
        expect(distance).to_have_value("0.8")
        self.drop_save = True
        distance.fill("0.7")
        distance.press("Enter")
        expect(page.locator("#offlinePanel")).to_be_visible()
        self.connected = True
        self.session += 1
        expect(distance).to_have_value("0.8")
        warning = page.locator("#saveRecovery")
        expect(warning).to_be_visible()
        expect(warning).to_contain_text("1 · Daily")
        expect(warning).to_contain_text("0.7")
        expect(warning).to_contain_text("reapply")
        self.assertFalse(self.writes)
        warning.get_by_role("button", name="Dismiss").click()
        distance.fill("0.7")
        distance.press("Enter")
        expect(self.undo).to_be_enabled()
        self.assertEqual(self.actuation,[700,1200])
        self.connected = False
        expect(page.locator("#offlinePanel")).to_be_visible()
        self.connected = True
        self.session += 1
        expect(distance).to_have_value("0.7")
        expect(warning).to_be_hidden()
        expect(self.undo).to_be_disabled()
        self.assertEqual(self.writes,[("save_selection",0)])

    def test_batch_chord_factory_and_unknown_assignments_on_fn_layer(self):
        page = self.page
        self.fn_maps[0]["2-2"] = 1234
        page.locator('[data-tab="remap"]').click()
        page.locator('#remapLayers [data-layer="1"]').click()
        expect(page.locator("#code")).to_have_text("HID 1234")
        page.get_by_text("Modifier combination",exact=True).click()
        page.get_by_label("Ctrl",exact=True).check()
        page.get_by_label("Combination key").select_option("4")
        page.get_by_role("button",name="Use combination").click()
        expect(self.undo).to_be_enabled()
        self.assertEqual(self.fn_maps[0]["2-2"],0x1104)
        page.get_by_role("button",name="Use factory assignment · F1").click()
        expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
        self.assertEqual(self.fn_maps[0]["2-2"],58)
        page.locator("#selectAll").click()
        expect(page.locator("#code")).to_have_text("Mixed assignments")
        page.locator("#assignment-6").click()
        expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
        self.assertEqual(self.fn_maps[0],{"2-2":6,"2-3":6})
        self.assertEqual(self.maps[0],{"2-2":26,"2-3":8})

    def reconnect_after(self, action, change, verified=()):
        self.drop_action = action
        change()
        expect(self.page.locator("#offlinePanel")).to_be_visible()
        attempts = self.write_attempts.copy()
        self.session += 1
        self.connected = True
        warning = self.page.locator("#saveRecovery")
        expect(self.page.locator("#saveStatus")).to_have_text("Connected")
        expect(warning).to_be_visible()
        self.page.wait_for_timeout(300)  # Let the ordinary 240 ms autosave debounce elapse.
        self.assertEqual(self.write_attempts,attempts)
        self.assertEqual(self.writes,list(verified))
        return warning.inner_text()

    def test_quick_backlight_recovery_names_changed_fields_and_zone(self):
        description = self.reconnect_after("hw_light_base", lambda:self.page.locator("#quickBrightness").fill("79"))
        self.assertIn("79%",description)
        self.assertIn("Key backlight",description)
        self.assertIn("1 · Daily",description)
        for irrelevant in ("· W", "speed", "LED power", "Lighting effect"):
            self.assertNotIn(irrelevant,description)
        self.page.locator('[data-tab="remap"]').click()
        self.page.get_by_role("button",name="Review settings").click()
        brightness = self.page.locator("#quickBrightness")
        expect(brightness).to_be_focused()
        expect(brightness).to_have_value("80")
        expect(brightness).to_be_in_viewport()
        self.assertEqual(self.write_attempts,["hw_light_base"])

    def test_mobile_review_reveals_only_the_interrupted_backlight_control(self):
        page = self.page
        page.set_viewport_size({"width":320,"height":740})
        toggle = page.get_by_role("button",name="Effect, speed and LED power")
        for name, value in (("quickEffect","1"),("quickSpeed","50"),("quickPower","0"),("quickBrightness","79")):
            with self.subTest(control=name):
                control = page.locator("#" + name)
                in_options = name != "quickBrightness"
                def change():
                    if in_options:
                        toggle.click()
                    if name in ("quickSpeed","quickBrightness"):
                        control.fill(value)
                    else:
                        control.select_option(value)
                    if in_options:
                        toggle.click()
                self.reconnect_after("hw_light_base",change)
                expect(toggle).to_have_attribute("aria-expanded","false")
                attempts = self.write_attempts.copy()
                page.get_by_role("button",name="Review settings").click()
                expect(control).to_be_focused(timeout=1500)
                expect(control).to_be_in_viewport()
                expect(toggle).to_have_attribute("aria-expanded","true" if in_options else "false")
                self.assertEqual(self.write_attempts,attempts)
                if in_options:
                    toggle.click()
                page.get_by_role("button",name="Dismiss").click()

    def test_quick_mixed_edit_preserves_all_three_scopes(self):
        def change():
            self.page.locator("#actuation").fill("0.7")
            self.page.locator("#quickBrightness").fill("79")
            self.page.locator("#quickRate").select_option("3")
        message = self.reconnect_after("hw_light_base",change)
        for result in ("Key backlight","79%","0.7 mm","W","Keyboard-wide","1,000 Hz"):
            self.assertIn(result,message)

    def test_quick_polling_and_general_settings_are_keyboard_wide(self):
        message = self.reconnect_after("hw_global", lambda:self.page.locator("#quickRate").select_option("3"))
        self.assertIn("1,000 Hz",message)
        self.assertIn("Keyboard-wide",message)
        self.assertNotIn("Daily",message)
        self.assertNotIn("· W",message)
        self.page.locator("#dismissRecovery").click()
        self.page.locator('[data-space="settings"]').click()
        message = self.reconnect_after("hw_global", lambda:self.page.locator("#hw-shake").check())
        self.assertIn("Switch stabilization On",message)
        self.assertIn("Keyboard-wide",message)
        self.assertNotIn("Daily",message)

    def test_mixed_quick_save_reports_only_remaining_settings(self):
        def change():
            self.page.locator("#actuation").fill("0.7")
            self.page.locator("#quickBrightness").fill("79")
            self.page.locator("#quickRate").select_option("3")
        message = self.reconnect_after("hw_global",change,[("hw_light_base",0),("save_selection",0)])
        self.assertIn("Keyboard-wide",message)
        self.assertIn("1,000 Hz",message)
        self.assertNotIn("actuation",message.lower())
        self.assertNotIn("79%",message)
        self.assertNotIn("Daily",message)

    def test_rgb_recovery_distinguishes_profile_effects_from_shared_per_key_color(self):
        page = self.page
        page.locator('[data-tab="lighting"]').click()
        message = self.reconnect_after("hw_light_base",lambda:page.locator("#brightness").fill("65"))
        self.assertIn("1 · Daily · Key backlight · Brightness 65%",message)
        self.assertNotIn("· W",message)
        page.get_by_role("button",name="Review settings").click()
        expect(page.locator("#brightness")).to_be_focused(timeout=1500)
        expect(page.locator("#brightness")).to_have_value("80")
        self.assertEqual(self.write_attempts,["hw_light_base"])
        page.locator("#dismissRecovery").click()
        page.get_by_role("button",name="Per-key colors").click()
        message = self.reconnect_after("hw_led",lambda:page.locator("#hwPaintColor").fill("#579abc"))
        self.assertIn("All profiles · Key backlight · W · #579abc",message)
        self.assertNotIn("Daily",message)

    def test_rgb_review_focuses_visible_led_bank_and_swatch_controls(self):
        page = self.page
        page.locator('[data-tab="lighting"]').click()
        for selector in ("#hwBank2", "#hwBank1", "#hwSwatch3"):
            with self.subTest(selector=selector):
                control = page.locator(selector)
                self.reconnect_after("hw_light_base", control.click)
                attempts = self.write_attempts.copy()
                page.get_by_role("button",name="Review settings").click()
                expect(control).to_be_focused()
                expect(control).to_be_in_viewport()
                self.assertEqual(self.write_attempts,attempts)
                page.get_by_role("button",name="Dismiss").click()

    def test_reconnect_on_another_slot_and_os_never_replays_a_remap(self):
        page = self.page
        page.locator('[data-tab="remap"]').click()
        self.drop_save = True
        page.locator("#assignment-4").click()
        expect(page.locator("#offlinePanel")).to_be_visible()
        self.slot, self.session, self.system = 1, 2, 0
        self.connected = True
        expect(self.picker).to_have_value("1")
        expect(page.locator("#code")).to_have_text("W")
        warning = page.locator("#saveRecovery")
        expect(warning).to_contain_text("1 · Daily")
        expect(warning).to_contain_text("macOS")
        expect(warning).to_contain_text("Base")
        review = warning.get_by_role("button",name="Review settings")
        review.click()
        expect(page.locator("#recoveryHint")).to_contain_text("1 · Daily")
        expect(self.picker).to_have_value("1")
        self.slot = 0
        expect(self.picker).to_have_value("0")
        review.click()
        expect(page.locator("#recoveryHint")).to_contain_text("macOS")
        expect(page.locator("#remapBank")).to_contain_text("Windows")
        self.assertEqual(self.write_attempts,["save_selection"])
        self.assertFalse(self.writes)

    def test_interrupted_clear_overrides_names_zone_and_is_never_replayed(self):
        page = self.page
        page.locator('[data-tab="lighting"]').click()
        page.get_by_role("button", name="Per-key colors").click()
        for zone, name in [(0,"Key backlight"),(1,"Underglow")]:
            with self.subTest(zone=name):
                page.locator("#area").select_option(str(zone))
                page.once("dialog", lambda prompt:prompt.accept())
                clear = page.get_by_role("button", name="Clear zone overrides")
                message = self.reconnect_after("hw_light_clear", clear.click)
                page.locator("#dismissRecovery").click()
                self.assertIn("All profiles · " + name + " · Clear all individual color overrides",message)
                self.assertNotIn("Daily",message)
                self.assertNotIn("· W",message)
        self.assertEqual(self.clear_requests,[(1,0),(2,1)])
        self.assertEqual(self.write_attempts,["hw_light_clear","hw_light_clear"])

    def test_paused_zone_frames_survive_editor_rebuilds_and_reset_with_device_context(self):
        page = self.page
        requests = []
        emit = True
        key_colors = ["#124267","#73281c"]
        strips = [["#28a361","#463098"] * 19, ["#cd4823","#2d99ac"] * 19]

        def frames(route):
            req = route.request.post_data_json
            if req["action"] != "telemetry" or not self.connected or req["data"]["profile"] != self.slot:
                return route.fallback()
            zone = req["data"]["frameZone"]
            frame = None
            if zone is not None:
                requests.append(zone)
                if emit:
                    frame = {"keys":{"2-2":key_colors[self.slot],"2-3":key_colors[self.slot]} if zone == 0 else {},
                             "strip":strips[self.slot] if zone == 1 else [],"output":{str(zone):[3,100]}}
            route.fulfill(json={"value":{"depth":0,"scan":None,"frame":frame}})

        page.route("**/api",frames)
        def key_rgb():
            return page.locator('.key[data-pos="2-2"]').evaluate("key=>key.style.getPropertyValue('--key-rgb')")
        pixels = page.locator("#hwStrip i")
        expect(page.locator("#pauseRgb")).to_have_text("Pause preview")
        self.assertEqual(key_rgb(),key_colors[0])
        page.locator('[data-tab="lighting"]').click()
        page.locator("#area").select_option("1")
        expect(pixels.first).to_have_attribute("data-rgb",strips[0][0])
        page.locator("#stripPause").click()
        before = len(requests)
        for rebuild in (lambda:page.get_by_role("button",name="Individual LEDs").click(),
                        lambda:page.locator("#hwLed").select_option("7")):
            rebuild()
            expect(pixels).to_have_count(38)
            self.assertEqual(pixels.evaluate_all("els=>els.map(p=>p.dataset.rgb)"),strips[0])
            expect(page.locator("#stripCaption")).to_contain_text("Preview paused")
        page.locator("#area").select_option("0")
        expect(page.locator("#rgbCaption")).to_contain_text("Preview paused")
        self.assertEqual(key_rgb(),key_colors[0])
        self.assertEqual(len(requests),before)

        self.slot = 1
        expect(self.picker).to_have_value("1")
        self.assertEqual(key_rgb(),"")
        page.locator("#pauseRgb").click()
        expect(page.locator("#pauseRgb")).to_have_text("Pause preview")
        self.assertEqual(key_rgb(),key_colors[1])
        page.locator("#pauseRgb").click()
        page.locator("#area").select_option("1")
        expect(page.locator("#stripCaption")).to_contain_text("Resume to read")
        self.assertIsNone(pixels.first.get_attribute("data-rgb"))
        page.locator("#stripPause").click()
        expect(pixels.first).to_have_attribute("data-rgb",strips[1][0])

        emit = self.connected = False
        expect(page.locator("#offlinePanel")).to_be_visible()
        self.session += 1
        self.connected = True
        expect(page.locator("#stripPause")).to_have_text("Waiting for RGB")
        self.assertIsNone(pixels.first.get_attribute("data-rgb"))
        emit = True
        expect(pixels.first).to_have_attribute("data-rgb",strips[1][0])
        self.assertEqual(self.write_attempts,[])

    def test_browse_and_search_remap_assignments_without_writing_until_activated(self):
        page = self.page
        page.locator('[data-tab="remap"]').click()
        palette = page.get_by_role("group", name="Assignment choices", exact=True)
        categories = page.get_by_role("group", name="Assignment categories", exact=True)
        expect(palette.get_by_role("button", name="W", exact=True)).to_have_attribute("aria-pressed","true")
        for category, item in [("Media","Volume up"), ("Mouse","Right click"), ("Profiles","Profile 2"),
                               ("Lighting","Key backlight · Brighter"), ("Macros","Macro 16")]:
            categories.get_by_role("button", name=category, exact=True).click()
            expect(palette.get_by_role("button", name=item, exact=True)).to_be_visible()
        self.assertEqual(self.writes,[])
        search = page.get_by_role("searchbox", name="Find an assignment")
        search.fill("volume")
        search.press("ArrowDown")
        expect(palette.get_by_role("button",name="Volume up")).to_be_focused()
        page.keyboard.press("ArrowRight")
        down = palette.get_by_role("button",name="Volume down")
        expect(down).to_be_focused()
        self.assertEqual(self.writes,[])
        page.keyboard.press("Enter")
        expect(self.undo).to_be_enabled()
        expect(down).to_be_focused()
        self.assertEqual(self.maps[0]["2-2"],8426)
        search.fill("not an assignment")
        expect(page.get_by_text("No matching assignments")).to_be_visible()
        categories.get_by_role("button",name="Media",exact=True).click()
        self.maps[0]["2-2"] = 7
        palette.get_by_role("button",name="Volume up").click()
        expect(page.locator("#message")).to_contain_text("changed on the keyboard")
        self.assertEqual(self.maps[0]["2-2"],7)
        self.assertEqual(self.writes,[("save_selection",0)])
