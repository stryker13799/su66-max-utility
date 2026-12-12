"""Exercise preview and recording through the same controls as the web and Windows editors."""

import threading
import unittest

from playwright.sync_api import expect, sync_playwright

from desktop.launcher import Handler, ThreadingHTTPServer


class PresetComparisonTests(unittest.TestCase):
    def test_preview_and_capture_without_writes_or_scroll_jumps(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome")
            page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True)
            page.route("**/api", lambda route: route.fulfill(json={"offline": True, "error": "No keyboard"}))
            page.goto("http://" + server.host)
            page.get_by_role("button", name="Try a demo keyboard").tap()
            trigger = page.get_by_role("button", name="Compare presets")
            expect(trigger).to_be_in_viewport()
            page.evaluate("""() => {
                const request = su66Demo.request;
                window.demoCalls = [];
                su66Demo.request = (action, data) => {
                    demoCalls.push(action);
                    return request(action, data);
                };
            }""")
            before = page.evaluate("scrollY")
            trigger.tap()
            dialog = page.get_by_role("dialog", name="Compare presets")
            expect(dialog).to_be_visible()
            slider = dialog.get_by_role("slider", name="Press depth")
            summary = page.locator("#compareSummary")
            expect(summary).to_have_text("2 of 4 presets register at 1.00 mm")
            current = dialog.get_by_role("listitem").filter(has_text="Current · W")
            expect(current).to_contain_text("0.40 mm")
            expect(current).to_contain_text("Registers")
            deep = dialog.get_by_role("listitem").filter(has_text="Deep")
            expect(deep).to_contain_text("1.00 mm short")
            slider.press("Home")
            expect(summary).to_have_text("0 of 4 presets register at 0.00 mm")
            expect(current).to_contain_text("0.40 mm short")
            slider.press("End")
            expect(summary).to_have_text("4 of 4 presets register at 3.55 mm")
            expect(deep).to_contain_text("Registers")
            page.keyboard.press("Escape")
            expect(trigger).to_be_focused()
            self.assertEqual(page.evaluate("scrollY"), before)

            trigger.tap()
            dialog.get_by_role("button", name="Record a press").tap()
            status = page.locator("#strokeStatus")
            expect(status).to_have_text("Press and release W once.")
            dialog.get_by_role("button", name="Play a demo press").tap()
            expect(status).to_have_text("Demo press · W · 1.50 mm peak")
            expect(summary).to_have_text("3 of 4 presets register at 1.50 mm")
            expect(deep).to_contain_text("0.50 mm short")
            dialog.get_by_text("View recorded travel").click()
            expect(page.locator("#strokePlot")).to_be_visible()
            replay_position = dialog.get_by_role("slider", name="Replay position")
            play = dialog.get_by_role("button", name="Play recording")
            expect(play).to_be_enabled()
            expect(replay_position).to_have_value("0")
            plot = page.locator("#strokePlot")
            plot.tap(position={"x": int(plot.bounding_box()["width"] * .4), "y": 35})
            expect(page.locator("#strokeReplayValue")).to_contain_text("1.50 mm")
            expect(summary).to_have_text("3 of 4 preset thresholds met · 1.50 mm")
            replay_position.press("Home")
            play.tap()
            pause = dialog.get_by_role("button", name="Pause recording")
            expect(pause).to_be_visible()
            page.wait_for_function("() => document.querySelector('#strokeSeek').valueAsNumber > 0")
            pause.tap()
            expect(play).to_be_visible()
            replay_position.press("Home")
            expect(page.locator("#strokeCursor")).to_be_visible()
            expect(replay_position).to_have_attribute("aria-valuetext", "0 ms · 0.00 mm")
            expect(summary).to_have_text("0 of 4 preset thresholds met · 0.00 mm")
            replay_position.press("End")
            expect(replay_position).to_have_value(replay_position.get_attribute("max"))
            play.tap()
            expect(play).to_be_visible()
            expect(replay_position).to_have_value(replay_position.get_attribute("max"))
            dialog.get_by_text("View recorded travel").click()
            expect(summary).to_have_text("3 of 4 presets register at 1.50 mm")
            dialog.get_by_role("button", name="Record again").tap()
            expect(status).to_have_text("Press and release W once.")
            page.keyboard.down("KeyW")
            expect(status).to_contain_text("Recording W")
            page.evaluate("""() => {
                const end = performance.now() + 250;
                while (performance.now() < end) {}
            }""")
            page.keyboard.up("KeyW")
            expect(status).to_contain_text("Recording interrupted")
            expect(dialog.get_by_text("Awaiting press")).to_have_count(5)
            dialog.get_by_role("button", name="Try a depth").tap()
            expect(slider).to_be_visible()
            dialog.get_by_role("button", name="Close comparison").tap()
            expect(page.locator("#undo")).to_be_disabled()
            calls = page.evaluate("Array.from(new Set(demoCalls))")
            self.assertTrue(set(calls) <= {"telemetry"}, calls)

            page.select_option("#chooseKey", label="E")
            trigger.click()
            fixed = dialog.get_by_role("listitem").filter(has_text="Current · E")
            expect(fixed).to_contain_text("1.50 mm")
            expect(fixed).to_contain_text("0.50 mm short")
            dialog.get_by_role("button", name="Close comparison").click()

            page.select_option("#chooseKey", label="W")
            first_actuation = page.locator("#first")
            first_actuation.fill("")
            trigger.click()
            expect(first_actuation).to_be_focused()
            expect(dialog).to_be_hidden()
            first_actuation.fill("0.6")
            trigger.click()
            expect(current).to_contain_text("0.60 mm")
            page.keyboard.press("Escape")
            expect(trigger).to_be_focused()

            for physical_key in ["Enter", "Space"]:
                page.select_option("#chooseKey", label=physical_key)
                trigger.click()
                dialog.get_by_role("button", name="Record a press").click()
                expect(status).to_contain_text("Press and release")
                expect(status).to_be_focused()
                page.keyboard.down(physical_key)
                expect(status).to_contain_text("Recording")
                page.keyboard.up(physical_key)
                expect(status).to_contain_text("peak")
                expect(dialog).to_be_visible()
                dialog.get_by_role("button", name="Close comparison").click()
            browser.close()
