"""hidapi calls used by Board, backed by the browser's authorised vendor collection."""

import json
import browser_usb
from pyodide.ffi import JsException, run_sync


def wait(promise):
    try:
        return run_sync(promise)
    except JsException as error:
        raise OSError(str(error.message)) from error


def enumerate(vid, pid):
    return json.loads(wait(browser_usb.devices(vid, pid)))


class device:
    def open_path(self, path):
        self.nonblocking = False
        wait(browser_usb.open_device(path))

    def set_nonblocking(self, enabled):
        self.nonblocking = enabled

    def write(self, data):
        wait(browser_usb.send(data[0], memoryview(data)[1:].hex()))
        return len(data)

    def read(self, size, timeout=0):
        data = browser_usb.poll() if self.nonblocking else wait(browser_usb.read(timeout))
        return bytes.fromhex(data)[:size]

    def close(self):
        wait(browser_usb.close_device())
