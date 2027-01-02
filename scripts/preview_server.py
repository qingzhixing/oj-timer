#!/usr/bin/env python3
"""在本地 HTTP 服务上打开 OJ Timer 的界面预览页。

浏览器在 file:// 下会阻止 fetch 读取同目录的 popup 文件与运行期脚本，所以预览页
必须通过 HTTP 访问。脚本只监听本地回环地址，默认自动打开预览页。
"""

from __future__ import annotations

import argparse
import functools
import sys
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class PreviewHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000, help="端口，默认 8000")
    parser.add_argument("--host", default="127.0.0.1", help="监听地址，默认 127.0.0.1")
    parser.add_argument("--no-open", action="store_true", help="只启动服务，不自动打开浏览器")
    args = parser.parse_args()

    handler = functools.partial(PreviewHandler, directory=str(ROOT))
    try:
        server = ThreadingHTTPServer((args.host, args.port), handler)
    except OSError as err:
        print(f"无法监听 {args.host}:{args.port}：{err}", file=sys.stderr)
        print("请换一个端口，例如：python scripts/preview_server.py --port 8001", file=sys.stderr)
        return 1

    host = args.host
    if host in ("0.0.0.0", "::"):
        host = "127.0.0.1"
    base = f"http://{host}:{args.port}"
    preview_url = f"{base}/tests/preview.html"
    print(f"预览页：{preview_url}", flush=True)
    print(f"胶囊预览：{base}/tests/preview-pill.html", flush=True)
    print("按 Ctrl+C 停止。", flush=True)
    if not args.no_open:
        webbrowser.open(preview_url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止。")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
