"""Regression tests for switch translations, all-key live tracking, explainability, presets, and Demo Mode."""

import re
import struct
import threading
import unittest

from playwright.sync_api import expect, sync_playwright

from desktop.launcher import Handler, ThreadingHTTPServer
from hardware import ProfileChanged, SWITCHES, dispatch as hw_dispatch
from studio import Studio


class SwitchCatalogTests(unittest.TestCase):
    def test_all_switches_have_english_names_and_valid_ids(self):
        self.assertEqual(len(SWITCHES), 77)
        valid_groups = {"Gateron", "TTC", "Jiang Wan", "Other"}
        for code, label in SWITCHES.items():
            self.assertRegex(code, r"^[0-9a-f]{12}$")
            english = label.split(" / ")[0]
            group = english.split(" · ")[0]
            self.assertIn(group, valid_groups, f"Unexpected vendor group for {code}: {label}")
            self.assertRegex(english, r"[A-Za-z]{2,}", f"Missing English translation for {code}: {label}")
            self.assertNotRegex(english, r"[\u4e00-\u9fff]", f"Untranslated CJK in primary name for {code}: {label}")
            _, travel, coeff = struct.unpack("<3H", bytes.fromhex(code))
            self.assertGreater(travel, 0)
            self.assertGreater(coeff, 0)

    def test_telemetry_allows_scan_outside_tester(self):
        studio = Studio()
        board = studio._board
        board.handle = object()
        board.session = 7
        board.keys = {(2, 2): 26, (2, 3): 8}
        board.effects = {0: 20}
        board.profile = lambda: 0
        board.input_scan = lambda: {"2-2": [0, False], "2-3": [1850, True]}
        reply = studio.request(
            "telemetry",
            {"session": 7, "profile": 0, "row": 2, "col": 2, "target": "rt", "scan": True, "travel": True},
        )
        self.assertEqual(reply["value"]["depth"], 0)
        self.assertEqual(reply["value"]["scan"]["2-3"], [1850, True])

    def test_hw_switch_blocks_during_calibration_and_guards_profile(self):
        studio = Studio()
        board = studio._board
        board.session = 3
        board.keys = {(2, 2): 26}
        board.profile = lambda: 0
        board._calibration_session = 3
        with self.assertRaisesRegex(ValueError, "Finish calibration"):
            hw_dispatch(
                board,
                "hw_switch",
                {"profile": 0, "row": 2, "col": 2, "original": "4031de0da848", "preset": "10205c0d1450"},
            )
        board._calibration_session = None
        raw = bytearray(64)
        raw[21:27] = bytes.fromhex("4031de0da848")
        board.packet = lambda cmd, echo=None: bytes(raw)
        board.profile = lambda: 1
        with self.assertRaises(ProfileChanged):
            hw_dispatch(
                board,
                "hw_switch",
                {"profile": 0, "row": 2, "col": 2, "original": "4031de0da848", "preset": "10205c0d1450"},
            )


class WootilityPolishBrowserTests(unittest.TestCase):
    def _start_server(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return server

    def test_all_key_live_tracking_explainability_presets_and_switch_finder(self):
        server = self._start_server()
        records = {}
        for pos, mode in [("2-2", 1), ("2-3", 0), ("3-1", 1), ("3-3", 1)]:
            raw = bytearray(64)
            struct.pack_into("<B7H", raw, 4, mode, 1500, 1500, 1200, 300, 300, 150, 150)
            raw[20] = 1
            raw[21:27] = bytes.fromhex("4031de0da848")
            records[pos] = raw.hex()

        remap_codes = {"2-2": 26, "2-3": 8, "3-1": 4, "3-3": 7}
        scan_state = {"2-2": [0, False], "2-3": [0, False], "3-1": [0, False], "3-3": [0, False]}
        saves = []
        switch_writes = []
        switch_preset = {"2-2": "4031de0da848"}
        undo_exports = []

        def device(route):
            req = route.request.post_data_json
            action, data = req["action"], req["data"]
            if action == "connect":
                result = dict(
                    session=1, profile=0, count=2, minimum=1, firmware="0.1.3.0",
                    keys=[[2, 2, 26], [2, 3, 8], [3, 1, 4], [3, 3, 7]],
                    effects={"0": 20}, names=["FPS", "Work"], groups={}, factoryCodes=[4, 7, 8, 26], shortcutKeys=[],
                )
            elif action == "hw_quick":
                result = {"base": [3, 1, 80, 20, 0, 0], "rate": 0, "rates": [0, 3], "dual": True}
            elif action == "layer":
                result = {"system": 0, "mapping": {k: [v, v] for k, v in remap_codes.items()}}
            elif action == "snapshot":
                if data["target"] == "remap":
                    recs = {}
                    for r, c in data["positions"]:
                        buf = bytearray(64)
                        struct.pack_into("<H", buf, 5, remap_codes[f"{r}-{c}"])
                        recs[f"{r}-{c}"] = buf.hex()
                    result = {"records": recs, "bindings": {}} if data.get("withBindings") else recs
                else:
                    result = {f"{r}-{c}": records[f"{r}-{c}"] for r, c in data["positions"]}
            elif action == "read":
                result = records[f"{data['row']}-{data['col']}"]
            elif action == "telemetry":
                pos = f"{data['row']}-{data['col']}"
                result = {
                    "depth": scan_state[pos][0],
                    "scan": dict(scan_state) if data.get("scan") else None,
                    "frame": None,
                }
            elif action == "save_selection":
                saves.append((data["target"], data["changes"]))
                result = {}
                if data["target"] == "remap":
                    for pos in data["originals"]:
                        remap_codes[pos] = data["changes"]["code"]
                        buf = bytearray(64)
                        struct.pack_into("<H", buf, 5, remap_codes[pos])
                        result[pos] = buf.hex()
                else:
                    offsets = {"actuation": 5, "reset": 7, "first": 9, "press": 11, "release": 13, "top": 15, "bottom": 17}
                    for pos in data["originals"]:
                        raw = bytearray.fromhex(records[pos])
                        for field, val in data["changes"].items():
                            if field == "mode":
                                raw[4] = val
                            elif field in offsets:
                                struct.pack_into("<H", raw, offsets[field], val)
                        if "actuation" in data["changes"]:
                            struct.pack_into("<H", raw, 7, struct.unpack_from("<H", raw, 5)[0])
                        result[pos] = records[pos] = raw.hex()
            elif action == "shortcuts":
                result = []
            elif action == "hw_general":
                result = {"rate": 0, "rates": [0, 3], "system": 0, "shake": 1, "sleep": 5}
            elif action == "hw_device":
                result = {
                    "rate": 0, "rates": [0, 3], "system": 0, "shake": 1, "sleep": 5,
                    "axis": {"id": 0x3140, "travel": 3550, "coefficient": 0x48A8},
                    "presets": {
                        "4031de0da848": SWITCHES["4031de0da848"],
                        "20103e0d204e": SWITCHES["20103e0d204e"],
                        "10205c0d1450": SWITCHES["10205c0d1450"],
                    },
                    "switches": dict(switch_preset),
                    "axisRaw": switch_preset["2-2"],
                    "calibrated": True,
                    "calibrating": False,
                }
            elif action == "hw_switch":
                switch_writes.append(data["preset"])
                switch_preset["2-2"] = data["preset"]
                result = True
            elif action == "profile_export":
                undo_exports.append(action)
                result = {"sourceSlot": 0, "system": 0, "keys": {}, "layers": [remap_codes]}
            else:
                self.fail(f"Unexpected action: {action}")
            route.fulfill(json={"value": result})

        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome")
            page = browser.new_page(viewport={"width": 1280, "height": 900})
            page.route("**/api", device)
            page.goto("http://" + server.host)

            # The board can report different contact states at exactly the same travel.
            expect(page.locator("#graphKey")).to_have_text("W")
            e_cap = page.locator('.key[data-pos="2-3"]')
            scan_state["2-3"] = [1900, False]
            expect(e_cap).to_have_class(re.compile(r"\blive-active\b"))
            expect(page.locator("#registeredKeys")).to_be_hidden()
            face = "el => [getComputedStyle(el).backgroundImage, getComputedStyle(el).color]"
            resting_face, resting_ink = e_cap.evaluate(face)
            scan_state["2-3"] = [1900, True]
            expect(e_cap).to_have_class(re.compile(r"\blive-pressed\b"))
            pressed_face, pressed_ink = e_cap.evaluate(face)
            self.assertNotEqual(pressed_face, resting_face)
            self.assertNotEqual(pressed_ink, resting_ink)
            expect(page.locator("#registeredKeys")).to_have_text("Registered · E")
            expect(e_cap).to_have_attribute("aria-pressed", "false")
            expect(page.locator("#graphKey")).to_have_text("E")
            expect(page.locator("#motionContact")).to_have_text("Actuated")
            expect(page.locator("#selectTrackedKey")).to_be_visible()
            expect(page.locator("#selectTrackedKey")).to_have_text("Edit E")
            # Sustain over multiple 30 Hz frames to confirm zero strobing back to W
            observed = page.evaluate("""async () => {
                const labels = new Set(), contacts = new Set();
                for (let i = 0; i < 8; i++) {
                    labels.add(document.getElementById('graphKey').textContent);
                    contacts.add(document.getElementById('motionContact').textContent);
                    await new Promise(r => setTimeout(r, 20));
                }
                return { labels: [...labels], contacts: [...contacts] };
            }""")
            self.assertEqual(observed["labels"], ["E"])
            self.assertEqual(observed["contacts"], ["Actuated"])

            # Pinning the graph to W leaves the rest of the keyboard live.
            page.locator("#autoTrackKey").click()
            expect(page.locator("#autoTrackKey")).to_have_attribute("aria-pressed", "false")
            expect(page.locator("#autoTrackKey")).to_have_text("Auto-track any key")
            expect(page.locator("#graphKey")).to_have_text("W")
            expect(page.locator("#selectTrackedKey")).to_be_hidden()
            scan_state["3-3"] = [2000, True]
            expect(page.locator("#registeredKeys")).to_have_text("Registered · E + D")
            expect(page.locator(".live-pressed")).to_have_count(2)
            expect(page.locator("#graphKey")).to_have_text("W")
            scan_state["2-3"] = [0, False]
            scan_state["3-3"] = [0, False]
            expect(page.locator(".live-pressed")).to_have_count(0)
            expect(page.locator("#rgbCaption")).to_be_visible()

            # Record keys cancels on a second click or a tab switch.
            page.locator('nav [data-tab="remap"]').click()
            listen = page.locator("#remapListen")
            listen.click()
            expect(listen).to_have_attribute("aria-pressed", "true")
            listen.click()
            expect(listen).to_have_attribute("aria-pressed", "false")
            listen.click()
            expect(listen).to_have_attribute("aria-pressed", "true")
            page.locator('nav [data-tab="tuning"]').click()
            saves.clear()
            page.keyboard.press("KeyE")
            page.wait_for_timeout(320)
            self.assertEqual(saves, [])

            # Actuation tab presets apply full advertised mode + dead zones atomically and preserve focus
            typing_preset = page.locator('.preset-chip[data-preset="typing"]')
            typing_preset.click()
            expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
            self.assertEqual(saves[-1][1]["mode"], 0)
            self.assertEqual(saves[-1][1]["actuation"], 2000)
            self.assertEqual(saves[-1][1]["top"], 200)
            expect(typing_preset).to_be_focused()

            # Rapid Trigger explainability, stability tip, guide, and one-click preset
            page.locator('nav [data-tab="rt"]').click()
            page.locator("#mode").select_option("1")
            expect(page.locator("#mode-help")).to_contain_text("anywhere after first actuation")
            page.locator("#mode").select_option("2")
            expect(page.locator("#mode-help")).to_contain_text("only past first actuation")
            page.locator("#press").fill("0.02")
            expect(page.locator(".stability-tip")).to_be_visible()
            page.locator(".guide-card summary").click()
            expect(page.locator(".guide-grid")).to_be_visible()
            saves.clear()
            page.locator('.preset-chip[data-preset="fps"]').click()
            expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
            self.assertEqual(saves[-1][1]["mode"], 1)
            self.assertEqual(saves[-1][1]["first"], 400)
            self.assertEqual(saves[-1][1]["press"], 150)

            # Ctrl+Z must be ignored behind an open dialog and on Settings space
            undo_exports.clear()
            page.locator("#railHelp").click()
            expect(page.locator("#helpDialog")).to_be_visible()
            page.keyboard.press("Control+z")
            page.wait_for_timeout(120)
            self.assertEqual(undo_exports, [])
            page.locator("#closeHelp").click()

            # Input Tester: symmetric same-frame D->A switch + true overlap math
            page.locator('nav [data-tab="tester"]').click()
            scan_state["3-3"] = [2200, True]
            expect(page.locator("#testerCoverageText")).to_have_text("1 / 4 keys tested")
            # Same-frame release of D + press of A must report clean switch, not Overlap 0 ms
            scan_state["3-3"] = [0, False]
            scan_state["3-1"] = [2100, True]
            expect(page.locator("#testerStrafe")).to_have_text("Clean switch (<1 scan)")
            # Hold A for 240ms, then press D for 40ms and release D -> overlap must be ~40ms, not ~280ms
            page.wait_for_timeout(240)
            scan_state["3-3"] = [2100, True]
            page.wait_for_timeout(45)
            scan_state["3-3"] = [0, False]
            expect(page.locator("#testerStrafe")).to_contain_text("Overlap")
            overlap_text = page.locator("#testerStrafe").text_content()
            overlap_ms = int(re.search(r"(\d+) ms", overlap_text).group(1))
            self.assertLess(overlap_ms, 180, overlap_text)
            scan_state["3-1"] = [0, False]

            # Switch selector: English names, space-separated travel search, Chinese search, Calibrated->Needs calibration flip
            page.locator('[data-space="settings"]').click()
            page.keyboard.press("Control+z")
            page.wait_for_timeout(100)
            self.assertEqual(undo_exports, [])
            page.locator('[data-tab="switches"]').click()
            expect(page.locator(".switch-summary")).to_contain_text("Other · Skyline")
            expect(page.locator(".switch-summary")).to_contain_text("Calibrated")
            page.locator("#switchSearch").fill("3.55 mm")
            expect(page.locator(".switch-item")).to_have_count(1)
            page.locator("#switchSearch").fill("万磁王")
            expect(page.locator(".switch-item")).to_have_count(1)
            expect(page.locator(".switch-item").first).to_contain_text("Magneto (KOM)")
            page.locator(".switch-item").first.click()
            expect(page.locator("#hwSwitch")).to_have_value("10205c0d1450")
            expect(page.locator("#saveStatus")).to_have_text("Saved to keyboard")
            expect(page.locator(".switch-summary")).to_contain_text("Needs calibration")
            self.assertEqual(switch_writes, ["10205c0d1450"])
            browser.close()

    def test_layer_reference_follows_assignment_and_undo(self):
        server = self._start_server()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome")
            page = browser.new_page(viewport={"width": 1280, "height": 850})
            page.route("**/api", lambda route: route.fulfill(json={"offline": True, "error": "No keyboard"}))
            page.goto("http://" + server.host)
            page.get_by_role("button", name="Try a demo keyboard").click()
            page.get_by_role("button", name="Key assignments", exact=True).click()
            title = page.locator("#layerReferenceTitle")
            layers = page.get_by_role("group", name="Remap layer")
            layers.get_by_role("button", name="Fn 1", exact=True).click()
            expect(title).to_have_text("Fn 1 assignments (4)")
            jump_key = page.get_by_role("button", name=re.compile("^G mapped to Activate profile 1"))
            expect(jump_key.locator(".key-legend")).to_have_text("G")
            expect(jump_key).to_have_attribute("data-layer-action", "Profile 1")
            title.click()
            page.locator("#remapListen").click()
            page.locator("#layerSearch").click()
            page.keyboard.type("G")
            expect(page.locator("#layerSearch")).to_have_value("G")
            expect(page.locator("#bindingDialog")).to_be_hidden()
            page.set_viewport_size({"width": 390, "height": 844})
            search = page.get_by_role("searchbox", name="Filter layer assignments by key or action")
            search.fill("volume")
            expect(page.locator("#layerMatches")).to_have_text("0 matches")
            expect(page.locator("#layerNoMatches")).to_be_visible()
            search.fill("fn1+g")
            expect(page.locator("#layerMatches")).to_have_text("1 match")
            expect(page.locator("#layerNoMatches")).to_be_hidden()
            expect(page.locator("#layerAssignments button:visible")).to_have_count(1)
            page.get_by_role("button", name="Edit Fn 1 + G, assigned to Activate profile 1").click()
            expect(page.locator("#code")).to_be_focused()
            expect(page.get_by_text("Assignment for G", exact=True)).to_be_visible()
            page.get_by_role("button", name="Reset to factory assignment · Pass through").click()
            expect(title).to_have_text("Fn 1 assignments (3)")
            expect(page.locator("#layerMatches")).to_have_text("0 matches")
            page.get_by_role(
                "button", name="Undo Remap on G in Windows Fn 1, Pass through to Activate profile 1 (1 · FPS Competitive)"
            ).click()
            expect(title).to_have_text("Fn 1 assignments (4)")
            expect(page.locator("#layerMatches")).to_have_text("1 match")
            layers.get_by_role("button", name="Fn 2", exact=True).click()
            expect(page.get_by_text("Every key on this layer passes through.")).to_be_visible()
            layers.get_by_role("button", name="Base", exact=True).click()
            expect(title).to_have_text("Changed keys on Base (0)")
            page.get_by_role("button", name="Caps mapped to Caps", exact=True).click()
            page.get_by_role("group", name="Assignment choices").get_by_role("button", name="Esc", exact=True).click()
            expect(page.get_by_role("button", name="Edit Caps, assigned to Esc")).to_be_visible()
            expect(title).to_have_text("Changed keys on Base (1)")
            browser.close()

    def test_demo_mode_physics_isolation_and_clean_exit(self):
        server = self._start_server()
        real_api_hits = []
        demo_entered = False

        def handle_api(route):
            if demo_entered:
                real_api_hits.append(route.request.post_data_json["action"])
            route.fulfill(json={"offline": True, "error": "Waiting for the SU66 Max. Connect it with a USB data cable."})

        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome")
            page = browser.new_page(viewport={"width": 1280, "height": 900})
            page.route("**/api", handle_api)
            page.goto("http://" + server.host)
            expect(page.locator("#tryDemo")).to_be_visible()
            page.locator("#tryDemo").click()
            expect(page.locator("#demoBanner")).to_be_visible()
            expect(page.locator("#keyboard .key")).to_have_count(66)
            expect(page.locator("#status")).to_have_text("Demo keyboard")
            demo_entered = True
            page.locator("#preset-balanced").click()
            expect(page.locator("#saveStatus")).to_have_text("Saved in demo")
            expect(page.locator("#preset-balanced")).to_have_attribute("aria-current", "true")

            # Verify RT key press + release in Demo Mode logs exactly ONE keystroke (zero release bounce)
            page.locator('nav [data-tab="tester"]').click()
            page.keyboard.down("KeyW")
            expect(page.locator("#pressedKeys")).to_have_text("Pressed · W")
            page.wait_for_timeout(80)
            page.keyboard.up("KeyW")
            expect(page.locator("#pressedKeys")).to_have_text("All keys released")
            page.wait_for_timeout(180)
            self.assertEqual(page.locator(".tester-log-row").count(), 1)

            # Verify switch selector disables preset changes during active calibration
            page.locator('[data-space="settings"]').click()
            page.locator('[data-tab="switches"]').click()
            page.once("dialog", lambda d: d.accept())
            page.get_by_role("button", name="Start calibration").click()
            expect(page.locator("#hwSwitch")).to_be_disabled()
            page.get_by_role("button", name="Finish calibration").click()
            expect(page.locator("#hwSwitch")).to_be_enabled()
            page.locator('[data-space="keyboard"]').click()

            # Verify the SOCD explainer and Cancel button on an unsaved behavior.
            page.locator('nav [data-tab="remap"]').click()
            page.locator("#assignBehaviors").click()
            page.get_by_role("button", name="SOCD / Snappy Tappy").click()
            expect(page.locator(".adv-explainer")).to_contain_text("when both are held")
            expect(page.locator(".adv-explainer")).not_to_contain_text("tournament-legal")
            expect(page.get_by_role("button", name="Cancel")).to_be_visible()

            # Zero real /api calls occurred during Demo Mode
            self.assertEqual(real_api_hits, [])

            # Exiting Demo Mode with an unfinished edit must not leak interruptedEdit or tester state
            demo_entered = False
            page.locator("#exitDemo").click()
            expect(page.locator("#demoBanner")).to_be_hidden()
            expect(page.locator("#offlinePanel")).to_be_visible()
            expect(page.locator("#tryDemo")).to_be_focused()
            self.assertIsNone(page.evaluate("interruptedEdit"))
            browser.close()

    def test_keyboard_previews_use_current_settings_without_selecting_or_saving(self):
        server = self._start_server()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome")
            page = browser.new_page(viewport={"width": 1440, "height": 950})
            page.route("**/api", lambda route: route.fulfill(json={"offline": True, "error": "No keyboard"}))
            page.goto("http://" + server.host)
            page.get_by_role("button", name="Try a demo keyboard").click()
            keyboard = page.locator("#keyboard")
            w, e = [keyboard.locator(f'[data-legend="{name}"]') for name in ("W", "E")]
            tip = page.locator("#keyPreview")
            scope = keyboard.locator("[data-scope-preview]")
            expect(w).to_have_attribute("aria-pressed", "true")
            page.evaluate("""() => {
                const request = su66Demo.request;
                window.previewRequests = [];
                su66Demo.request = (action, data) => {
                    if (action !== 'telemetry') previewRequests.push([action, data.positions]);
                    return request(action, data);
                };
            }""")

            page.locator("#first-slider").hover()
            expect(scope).to_have_count(1)
            expect(scope.first).to_have_attribute("data-legend", "W")
            groups = page.locator("#tuningGroups")
            depth = groups.locator("[data-current] .actuation")
            expect(depth).to_have_text("0.4 mm")
            expect(depth).to_have_css("text-decoration-line", "underline")
            expect(w.locator(".key-reading")).to_have_text("0.4")
            expect(tip).to_contain_text("W")
            active = page.locator("#tuningOverview [aria-pressed=true]")
            expect(active).to_have_text("Actuation")
            page.keyboard.press("Escape")
            expect(tip).to_contain_text("W Actuation 0.4 mm")
            expect(scope).to_have_count(0)
            expect(depth).to_have_css("text-decoration-line", "none")
            expect(depth).to_be_visible()

            e.hover()
            expect(tip).to_contain_text(re.compile(r"1\.50* mm"))
            expect(tip).to_contain_text("Rapid Trigger off")
            expect(w).to_have_attribute("aria-pressed", "true")
            expect(e).to_have_attribute("aria-pressed", "false")
            page.mouse.move(2, 2)
            expect(tip).to_contain_text("W Actuation 0.4 mm")
            e.hover()
            expect(tip).to_contain_text(re.compile(r"1\.50* mm"))
            expect(page.locator("#undo")).to_be_disabled()
            self.assertEqual(page.evaluate("previewRequests"), [])

            w.press("ArrowRight")
            expect(e).to_be_focused()
            expect(tip).to_contain_text(re.compile(r"1\.50* mm"))

            first_actuation = page.locator("#first")
            first_actuation.fill("")
            w.hover()
            expect(tip).to_contain_text(re.compile(r"Actuation 0\.40* mm"))
            first_actuation.fill("0.4")

            values = groups.locator(".actuation")
            legend = w.locator(".key-legend")
            original_y = legend.bounding_box()["y"]
            actuation_card = page.get_by_role("heading", name="Actuation Point", exact=True)
            actuation_card.hover()
            expect(values).to_have_text(["0.4 mm", "1.5 mm"])
            expect(depth).to_have_css("text-decoration-line", "underline")
            self.assertAlmostEqual(legend.bounding_box()["y"], original_y, delta=1)
            expect(active).to_have_text("Actuation")
            quick_depths = keyboard.locator(".key").evaluate_all(
                "keys => keys.map(key => key.getAttribute('aria-description').split(' ')[1])"
            )
            page.locator("[data-reading=release]").click()
            actuation_card.hover()
            expect(tip).to_contain_text("Actuation Point")
            expect(depth).to_have_css("text-decoration-line", "underline")
            expect(w.locator(".key-reading")).to_have_text("0.15")
            expect(e.locator(".key-reading")).to_be_hidden()
            rapid_card = page.get_by_role("heading", name="Rapid Trigger", exact=True)
            rapid_card.hover()
            expect(groups.locator(".release")).to_have_css("text-decoration-line", "underline")
            expect(active).to_have_text("Release")
            expect(w.locator(".key-reading")).to_have_text("0.15")
            page.mouse.move(2, 2)
            expect(tip).to_contain_text("W Actuation 0.4 mm")
            expect(e.locator(".key-reading")).to_be_hidden()
            self.assertEqual(page.evaluate("previewRequests"), [])
            page.locator('nav [data-tab="tuning"]').click()
            expect(w).to_have_attribute("data-value", "0.4")
            expect(e).to_have_attribute("data-value", "1.5")
            self.assertEqual(keyboard.locator(".key").evaluate_all("keys => keys.map(key => key.dataset.value)"), quick_depths)
            page.locator('nav [data-tab="quick"]').click()
            page.get_by_role("heading", name="Rapid Trigger", exact=True).hover()
            expect(groups.locator(".press")).to_have_text("0.15 mm")
            expect(groups.locator(".press")).to_have_css("text-decoration-line", "underline")
            expect(groups.locator(".release")).to_have_css("text-decoration-line", "underline")
            expect(groups.locator(".trigger-off")).to_be_visible()

            e.click(modifiers=["Control"])
            page.locator("#press-slider").hover()
            expect(w).to_have_attribute("data-scope-preview", "active")
            expect(e).to_have_attribute("data-scope-preview", "stored")
            expect(tip).to_contain_text("Active on W")
            expect(tip).to_contain_text("Saved for W, E")
            expect(page.locator("#undo")).to_be_disabled()
            w.click()

            page.locator('nav [data-tab="remap"]').click()
            page.get_by_role("group", name="Remap layer").get_by_role("button", name="Fn 1", exact=True).click()
            page.locator("#layerReferenceTitle").click()
            page.get_by_role("button", name="Edit Fn 1 + G, assigned to Activate profile 1").hover()
            expect(scope.first).to_have_attribute("data-legend", "G")
            expect(w).to_have_attribute("aria-pressed", "true")
            keyboard.locator('[data-legend="G"]').hover()
            expect(tip).to_contain_text("Fn 1")
            expect(tip).to_contain_text("Activate profile 1")

            page.locator("#assignBehaviors").click()
            a, d = [keyboard.locator(f'[data-legend="{name}"]') for name in ("A", "D")]
            a.click()
            page.get_by_role("button", name="SOCD / Snappy Tappy").click()
            page.get_by_label("Partner key", exact=True).select_option(d.get_attribute("data-pos"))
            expect(page.locator("#saveStatus")).to_have_text("Saved in demo")
            e.click()
            page.locator("#fields").get_by_role("button", name=re.compile(r"^A.*SOCD")).hover()
            expect(scope).to_have_count(2)
            expect(a).to_have_attribute("data-scope-preview", "active")
            expect(d).to_have_attribute("data-scope-preview", "active")
            expect(e).to_have_attribute("aria-pressed", "true")

            page.locator('nav [data-tab="tester"]').click()
            page.keyboard.down("KeyW")
            expect(page.locator("#pressedKeys")).to_have_text("Pressed · W")
            page.keyboard.up("KeyW")
            browser.close()

    def test_touch_exposes_selected_key_details_inline(self):
        server = self._start_server()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome")
            page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
            page.route("**/api", lambda route: route.fulfill(json={"offline": True, "error": "No keyboard"}))
            page.goto("http://" + server.host)
            page.get_by_role("button", name="Try a demo keyboard").tap()
            page.locator('#keyboard [data-legend="E"]').tap()
            detail = page.locator(".stagefoot #keyPreview")
            expect(detail).to_be_visible()
            expect(detail).to_contain_text(re.compile(r"1\.50* mm"))
            expect(detail).to_contain_text("Rapid Trigger off")
            expect(page.get_by_role("tooltip")).to_have_count(0)
            page.locator("#actuation").tap()
            expect(page.locator("#actuation")).to_be_focused()
            expect(page.get_by_role("tooltip")).to_have_count(0)
            self.assertEqual(page.locator("body").evaluate("body => body.scrollWidth"), 390)
            browser.close()

    def test_tuning_history_describes_the_edited_key_on_touch(self):
        server = self._start_server()
        with sync_playwright() as pw:
            page = pw.chromium.launch(channel="chrome").new_page(
                viewport={"width": 390, "height": 844}, has_touch=True
            )
            page.route("**/api", lambda route: route.fulfill(json={"offline": True, "error": "No keyboard"}))
            page.goto("http://" + server.host)
            page.locator("#tryDemo").tap()
            picker = page.locator("#chooseKey")
            picker.select_option("2-3")
            expected_profile = " (1 · FPS Competitive)"
            distance = page.locator("#actuation")
            expect(distance).to_have_value("1.5")
            distance.fill("1.2")
            distance.press("Enter")
            undo = page.get_by_role("button", name="Undo Actuation on E, 1.2 mm to 1.5 mm" + expected_profile)
            expect(undo).to_be_enabled()

            picker.select_option("2-2")
            undo.tap()
            feedback = page.locator("#historyFeedback")
            expect(feedback).to_be_in_viewport(ratio=1)
            expect(feedback).to_contain_text("Actuation on E, 1.2 mm to 1.5 mm")
            expect(page.locator("#message")).to_have_text(feedback.inner_text())
            redo = page.get_by_role("button", name="Redo Actuation on E, 1.5 mm to 1.2 mm" + expected_profile)

            picker.select_option("2-3")
            expect(distance).to_have_value("1.5")
            redo.tap()
            expect(feedback).to_be_in_viewport(ratio=1)
            expect(feedback).to_contain_text("Actuation on E, 1.5 mm to 1.2 mm")
            expect(distance).to_have_value("1.2")

    def test_browser_without_usb_can_try_demo(self):
        server = self._start_server()
        with sync_playwright() as pw:
            page = pw.chromium.launch(channel="chrome").new_page(viewport={"width": 390, "height": 844}, has_touch=True)
            page.add_init_script("""window.browserUSB = {
                supported: false, request: async () => ({offline: true, error: 'USB unavailable'})
            }""")
            page.goto("http://" + server.host)
            expect(page.locator("#retryConnection")).to_be_hidden()
            expect(page.locator("#connectInstructions")).to_contain_text("Windows launcher")
            page.get_by_role("button", name="Connection help").click()
            expect(page.get_by_role("dialog", name="Connection help")).to_be_visible()
            expect(page.locator("#editorHelp")).to_be_hidden()
            page.keyboard.press("Escape")
            page.get_by_role("button", name="Try a demo keyboard").click()
            expect(page.locator("#panelTitle")).to_be_focused()
            expect(page.locator("#keyboard .key")).to_have_count(66)
            page.get_by_role("button", name="Try the switch").click()
            slider = page.get_by_role("slider", name="Simulate W press depth")
            expect(slider).to_be_focused()
            box = slider.bounding_box()
            touch = page.context.new_cdp_session(page)
            # W starts in continuous RT at 0.4 mm with a 0.15 mm release.
            # Release and re-press well below the first actuation point.
            for event, fraction, state in [
                ("touchStart", 0.10, "Released"), ("touchMove", 0.70, "Actuated"),
                ("touchMove", 0.50, "Released"), ("touchMove", 0.65, "Actuated"),
            ]:
                touch.send("Input.dispatchTouchEvent", {"type": event, "touchPoints": [
                    {"x": box["x"] + box["width"] / 2, "y": box["y"] + fraction * box["height"]}
                ]})
                expect(page.locator("#motionContact")).to_have_text(state)
            touch.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            expect(page.locator("#travel")).to_have_text("0.000")
            slider.press("End")
            expect(page.locator("#motionContact")).to_have_text("Actuated")
            slider.press("Home")
            expect(page.locator("#motionContact")).to_have_text("Released")


if __name__ == "__main__":
    unittest.main()
