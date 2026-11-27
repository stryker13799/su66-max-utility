"""Read the active SU66 Max USB descriptors through the keyboard's parent hub."""

import ctypes as ct
import struct
from contextlib import contextmanager
from ctypes import wintypes as w
from uuid import UUID


def _check(status):
    if status:
        raise ValueError(
            "Windows could not locate the active USB interface. Reconnect and retry."
        )


def _keyboard_port():
    """Resolve only present USB devices, without opening any keyboard input collection."""
    cfg = ct.WinDLL("cfgmgr32")
    size = w.ULONG()
    flags = 0x101  # CM_GETIDLIST_FILTER_ENUMERATOR | CM_GETIDLIST_FILTER_PRESENT
    _check(cfg.CM_Get_Device_ID_List_SizeW(ct.byref(size), "USB", flags))
    names = ct.create_unicode_buffer(size.value)
    _check(cfg.CM_Get_Device_ID_ListW("USB", names, size, flags))
    matches = [
        p
        for p in names[:].split("\0")
        if p.upper().startswith("USB\\VID_1CA6&PID_3009\\")
    ]
    if len(matches) != 1:
        raise ValueError("Connect a single SU66 Max to inspect its USB endpoint.")
    node, parent = w.ULONG(), w.ULONG()
    _check(cfg.CM_Locate_DevNodeW(ct.byref(node), matches[0], 0))
    port, length = w.ULONG(), w.ULONG(4)
    _check(
        cfg.CM_Get_DevNode_Registry_PropertyW(
            node, 0x1D, None, ct.byref(port), ct.byref(length), 0
        )
    )
    _check(cfg.CM_Get_Parent(ct.byref(parent), node, 0))
    parent_id = ct.create_unicode_buffer(201)
    _check(cfg.CM_Get_Device_IDW(parent, parent_id, len(parent_id), 0))
    hub_guid = ct.create_string_buffer(
        UUID("f18a0e88-c30c-11d0-8815-00a0c906bed8").bytes_le
    )
    _check(
        cfg.CM_Get_Device_Interface_List_SizeW(ct.byref(size), hub_guid, parent_id, 0)
    )
    names = ct.create_unicode_buffer(size.value)
    _check(cfg.CM_Get_Device_Interface_ListW(hub_guid, parent_id, names, size, 0))
    if not names.value:
        raise ValueError("Windows could not resolve the keyboard's parent USB hub.")
    return names.value, port.value


@contextmanager
def _hub_reader(path):
    kernel = ct.WinDLL("kernel32", use_last_error=True)
    kernel.CreateFileW.argtypes = [
        w.LPCWSTR,
        w.DWORD,
        w.DWORD,
        w.LPVOID,
        w.DWORD,
        w.DWORD,
        w.HANDLE,
    ]
    kernel.CreateFileW.restype = w.HANDLE
    # FILE_ANY_ACCESS descriptor queries need no read or write access to the hub.
    handle = kernel.CreateFileW(path, 0, 3, None, 3, 0, None)
    if handle == w.HANDLE(-1).value:
        raise ct.WinError(ct.get_last_error())
    handle = w.HANDLE(handle)

    def query(code, request, capacity):
        buffer = ct.create_string_buffer(request, capacity)
        used = w.DWORD()
        if not kernel.DeviceIoControl(
            handle, code, buffer, capacity, buffer, capacity, ct.byref(used), None
        ):
            raise ct.WinError(ct.get_last_error())
        return buffer.raw[: used.value]

    try:
        yield query
    finally:
        kernel.CloseHandle(handle)


def keyboard_endpoints(config, connection, interfaces):
    """Match keyboard HID collections to open interrupt IN pipes, excluding vendor HID."""
    if len(connection) < 35 or struct.unpack_from("<HH", connection, 12) != (
        0x1CA6,
        0x3009,
    ):
        raise ValueError("The keyboard changed during the USB check.")
    if len(config) < 9 or config[1] != 2 or config[5] != connection[22]:
        raise ValueError("The hub did not return the keyboard's active configuration.")
    pipes = struct.unpack_from("<I", connection, 27)[0]
    active = {
        connection[i + 2]: connection[i + 6]
        for i in range(35, min(len(connection) - 10, 35 + pipes * 11), 11)
        if connection[i : i + 2] == b"\x07\x05" and connection[i + 3] & 3 == 3
    }
    keyboard = False
    endpoints = []
    i = 0
    while i + 2 <= len(config):
        length, kind = config[i : i + 2]
        if length < 2 or i + length > len(config):
            break
        descriptor = config[i : i + length]
        if kind == 4:
            keyboard = (
                length >= 9
                and descriptor[3] == 0
                and descriptor[5] == 3
                and (descriptor[6:8] == b"\x01\x01" or descriptor[2] in interfaces)
            )
        if (
            keyboard
            and kind == 5
            and length >= 7
            and descriptor[2] & 128
            and descriptor[3] & 3 == 3
        ):
            address, interval = descriptor[2], descriptor[6]
            if active.get(address) == interval and interval:
                speed = connection[23]
                if speed in (0, 1):
                    micros = 1000 * interval
                elif speed == 2 and interval <= 16:
                    micros = 125 * (1 << (interval - 1))
                else:
                    raise ValueError("Unsupported USB speed or interrupt interval.")
                endpoints.append({"intervalUs": micros, "endpoint": address & 15})
        i += length
    if not endpoints:
        raise ValueError(
            "Windows did not return an active keyboard interrupt endpoint."
        )
    return {
        "pipes": endpoints,
        "address": struct.unpack_from("<H", connection, 25)[0],
        "speed": ("Low-speed", "Full-speed", "High-speed")[connection[23]],
    }


def inspect_endpoint():
    import hid

    try:
        path, port = _keyboard_port()
        with _hub_reader(path) as query:
            connection = query(0x220448, struct.pack("<I", port), 512)

            # GET_DESCRIPTOR for configuration 0, first its header, then the exact body.
            def config(length):
                request = struct.pack("<IBBHHH", port, 0x80, 6, 0x0200, 0, length)
                return query(0x220410, request, len(request) + length)[len(request) :]

            header = config(9)
            if len(header) != 9:
                raise ValueError("Windows returned an incomplete USB descriptor.")
            interfaces = {
                device["interface_number"]
                for device in hid.enumerate(0x1CA6, 0x3009)
                if device["usage_page"] == 1 and device["usage"] == 6
            }
            return keyboard_endpoints(
                config(struct.unpack_from("<H", header, 2)[0]), connection, interfaces
            )
    except (OSError, ValueError) as error:
        return {"reason": str(error)}
