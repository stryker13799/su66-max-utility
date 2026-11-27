import argparse
import hashlib
import json
import socket
import sys
import threading
import time
import webbrowser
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
        asset = ASSETS.get(self.path)
        if not asset or not asset[0].is_file():
            return self.reply(404, "text/plain", b"Not found")
        self.server.last_seen = time.monotonic()
        content = asset[0].read_bytes()
        if self.path == "/":
            meta = f'<meta name="su66-build" content="{RUNNING_BUILD}">'
            content = content.replace(b"<head>", b"<head>" + meta.encode(), 1)
        self.reply(200, asset[1], content)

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
        try:
            result = self.server.studio.request(action, data)
        except Exception as error:
            result = {"error": str(error) or "The device operation failed."}
        self.reply(200, "application/json", json.dumps(result).encode())


class UtilityServer(ThreadingHTTPServer):
    allow_reuse_address = not hasattr(socket, "SO_EXCLUSIVEADDRUSE")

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


def reuse_launcher(port, no_browser):
    if read_peer(port, "/identity") != b"SU66 Max Utility":
        return False
    if not no_browser:
        if read_peer(port, "/running-build") == RUNNING_BUILD.encode():
            webbrowser.open(f"http://127.0.0.1:{port}/")
        else:
            show_notice(
                "Another version is already using the keyboard. Finish saving your edits "
                "and close all SU66 Max Utility tabs. The previous launcher exits after "
                "about five minutes. Then open this launcher again."
            )
    return True


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--no-browser", action="store_true")
    args.add_argument("--port", type=int, default=37666)
    options = args.parse_args()
    ports = range(options.port, min(65536, options.port + 4))
    if any(reuse_launcher(port, options.no_browser) for port in ports):
        return
    for port in ports:
        try:
            server = UtilityServer(("127.0.0.1", port), Handler)
            break
        except OSError:
            if reuse_launcher(port, options.no_browser):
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
        while time.monotonic() - server.last_seen < 300 or threading.active_count() > 1:
            server.handle_request()
    finally:
        server.server_close()
        server.studio._board.close()


if __name__ == "__main__":
    main()
