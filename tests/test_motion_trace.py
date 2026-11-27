"""Render the production travel meter in Chrome, without a connected keyboard."""

import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

SOURCE = Path(__file__).resolve().parents[1]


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
            page.add_script_tag(path=SOURCE / "motion.js")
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


if __name__ == "__main__":
    unittest.main()
