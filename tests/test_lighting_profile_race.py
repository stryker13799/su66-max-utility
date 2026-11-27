"""Reproduce onboard Fn profile switches while an HTTP lighting save is in flight."""

import json
import threading
import unittest
from unittest.mock import Mock
from urllib.request import Request, urlopen

from desktop.launcher import Handler, ThreadingHTTPServer
from hardware import ProfileChanged
from profiles import apply_record
from studio import Studio


class LightingProfileRaceTest(unittest.TestCase):
    def test_import_and_rollback_guard_both_led_and_palette_records(self):
        for recovery in (True, False):
            for path, desired, expected in (
                (("lighting", 1, "palette"), [3] * 32, [0] * 32),
                (("led", 1, "0"), "#112233", None),
            ):
                with self.subTest(path=path, recovery=recovery):
                    board = Mock()
                    board.profile.return_value = 0

                    def read(command):
                        self.assertIn(command[1], (1, 3))
                        board.profile.return_value = 1
                        return bytes(64)

                    board.packet.side_effect = read
                    with self.assertRaises(ProfileChanged):
                        apply_record(board, 0, path, desired, expected, 0, recovery)
                    board.handle.write.assert_not_called()

    def test_palette_never_writes_or_refreshes_the_new_slot(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.host = f"127.0.0.1:{server.server_port}"
        server.studio = Studio()
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        board = server.studio._board
        board.handle = object()
        board.effects = {0: 20}
        board.profile = lambda: active
        for trigger, occurrence, expected_writes in (
            ((2, 10, 0), 1, []),  # capability read, two identical palettes
            ((5, 1, 0, 1), 1, []),  # palette baseline
            ((5, 1, 0, 1), 2, [0]),  # palette readback
            ((5, 1, 0, 0), 1, [0]),  # effect read before palette refresh
            ((5, 1, 0, 0), 2, [0, 0]),  # final effect readback
        ):
            with self.subTest(trigger=trigger, occurrence=occurrence):
                writes, palettes = [], [bytearray(32), bytearray(32)]
                active, hits = 0, 0

                def packet(command, echo=None):
                    nonlocal active, hits
                    reply = bytearray(64)
                    if command[1] == 2:
                        writes.append(active)
                        if command[3] == 1:
                            palettes[active][:] = command[4:]
                    elif tuple(command) == (5, 1, 0, 1):
                        reply[4:36] = palettes[active]
                    if tuple(command) == trigger:
                        hits += 1
                        if hits == occurrence:
                            active = 1
                    return bytes(reply)

                board.packet = packet
                payload = {
                    "action": "hw_light_palette",
                    "data": {
                        "session": board.session,
                        "profile": 0,
                        "area": 0,
                        "slot": 1,
                        "original": [0] * 32,
                        "color": "#ffaabb",
                    },
                }
                req = Request(
                    "http://" + server.host + "/api",
                    data=json.dumps(payload).encode(),
                    headers={
                        "Origin": "http://" + server.host,
                        "X-Switchboard": "1",
                        "Content-Type": "application/json",
                    },
                )
                with urlopen(req) as response:
                    reply = json.load(response)
                self.assertEqual(writes, expected_writes)
                self.assertTrue(reply.get("refresh"), reply)
                self.assertEqual(reply.get("activeProfile"), 1)
                self.assertEqual(palettes[1], bytes(32))
