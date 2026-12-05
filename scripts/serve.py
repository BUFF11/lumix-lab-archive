"""Small static server with cache headers for the LUMIX Lab archive.

Usage:
    python scripts/serve.py [port]

Why not `python -m http.server`:
- ThreadingHTTPServer serves the many sample images in parallel.
- Long-lived cache headers let Cloudflare / the browser cache images and zips.
- HTML stays revalidated, so editing index.html does not require a hard refresh.
"""

from __future__ import annotations

import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080

CACHE_IMMUTABLE = ("/assets/luts/", "/assets/creators/", "/assets/img/", "/downloads/")
CACHE_SHORT = (".css", ".js")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self) -> None:
        path = self.path.split("?", 1)[0]
        if path.startswith(CACHE_IMMUTABLE):
            self.send_header("Cache-Control", "public, max-age=604800, immutable")
        elif path.endswith(CACHE_SHORT):
            self.send_header("Cache-Control", "public, max-age=300")
        elif path.endswith(".html") or path == "/":
            self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, fmt: str, *args) -> None:
        if args and str(args[0]).startswith("GET /assets/"):
            return
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


def main() -> None:
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"LUMIX Lab Archive: http://127.0.0.1:{PORT}/")
    print("手机同一 Wi-Fi 用电脑局域网 IP 访问；Ctrl+C 停止。")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()