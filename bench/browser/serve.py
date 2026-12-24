#!/usr/bin/env python3
"""Static file server that also records benchmark results.

Chrome headless with --virtual-time-budget does not advance
performance.now() with real work, so a benchmark must run in real time and
report its result back over HTTP. This server logs every /r?data=... request
to result.json next to this script.
"""
import http.server
import json
import os
import socketserver
import urllib.parse

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "result.json")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/r":
            q = urllib.parse.parse_qs(parsed.query)
            payload = q.get("data", ["{}"])[0]
            with open(OUT, "w") as f:
                f.write(payload)
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    with socketserver.ThreadingTCPServer(("127.0.0.1", int(os.environ.get("BENCH_PORT", "8792"))), Handler) as s:
        s.allow_reuse_address = True
        s.serve_forever()
