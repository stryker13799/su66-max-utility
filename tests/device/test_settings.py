"""Run with python -m unittest. These tests never open a USB device."""

import struct
import unittest

from studio import Board, Studio, word


class MemoryBoard(Board):
    def __init__(self):
        super().__init__()
        self.minimum = 1
        self.keys = {(2, 1): 20, (2, 2): 26}
        self.rows = {}
        self.fail_key = None
        for row, col in self.keys:
            record = bytearray(64)
            record[:4] = [4, 1, row, col]
            struct.pack_into("<7H", record, 5, 2000, 2000, 500, 300, 300, 200, 200)
            record[20:27] = bytes.fromhex("01304c100e004c")
            self.rows[row, col] = record

    def profile(self):
        return 3

    def packet(self, command, echo=None):
        group, op, row, col = command[:4]
        assert group == 4
        stored = self.rows[row, col]
        if op == 2:
            stored[4:27] = command[4:27]
            stored[7:9] = stored[5:7]
            if self.fail_key == (row, col):
                self.fail_key = None
                raise OSError("Lost acknowledgement after write")
        return bytes(stored)


class SettingsTests(unittest.TestCase):
    def setUp(self):
        self.board = MemoryBoard()
        self.originals = {f"{r}-{c}": p.hex() for (r, c), p in self.board.rows.items()}
        self.edit = dict(
            profile=3,
            target="tuning",
            originals=self.originals,
            changes={"actuation": 1975},
        )

    def test_actuation_sets_linked_reset_and_preserves_calibration(self):
        self.assertEqual(self.board.save_selection(self.edit), 2)
        for (r, c), record in self.board.rows.items():
            self.assertEqual(word(record, 5), 1975)
            self.assertEqual(word(record, 7), 1975)
            self.assertEqual(record[9:], bytes.fromhex(self.originals[f"{r}-{c}"])[9:])

    def test_lost_ack_restores_all_touched_keys(self):
        self.board.fail_key = (2, 2)
        with self.assertRaisesRegex(ValueError, "restored"):
            self.board.save_selection(self.edit)
        self.assertEqual(
            {f"{r}-{c}": p.hex() for (r, c), p in self.board.rows.items()},
            self.originals,
        )

    def test_other_edit_prevents_group_write(self):
        self.board.rows[2, 2][4] = 1
        with self.assertRaisesRegex(ValueError, "changed"):
            self.board.save_selection(self.edit)
        self.assertEqual(self.board.rows[2, 1].hex(), self.originals["2-1"])
        self.assertEqual(self.board.rows[2, 2][4], 1)

    def test_shortcuts_follow_current_assignments_and_populated_positions(self):
        board = Board()
        board.count = 4
        board.keys = {(2, 1): 20, (2, 2): 26}

        def mapping(command):
            group, operation, layer, row = command
            self.assertEqual((group, operation), (3, 1))
            packet = bytearray(64)
            if (layer, row) == (2, 2):
                struct.pack_into("<3H", packet, 4, 61958, 61960, 61957)
            return packet

        board.packet = mapping
        self.assertEqual(board.shortcut_keys(), [[3, 2, 20, 1], [0, 2, 26, 2]])


class RemapBankTests(unittest.TestCase):
    def setUp(self):
        self.board = Board()
        self.board.keys = {(2, 2): 26}
        self.board.assignments = {4, 26}
        self.board.profile = lambda: 0
        self.bank = 0
        self.mapping = [26, 26]
        self.flip_after_write = False
        self.board.packet = self.packet
        original = self.packet([3, 3, 0, 2, 2]).hex()
        self.edit = dict(
            target="remap",
            system=0,
            profile=0,
            originals={"2-2": original},
            changes={"code": 4},
        )

    def packet(self, command, echo=None):
        p = bytearray(64)
        if list(command[:2]) == [2, 4]:
            p[3] = self.bank
        elif command[0] == 3:
            p[:5] = bytes([3, 3, 0, 2, 2])
            if command[1] == 4:
                self.mapping[self.bank] = word(command, 5)
                if self.flip_after_write:
                    self.bank = 1
            struct.pack_into("<H", p, 5, self.mapping[self.bank])
        return bytes(p)

    def test_changed_bank_with_identical_key_is_rejected(self):
        self.bank = 1
        with self.assertRaisesRegex(ValueError, "keymap changed"):
            self.board.save_selection(self.edit)
        self.assertEqual(self.mapping, [26, 26])

    def test_layer_includes_behaviors_and_rechecks_the_bank_after_reading_them(self):
        studio = Studio()
        studio._board = self.board
        self.board.handle = object()
        data = dict(session=self.board.session, profile=0, layer=0, withSystem=True)
        calls = []

        def packet(command):
            if command[:2] == [6, 1]:
                calls.append(command[2:])
                if len(calls) == 2:
                    self.bank = 1
                return bytes([*command, 3])
            return self.packet(command)

        self.board.packet = packet
        plain = studio.request("layer", data)["value"]
        self.assertEqual(calls, [])
        data["withBindings"] = True
        annotated = studio.request("layer", data)["value"]
        self.assertEqual(annotated["mapping"], plain["mapping"])
        self.assertEqual(annotated["bindings"], {"2-2": 3})
        self.assertEqual(calls, [[2, 2]])
        self.assertIn("keymap changed", studio.request("layer", data)["error"])

    def test_save_verifies_original_bank(self):
        self.assertEqual(self.board.save_selection(self.edit), 1)
        self.assertEqual(self.mapping, [4, 26])

    def test_profile_import_rechecks_bank_after_mapping_baseline(self):
        from profiles import ProfileConflict, apply_record

        def switch_after_read(command, echo=None):
            reply = self.packet(command, echo)
            if list(command[:2]) == [3, 3]:
                self.bank = 1
            return reply

        self.board.packet = switch_after_read
        with self.assertRaises(ProfileConflict):
            apply_record(self.board, 0, ("mapping", 0, "2-2"), 4, 26, 0, system=0)
        self.assertEqual(self.mapping, [26, 26])

    def test_recovery_does_not_write_to_new_bank(self):
        self.flip_after_write = True
        with self.assertRaisesRegex(ValueError, "Recovery needs attention"):
            self.board.save_selection(self.edit)
        self.assertEqual(self.mapping, [4, 26])
