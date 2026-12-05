#!/usr/bin/env python3
"""Delete one version of this add-on from AMO (one-off, destructive).

Needed because AMO keys versions by the manifest "version": once an unlisted
1.3.2 was approved for rc.2, the final 1.3.2 cannot be uploaded until the old
version object is removed. The version is looked up by its version string and
deleted by its numeric id.

Usage: python .github/scripts/amo_delete_version.py <version> <confirm>
Requires AMO_JWT_ISSUER and AMO_JWT_SECRET in the environment.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import random
import string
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
    return f"{header}.{payload}.{b64(hmac.new(secret.encode(), f'{header}.{payload}'.encode(), hashlib.sha256).digest())}"


def call(method: str, url: str, token: str) -> tuple[int, str]:
    req = urllib.request.Request(url, method=method, headers={"Authorization": f"JWT {token}"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", "replace")


def main() -> int:
    version = sys.argv[1] if len(sys.argv) > 1 else ""
    confirm = sys.argv[2] if len(sys.argv) > 2 else ""
    if not version or confirm != version:
        print("refusing: pass the version twice (<version> <confirm-same-version>)")
        return 2
    issuer = os.environ.get("AMO_JWT_ISSUER", "")
    secret = os.environ.get("AMO_JWT_SECRET", "")
    if not issuer or not secret:
        print("missing AMO_JWT_ISSUER / AMO_JWT_SECRET")
        return 1
    token = make_jwt(issuer, secret)
    url = f"{API}/{GUID}/versions/{version}/"
    status, body = call("GET", url, token)
    if status == 404:
        print(f"version {version} not found; nothing to delete")
        return 0
    if status != 200:
        print(f"GET {url} -> HTTP {status}: {body[:300]}")
        return 1
    data = json.loads(body)
    vid = data.get("id")
    print(f"found version {version} id={vid} status/file.status={data.get('file', {}).get('status')}")
    status, body = call("DELETE", f"{API}/{GUID}/versions/{vid}/", token)
    print(f"DELETE -> HTTP {status}: {body[:300]}")
    return 0 if status in (200, 202, 204) else 1


if __name__ == "__main__":
    raise SystemExit(main())
