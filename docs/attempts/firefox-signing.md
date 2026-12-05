# Firefox 签名：只能走 AMO，同一版本号不能二次上传

> 状态：仍需观察（CI 步骤已就位，但还没有 AMO 凭据，未跑过真实签名）
> 最后核对：2026-12-05
> 影响文件：`.github/workflows/release.yml`、`.github/workflows/ci.yml`、`README.md`、`store/README.md`

## 一句话结论

Firefox 正式版只安装 AMO 签名的包；签名由 `release.yml` 在打 tag 时用 `web-ext sign --channel unlisted` 自动完成，缺凭据时降级为只发 zip，重签同一版本号必须先升版本。

## 背景

- 当时要解决的问题：Firefox 用户只能 `about:debugging#/runtime/this-firefox` 临时载入 `dist/oj-timer-<version>-firefox.zip`，重启浏览器即消失。
- 用户可观察到的症状：每次重启 Firefox 都要重新载入；想长期使用只能等 AMO 签名。
- 约束：仓库没有 npm install 和构建步骤，`web-ext` 只允许在 CI 用 `npx` 临时下载；版本号走 `docs/versioning.md`；`manifest.firefox.json` 已带 `browser_specific_settings.gecko.id` 与 `data_collection_permissions`（AMO 自 Firefox 140 起强制），清单不能再改。

## 尝试过的方案

| # | 方案 | 结果 | 为什么不行 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | 文档让用户解压后 `about:debugging` 临时载入 | 只能开发用 | 临时扩展不落盘，重启即消失 | `README.md` 安装小节 |
| 2 | `release.yml` 内 `web-ext lint` + `web-ext sign --channel unlisted`，产物改名后随 Release 发布 | 现行方案 | — | `.github/workflows/release.yml` 的「解开 Firefox 包」「用 AMO 规则校验 Firefox 包」「AMO 签名（unlisted）」三步 |

## 评估过但没有落地的路线

- **自签 xpi**：`xpinstall.signatures.required=false` 只对 Developer Edition / Nightly 或企业策略有效，正式版 Firefox 忽略自签包。
- **自写 AMO v5 客户端**：要自己处理 HS256 JWT、multipart 上传、轮询验证结果和错误体，约 150-200 行长期维护代码；官方 `web-ext` 已覆盖这些接口。
- **上架 listed**：需要人工审核与商店文案，当前只做 unlisted 自托管。

## 现行方案

- 代码入口：`.github/workflows/release.yml`
  - `解开 Firefox 包`：`unzip -q dist/oj-timer-*-firefox.zip -d build/firefox`
  - `用 AMO 规则校验 Firefox 包`：`npx --yes "$WEB_EXT" lint --source-dir build/firefox`（`WEB_EXT` = `web-ext@8`）
  - `AMO 签名（unlisted）`：`npx --yes "$WEB_EXT" sign --channel unlisted --source-dir build/firefox --artifacts-dir build/signed --approval-timeout 15`，随后 `mv build/signed/*.xpi "dist/oj-timer-${ver}-firefox.xpi"`
  - `说明本次未签名`：只有 `env.WEB_EXT_API_KEY` 或 `WEB_EXT_API_SECRET` 为空时执行，输出 `::warning::` 并让发布继续。
- 凭据注入：job 级 `env` 把 `secrets.AMO_JWT_ISSUER` / `secrets.AMO_JWT_SECRET` 映射成 `WEB_EXT_API_KEY` / `WEB_EXT_API_SECRET`，`web-ext` 原生读取这两个变量，避免密钥出现在命令行。
- CI 门禁：`.github/workflows/ci.yml` 在打包后用同样的 `web-ext lint` 校验，push / PR 就能发现 AMO 不接受的清单问题。
- 关键不变量：
  - 产物名固定 `dist/oj-timer-<version>-firefox.zip`（未签名）与 `dist/oj-timer-<version>-firefox.xpi`（已签名）；`web-ext` 默认产物名由 manifest `name` 推导，必须改名。
  - `SHA256SUMS.txt` 与 `gh release create` 都要在 xpi 不存在时正常工作，用 `if ls dist/*.xpi >/dev/null 2>&1; then ...; fi` 而不是 `&&` 串联。
  - `.gitignore` 已经忽略 `dist/`、`*.zip`、`*.xpi`、`web-ext-artifacts/`、`*.pem`、`*.key`，签名产物与私钥都不会进仓库。
- 与旧方案的区别：签名从「用户自己想办法」变成发布会自动产出；未签名 zip 仍然发布，供开发和临时载入。

## 凭据（一次性，需要账号所有者操作）

1. 用准备长期持有该 add-on 的账号登录 addons.mozilla.org。
2. 开发者中心 → Manage API Keys → Generate new credentials，得到 JWT issuer 与 secret（secret 只显示一次）。
3. 仓库 Settings → Secrets and variables → Actions 新建 `AMO_JWT_ISSUER`、`AMO_JWT_SECRET`。
4. add-on 与该账号绑定：`gecko.id` 固定为 `{04a8d881-cea6-42f2-a4ae-cbd6f7ad95f2}`，凭据丢失后同一 id 无法迁移到别的账号。

## 验证

- 本地可跑：`node --check common.js polling.js background.js content.js popup.js`、`node tests/run-tests.js`、`python scripts/package.py`。
- 本地可跑：把 `生成校验和` 与 `创建 GitHub Release` 里的 `files=` / `args=` 片段抽到临时脚本，在只有 zip、以及 zip+xpi 两种场景下各跑一次，行数相差 1。
- 本地不可跑：本机沙箱拒绝 npm 写入缓存（`EPERM ... _cacache`），`npx web-ext lint` 只能由 CI 执行；本地不要为了跑 lint 去装全局依赖。
- 待验证（缺凭据）：真实签名产出的 xpi、正式版 Firefox 直接安装无「未经验证」提示、`SHA256SUMS.txt` 含 xpi 行。

## 下次不要

- [ ] 不要在 step 的 `if:` 里直接引用 `secrets` 上下文（GitHub 不允许，条件会静默失效），必须经 job 级 `env` 中转。
- [ ] 不要写 `ls x.xpi && files+=(x.xpi)`：GitHub 的 bash step 带 `set -e`，`ls` 失败会让整步退出；用 `if ...; then ...; fi`。
- [ ] 不要依赖 `web-ext` 的默认产物名，必须 `mv` 到 `oj-timer-<version>-firefox.xpi`。
- [ ] 不要用同一个版本号重签：AMO 拒绝重复版本，重签要先升版本（RC 的每个 `-rc.N` 都会占一个 AMO 版本）。
- [ ] 不要把 AMO secret 写进 workflow 文件或命令行参数；只走 Secrets → env。

## 相关

- 设计：[2026-12-05-firefox-signing-design.md](../superpowers/specs/2026-12-05-firefox-signing-design.md)
- 计划：[2026-12-05-firefox-signing.md](../superpowers/plans/2026-12-05-firefox-signing.md)
- 相关主题：[release-and-git.md](release-and-git.md)、[语义化版本](../versioning.md)
- 相关提交：`663b3e8`（设计与计划）