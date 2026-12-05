#!/usr/bin/env python3
"""Attach an already-signed AMO xpi to an existing GitHub Release.

AMO review of a new add-on can take hours or days, far longer than a CI job
should wait. This helper polls the AMO API for a submitted version, downloads
the signed file once it is approved, uploads it to the release with
--clobber, and rewrites SHA256SUMS.txt to cover every release asset.

Usage: python .github/scripts/amo_attach_xpi.py <tag> [wait_seconds] [version]
Requires AMO_JWT_ISSUER, AMO_JWT_SECRET and GH_TOKEN in the environment.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import random
import re
import shutil
import string
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GUID = json.loads((ROOT / "manifest.firefox.json").read_text(encoding="utf-8"))[
    "browser_specific_settings"
]["gecko"]["id"]
API = "https://addons.mozilla.org/api/v5/addons/addon"


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def make_jwt(issuer: str, secret: str) -> str:
    now = int(time.time())
    header = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    payload = b64(
        json.dumps(
            {
                "iss": issuer,
                "jti": "".join(random.choices(string.ascii_letters + string.digits, k=32)),
                "iat": now,
                "exp": now + 300,
            }
        ).encode()
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{header}.{payload}.{b64(sig)}"


def api_get(url: str, token: str) -> dict | None:
    req = urllib.request.Request(url, headers={"Authorization": f"JWT {token}"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        print(f"AMO {url} -> HTTP {exc.code}: {exc.read().decode('utf-8', 'replace')[:300]}")
        return None
    except urllib.error.URLError as exc:
        print(f"AMO {url} -> {exc.reason}")
        return None


def gh(*args: str) -> None:
    subprocess.run(["gh", *args], check=True)


def version_from_tag(tag: str) -> str:
    base = tag[1:] if tag.startswith("v") else tag
    return re.sub(r"-rc\.[0-9]+$", "", base)


def main() -> int:
    tag = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("GITHUB_REF_NAME", "")
    if not tag:
        print("usage: amo_attach_xpi.py <tag> [wait_seconds] [version]")
        return 2
    wait = int(sys.argv[2]) if len(sys.argv) > 2 else 0
    version = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else version_from_tag(tag)
    issuer = os.environ.get("AMO_JWT_ISSUER", "")
    secret = os.environ.get("AMO_JWT_SECRET", "")
    if not issuer or not secret:
        print("::warning::AMO_JWT_ISSUER / AMO_JWT_SECRET 未配置，跳过补签名")
        return 0

    version_url = f"{API}/{GUID}/versions/{version}/"
    print(f"checking AMO version {version} of {GUID} ({version_url})")
    deadline = time.time() + wait
    while True:
        token = make_jwt(issuer, secret)
        data = api_get(version_url, token)
        if data is None:
            print("版本还查不到，可能仍在提交/校验中")
        else:
            file_info = data.get("file") or {}
            status = file_info.get("status")
            url = file_info.get("url")
            print(f"AMO 版本状态：version={data.get('version')} status={status}")
            if status in ("public", "signed") and url:
                print(f"已签名文件：{url}")
                out = ROOT / "dist" / f"oj-timer-{version}-firefox.xpi"
                out.parent.mkdir(exist_ok=True)
                for attempt in range(1, 4):
                    try:
                        req = urllib.request.Request(
                            url, headers={"Authorization": f"JWT {token}"}
                        )
                        with urllib.request.urlopen(req, timeout=120) as resp:
                            with out.open("wb") as fh:
                                shutil.copyfileobj(resp, fh)
                        break
                    except urllib.error.HTTPError as exc:
                        print(f"下载尝试 {attempt} 失败：HTTP {exc.code}")
                        if attempt == 3:
                            raise
                        time.sleep(10)
                print(f"已下载 {out}（{out.stat().st_size} B）")
                gh("release", "download", tag, "-D", "dist", "-p", "*.zip", "--clobber")
                gh("release", "upload", tag, str(out), "--clobber")
                sums = ROOT / "dist" / "SHA256SUMS.txt"
                files = sorted(p for p in (ROOT / "dist").iterdir() if p.suffix in (".zip", ".xpi"))
                sums.write_text(
                    "".join(
                        f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in files
                    ),
                    encoding="utf-8",
                )
                gh("release", "upload", tag, str(sums), "--clobber")
                print(f"已把 xpi 与 SHA256SUMS.txt 附加到 Release {tag}")
                return 0
            if status in ("disabled", "deleted"):
                print(f"::error::AMO 版本状态为 {status}，不能继续补签名")
                return 1
        if time.time() >= deadline:
            print(
                "::warning::AMO 仍在审核中，本次未附上 xpi；"
                "审核通过后重新运行本 workflow 即可。"
            )
            return 0
        time.sleep(30)


if __name__ == "__main__":
    raise SystemExit(main())
