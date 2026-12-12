"""Render the production travel meter in Chrome, without a connected keyboard."""

import unittest
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

SOURCE = Path(__file__).resolve().parents[1] / "ui"


class TravelTraceTests(unittest.TestCase):
    def test_trace_breaks_across_paused_sampling(self):
        with sync_playwright() as pw:
            page = pw.chromium.launch(channel="chrome").new_page(
                reduced_motion="reduce"
            )
            html = (SOURCE / "index.html").read_text(encoding="utf-8")
            start = html.index('<section class="panel meter"')
            page.set_content(
                html[start : html.index("</section>", start) + len("</section>")]
            )
            page.add_script_tag(path=SOURCE / "vendor" / "gsap.min.js")
            page.add_script_tag(path=SOURCE / "scripts" / "motion.js")
            curves = page.evaluate("""async () => {
                const ctx = document.getElementById('graph').getContext('2d');
                const draw = ctx.bezierCurveTo;
                let curves = 0;
                ctx.bezierCurveTo = function(...args) {
                    curves++;
                    return draw.apply(this, args);
                };
                for (const [time, depth] of [[0, 0], [17, 100], [1517, 2100], [1534, 2000]])
                    travelMotion.sample({time, depth, max: 3600, threshold: 250, label: 'W'});
                await new Promise(resolve => requestAnimationFrame(resolve));
                return curves;
            }""")
            self.assertEqual(curves, 2)
            page.evaluate("""() => {
                travelMotion.reset();
                const time = performance.now();
                for (const [age, depth] of [[80, 900], [40, 1000], [0, 1200]]) {
                    travelMotion.sample({time:time-age, depth, max:3600, pressed:true, label:"W"});
                }
            }""")
            expect(page.locator("#signal")).to_have_text("Live")
            expect(page.locator("#signal")).to_have_text("No recent sample", timeout=1800)
            expect(page.locator("#travel")).to_have_text("--")
            expect(page.locator("#motionContact")).to_be_empty()
            # The trace is the only saturated color on the graph.
            colored = """() => {
                const graph = document.getElementById("graph");
                const pixels = graph.getContext("2d").getImageData(0,0,graph.width,graph.height).data;
                for (let i = 0; i < pixels.length; i += 4) {
                    const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
                    if (Math.max(r,g,b) - Math.min(r,g,b) > 25) return true;
                }
                return false;
            }"""
            self.assertTrue(page.evaluate(colored))
            page.wait_for_function("() => !(" + colored + ")()", timeout=5000)
            page.evaluate('travelMotion.sample({depth:200, max:3600, label:"W"})')
            expect(page.locator("#signal")).to_have_text("Live")
            expect(page.locator("#travel")).to_have_text("0.200")


if __name__ == "__main__":
    unittest.main()
