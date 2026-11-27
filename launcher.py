import argparse
import json
import threading
import time
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from studio import Studio

ROOT = Path(__file__).resolve().parent
ASSETS = {"/": ("index.html", "text/html"), "/studio.css": ("studio.css", "text/css")}
ASSETS["/motion.css"] = ("motion.css", "text/css")
for script in (
    "studio",
    "motion",
    "advanced",
    "hardware",
    "shell",
    "vendor-profile",
    "vendor-sdk",
):
    ASSETS[f"/{script}.js"] = (f"{script}.js", "text/javascript")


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
        except (BrokenPipeError, ConnectionResetError):
            pass

    def local(self):
        return self.headers.get("Host") == self.server.host

    def do_GET(self):
        if not self.local():
            return self.reply(403, "text/plain", b"Local access only")
        if self.path == "/identity":
            return self.reply(200, "text/plain", b"Switchboard SU66 Max")
        if self.path == "/alive":
            self.server.last_seen = time.monotonic()
            return self.reply(200, "text/plain", b"ok")
        asset = ASSETS.get(self.path)
        if not asset or not (ROOT / asset[0]).is_file():
            return self.reply(404, "text/plain", b"Not found")
        self.server.last_seen = time.monotonic()
        self.reply(200, asset[1], (ROOT / asset[0]).read_bytes())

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
                b'{"error":"Open the local Switchboard web app."}',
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


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--no-browser", action="store_true")
    args.add_argument("--port", type=int, default=37666)
    options = args.parse_args()
    url = f"http://127.0.0.1:{options.port}/"
    try:
        server = ThreadingHTTPServer(("127.0.0.1", options.port), Handler)
    except OSError:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with opener.open(url + "identity", timeout=1) as response:
                if response.read(100) == b"Switchboard SU66 Max":
                    if not options.no_browser:
                        webbrowser.open(url)
                    return
        except OSError:
            pass
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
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
