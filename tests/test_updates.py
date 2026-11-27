"""Exercise the update page against current, replaced and unavailable releases."""

import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

from desktop import launcher

ROOT = Path(__file__).resolve().parents[1]


class UpdateTests(unittest.TestCase):
    def test_existing_launcher_owns_its_port_across_builds(self):
        class ExistingLauncher(BaseHTTPRequestHandler):
            def do_GET(self):
                data = {
                    "/identity": b"SU66 Max Utility",
                    "/running-build": self.server.build,
                }.get(self.path)
                self.send_response(200 if data else 404)
                self.end_headers()
                self.wfile.write(data or b"")

            def log_message(self, *args):
                pass

        # Another app held the preferred port when the first launcher started.
        while True:
            peer = launcher.UtilityServer(("127.0.0.1", 0), ExistingLauncher)
            preferred_port = peer.server_port - 1
            try:
                with launcher.UtilityServer(
                    ("127.0.0.1", preferred_port), ExistingLauncher
                ):
                    break
            except OSError:
                peer.server_close()
        self.addCleanup(peer.server_close)
        threading.Thread(target=peer.serve_forever, daemon=True).start()
        self.addCleanup(peer.shutdown)
        for build in [None, b"000000000000", launcher.RUNNING_BUILD.encode()]:
            with self.subTest(build=build):
                peer.build = build
                with (
                    patch.object(
                        sys, "argv", ["launcher", "--port", str(preferred_port)]
                    ),
                    patch.object(launcher.webbrowser, "open") as open_tab,
                    patch.object(launcher, "show_notice") as notice,
                    patch.object(
                        launcher,
                        "Studio",
                        side_effect=AssertionError("Second device owner"),
                    ),
                ):
                    launcher.main()
                    if build == launcher.RUNNING_BUILD.encode():
                        open_tab.assert_called_once_with(
                            f"http://127.0.0.1:{peer.server_port}/"
                        )
                        notice.assert_not_called()
                    else:
                        open_tab.assert_not_called()
                        notice.assert_called_once()

    def test_bind_collisions_stay_within_the_launcher_ports(self):
        for raced in [False, True]:
            with (
                self.subTest(raced=raced),
                patch.object(sys, "argv", ["launcher", "--port", "37666"]),
                patch.object(
                    launcher, "reuse_launcher", side_effect=[False] * 4 + [raced] * 4
                ),
                patch.object(launcher, "UtilityServer", side_effect=OSError()) as bind,
                patch.object(launcher, "show_notice") as notice,
            ):
                launcher.main()
                ports = [call.args[0][1] for call in bind.call_args_list]
                self.assertEqual(
                    ports, [37666] if raced else [37666, 37667, 37668, 37669]
                )
                self.assertEqual(notice.call_count, 0 if raced else 1)

    def test_release_checks_and_reload_guard(self):
        build = "0123456789ab"
        release = {"product": "su66-max-utility", "edition": "web", "build": build}
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome")
            page = browser.new_page()
            page.route(
                "https://su66.test/",
                lambda r: r.fulfill(
                    content_type="text/html",
                    body=f'<meta name="su66-build" content="{build}"><main></main>',
                ),
            )
            page.route("**/release.json", lambda r: r.fulfill(json=release))
            page.goto("https://su66.test/")
            page.add_script_tag(path=ROOT / "ui" / "scripts" / "hardware.js")
            page.add_script_tag(path=ROOT / "ui" / "scripts" / "updates.js")
            page.evaluate("""() => {
                window.board = {firmware: '0.1.3.0'};
                window.browserUSB = {};
                window.busy = window.saving = false;
                window.changed = () => true;
                renderUpdates(document.querySelector('main'));
            }""")
            expect(page.get_by_text("Installed version 0.1.3.0")).to_be_visible()
            check = page.get_by_role("button", name="Check for app updates")
            status = page.get_by_role("status")
            reload = page.get_by_role("button", name="Load available build")
            check.click()
            expect(status).to_have_text("You're using the current build on this site.")
            release["build"] = "abcdef012345"
            check.click()
            expect(reload).to_be_visible()
            reload.click()
            expect(status).to_contain_text("Finish saving")
            release["edition"] = "desktop"
            check.click()
            expect(status).to_contain_text("Couldn't reach")
            expect(reload).to_be_hidden()
            page.evaluate("""() => {
                window.browserUSB = null;
                const main = document.querySelector('main');
                main.replaceChildren();
                renderUpdates(main);
            }""")
            page.get_by_role("button", name="Check installed copy").click()
            expect(status).to_contain_text("installed copy has changed")
            expect(reload).to_be_hidden()
            browser.close()
