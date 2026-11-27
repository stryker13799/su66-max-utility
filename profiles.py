"""Portable settings for one SU66 Max profile. Calibration stays on its physical switch."""

import re
import struct
from advanced import (
    SIZES,
    PAIRED,
    allowed_outputs,
    capabilities,
    integer,
    macro_limits,
    position_key,
    read_binding,
    read_macro,
    trigger_depths,
    write_macro,
)
from hardware import (
    SWITCHES,
    checked_block,
    custom_led,
    edit_led,
    led_location,
    presets,
    refresh_palette,
    rgb_bytes,
)
from keycodes import is_assignment


FORMAT = "switchboard.su66.v2"
BLOCKS = {"base": (0, 6), "palette": (1, 32), "correction": (2, 3)}


class ProfileConflict(ValueError):
    """The setting changed before this operation issued its first write."""


def guard_profile(board, slot):
    if board.profile() != slot:
        raise ValueError(
            "The active profile changed. Reopen the original profile to continue."
        )


def capture(board, slot):
    guard_profile(board, slot)
    info = board.packet([1, 2])
    system = board.packet([2, 4, 1])[3]
    count, capacity = macro_limits(board)
    keys, bindings, limits = {}, {}, {}
    switches = {}
    rows = sorted({r for r, c in board.keys})
    layers = []
    for layer in range(4):
        current = {r: board.packet([3, 1, layer, r]) for r in rows}
        layers.append(
            {
                position_key(p): struct.unpack_from("<H", current[p[0]], 4 + 2 * p[1])[
                    0
                ]
                for p in board.keys
            }
        )
    for pos in board.keys:
        token = position_key(pos)
        raw = board.packet([4, 1, *pos])
        switches[token] = raw[21:27].hex()
        keys[token] = list(struct.unpack_from("<B7H", raw, 4))
        limits[token] = struct.unpack_from("<H", raw, 23)[0]
        bindings[token] = read_binding(board, pos).hex()
    lighting = {}
    for zone in board.effects:
        item = {
            label: list(board.packet([5, 1, zone, block])[4 : 4 + size])
            for label, (block, size) in BLOCKS.items()
        }
        ids = (
            [(position_key(p), {"row": p[0], "col": p[1]}) for p in board.keys]
            if zone == 0
            else [(str(i), {"led": i}) for i in range(38)]
        )
        overrides, pages = {}, {}
        for key, data in ids:
            page, offset = led_location(board, data, zone)
            if page not in pages:
                pages[page] = board.packet([5, 3, zone, page])
            overrides[key] = custom_led(pages[page], offset)
        item["custom"] = overrides
        lighting[str(zone)] = item
    macros = [read_macro(board, i, capacity) for i in range(count)]
    name = board.names()[slot]
    guard_profile(board, slot)
    if board.packet([2, 4, 1])[3] != system:
        raise ValueError("The keyboard OS layout changed while reading the profile.")
    board.observed_switches.update(
        code for code in switches.values() if all(struct.unpack("<3H", bytes.fromhex(code)))
    )
    return (
        {
            "format": FORMAT,
            "device": "1CA6:3009",
            "firmware": ".".join(map(str, info[8:12])),
            "sourceSlot": slot,
            "system": system,
            "name": name,
            "keys": keys,
            "switches": switches,
            "layers": layers,
            "advanced": bindings,
            "lighting": lighting,
            "macros": macros,
        },
        limits,
        capacity,
    )


def same_shape(value, example, subject):
    if (
        type(value) is not type(example)
        or (isinstance(example, dict) and value.keys() != example.keys())
        or (isinstance(example, list) and len(value) != len(example))
    ):
        raise ValueError(f"The backup has an incompatible {subject}.")


def validate(board, incoming, current, limits, capacity):
    same_shape(incoming, current, "file format")
    for field in ("format", "device", "firmware", "system"):
        if (
            type(incoming[field]) is not type(current[field])
            or incoming[field] != current[field]
        ):
            raise ValueError(f"The backup's {field} must match this keyboard.")
    integer(incoming["sourceSlot"], 0, board.count - 1)
    name = incoming["name"]
    if (
        not isinstance(name, str)
        or not 1 <= len(name.encode("utf-8")) <= 32
        or name != name.strip()
        or any(ord(c) < 32 for c in name)
    ):
        raise ValueError("The profile name must contain 1 to 32 UTF-8 bytes.")
    for group in ("keys", "switches", "layers", "advanced", "lighting", "macros"):
        same_shape(incoming[group], current[group], group)
    changed_switches = {
        k for k, v in incoming["switches"].items() if v != current["switches"][k]
    }
    limits = dict(limits)
    if changed_switches:
        known = set(SWITCHES) | board.observed_switches | set(current["switches"].values())
        for key in changed_switches:
            code = incoming["switches"][key]
            if not isinstance(code, str) or (
                code not in known and code not in presets(board)
            ):
                raise ValueError(f"Unsupported switch preset at {key}.")
            limits[key] = int.from_bytes(bytes.fromhex(code)[2:4], "little")
    for key, vals in incoming["keys"].items():
        previous = current["keys"][key]
        same_shape(vals, previous, "key settings")
        for index, v in enumerate(vals):
            integer(v, 0, 65535)
            if v != previous[index] or key in changed_switches:
                if index == 0:
                    integer(v, 0, 2)
                else:
                    integer(v, board.minimum if index <= 5 else 0, limits[key])
        if current["firmware"] == "0.1.3.0" and vals[1] != vals[2] and vals != previous:
            raise ValueError(
                f"This firmware uses the fixed actuation depth as the reset depth at {key}."
            )
        if (vals[6:] != previous[6:] or key in changed_switches) and sum(
            vals[6:]
        ) >= limits[key]:
            raise ValueError(f"The dead zones exceed switch travel at {key}.")
    caps = capabilities(board)
    for index, layer in enumerate(incoming["layers"]):
        same_shape(layer, current["layers"][index], "key layer")
        for key, code in layer.items():
            integer(code, 0, 65535)
            if code != current["layers"][index][key] and not is_assignment(
                code, board.assignments
            ):
                raise ValueError(f"The mapping for {key} uses an unsupported output.")
    records = {}
    for key, text in incoming["advanced"].items():
        if not isinstance(text, str) or not re.fullmatch(
            r"(?:[0-9a-f]{2}){1,60}", text
        ):
            raise ValueError(f"Invalid advanced binding at {key}.")
        raw = bytes.fromhex(text)
        mode = raw[0]
        records[key] = raw
        if text == current["advanced"][key] and key not in changed_switches:
            continue
        if mode >= len(SIZES) or len(raw) != SIZES[mode]:
            raise ValueError(f"Unsupported advanced binding at {key}.")
        if mode == 7 and not caps["rapidSwitch"]:
            raise ValueError("Rapid Switch needs protocol 1.0.9.0 or newer.")
        if mode in (1, 2):
            depths = trigger_depths(raw)
            if any(v > limits[key] for v in depths) or any(
                a >= b for a, b in zip(depths, depths[1:])
            ):
                raise ValueError(
                    f"Advanced trigger points exceed the usable range at {key}."
                )
        output_count = (0, 4, 3, 2, 1, 2, 2, 2)[mode]
        for code in struct.unpack_from(
            f"<{output_count}H", raw, 3 if mode in PAIRED else 1
        ):
            if code not in allowed_outputs(mode, caps):
                raise ValueError(f"Unsupported advanced output for {key}.")
    for key, raw in records.items():
        if raw[0] in PAIRED:
            partner = position_key(raw[1:3])
            other = records.get(partner, b"")
            if (
                key == partner
                or not other
                or other[0] != raw[0]
                or position_key(other[1:3]) != key
                or other[3:7] != raw[5:7] + raw[3:5]
                or other[7:9] != raw[7:9]
                or (raw[0] == 6 and (raw[9] > 3 or other[9] != (0, 2, 1, 3)[raw[9]]))
            ):
                raise ValueError(f"The paired binding at {key} is incomplete.")
    dual = bool(board.packet([2, 10, 0])[3])
    for zid, item in incoming["lighting"].items():
        existing = current["lighting"][zid]
        same_shape(item, existing, "lighting zone")
        for block in BLOCKS:
            vals = item[block]
            same_shape(vals, existing[block], block)
            bounds = (
                [
                    3 if dual and zid == "0" else 1,
                    board.effects[int(zid)] - 1,
                    100,
                    100,
                    1,
                    7,
                ]
                if block == "base"
                else [255] * len(vals)
            )
            for v, bound, old in zip(vals, bounds, existing[block]):
                integer(v, 0, 255 if v == old else bound)
        same_shape(item["custom"], existing["custom"], "LED layout")
        for color in item["custom"].values():
            if color is not None:
                rgb_bytes(color)
                if color != color.lower():
                    raise ValueError("LED colors must use lowercase hex.")
    total = 0
    for record in incoming["macros"]:
        same_shape(record, current["macros"][0], "macro record")
        if type(record["enabled"]) is not bool or type(record["events"]) is not list:
            raise ValueError("Invalid macro slot.")
        integer(record["mode"], 0, 5)
        integer(record["repeat"], 0, 65535)
        total += len(record["events"])
        if total > capacity:
            raise ValueError(
                "The macro sequence exceeds the keyboard's available memory."
            )
        for event in record["events"]:
            if not isinstance(event, list) or len(event) != 3:
                raise ValueError("Invalid macro action.")
            code, down, delay = event
            integer(code, 0, 65535)
            integer(down, 0, 1)
            integer(delay, 0, 32767)


def records(profile):
    yield ("name",), profile["name"]
    for key, vals in profile["keys"].items():
        yield ("key", key), (vals, profile["switches"][key])
    for layer, mappings in enumerate(profile["layers"]):
        for key, code in mappings.items():
            yield ("mapping", layer, key), code
    for key, binding in profile["advanced"].items():
        yield ("advanced", key), binding
    for zid, item in profile["lighting"].items():
        for label in BLOCKS:
            yield ("lighting", int(zid), label), item[label]
        for key, color in item["custom"].items():
            yield ("led", int(zid), key), color
    for i, macro in enumerate(profile["macros"]):
        yield ("macro", i), macro


def coordinates(id):
    return tuple(map(int, id.split("-")))


def apply_record(board, slot, path, value, expected, capacity, recovery=False, *, system=None):
    def check(actual):
        if not recovery and actual != expected:
            raise ProfileConflict(f"A setting changed during import at {path}.")

    kind = path[0]
    if kind == "name":
        check(board.names()[slot])
        board.packet([2, 3, 4, slot, *value.encode("utf-8")], 4)
        actual = board.names()[slot]
    elif kind == "key":
        pos = coordinates(path[1])
        raw = bytearray(board.packet([4, 1, *pos])[:27])
        check((list(struct.unpack_from("<B7H", raw, 4)), raw[21:27].hex()))
        raw[1] = 2
        tuning, preset = value
        struct.pack_into("<B7H", raw, 4, *tuning)
        if raw[21:27].hex() != preset:
            raw[21:27] = bytes.fromhex(preset)
            raw[20] = 0  # A changed switch requires calibration on the physical board.
        board.packet(raw, 4)
        reply = board.packet([4, 1, *pos])
        if reply[19:27] != raw[19:27]:
            raise ValueError(f"Switch calibration verification failed at {path[1]}.")
        actual = (list(struct.unpack_from("<B7H", reply, 4)), reply[21:27].hex())
    elif kind == "mapping":
        layer = path[1]
        pos = coordinates(path[2])

        def read():
            return struct.unpack_from("<H", board.packet([3, 3, layer, *pos]), 5)[0]

        check(read())
        if board.packet([2, 4, 1])[3] != system:
            raise ProfileConflict("The OS layout changed before the mapping write.")
        board.packet([3, 4, layer, *pos, *struct.pack("<H", value)], 5)
        actual = read()
        if board.packet([2, 4, 1])[3] != system:
            raise ValueError("The OS layout changed during the mapping write. Check both layouts.")
    elif kind == "advanced":
        pos = coordinates(path[1])
        check(read_binding(board, pos).hex())
        board.packet([6, 2, *pos, *bytes.fromhex(value)], 4)
        actual = read_binding(board, pos).hex()
    elif kind == "lighting":
        block, size = BLOCKS[path[2]]
        header = [5, 1, path[1], block]
        prev = board.packet(header)[4 : 4 + size]
        check(list(prev))
        checked_block(board, header, prev, bytes(value))
        if block == 1:
            refresh_palette(board, path[1])
        return
    elif kind == "led":
        zone, key = path[1:]
        data = (
            dict(zip(("row", "col"), coordinates(key)))
            if zone == 0
            else {"led": int(key)}
        )
        page, offset = led_location(board, data, zone)
        prev = custom_led(board.packet([5, 3, zone, page]), offset)
        check(prev)
        actual = edit_led(board, dict(data, color=value, original=prev), zone)
    else:
        idx = path[1]
        check(read_macro(board, idx, capacity))
        write_macro(board, idx, value, slot)
        actual = read_macro(board, idx, capacity)
    if actual != value:
        raise ValueError(f"The keyboard did not confirm the imported {kind}.")


def dispatch(board, action, data):
    slot = data["profile"]
    before, limits, capacity = capture(board, slot)
    if action == "profile_export":
        return before
    if action != "profile_import":
        raise ValueError("Unknown profile command.")
    if "expected" in data and data["expected"] != before:
        raise ProfileConflict("The keyboard changed before Undo or Redo. Reload its settings.")
    incoming = data["backup"]
    if (
        isinstance(incoming, dict)
        and incoming.get("format") == "switchboard.su66.v1"
        and "switches" not in incoming
    ):
        incoming = dict(incoming, format=FORMAT, switches=before["switches"])
    validate(board, incoming, before, limits, capacity)
    consent = switch_consent(data, before, incoming)
    if consent:
        return consent
    old = dict(records(before))
    new = dict(records(incoming))
    plan = [p for p in old if old[p] != new[p]]
    # Shrinking macros first avoids transiently exceeding shared action storage.
    plan.sort(
        key=lambda p: (
            len(new[p]["events"]) - len(old[p]["events"]) if p[0] == "macro" else 0
        )
    )
    attempted = []
    try:
        for path in plan:
            guard_profile(board, slot)
            if board.packet([2, 4, 1])[3] != before["system"]:
                raise ValueError("The active OS layout changed during import.")
            attempted.append(path)
            try:
                apply_record(board, slot, path, new[path], old[path], capacity, system=before["system"])
            except ProfileConflict:
                attempted.pop()
                raise
        # An echoed packet alone cannot verify a reciprocal binding or a whole import.
        after = capture(board, slot)[0] if plan else before
        if dict(records(after)) != new:
            raise ValueError("Final profile readback differed from the backup.")
    except (ValueError, OSError) as error:
        failure = str(error)
        if any(p[0] == "key" and new[p][1] != old[p][1] for p in attempted):
            failure += " Recalibrate the affected switches after recovery."
        try:
            for path in reversed(attempted):
                guard_profile(board, slot)
                if board.packet([2, 4, 1])[3] != before["system"]:
                    raise ValueError("Restore the original OS layout first.")
                apply_record(board, slot, path, old[path], None, capacity, True, system=before["system"])
            if dict(records(capture(board, slot)[0])) != old:
                raise ValueError("The original settings could not be verified.")
        except (ValueError, OSError) as rollback:
            return {
                "ok": False,
                "error": f"{failure} Recovery needs attention: {rollback}",
                "recovery": before,
            }
        raise ValueError(
            f"{failure} Original settings restored and verified."
        ) from error
    return {"ok": True, "updated": len(plan)}


def switch_consent(data, before, incoming):
    changed = {
        k: v for k, v in incoming["switches"].items() if v != before["switches"][k]
    }
    if changed and data.get("confirmedSwitches") != changed:
        return {"ok": False, "confirmSwitches": changed}
