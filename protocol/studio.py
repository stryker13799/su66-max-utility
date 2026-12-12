import struct
import sys
import threading
import time
import hid
from hardware import ProfileChanged, guard_profile
from keycodes import GROUPS, is_assignment


def number(value, low, high):
    if type(value) is not int or not low <= value <= high:
        raise ValueError(f"Enter a whole value between {low} and {high}.")
    return value


def word(packet, offset):
    return struct.unpack_from("<H", packet, offset)[0]


class StaleSetting(ValueError):
    pass


class Board:
    """SparkLink v2 on the SU66 Max vendor collection, report 0."""

    def __init__(self):
        self.handle = None
        self.session = 0
        self.keys = {}
        self.effects = {}
        self.assignments = set()
        self.observed_switches = set()

    def close(self):
        if self.handle:
            if getattr(self, "_calibration_session", None) == self.session:
                from hardware import finish_calibration

                finish_calibration(self)
            self.handle.close()
        self.handle = None
        self.keys.clear()
        self.observed_switches.clear()

    def packet(self, command, echo=None):
        header = bytes(command)
        prefix = header[:echo]
        # Windows fans reports out to open handles, including replies to other readers.
        self.handle.set_nonblocking(True)
        try:
            for _ in range(128):
                if not self.handle.read(64):
                    break
        finally:
            self.handle.set_nonblocking(False)
        self.handle.write(b"\0" + header.ljust(64, b"\0"))
        deadline = time.monotonic() + 0.85
        while time.monotonic() < deadline:
            result = bytes(
                self.handle.read(64, max(1, int((deadline - time.monotonic()) * 1000)))
            )
            if len(result) == 64 and result.startswith(prefix):
                return result
        raise OSError(
            "The keyboard stopped answering. Close other keyboard utilities and reconnect the USB cable."
        )

    def connect(self):
        if self.handle is None:
            devices = [
                d
                for d in hid.enumerate(0x1CA6, 0x3009)
                if d["usage_page"] == 0xFFB0
                and d["usage"] == 1
                and d["product_string"].strip().lower() == "su66 max"
            ]
            if not devices:
                raise OSError(
                    "Waiting for the SU66 Max. Connect it with a USB data cable."
                )
            if len(devices) > 1:
                raise OSError("Connect one SU66 Max at a time.")
            self.handle = hid.device()
            self.handle.open_path(devices[0]["path"])
            self.session += 1
        info = self.packet([1, 2])
        if info[4:8] != bytes.fromhex("00300009") or self.packet([1, 1])[2] != 1:
            raise OSError("This board revision uses a different protocol.")
        self.count = number(self.packet([2, 3, 0])[3], 1, 16)
        self.minimum = number(self.packet([2, 12, 0])[3], 1, 250)
        self.keys = {}
        for row in range(1, 6):
            layout = self.packet([3, 6, 0, row])
            for col, code in enumerate(struct.unpack_from("<21H", layout, 4)):
                if code:
                    self.keys[row, col] = code
        zones = self.packet([2, 8, 0])
        self.effects = {
            zones[4 + i * 4]: zones[5 + i * 4] for i in range(min(zones[3], 6))
        }
        self.assignments = set(self.keys.values())
        for row in range(1, 6):
            self.assignments.update(
                struct.unpack_from("<21H", self.packet([3, 6, 1, row]), 4)
            )
        features = self.packet([1, 3])
        return dict(
            session=self.session,
            firmware=".".join(map(str, info[8:12])),
            profile=self.profile(),
            count=self.count,
            minimum=self.minimum,
            keys=[[r, c, code] for (r, c), code in self.keys.items()],
            effects=self.effects,
            factoryCodes=sorted(self.assignments),
            shortcutKeys=self.shortcut_keys(),
            names=self.names(),
            groups=GROUPS,
            gamepad=bool(features[5] & 32),
        )

    def names(self):
        return [
            self.packet([2, 3, 3, i])[4:36]
            .split(b"\0")[0]
            .decode("utf-8", "replace")
            .strip()
            for i in range(self.count)
        ]

    def profile(self):
        return self.packet([2, 3, 1])[3]

    def shortcut_keys(self):
        result = []
        for layer in range(4):
            for row in range(1, 6):
                mapping = self.packet([3, 1, layer, row])
                for (r, col), physical in self.keys.items():
                    if r == row:
                        slot = word(mapping, 4 + col * 2) - 61957
                        if 0 <= slot < min(self.count, 4):
                            result.append([slot, layer, physical, col])
        return result

    def key(self, data):
        pos = (number(data["row"], 1, 5), number(data["col"], 0, 20))
        if pos not in self.keys:
            raise ValueError("Select a populated key.")
        return pos

    def depth(self, data):
        row, col = self.key(data)
        return word(self.packet([4, 3, 1, row]), 4 + 2 * col)

    def input_scan(self):
        rows = sorted({r for r, c in self.keys})
        reports = {
            r: (self.packet([4, 3, 1, r]), self.packet([4, 3, 3, r])) for r in rows
        }
        return {
            f"{r}-{c}": [
                word(reports[r][0], 4 + 2 * c),
                bool(word(reports[r][1], 4 + 2 * c)),
            ]
            for r, c in self.keys
        }

    def read_target(self, target, data):
        if target == "lighting":
            area = number(data["area"], 0, 5)
            if area not in self.effects:
                raise ValueError("Select a lighting zone on this keyboard.")
            return self.packet([5, 1, area, 0])
        row, col = self.key(data)
        if target == "tuning":
            return self.packet([4, 1, row, col])
        if target == "remap":
            return self.packet([3, 3, number(data.get("layer", 0), 0, 3), row, col])
        raise ValueError("Unknown setting.")

    def guard_remap_bank(self, data):
        if data["target"] == "remap" and self.packet([2, 4, 1])[3] != data.get(
            "system"
        ):
            raise StaleSetting(
                "The Windows/macOS keymap changed. Reload settings before remapping."
            )

    def save(self, data):
        target = data["target"]
        self.guard_remap_bank(data)
        current = self.read_target(target, data)
        if target == "lighting":
            guard_profile(self, data["profile"])
        if current.hex() != data["original"]:
            raise StaleSetting(
                "This setting changed on the keyboard. Reload it before applying."
            )
        desired = bytearray(current)
        changes = data["changes"]
        if target == "tuning":
            travel = word(current, 23)
            offsets = {
                "actuation": 5,
                "reset": 7,
                "first": 9,
                "press": 11,
                "release": 13,
                "top": 15,
                "bottom": 17,
            }
            if current[4] not in (0, 1, 2):
                raise ValueError("This key uses an unsupported trigger mode.")
            for field, value in changes.items():
                if field == "mode":
                    desired[4] = number(value, 0, 2)
                else:
                    floor = 0 if field in ("top", "bottom") else self.minimum
                    struct.pack_into(
                        "<H", desired, offsets[field], number(value, floor, travel)
                    )
            if "actuation" in changes:
                # This SU66 firmware mirrors the fixed reset depth on every actuation write.
                desired[7:9] = desired[5:7]
            if ("top" in changes or "bottom" in changes) and word(desired, 15) + word(
                desired, 17
            ) >= travel:
                raise ValueError(
                    "The two dead zones must leave some usable switch travel."
                )
            desired[1] = 2
            echo, end = 4, 27
        elif target == "lighting":
            for field, value in changes.items():
                offset, limit = {
                    "effect": (5, self.effects[data["area"]] - 1),
                    "brightness": (6, 100),
                    "speed": (7, 100),
                }[field]
                desired[offset] = number(value, 0, limit)
            desired[1] = 2
            echo, end = 4, 10
        else:
            row, col = self.key(data)
            if self.packet([6, 1, row, col])[4]:
                raise ValueError(
                    "Remove this key's advanced binding before changing its mapping."
                )
            code = changes["code"]
            code = number(code, 0, 65535)
            if not is_assignment(code, self.assignments):
                raise ValueError("Choose a supported assignment.")
            struct.pack_into("<H", desired, 5, code)
            desired[1] = 4
            echo, end = 5, 7
        if current[echo:end] != desired[echo:end]:
            self.guard_remap_bank(data)
            if target in ("lighting", "remap"):
                guard_profile(self, data["profile"])
            self.packet(desired[:end], echo)
        actual = self.read_target(target, data)
        if target == "lighting":
            guard_profile(self, data["profile"])
        if target == "remap" and self.packet([2, 4, 1])[3] != data.get("system"):
            raise ValueError(
                "The Windows/macOS keymap changed during the write. Check the original keymap."
            )
        if actual[echo:end] != desired[echo:end] or (
            target != "lighting" and self.profile() != data["profile"]
        ):
            raise ValueError(
                "Readback differs from the requested setting. Reload to see what the board kept."
            )
        return actual.hex()

    def save_selection(self, data):
        target = data["target"]
        if target not in ("tuning", "remap"):
            raise ValueError("Choose a key setting.")
        selected = data["originals"]
        self.guard_remap_bank(data)
        if not isinstance(selected, dict) or not 1 <= len(selected) <= len(self.keys):
            raise ValueError("Select keys first.")
        codes = data.get("codes")
        if codes is not None and (
            target != "remap" or not isinstance(codes, dict) or codes.keys() != selected.keys()
            or any(not is_assignment(code, self.assignments) for code in codes.values())
        ):
            raise ValueError("Choose valid key assignments for each selected key.")
        before = {}
        for address, expected in selected.items():
            row, col = map(int, address.split("-"))
            item = dict(data, row=row, col=col)
            current = self.read_target(target, item)
            if current.hex() != expected:
                raise ValueError(
                    "A selected key changed on the keyboard. Reload the selection."
                )
            if codes is not None and self.packet([6, 1, row, col])[4]:
                raise ValueError("Remove the key's advanced binding before changing its shortcut.")
            before[row, col] = current
        attempted = []
        verified = {}
        try:
            for (row, col), raw in before.items():
                if self.profile() != data["profile"]:
                    raise ValueError("The onboard profile changed.")
                attempted.append((row, col))
                try:
                    address = f"{row}-{col}"
                    changes = {"code": codes[address]} if codes is not None else data["changes"]
                    verified[address] = self.save(dict(data, row=row, col=col, original=raw.hex(), changes=changes))
                except StaleSetting:
                    attempted.pop()
                    raise
        except (ValueError, OSError) as failure:
            try:
                for row, col in reversed(attempted):
                    guard_profile(self, data["profile"])
                    raw = before[row, col]
                    item = dict(data, row=row, col=col)
                    self.guard_remap_bank(data)
                    current = self.read_target(target, item)
                    if current == raw:
                        guard_profile(self, data["profile"])
                        continue
                    if codes is not None and word(current, 5) != codes[f"{row}-{col}"]:
                        raise ValueError("The key changed again. Inspect both shortcut assignments.")
                    length, header, op = (27, 4, 2) if target == "tuning" else (7, 5, 4)
                    restore = bytearray(raw[:length])
                    restore[1] = op
                    self.guard_remap_bank(data)
                    guard_profile(self, data["profile"])
                    self.packet(restore, header)
                    if self.read_target(target, item)[:length] != raw[:length]:
                        raise ValueError("Restoration readback differed.")
                    self.guard_remap_bank(data)
                    guard_profile(self, data["profile"])
            except (ValueError, OSError) as recovery:
                raise ValueError(
                    f"{failure} Recovery needs attention on {len(attempted)} attempted keys. {recovery}"
                ) from failure
            raise ValueError(f"{failure} Original key settings restored.") from failure
        return verified if data.get("returnVerified") else len(before)


class Studio:
    def __init__(self):
        self._board = Board()
        self._lock = threading.Lock()

    def request(self, action, data):
        with self._lock:
            board = self._board
            try:
                if action == "connect":
                    return {"value": board.connect()}
                if board.handle is None or board.session != data["session"]:
                    return {
                        "refresh": True,
                        "error": "The keyboard connection changed.",
                    }
                guard_profile(board, data["profile"])
                if action == "read":
                    value = board.read_target(data["target"], data).hex()
                elif action == "polling_check":
                    from hardware import global_value

                    value = {"rate": global_value(board, "rate"), "endpoint": None}
                    if sys.platform == "win32":
                        from polling import inspect_endpoint

                        value["endpoint"] = inspect_endpoint()
                elif action.startswith(("advanced_", "macro_")):
                    from advanced import dispatch

                    value = dispatch(board, action, data)
                elif action.startswith("hw_"):
                    from hardware import dispatch

                    value = dispatch(board, action, data)
                elif action in ("profile_export", "profile_import"):
                    from profiles import dispatch

                    value = dispatch(board, action, data)
                elif action.startswith("vendor_"):
                    from vendor_profiles import dispatch

                    value = dispatch(board, action, data)
                elif action == "shortcuts":
                    value = board.shortcut_keys()
                elif action == "layer":
                    layer = number(data["layer"], 0, 3)
                    system = board.packet([2, 4, 1])[3]
                    value = {}
                    for row in range(1, 6):
                        current = board.packet([3, 1, layer, row])
                        factory = board.packet([3, 6, (system << 4) | layer, row])
                        for r, c in board.keys:
                            if r == row:
                                value[f"{r}-{c}"] = [
                                    word(current, 4 + c * 2),
                                    word(factory, 4 + c * 2),
                                ]
                    if data.get("withSystem"):
                        value = {"system": system, "mapping": value}
                        if data.get("withBindings"):
                            value["bindings"] = {
                                f"{r}-{c}": board.packet([6, 1, r, c])[4]
                                for r, c in board.keys
                            }
                            guard_profile(board, data["profile"])
                        board.guard_remap_bank(
                            dict(data, target="remap", system=system)
                        )
                elif action == "rename":
                    name = data["name"].strip()
                    if (
                        "originalName" in data
                        and board.names()[data["profile"]] != data["originalName"]
                    ):
                        raise StaleSetting(
                            "The profile name changed on the keyboard. Reload before renaming."
                        )
                    encoded = name.encode("utf-8")
                    if not 1 <= len(encoded) <= 32 or any(ord(ch) < 32 for ch in name):
                        raise ValueError("Use a name of 1 to 32 UTF-8 bytes.")
                    board.packet([2, 3, 4, data["profile"], *encoded], 4)
                    value = board.names()
                    if value[data["profile"]] != name:
                        raise ValueError(
                            "The keyboard did not confirm the profile name."
                        )
                elif action == "snapshot":
                    if data["target"] == "remap" and "system" in data:
                        board.guard_remap_bank(data)
                    targets = data["positions"]
                    if not isinstance(targets, list) or len(targets) > len(board.keys):
                        raise ValueError("Invalid key selection.")
                    value = {
                        f"{r}-{c}": board.read_target(
                            data["target"], dict(data, row=r, col=c)
                        ).hex()
                        for r, c in targets
                    }
                    if data["target"] == "remap" and data.get("withBindings"):
                        bindings = {}
                        for r, c in targets:
                            mode = board.packet([6, 1, r, c])[4]
                            if mode:
                                bindings[f"{r}-{c}"] = mode
                        value = {"records": value, "bindings": bindings}
                    guard_profile(board, data["profile"])
                    if data["target"] == "remap" and "system" in data:
                        board.guard_remap_bank(data)
                elif action == "sample":
                    value = board.depth(data)
                elif action == "tester":
                    value = board.input_scan()
                elif action == "telemetry":
                    value = {"depth": None, "scan": None}
                    if data.get("scan"):
                        row, col = board.key(data)
                        scan = board.input_scan()
                        value.update(depth=scan[f"{row}-{col}"][0], scan=scan)
                    elif data.get("travel", True):
                        value["depth"] = board.depth(data)
                    if data.get("frameZone") is not None:
                        from hardware import frame

                        zone = number(data["frameZone"], 0, 1)
                        if zone not in board.effects:
                            raise ValueError("Unknown lighting zone.")
                        value["frame"] = frame(board, zone)
                elif action == "save":
                    value = board.save(data)
                elif action == "save_selection":
                    value = board.save_selection(data)
                elif action == "profile":
                    slot = number(data["slot"], 0, board.count - 1)
                    board.packet([2, 3, 2, slot])
                    if board.profile() != slot:
                        raise ValueError(
                            "The keyboard did not confirm the profile switch."
                        )
                    value = slot
                else:
                    raise ValueError("Unknown command.")
                return {"value": value}
            except ProfileChanged as error:
                return {"refresh": True, "activeProfile": error.active, "error": str(error)}
            except OSError as error:
                board.close()
                return {"offline": True, "error": str(error)}
            except (ValueError, TypeError, KeyError, IndexError, RuntimeError) as error:
                return {"error": str(error)}
