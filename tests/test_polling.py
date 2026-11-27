import struct
import unittest

from polling import keyboard_endpoints


class PollingEndpointsTest(unittest.TestCase):
    def setUp(self):
        # SU66 Max descriptors as returned by the connected hub.
        self.connection = bytearray.fromhex(
            "040000001201000200000040a61c093000010102030101020011000500000001000000"
            "070581030800010000000007058203400001000000000705830340000100000000"
            "07050403400001000000000705860340000100000000"
        )
        self.config = bytes.fromhex(
            "09027400040100a0fa090400000103010100092111010001223e0007058103080001"
            "090401000103000000092110010001229d0007058203400001090402000203000000"
            "092110010001222200070583034000010705040340000109040300010300000009211101"
            "0001223e0007058603400001"
        )

    def test_active_keyboard_pipes_exclude_vendor_and_output(self):
        result = keyboard_endpoints(self.config, self.connection, {0, 1, 3})
        self.assertEqual(
            result["pipes"],
            [
                {"endpoint": 1, "intervalUs": 125},
                {"endpoint": 2, "intervalUs": 125},
                {"endpoint": 6, "intervalUs": 125},
            ],
        )
        self.assertEqual(result["speed"], "High-speed")
        self.connection[23] = 1
        self.assertEqual(
            keyboard_endpoints(self.config, self.connection, set())["pipes"],
            [{"endpoint": 1, "intervalUs": 1000}],
        )

    def test_changed_device_or_closed_pipe_cannot_verify_rate(self):
        struct.pack_into("<I", self.connection, 27, 0)
        with self.assertRaisesRegex(ValueError, "active keyboard"):
            keyboard_endpoints(self.config, self.connection, set())
        self.connection[12] = 0
        with self.assertRaisesRegex(ValueError, "changed"):
            keyboard_endpoints(self.config, self.connection, set())
