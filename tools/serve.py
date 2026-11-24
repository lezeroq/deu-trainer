"""Serves the built app for the local network: python3 tools/serve.py <directory> <address> <port>.

Like `python3 -m http.server`, but every answer says "no-cache", so a browser asks again before it uses its
copy. Without it a browser mixes old and new modules after an update (plain HTTP has no service worker).
"""

import functools
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


def main() -> None:
    directory, address, port = sys.argv[1], sys.argv[2], int(sys.argv[3])
    handler = functools.partial(Handler, directory=directory)
    ThreadingHTTPServer((address, port), handler).serve_forever()


if __name__ == "__main__":
    main()
