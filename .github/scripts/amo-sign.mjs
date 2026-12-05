#!/usr/bin/env node
// Submit the Firefox package to AMO (unlisted) with a JWT shorter than the
// 5-minute limit. web-ext's default lifetime is exactly 300 seconds, which the
// AMO server (MAX_APIKEY_JWT_AUTH_TOKEN_LIFETIME = 5 * 60) rejects when the
// issued-at and expiration timestamps land in different seconds. Four minutes
// leaves margin without changing anything else about the submission flow.
import { mkdirSync, readFileSync, renameSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const xpiPath = process.argv[2];
const outDir = process.argv[3] || "build/signed";
const approvalCheckTimeout = Number(process.argv[4] || 1800000);
const amoBaseUrl = process.env.AMO_API_BASE || "https://addons.mozilla.org/api/v5/";

if (!xpiPath) {
  console.error("usage: amo-sign.mjs <xpi> [outDir] [approvalTimeoutMs]");
  process.exit(2);
}

const manifest = JSON.parse(readFileSync("manifest.firefox.json", "utf8"));
const addonId = manifest.browser_specific_settings.gecko.id;
const manifestVersion = manifest.version;
const apiKey = process.env.AMO_JWT_ISSUER || process.env.WEB_EXT_API_KEY;
const apiSecret = process.env.AMO_JWT_SECRET || process.env.WEB_EXT_API_SECRET;

if (!apiKey || !apiSecret) {
  console.log("::warning::AMO_JWT_ISSUER / AMO_JWT_SECRET 未配置，跳过签名");
  process.exit(0);
}

const moduleDir = process.env.WEB_EXT_MODULE_DIR ? resolve(process.env.WEB_EXT_MODULE_DIR) : null;
const submitAddon = moduleDir
  ? await import(
      pathToFileURL(
        createRequire(join(moduleDir, "package.json")).resolve("web-ext/util/submit-addon"),
      ).href,
    )
  : await import("web-ext/util/submit-addon");
const { JwtApiAuth, signAddon } = submitAddon;

class ShortLivedJwtAuth extends JwtApiAuth {
  constructor(options) {
    super({ ...options, apiJwtExpiresIn: 240 });
  }
}

mkdirSync(outDir, { recursive: true });

try {
  const result = await signAddon({
    apiKey,
    apiSecret,
    id: addonId,
    xpiPath,
    downloadDir: outDir,
    channel: "unlisted",
    amoBaseUrl,
    approvalCheckTimeout,
    savedIdPath: join(outDir, ".web-extension-id"),
    savedUploadUuidPath: join(outDir, ".amo-upload-uuid"),
    userAgentString: "oj-timer-release",
    ApiAuthClass: ShortLivedJwtAuth,
  });
  const downloaded = result.downloadedFiles || [];
  if (downloaded.length === 0) {
    console.log("::warning::AMO 未返回已签名 xpi，稍后用 Firefox 补签名 workflow 重试");
    process.exit(0);
  }
  for (const name of downloaded) {
    const src = join(outDir, name);
    const dst = join(outDir, `oj-timer-${manifestVersion}-firefox.xpi`);
    if (src !== dst) renameSync(src, dst);
  }
  console.log(`AMO 签名完成：${outDir}/oj-timer-${manifestVersion}-firefox.xpi`);
} catch (error) {
  console.log(`::warning::AMO 签名未完成：${error && error.message ? error.message : error}`);
  process.exit(0);
}
