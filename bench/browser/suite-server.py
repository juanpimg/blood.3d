#!/usr/bin/env python3
"""Static server for the three.js comparison suite with a POST /report sink.

The suite POSTs its raw JSON result to /report; the server writes it to
`suite-result.json` next to this file (in the temporary work directory).
"""
import http.server
import json
import os
import socketserver

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "suite-result.json")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def do_POST(self):
        n = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(n)
        if self.path == "/report":
            with open(OUT, "w", encoding="utf-8") as f:
                f.write(body.decode("utf-8"))
        elif self.path == "/done":
            with open(os.path.join(ROOT, "done.flag"), "w", encoding="utf-8") as f:
                f.write("done\n")
        else:
            self.send_error(404)
            return
        self.send_response(204)
        self.end_headers()

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    port = int(os.environ.get("BENCH_PORT", "8792"))
    with socketserver.ThreadingTCPServer(("127.0.0.1", port), Handler) as s:
        s.allow_reuse_address = True
        s.serve_forever()
