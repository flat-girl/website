"""Loopback preview and download endpoints for the header card editor."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
import webbrowser

ASSETS = Path(__file__).resolve().parent


def serve(initial, preview, sheet, template, styles):
    class Handler(BaseHTTPRequestHandler):
        def reply(self, body, kind, status=200):
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/":
                self.reply((ASSETS / "index.html").read_bytes(), "text/html; charset=utf-8")
            elif self.path == "/editor.js":
                self.reply((ASSETS / "editor.js").read_bytes(), "text/javascript; charset=utf-8")
            elif self.path == "/editor.css":
                self.reply((ASSETS / "editor.css").read_bytes(), "text/css")
            elif self.path == "/template":
                self.reply(json.dumps(template).encode(), "application/json")
            elif self.path == "/design":
                self.reply(json.dumps(initial).encode(), "application/json")
            elif self.path == "/gallery":
                entries = [{"key": key, "label": key.replace("-", " ").title()} for key in styles]
                self.reply(json.dumps(entries).encode(), "application/json")
            elif self.path.startswith("/samples/") and self.path[9:] in styles:
                sample = ASSETS / ".samples" / (self.path[9:] + ".png")
                if sample.is_file():
                    self.reply(sample.read_bytes(), "image/png")
                else:
                    self.send_error(404)
            else:
                self.send_error(404)

        def do_POST(self):
            if self.path not in ("/preview", "/sheet.pdf"):
                return self.send_error(404)
            if self.headers.get_content_type() != "application/json":
                return self.send_error(415)
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 32 * 1024 * 1024:
                    return self.send_error(413)
                design = json.loads(self.rfile.read(size))
                if self.path == "/preview":
                    self.reply(preview(design), "image/svg+xml")
                else:
                    self.reply(sheet(design), "application/pdf")
            except ValueError as exc:
                self.reply(str(exc).encode(), "text/plain", 400)
            except (subprocess.SubprocessError, OSError) as exc:
                self.reply(f"Render failed: {exc}".encode(), "text/plain", 500)

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        address = f"http://127.0.0.1:{server.server_port}/"
        print(f"{template['name']} editor: {address}\nPress Control-C to close.", flush=True)
        webbrowser.open(address)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
