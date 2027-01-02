#!/usr/bin/env python3
"""发布前生成 OJ Timer 边界情况的界面截图。

使用 tests/preview.html 的 ?edge=<场景>&edgetest=1，在本地起临时 HTTP 服务，
用无头 Chrome/Edge 同时导出 DOM 与截图。每个场景都会校验对应提示文案、可见性
与横向溢出；夹具失败时仍会生成其他场景并返回非零退出码。
"""

from __future__ import annotations

import argparse
import functools
import html
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parent.parent

SCENARIOS = [
    {
        "name": "gist-2401-sync",
        "edge": "gist-2401",
        "query": {"view": "settings", "scrollid": "syncLimitNote"},
        "desc": "Gist 2401 条：接近 3000 条同步上限提示，未触发容量警告",
    },
    {
        "name": "gist-3005-capacity",
        "edge": "gist-3005",
        "query": {"view": "settings", "scrollid": "historyCapRow"},
        "desc": "Gist 3005 条：超过同步与备份保留上限的警告 + 归档旧记录入口",
    },
    {
        "name": "gist-3005-sync",
        "edge": "gist-3005",
        "query": {"view": "settings", "scrollid": "syncLimitNote"},
        "desc": "Gist 3005 条：同步只包含最近 3000 条的提示",
    },
    {
        "name": "gist-3005-full-quota",
        "edge": "gist-3005-full",
        "query": {"view": "settings", "scrollid": "historyFullNote"},
        "desc": "存储配额已满 + 超过 3000 条容量警告叠加",
    },
    {
        "name": "gist-3005-full-sync",
        "edge": "gist-3005-full",
        "query": {"view": "settings", "scrollid": "syncLimitNote"},
        "desc": "Gist 体积预算耗尽 + 3005 条同步限制提示",
    },
    {
        "name": "gist-budget-warn-sync",
        "edge": "gist-budget-warn",
        "query": {"view": "settings", "scrollid": "syncLimitNote"},
        "desc": "Gist 2600 条：接近上限 + 云端 Gist 八成体积预算警告",
    },
    {
        "name": "repo-3005-capacity",
        "edge": "repo-3005",
        "query": {"view": "settings", "scrollid": "historyCapRow"},
        "desc": "仓库 3005 条：使用备份措辞的容量警告（不写同步上限）",
    },
    {
        "name": "repo-3005-full",
        "edge": "repo-3005-full",
        "query": {"view": "settings", "scrollid": "historyFullNote"},
        "desc": "仓库 3005 条：存储配额已满与备份容量警告叠加，Gist 预算提示应隐藏",
    },
    {
        "name": "repo-3005-sync",
        "edge": "repo-3005",
        "query": {"view": "settings", "scrollid": "syncProvider"},
        "desc": "仓库同步：不显示 3000 条同步限制，保留仓库说明",
    },
    {
        "name": "records-detail-3005",
        "edge": "records-detail-3005",
        "query": {"view": "history", "mode": "detail"},
        "desc": "记录页明细：3005 条时只渲染最近 40 条，页头显示总条数",
    },
    {
        "name": "records-stats-3005",
        "edge": "records-stats-3005",
        "query": {"view": "history", "mode": "stats"},
        "desc": "记录页统计：3005 条记录下的图表与平台分布",
    },
    {
        "name": "records-stats-platform-3005",
        "edge": "records-stats-platform-3005",
        "query": {"view": "history", "mode": "stats"},
        "desc": "记录页统计：3005 条记录下选中 Codeforces 后的单平台统计与最近 AC",
    },
    {
        "name": "gist-error-3005",
        "edge": "gist-error-3005",
        "query": {"view": "settings", "scrollid": "syncProvider"},
        "desc": "Gist 3005 条：同步失败状态与下次同步提示",
    },
    {
        "name": "gist-no-token",
        "edge": "gist-no-token",
        "query": {"view": "settings", "scrollid": "syncProvider"},
        "desc": "Gist 已绑定但本机缺少 Token：重新输入提示与自动同步提示",
    },
    {
        "name": "gist-unconnected",
        "edge": "gist-unconnected",
        "query": {"view": "settings", "scrollid": "syncProvider"},
        "desc": "Gist 未绑定：自动同步提示为连接 Gist 后生效",
    },
    {
        "name": "repo-unconnected",
        "edge": "repo-unconnected",
        "query": {"view": "settings", "scrollid": "syncProvider"},
        "desc": "仓库未绑定：自动同步提示为连接 GitHub 仓库后生效",
    },
    {
        "name": "gist-3005-capacity-en",
        "edge": "gist-3005",
        "query": {"view": "settings", "scrollid": "historyCapRow", "lang": "en"},
        "desc": "英文界面：3005 条容量警告与归档按钮",
    },
    {
        "name": "gist-3005-sync-en",
        "edge": "gist-3005",
        "query": {"view": "settings", "scrollid": "syncLimitNote", "lang": "en"},
        "desc": "英文界面：3005 条同步限制提示换行",
    },
]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):  # noqa: A002 - stdlib signature
        pass


def find_browser(explicit: str | None) -> Path:
    if explicit:
        path = Path(explicit)
        if path.is_file():
            return path
        raise SystemExit(f"找不到浏览器：{explicit}")
    env = os.environ.get("OJ_PREVIEW_BROWSER")
    if env:
        path = Path(env)
        if path.is_file():
            return path
        raise SystemExit(f"OJ_PREVIEW_BROWSER 指向的文件不存在：{env}")
    candidates: list[Path] = []
    if os.name == "nt":
        for base in (os.environ.get("PROGRAMFILES(X86)"), os.environ.get("PROGRAMFILES"), os.environ.get("LOCALAPPDATA")):
            if not base:
                continue
            candidates.append(Path(base) / "Microsoft/Edge/Application/msedge.exe")
            candidates.append(Path(base) / "Google/Chrome/Application/chrome.exe")
    else:
        for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable"):
            found = shutil.which(name)
            if found:
                candidates.append(Path(found))
        candidates.extend([
            Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
            Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
        ])
    for path in candidates:
        if path.is_file():
            return path
    raise SystemExit("找不到 Chrome/Edge；请用 --browser 或 OJ_PREVIEW_BROWSER 指定路径。")


def read_version() -> str:
    for rel in ("version-name.txt", "manifest.json"):
        path = ROOT / rel
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8").strip()
        if rel.endswith(".json"):
            try:
                data = json.loads(text)
                return str(data.get("version") or "unknown")
            except ValueError:
                pass
        else:
            return text or "unknown"
    return "unknown"


def png_size(path: Path) -> tuple[int, int]:
    try:
        with path.open("rb") as fh:
            head = fh.read(24)
        if len(head) >= 24 and head[:8] == b"\x89PNG\r\n\x1a\n":
            return struct.unpack(">II", head[16:24])
    except OSError:
        pass
    return (0, 0)


def extract_title(dom: str) -> str:
    match = re.search(r"<title[^>]*>(.*?)</title>", dom, re.S | re.I)
    if not match:
        return ""
    return html.unescape(re.sub(r"\s+", " ", match.group(1))).strip()


def build_url(base: str, version: str, scenario: dict) -> str:
    query = {"edge": scenario["edge"], "edgetest": "1", "version": version, "doc": "1"}
    query.update(scenario.get("query") or {})
    return base + "?" + urlencode(query)


def render_index(out: Path, version: str, generated_at: str, browser: Path, results: list[dict]) -> None:
    passed = sum(1 for item in results if item["status"] == "pass")
    cards = []
    for item in results:
        ok = item["status"] == "pass"
        badge = "PASS" if ok else "FAIL"
        tone = "#8fbf8f" if ok else "#e0736a"
        cards.append(f"""
      <article class="card">
        <a class="shot" href="{html.escape(item['file'])}"><img src="{html.escape(item['file'])}" alt="{html.escape(item['desc'])}" loading="lazy"></a>
        <div class="meta">
          <div class="head"><strong>{html.escape(item['name'])}</strong><span style="color:{tone}">{badge}</span></div>
          <p>{html.escape(item['desc'])}</p>
          <p class="small">edge={html.escape(item['edge'])} · {item['width']}×{item['height']} · {item['bytes']} bytes</p>
          <p class="small title">{html.escape(item.get('title') or '')}</p>
        </div>
      </article>""")
    page = f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>OJ Timer 边界界面预览 · {html.escape(version)}</title>
<style>
  :root {{ color-scheme: dark; }}
  body {{ margin: 0; padding: 24px; background: #1d1d26; color: #f1f0f5; font: 14px/1.5 -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; }}
  h1 {{ margin: 0 0 6px; font-size: 20px; }}
  .summary {{ margin: 0 0 22px; color: #b9b7c6; font-size: 12px; }}
  .summary code {{ background: #2c2c38; padding: 2px 6px; border-radius: 4px; }}
  .grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 18px; }}
  .card {{ background: #272733; border: 2px solid #3d3d4d; border-radius: 6px; overflow: hidden; }}
  .shot {{ display: block; background: #23232d; text-align: center; }}
  .shot img {{ display: block; width: 100%; height: auto; }}
  .meta {{ padding: 10px 12px 12px; }}
  .head {{ display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }}
  .meta p {{ margin: 6px 0 0; font-size: 12px; color: #cfcdd9; }}
  .meta .small {{ font-size: 10px; color: #9c9aad; overflow-wrap: anywhere; }}
  .meta .title {{ color: #8f8ca2; }}
</style>
</head>
<body>
  <h1>OJ Timer 边界界面预览 v{html.escape(version)}</h1>
  <p class="summary">生成于 {html.escape(generated_at)} · {passed}/{len(results)} 个场景通过 DOM 断言 · 浏览器 {html.escape(browser.name)}<br>
  重新生成：<code>python scripts/edge_previews.py</code></p>
  <div class="grid">{''.join(cards)}
  </div>
</body>
</html>
"""
    (out / "index.html").write_text(page, encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="生成 OJ Timer 发布前边界界面截图")
    parser.add_argument("--browser", help="Chrome/Edge 可执行文件路径")
    parser.add_argument("--out", default="dist/edge-previews", help="输出目录（默认 dist/edge-previews）")
    parser.add_argument("--only", action="append", default=[], help="只生成指定名称的场景，可重复")
    parser.add_argument("--window-size", default="400x760", help="截图窗口大小，默认 400x760")
    parser.add_argument("--budget", type=int, default=5000, help="Chrome 虚拟时间预算（毫秒）")
    parser.add_argument("--timeout", type=int, default=90, help="单个场景超时（秒）")
    args = parser.parse_args()

    browser = find_browser(args.browser)
    version = read_version()
    out = Path(args.out)
    if not out.is_absolute():
        out = ROOT / out
    out.mkdir(parents=True, exist_ok=True)
    scenarios = SCENARIOS
    if args.only:
        wanted = set(args.only)
        scenarios = [item for item in SCENARIOS if item["name"] in wanted]
        missing = wanted - {item["name"] for item in scenarios}
        if missing:
            raise SystemExit("未知场景：" + ", ".join(sorted(missing)))
    try:
        width, height = (int(part) for part in args.window_size.lower().split("x", 1))
    except (ValueError, TypeError):
        raise SystemExit("--window-size 格式应为 400x760")

    handler = functools.partial(QuietHandler, directory=str(ROOT))
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{port}/tests/preview.html"
    results: list[dict] = []
    started = time.time()
    print(f"浏览器：{browser}")
    print(f"输出目录：{out}")
    print(f"版本：{version}")
    try:
        with tempfile.TemporaryDirectory(prefix="oj-edge-previews-") as profile_dir:
            for scenario in scenarios:
                url = build_url(base, version, scenario)
                png = out / f"{scenario['name']}.png"
                if png.exists():
                    try:
                        png.unlink()
                    except OSError:
                        pass
                cmd = [
                    str(browser),
                    "--headless=new",
                    "--disable-gpu",
                    "--disable-extensions",
                    "--hide-scrollbars",
                    "--no-first-run",
                    "--no-default-browser-check",
                    f"--user-data-dir={profile_dir}",
                    f"--window-size={width},{height}",
                    "--force-device-scale-factor=1",
                    f"--virtual-time-budget={args.budget}",
                    "--dump-dom",
                    f"--screenshot={png}",
                    url,
                ]
                item = {
                    "name": scenario["name"],
                    "edge": scenario["edge"],
                    "desc": scenario["desc"],
                    "file": png.name,
                    "url": url,
                    "status": "fail",
                    "title": "",
                    "width": 0,
                    "height": 0,
                    "bytes": 0,
                    "error": "",
                }
                try:
                    proc = subprocess.run(
                        cmd,
                        cwd=str(ROOT),
                        capture_output=True,
                        text=True,
                        encoding="utf-8",
                        errors="replace",
                        timeout=args.timeout,
                    )
                    dom = proc.stdout or ""
                    item["title"] = extract_title(dom)
                    if proc.returncode != 0:
                        item["error"] = f"exit={proc.returncode} stderr={(proc.stderr or '').strip()[:300]}"
                    elif not png.is_file():
                        item["error"] = "截图文件未生成"
                    elif not item["title"].startswith("EDGE_UI_PASS"):
                        item["error"] = "DOM 断言未通过"
                    else:
                        item["status"] = "pass"
                    if png.is_file():
                        item["bytes"] = png.stat().st_size
                        item["width"], item["height"] = png_size(png)
                except subprocess.TimeoutExpired:
                    item["error"] = f"超时（{args.timeout}s）"
                except OSError as exc:
                    item["error"] = str(exc)
                results.append(item)
                flag = "PASS" if item["status"] == "pass" else "FAIL"
                print(f"[{flag}] {item['name']}: {item['title'] or item['error']}")
    finally:
        httpd.shutdown()
        httpd.server_close()

    generated_at = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
    report = {
        "version": version,
        "generatedAt": generated_at,
        "browser": str(browser),
        "window": {"width": width, "height": height},
        "elapsedSeconds": round(time.time() - started, 1),
        "passed": sum(1 for item in results if item["status"] == "pass"),
        "failed": sum(1 for item in results if item["status"] != "pass"),
        "scenarios": results,
    }
    (out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    render_index(out, version, generated_at, browser, results)
    print(f"通过 {report['passed']} / {len(results)}，报告：{out / 'report.json'}")
    print(f"索引：{out / 'index.html'}")
    return 0 if report["failed"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
