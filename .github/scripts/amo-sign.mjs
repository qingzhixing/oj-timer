#!/usr/bin/env node
// Submit the Firefox package to AMO as a listed update, with a JWT shorter
// than the 5-minute limit. web-ext's default lifetime is exactly 300 seconds,
// which the AMO server (MAX_APIKEY_JWT_AUTH_TOKEN_LIFETIME = 5 * 60) rejects
// when the issued-at and expiration timestamps land in different seconds. Four
// minutes leaves margin without changing anything else about the submission.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHmac, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const xpiPath = process.argv[2];
const outDir = process.argv[3] || "build/signed";
const approvalCheckTimeout = Number(process.argv[4] || 1800000);
const channel = process.env.AMO_CHANNEL || "listed";
const amoBaseUrl = process.env.AMO_API_BASE || "https://addons.mozilla.org/api/v5/";

if (!xpiPath) {
  console.error("usage: amo-sign.mjs <xpi> [outDir] [approvalTimeoutMs]");
  process.exit(2);
}

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const addonId = manifest.browser_specific_settings.gecko.id;
const manifestVersion = manifest.version;
const apiKey = process.env.AMO_JWT_ISSUER || process.env.WEB_EXT_API_KEY;
const apiSecret = process.env.AMO_JWT_SECRET || process.env.WEB_EXT_API_SECRET;

if (!apiKey || !apiSecret) {
  console.log("::warning::AMO_JWT_ISSUER / AMO_JWT_SECRET 未配置，跳过签名");
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
const statusPath = join(outDir, ".amo-sign-status");

function writeStatus(status) {
  writeFileSync(statusPath, `${status}\n`);
}

class FinishSignal extends Error {
  constructor(status, command) {
    super(status);
    this.name = "FinishSignal";
    this.status = status;
    this.command = command;
  }
}

function finish(status, command) {
  throw new FinishSignal(status, command);
}

function apiUrl(relative) {
  const base = amoBaseUrl.endsWith("/") ? amoBaseUrl : `${amoBaseUrl}/`;
  return new URL(relative, base).href;
}

function makeJwt(issuer, secret) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      iss: issuer,
      jti: randomBytes(16).toString("hex"),
      iat: now,
      exp: now + 240,
    }),
  ).toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${signature}`;
}

async function apiStatus(url, token) {
  try {
    const response = await fetch(url, {
      headers: token ? { Authorization: `JWT ${token}`, connection: "close" } : { connection: "close" },
    });
    const body = await response.text();
    return { status: response.status, detail: body.slice(0, 200) };
  } catch (error) {
    return { status: 0, detail: error && error.message ? error.message : String(error) };
  }
}

async function main() {
// First manual upload (or an earlier CI run) owns this version: never upload it
// again. AMO also rejects duplicate versions, but skipping keeps the release
// green and lets the attach workflow fetch the signed xpi later.
const encodedId = encodeURIComponent(addonId);
const versionResponse = await apiStatus(
  apiUrl(`addons/addon/${encodedId}/versions/${encodeURIComponent(manifestVersion)}/`),
  makeJwt(apiKey, apiSecret),
);
if (versionResponse.status === 200) {
  finish(
    "skipped:version-exists",
    `::notice::AMO 已存在版本 ${manifestVersion}，跳过自动提交；审核通过后用 Firefox 补签名 workflow 附加 xpi`,
  );
}
if (versionResponse.status !== 404) {
  const reason = versionResponse.status === 0 ? versionResponse.detail : `HTTP ${versionResponse.status}`;
  finish("skipped:api-unavailable", `::warning::查询 AMO 版本 ${manifestVersion} 失败（${reason}），跳过自动提交`);
}

// CI only auto-submits after the add-on is publicly listed. Until the first
// listed version is approved, the maintainer uploads the first build by hand.
const addonResponse = await apiStatus(apiUrl(`addons/addon/${encodedId}/`), null);
if (addonResponse.status !== 200) {
  if ([401, 403, 404].includes(addonResponse.status)) {
    finish(
      "skipped:not-listed",
      `::notice::AMO add-on 尚未公开上架（匿名查询 HTTP ${addonResponse.status}），跳过自动提交；请先在 AMO 控制台手动上传 ${manifestVersion} 并发起 listed 上架`,
    );
  }
  const reason = addonResponse.status === 0 ? addonResponse.detail : `HTTP ${addonResponse.status}`;
  finish("skipped:api-unavailable", `::warning::匿名查询 AMO add-on 失败（${reason}），跳过自动提交`);
}

const moduleDir = process.env.WEB_EXT_MODULE_DIR ? resolve(process.env.WEB_EXT_MODULE_DIR) : null;
let submitAddon;
try {
  submitAddon = moduleDir
    ? await import(
        pathToFileURL(
          createRequire(join(moduleDir, "package.json")).resolve("web-ext/util/submit-addon"),
        ).href,
      )
    : await import("web-ext/util/submit-addon");
} catch (error) {
  finish("error", `::warning::加载 web-ext 失败：${error && error.message ? error.message : error}`);
}
const { JwtApiAuth, signAddon } = submitAddon;

class ShortLivedJwtAuth extends JwtApiAuth {
  constructor(options) {
    super({ ...options, apiJwtExpiresIn: 240 });
  }
}

try {
  const result = await signAddon({
    apiKey,
    apiSecret,
    id: addonId,
    xpiPath,
    downloadDir: outDir,
    channel,
    amoBaseUrl,
    approvalCheckTimeout,
    savedIdPath: join(outDir, ".web-extension-id"),
    savedUploadUuidPath: join(outDir, ".amo-upload-uuid"),
    userAgentString: "oj-timer-release",
    ApiAuthClass: ShortLivedJwtAuth,
  });
  const downloaded = result.downloadedFiles || [];
  if (downloaded.length === 0) {
    writeStatus("error");
    console.log("::warning::AMO 未返回已签名 xpi，稍后用 Firefox 补签名 workflow 重试");
    return;
  }
  for (const name of downloaded) {
    const src = join(outDir, name);
    const dst = join(outDir, `oj-timer-${manifestVersion}-firefox.xpi`);
    if (src !== dst) renameSync(src, dst);
  }
  writeStatus("signed");
  console.log(`AMO 签名完成：${outDir}/oj-timer-${manifestVersion}-firefox.xpi`);
  return;
} catch (error) {
  finish("error", `::warning::AMO 签名未完成：${error && error.message ? error.message : error}`);
}
}

try {
  await main();
} catch (error) {
  if (error && error.name === "FinishSignal") {
    writeStatus(error.status);
    console.log(error.command);
  } else {
    writeStatus("error");
    console.log(`::warning::AMO 签名未完成：${error && error.message ? error.message : error}`);
  }
  process.exitCode = 0;
}
