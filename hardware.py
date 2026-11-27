"""SU66 Max lighting and global settings using SparkLink keyboard v2 reports."""

import re
import struct
import time
from advanced import read_binding, trigger_depths


# SU66 Max catalogue from the manufacturer’s getAxisListV3 response for board 00300009.
# Keys are the exact v2 switch ID, range and coefficient as three little-endian words.
SWITCHES = {
    "1010660d1059": "GATERON · 磁玉轴",
    "20103e0d204e": "GATERON · 磁玉Pro",
    "3010480d384a": "GATERON · 磁玉Gaming",
    "4010660d904c": "GATERON · 磁玉Air",
    "50105c0d7e4f": "GATERON · 玉京子轴",
    "6010160d3453": "GATERON · 绿龙轴",
    "70103a0cb45f": "GATERON · 阿波罗轴",
    "8010520d2c4c": "GATERON · 磁玉Max",
    "a0104e0cb068": "GATERON · 花火轴",
    "9010e40c0050": "GATERON · 磁玉Pom",
    "b010070d4c4f": "GATERON · 紫龙轴",
    "c010340d4c4e": "GATERON · 赤龙轴(自润)",
    "d010690f983a": "GATERON · 星轨磁轴",
    "e0100c0d6054": "GATERON · 金龙轴",
    "f010660dea56": "GATERON · 封底雪刀轴",
    "0011700d9c4a": "GATERON · 麒麟轴",
    "10113e0df055": "GATERON · 樱花轴",
    "2011390d045b": "GATERON · 灰玉轴Pro",
    "3011250d4051": "GATERON · 玄武轴(全润)",
    "4011af0ff433": "GATERON · 双轨磁白轴",
    "5011a50f603b": "GATERON · 双轨磁橙轴",
    "7011820fc43b": "GATERON · 磁黄轴",
    "8011480dc044": "GATERON · 磁黑轴",
    "90115f0ff44c": "GATERON · 磁橙轴",
    "a011370f3043": "GATERON · 磁绿轴",
    "b0111f0ea041": "GATERON · 悟静轴",
    "c011570dd859": "GATERON · 粉磁玉轴Pro",
    "d0111b0d3453": "GATERON · 粉玉轴",
    "f0111b0db856": "GATERON · 翠玉轴",
    "0012930db856": "GATERON · 玉刃轴",
    "10205c0d1450": "TTC · 万磁王",
    "20203e0d844e": "TTC · 万磁王RGB",
    "30203e0d9853": "TTC · Pom万磁王",
    "40205c0d7850": "TTC · 青蛇轴",
    "5020520d4051": "TTC · 白蛇轴",
    "60203e0d1450": "TTC · 爱心万磁王",
    "70205c0d0852": "TTC · 紫心万磁王",
    "80207a0d584d": "TTC · 圣心万磁王",
    "90205c0d0852": "TTC · 太阳神轴",
    "a020840da451": "TTC · 天王轴",
    "b0207a0d844e": "TTC · 天王轴电竞",
    "c020700db047": "TTC · 天王SE",
    "d020980d1450": "TTC · 兵王轴",
    "e020700d0852": "TTC · 兵王轴Pro",
    "f020b60d204e": "TTC · 凌雪轴",
    "00218e0d9c4a": "TTC · 龙神轴",
    "10218e0d2c4c": "TTC · 精灵王轴",
    "20218e0df44c": "TTC · 太阿磁轴",
    "30215c0d2041": "TTC · 科泰轴",
    "5030200d1450": "other · 冰皇轴",
    "70300c0de84e": "other · ti轴",
    "8030200d3453": "other · 登神Pro",
    "9030ee0c1450": "other · UR冰磁轴",
    "a0300c0dfc53": "other · 锦鲤轴",
    "b0303e0d844e": "other · Wukong / 悟空轴",
    "e0307a0d6054": "other · 粉皇轴",
    "1031340d204e": "other · 形意轴",
    "4031de0da848": "other · 天际线轴",
    "70318e0d0852": "other · 磁神轴",
    "a0311a0eb446": "other · 天青轴Pro",
    "b031de0da848": "other · 紫星轴",
    "c031d40dbc4d": "other · 赤霄轴",
    "2033420e9443": "other · 极磁轴Pro+",
    "3033010e4448": "other · 极磁轴Pro",
    "4033fc0d384a": "other · 极磁轴RGB",
    "50333d0e3642": "other · 极磁-灼华轴",
    "6033470e004b": "other · 极磁-混元轴",
    "7033150ed449": "other · 极磁-墨玉轴",
    "8033290eb856": "other · 极磁-樱澈轴",
    "a034ac0d8044": "other · 天际线轴",
    "6135800c8064": "other · 冰曜轴",
    "7135800c8064": "other · 雪曜轴",
    "803a1e0d0045": "other · 哪吒轴",
    "8048100e004f": "other · 星瞳轴",
    "3030ac0df055": "other · 八宝轴α",
    "4030ac0de84e": "other · 八宝轴L",
    "304c100e004c": "Jiang Wan · Cullinan / 库里南轴",
}


def integer(value, lower, upper):
    if type(value) is not int or not lower <= value <= upper:
        raise ValueError(f"Choose a whole number from {lower} to {upper}.")
    return value


def rgb_bytes(value):
    if not isinstance(value, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", value):
        raise ValueError("Choose a six-digit RGB color.")
    return bytes.fromhex(value[1:])


def matches(value, expected):
    if value != expected:
        raise ValueError(
            "The keyboard setting changed. Reload this panel before saving."
        )


def light_area(board, data):
    zone = integer(data["area"], 0, 5)
    if zone not in board.effects:
        raise ValueError("Choose a lighting zone reported by this keyboard.")
    return zone


class ProfileChanged(ValueError):
    """The firmware selected another onboard slot during a profile operation."""

    def __init__(self, active):
        super().__init__("The active profile changed. Reopen the original profile to continue.")
        self.active = active


def guard_profile(board, slot):
    active = board.profile()
    if active != slot:
        raise ProfileChanged(active)


def checked_block(board, read_header, current, desired, slot, force=False):
    if force or desired != current:
        guard_profile(board, slot)
        board.packet([read_header[0], 2, *read_header[2:], *desired], len(read_header))
    result = board.packet(read_header)[
        len(read_header) : len(read_header) + len(desired)
    ]
    guard_profile(board, slot)
    if result != desired:
        raise ValueError(
            "The board returned different values. Reload this panel to see its settings."
        )


def led_location(board, data, zone):
    if zone == 0:
        row, col = board.key(data)
        index = row * 21 + col
    else:
        index = integer(data["led"], 0, 37)
    page, slot = divmod(index, 15)
    return page, 4 + slot * 4


def custom_led(report, offset):
    return (
        "#" + report[offset : offset + 3][::-1].hex()
        if report[offset + 3] == 255
        else None
    )


def selection(board, data):
    inputs = data.get("positions", [[data["row"], data["col"]]])
    if not isinstance(inputs, list) or len(inputs) > len(board.keys):
        raise ValueError("Choose valid switch positions on this keyboard.")
    return [board.key({"row": row, "col": col}) for row, col in inputs]


def edit_led(board, data, zone):
    page, offset = led_location(board, data, zone)
    header = [5, 3, zone, page]
    current = board.packet(header)
    guard_profile(board, data["profile"])
    matches(custom_led(current, offset), data["original"])
    desired = data["color"]
    color = bytes(4) if desired is None else rgb_bytes(desired)[::-1] + bytes([255])
    if custom_led(current, offset) != desired:
        packet = bytearray(current)
        packet[1] = 4
        # Readback interleaves live animation colors with custom overrides.
        # Only a slot whose flag is 255 belongs to the persistent custom layer.
        for i in range(4, 64, 4):
            if packet[i + 3] != 255:
                packet[i : i + 4] = bytes(4)
        packet[offset : offset + 4] = color
        guard_profile(board, data["profile"])
        if board.handle.write(b"\0" + packet) < 64:
            raise OSError("The LED color report was incomplete.")
    for _ in range(5):
        frame = board.packet(header)
        guard_profile(board, data["profile"])
        if all(
            custom_led(frame, i) == (desired if i == offset else custom_led(current, i))
            for i in range(4, 64, 4)
        ):
            return desired
        time.sleep(0.015)
    raise ValueError(
        "The keyboard did not confirm the custom LED color. Reload the panel."
    )


def refresh_palette(board, zone, slot):
    base_header = [5, 1, zone, 0]
    active = board.packet(base_header)[4:10]
    checked_block(board, base_header, active, active, slot, force=True)


def frame(board, zone=None):
    zones = board.effects if zone is None else (zone,)
    pages = {}
    colors = {}
    if 0 in zones:
        for row, col in board.keys:
            page, slot = divmod(row * 21 + col, 15)
            if page not in pages:
                pages[page] = board.packet([5, 3, 0, page])
            offset = 4 + 4 * slot
            colors[f"{row}-{col}"] = "#" + pages[page][offset : offset + 3][::-1].hex()
    strip = []
    if 1 in zones:
        for page in range(3):
            raw = board.packet([5, 3, 1, page])
            strip.extend("#" + raw[i : i + 3][::-1].hex() for i in range(4, 64, 4))
    output = {}
    for zone in zones:
        base = board.packet([5, 1, zone, 0])
        output[zone] = [base[4], base[6]]
    return {"keys": colors, "strip": strip[:38], "output": output}


def clear_overrides(board, zone, slot):
    removed = 0
    for page in range(9 if zone == 0 else 3):
        header = [5, 3, zone, page]
        current = board.packet(header)
        count = sum(current[off] == 255 for off in range(7, 64, 4))
        guard_profile(board, slot)
        if not count:
            continue
        if board.handle.write(bytes([0, 5, 4, zone, page]) + bytes(60)) < 64:
            raise OSError("An LED color report was incomplete.")
        for _ in range(5):
            readback = board.packet(header)
            guard_profile(board, slot)
            if all(readback[off] != 255 for off in range(7, 64, 4)):
                break
            time.sleep(0.015)
        else:
            raise ValueError(
                f"{removed} overrides cleared. Reload and retry this zone."
            )
        removed += count
    return removed


GLOBAL = {
    "rate": (5, 2, 0, 6),
    "system": (4, 2, 0, 1),
    "shake": (16, 0, 0, 1),
    "sleep": (13, 0, 0, 120),
}


def global_value(board, setting):
    reply = board.packet([2, GLOBAL[setting][0], 1])
    return int.from_bytes(reply[3:5], "little") if setting == "sleep" else reply[3]


def rates(board):
    raw = board.packet([2, 5, 0])
    return [v for v in raw[4 : 4 + min(raw[3], 7)] if v <= 6]


def axis_record(perf):
    return {
        "id": int.from_bytes(perf[21:23], "little"),
        "travel": int.from_bytes(perf[23:25], "little"),
        "coefficient": int.from_bytes(perf[25:27], "little"),
    }


def presets(board):
    # Also retain factory and installed presets from a newer firmware catalogue.
    items = dict(SWITCHES)
    current = {bytes(board.packet([2, 9, 1])[3:9])}
    current.update(board.packet([4, 1, r, c])[21:27] for r, c in board.keys)
    for item in current:
        if all(struct.unpack("<3H", item)):
            items.setdefault(
                item.hex(),
                "Stored switch " + f"{int.from_bytes(item[:2], 'little'):04X}",
            )
    return items


def dispatch(board, action, data):
    if action == "hw_frame":
        return frame(board)
    if action == "hw_quick":
        return {
            "base": list(board.packet([5, 1, 0, 0])[4:10]),
            "dual": board.packet([2, 10, 0])[3] == 1,
            "rate": global_value(board, "rate"),
            "rates": rates(board),
        }
    if action.startswith("hw_light") or action == "hw_led":
        zone = light_area(board, data)
        dual = zone == 0 and board.packet([2, 10, 0])[3] == 1
        if action == "hw_light":
            base = board.packet([5, 1, zone, 0])[4:10]
            palette = board.packet([5, 1, zone, 1])[4:36]
            correction = board.packet([5, 1, zone, 2])[4:7]
            page, offset = led_location(board, data, zone)
            frames = {page: board.packet([5, 3, zone, page])}
            overrides = {}
            if zone == 0:
                for r, c in selection(board, data):
                    pg, off = led_location(board, {"row": r, "col": c}, 0)
                    if pg not in frames:
                        frames[pg] = board.packet([5, 3, 0, pg])
                    overrides[f"{r}-{c}"] = custom_led(frames[pg], off)
            return {
                "base": list(base),
                "palette": list(palette),
                "correction": list(correction),
                "custom": custom_led(frames[page], offset),
                "overrides": overrides,
                "dual": dual,
            }
        if action == "hw_led":
            return edit_led(board, data, zone)
        if action == "hw_light_clear":
            if data.get("confirmed") is not True:
                raise ValueError("Confirm clearing custom colors for this zone.")
            return clear_overrides(board, zone, data["profile"])
        block = {"hw_light_base": 0, "hw_light_palette": 1, "hw_light_correction": 2}[
            action
        ]
        header = [5, 1, zone, block]
        size = (6, 32, 3)[block]
        current = board.packet(header)[4 : 4 + size]
        guard_profile(board, data["profile"])
        expected = data["original"]
        desired = bytearray(current)
        if block == 0:
            limits = [3 if dual else 1, board.effects[zone] - 1, 100, 100, 1, 7]
            if len(data["values"]) != 6:
                raise ValueError("Incomplete lighting settings.")
            desired = bytes(
                integer(v, 0, limit) for v, limit in zip(data["values"], limits)
            )
        elif block == 1:
            index = integer(data["slot"], 0, 7) * 4
            desired[index : index + 3] = rgb_bytes(data["color"])[::-1]
            # A prior attempt can have saved this palette before its effect refresh failed.
            applied = list(expected)
            applied[index : index + 3] = desired[index : index + 3]
            if applied == list(current):
                expected = applied
        else:
            desired = rgb_bytes(data["color"])
        matches(list(current), expected)
        checked_block(board, header, current, desired, data["profile"])
        if block == 1:
            # The vendor reapplies the active effect to display its new palette immediately.
            refresh_palette(board, zone, data["profile"])
        return True
    if action in ("hw_general", "hw_device"):
        controls = {k: global_value(board, k) for k in GLOBAL}
        controls["rates"] = rates(board)
        if action == "hw_general":
            return controls
        row, col = board.key(data)
        perf = board.packet([4, 1, row, col])
        return {
            **controls,
            "axis": axis_record(perf),
            "presets": presets(board),
            "switches": {
                f"{r}-{c}": board.packet([4, 1, r, c])[21:27].hex()
                for r, c in selection(board, data)
            },
            "axisRaw": perf[21:27].hex(),
            "calibrated": bool(perf[20]),
            "calibrating": getattr(board, "_calibration_session", None)
            == board.session,
        }
    if action == "hw_global":
        name = data["name"]
        sub, operation, low, high = GLOBAL[name]
        value = integer(data["value"], low, high)
        if name == "rate" and value not in rates(board):
            raise ValueError("Choose a polling rate reported by the keyboard.")
        current = global_value(board, name)
        matches(current, data["original"])
        if value != current:
            body = list(value.to_bytes(2 if name == "sleep" else 1, "little"))
            board.packet([2, sub, operation, *body], 3)
        if global_value(board, name) != value:
            raise ValueError("The keyboard did not confirm the new value.")
        return value
    if action == "hw_switch":
        row, col = board.key(data)
        current = board.packet([4, 1, row, col])
        matches(current[21:27].hex(), data["original"])
        code = data["preset"]
        if code not in SWITCHES and code not in presets(board):
            raise ValueError("Choose a switch preset supplied by this keyboard.")
        desired = bytearray(current[:27])
        desired[21:27] = bytes.fromhex(code)
        if current[21:27] != desired[21:27]:
            travel = struct.unpack_from("<H", desired, 23)[0]
            *points, top, bottom = struct.unpack_from("<7H", current, 5)
            if max(points) > travel or top + bottom >= travel:
                raise ValueError(f"Adjust actuation, Rapid Trigger or dead zones to fit {travel / 1000:g} mm before changing this switch.")
            if any(point > travel for point in trigger_depths(read_binding(board, (row, col)))):
                raise ValueError(f"Adjust advanced trigger points to fit {travel / 1000:g} mm before changing this switch.")
            desired[20] = 0  # The vendor resets calibration after a switch swap.
            desired[1] = 2
            board.packet(desired, 4)
            if board.packet([4, 1, row, col])[4:27] != desired[4:27]:
                raise ValueError("The board did not confirm this switch preset.")
        return True
    if action == "hw_calibration":
        enter = data["enter"]
        if type(enter) is not bool:
            raise ValueError("Choose start or finish calibration.")
        board.packet([2, 6, 0 if enter else 1])
        board._calibration_session = board.session if enter else None
        return enter
    if action == "hw_calibration_status":
        if getattr(board, "_calibration_session", None) != board.session:
            raise ValueError("Calibration is no longer active.")
        rows = {row: board.packet([4, 3, 2, row]) for row in {r for r, c in board.keys}}
        r, c = board.key(data)
        return {
            "status": {
                f"{row}-{col}": struct.unpack_from("<H", rows[row], 4 + 2 * col)[0]
                for row, col in board.keys
            },
            "adc": struct.unpack_from("<H", board.packet([4, 3, 0, r]), 4 + 2 * c)[0],
            "travel": struct.unpack_from("<H", board.packet([4, 3, 1, r]), 4 + 2 * c)[
                0
            ],
        }
    if action == "hw_reset":
        scope = integer(data["scope"], 0, 7)
        if data.get("confirmation") != "RESET":
            raise ValueError("Type RESET to apply a factory reset.")
        board.packet([2, 1, scope])
        board.close()
        return True
    raise ValueError("Unknown hardware control.")


def finish_calibration(board):
    if (
        board.handle is not None
        and getattr(board, "_calibration_session", None) == board.session
    ):
        try:
            board.packet([2, 6, 1])
        except OSError:
            pass
        board._calibration_session = None
