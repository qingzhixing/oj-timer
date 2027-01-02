#!/usr/bin/env python3
"""Build localized store screenshots and promo art for OJ Timer.

Requires Google Chrome and Pillow. Run from the repository root:
    python store/build_assets.py
    python store/build_assets.py --lang en

The popup captures use tests/preview.html in doc mode; English captures pass
lang=en. Chinese assets go to store/assets/, English assets go to
store/assets/en/. Each folder gets 1280x800 store screenshots, 440x280 /
1400x560 promo art, an Edge 300x300 logo, and a 128x128 icon with the
recommended 16px transparent padding.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import tempfile
import urllib.parse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "store" / "assets"
ASSETS_EN = ASSETS / "en"
PREVIEW = ROOT / "tests" / "preview.html"
ICON = ROOT / "icons" / "icon128.png"

def repo_version() -> tuple[str, str]:
    """核心版本取自共用清单，完整版本（含 -rc.N）取自 version-name.txt。"""
    core = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["version"]
    name_file = ROOT / "version-name.txt"
    full = name_file.read_text(encoding="utf-8").strip() if name_file.is_file() else ""
    return core, full or core


VERSION, VERSION_NAME = repo_version()

BG = "#23232d"
GRID = "#2a2a36"
CARD = "#2d2d3a"
INK = "#f4f1ff"
MUTED = "#b9b4c9"
PURPLE = "#8a5cc4"
PURPLE_DARK = "#5e3a8e"
EDGE = "#413f54"
SHADOW = "#111119"
LIGHT = "#cbccd4"

FONT_BOLD = "C:/Windows/Fonts/msyhbd.ttc"
FONT_REG = "C:/Windows/Fonts/msyh.ttc"
FONT_UI_BOLD = "C:/Windows/Fonts/segoeuib.ttf"
FONT_UI = "C:/Windows/Fonts/segoeui.ttf"

SETTINGS_HEADING = {"zh": "跨设备同步", "en": "Cross-device sync"}

COPY = {
    "zh": {
        "header_sub": "OPEN JUDGE  ·  解题计时器",
        "screens": {
            "now": {
                "label": "FOCUS TIMER",
                "headline": "打开题目\n一键开始计时",
                "items": [
                    "六大 OJ 自动识别",
                    "手动开始，按平台可开自动计时",
                    "后台自动暂停，AC 自动记录",
                ],
                "out": "screenshot-1-now-1280x800.png",
            },
            "stats": {
                "label": "YOUR STATS",
                "headline": "解题统计\n一目了然",
                "items": [
                    "按平台或全部汇总 AC 数与用时",
                    "柱状图看每天节奏，分布看平台占比",
                    "时间范围从 24 小时到全部",
                ],
                "out": "screenshot-2-stats-1280x800.png",
            },
            "sync": {
                "label": "SYNC & ANALYSIS",
                "headline": "记录带上云端\n数据随时分析",
                "items": [
                    "填自己的 GitHub Token，同步到 Gist 或 GitHub 仓库",
                    "记录、计时、设置与难度缓存一起合并",
                    "按时间范围导出统计、分析与逐条记录",
                ],
                "out": "screenshot-3-sync-1280x800.png",
            },
        },
        "footer": "数据只存在本地  ·  无账号  ·  无遥测",
        "promo_small": {
            "headline": "自动计时，专注解题",
            "subline": "六大 OJ · 后台暂停 · AC 记录",
            "names": ["Codeforces", "AtCoder", "洛谷", "LeetCode", "牛客", "AcWing"],
            "footer": "v{VERSION}  ·  本地存储",
        },
        "promo_large": {
            "headline": "自动计时\n专注解题",
            "bullets": ["六大 OJ 自动识别", "后台暂停，回来继续", "AC 后自动写入记录"],
            "footer": "数据只存在本地  ·  无账号  ·  v{VERSION}",
        },
    },
    "en": {
        "header_sub": "OPEN JUDGE  ·  COMPETITIVE PROGRAMMING TIMER",
        "screens": {
            "now": {
                "label": "FOCUS TIMER",
                "headline": "Open a problem.\nStart the timer.",
                "items": [
                    "Recognizes six OJs automatically",
                    "Manual start; opt-in auto-start per platform",
                    "Auto-pause in background; AC auto-recorded",
                ],
                "out": "screenshot-1-now-1280x800.png",
            },
            "stats": {
                "label": "YOUR STATS",
                "headline": "Your stats,\nat a glance.",
                "items": [
                    "AC count and time by platform or overall",
                    "Daily rhythm chart and platform share",
                    "Time ranges from 24 hours to all time",
                ],
                "out": "screenshot-2-stats-1280x800.png",
            },
            "sync": {
                "label": "SYNC & ANALYSIS",
                "headline": "Records on every\ndevice you use.",
                "items": [
                    "Add your own GitHub token; sync to a Gist or GitHub repository",
                    "Records, timers, settings and ratings merge",
                    "Export stats, analysis and records for any range",
                ],
                "out": "screenshot-3-sync-1280x800.png",
            },
        },
        "footer": "Data stays local  ·  No account  ·  No telemetry",
        "promo_small": {
            "headline": "Time every problem.",
            "subline": "Six OJs · auto-pause · AC records",
            "names": ["Codeforces", "AtCoder", "Luogu", "LeetCode", "Nowcoder", "AcWing"],
            "footer": "v{VERSION}  ·  Local storage",
        },
        "promo_large": {
            "headline": "Time every\nproblem.",
            "bullets": ["Auto-detects six OJs", "Auto-pause, resume later", "AC writes a record"],
            "footer": "Data stays local  ·  No account  ·  v{VERSION}",
        },
    },
}


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def text_font(lang: str, bold: bool, size: int, use_ui: bool = False) -> ImageFont.FreeTypeFont:
    if lang == "en" or use_ui:
        return font(FONT_UI_BOLD if bold else FONT_UI, size)
    return font(FONT_BOLD if bold else FONT_REG, size)


def spaced(draw: ImageDraw.ImageDraw, xy, text: str, f, fill: str, tracking: int):
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=f, fill=fill)
        x += draw.textlength(ch, font=f) + tracking


def grid(draw: ImageDraw.ImageDraw, w: int, h: int, step: int = 64):
    for x in range(0, w, step):
        draw.line([(x, 0), (x, h)], fill=GRID)
    for y in range(0, h, step):
        draw.line([(0, y), (w, y)], fill=GRID)
    for x in range(0, w, step * 2):
        for y in range(0, h, step * 2):
            draw.rectangle([x - 2, y - 2, x + 2, y + 2], fill="#353542")


def popup_crop(path: Path) -> Image.Image:
    im = Image.open(path).convert("RGB")
    arr = np.asarray(im)
    mask = np.any(arr != np.array([35, 35, 45]), axis=2)
    ys, xs = np.where(mask)
    box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    crop = im.crop(box)
    if not (700 <= crop.width <= 760 and 920 <= crop.height <= 980):
        raise SystemExit(f"unexpected popup crop {crop.size} from {path}")
    return crop


def paste_popup(canvas: Image.Image, crop: Image.Image, x: int, y: int, h: int):
    w = round(crop.width * h / crop.height)
    popup = crop.resize((w, h), Image.LANCZOS)
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([x - 18, y + 40, x - 10, y + h - 40], fill=PURPLE)
    draw.rectangle([x + 14, y + 16, x + w + 22, y + h + 24], fill=SHADOW)
    draw.rectangle([x - 3, y - 3, x + w + 3, y + h + 3], fill=EDGE)
    canvas.paste(popup, (x, y))
    return w


def header(canvas: Image.Image, x: int, y: int, lang: str, size: int = 40):
    icon = Image.open(ICON).convert("RGBA").resize((size, size), Image.LANCZOS)
    canvas.alpha_composite(icon, (x, y))
    draw = ImageDraw.Draw(canvas)
    draw.text((x + size + 14, y - 2), "OJ TIMER", font=font(FONT_UI_BOLD, round(size * 0.72)), fill=INK)
    draw.text((x + size + 15, y + round(size * 0.92)), COPY[lang]["header_sub"],
              font=text_font(lang, False, round(size * 0.30)), fill=MUTED)


def bullets(draw: ImageDraw.ImageDraw, x: int, y: int, items, f, gap: int = 48):
    for i, text in enumerate(items):
        yy = y + i * gap
        draw.rectangle([x, yy + 8, x + 10, yy + 18], fill=PURPLE)
        draw.text((x + 26, yy), text, font=f, fill="#ded9ea")


def screenshot(lang: str, key: str, popup: Image.Image, out: Path):
    cfg = COPY[lang]["screens"][key]
    canvas = Image.new("RGBA", (1280, 800), BG)
    draw = ImageDraw.Draw(canvas)
    grid(draw, 1280, 800)
    draw.rectangle([0, 0, 6, 800], fill=PURPLE)
    header(canvas, 76, 58, lang, 42)
    spaced(draw, (78, 166), cfg["label"], font(FONT_UI_BOLD, 15), PURPLE, 4)
    draw.text((74, 196), cfg["headline"], font=text_font(lang, True, 56 if lang == "en" else 58),
              fill=INK, spacing=12)
    draw.rectangle([78, 360, 154, 366], fill=PURPLE)
    bullets(draw, 80, 406, cfg["items"], text_font(lang, False, 21 if lang == "en" else 23), 50)
    draw.text((80, 714), f"v{VERSION}", font=font(FONT_UI_BOLD, 15), fill=MUTED)
    draw.text((80, 740), COPY[lang]["footer"], font=text_font(lang, False, 15), fill="#8f8a9f")
    paste_popup(canvas, popup, 760, 74, 600)
    canvas.convert("RGB").save(out, optimize=True)
    print("wrote", out, canvas.size)


def promo_small(lang: str, icon: Image.Image, out: Path):
    cfg = COPY[lang]["promo_small"]
    canvas = Image.new("RGBA", (440, 280), BG)
    d = ImageDraw.Draw(canvas)
    grid(d, 440, 280, 40)
    d.rectangle([0, 0, 5, 280], fill=PURPLE)
    canvas.alpha_composite(icon.resize((60, 60), Image.LANCZOS), (22, 20))
    d.text((96, 18), "OJ TIMER", font=font(FONT_UI_BOLD, 30), fill=INK)
    d.text((98, 62), COPY[lang]["header_sub"], font=text_font(lang, False, 11), fill=MUTED)
    d.text((22, 104), cfg["headline"], font=text_font(lang, True, 28), fill=INK)
    d.rectangle([22, 146, 74, 150], fill=PURPLE)
    d.text((22, 164), cfg["subline"], font=text_font(lang, False, 13), fill="#ded9ea")
    for i, name in enumerate(cfg["names"]):
        col, row = i % 3, i // 3
        x, y = 22 + col * 133, 198 + row * 30
        d.rectangle([x, y, x + 124, y + 24], fill=CARD, outline="#3b3b4a")
        d.text((x + 8, y + 5), name, font=font(FONT_UI if name.isascii() else FONT_REG, 10), fill=MUTED)
    d.text((22, 260), cfg["footer"].format(VERSION=VERSION), font=text_font(lang, False, 9), fill="#7f7a8f")
    canvas.convert("RGB").save(out, optimize=True)
    print("wrote", out, canvas.size)


def promo_large(lang: str, icon: Image.Image, popup: Image.Image, out: Path):
    cfg = COPY[lang]["promo_large"]
    canvas = Image.new("RGBA", (1400, 560), BG)
    d = ImageDraw.Draw(canvas)
    grid(d, 1400, 560, 70)
    d.rectangle([0, 0, 7, 560], fill=PURPLE)
    d.rectangle([860, 0, 866, 560], fill="#2f2f3d")
    canvas.alpha_composite(icon.resize((72, 72), Image.LANCZOS), (78, 48))
    d.text((166, 40), "OJ TIMER", font=font(FONT_UI_BOLD, 46), fill=INK)
    d.text((168, 100), COPY[lang]["header_sub"], font=text_font(lang, False, 15), fill=MUTED)
    spaced(d, (80, 166), "AUTO TIMER FOR OPEN JUDGE", font(FONT_UI_BOLD, 12), PURPLE, 3)
    d.text((76, 194), cfg["headline"], font=text_font(lang, True, 70), fill=INK, spacing=10)
    d.rectangle([80, 388, 150, 394], fill=PURPLE)
    bullets(d, 82, 410, cfg["bullets"], text_font(lang, False, 20), 36)
    d.text((80, 526), cfg["footer"].format(VERSION=VERSION), font=text_font(lang, False, 12), fill="#8f8a9f")
    paste_popup(canvas, popup, 960, 30, 500)
    canvas.convert("RGB").save(out, optimize=True)
    print("wrote", out, canvas.size)


def icons(assets: Path):
    src = Image.open(ICON).convert("RGBA")
    assets.mkdir(parents=True, exist_ok=True)
    edge = src.resize((300, 300), Image.LANCZOS)
    edge.save(assets / "logo-edge-300x300.png", optimize=True)
    padded = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    padded.alpha_composite(src.resize((96, 96), Image.LANCZOS), (16, 16))
    padded.save(assets / "icon-128-store.png", optimize=True)
    print("wrote", assets / "logo-edge-300x300.png")
    print("wrote", assets / "icon-128-store.png")


def find_chrome() -> str:
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    for item in candidates:
        if Path(item).exists():
            return item
    raise SystemExit("Chrome not found")


def capture(lang: str, view: str, scrolltitle: str | None, tmp: Path, name: str, extra: str = "") -> Image.Image:
    locale = "en" if lang == "en" else "zh-CN"
    query = f"doc=1&view={view}&lang={locale}&version={urllib.parse.quote(VERSION_NAME)}" + extra
    if scrolltitle:
        query += "&scrolltitle=" + urllib.parse.quote(scrolltitle)
    url = PREVIEW.as_uri() + "?" + query
    shot = tmp / f"{name}.png"
    profile = tmp / f"profile-{name}"
    cmd = [
        find_chrome(), "--headless=new", "--disable-gpu", "--hide-scrollbars",
        "--force-device-scale-factor=2", "--window-size=500,700",
        "--virtual-time-budget=6000", "--allow-file-access-from-files",
        f"--user-data-dir={profile}", f"--screenshot={shot}", url,
    ]
    subprocess.run(cmd, check=True, capture_output=True)
    return popup_crop(shot)


def verify(assets: Path):
    expected = {
        "screenshot-1-now-1280x800.png": (1280, 800),
        "screenshot-2-stats-1280x800.png": (1280, 800),
        "screenshot-3-sync-1280x800.png": (1280, 800),
        "promo-small-440x280.png": (440, 280),
        "promo-large-1400x560.png": (1400, 560),
        "logo-edge-300x300.png": (300, 300),
        "icon-128-store.png": (128, 128),
    }
    for name, size in expected.items():
        got = Image.open(assets / name).size
        assert got == size, (name, got, size)
    print("all asset sizes verified:", assets)


def build_lang(lang: str, skip_capture: bool):
    assets = ASSETS if lang == "zh" else ASSETS_EN
    assets.mkdir(parents=True, exist_ok=True)
    icons(assets)
    icon = Image.open(ICON).convert("RGBA")
    tmp = Path(tempfile.mkdtemp(prefix=f"oj-store-{lang}-"))
    try:
        if skip_capture:
            now = popup_crop(Path("C:/Users/qingzhixing/AppData/Local/Temp/oj-store-now.png"))
            stats = popup_crop(Path("C:/Users/qingzhixing/AppData/Local/Temp/oj-store-stats.png"))
            sync = popup_crop(Path("C:/Users/qingzhixing/AppData/Local/Temp/oj-store-sync.png"))
        else:
            now = capture(lang, "now", None, tmp, f"{lang}-now")
            stats = capture(lang, "stats", None, tmp, f"{lang}-stats",
                            "&only=codeforces,atcoder,luogu,leetcode,nowcoder,acwing")
            sync = capture(lang, "settings", SETTINGS_HEADING[lang], tmp, f"{lang}-sync",
                           "&synctest=1&syncstatustest=1")
        cfg = COPY[lang]
        popups = {"now": now, "stats": stats, "sync": sync}
        for key in ("now", "stats", "sync"):
            screenshot(lang, key, popups[key], assets / cfg["screens"][key]["out"])
        promo_small(lang, icon, assets / "promo-small-440x280.png")
        promo_large(lang, icon, now, assets / "promo-large-1400x560.png")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    verify(assets)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--skip-capture", action="store_true")
    ap.add_argument("--lang", choices=["all", "zh", "en"], default="all")
    args = ap.parse_args()
    if args.skip_capture and args.lang != "zh":
        raise SystemExit("--skip-capture requires --lang zh")
    languages = ["zh", "en"] if args.lang == "all" else [args.lang]
    for lang in languages:
        build_lang(lang, args.skip_capture)


if __name__ == "__main__":
    main()
