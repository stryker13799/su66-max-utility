"""Interchange with SparkLink Hub's v2 profile file and public share-code endpoints."""

import copy
import json
import math
import re
import struct
import urllib.error
import urllib.parse
import urllib.request
import sys
import profiles
from advanced import integer, single_binding, words
from hardware import rgb_bytes
from keycodes import is_assignment

PERFORMANCE = (
    "normalPress",
    "normalRelease",
    "rtFirstTouch",
    "rtPress",
    "rtRelease",
    "pressDeadStroke",
    "releaseDeadStroke",
)
MODE_NAMES = ("", "dks", "mpt", "mt", "tgl", "end", "socd", "rs")
DUAL = ("Close", "OpenDown", "OpenUp", "Open")
SYSTEMS = ("WIN", "MAC")
CLOUD = "https://engineapi.sparklinkplayjoy.com/api/v1/kbConfig/"


def switch_system(board, value):
    if board.packet([2, 4, 1])[3] != value:
        board.packet([2, 4, 2, value], 3)
    if board.packet([2, 4, 1])[3] != value:
        raise ValueError("The keyboard did not confirm its OS layout.")


def opposite_bank(board, slot, system, callback):
    profiles.guard_profile(board, slot)
    if board.packet([2, 4, 1])[3] != system:
        raise ValueError("The OS layout changed. Reload the profile.")
    try:
        switch_system(board, 1 - system)
        return callback()
    finally:
        switch_system(board, system)


def read_layers(board):
    layers = []
    for layer in range(4):
        rows = {
            r: board.packet([3, 1, layer, r])
            for r in sorted({r for r, c in board.keys})
        }
        layers.append(
            {
                profiles.position_key(p): struct.unpack_from(
                    "<H", rows[p[0]], 4 + 2 * p[1]
                )[0]
                for p in board.keys
            }
        )
    return layers


def pack_binding(raw, keycode):
    mode = raw[0]
    if mode >= len(MODE_NAMES):
        raise ValueError("This binding requires a newer SparkLink file format.")
    if not mode:
        return {"advancedType": 0}
    kind = MODE_NAMES[mode]

    def get(off):
        return struct.unpack_from("<H", raw, off)[0]

    d = {"type": kind, "mode": mode, "keyValue": keycode}
    if mode == 1:
        d.update(
            dks=[get(i) for i in (1, 3, 5, 7)],
            trps=list(raw[9:13]),
            db=get(13) / 1000,
            db2=get(15) / 1000,
        )
    elif mode == 2:
        d.update(
            dks=[get(i) for i in (1, 3, 5)], dbs=[get(i) / 1000 for i in (7, 9, 11)]
        )
    elif mode == 3:
        d["mt"] = {"dksAll": [get(1), get(3)], "delay": get(5)}
    elif mode == 4:
        d["tgl"] = {"kc": get(1), "delay": get(3)}
    elif mode == 5:
        d["end"] = {"dks": [get(1), get(3)], "delay": get(5)}
    else:
        d[kind] = {
            "row2": raw[1],
            "col2": raw[2],
            "kcs": [get(3), get(5)],
            "delay": get(7),
        }
        if mode == 6:
            d["socdMode"] = d[kind]["socdMode"] = raw[9]
    return {"advancedType": mode, kind: d}


def microns(value):
    if (
        type(value) not in (int, float)
        or not math.isfinite(value)
        or not 0 <= value <= 65.535
    ):
        raise ValueError("The profile contains an invalid travel distance.")
    return round(value * 1000)


def unpack_binding(obj, travel):
    mode = obj["advancedType"]
    if mode in ("", 0, None):
        return "00"
    integer(mode, 1, 7)
    kind = MODE_NAMES[mode]
    d = obj[kind]
    cfg = {}
    if mode == 1:
        cfg = dict(
            codes=d["dks"],
            stages=d["trps"],
            depths=[microns(d["db"]), microns(d["db2"])],
        )
    elif mode == 2:
        cfg = dict(codes=d["dks"], depths=[microns(v) for v in d["dbs"]])
    elif mode == 3:
        cfg = dict(codes=d["mt"]["dksAll"], time=d["mt"]["delay"])
    elif mode == 4:
        cfg = dict(codes=[d["tgl"]["kc"]], time=d["tgl"]["delay"])
    elif mode == 5:
        cfg = dict(codes=d["end"]["dks"], time=d["end"]["delay"])
    else:
        p = d[kind]
        raw = (
            bytes((mode, integer(p["row2"], 0, 5), integer(p["col2"], 0, 20)))
            + words(p["kcs"], 2)
            + words([p["delay"]], 1)
        )
        if mode == 6:
            raw += bytes([integer(p["socdMode"], 0, 3)])
        return raw.hex()
    return single_binding(mode, cfg, travel).hex()


def color_object(value):
    rgb = rgb_bytes(value) if value else bytes(3)
    return dict(zip(("R", "G", "B"), rgb), isCustom=bool(value))


def export_document(board, slot):
    snapshot, _, _ = profiles.capture(board, slot)
    system = snapshot["system"]
    banks = {
        system: snapshot["layers"],
        1 - system: opposite_bank(board, slot, system, lambda: read_layers(board)),
    }
    keys = []
    for pos, factory in board.keys.items():
        key = profiles.position_key(pos)
        perf = board.packet([4, 1, *pos])
        axis, range_max, coef = struct.unpack_from("<3H", perf, 21)
        settings = snapshot["keys"][key]
        custom = {
            os.lower(): {
                f"fn{i}": {"bindKeyValue": layer[key]}
                for i, layer in enumerate(banks[n])
            }
            for n, os in enumerate(SYSTEMS)
        }
        keys.append(
            {
                "row": pos[0],
                "col": pos[1],
                "keyValue": banks[system][0][key],
                "customKeys": custom,
                "performance": dict(
                    zip(PERFORMANCE, [v / 1000 for v in settings[1:]]),
                    mode=settings[0],
                    axis=perf[19],
                    axisV2Id=axis,
                    axisRangeMax=range_max,
                    axisCoefficient=coef,
                ),
                "advancedKeys": pack_binding(
                    bytes.fromhex(snapshot["advanced"][key]), factory
                ),
            }
        )
    lights = {}
    dual = bool(board.packet([2, 10, 0])[3])
    for zid, item in snapshot["lighting"].items():
        zone = int(zid)
        area = "Keyboard" if zone == 0 else "Decorate1"
        state, mode, lum, speed, direction, palette = item["base"]
        if zone == 0:
            grid = [
                [color_object(item["custom"].get(f"{r}-{c}")) for c in range(21)]
                for r in range(6)
            ]
        else:
            grid = [[color_object(item["custom"][str(i)]) for i in range(38)]]
        colors = [
            dict(zip(("B", "G", "R", "H"), item["palette"][i : i + 4]))
            for i in range(0, 32, 4)
        ]
        lights[area] = {
            "light": {
                "area": area,
                "open": DUAL[state]
                if dual and not zone
                else ("Open" if state else "Close"),
                "mode": mode,
                "luminance": lum,
                "speed": speed,
                "direction": ("Forward", "Backward")[direction],
                "selectStaticColor": palette,
            },
            "area": area,
            "lamp": "DoubleLighting" if dual and not zone else "SingleLighting",
            "customLight": grid,
            "paletteLight": {"staticColors": colors},
        }
    macro = [
        {
            "macroId": i,
            "name": f"Macro{i}",
            "valid": rec["enabled"],
            "actNum": len(rec["events"]),
            "repNum": rec["repeat"],
            "mode": rec["mode"],
            "data": [
                {"keyCode": c, "status": s, "delay": t} for c, s, t in rec["events"]
            ],
        }
        for i, rec in enumerate(snapshot["macros"])
    ]
    version = ".".join(map(str, board.packet([1, 1])[2:6]))
    profiles.guard_profile(board, slot)
    return {
        "keyboards": keys,
        "version": "v2",
        "system": {
            "isAxisStatus": "v2",
            "pid": 0x3009,
            "vid": 0x1CA6,
            "currentKeyboardSystem": SYSTEMS[system],
            "keyboardName": "Su66 Max",
            "usage": 1,
            "usagePage": 0xFFB0,
            "rateOfReturn": 0,
            "topDeadBandSwitch": 0,
        },
        "firmwareVersion": snapshot["firmware"],
        "protocolVersion": version,
        "macro": {"v2list": macro},
        "v2light": lights,
        "config": {"configName": snapshot["name"]},
    }


def parse_document(board, doc, snapshot, alternate, limits, capacity):
    if (
        doc.get("version") != "v2"
        or int(doc["system"]["pid"]) != 0x3009
        or int(doc["system"]["vid"]) != 0x1CA6
    ):
        raise ValueError("Choose a SparkLink v2 profile for the SU66 Max.")
    if doc["system"].get("currentKeyboardSystem") not in SYSTEMS:
        raise ValueError("Unknown profile OS layout.")
    output = copy.deepcopy(snapshot)
    other = copy.deepcopy(alternate)
    if "configName" in doc.get("config", {}):
        output["name"] = doc["config"]["configName"]
    curr = snapshot["system"]
    seen = set()
    for entry in doc["keyboards"]:
        for item in entry if isinstance(entry, list) else [entry]:
            pos = (item["row"], item["col"])
            if pos not in board.keys:
                continue
            key = profiles.position_key(pos)
            if key in seen:
                raise ValueError("The profile lists a physical key twice.")
            seen.add(key)
            p = item["performance"]
            output["keys"][key] = [p["mode"], *(microns(p[k]) for k in PERFORMANCE)]
            axis_fields = ("axisV2Id", "axisRangeMax", "axisCoefficient")
            travel = limits[key]
            if any(field in p for field in axis_fields):
                axis = [integer(p[field], 0, 65535) for field in axis_fields]
                output["switches"][key] = struct.pack("<3H", *axis).hex()
                travel = axis[1]
            output["advanced"][key] = unpack_binding(item["advancedKeys"], travel)
            for system, layers in [(curr, output["layers"]), (1 - curr, other)]:
                bank = item["customKeys"][SYSTEMS[system].lower()]
                for i in range(4):
                    code = bank[f"fn{i}"]["bindKeyValue"]
                    if (
                        not is_assignment(code, board.assignments)
                        and code != layers[i][key]
                    ):
                        raise ValueError(
                            f"The profile contains an unknown output at {key}."
                        )
                    layers[i][key] = code
    if seen != snapshot["keys"].keys():
        raise ValueError("The profile does not contain every SU66 switch position.")
    for area, item in doc["v2light"].items():
        if area not in ("Keyboard", "Decorate1"):
            raise ValueError("Unexpected lighting area in this profile.")
        zone = 0 if area == "Keyboard" else 1
        target = output["lighting"][str(zone)]
        base = item["light"]
        on = base["open"]
        power = (
            DUAL.index(on)
            if zone == 0 and item["lamp"] == "DoubleLighting"
            else {"Open": 1, "Close": 0}[on]
        )
        target["base"] = [
            power,
            base["mode"],
            base["luminance"],
            base["speed"],
            ("Forward", "Backward").index(base["direction"]),
            base["selectStaticColor"],
        ]
        if item.get("paletteLight"):
            target["palette"] = [
                color[k]
                for color in item["paletteLight"]["staticColors"]
                for k in ("B", "G", "R", "H")
            ]
        grid = item["customLight"]
        for token in target["custom"]:
            row, col = profiles.coordinates(token) if zone == 0 else (0, int(token))
            rgb = grid[row][col]
            if type(rgb["isCustom"]) is not bool:
                raise ValueError("Invalid custom light flag.")
            target["custom"][token] = (
                "#" + bytes(integer(rgb[c], 0, 255) for c in ("R", "G", "B")).hex()
                if rgb["isCustom"]
                else None
            )
    seen_slots = set()
    for item in doc["macro"]["v2list"]:
        i = integer(item["macroId"], 0, len(output["macros"]) - 1)
        if i in seen_slots:
            raise ValueError("The profile lists a macro slot twice.")
        seen_slots.add(i)
        count = integer(item["actNum"], 0, capacity)
        if count > len(item["data"]):
            raise ValueError("Incomplete macro steps.")
        steps = [[a["keyCode"], a["status"], a["delay"]] for a in item["data"][:count]]
        output["macros"][i] = {
            "enabled": item["valid"],
            "repeat": item["repNum"],
            "mode": item["mode"],
            "events": steps,
        }
    profiles.validate(board, output, snapshot, limits, capacity)
    return output, other


def change_other(board, slot, system, old, new):
    def guard():
        profiles.guard_profile(board, slot)
        if board.packet([2, 4, 1])[3] != 1 - system:
            raise ValueError("The keyboard switched OS layouts during SparkLink import.")

    def apply():
        applied = []
        try:
            for layer, vals in enumerate(new):
                for key, code in vals.items():
                    previous = old[layer][key]
                    if code == previous:
                        continue
                    guard()
                    path = ("mapping", layer, key)
                    applied.append((path, previous))
                    try:
                        profiles.apply_record(board, slot, path, code, previous, 0, system=1 - system)
                    except profiles.ProfileConflict:
                        applied.pop()
                        raise
            guard()
            if read_layers(board) != new:
                raise ValueError("Alternate OS keymap verification failed.")
        except (ValueError, OSError):
            for path, previous in reversed(applied):
                guard()
                profiles.apply_record(board, slot, path, previous, None, 0, True, system=1 - system)
            raise

    if old != new:
        opposite_bank(board, slot, system, apply)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def cloud_request(path, body=None):
    payload = None if body is None else json.dumps(body, ensure_ascii=False).encode()
    req = urllib.request.Request(
        CLOUD + path,
        data=payload,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        if sys.platform == "emscripten":
            from browser_usb import read_cloud
            from hid import wait

            raw = wait(read_cloud(req.full_url, "" if payload is None else payload.decode()))
        else:
            with urllib.request.build_opener(NoRedirect).open(req, timeout=12) as response:
                raw = response.read(2_000_001)
        if len(raw) > 2_000_000:
            raise ValueError("The shared profile is too large.")
        result = json.loads(raw)
    except (
        urllib.error.URLError,
        TimeoutError,
        OSError,
        UnicodeError,
        json.JSONDecodeError,
    ) as err:
        raise ValueError(
            f"SparkLink Hub could not complete the request: {err}"
        ) from err
    if not isinstance(result, dict):
        raise ValueError("SparkLink Hub returned an unreadable service response.")
    if result.get("code") != 200 or not isinstance(result.get("data"), dict):
        raise ValueError(
            "SparkLink Hub: "
            + str(
                result.get("msg")
                or result.get("message")
                or "Unexpected service response"
            )
        )
    return result["data"]


def dispatch(board, action, data):
    slot = data["profile"]
    if action == "vendor_export":
        return export_document(board, slot)
    if action == "vendor_share":
        if data.get("publish") is not True:
            raise ValueError("Confirm publishing this profile first.")
        doc = export_document(board, slot)
        out = cloud_request(
            "exportConfig",
            dict(
                config=json.dumps(doc, ensure_ascii=False),
                config_name=doc["config"]["configName"],
                keyboard_name="Su66 Max",
                vid=0x1CA6,
                pid=0x3009,
            ),
        )
        if not isinstance(out.get("code"), str):
            raise ValueError("SparkLink Hub did not return a share code.")
        return out["code"]
    if action == "vendor_lookup":
        code = data["code"].strip()
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,120}", code):
            raise ValueError("Enter the SparkLink share code.")
        item = cloud_request("importConfig?" + urllib.parse.urlencode({"code": code}))
        config = item.get("config")
        doc = json.loads(config) if isinstance(config, str) else config
        if not isinstance(doc, dict):
            raise ValueError("This share code contains no profile.")
        return doc
    if action != "vendor_import":
        raise ValueError("Unknown SparkLink profile operation.")
    current, limits, capacity = profiles.capture(board, slot)
    system = current["system"]
    alternate = opposite_bank(board, slot, system, lambda: read_layers(board))
    dest, other = parse_document(
        board, data["document"], current, alternate, limits, capacity
    )
    consent = profiles.switch_consent(data, current, dest)
    if consent:
        return consent
    try:
        change_other(board, slot, system, alternate, other)
        result = profiles.dispatch(
            board,
            "profile_import",
            dict(
                profile=slot,
                backup=dest,
                confirmedSwitches=data.get("confirmedSwitches"),
            ),
        )
        if result["ok"]:
            result["updated"] += sum(
                code != other[layer][key]
                for layer, values in enumerate(alternate)
                for key, code in values.items()
            )
            return result
        change_other(board, slot, system, other, alternate)
        result["alternateRecovery"] = dict(current, system=1 - system, layers=alternate)
        return result
    except (ValueError, OSError) as error:
        try:
            live = opposite_bank(board, slot, system, lambda: read_layers(board))
            change_other(board, slot, system, live, alternate)
            profiles.guard_profile(board, slot)
            if board.packet([2, 4, 1])[3] != system or read_layers(board) != current["layers"]:
                raise ValueError("The original OS mappings could not be verified.")
            if board.packet([2, 4, 1])[3] != system:
                raise ValueError("The OS layout changed during recovery verification.")
        except (ValueError, OSError):
            return {
                "ok": False,
                "error": f"{error} Verify both OS layouts after reconnecting.",
                "recovery": current,
                "alternateRecovery": dict(current, system=1 - system, layers=alternate),
            }
        raise
