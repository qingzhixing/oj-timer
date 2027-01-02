#!/usr/bin/env python3
"""把扩展按浏览器打成两个 zip（只用标准库）。

    python scripts/package.py

产物：
    dist/oj-timer-<version>-chrome.zip   manifest.json（由共用清单移除 Firefox 专用字段，并注入 version_name）
    dist/oj-timer-<version>-firefox.zip  manifest.json（由共用清单移除 Chrome 专用字段）

只打包运行期文件和许可证；tests/、scripts/、README.md 不进包，商店上传不需要它们。
"""
import json
import pathlib
import re
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
# Chrome 完整版本（含 -rc.N）放在 version-name.txt；Firefox 不支持 version_name，根清单不包含它
VERSION_NAME_FILE = "version-name.txt"

# 运行期文件白名单：只有这些会进 zip
COMMON_FILES = [
    "common.js",
    "common-backup.js",
    "common-i18n.js",
    "common-icons.js",
    "common-timer.js",
    "content-ui.js",
    "polling.js",
    "background.js",
    "background-difficulty.js",
    "background-repo-sync.js",
    "background-store.js",
    "background-sync.js",
    "background-poll.js",
    "background-alias.js",
    "content.js",
    "popup.html",
    "popup.css",
    "popup.js",
    "popup-backup.js",
    "popup-clist.js",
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
    "_locales/en/messages.json",
    "_locales/zh_CN/messages.json",
]

# 仓库根 manifest.json 是共用源；打包时按目标移除另一浏览器的专用字段，zip 内始终叫 manifest.json
TARGETS = ("chrome", "firefox")


def version_name():
    path = ROOT / VERSION_NAME_FILE
    if not path.is_file():
        raise SystemExit("缺少文件：" + VERSION_NAME_FILE)
    name = path.read_text(encoding="utf-8").strip()
    if not re.match(r"^\d+(\.\d+){1,3}(?:-[0-9A-Za-z.-]+)?$", name):
        raise SystemExit("%s 的版本不合法：%s" % (VERSION_NAME_FILE, name))
    return name


# Chrome 只接受 1-4 段点分整数版本号
def check_versions():
    name = "manifest.json"
    manifest = json.loads((ROOT / name).read_text(encoding="utf-8"))
    v = manifest["version"]
    if not re.match(r"^\d+(\.\d+){1,3}$", v):
        raise SystemExit("%s 的 version 不合法：%s（需 1-4 段点分数字）" % (name, v))
    full = version_name()
    if full.split("-", 1)[0] != v:
        raise SystemExit("%s 的核心版本与 manifest.json 的 version 不一致：%s vs %s" % (VERSION_NAME_FILE, full, v))
    return v


def packaged_manifest(target):
    """由共用清单生成目标浏览器清单：Chrome 去掉 Firefox 后台脚本，Firefox 去掉 Chrome 专用字段。"""
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    background = manifest.get("background", {})
    if target == "chrome":
        background.pop("scripts", None)
        manifest.pop("browser_specific_settings", None)
        manifest["version_name"] = version_name()
    elif target == "firefox":
        background.pop("service_worker", None)
        manifest.pop("version_name", None)
        manifest.pop("minimum_chrome_version", None)
    return json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"


def runtime_files():
    """运行期文件 = 固定清单 + MiSans 的全部 unicode-range 切片。"""
    slices = sorted((ROOT / "fonts" / "misans").glob("*.woff2"))
    if not slices:
        raise SystemExit("缺少文件：fonts/misans/*.woff2")
    return COMMON_FILES + [p.relative_to(ROOT).as_posix() for p in slices]


def build(target):
    manifest_path = ROOT / "manifest.json"
    version = json.loads(manifest_path.read_text(encoding="utf-8"))["version"]
    out = DIST / ("oj-timer-%s-%s.zip" % (version, target))
    files = runtime_files()

    missing = [f for f in files if not (ROOT / f).is_file()]
    if missing:
        raise SystemExit("缺少文件：" + ", ".join(missing))

    DIST.mkdir(exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        zf.writestr("manifest.json", packaged_manifest(target))
        for name in files:
            zf.write(ROOT / name, name)
    return out


def verify(path, target):
    with zipfile.ZipFile(path) as zf:
        names = zf.namelist()
        manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
    assert "manifest.json" in names, "zip 根部必须有 manifest.json"
    assert names[0] == "manifest.json", "manifest.json 必须是第一个条目"
    assert "LICENSE" in names, "zip 必须包含 LICENSE"
    background = manifest.get("background", {})
    if target == "chrome":
        assert background.get("service_worker") == "background.js", "background.service_worker 不符合预期"
        assert "scripts" not in background, "Chrome 包不能包含 background.scripts"
        assert "browser_specific_settings" not in manifest, "Chrome 包不能包含 gecko 配置"
        assert manifest.get("version_name") == version_name(), "Chrome 包 version_name 不符合预期"
    else:
        assert isinstance(background.get("scripts"), list) and background["scripts"], "background.scripts 缺失"
        assert background["scripts"][-1] == "background.js", "background.scripts 必须以 background.js 收尾"
        assert "service_worker" not in background, "Firefox 包不能包含 background.service_worker"
        assert manifest.get("browser_specific_settings", {}).get("gecko", {}).get("id"), "gecko 配置不符合预期"
        assert "version_name" not in manifest, "Firefox 包不能包含 version_name"
        assert "minimum_chrome_version" not in manifest, "Firefox 包不能包含 minimum_chrome_version"
    assert all(not n.startswith(("tests/", "scripts/", "dist/")) for n in names), "zip 里混入了开发文件"
    return names, manifest


def main():
    check_versions()
    for target in TARGETS:
        path = build(target)
        names, manifest = verify(path, target)
        size = path.stat().st_size
        print("%-30s %6d B  %2d files  MV%d v%s" % (
            path.relative_to(ROOT), size, len(names), manifest["manifest_version"], manifest["version"]))
        for n in names:
            print("    " + n)


if __name__ == "__main__":
    main()
