"""Exercise the same navigation and setup flows on laptop and touch layouts."""

import re
import threading
import unittest

from playwright.sync_api import expect, sync_playwright

from desktop.launcher import Handler, ThreadingHTTPServer


class NavigationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        cls.addClassCleanup(server.server_close)
        cls.addClassCleanup(server.shutdown)
        cls.url = "http://" + server.host
        pw = sync_playwright().start()
        cls.addClassCleanup(pw.stop)
        cls.browser = pw.chromium.launch(channel="chrome")
        cls.addClassCleanup(cls.browser.close)

    def demo(self, width=1280, height=720):
        page = self.browser.new_page(viewport={"width": width, "height": height}, has_touch=width < 800)
        self.addCleanup(page.close)
        page.route("**/api", lambda route: route.fulfill(json={"offline": True, "error": "No keyboard"}))
        page.goto(self.url)
        page.locator("#tryDemo").click()
        expect(page.locator("#keyboard .key")).to_have_count(66)
        return page

    def test_calibration_tracks_this_session_and_keeps_enter_safe(self):
        page = self.demo()
        nav = page.locator("nav [data-tab=calibration]")
        expect(nav).to_be_in_viewport()
        nav.click()
        start = page.get_by_role("button", name="Start calibration")
        expect(start).to_be_in_viewport(ratio=1)
        page.once("dialog", lambda dialog: dialog.dismiss())
        start.click()
        expect(start).to_be_enabled()
        page.once("dialog", lambda dialog: dialog.accept())
        start.click()
        progress = page.get_by_role("progressbar", name="Calibration progress")
        expect(progress).to_have_attribute("aria-valuenow", "0")
        expect(progress).to_have_attribute("aria-valuemax", "66")
        page.keyboard.press("Enter")
        page.keyboard.press("Space")
        page.keyboard.press("Control+k")
        expect(page.get_by_role("dialog")).to_have_count(0)
        finish = page.get_by_role("button", name="Finish calibration")
        expect(finish).to_be_in_viewport(ratio=1)
        w = page.locator('.key[data-legend="W"]')
        # Testing from left to right includes Tab before the letter rows and Enter.
        page.keyboard.press("Tab")
        expect(finish).to_be_focused()
        page.keyboard.press("w")
        page.keyboard.press("Enter")
        expect(w).to_have_class(re.compile(r"\bcalibrated-new\b"))
        expect(page.locator("#keyboard")).to_be_in_viewport(ratio=1)
        page.locator("nav [data-tab=rt]").click()
        expect(finish).to_be_focused()
        page.keyboard.press("Enter")
        expect(start).to_be_enabled()
        expect(page.locator(".calibrated-new")).to_have_count(0)
        page.locator("nav [data-tab=rt]").click()
        expect(page.locator("#mode")).to_be_enabled()

    def test_phone_can_reach_and_try_calibration_without_a_physical_key(self):
        page = self.demo(390, 844)
        page.get_by_role("button", name="Calibrate keyboard").tap()
        start = page.get_by_role("button", name="Start calibration")
        expect(start).to_be_in_viewport(ratio=1)
        page.once("dialog", lambda dialog: dialog.accept())
        start.tap()
        page.locator('.key[data-legend="A"]').tap()
        expect(page.get_by_role("progressbar")).to_have_attribute("aria-valuenow", "1")
        page.get_by_role("button", name="Finish calibration").tap()
        expect(start).to_be_enabled()

    def test_retrying_calibration_reads_never_replays_a_command(self):
        page = self.demo()
        page.evaluate("""() => {
            const request = su66Demo.request;
            const failures = new Set(["hw_calibration_info", "hw_calibration_status"]);
            window.commands = [];
            su66Demo.request = (action, data) => {
                if (action === "hw_calibration") commands.push(data.enter);
                if (failures.delete(action)) return {error:"No reply from keyboard"};
                return request(action, data);
            };
        }""")
        page.locator("#openCalibration").click()
        page.get_by_role("button", name="Retry reading settings").click()
        page.once("dialog", lambda dialog: dialog.accept())
        page.get_by_role("button", name="Start calibration").click()
        retry = page.get_by_role("button", name="Retry progress check")
        expect(retry).to_be_visible()
        finish = page.get_by_role("button", name="Finish calibration")
        expect(finish).to_be_enabled()
        retry.click()
        expect(page.get_by_role("progressbar")).to_have_attribute("aria-valuenow", "0")
        expect(page.locator(".editor")).not_to_contain_text("No reply")
        finish.click()
        expect(page.get_by_role("button", name="Start calibration")).to_be_enabled()
        self.assertEqual(page.evaluate("commands"), [True, False])

    def test_search_before_connecting_opens_results_in_the_demo(self):
        page = self.browser.new_page(viewport={"width": 320, "height": 720}, has_touch=True)
        self.addCleanup(page.close)
        page.route("**/api", lambda route: route.fulfill(json={"offline": True, "error": "No keyboard"}))
        page.goto(self.url)
        expect(page.locator("#tryDemo")).to_be_visible()
        button = page.get_by_role("button", name="Search settings")
        expect(button).to_be_in_viewport()
        expect(button).to_contain_text("Search settings")
        button.tap()
        query = page.get_by_role("combobox", name="Search settings")
        expect(query).to_be_focused()
        expect(query).to_have_accessible_description(re.compile("demo keyboard"))
        query.fill("calib")
        page.get_by_role("option", name=re.compile("Calibration")).tap()
        expect(page.locator("#demoBanner")).to_be_visible()
        expect(page.locator("#hwCalibrate")).to_have_attribute("data-active", "false")
        expect(button).to_be_in_viewport()
        expect(button).to_contain_text("Search")
        page.locator("#exitDemo").tap()
        page.keyboard.press("Control+k")
        expect(query).to_be_focused()
        query.press("Escape")
        expect(page.locator("#tryDemo")).to_be_visible()

    def test_search_keyboard_navigation_aliases_and_safe_destinations(self):
        page = self.demo()
        trigger = page.get_by_role("button", name="Search settings")
        search = page.get_by_role("combobox", name="Search settings")
        results = page.get_by_role("listbox", name="Search results")
        trigger.click()
        expect(search).to_be_focused()
        expect(results.get_by_role("option").first).to_contain_text("Calibration")
        search.press("ArrowDown")
        expect(results.get_by_role("option").nth(1)).to_have_attribute("aria-selected", "true")
        search.press("ArrowUp")
        search.fill("xyz123")
        expect(results.get_by_role("option")).to_have_count(0)
        expect(page.get_by_text("No settings found")).to_be_visible()
        search.press("Enter")
        search.press("Escape")
        expect(trigger).to_be_focused()

        for query, destination in [
            ("key map", "#tuningOverview [data-reading=actuation]"),
            ("rt", "#mode"),
            ("press distance", "#press"),
            ("bottom deadzone", "#bottom"),
            ("polling", "#hw-rate"),
            ("mac", "#hw-system"),
            ("layer assignments", "#layerReferenceTitle"),
            ("mouse actions", "#assignMouse"),
            ("keyboard shortcuts", "#newShortcut"),
            ("emoji", "#assignSymbols"),
            ("record keys", "#remapListen"),
            ("changelog", "#recentChanges"),
            ("switches", "#switchSearch"),
            ("per key rgb", "#individualLighting"),
            ("underglow", "#area"),
            ("backup", "#profileFiles summary"),
            ("SOCD", '[data-preview-title="SOCD / Snappy Tappy"]'),
            ("reset", "#hwScope"),
        ]:
            with self.subTest(query=query):
                page.keyboard.press("Control+k")
                expect(search).to_be_focused()
                search.fill(query)
                search.press("Enter")
                expect(page.locator(destination)).to_be_focused()
                expect(page.locator(destination)).to_be_in_viewport()
                if query == "switches":
                    expect(page.locator("#hwSwitch")).to_be_hidden()
                    expect(page.locator("#hwCalibrate")).to_be_in_viewport(ratio=1)
                    keyboard = page.locator("#keyboard").bounding_box()
                    self.assertLess(keyboard["x"] + keyboard["width"], page.locator(destination).bounding_box()["x"])
                if query == "underglow":
                    expect(page.locator("#area")).to_have_value("1")
                expect(page.locator("#undo")).to_be_disabled()
        page.keyboard.press("Control+k")
        search.fill("calibrate")
        search.press("Enter")
        expect(page.get_by_role("button", name="Start calibration")).to_be_visible()
        expect(page.locator("#hwCalibrate")).to_have_attribute("data-active", "false")

    def test_search_for_app_shortcuts_and_review_a_recording_before_applying(self):
        page = self.demo()
        search = page.get_by_role("combobox", name="Search settings")
        for query, action in [("OBS", "F13"), ("Discord", "Toggle mute")]:
            page.keyboard.press("Control+k")
            search.fill(query)
            search.press("Enter")
            expect(page.locator("#assignmentSearch")).to_have_value(query)
            expect(page.locator(".remap-choices")).to_contain_text(action)
        page.locator("#assignmentSearch").fill("paste")
        expect(page.get_by_role("button", name="Paste Ctrl + V", exact=True)).to_be_visible()
        page.locator("#remapListen").click()
        page.keyboard.press("Control+v")
        dialog = page.get_by_role("dialog", name="Create shortcut")
        expect(dialog.locator("kbd")).to_have_text(["Ctrl", "V"])
        dialog.get_by_role("button", name="Cancel").click()
        expect(page.locator("#code")).to_have_text("W")
        expect(page.locator("#undo")).to_be_disabled()
        page.locator("#remapListen").click()
        page.keyboard.press("ShiftRight")
        expect(dialog.locator("kbd")).to_have_text("R Shift")
        page.keyboard.press("Escape")
        expect(dialog).to_be_hidden()
        page.locator("#remapListen").click()
        page.keyboard.press("Control+v")
        dialog.get_by_role("button", name="Assign to W").click()
        expect(page.locator('#keyboard [data-legend="W"]')).to_have_attribute("data-layer-action", "Ctrl+V")
        expect(page.locator("#undo")).to_be_enabled()
        page.evaluate("scrollTo(0, document.documentElement.scrollHeight)")
        toolbar = page.locator(".toolbar").bounding_box()
        self.assertGreater(page.locator("#keyboard").bounding_box()["y"], toolbar["y"] + toolbar["height"])

    def test_remap_saves_the_last_edit_before_starting_a_new_shortcut(self):
        page = self.demo()
        page.locator('nav [data-tab="remap"]').click()
        page.locator("#assignment-5").click()
        page.locator("#newShortcut").click()
        expect(page.locator("#undo")).to_be_enabled()
        dialog = page.get_by_role("dialog", name="Create shortcut")
        expect(dialog).to_be_visible()
        dialog.get_by_role("button", name="Cancel").click()
        expect(page.locator("#code")).to_have_text("B")
        page.locator("#clearSelection").click()
        expect(page.locator("#code")).to_have_text("Select a key")
        page.locator("#assignShortcuts").click()
        caps = page.locator('#keyboard [data-legend="Caps"]')
        page.get_by_role("button", name="Copy Ctrl + C", exact=True).drag_to(caps)
        expect(caps).to_have_attribute("data-layer-action", "Ctrl+C")
        expect(page.locator('#keyboard [data-legend="W"]')).to_have_attribute("data-layer-action", "B")

    def test_build_shortcut_on_small_touch_screen_without_changing_the_keyboard(self):
        page = self.demo(320, 640)
        page.get_by_role("button", name="Search settings").tap()
        search = page.get_by_role("combobox", name="Search settings")
        search.fill("keyboard shortcuts")
        search.press("Enter")
        layers = page.locator("#remapLayers button")
        self.assertEqual(layers.first.bounding_box()["y"], layers.last.bounding_box()["y"])
        page.locator("#newShortcut").tap()
        dialog = page.get_by_role("dialog", name="Create shortcut")
        dialog.get_by_role("checkbox", name="Ctrl").tap()
        dialog.get_by_role("searchbox", name="Find a key").fill("F13")
        dialog.get_by_role("button", name="F13", exact=True).tap()
        expect(dialog.locator("kbd")).to_have_text(["Ctrl", "F13"])
        expect(dialog.get_by_role("button", name="Assign to W")).to_be_in_viewport(ratio=1)
        dialog.get_by_role("button", name="Save for reuse").tap()
        expect(page.locator("[data-custom]")).to_have_text("Ctrl + F13")
        expect(page.locator("#undo")).to_be_disabled()
        self.assertIsNone(page.evaluate("localStorage.getItem('su66.remapShortcuts')"))
        self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= innerWidth"))

    def test_key_assignments_preserve_the_target_and_explain_overrides(self):
        page = self.demo(1366, 960)
        page.get_by_role("button", name="Key assignments", exact=True).click()
        keyboard = page.locator("#keyboard")
        caps = keyboard.locator('[data-legend="Caps"]')
        caps.click()
        initial = keyboard.bounding_box()
        page.locator("#assignMacros").click()
        expect(page.locator("#assignMacro")).to_be_disabled()
        page.locator("#edit-macro-slot").select_option("4")
        page.get_by_role("button", name="Record keystrokes", exact=True).click()
        page.keyboard.press("Control+c")
        page.get_by_role("button", name=re.compile("click to stop")).click()
        page.get_by_role("button", name="Assign Macro 5 to Caps").click()
        expect(caps).to_have_attribute("data-layer-action", "Macro 5")
        page.locator("#editAssignedMacro").click()
        expect(page.locator("#edit-macro-slot")).to_have_value("4")
        expect(page.locator(".macro-row")).to_have_count(4)
        self.assertEqual(initial, keyboard.bounding_box())
        page.locator("#edit-macro-slot").select_option("7")
        page.locator('[data-space="settings"]').click()
        page.locator('[data-space="keyboard"]').click()
        expect(page.locator("#edit-macro-slot")).to_have_value("7")
        page.locator("#assignKeyboard").click()
        page.get_by_role("button", name="Edit Macro 5", exact=True).click()
        expect(page.locator("#edit-macro-slot")).to_have_value("4")
        page.locator("#assignBehaviors").click()
        page.locator('[data-preview-title="Mod Tap"]').click()
        page.locator("#edit-tap-output").select_option("41")
        page.locator("#edit-hold-output").select_option("224")
        expect(caps).to_have_attribute("data-layer-action", "Mod Tap")
        self.assertEqual(initial, keyboard.bounding_box())
        remove = page.get_by_role("button", name="Remove behavior")
        page.once("dialog", lambda dialog: dialog.dismiss())
        remove.click()
        expect(page.locator("#edit-binding")).to_have_value("3")
        page.locator("#assignKeyboard").click()
        expect(page.locator("#currentAssignment output")).to_have_text("Mod Tap")
        expect(caps).to_have_accessible_name(re.compile("Mod Tap.*Macro 5"))
        expect(page.locator("#code")).to_have_count(0)
        page.locator("#undo").click()
        expect(caps).to_have_attribute("data-layer-action", "Macro 5")
        page.locator("#redo").click()
        expect(caps).to_have_attribute("data-layer-action", "Mod Tap")

    def test_assignment_search_and_workspace_resume_on_a_slow_keyboard(self):
        page = self.demo()
        page.get_by_role("button", name="Key assignments", exact=True).click()
        caps = page.locator('#keyboard [data-legend="Caps"]')
        caps.click()
        fn2 = page.locator('#remapLayers [data-layer="2"]')
        fn2.click()
        # Let the browser lay out the editor while the board is answering.
        page.evaluate("""() => {
            const read = window.su66Demo.request;
            window.su66Demo.request = async (action, data) => {
                if (action === "layer") await new Promise(resolve =>
                    requestAnimationFrame(() => requestAnimationFrame(resolve)));
                return read(action, data);
            };
            window.scrollTo(0, 100);
        }""")
        keyboard = page.locator("#keyboard")
        top = keyboard.bounding_box()["y"]
        search = page.locator("#assignmentSearch")
        search.fill("macro 5")
        search.press("ArrowDown")
        page.keyboard.press("Enter")
        slot = page.locator("#edit-macro-slot")
        expect(slot).to_be_focused()
        expect(slot).to_have_value("4")
        self.assertEqual(keyboard.bounding_box()["y"], top)

        page.locator('[data-space="settings"]').click()
        page.locator('[data-space="keyboard"]').click()
        expect(slot).to_have_value("4")
        expect(caps).to_have_attribute("aria-pressed", "true")
        expect(fn2).to_have_attribute("aria-pressed", "true")
        page.locator("#assignKeyboard").click()
        search.fill("tap and hold")
        expect(page.get_by_role("button", name="Mod Tap", exact=True)).to_be_visible()
        search.fill("key behavior")
        search.press("ArrowDown")
        page.keyboard.press("ArrowRight")
        expect(page.get_by_role("button", name="Multi-point trigger", exact=True)).to_be_focused()
        page.keyboard.press("Control+k")
        page.get_by_role("combobox", name="Search settings").fill("tap and hold")
        expect(page.get_by_role("option", name=re.compile("Mod Tap"))).to_contain_text("Key assignments")
        expect(page.locator("#undo")).to_be_disabled()

    def test_search_on_touch_and_discard_guard(self):
        page = self.demo(390, 844)
        trigger = page.get_by_role("button", name="Search settings")
        search = page.get_by_role("combobox", name="Search settings")
        trigger.tap()
        search.fill("mod tap")
        page.get_by_role("option", name=re.compile("Mod Tap")).tap()
        page.locator('[data-preview-title="Mod Tap"]').tap()
        expect(page.get_by_role("button", name="Cancel")).to_be_visible()
        trigger.tap()
        search.fill("calibration")
        page.once("dialog", lambda dialog: dialog.dismiss())
        search.press("Enter")
        expect(page.get_by_role("button", name="Cancel")).to_be_visible()
        expect(page.locator("#panelTitle")).to_have_text("Key assignments")
        expect(page.locator("#assignBehaviors")).to_have_attribute("aria-pressed","true")
        self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= innerWidth"))

    def test_saved_distance_preferences_keep_working_without_the_view_menu(self):
        page = self.demo()
        for saved, reading in [("rapid", "press"), ("release", "release"), ("rgb", "actuation")]:
            with self.subTest(saved=saved):
                page.evaluate("v => localStorage.setItem('su66.quickMap', v)", saved)
                page.keyboard.press("Control+k")
                query = page.locator("#settingsQuery")
                query.fill("distance on keys")
                query.press("Enter")
                expect(page.locator("#quickMap")).to_have_value(reading)
                expect(page.locator("#quickMap option")).to_have_text(["Actuation", "Re-press", "Release"])
                page.locator("button[data-space=keyboard]").click()
                expect(page.locator(f"[data-reading={reading}]")).to_have_attribute("aria-pressed", "true")
                expect(page.locator("#rgbCaption")).to_contain_text("Live RGB")
                self.assertEqual(page.evaluate("localStorage.getItem('su66.quickMap')"), saved)

    def test_changing_distances_keeps_live_rgb_and_the_selected_key_in_place(self):
        page = self.demo()
        expect(page.locator("#pauseRgb")).to_be_enabled()
        expect(page.locator("#first")).to_be_in_viewport(ratio=1)
        expect(page.locator("#press")).to_be_in_viewport(ratio=1)
        w = page.locator('.key[data-legend="W"]')
        for width in (1440, 1280, 1220, 961, 768, 390, 320):
            page.set_viewport_size({"width": width, "height": 900})
            start = w.bounding_box()
            for metric in ("press", "release", "actuation"):
                column = page.locator(f"[data-reading={metric}]")
                column.click()
                expect(column).to_have_attribute("aria-pressed", "true")
                expect(page.locator("#mapScale")).to_contain_text(column.inner_text().lower())
                expect(page.locator("#rgbCaption")).to_contain_text("Live RGB")
                expect(page.locator("#pauseRgb")).to_be_enabled()
                expect(page.locator(".key.selected .key-legend")).to_have_text("W")
                expect(page.locator("#undo")).to_be_disabled()
                expect(page.locator("#profile")).to_be_enabled()
                with self.subTest(width=width, metric=metric):
                    self.assertAlmostEqual(w.bounding_box()["x"], start["x"], delta=1)
                    self.assertAlmostEqual(w.bounding_box()["y"], start["y"], delta=1)
                    if width > 650 and metric == "press":
                        line = page.locator("#keyPreview")
                        expect(line).to_contain_text("Actuation")
                        self.assertTrue(line.evaluate("el => el.scrollWidth <= el.clientWidth"))

    def test_overview_shows_rapid_trigger_contact_independently_of_travel_and_rgb(self):
        for width in (1280, 390):
            with self.subTest(width=width):
                page = self.demo(width, 900)
                page.get_by_role("button", name="Pause RGB preview").click()
                w = page.locator('.key[data-legend="W"]')
                status = page.locator("#registeredKeys")
                position = w.bounding_box()
                # Release and re-trigger without coming back above the 0.4 mm actuation point.
                for depth, registered in ((0.29, False), (0.41, True), (2, True), (1.77, False), (1.99, True)):
                    page.locator("#demoPress").fill(str(depth))
                    page.evaluate("scrollTo(0, 0)")
                    expect(page.locator("#travel")).to_have_text(f"{depth:.3f}")
                    expect(w).to_have_class(re.compile(r"\blive-active\b"))
                    if registered:
                        expect(status).to_have_text("Registered · W")
                        expect(page.locator(".live-pressed")).to_have_count(1)
                        expect(page.locator("#rgbCaption")).to_be_hidden()
                    else:
                        expect(status).to_be_hidden()
                        expect(page.locator(".live-pressed")).to_have_count(0)
                        expect(page.locator("#rgbCaption")).to_be_visible()
                    self.assertEqual(w.bounding_box(), position)
                page.locator("#demoPress").fill("0")
                page.evaluate("scrollTo(0, 0)")
                expect(page.locator(".live-active, .live-pressed")).to_have_count(0)
                expect(page.locator("#rgbCaption")).to_contain_text("Preview paused")
                expect(w).to_have_attribute("aria-pressed", "true")
                expect(page.locator("#undo")).to_be_disabled()

    def test_overview_groups_keys_without_changing_them(self):
        page = self.demo()
        rows = page.locator("#tuningGroups tr")
        expect(rows).to_have_count(2)
        expect(page.locator("#rgbCaption")).to_contain_text("Live RGB")
        expect(page.locator(".key[data-different] .key-legend")).to_have_text(["W", "A", "S", "D"])
        expect(page.locator(".key[aria-description]")).to_have_count(66)
        w = page.locator('.key[data-legend="W"]')
        expect(page.locator("#mapTools select")).to_have_count(0)
        expect(page.locator(".key-reading:visible")).to_have_count(66)
        expect(w.locator(".key-reading")).to_have_text("0.4")
        expect(w).to_have_accessible_name("W")
        expect(w).to_have_accessible_description("Actuation 0.4 mm · Re-press 0.15 mm · Release 0.15 mm")
        expect(page.locator('.key[data-legend="E"]')).to_have_accessible_description("Actuation 1.5 mm · Rapid Trigger off")
        expect(rows.first).to_contain_text("W, A, S, D")
        expect(rows.first.locator("td")).to_have_text(["0.4 mm", "0.15 mm", "0.15 mm", "Continuous RT"])
        expect(rows.last).to_contain_text("Other 62 keys")
        expect(rows.last).to_contain_text("Rapid Trigger off")
        page.locator('.key[data-legend="E"]').hover()
        expect(rows.last).to_have_attribute("data-inspected", "")
        rows.first.hover()
        expect(page.locator(".key[data-scope-preview]")).to_have_count(4)
        expect(page.locator(".key.selected")).to_have_count(1)
        rows.first.click()
        expect(page.locator(".key.selected")).to_have_count(4)
        rows.last.get_by_role("button").press("Enter")
        expect(page.locator(".key.selected")).to_have_count(62)
        expect(page.locator("#undo")).to_be_disabled()
        page.locator("#profile").select_option("1")
        expect(rows).to_have_count(1)
        expect(rows.first).to_contain_text("All 66 keys")
        expect(page.locator(".key[data-different]")).to_have_count(0)
        expect(rows.first.locator("td")).to_have_text(["2 mm", "Rapid Trigger off"])
        expect(w).to_have_accessible_description(re.compile("Rapid Trigger off"))

    def test_overview_identifies_the_split_spacebar_when_every_key_uses_rapid_trigger(self):
        page = self.demo(1600, 950)
        page.locator("#selectAll").click()
        page.locator("#mode").select_option("1")
        rows = page.locator("#tuningGroups tr")
        def set_distances(first, press):
            for field, value in [("#first", first), ("#press", press)]:
                page.locator(field).fill(value)
                page.locator(field).press("Enter")

        set_distances("0.25", "0.25")
        expect(rows).to_have_count(1)
        page.locator('[data-legend="Space L"]').click()
        page.locator('[data-legend="Space"]').click(modifiers=["Control"])
        page.locator('[data-legend="Space R"]').click(modifiers=["Control"])
        set_distances("3", "1")
        page.locator('[data-legend="W"]').click()
        expect(rows).to_have_count(2)
        expect(rows.first.get_by_role("button")).to_have_text("Space L, Space, Space R")
        expect(rows.first.locator("td")).to_have_text(["3 mm", "1 mm", "1 mm", "Continuous RT"])
        expect(rows.last.locator("td")).to_have_text(["0.25 mm", "0.25 mm", "0.25 mm", "Continuous RT"])
        expect(page.locator(".key-reading:visible")).to_have_count(66)
        expect(page.locator(".key:not([data-different]) .key-reading")).to_have_text(["0.25"] * 63)
        expect(page.locator(".key[data-different] .key-reading")).to_have_text(["3"] * 3)
        expect(page.locator(".key[data-different] .key-legend")).to_have_text(["Space L", "Space", "Space R"])
        for width in (1600, 1280, 1220, 390, 320):
            page.set_viewport_size({"width": width, "height": 768})
            expect(rows.last).to_be_in_viewport(ratio=1)
            self.assertTrue(page.locator("#tuningOverview").evaluate("el => el.scrollWidth <= el.clientWidth"))
            tools = page.locator(".board-controls")
            top = tools.bounding_box()["y"]
            page.locator("[data-reading=press]").click()
            expect(page.locator(".key[data-different] .key-reading")).to_have_text(["1"] * 3)
            self.assertAlmostEqual(tools.bounding_box()["y"], top, delta=1)
            page.locator("[data-reading=actuation]").click()
        rows.first.click()
        expect(page.locator(".key.selected")).to_have_count(3)
        expect(page.locator("#first")).to_have_value("3")
        expect(page.locator("#press")).to_have_value("1")

    def test_equal_actuation_with_different_release_distances_is_visible_without_hover(self):
        page = self.demo(390, 844)
        page.locator("#splitSensitivity").check()
        page.locator("#release").fill("0.235")
        page.locator("#release").press("Enter")
        w = page.locator(".key[data-legend=W]")
        a = page.locator(".key[data-legend=A]")
        rows = page.locator("#tuningGroups tr")
        expect(rows).to_have_count(3)
        expect(w.locator(".key-reading")).to_have_text("0.4")
        expect(a.locator(".key-reading")).to_have_text("0.4")
        for index, cap in enumerate([w, a]):
            marker = cap.get_attribute("data-different")
            self.assertTrue(marker)
            expect(rows.nth(index)).to_have_attribute("data-different", marker)
        self.assertNotEqual(w.get_attribute("data-different"), a.get_attribute("data-different"))
        expect(rows.first.locator("td")).to_have_text(["0.4 mm", "0.15 mm", "0.235 mm", "Continuous RT"])
        page.locator("[data-reading=release]").tap()
        expect(w.locator(".key-reading")).to_have_text("0.235")
        expect(a.locator(".key-reading")).to_have_text("0.15")
        expect(page.locator(".key[data-legend=E] .key-reading")).to_be_hidden()
        expect(page.locator("#rtOffCount")).to_have_text("RT off on 62 keys")
        expect(page.locator(".key-reading:visible")).to_have_count(4)
        expect(page.locator("#keyPreview")).to_contain_text("W Actuation 0.4 mm · Re-press 0.15 mm · Release 0.235 mm")
        for width in (300, 320, 390, 650, 651, 1220, 1440):
            page.set_viewport_size({"width": width, "height": 900})
            with self.subTest(width=width):
                self.assertTrue(page.locator(".key:has(.key-reading:visible)").evaluate_all("""keys => keys.every(key => {
                    const cap = key.getBoundingClientRect();
                    const range = document.createRange();
                    range.selectNodeContents(key.querySelector(".key-reading"));
                    const text = range.getBoundingClientRect();
                    return text.width > 0 && cap.left <= text.left && text.right <= cap.right;
                })"""))
        page.locator("#matchKeys").click()
        expect(page.locator(".key.selected")).to_have_count(1)
        page.locator("[data-reading=actuation]").click()
        page.locator("#matchKeys").click()
        expect(page.locator(".key.selected")).to_have_count(4)

    def test_phone_overview_keeps_slider_in_place_when_a_group_splits(self):
        page = self.demo(320, 720)
        rows = page.locator("#tuningGroups tr")
        slider = page.locator("#first-slider")
        expect(page.locator("#keyPreview")).to_contain_text("Re-press 0.15 mm · Release 0.15 mm")
        slider.evaluate("el => el.scrollIntoView({block:'center'})")
        start = slider.bounding_box()["y"]
        slider.focus()
        self.assertAlmostEqual(slider.bounding_box()["y"], start, delta=1)
        slider.press("ArrowRight")
        expect(rows).to_have_count(3)
        expect(rows.first).to_contain_text("0.401 mm")
        expect(page.locator('.key[data-legend="W"]')).to_have_accessible_description(re.compile("Actuation 0.401 mm"))
        self.assertAlmostEqual(slider.bounding_box()["y"], start, delta=1)
        expect(page.locator("#undo")).to_be_enabled()
        page.locator("#undo").tap()
        expect(rows).to_have_count(2)
        rows.first.tap()
        expect(page.locator(".key.selected")).to_have_count(4)

    def test_browsing_switches_preserves_calibration_until_a_preset_is_chosen(self):
        page = self.demo(390, 844)
        page.locator("#searchSettings").tap()
        search = page.get_by_role("combobox", name="Search settings")
        search.fill("switches")
        search.press("Enter")
        options = page.locator(".switch-item")
        current = page.locator("#hwSwitch")
        expect(options.first).to_be_visible()
        original = current.input_value()
        options.first.press("ArrowDown")
        expect(options.nth(1)).to_be_focused()
        expect(current).to_have_value(original)
        expect(page.locator(".switch-summary")).to_contain_text("Calibrated")
        self.assertTrue(options.evaluate_all("""items => items.every(el => {
            const sub = el.querySelector('.switch-item-sub');
            return sub.clientHeight >= sub.scrollHeight;
        })"""))
        page.keyboard.press("Enter")
        expect(page.locator(".switch-summary")).to_contain_text("Needs calibration")
        expect(current).not_to_have_value(original)

        page.locator("#searchSettings").tap()
        search.fill("calibration")
        search.press("Enter")
        expect(page.locator("#calibrationStep")).to_have_text("1 key needs calibration")
        expect(page.locator(".needs-calibration")).to_have_attribute("data-legend", "W")
        page.once("dialog", lambda dialog: dialog.accept())
        page.get_by_role("button", name="Start calibration").tap()
        page.locator('.key[data-legend="W"]').tap()
        expect(page.locator(".needs-calibration")).to_have_count(0)
        page.get_by_role("button", name="Finish calibration").tap()
        expect(page.locator("#calibrationStep")).to_have_text("All 66 keys are calibrated")
        page.get_by_role("button", name="Test keys").tap()
        expect(page.locator("#panelTitle")).to_have_text("Input Tester")

    def test_chooser_feedback_survives_automatic_connection_check(self):
        page = self.browser.new_page()
        self.addCleanup(page.close)
        page.add_init_script("""window.browserUSB = {
            supported: true,
            pair: async () => { throw Error("No keyboard selected. Choose your SU66 Max to connect."); },
            request: async () => ({offline:true, error:"Choose your SU66 Max to allow USB access on this computer."})
        }""")
        page.goto(self.url)
        page.get_by_role("button", name="Choose keyboard").click()
        expect(page.locator("#offlineReason")).to_contain_text("No keyboard selected")
        expect(page.locator("#keyboard")).to_contain_text("allow USB access")
        expect(page.locator("#offlineReason")).to_be_visible()
        expect(page.locator("#offlineReason")).to_contain_text("No keyboard selected")
        page.locator("#tryDemo").click()
        page.locator("#exitDemo").click()
        expect(page.locator("#offlineReason")).to_be_hidden()
