#!/usr/bin/env python3
"""Local demo server for Faceplate (faceplate-plugin-ui-kit).

Serves the repository root and accepts POST /save/<name> from this machine only,
writing the body to media/<name>. The demo page uses that to save the showcase
reel it records. Usage: python3 tools/serve.py [port]
"""
import http.server, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MEDIA = os.path.join(ROOT, "media")
LIMIT = 300 * 1024 * 1024


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        match = re.fullmatch(r"/save/([A-Za-z0-9_-][A-Za-z0-9_.-]{0,63})", self.path)
        length = int(self.headers.get("Content-Length", "0"))
        if not match or self.client_address[0] not in ("127.0.0.1", "::1") or length > LIMIT:
            self.send_error(403)
            return
        os.makedirs(MEDIA, exist_ok=True)
        with open(os.path.join(MEDIA, match.group(1)), "wb") as fh:
            remaining = length
            while remaining > 0:
                chunk = self.rfile.read(min(remaining, 1 << 20))
                if not chunk:
                    break
                fh.write(chunk)
                remaining -= len(chunk)
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8731
    print(f"Faceplate demo: http://127.0.0.1:{port}/")
    http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
