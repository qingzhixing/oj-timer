#!/usr/bin/env node
// Upload an extension package to the Microsoft Edge Add-ons store (Publish API v1.1).
//
// Edge has no API for creating a product or editing listing metadata, so this
// only ever updates an existing product. It also refuses to run unless the
// repository variable EDGE_UPLOAD is exactly "on": the first submission has to
// pass manual review; while another submission is in review, uploading a draft
// may succeed but publishing fails with InProgressSubmission (publish the draft
// later), and a version number cannot be uploaded twice.
//
// Environment:
//   EDGE_API_KEY   required  API key from Partner Center (Publish API page)
//   EDGE_CLIENT_ID required  Client ID shown next to that key
//   EDGE_PRODUCT_ID required product id (Partner Center product id, not the CRX id)
//   EDGE_UPLOAD    required  must be the literal string "on"
//   EDGE_API_BASE  optional  defaults to https://api.addons.microsoftedge.microsoft.com
//   EDGE_POLL_MS   optional  delay between operation polls, default 5000
//   EDGE_TIMEOUT_MS optional total wait for an operation, default 900000
//
// Usage: node edge-upload.mjs <package.zip> [--publish]
//        node edge-upload.mjs --publish-only
//        node edge-upload.mjs --check
//        node edge-upload.mjs <package.zip> --dry-run
//
// The API version is selected by the credentials, not by the path: v1.1 keeps
// the /v1/products/... routes and authenticates with ApiKey + X-ClientID.
//
// Exit codes: 0 done, intentionally skipped, or blocked by an in-review submission, 1 failure, 2 usage error.
import { readFileSync } from "node:fs";

const API_BASE = (process.env.EDGE_API_BASE || "https://api.addons.microsoftedge.microsoft.com").replace(/\/+$/, "");
// v1.1 does not add a version segment to the path; the auth headers pick the version.
const API_PREFIX = "/v1/products/";
const PROBE_OPERATION_ID = "00000000-0000-0000-0000-000000000000";
const DEFAULT_POLL_MS = 5000;
const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
// 发布后 Location 指向的地址可能永远 404；超过该时长按「已受理」处理。
const UNRESOLVED_GRACE_MS = (function () {
  const value = Number(process.env.EDGE_UNRESOLVED_GRACE_MS);
  return Number.isFinite(value) && value >= 0 ? value : 45000;
})();

class FinishSignal extends Error {
  constructor(status, message) {
    super(message);
    this.name = "FinishSignal";
    this.status = status;
  }
}

function finish(status, message) {
  throw new FinishSignal(status, message);
}

function skip(message) {
  finish(0, "skipped: " + message);
}

function fail(message) {
  finish(1, message);
}

function pollMs() {
  const value = Number(process.env.EDGE_POLL_MS);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_POLL_MS;
}

function timeoutMs() {
  const value = Number(process.env.EDGE_TIMEOUT_MS);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_TIMEOUT_MS;
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function uploadEnabled(raw) {
  return String(raw == null ? "" : raw).trim() === "on";
}

function requestHeaders(apiKey, clientId) {
  return {
    Authorization: "ApiKey " + apiKey,
    "X-ClientID": clientId,
    // 关闭长连接：否则残留的 keep-alive 套接字会让进程在退出时被 abort
    // （Windows 上表现为 libuv 断言失败）。
    Connection: "close"
  };
}

function describeBody(body) {
  if (!body) return "";
  if (typeof body === "string") return body.slice(0, 400);
  if (body.message) return String(body.message);
  return JSON.stringify(body).slice(0, 400);
}

function isInProgressSubmission(body) {
  if (!body) return false;
  if (typeof body === "object" && body.errorCode === "InProgressSubmission") return true;
  const message = typeof body === "string" ? body : String(body.message || "");
  return /extension submission is in progress/i.test(message);
}

function inProgressNotice() {
  return "Edge 仍有提交在审核中，本次未发布（InProgressSubmission）；草稿已保留，待当前提交审核结束后用 edge-upload.yml 的 publish_only 补发";
}

async function readBody(response) {
  const text = await response.text();
  if (!text) return "";
  try {
    return JSON.parse(text);
  } catch (err) {
    return text;
  }
}

// The API answers 202 with a Location header that carries the operation ID.
// Real responses put the bare GUID there (the docs only say "contains the
// operationID"), so when the value has no path separators, build the
// documented operations URL from the request's own path. Absolute or relative
// URLs are resolved against the request URL.
function operationUrl(location, requestUrl, operationBase) {
  if (!location) return "";
  const raw = String(location).trim();
  if (operationBase && raw && raw.indexOf("/") < 0 && !/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    return operationBase + raw;
  }
  try {
    const url = new URL(raw, requestUrl);
    // 真实接口的 Location 偶尔给的是省略 /v1 的相对路径；按文档补回版本段。
    if (url.pathname.startsWith("/products/")) url.pathname = "/v1" + url.pathname;
    return url.href;
  } catch (err) {
    return "";
  }
}

// The upload endpoint normally answers with a Location pointing at an
// operation resource, but for a product without a draft submission it answers
// 202 with the draft submission itself (undocumented, and GET on it is 404).
// Only treat Location values that end in /operations/<id> as pollable.
function isOperationUrl(value) {
  if (!value) return false;
  try {
    return /\/operations\/[^/]+\/?$/.test(new URL(value).pathname);
  } catch (err) {
    return false;
  }
}

async function pollOperation(url, headers, options) {
  const opts = options || {};
  // 真实接口偶尔把 Location 指向一个 GET 永远 404 的地址（未文档化）。
  // 传入 unresolvedGraceMs 时，404 持续超过该时长就按「已受理但无法查询」返回 null。
  const unresolvedGraceMs = typeof opts.unresolvedGraceMs === "number" ? opts.unresolvedGraceMs : -1;
  const deadline = Date.now() + timeoutMs();
  let firstMissingAt = 0;
  for (;;) {
    const response = await fetch(url, { method: "GET", headers: headers });
    const body = await readBody(response);
    if (!response.ok) {
      // 刚上传完时操作记录可能还没落库，HTTP 404 先按「未就绪」继续等，
      // 直到超时仍拿不到才判定失败。
      if (response.status === 404 && unresolvedGraceMs >= 0) {
        if (!firstMissingAt) firstMissingAt = Date.now();
        if (Date.now() - firstMissingAt >= unresolvedGraceMs) {
          console.log("::warning::操作地址持续 404，Edge 未提供可查询的状态，按已受理处理：" + url);
          return null;
        }
      }
      if (response.status === 404 && Date.now() + pollMs() <= deadline) {
        console.log("操作尚未就绪（HTTP 404），继续等待：" + url);
        await sleep(pollMs());
        continue;
      }
      fail("查询操作状态失败：HTTP " + response.status + " " + describeBody(body) + "（" + url + "）");
    }
    const status = (body && typeof body === "object" ? body.status : "") || "";
    if (status === "Succeeded") return body;
    if (status === "Failed") {
      if (opts.softInProgressSubmission && isInProgressSubmission(body)) {
        finish(0, inProgressNotice());
      }
      fail("操作失败：" + describeBody(body) + "（原始响应：" + JSON.stringify(body).slice(0, 2000) + "）");
    }
    if (Date.now() + pollMs() > deadline) {
      fail("等待操作超时，最后状态：" + (status || "unknown"));
    }
    await sleep(pollMs());
  }
}

// Read-only credential probe: ask for an operation id that does not exist.
// A rejected key answers 401/403, a key bound to the retired v1 interface
// answers 410, and a working key answers 404 (auth passed, resource missing).
async function probeCredentials(basePath, headers) {
  const url = API_BASE + basePath + "/submissions/draft/package/operations/" + PROBE_OPERATION_ID;
  const response = await fetch(url, { method: "GET", headers: headers });
  const body = await readBody(response);
  if (response.status === 401 || response.status === 403) {
    fail("凭据被拒绝：HTTP " + response.status + " " + describeBody(body) + "（请确认 EDGE_API_KEY 与 EDGE_CLIENT_ID 来自同一个 Publish API 页面）");
  }
  if (response.status === 410) {
    fail("HTTP 410 " + describeBody(body) + "（凭据仍绑定已停用的 v1 接口，请在 Partner Center 点 Enable 切到 v1.1 后重新生成 API key）");
  }
  console.log("凭据可用：只读探测返回 HTTP " + response.status + " " + describeBody(body) + "，未改动草稿");
}

async function publishSubmission(url, headers) {
  const response = await fetch(url, {
    method: "POST",
    headers: Object.assign({ "Content-Type": "application/json" }, headers),
    body: JSON.stringify({ notes: "Automated publish from GitHub Actions." })
  });
  const body = await readBody(response);
  if (response.status === 410) {
    fail("发布失败：HTTP 410 " + describeBody(body) + "（凭据仍绑定已停用的 v1 接口，请重新生成 API key）");
  }
  if (!response.ok) {
    if (isInProgressSubmission(body)) {
      finish(0, inProgressNotice());
    }
    fail("发布失败：HTTP " + response.status + " " + describeBody(body));
  }
  const operationUrlValue = operationUrl(response.headers.get("location"), url, url + "/operations/");
  if (!operationUrlValue) {
    fail("发布响应缺少 Location 头，无法查询发布状态");
  }
  return operationUrlValue;
}

async function uploadPackage(url, headers, zipBytes) {
  const response = await fetch(url, {
    method: "POST",
    headers: Object.assign({ "Content-Type": "application/zip" }, headers),
    body: zipBytes
  });
  const body = await readBody(response);
  if (response.status === 410) {
    fail("上传失败：HTTP 410 " + describeBody(body) + "（接口版本已停用或凭据仍绑定旧版界面，请确认 Partner Center 已启用 Publish API v1.1 并重新生成 API key）");
  }
  if (!response.ok) {
    fail("上传失败：HTTP " + response.status + " " + describeBody(body));
  }
  const operationUrlValue = operationUrl(response.headers.get("location"), url, url + "/operations/");
  if (!operationUrlValue) {
    fail("上传响应缺少 Location 头，无法查询操作状态");
  }
  console.log("上传返回 HTTP " + response.status + "，位置：" + operationUrlValue);
  return operationUrlValue;
}

function packageBytes(zipPath) {
  let bytes;
  try {
    bytes = readFileSync(zipPath);
  } catch (err) {
    fail("读取安装包失败：" + zipPath + "（" + err.message + "）");
  }
  if (!bytes || bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    fail("安装包不是 zip：" + zipPath);
  }
  return bytes;
}

async function main() {
  const args = process.argv.slice(2);
  const zipPath = args.find(function (arg) { return !arg.startsWith("--"); });
  const publishOnly = args.includes("--publish-only");
  const publish = publishOnly || args.includes("--publish");
  const dryRun = args.includes("--dry-run");
  const check = args.includes("--check");

  if (!zipPath && !check && !publishOnly) {
    console.log("usage: edge-upload.mjs <package.zip> [--publish] [--dry-run] | --publish-only | --check");
    return 2;
  }
  if (publishOnly && (dryRun || check)) {
    console.log("usage: --publish-only 不能与 --dry-run / --check 同时使用");
    return 2;
  }

  const apiKey = (process.env.EDGE_API_KEY || "").trim();
  const clientId = (process.env.EDGE_CLIENT_ID || "").trim();
  const productId = (process.env.EDGE_PRODUCT_ID || "").trim();
  const headers = requestHeaders(apiKey, clientId);
  const basePath = API_PREFIX + encodeURIComponent(productId);

  // --check 只读，不需要 EDGE_UPLOAD 开关；上传与发布仍受开关保护。
  if (check) {
    if (!apiKey || !clientId || !productId) {
      skip("缺少 EDGE_API_KEY / EDGE_CLIENT_ID / EDGE_PRODUCT_ID，无法探测凭据");
    }
    await probeCredentials(basePath, headers);
    return 0;
  }

  if (!uploadEnabled(process.env.EDGE_UPLOAD)) {
    skip("EDGE_UPLOAD 不是 on，未提交 Edge 商店");
  }

  if (!apiKey || !clientId || !productId) {
    skip("缺少 EDGE_API_KEY / EDGE_CLIENT_ID / EDGE_PRODUCT_ID，未提交 Edge 商店");
  }

  if (publishOnly) {
    console.log("跳过上传，直接提交已有草稿发布");
    const publishOpUrl = await publishSubmission(API_BASE + basePath + "/submissions", headers);
    await pollOperation(publishOpUrl, headers, { unresolvedGraceMs: UNRESOLVED_GRACE_MS, softInProgressSubmission: true });
    console.log("已提交 Edge 商店发布");
    return 0;
  }

  const bytes = packageBytes(zipPath);

  if (dryRun) {
    console.log("dry-run: 已有安装包 " + zipPath + "（" + bytes.length + " 字节），凭据与产品 ID 齐全，未发起任何请求");
    return 0;
  }

  const uploadOpUrl = await uploadPackage(API_BASE + basePath + "/submissions/draft/package", headers, bytes);
  if (isOperationUrl(uploadOpUrl)) {
    await pollOperation(uploadOpUrl, headers);
    console.log("安装包上传完成：" + zipPath + "（" + bytes.length + " 字节）");
  } else {
    // 202 已经表示受理；Location 指向草稿提交时没有可轮询的操作资源。
    console.log("上传已受理并进入草稿提交，但 Edge 未返回可轮询的操作地址（" + uploadOpUrl + "），按已上传处理");
    console.log("安装包已上传：" + zipPath + "（" + bytes.length + " 字节）");
  }

  if (!publish) {
    console.log("未指定 --publish，草稿已上传但未发布");
    return 0;
  }

  const publishOpUrl = await publishSubmission(API_BASE + basePath + "/submissions", headers);
  await pollOperation(publishOpUrl, headers, { unresolvedGraceMs: UNRESOLVED_GRACE_MS, softInProgressSubmission: true });
  console.log("已提交 Edge 商店发布");
  return 0;
}

// 不调用 process.exit：Windows 上在还有套接字收尾时强退会触发 libuv 断言。
// 设置 exitCode 让事件循环自然排空即可。
main().then(function (code) {
  process.exitCode = typeof code === "number" ? code : 0;
}, function (err) {
  if (err instanceof FinishSignal) {
    const label = err.status === 0 ? "::notice::" : "::error::";
    console.log(label + err.message);
    process.exitCode = err.status;
    return;
  }
  console.log("::error::" + (err && err.message ? err.message : String(err)));
  process.exitCode = 1;
});
