"""SparkLink v2 advanced-key records and onboard macro slots."""

import hashlib
import json
import struct
from keycodes import GROUPS


def integer(value, lo, hi):
    if type(value) is not int or not lo <= value <= hi:
        raise ValueError(f"Expected an integer in the range {lo} to {hi}.")
    return value


def words(values, count, limit=65535):
    if len(values) != count:
        raise ValueError("The number of values does not match this binding.")
    return struct.pack(f"<{count}H", *(integer(v, 0, limit) for v in values))


# Lengths include the mode byte. These are the seven advanced modes in the
# SU66 driver. Unknown records are readable but cannot be replaced by this editor.
SIZES = (1, 17, 13, 7, 5, 7, 10, 9)
PAIRED = (6, 7)
STANDARD_OUTPUTS = {0, *range(4, 116)}


def capabilities(board):
    version = tuple(board.packet([1, 1])[2:6])
    return {"rapidSwitch": version >= (1, 0, 9, 0), "mouseDks": version >= (1, 1, 3, 0)}


def allowed_outputs(mode, caps):
    values = STANDARD_OUTPUTS.copy()
    if mode != 5 and (mode != 1 or caps["mouseDks"]):
        values.update(range(224, 231))
    if mode == 1 and caps["mouseDks"]:
        values.update(GROUPS["Mouse"])
    return values


def read_binding(board, pos):
    result = board.packet([6, 1, *pos])[4:]
    return result[: SIZES[result[0]]] if result[0] < len(SIZES) else result


def trigger_depths(raw):
    if raw[0] == 1:
        return struct.unpack_from("<2H", raw, 13)
    if raw[0] == 2:
        return struct.unpack_from("<3H", raw, 7)
    return ()


def position_key(pos):
    return f"{pos[0]}-{pos[1]}"


def advanced_read(board, data):
    pos = board.key(data)
    bindings = {position_key(p): read_binding(board, p).hex() for p in board.keys}
    travel = struct.unpack_from("<H", board.packet([4, 1, *pos]), 23)[0]
    return {"bindings": bindings, "travel": travel, **capabilities(board)}


def single_binding(mode, config, travel):
    nkeys = (0, 4, 3, 2, 1, 2)[mode]
    result = bytes([mode]) + words(config.get("codes", []), nkeys)
    if mode == 1:
        flags = config["stages"]
        if len(flags) != 4:
            raise ValueError("Choose a transition pattern for each DKS output.")
        result += bytes(integer(v, 0, 255) for v in flags)
        depths = config["depths"]
        if len(depths) != 2 or depths[0] >= depths[1]:
            raise ValueError("The shallow DKS point must precede the deep point.")
        result += words(depths, 2, travel)
    elif mode == 2:
        depths = config["depths"]
        if len(depths) != 3 or not depths[0] < depths[1] < depths[2]:
            raise ValueError("Set trigger depths in increasing order.")
        result += words(depths, 3, travel)
    elif mode in (3, 4, 5):
        result += words([config["time"]], 1)
    return result


def advanced_save(board, data):
    pos = board.key(data)
    current = read_binding(board, pos)
    config = data["binding"]
    mode = integer(config["mode"], 0, 7)
    caps = capabilities(board)
    if mode == 7 and not caps["rapidSwitch"]:
        raise ValueError("Rapid Switch needs protocol 1.0.9.0 or newer.")
    if any(c not in allowed_outputs(mode, caps) for c in config.get("codes", [])):
        raise ValueError("The selected output is unavailable for this advanced mode.")
    if current[0] >= len(SIZES):
        raise ValueError(
            "This binding uses a newer firmware format and is read-only here."
        )
    desired = {}
    old_partner = None
    if current[0] in PAIRED:
        old_partner = tuple(current[1:3])
        if old_partner == pos or old_partner not in board.keys:
            raise ValueError("The existing pair has an invalid partner.")
        counterpart = read_binding(board, old_partner)
        if counterpart[0] != current[0] or tuple(counterpart[1:3]) != pos:
            raise ValueError("The existing pair is inconsistent. Reload its bindings.")
        desired[old_partner] = bytes([0])
    if mode in PAIRED:
        partner = board.key(dict(zip(("row", "col"), config["partner"], strict=True)))
        if partner == pos:
            raise ValueError("Choose two different physical keys.")
        if partner != old_partner and read_binding(board, partner)[0] != 0:
            raise ValueError(
                "The partner already has an advanced binding. Remove it first."
            )
        codes = config["codes"]
        delay = words([config["time"]], 1)
        priority = integer(config.get("priority", 0), 0, 3)
        for a, b, kc, pr in [
            (pos, partner, codes, priority),
            (partner, pos, list(reversed(codes)), (0, 2, 1, 3)[priority]),
        ]:
            desired[a] = bytes([mode, *b]) + words(kc, 2) + delay
            if mode == 6:
                desired[a] += bytes([pr])
    else:
        travel = struct.unpack_from("<H", board.packet([4, 1, *pos]), 23)[0]
        desired[pos] = single_binding(mode, config, travel)

    before = {p: read_binding(board, p) for p in desired}
    if any(
        data["baseline"].get(position_key(p)) != raw.hex() for p, raw in before.items()
    ):
        raise ValueError("A binding changed on the keyboard. Reload before saving.")
    attempted = []

    def write(p, raw):
        board.packet([6, 2, *p, *raw], 4)
        if read_binding(board, p) != raw:
            raise ValueError("The keyboard did not confirm this advanced binding.")

    try:
        for p, raw in desired.items():
            if raw != before[p]:
                if board.profile() != data["profile"]:
                    raise ValueError("The active profile changed.")
                attempted.append(p)
                write(p, raw)
        if any(read_binding(board, p) != v for p, v in desired.items()):
            raise ValueError("The advanced key group failed final verification.")
    except (OSError, ValueError):
        if board.profile() != data["profile"]:
            raise ValueError(
                "Profile changed during save. Inspect the original profile."
            )
        for p in reversed(attempted):
            write(p, before[p])
        raise
    return True


def macro_limits(board):
    data = board.packet([2, 14, 0])
    return integer(data[3], 1, 64), integer(
        struct.unpack_from("<H", data, 4)[0], 1, 3825
    )


def read_macro(board, slot, capacity):
    header = board.packet([7, 1, slot])
    length, repeat = struct.unpack_from("<HH", header, 4)
    if header[3] not in (0, 1) or length > capacity:
        raise ValueError("The keyboard returned an unsupported macro record.")
    events = []
    for page in range((length + 14) // 15):
        data = board.packet([7, 3, slot, page])
        for value in struct.unpack_from("<15I", data, 4)[: length - len(events)]:
            events.append([value & 65535, value >> 31, (value >> 16) & 32767])
    return {
        "enabled": bool(header[3]),
        "repeat": repeat,
        "mode": header[8],
        "events": events,
    }


def stamp(record):
    return hashlib.sha256(
        json.dumps(record, separators=(",", ":")).encode()
    ).hexdigest()


def write_macro(board, slot, record, profile):
    def write(command, echo):
        if board.profile() != profile:
            raise ValueError("The active profile changed during the macro edit.")
        board.packet(command, echo)

    events = record["events"]
    header = [
        7,
        2,
        slot,
        int(record["enabled"]),
        *words([len(events), record["repeat"]], 2),
        record["mode"],
    ]
    write(header, 3)
    for i in range(0, len(events), 15):
        frame = bytearray([7, 4, slot, i // 15])
        for code, down, delay in events[i : i + 15]:
            frame.extend(struct.pack("<I", (down << 31) | (delay << 16) | code))
        write(frame, 4)


def dispatch(board, action, data):
    if action == "advanced_read":
        return advanced_read(board, data)
    if action == "advanced_save":
        return advanced_save(board, data)
    if action not in ("macro_read", "macro_save"):
        raise ValueError("Unknown editor action.")
    count, capacity = macro_limits(board)
    slot = integer(data["slot"], 0, count - 1)
    before = read_macro(board, slot, capacity)
    available = capacity
    for other in range(count):
        if other != slot:
            header = board.packet([7, 1, other])
            if header[3]:
                available -= struct.unpack_from("<H", header, 4)[0]
    if action == "macro_read":
        return {
            "record": before,
            "stamp": stamp(before),
            "count": count,
            "capacity": capacity,
            "available": available,
        }
    if stamp(before) != data["baseline"]:
        raise ValueError("The macro changed on the keyboard. Reload before saving.")
    record = data["record"]
    if type(record["enabled"]) is not bool or not isinstance(record["events"], list):
        raise ValueError("Invalid macro record.")
    integer(record["repeat"], 0, 65535)
    integer(record["mode"], 0, 5)
    events = record["events"]
    integer(len(events), 0, available)
    for code, down, delay in events:
        integer(code, 0, 65535)
        integer(down, 0, 1)
        integer(delay, 0, 32767)
    if record["enabled"] and not events:
        raise ValueError("Add a step before saving the macro.")
    if before == record:
        return True
    try:
        write_macro(board, slot, record, data["profile"])
        if (
            read_macro(board, slot, capacity) != record
            or board.profile() != data["profile"]
        ):
            raise ValueError("The keyboard did not confirm the full macro.")
    except (OSError, ValueError):
        if board.profile() != data["profile"]:
            raise ValueError(
                "Profile changed during macro save. Inspect the original profile."
            )
        write_macro(board, slot, before, data["profile"])
        if (
            read_macro(board, slot, capacity) != before
            or board.profile() != data["profile"]
        ):
            raise ValueError(
                "Macro save and recovery could not be confirmed. Reconnect and inspect the slot."
            )
        raise
    return True
