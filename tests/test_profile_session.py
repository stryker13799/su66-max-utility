import struct
import threading
import unittest

from playwright.sync_api import expect, sync_playwright

from desktop.launcher import Handler, ThreadingHTTPServer
from keycodes import GROUPS


class ProfileSessionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        cls.addClassCleanup(server.server_close)
        cls.addClassCleanup(server.shutdown)
        cls.url = "http://" + server.host
        playwright = sync_playwright().start()
        cls.addClassCleanup(playwright.stop)
        cls.browser = playwright.chromium.launch(channel="chrome")
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.slot, self.session, self.system = 0, 1, 1
        self.keys = [[2, 2, 26], [2, 3, 8]]
        self.maps = [{"2-2":26,"2-3":8} for _ in range(2)]
        self.fn_maps = [{"2-2":58,"2-3":59} for _ in range(2)]
        self.bindings = {}
        self.actuation = [800, 1200]
        self.backlight = [3,0,80,0,0,0]
        self.connected = True
        self.drop_save = False
        self.drop_action = None
        self.switch_on_export = False
        self.writes = []
        self.write_attempts = []
        self.clear_requests = []
        self.page = self.browser.new_page()
        self.addCleanup(self.page.close)
        self.page.route("**/api", self.device)
        self.page.goto(self.url)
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
                         keys=self.keys, effects={"0":20,"1":5}, names=["Daily","Game"], groups=GROUPS,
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
                value = {"records":value,"bindings":{pos:self.bindings[pos] for pos in value if pos in self.bindings}}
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

    def test_swiping_over_mixed_actuation_scrolls_without_saving(self):
        original = self.records
        def records(target, positions, layer):
            result = original(target, positions, layer)
            if target == "tuning" and "2-3" in result and not self.writes:
                record = bytearray.fromhex(result["2-3"])
                struct.pack_into("<H", record, 5, 1050)
                result["2-3"] = record.hex()
            return result
        self.records = records
        page = self.page
        page.set_viewport_size({"width":390, "height":800})
        page.reload()
        expect(page.locator("#tuningGroups tr")).to_have_count(2)
        page.locator(".selection summary").click()
        page.locator("#selectAll").click()
        slider = page.locator("#actuation-slider")
        expect(page.locator("label[for=actuation]")).to_contain_text("0.8 to 1.05 mm")
        slider.evaluate("el => el.scrollIntoView({block:'center'})")
        cdp = page.context.new_cdp_session(page)
        cdp.send("Emulation.setTouchEmulationEnabled", {"enabled":True, "maxTouchPoints":1})
        def gesture(control, vertical):
            box = control.bounding_box()
            x, y = box["x"] + box["width"]/2, box["y"] + box["height"]/2
            cdp.send("Input.dispatchTouchEvent", {"type":"touchStart","touchPoints":[{"x":x,"y":y}]})
            for step in range(1,13):
                point = {"x":x if vertical else x-step*3, "y":y-step*7 if vertical else y}
                cdp.send("Input.dispatchTouchEvent", {"type":"touchMove","touchPoints":[point]})
            if not vertical:
                expect(page.locator("#actuation")).to_have_value(control.input_value())
                self.assertFalse(self.write_attempts)
            cdp.send("Input.dispatchTouchEvent", {"type":"touchEnd","touchPoints":[]})
        start = page.evaluate("scrollY")
        gesture(slider, vertical=True)
        self.assertGreater(page.evaluate("scrollY"), start)
        expect(slider).to_have_attribute("aria-valuetext","Mixed values, 0.8 to 1.05 mm")
        expect(slider).to_have_accessible_name("Actuation and reset point slider. Mixed values, 0.8 to 1.05 mm")
        expect(slider).to_have_value("0.925")
        self.assertFalse(self.write_attempts)
        brightness = page.locator("#quickBrightness")
        brightness.evaluate("el => el.scrollIntoView({block:'center'})")
        gesture(brightness, vertical=True)
        expect(brightness).to_have_value("80")
        expect(page.locator("output[for=quickBrightness]")).to_have_text("80%")
        self.assertFalse(self.write_attempts)
        slider.evaluate("el => el.scrollIntoView({block:'center'})")
        gesture(slider, vertical=False)
        expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
        self.assertEqual(self.writes,[("save_selection",0)])
        expect(slider).to_have_accessible_name("Actuation and reset point slider")
        self.assertFalse(page.locator(".mixed-range:visible").count())

    def test_phone_shows_precise_distances_without_hover_or_zoom(self):
        self.keys.extend([[2, 4, 21], [2, 5, 23], [2, 6, 28]])
        records = self.records

        def distances(target, positions, layer):
            values = records(target, positions, layer)
            for pos, record in values.items():
                raw = bytearray.fromhex(record)
                first = 275 if pos == "2-4" else 250
                press = 1000 if pos == "2-5" else 1
                release = 1000 if pos == "2-6" else 1
                struct.pack_into("<B5H", raw, 4, 1, first, first, first, press, release)
                values[pos] = raw.hex()
            return values

        self.records = distances
        page = self.page
        page.reload()
        expect(page.locator(".key")).to_have_count(5)
        for width in (320, 390):
            page.set_viewport_size({"width":width, "height":800})
            for metric, expected in [
                ("actuation", ["0.25", "0.25", "0.275", "0.25", "0.25"]),
                ("press", ["0.001", "0.001", "0.001", "1", "0.001"]),
                ("release", ["0.001", "0.001", "0.001", "0.001", "1"]),
            ]:
                with self.subTest(width=width, metric=metric):
                    column = page.locator(f"[data-reading={metric}]")
                    column.click()
                    expect(column).to_have_attribute("aria-pressed", "true")
                    expect(page.locator(".key-reading:visible")).to_have_text(expected)
                    expect(page.locator("#stage")).to_have_attribute("data-board-size","fit")
                    expect(page.locator("#tuningGroups tr")).to_have_count(4)
        self.assertEqual(self.write_attempts, [])

    def test_comparing_distances_preserves_the_visible_rows_in_a_long_profile(self):
        self.keys.extend([[1, i, 30 + i] for i in range(10)])
        records = self.records

        def distances(target, positions, layer):
            values = records(target, positions, layer)
            for index, (pos, record) in enumerate(values.items()):
                raw = bytearray.fromhex(record)
                struct.pack_into("<H", raw, 5, 250 + index * 100)
                values[pos] = raw.hex()
            return values

        self.records = distances
        page = self.page
        page.reload()
        expect(page.locator("#tuningGroups tr")).to_have_count(12)
        table = page.locator("#tuningOverview")
        scroll = table.evaluate("el => { el.scrollTop = el.scrollHeight; return el.scrollTop; }")
        self.assertGreater(scroll, 0)
        # A locator click first scrolls the sticky header back to its original position.
        column = page.locator("[data-reading=press]")
        box = column.bounding_box()
        page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        expect(column).to_have_attribute("aria-pressed", "true")
        self.assertEqual(table.evaluate("el => el.scrollTop"), scroll)
        expect(page.locator(".key.selected .key-legend")).to_have_text("W")
        self.assertFalse(self.write_attempts)

    def test_waiting_for_key_travel_keeps_lighting_controls_in_place(self):
        page = self.page
        page.set_viewport_size({"width": 320, "height": 900})
        travel = page.locator("#motionRange")
        expect(travel).to_contain_text("mm")

        def no_sample(route):
            if route.request.post_data_json["action"] == "telemetry":
                route.fulfill(json={"value": {"depth": None, "scan": None, "frame": None}})
            else:
                route.fallback()

        page.route("**/api", no_sample)
        page.locator("#chooseKey").select_option("2-3")
        expect(self.picker).to_be_enabled()
        expect(travel).to_be_empty()
        lights = page.locator("#quickHardware")
        waiting = lights.bounding_box()["y"]
        page.unroute("**/api", no_sample)
        expect(travel).to_contain_text("mm")
        self.assertAlmostEqual(lights.bounding_box()["y"], waiting, delta=1)

    def test_changing_the_displayed_distance_keeps_controls_and_keyboard_in_place(self):
        page = self.page
        # Physical rows from the SU66 Max, including gaps and the split spacebar.
        rows = [
            [41, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 42],
            [43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 49],
            [57, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, 0, 40],
            [225, 0, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 229, 82, 76],
            [224, 227, 226, 0, 44, 0, 44, 0, 44, 230, 61697, 0, 80, 81, 79],
        ]
        self.keys = [[r, c, code] for r, row in enumerate(rows, 1) for c, code in enumerate(row) if code]
        page.reload()
        expect(page.locator(".key")).to_have_count(66)
        for width in (1280, 1024, 768, 651, 390, 320):
            page.set_viewport_size({"width": width, "height": 900})
            compact = width <= 650
            anchors = ["#mapTools", ".key", "#keyboard", "#panelTitle", "#quickHardware"]
            baseline = None
            for metric in ("actuation", "press", "release", "actuation"):
                page.locator(f"[data-reading={metric}]").click()
                expect(self.picker).to_be_enabled()
                positions = [page.locator(anchor).first.bounding_box() for anchor in anchors]
                if baseline is None:
                    baseline = positions
                with self.subTest(width=width, metric=metric):
                    for old, new in zip(baseline, positions):
                        for dimension in ("x", "y", "height", "width"):
                            self.assertAlmostEqual(old[dimension], new[dimension], delta=1)
            self.assertEqual(page.locator("#chooseKey").input_value(), "2-2")
            editor = page.locator(".panel.editor").bounding_box()
            hardware = page.locator("#quickHardware").bounding_box()
            self.assertGreaterEqual(hardware["y"], editor["y"] + editor["height"])
            if compact:
                page.locator(".selection summary").click()
                page.locator("#selectAll").click()
                picker = page.locator("#chooseKey")
                expect(picker).to_be_visible()
                expect(picker.locator("option:checked")).to_have_text("66 keys selected")
                expect(page.locator("#clearSelection")).to_be_hidden()
                page.locator(".selection summary").click()
                page.locator("#clearSelection").click()
                expect(picker.locator("option:checked")).to_have_text("0 keys selected")
                picker.select_option("2-2")
                expect(page.locator("#actuation")).to_be_enabled()
        self.assertEqual(self.write_attempts, [])
        page.locator("#expandNav").click()
        page.locator("nav [data-tab=tuning]").click()
        row = page.locator(".field:has(#bottom)")
        number, unit = row.locator("input[type=number]").bounding_box(), row.locator(".unit").bounding_box()
        self.assertGreaterEqual(unit["x"], number["x"] + number["width"])
        self.assertAlmostEqual(unit["y"] + unit["height"]/2, number["y"] + number["height"]/2, delta=1)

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
        expect(self.undo).to_have_accessible_name("Undo Remap on W in macOS Base, B to W (2 · Game)")
        expect(self.undo).to_have_attribute("title", "Undo Remap on W in macOS Base, B to W (2 · Game)")
        self.undo.focus()
        page.keyboard.press("Enter")
        expect(code).to_have_text("W")
        expect(self.redo).to_be_focused()
        expect(self.redo).to_have_accessible_name("Redo Remap on W in macOS Base, W to B (2 · Game)")
        expect(page.locator("#historyFeedback")).to_contain_text("Remap on W in macOS Base, B to W")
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
        page.locator("#newShortcut").click()
        dialog = page.get_by_role("dialog", name="Create shortcut")
        dialog.get_by_label("Ctrl", exact=True).check()
        dialog.get_by_role("group", name="Combination key").get_by_role("button", name="A", exact=True).click()
        dialog.get_by_role("button", name="Assign to W").click()
        expect(self.undo).to_be_enabled()
        self.assertEqual(self.fn_maps[0]["2-2"],0x1104)
        page.get_by_role("button",name="Reset to factory assignment · F1").click()
        expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
        self.assertEqual(self.fn_maps[0]["2-2"],58)
        page.locator("#selectAll").click()
        expect(page.locator("#code")).to_have_text("Mixed assignments")
        page.locator("#assignment-6").click()
        expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
        self.assertEqual(self.fn_maps[0],{"2-2":6,"2-3":6})
        self.assertEqual(self.maps[0],{"2-2":26,"2-3":8})

    def test_shortcut_recording_and_reuse_only_write_on_assignment(self):
        page = self.page
        page.locator('[data-tab="remap"]').click()
        page.locator("#remapListen").click()
        page.keyboard.down("Control")
        expect(page.locator("#remapListen")).to_have_attribute("aria-pressed", "true")
        page.keyboard.press("v")
        page.keyboard.up("Control")
        dialog = page.get_by_role("dialog", name="Create shortcut")
        expect(dialog.locator("kbd")).to_have_text(["⌃ Ctrl", "V"])
        expect(page.locator("#code")).to_have_text("W")
        dialog.get_by_role("button", name="Record", exact=True).click()
        page.keyboard.press("Control+k")
        expect(dialog.locator("kbd")).to_have_text(["⌃ Ctrl", "K"])
        dialog.get_by_role("button", name="Save for reuse").click()
        expect(page.locator("[data-custom]")).to_have_text("⌃ Ctrl + K")
        page.reload()
        page.locator('[data-tab="remap"]').click()
        page.locator("#assignmentSearch").fill("ctrl+k")
        expect(page.locator("[data-custom]")).to_be_visible()
        self.assertEqual(self.write_attempts, [])
        page.locator("[data-custom]").click()
        expect(self.undo).to_be_enabled()
        self.assertEqual(self.maps[0]["2-2"], 0x110E)
        page.get_by_role("button", name="Remove ⌃ Ctrl + K from saved shortcuts").click()
        expect(page.locator("[data-custom]")).to_have_count(0)
        page.locator("#assignmentSearch").fill("Cmd+V")
        paste = page.get_by_role("button", name="Paste ⌘ Cmd + V", exact=True)
        expect(paste).to_be_visible()
        self.assertEqual(self.write_attempts, ["save_selection"])
        paste.click()
        expect(self.undo).to_have_accessible_name("Undo Remap on W in macOS Base, ⌘ Cmd + V to ⌃ Ctrl + K (1 · Daily)")
        self.assertEqual(self.maps[0]["2-2"], 0x1819)

    def test_drop_targets_one_key_and_checks_the_current_mapping_before_writing(self):
        page = self.page
        page.locator('[data-tab="remap"]').click()
        page.locator("#selectAll").click()
        expect(page.locator("#code")).to_have_text("Mixed assignments")
        page.locator("#assignMouse").click()
        left = page.get_by_role("button", name="Move left", exact=True)
        left.drag_to(page.locator('#keyboard [data-legend="E"]'))
        expect(self.undo).to_be_enabled()
        self.assertEqual(self.maps[0], {"2-2": 26, "2-3": 17920})
        self.undo.click()
        expect(self.redo).to_be_enabled()
        self.assertEqual(self.maps[0], {"2-2": 26, "2-3": 8})
        writes = self.write_attempts.copy()
        self.maps[0]["2-2"] = 4
        left.drag_to(page.locator('#keyboard [data-legend="W"]'))
        expect(page.locator("#message")).to_contain_text("keymap changed")
        self.assertEqual(self.write_attempts, writes)
        self.assertEqual(self.maps[0]["2-2"], 4)
        self.bindings["2-3"] = 3
        left.drag_to(page.locator('#keyboard [data-legend="E"]'))
        expect(page.get_by_role("button", name="Edit E · Mod Tap")).to_be_visible()
        expect(page.locator("#code")).to_have_count(0)
        self.assertEqual(self.write_attempts, writes)
        self.assertEqual(self.maps[0]["2-3"], 8)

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
                self.reconnect_after("hw_light_base",change)
                if in_options:
                    toggle.click()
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
        expect(page.locator("#pauseRgb")).to_have_text("Pause RGB preview")
        self.assertEqual(key_rgb(),key_colors[0])
        page.locator('[data-tab="lighting"]').click()
        page.locator("#area").select_option("1")
        expect(pixels.first).to_have_attribute("data-rgb",strips[0][0])
        expect(page.get_by_role("button", name="Pause preview", exact=True)).to_have_count(1)
        expect(page.locator("#pauseRgb")).to_be_hidden()
        page.locator("#stripPause").click()
        expect(page.get_by_role("button", name="Resume preview", exact=True)).to_have_count(1)
        expect(page.get_by_role("button", name="Pause preview", exact=True)).to_have_count(0)
        before = len(requests)
        for rebuild in (lambda:page.get_by_role("button",name="Individual LEDs").click(),
                        lambda:page.locator("#hwLed").select_option("7")):
            rebuild()
            expect(pixels).to_have_count(38)
            self.assertEqual(pixels.evaluate_all("els=>els.map(p=>p.dataset.rgb)"),strips[0])
            expect(page.locator("#stripCaption")).to_contain_text("Preview paused")
        page.locator("#area").select_option("0")
        expect(page.locator("#rgbCaption")).to_contain_text("Preview paused")
        expect(page.locator("#pauseRgb")).to_have_text("Resume preview")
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
                               ("Lighting","Key backlight · Brighter")]:
            categories.get_by_role("button", name=category, exact=True).click()
            expect(palette.get_by_role("button", name=item, exact=True)).to_be_visible()
        self.assertEqual(self.writes,[])
        search = page.get_by_role("searchbox", name="Find an assignment")
        search.fill("macro 16")
        expect(palette.get_by_role("button",name="Macro 16",exact=True)).to_be_visible()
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
