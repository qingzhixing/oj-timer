#!/usr/bin/env python3
"""把扩展按浏览器打成两个 zip（只用标准库）。

    python scripts/package.py

产物：
    dist/oj-timer-<version>-chrome.zip   manifest.json（service_worker 版）
    dist/oj-timer-<version>-firefox.zip  manifest.json（由 manifest.firefox.json 改名）

只打包运行期文件和许可证；tests/、scripts/、README.md 不进包，商店上传不需要它们。
"""
import json
import pathlib
import re
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"

# 运行期文件白名单：只有这些会进 zip
COMMON_FILES = [
    "common.js",
    "common-backup.js",
    "common-icons.js",
    "common-timer.js",
    "content-ui.js",
    "polling.js",
    "background.js",
    "background-store.js",
    "background-sync.js",
    "background-poll.js",
    "content.js",
    "popup.html",
    "popup.css",
    "popup.js",
    "popup-backup.js",
    "popup-scrollbar.js",
    "popup-stats.js",
    "popup-sync.js",
    "popup-time-editor.js",
    "LICENSE",
    "fonts/misans/misans.css",
    "fonts/oppo/oppo.css",
    "fonts/oppo/oppo-sans-latin.woff2",
    "LICENSES/misans.txt",
    "LICENSES/oppo-sans.txt",
    "LICENSES/pixelarticons.txt",
    "icons/icon16.png",
    "icons/icon32.png",
    "icons/icon48.png",
    "icons/icon128.png",
]

TARGETS = {
    "chrome": ("manifest.json", "manifest.json"),
    "firefox": ("manifest.firefox.json", "manifest.json"),
}


# Chrome 只接受 1-4 段点分整数版本号，两个清单也必须保持一致
def check_versions():
    versions = {}
    for name in ("manifest.json", "manifest.firefox.json"):
        manifest = json.loads((ROOT / name).read_text(encoding="utf-8"))
        v = manifest["version"]
        if not re.match(r"^\d+(\.\d+){1,3}$", v):
            raise SystemExit("%s 的 version 不合法：%s（需 1-4 段点分数字）" % (name, v))
        versions[name] = v
    if len(set(versions.values())) != 1:
        raise SystemExit("两个清单的 version 不一致：%s（改版本号时请一起改）" % versions)
    return versions["manifest.json"]


def runtime_files():
    """运行期文件 = 固定清单 + MiSans 的全部 unicode-range 切片。"""
    slices = sorted((ROOT / "fonts" / "misans").glob("*.woff2"))
    if not slices:
        raise SystemExit("缺少文件：fonts/misans/*.woff2")
    return COMMON_FILES + [p.relative_to(ROOT).as_posix() for p in slices]


def build(target):
    src_manifest, arc_manifest = TARGETS[target]
    manifest_path = ROOT / src_manifest
    version = json.loads(manifest_path.read_text(encoding="utf-8"))["version"]
    out = DIST / ("oj-timer-%s-%s.zip" % (version, target))
    files = runtime_files()

    missing = [f for f in files if not (ROOT / f).is_file()]
    if missing:
        raise SystemExit("缺少文件：" + ", ".join(missing))

    DIST.mkdir(exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        zf.write(manifest_path, arc_manifest)
        for name in files:
            zf.write(ROOT / name, name)
    return out


def verify(path, expect_bg, expect_gecko):
    with zipfile.ZipFile(path) as zf:
        names = zf.namelist()
        manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
    assert "manifest.json" in names, "zip 根部必须有 manifest.json"
    assert names[0] == "manifest.json", "manifest.json 必须是第一个条目"
    assert "LICENSE" in names, "zip 必须包含 LICENSE"
    assert expect_bg in manifest.get("background", {}), "background 缺少 %s" % expect_bg
    assert bool(manifest.get("browser_specific_settings")) == expect_gecko, "gecko 配置不符合预期"
    assert all(not n.startswith(("tests/", "scripts/", "dist/")) for n in names), "zip 里混入了开发文件"
    return names, manifest


def main():
    check_versions()
    for target in TARGETS:
        path = build(target)
        expect_bg = "service_worker" if target == "chrome" else "scripts"
        names, manifest = verify(path, expect_bg, target == "firefox")
        size = path.stat().st_size
        print("%-30s %6d B  %2d files  MV%d v%s" % (
            path.relative_to(ROOT), size, len(names), manifest["manifest_version"], manifest["version"]))
        for n in names:
            print("    " + n)


if __name__ == "__main__":
    main()
