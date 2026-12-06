#!/usr/bin/env python3
"""Build store screenshots and promo art for OJ Timer.

Requires Google Chrome and Pillow. Run from the repository root:
    python store/build_assets.py

The popup captures use tests/preview.html in doc mode. Output is 1280x800
store screenshots, 440x280 / 1400x560 promo art, an Edge 300x300 logo, and a
128x128 icon with the recommended 16px transparent padding.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import tempfile
import time
import urllib.parse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "store" / "assets"
PREVIEW = ROOT / "tests" / "preview.html"
ICON = ROOT / "icons" / "icon128.png"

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


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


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


def header(canvas: Image.Image, x: int, y: int, size: int = 40):
    icon = Image.open(ICON).convert("RGBA").resize((size, size), Image.LANCZOS)
    canvas.alpha_composite(icon, (x, y))
    draw = ImageDraw.Draw(canvas)
    draw.text((x + size + 14, y - 2), "OJ TIMER", font=font(FONT_UI_BOLD, round(size * 0.72)), fill=INK)
    draw.text((x + size + 15, y + round(size * 0.92)), "OPEN JUDGE  ·  解题计时器",
              font=font(FONT_REG, round(size * 0.30)), fill=MUTED)


def bullets(draw: ImageDraw.ImageDraw, x: int, y: int, items, f, gap: int = 48):
    for i, text in enumerate(items):
        yy = y + i * gap
        draw.rectangle([x, yy + 8, x + 10, yy + 18], fill=PURPLE)
        draw.text((x + 26, yy), text, font=f, fill="#ded9ea")


def screenshot(kind: str, label: str, headline: str, items, popup: Image.Image,
               popup_h: int, popup_y: int, out: Path):
    canvas = Image.new("RGBA", (1280, 800), BG)
    draw = ImageDraw.Draw(canvas)
    grid(draw, 1280, 800)
    draw.rectangle([0, 0, 6, 800], fill=PURPLE)
    header(canvas, 76, 58, 42)
    spaced(draw, (78, 166), label, font(FONT_UI_BOLD, 15), PURPLE, 4)
    draw.text((74, 196), headline, font=font(FONT_BOLD, 58), fill=INK, spacing=12)
    draw.rectangle([78, 360, 154, 366], fill=PURPLE)
    bullets(draw, 80, 406, items, font(FONT_REG, 23), 50)
    draw.text((80, 714), "v1.7.0-rc.3", font=font(FONT_UI_BOLD, 15), fill=MUTED)
    draw.text((80, 740), "数据只存在本地  ·  无账号  ·  无遥测", font=font(FONT_REG, 15), fill="#8f8a9f")
    paste_popup(canvas, popup, 760, popup_y, popup_h)
    canvas.convert("RGB").save(out, optimize=True)
    print("wrote", out, canvas.size)


def promo_small(icon: Image.Image, out: Path):
    canvas = Image.new("RGBA", (440, 280), BG)
    d = ImageDraw.Draw(canvas)
    grid(d, 440, 280, 40)
    d.rectangle([0, 0, 5, 280], fill=PURPLE)
    canvas.alpha_composite(icon.resize((60, 60), Image.LANCZOS), (22, 20))
    d.text((96, 18), "OJ TIMER", font=font(FONT_UI_BOLD, 30), fill=INK)
    d.text((98, 62), "OPEN JUDGE  ·  解题计时器", font=font(FONT_REG, 11), fill=MUTED)
    d.text((22, 104), "自动计时，专注解题", font=font(FONT_BOLD, 28), fill=INK)
    d.rectangle([22, 146, 74, 150], fill=PURPLE)
    d.text((22, 164), "六大 OJ · 后台暂停 · AC 记录", font=font(FONT_REG, 13), fill="#ded9ea")
    names = ["Codeforces", "AtCoder", "洛谷", "LeetCode", "牛客", "AcWing"]
    for i, name in enumerate(names):
        col, row = i % 3, i // 3
        x, y = 22 + col * 133, 198 + row * 30
        d.rectangle([x, y, x + 124, y + 24], fill=CARD, outline="#3b3b4a")
        d.text((x + 8, y + 5), name, font=font(FONT_UI if name.isascii() else FONT_REG, 10), fill=MUTED)
    d.text((22, 260), "v1.7.0-rc.3  ·  本地存储", font=font(FONT_REG, 9), fill="#7f7a8f")
    canvas.convert("RGB").save(out, optimize=True)
    print("wrote", out, canvas.size)


def promo_large(icon: Image.Image, popup: Image.Image, out: Path):
    canvas = Image.new("RGBA", (1400, 560), BG)
    d = ImageDraw.Draw(canvas)
    grid(d, 1400, 560, 70)
    d.rectangle([0, 0, 7, 560], fill=PURPLE)
    d.rectangle([860, 0, 866, 560], fill="#2f2f3d")
    canvas.alpha_composite(icon.resize((72, 72), Image.LANCZOS), (78, 48))
    d.text((166, 40), "OJ TIMER", font=font(FONT_UI_BOLD, 46), fill=INK)
    d.text((168, 100), "OPEN JUDGE  ·  解题计时器", font=font(FONT_REG, 15), fill=MUTED)
    spaced(d, (80, 166), "AUTO TIMER FOR OPEN JUDGE", font(FONT_UI_BOLD, 12), PURPLE, 3)
    d.text((76, 194), "自动计时\n专注解题", font=font(FONT_BOLD, 70), fill=INK, spacing=10)
    d.rectangle([80, 388, 150, 394], fill=PURPLE)
    bullets(d, 82, 410, ["六大 OJ 自动识别", "后台暂停，回来继续", "AC 后自动写入记录"],
            font(FONT_REG, 20), 36)
    d.text((80, 526), "数据只存在本地  ·  无账号  ·  v1.7.0-rc.3", font=font(FONT_REG, 12), fill="#8f8a9f")
    paste_popup(canvas, popup, 960, 30, 500)
    canvas.convert("RGB").save(out, optimize=True)
    print("wrote", out, canvas.size)


def icons():
    src = Image.open(ICON).convert("RGBA")
    ASSETS.mkdir(parents=True, exist_ok=True)
    edge = src.resize((300, 300), Image.LANCZOS)
    edge.save(ASSETS / "logo-edge-300x300.png", optimize=True)
    padded = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    padded.alpha_composite(src.resize((96, 96), Image.LANCZOS), (16, 16))
    padded.save(ASSETS / "icon-128-store.png", optimize=True)
    print("wrote", ASSETS / "logo-edge-300x300.png")
    print("wrote", ASSETS / "icon-128-store.png")


def find_chrome() -> str:
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    for item in candidates:
        if Path(item).exists():
            return item
    raise SystemExit("Chrome not found")


def capture(view: str, scrolltitle: str | None, tmp: Path, name: str, extra: str = "") -> Image.Image:
    query = f"doc=1&view={view}" + extra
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--skip-capture", action="store_true")
    args = ap.parse_args()
    ASSETS.mkdir(parents=True, exist_ok=True)
    icons()
    icon = Image.open(ICON).convert("RGBA")
    tmp = Path(tempfile.mkdtemp(prefix="oj-store-"))
    try:
        if args.skip_capture:
            now = popup_crop(Path("C:/Users/qingzhixing/AppData/Local/Temp/oj-store-now.png"))
            plat = popup_crop(Path("C:/Users/qingzhixing/AppData/Local/Temp/oj-store-platform.png"))
            settings = popup_crop(Path("C:/Users/qingzhixing/AppData/Local/Temp/oj-store-settings2.png"))
        else:
            now = capture("now", None, tmp, "now")
            plat = capture("platform", None, tmp, "platform",
                           "&only=codeforces,atcoder,luogu,leetcode,nowcoder,acwing")
            settings = capture("settings", "计时与记录", tmp, "settings")
        screenshot("now", "FOCUS TIMER", "打开题目\n一键开始计时",
                   ["六大 OJ 自动识别", "手动开始，按平台可开自动计时", "后台自动暂停，AC 自动记录"],
                   now, 600, 74, ASSETS / "screenshot-1-now-1280x800.png")
        screenshot("platform", "ALL PLATFORMS", "一个面板\n管理所有 OJ",
                   ["六个平台，一键切换", "正在解题与最近 AC 同屏", "重置 / 标记 AC 前先确认"],
                   plat, 600, 74, ASSETS / "screenshot-2-platform-1280x800.png")
        screenshot("settings", "BACKUP & SETTINGS", "计时与设置\n分开备份",
                   ["下载或复制计时数据", "拖入 JSON 合并导入", "设置单独备份，覆盖前确认"],
                   settings, 600, 74, ASSETS / "screenshot-3-backup-1280x800.png")
        promo_small(icon, ASSETS / "promo-small-440x280.png")
        promo_large(icon, now, ASSETS / "promo-large-1400x560.png")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    expected = {
        "screenshot-1-now-1280x800.png": (1280, 800),
        "screenshot-2-platform-1280x800.png": (1280, 800),
        "screenshot-3-backup-1280x800.png": (1280, 800),
        "promo-small-440x280.png": (440, 280),
        "promo-large-1400x560.png": (1400, 560),
        "logo-edge-300x300.png": (300, 300),
        "icon-128-store.png": (128, 128),
    }
    for name, size in expected.items():
        got = Image.open(ASSETS / name).size
        assert got == size, (name, got, size)
    print("all asset sizes verified")


if __name__ == "__main__":
    main()
