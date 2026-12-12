"""Check stale key scans while the independent travel stream stays live."""

import threading
import unittest

from playwright.sync_api import expect, sync_playwright

from desktop.launcher import Handler, ThreadingHTTPServer


class TesterScanTests(unittest.TestCase):
    def test_pressed_keys_expire_and_recover_without_losing_travel(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        scan = {"2-2": [1500, True], "2-3": [12, False]}
        record = "00"*23 + "100e" + "00"*39
        replies = {
            "connect": dict(session=1, profile=0, count=1, minimum=1, firmware="test",
                            keys=[[2,2,26],[2,3,8]], effects={"0":20}, names=["Test"],
                            groups={}, factoryCodes=[], shortcutKeys=[]),
            "read": record,
        }

        def device(route):
            req = route.request.post_data_json
            if req["action"] == "telemetry":
                result = {"depth":1200, "scan":scan if req["data"]["scan"] else None, "frame":None}
            else:
                result = replies[req["action"]]
            route.fulfill(json={"value":result})

        with sync_playwright() as pw:
            page = pw.chromium.launch(channel="chrome").new_page()
            replies.update(hw_quick={"base":[2,1,80,10,1,5],"rate":3,"rates":[3],"dual":True},
                           snapshot={"2-2":record,"2-3":record})
            page.route("**/api", device)
            page.goto("http://" + server.host)
            expect(page.locator("#registeredKeys")).to_have_text("Registered · W")
            scan = None
            expect(page.locator("#registeredKeys")).to_be_hidden(timeout=2000)
            expect(page.locator(".key.live-pressed, .key.live-active")).to_have_count(0)
            expect(page.locator("#rgbCaption")).to_be_visible()
            scan = {"2-2": [1500, True], "2-3": [12, False]}
            expect(page.locator("#registeredKeys")).to_have_text("Registered · W")
            page.locator('[data-tab="tester"]').click()
            status = page.locator("#pressedKeys")
            w = page.locator('.key[data-pos="2-2"]')
            e = page.locator('.key[data-pos="2-3"]')
            expect(status).to_have_text("Pressed · W")
            expect(w).to_have_attribute("title","W · 1.500 mm")
            expect(e).to_have_attribute("title","E · 0.012 mm")
            scan = None
            expect(status).to_have_text("No recent keyboard scan",timeout=2000)
            expect(page.locator(".key.pressed")).to_have_count(0)
            expect(w).to_have_attribute("title","W")
            expect(e).to_have_attribute("title","E")
            expect(page.locator("#signal")).to_have_text("Live")
            scan = {"2-2":[0,False],"2-3":[1900,True]}
            expect(status).to_have_text("Pressed · E")
            expect(page.locator(".key.pressed")).to_have_text("E")
            expect(e).to_have_attribute("title","E · 1.900 mm")
            page.unroute_all(behavior="wait")


if __name__ == "__main__":
    unittest.main()
