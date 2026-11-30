import argparse
import hashlib
import json
import select
import socket
import sys
import threading
import time
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from uuid import UUID
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

if getattr(sys, "frozen", False):
    ROOT = Path(sys._MEIPASS)
else:
    ROOT = Path(__file__).resolve().parents[1]
    # The same flat modules are loaded by Pyodide and the packaged desktop app.
    sys.path.insert(0, str(ROOT / "protocol"))

from studio import Studio

UI = ROOT / "ui"
ASSETS = {"/": (UI / "index.html", "text/html")}
for folder, pattern, mime in (
    ("styles", "*.css", "text/css"),
    ("scripts", "*.js", "text/javascript"),
    ("vendor", "*.js", "text/javascript"),
    ("assets", "*.webp", "image/webp"),
    ("assets", "*.woff2", "font/woff2"),
):
    for path in (UI / folder).glob(pattern):
        ASSETS["/" + path.name] = (path, mime)
for path in (ROOT / "desktop").glob("*.js"):
    ASSETS["/" + path.name] = (path, "text/javascript")


def installed_build():
    if getattr(sys, "frozen", False):
        with Path(sys.executable).open("rb") as binary:
            return hashlib.file_digest(binary, "sha256").hexdigest()[:12]
    files = {path for path, _ in ASSETS.values()}
    files.update((ROOT / "protocol").glob("*.py"))
    files.add(Path(__file__).resolve())
    digest = hashlib.sha256()
    for path in sorted(files):
        digest.update(path.relative_to(ROOT).as_posix().encode() + b"\0" + path.read_bytes())
    return digest.hexdigest()[:12]


RUNNING_BUILD = installed_build()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, mime, data):
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        )
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def local(self):
        return self.headers.get("Host") == self.server.host

    def do_GET(self):
        if not self.local():
            return self.reply(403, "text/plain", b"Local access only")
        if self.path == "/identity":
            return self.reply(200, "text/plain", b"SU66 Max Utility")
        if self.path == "/running-build":
            return self.reply(200, "text/plain", RUNNING_BUILD.encode())
        if self.path == "/release.json":
            try:
                build = installed_build()
            except OSError:
                return self.reply(503, "text/plain", b"Installed copy unavailable")
            return self.reply(
                200,
                "application/json",
                json.dumps(
                    {
                        "product": "su66-max-utility",
                        "edition": "desktop",
                        "build": build,
                    }
                ).encode(),
            )
        if self.path == "/alive":
            self.server.last_seen = time.monotonic()
            return self.reply(200, "text/plain", b"ok")
        if self.path.startswith("/launcher-session/") and isinstance(self.server, UtilityServer):
            return self.launcher_session()
        asset = ASSETS.get(self.path)
        if not asset or not asset[0].is_file():
            return self.reply(404, "text/plain", b"Not found")
        self.server.last_seen = time.monotonic()
        content = asset[0].read_bytes()
        if self.path == "/":
            meta = f'<meta name="su66-build" content="{RUNNING_BUILD}">'
            if isinstance(self.server, UtilityServer):
                meta += '<script defer src="/launcher-client.js"></script>'
            content = content.replace(b"<head>", b"<head>" + meta.encode(), 1)
        self.reply(200, asset[1], content)

    def launcher_session(self):
        client = self.path.removeprefix("/launcher-session/")
        try:
            if str(UUID(client)) != client or self.headers.get("Sec-Fetch-Site") != "same-origin":
                raise ValueError
        except ValueError:
            return self.reply(403, "text/plain", b"Open the local utility.")
        with self.server.condition:
            if self.server.closing or client in self.server.clients:
                return self.reply(409, "text/plain", b"Launcher session unavailable.")
            self.server.clients.add(client)
        try:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(b"data: ready\n\n")
            # A closed tab makes the connection readable even while its browser sleeps.
            while not select.select([self.connection], [], [], 20)[0]:
                self.wfile.write(b": connected\n\n")
        except OSError:
            pass
        finally:
            with self.server.condition:
                self.server.clients.discard(client)

    def do_POST(self):
        if (
            not self.local()
            or self.path != "/api"
            or self.headers.get("Origin") != "http://" + self.server.host
            or self.headers.get("X-Switchboard") != "1"
            or self.headers.get_content_type() != "application/json"
        ):
            return self.reply(
                403,
                "application/json",
                b'{"error":"Open the local SU66 Max Utility."}',
            )
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 512_000:
                raise ValueError("Invalid request length.")
            request = json.loads(self.rfile.read(length))
            action, data = request["action"], request["data"]
            if not isinstance(action, str) or not isinstance(data, dict):
                raise ValueError("Invalid request.")
        except (TypeError, KeyError, ValueError):
            return self.reply(400, "application/json", b'{"error":"Invalid request."}')
        self.server.last_seen = time.monotonic()
        if isinstance(self.server, UtilityServer) and action == "quit_launcher":
            error = self.server.prepare_quit(data.get("client"))
            if error:
                return self.reply(409, "application/json", json.dumps({"error": error}).encode())
            self.reply(200, "application/json", b'{"closed":true}')
            self.server.quit_requested.set()
            # Wake handle_request() without waiting for its idle timeout.
            try:
                with socket.create_connection(self.server.server_address, timeout=1):
                    pass
            except OSError:
                pass
            return
        try:
            if isinstance(self.server, UtilityServer):
                result = self.server.device_request(action, data)
            else:
                result = self.server.studio.request(action, data)
        except Exception as error:
            result = {"error": str(error) or "The device operation failed."}
        self.reply(200, "application/json", json.dumps(result).encode())


class UtilityServer(ThreadingHTTPServer):
    allow_reuse_address = not hasattr(socket, "SO_EXCLUSIVEADDRUSE")

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.condition = threading.Condition()
        self.clients = set()
        self.pending = 0
        self.closing = False
        self.quit_requested = threading.Event()

    def device_request(self, action, data):
        with self.condition:
            if self.closing:
                return {"error": "The launcher is closing."}
            self.pending += 1
        try:
            return self.studio.request(action, data)
        finally:
            with self.condition:
                self.pending -= 1
                self.condition.notify_all()

    def prepare_quit(self, client):
        with self.condition:
            if not isinstance(client, str) or client not in self.clients:
                return "Reopen the local utility to quit the launcher."
            if len(self.clients) > 1:
                return "Close the other utility tabs after saving their edits, then try again."
            if self.closing:
                return "The launcher is already closing."
            self.closing = True
            self.condition.wait_for(lambda: not self.pending)
        try:
            self.studio._board.close()
        except OSError:
            with self.condition:
                self.closing = False
            return "The keyboard is still busy. Finish the current operation and try again."
        return None

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def read_peer(port, path):
    peer = HTTPConnection("127.0.0.1", port, timeout=0.15)
    try:
        peer.connect()
        peer.sock.settimeout(1)
        peer.request("GET", path)
        response = peer.getresponse()
        return response.read(100) if response.status == 200 else None
    except (HTTPException, OSError):
        return None
    finally:
        peer.close()


def show_notice(message):
    if sys.platform == "win32" and getattr(sys, "frozen", False):
        import ctypes

        ctypes.windll.user32.MessageBoxW(None, message, "SU66 Max Utility", 0x40)
    else:
        print(message, file=sys.stderr)


def has_launcher(port):
    return read_peer(port, "/identity") == b"SU66 Max Utility"


def reuse_launcher(port, no_browser):
    if not no_browser:
        if read_peer(port, "/running-build") == RUNNING_BUILD.encode():
            webbrowser.open(f"http://127.0.0.1:{port}/")
        else:
            show_notice(
                "Another version is already using the keyboard. Finish saving your edits "
                "and choose Quit launcher in its Updates screen. Older versions exit "
                "about five minutes after you close all their tabs. Then open this launcher again."
            )


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--no-browser", action="store_true")
    args.add_argument("--port", type=int, default=37666)
    options = args.parse_args()
    ports = range(options.port, min(65536, options.port + 4))
    # Empty loopback ports can each take 150 ms to answer on Windows.
    with ThreadPoolExecutor(max_workers=4) as probes:
        for port, running in zip(ports, probes.map(has_launcher, ports)):
            if running:
                reuse_launcher(port, options.no_browser)
                return
    for port in ports:
        try:
            server = UtilityServer(("127.0.0.1", port), Handler)
            break
        except OSError:
            if has_launcher(port):
                reuse_launcher(port, options.no_browser)
                return
    else:
        message = "All local SU66 Max Utility ports are busy. Close the other local service and try again."
        if options.no_browser:
            args.exit(1, message + "\n")
        show_notice(message)
        return
    server.host = f"127.0.0.1:{server.server_port}"
    server.studio = Studio()
    server.last_seen = time.monotonic()
    server.timeout = 5
    if not options.no_browser:
        webbrowser.open("http://" + server.host + "/")
    try:
        while not server.quit_requested.is_set() and (time.monotonic() - server.last_seen < 300 or threading.active_count() > 1):
            server.handle_request()
    finally:
        server.server_close()
        server.studio._board.close()


if __name__ == "__main__":
    main()
