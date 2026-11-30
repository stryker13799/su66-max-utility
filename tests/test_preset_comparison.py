"""Exercise preset comparison through the editor and its normal telemetry path."""

import threading
import unittest

from playwright.sync_api import expect, sync_playwright

from desktop.launcher import Handler, ThreadingHTTPServer


class PresetComparisonTests(unittest.TestCase):
    def test_same_stroke_can_be_compared_without_writes(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        with sync_playwright() as pw:
            page = pw.chromium.launch(channel="chrome").new_page(viewport={"width": 390, "height": 844})
            page.route("**/api", lambda route: route.fulfill(json={"offline": True, "error": "No keyboard"}))
            page.goto("http://" + server.host)
            page.get_by_role("button", name="Try a demo keyboard").click()
            page.evaluate("""() => {
                const request = su66Demo.request;
                window.demoCalls = [];
                su66Demo.request = (action, data) => {
                    demoCalls.push(action);
                    return request(action, data);
                };
            }""")
            page.get_by_role("button", name="Compare before applying").click()
            status = page.locator("#strokeStatus")
            expect(status).to_contain_text("Press and release W")
            # Drive the same range control used by a finger or the arrow keys.
            slider = page.locator("#demoPress")
            # The sticky toolbar must leave the drag target clear when Compare opens.
            page.wait_for_function("""() => {
                const el = document.getElementById('demoPress'), r = el.getBoundingClientRect();
                return document.elementFromPoint(r.x + r.width / 2, r.top + 3) === el;
            }""", timeout=2000)
            slider.focus()
            expect(page.locator("#travel")).to_have_text("0.000")
            def move(mm):
                slider.evaluate("""(el, depth) => {
                    el.value = depth;
                    el.dispatchEvent(new Event('input', {bubbles:true}));
                }""", mm)
                expect(page.locator("#travel")).to_have_text(f"{mm:.3f}")

            move(1.3)
            expect(status).to_have_text("Recording W · release to compare")
            move(0)
            expect(status).to_have_text("Demo stroke · W · 1.30 mm peak")
            expect(page.locator("#strokeResultA")).to_have_text("Reached 0.40 mm")
            expect(page.locator("#strokeResultB")).to_have_text("0.70 mm short of 2.00 mm")
            page.get_by_label("Second comparison preset").select_option("balanced")
            expect(page.locator("#strokeResultB")).to_have_text("Reached 1.20 mm")
            expect(status).to_contain_text("1.30 mm peak")
            page.get_by_role("button", name="Record another press").click()
            move(2.4)
            move(0)
            expect(status).to_contain_text("2.40 mm peak")
            self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), 390)
            expect(page.locator("#undo")).to_be_disabled()
            calls = page.evaluate("Array.from(new Set(demoCalls))")
            self.assertTrue(set(calls) <= {"telemetry"}, calls)

            page.locator("#strokeAgain").click()
            move(1)
            page.evaluate("""() => {
                const end = performance.now() + 250;
                while (performance.now() < end) {}
            }""")
            expect(status).to_contain_text("Recording interrupted")
            expect(page.locator("#strokeResults")).to_be_hidden()
            move(0)
            page.select_option("#profile", "1")
            expect(page.locator("#strokeCompare")).not_to_have_attribute("open", "")
            for physical_key, key_code in [("Enter", "Enter"), ("Space", "Space")]:
                page.select_option("#chooseKey", label=physical_key)
                page.get_by_role("button", name="Compare before applying").click()
                expect(status).to_contain_text("Press and release")
                expect(status).to_be_focused()
                scroll = page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => resolve(scrollY)))")
                page.keyboard.down(key_code)
                expect(status).to_contain_text("Recording")
                page.keyboard.up(key_code)
                expect(status).to_contain_text("peak")
                expect(page.locator("#strokeCompare")).to_have_attribute("open", "")
                self.assertEqual(page.evaluate("scrollY"), scroll)
