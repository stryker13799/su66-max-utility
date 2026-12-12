import struct
import unittest
from unittest.mock import Mock

import hardware
from profiles import apply_record, switch_consent


class SwitchRestoreTests(unittest.TestCase):
    def setUp(self):
        self.raw = bytearray(64)
        self.raw[:4] = bytes([4, 1, 2, 2])
        self.raw[19:27] = bytes.fromhex("01013010000e004c")
        self.previous = ([0] * 8, self.raw[21:27].hex())
        self.target = ([0] * 8, "2010000e004c")

    def packet(self, command, echo=None):
        if command[1] == 2:
            self.raw[4:27] = command[4:27]
        return bytes(self.raw)

    def test_verified_preset_restore_marks_only_changed_switch_for_calibration(self):
        apply_record(self, 0, ("key", "2-2"), self.target, self.previous, 0)
        self.assertEqual(self.raw[19:21], b"\x01\x00")
        self.assertEqual(self.raw[21:27].hex(), self.target[1])

    def test_tuning_only_restore_preserves_calibration(self):
        desired = ([0, 1000, 1000, 500, 250, 250, 0, 0], self.previous[1])
        apply_record(self, 0, ("key", "2-2"), desired, self.previous, 0)
        self.assertEqual(self.raw[20], 1)
        self.assertEqual(list(struct.unpack_from("<B7H", self.raw, 4)), desired[0])

    def test_calibration_overview_reads_only_saved_flags_when_idle(self):
        board = Mock(session=9, keys={(2, 2): 26, (2, 3): 8})
        board._calibration_session = None
        board.packet.side_effect = [bytes(self.raw), bytes(64)]
        info = hardware.dispatch(board, "hw_calibration_info", {})
        self.assertEqual(info, {"calibrating": False, "uncalibrated": ["2-3"]})
        self.assertEqual([call.args[0] for call in board.packet.call_args_list], [[4, 1, 2, 2], [4, 1, 2, 3]])
        board._calibration_session = board.session
        self.assertEqual(hardware.dispatch(board, "hw_calibration_info", {}), {"calibrating": True})

    def test_consent_covers_exact_positions_and_presets(self):
        before = {"switches": {"2-2": self.previous[1]}}
        incoming = {"switches": {"2-2": self.target[1]}}
        prompt = switch_consent({}, before, incoming)
        self.assertEqual(prompt["confirmSwitches"], incoming["switches"])
        self.assertTrue(
            switch_consent(
                {"confirmedSwitches": {"2-3": self.target[1]}}, before, incoming
            )
        )
        self.assertIsNone(
            switch_consent(
                {"confirmedSwitches": incoming["switches"]}, before, incoming
            )
        )

    def test_shorter_preset_is_rejected_before_writing(self):
        self.key = lambda _: (2, 2)
        self.raw[21:27] = bytes.fromhex("d010690f983a")
        struct.pack_into("<7H", self.raw, 5, 3600, 3600, 1000, 250, 250, 0, 0)
        before = bytes(self.raw)
        with self.assertRaisesRegex(ValueError, "3.13 mm"):
            hardware.dispatch(self, "hw_switch", {"original": before[21:27].hex(), "preset": "70103a0cb45f"})
        self.assertEqual(bytes(self.raw), before)
