# Firefox 签名：只能走 AMO，同一版本号不能二次上传

> 状态：已跑通（1.3.1 手动上传；1.3.2-rc.2 首次 CI 提交进人工审核；v1.3.3 起正式版由 CI 自动签名；从 v1.4.1 起 RC 不再签名，只有正式版提交 AMO；v1.5.0 正式版已自动签名；v1.5.1 遇到 web-ext 默认 JWT 300 秒边界失败，已改为 240 秒包装脚本并补签名成功；v1.5.2 因签名脚本与 workflow 的凭据变量名不一致被跳过，修复后手动提交并补签名成功；v1.6.0-rc.1 继续跳过签名；v1.6.0 正式版已由 CI 自动签名；v1.6.1 直接发正式版并已自动签名；v1.7.0 首次提交进入人工审核，约 40 小时后审核通过，Release 已补挂已签名 xpi；v1.10.0 起改为 listed：首次由维护者手动上传 1.10.0 并在上传窗口切到 On this site，之后正式版由 CI 自动提交 listed（已有版本或尚未公开上架则跳过）；`v1.10.0` 正式版已于 2026-12-17 发布，首次 listed 手动提交已于 2026-12-20 通过审核并公开上架；`v1.10.1` 正式版已于 2026-12-17 发布，AMO 自动提交因 add-on 当时尚未公开上架（匿名查询 HTTP 401）按设计跳过，Release 暂无 xpi，1.10.1 不再单独上传（由 1.11.0 覆盖）；`v1.11.0` 正式版已于 2026-12-20 发布，AMO listed 自动提交成功、1.11.0 已公开上架并产出已签名 xpi；`v1.12.0` 正式版已于 2026-12-20 发布，AMO listed 自动提交同样成功、1.12.0 已公开上架并产出已签名 xpi；`v1.15.0` 正式版也已由 CI listed 自动提交并返回已签名 xpi，且 2026-12-27 查询 AMO API 已 `public`；`v1.15.1` 正式版也已由 CI listed 自动提交并返回已签名 xpi，2027-01-01 查询 AMO API 已 `public`；`v1.15.2` 正式版也已由 CI listed 自动提交并返回已签名 xpi，2027-01-02 查询 AMO API 已 `public`）
> 最后核对：2027-01-02
> 影响文件：`.github/workflows/release.yml`、`.github/workflows/sign-firefox.yml`、`.github/workflows/ci.yml`、`.github/scripts/amo-sign.mjs`、`.github/scripts/amo_attach_xpi.py`、`manifest.json`、`README.md`、`store/README.md`、`store/listing-zh.md`、`store/listing-en.md`

## 一句话结论

Firefox 正式版只安装 AMO 签名的包。现有 add-on 原为 unlisted，1.10.0 起改为 listed（公开上架）：1.10.0 已由维护者在 AMO 控制台用现有 add-on 的 Upload a New Version 上传 `dist/oj-timer-1.10.0-firefox.zip`，并在上传窗口把 On your own 改成 On this site（已于 2026-12-20 通过审核并公开上架）；之后正式版由 `release.yml` 在打 tag 时用 `.github/scripts/amo-sign.mjs` 调用 `web-ext` 提交 AMO listed。脚本先带 JWT 查该版本是否已存在（首次手动上传或重复运行会跳过），再匿名查 add-on 是否已公开上架（未上架会跳过），结果写入 `build/signed/.amo-sign-status`；脚本把 JWT 有效期从 web-ext 默认的 300 秒缩短到 240 秒，避免 AMO 的 300 秒上限在秒边界上拒绝；缺凭据时降级为只发 zip，重签同一版本号必须先升版本。listed 版本要人工审核，签名不是即时的：`release.yml` 最多等 30 分钟，超时就只发 zip，之后手动运行 `sign-firefox.yml`（`submit=false`）用 AMO API 把已签名 xpi 补挂到同一个 Release。发布 workflow 把 secrets 映射成 `WEB_EXT_API_KEY` / `WEB_EXT_API_SECRET`，脚本同时接受 `AMO_JWT_*` 与 `WEB_EXT_*`，避免变量名错配后静默跳过签名。`v1.10.0` Release（run 50019962677）的自动提交因版本已存在按设计跳过（`skipped:version-exists`），只发未签名 zip；1.10.0 listed 已于 2026-12-20 通过审核并公开上架；`v1.10.1` Release（run 50053495368）的自动提交因 add-on 当时尚未公开上架（匿名查询 HTTP 401）按设计跳过，1.10.1 不再单独上传（由 1.11.0 覆盖）。现在 add-on 已 public，`v1.11.0` 正式版已于 2026-12-20 由 CI 自动提交 listed 成功、已公开上架并在 Release 内产出已签名 xpi（Release run 50598677908，4m43s）；`v1.12.0` 正式版同样由 CI 自动提交 listed 成功、已公开上架并在 Release 内产出已签名 xpi（Release run 50625727483，3m7s）；后续版本若 30 分钟内未返回签名包，之后用 `sign-firefox.yml`（`submit=false`）补挂 xpi。

## 背景

- 当时要解决的问题：Firefox 用户只能 `about:debugging#/runtime/this-firefox` 临时载入 `dist/oj-timer-<version>-firefox.zip`，重启浏览器即消失。
- 用户可观察到的症状：每次重启 Firefox 都要重新载入；想长期使用只能等 AMO 签名。
- 约束：仓库没有 npm install 和构建步骤，`web-ext` 只允许在 CI 用 `npx` 临时下载；版本号走 `docs/versioning.md`；仓库根 `manifest.json`（Chrome/Firefox 共用清单）已带 `browser_specific_settings.gecko.id` 与 `data_collection_permissions`（AMO 自 Firefox 140 起强制）；打包 Firefox 包时只移除 Chrome 专用字段，签名时必须保留这些 Firefox 字段。

## 尝试过的方案

| # | 方案 | 结果 | 为什么不行 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | 文档让用户解压后 `about:debugging` 临时载入 | 只能开发用 | 临时扩展不落盘，重启即消失 | `README.md` 安装小节 |
| 2 | `release.yml` 内 `web-ext lint` + `web-ext sign --channel listed`（脚本内先 guard 再提交），产物改名后随 Release 发布 | 现行方案（1.10.0 起 listed；首次 1.10.0 由控制台手动上传） | — | `.github/workflows/release.yml` 的「解开 Firefox 包」「用 AMO 规则校验 Firefox 包」「AMO 签名（listed，仅正式版）」三步 |
| 3 | 手动把 `-firefox.zip` 传到 AMO 控制台，审核通过后下载 xpi，再 `gh release upload` 挂到 Release | 已验证（1.3.1） | 自动化程度低，每次要手动下载与上传 | v1.3.1 Release 的 `oj-timer-1.3.1-firefox.xpi` 与 `SHA256SUMS.txt` 的 xpi 行 |

## 评估过但没有落地的路线

- **自签 xpi**：`xpinstall.signatures.required=false` 只对 Developer Edition / Nightly 或企业策略有效，正式版 Firefox 忽略自签包。
- **自写 AMO v5 客户端**：要自己处理 HS256 JWT、multipart 上传、轮询验证结果和错误体，约 150-200 行长期维护代码；官方 `web-ext` 已覆盖这些接口。

## 现行方案

- 代码入口：`.github/workflows/release.yml`
  - `解开 Firefox 包`：`unzip -q dist/oj-timer-*-firefox.zip -d build/firefox`
  - `用 AMO 规则校验 Firefox 包`：`npx --yes "$WEB_EXT" lint --source-dir build/firefox`（`WEB_EXT` = `web-ext@8`）
  - `AMO 签名（listed，仅正式版）`：条件为 `env.WEB_EXT_API_KEY != '' && env.WEB_EXT_API_SECRET != '' && !contains(github.ref_name, '-rc.')`，带 `continue-on-error: true`；先 `npm install --prefix build/web-ext --no-save --no-package-lock --no-audit --no-fund web-ext@8`，再 `WEB_EXT_MODULE_DIR=build/web-ext node .github/scripts/amo-sign.mjs dist/oj-timer-*-firefox.zip build/signed 1800000`（第三个参数是毫秒，即 30 分钟）。脚本用 `class ShortLivedJwtAuth extends JwtApiAuth` 把 `apiJwtExpiresIn` 设为 240 秒，并同时接受 `AMO_JWT_ISSUER`/`AMO_JWT_SECRET` 与 `WEB_EXT_API_KEY`/`WEB_EXT_API_SECRET`；`AMO_CHANNEL` 默认 `listed`。提交前先做两次 AMO API 查询（见「自动提交 listed 的守卫」），结果写入 `build/signed/.amo-sign-status`；只有 `build/signed/*.xpi` 存在时才 `mv` 成 `dist/oj-timer-${ver}-firefox.xpi`；无 xpi 且状态以 `skipped:` 开头时输出「自动提交已跳过」，否则输出「未在 30 分钟内返回已签名包」的 `::warning::` 并提示运行补签名 workflow。RC 标签跳过此步，只发 zip，不占 AMO 版本号。
  - `说明本次未签名`：只有 `env.WEB_EXT_API_KEY` 或 `WEB_EXT_API_SECRET` 为空时执行，输出 `::warning::` 并让发布继续。
- 凭据注入：job 级 `env` 把 `secrets.AMO_JWT_ISSUER` / `secrets.AMO_JWT_SECRET` 映射成 `WEB_EXT_API_KEY` / `WEB_EXT_API_SECRET`，`web-ext` 原生读取这两个变量，避免密钥出现在命令行；`amo-sign.mjs` 优先读 `AMO_*`，缺失时回退 `WEB_EXT_*`。
- CI 门禁：`.github/workflows/ci.yml` 在打包后用同样的 `web-ext lint` 校验，push / PR 就能发现 AMO 不接受的清单问题。
- 关键不变量：
  - 产物名固定 `dist/oj-timer-<version>-firefox.zip`（未签名）与 `dist/oj-timer-<version>-firefox.xpi`（已签名）；`web-ext` 默认产物名由 manifest `name` 推导，必须改名。
  - `SHA256SUMS.txt` 与 `gh release create` 都要在 xpi 不存在时正常工作，用 `if ls dist/*.xpi >/dev/null 2>&1; then ...; fi` 而不是 `&&` 串联。
  - `.gitignore` 已经忽略 `dist/`、`*.zip`、`*.xpi`、`web-ext-artifacts/`、`*.pem`、`*.key`，签名产物与私钥都不会进仓库。
- 与旧方案的区别：签名从「用户自己想办法」变成发布会自动产出；未签名 zip 仍然发布，供开发和临时载入。

### 自动提交 listed 的守卫

`.github/scripts/amo-sign.mjs` 在加载 `web-ext` 前先做两次 AMO API 查询，避免与首次手动上传或重复发布冲突：

1. 带 JWT `GET /api/v5/addons/addon/{gecko.id}/versions/{manifest.version}/`：200 表示版本已存在（首次已手动上传或重跑）→ 写 `skipped:version-exists`，notice 跳过；非 404 的其他错误 → `skipped:api-unavailable` warning 跳过（带 JWT 仍查不到时可能返回 401 或 403，不能据此认定版本不存在）。
2. 匿名 `GET /api/v5/addons/addon/{gecko.id}/`：401/403/404 表示 add-on 尚未公开上架 → 写 `skipped:not-listed` notice 跳过；非 200 → `skipped:api-unavailable`。
3. 只有两次检查都通过才动态 import `web-ext/util/submit-addon`，调用 `signAddon(..., channel: "listed")`；成功写 `signed`，异常或下载为空写 `error`。`release.yml` 将无 xpi 且状态为 `skipped:*` 的发布视为预期，输出 notice 而不是 warning。

1.10.0 手动提交后，带 JWT 的版本查询已能找到该版本，所以自动提交会跳过（2026-12-17 的 Release run 50019962677 即如此）；如果版本查询异常或未找到，匿名查询在审核公开前返回 401/403/404 也会跳过。版本号一旦被 AMO 占用（包括手动提交但尚未审核），后续重跑都会跳过。

### 首次 listed 上架（1.10.0，已通过审核并公开上架）

现有 add-on 原为 unlisted（公开 API 匿名查询返回 401，hash `9ff86a33a14a4d6ca905`），2026-12-17 已由维护者按以下步骤手动提交 1.10.0 listed，2026-12-20 通过审核并公开上架。**不要重新 Submit a New Add-on**（会报 `Duplicate add-on ID found`）；以后用现有 add-on 升级版本：

1. 打开 addons.mozilla.org 开发者中心 → My Add-ons → OJ Timer → Manage Status & Versions → Upload a New Version。
2. 在上传窗口顶部点 **Change**，把 **On your own (unlisted)** 改成 **On this site (listed)**；上传 `dist/oj-timer-1.10.0-firefox.zip`（不是 xpi）。
3. 等 validator 通过（warning 可继续；1.10.0 的 Firefox 包不应再有 `version_name` 或 `background.scripts` 警告）。
4. 填 Describe Add-on：名称/摘要/详细说明/支持链接/隐私政策 URL/许可证用 `store/listing-zh.md` 与 `store/listing-en.md`；Add-on URL 建议 `oj-timer`（被占用再换）；分类选 **Alerts & Updates**（AMO 没有 Productivity，第二分类可选 Web Development）；截图用 `store/assets/screenshot-*.png` 三张 1280x800。
5. 数据披露：AMO 把“传输”定义为在扩展或本机浏览器之外处理；提交记录查询把 OJ 用户名/UID 与题目/比赛编号发给对应 OJ，所以 `required` 含 `personallyIdentifyingInfo` 与 `browsingActivity`；跨设备同步启用后可选 GitHub Token 会发送给 `api.github.com`，所以还要 `authenticationInfo`（三项见 `manifest.json` 的 `data_collection_permissions`）。Token 不写入 Gist。
6. Notes for Reviewers：无远程代码、源码未压缩、无需 source upload；不收集遥测、无开发者后端。
7. 提交并等待人工审核（1.10.0 已完成此步）；审核通过后版本变为 `public`。`v1.10.0` 发布时 CI 检测到版本已存在会跳过自动提交（已如此）；若 Release 无 xpi，审核通过后用 `sign-firefox.yml`（`submit=false`）补挂。

### 审核慢时的补签名

`.github/workflows/sign-firefox.yml`（手动触发）默认只查询并下载已签名的包；`submit=true` 时先运行同一个 `amo-sign.mjs` 提交 listed（已有版本或尚未上架会自动跳过）：

- 输入 `tag`（如 `v1.3.2-rc.2`），版本号从 tag 去掉 `v` 与 `-rc.N` 推导；`wait_seconds` 默认 0，只查一次；`submit` 默认 false，仅在该版本尚未提交 AMO 时需要（1.10.0 起首次已手动上传，通常不用勾）。
- `.github/scripts/amo_attach_xpi.py` 用 HS256 JWT（stdlib `hmac`/`base64`，`iss` = `AMO_JWT_ISSUER`）请求 `GET /api/v5/addons/addon/{gecko.id}/versions/{version}/`。
- `file.status` 为 `public` 时才下载 `file.url`；**下载请求必须带 `Authorization: JWT <token>`**（1.3.1 实测匿名裸 URL 返回 404；脚本始终带 JWT 下载）。
- 下载后 `gh release download <tag> -D dist -p '*.zip' --clobber`、`gh release upload <tag> <xpi> --clobber`，再用 `dist/*.zip` + `dist/*.xpi` 重算 `SHA256SUMS.txt` 并 `--clobber` 上传。
- 仍在审核或查不到时只打 `::warning::`；状态 `disabled`/`deleted` 时打 `::error::`，都不改动 Release。

## 凭据（一次性，需要账号所有者操作）

1. 用准备长期持有该 add-on 的账号登录 addons.mozilla.org。
2. 开发者中心 → Manage API Keys → Generate new credentials，得到 JWT issuer 与 secret（secret 只显示一次）。
3. 仓库 Settings → Secrets and variables → Actions 新建 `AMO_JWT_ISSUER`、`AMO_JWT_SECRET`。
4. add-on 与该账号绑定：`gecko.id` 固定为 `{04a8d881-cea6-42f2-a4ae-cbd6f7ad95f2}`，凭据丢失后同一 id 无法迁移到别的账号。

## 验证

- 本地可跑：`for f in common*.js polling.js background*.js content*.js popup*.js; do node --check "$f" || exit 1; done`、`node tests/run-tests.js`、`python scripts/package.py`。
- 本地可跑：把 `生成校验和` 与 `创建 GitHub Release` 里的 `files=` / `args=` 片段抽到临时脚本，在只有 zip、以及 zip+xpi 两种场景下各跑一次，行数相差 1。
- 本地不可跑：本机沙箱拒绝 npm 写入缓存（`EPERM ... _cacache`），`npx web-ext lint` 只能由 CI 执行；本地不要为了跑 lint 去装全局依赖。
- 已验证（1.3.1，2026-12-05）：手动上传 `-firefox.zip` 到 AMO，unlisted 自动验证 0 error / 14 warning（2 条来自 `strict_min_version` 115，12 条 `innerHTML`），人工审核通过后拿到 `9ff86a33a14a4d6ca905-1.3.1.xpi`；xpi 含 `META-INF/cose.manifest`、`cose.sig`、`manifest.mf`、`mozilla.sf`、`mozilla.rsa`，内容与仓库 zip 一致（只差版本字符串），已挂到 v1.3.1 Release 并写入 `SHA256SUMS.txt`。
- 已验证（v1.3.2-rc.2，2026-12-05）：Release run 47481911809 的签名步没在时限内等到审核，按设计降级为只发 zip；AMO 随后把版本 1.3.2 审为 `public`。补签名 run 47482529610 用 JWT 下载到 `oj-timer-1.3.2-firefox.xpi`（2186811 B）并附到 Release，`sha256sum -c` 三个产物全 OK，xpi 含 `META-INF/cose.manifest`、`cose.sig`、`manifest.mf`、`mozilla.sf`、`mozilla.rsa`。
- 教训（v1.3.2，2026-12-05）：AMO 对 unlisted 版本号是**永久占用**，删除版本对象也不释放字符串——重新上传 1.3.2 会得到 `Conflict: Version 1.3.2 was uploaded before and deleted.`。因此 rc 用过某个 `version` 后，正式版必须换一个新的 patch 号（本次改成 1.3.3），或复用已签名的 xpi。v1.4.0-rc.1 又占掉了 1.4.0，正式版因此改成 1.4.1：`-rc.N` 只写在 `version_name` 和标签里，`version` 与正式版相同，所以 RC 一签名就等于占掉正式版号。
- 已验证（v1.3.3，2026-12-05）：AMO 对同一 add-on 的后续版本自动通过，补签名 run 47483381480 拿到 `oj-timer-1.3.3-firefox.xpi`（2186803 B），`sha256sum -c` 三个产物全 OK；xpi 内 `manifest.json` 的 `version` 与 `version_name` 都是 1.3.3，含 5 个 `META-INF/` 签名条目。
- 已验证（v1.4.0-rc.1，2026-12-05）：Release run 47484674881 自动签名通过，附了 `oj-timer-1.4.0-firefox.xpi`（2186850 B），这也是 1.4.0 被 AMO 占用的原因。
- 已验证（v1.4.1，2026-12-05）：Release run 47485757697 成功，AMO 自动通过并附 `oj-timer-1.4.1-firefox.xpi`（2186843 B），Release 不是 prerelease；下载三个产物后 `sha256sum -c` 全 OK。
- 已验证：`v1.5.0-rc.1` 发布时签名步骤被跳过，Release 只含两个 zip 与 `SHA256SUMS.txt`、无 xpi，且为 prerelease；日志有 `RC 不签名：Firefox 签名只在正式版进行` 的 notice。
- 已验证（v1.5.0，2026-12-05）：Release run 47492013654 成功，AMO 自动通过并附 `oj-timer-1.5.0-firefox.xpi`（2188963 B），Release 不是 prerelease；xpi 内 `manifest.json` 的 `version` 与 `version_name` 都是 1.5.0，含 `META-INF/cose.manifest`、`cose.sig`、`manifest.mf`、`mozilla.sf`、`mozilla.rsa`，下载后 `sha256sum -c` 三个产物全 OK。
- 已验证（v1.5.1，2026-12-05）：Release run 47500887379 的签名步在 `Waiting for approval` 后报 `WebExtError: Getting details failed: Unauthorized`，错误体为 `JWT exp (expiration) is too long.`；AMO 实际已创建并审完 1.5.1，触发补签名 run 47501626252 后拿到 `oj-timer-1.5.1-firefox.xpi`（2191586 B，sha256 `66b1dcf1…`）并附加到 Release，`sha256sum -c` 三项 OK。web-ext 默认 `apiJwtExpiresIn = 60 * 5`，AMO 的 `MAX_APIKEY_JWT_AUTH_TOKEN_LIFETIME` 也是 `5 * 60`，默认值正好卡在上限；`.github/scripts/amo-sign.mjs` 已改用 240 秒留余量。
- 已验证（v1.5.1-rc.1，2026-12-05）：Release run 47495494313 成功，prerelease，只含两个 zip 与 `SHA256SUMS.txt`、无 xpi；日志同时出现 `RC 不校验 version.json` 与 `RC 不签名` 两条 notice，下载后 `sha256sum -c` 通过。
- 已验证（v1.5.1-rc.2，2026-12-05）：Release run 47497028581 成功，prerelease，只含两个 zip 与 `SHA256SUMS.txt`、无 xpi；下载后 `sha256sum -c` 通过。
- 已验证（v1.5.1-rc.3，2026-12-05）：Release run 47500242793 成功，prerelease，只含两个 zip 与 `SHA256SUMS.txt`、无 xpi；下载后 `sha256sum -c` 通过。
- 已验证（v1.5.2-rc.1，2026-12-05）：Release run 47503798058 成功，prerelease，只含两个 zip 与 `SHA256SUMS.txt`、无 xpi；日志有 `RC 不校验 version.json` 与 `RC 不签名` 两条 notice，上传的 `SHA256SUMS.txt` 与两个 asset 的 sha256 digest 一致。
- 已验证（v1.6.0-rc.1，2026-12-05）：Release run 47511074971 成功，prerelease，只含两个 zip 与 `SHA256SUMS.txt`、无 xpi；签名步骤 skipped，日志有 `RC 不校验 version.json` 与 `RC 不签名` 两条 notice；下载后 `sha256sum -c` 通过。
- 已撤回（v1.7.0-rc.1，2026-12-05）：误把未发布的 `1.6.0` 新功能当成新 MINOR 发布，资产 0 下载，Release 与 tag 已删除；改发 `v1.6.0-rc.2`。
- 已验证（v1.6.0-rc.2，2026-12-05）：CI run 47514074005 与 Release run 47514079887 成功，prerelease，只含两个 zip 与 `SHA256SUMS.txt`、无 xpi；签名步骤 skipped，日志有 `RC 不校验 version.json` 与 `RC 不签名` 两条 notice；下载后 `sha256sum -c` 通过。
- 已验证（v1.5.2，2026-12-05）：Release run 47506624889 的签名步输出 `##[warning]AMO_JWT_ISSUER / AMO_JWT_SECRET 未配置，跳过签名`，Release 只有两个 zip 与 `SHA256SUMS.txt`、无 xpi。根因是 `release.yml` 注入 `WEB_EXT_API_KEY`/`WEB_EXT_API_SECRET`，而 `amo-sign.mjs` 只读 `AMO_JWT_*`；提交 `c52a173` 让脚本兼容两套变量名。
- 已验证（v1.5.2 补签名，2026-12-05）：手动提交 run 47506831212 创建 AMO 1.5.2（version id `6812513`，status `unreviewed`）；审核通过后 attach run 47506937018 下载 `oj-timer-1.5.2-firefox.xpi`（2191574 B，sha256 `7fbc963e…`）并重算 `SHA256SUMS.txt`。xpi 80 entries，含 5 个 `META-INF/` 签名条目，`version` 与 `version_name` 都是 1.5.2；三个资产 `sha256sum -c` 全 OK。
- 已验证（v1.6.0，2026-12-05）：Release run 47523605489 成功（5m44s，非 prerelease），「AMO 签名（unlisted，仅正式版）」自动通过并附 `oj-timer-1.6.0-firefox.xpi`（2199639 B，sha256 `3025fd5c…`）；xpi 内 `manifest.json` 的 `version` 与 `version_name` 都是 1.6.0，下载后 `sha256sum -c` 三个产物全 OK。
- 已验证（v1.6.1，2026-12-05）：Release run 47528662332 成功（4m49s，非 prerelease），「AMO 签名（unlisted，仅正式版）」自动通过并附 `oj-timer-1.6.1-firefox.xpi`（2199722 B，sha256 `1a7500b0…`）；xpi 内 `manifest.json` 的 `version` 与 `version_name` 都是 1.6.1，下载后 `sha256sum -c` 三个产物全 OK。
- 已验证（v1.7.0，2026-12-08）：Release run 47629094686 成功（30m28s，非 prerelease），「AMO 签名（unlisted，仅正式版）」等待人工审核超时，按设计先只发布两个 zip 与 `SHA256SUMS.txt`、无 xpi；AMO version id `6816163`（approval URL `https://addons.mozilla.org/en-US/developers/addon/9ff86a33a14a4d6ca905/versions/6816163`）审核约 40 小时后变为 `public`，补签名 run 47960970521 下载 `oj-timer-1.7.0-firefox.xpi`（2202429 B，sha256 `46981ae4…`）并附到 Release，`SHA256SUMS.txt` 更新为 278 B（sha256 `82c2b61b…`）；三个资产 `sha256sum -c` 全 OK，xpi 共 80 个条目，manifest 的 `version` 与 `version_name` 都是 1.7.0，含 `META-INF/cose.manifest`、`cose.sig`、`manifest.mf`、`mozilla.sf`、`mozilla.rsa`。
- 已验证（Firefox 162.0.1，2026-12-17 本地）：临时载入 1.9.1 Firefox 包（zip 或解压目录）控制台 0 条清单警告，扩展策略正常；仓库根清单也能加载且不再出现 `version_name` 警告。正式版 Firefox 从 AMO 商店安装需上架后再确认。
- 已验证（v1.10.0，2026-12-17）：Release run 50019962677 成功（约 20 秒，非 prerelease），AMO 签名步日志输出「AMO 已存在版本 1.10.0，跳过自动提交」，`.amo-sign-status` 为 `skipped:version-exists`，Release 只含两个 zip 与 `SHA256SUMS.txt`、无 xpi（1.10.0 listed 手动提交待审核）；CI run 50019783698 成功。审核通过后用 `sign-firefox.yml`（`submit=false`）补挂 xpi。
- 已验证（v1.10.1，2026-12-17）：Release run 50053495368 成功（约 22 秒，非 prerelease），AMO 签名步因 add-on 尚未公开上架（匿名查询 HTTP 401）按设计跳过，Release 只含两个 zip 与 `SHA256SUMS.txt`、无 xpi；CI run 50053318109 成功。需在现有 add-on 手动上传 1.10.1，审核通过后用 `sign-firefox.yml`（`submit=false`）补挂 xpi。
- 已验证（v1.11.0，2026-12-20）：Release run 50598677908 成功（4m43s，非 prerelease），AMO listed 自动提交成功、1.11.0 已公开上架并附 `oj-timer-1.11.0-firefox.xpi`（2,245,138 B）；CI run 50598672523 成功。
- 已验证（v1.12.0，2026-12-20）：Release run 50625727483 成功（3m7s，非 prerelease），AMO listed 自动提交成功、1.12.0 已公开上架并附 `oj-timer-1.12.0-firefox.xpi`（2,260,998 B，97 个条目，含 5 个 `META-INF/` 签名条目）；CI run 50625473760 成功。
- 已验证（v1.13.0，2026-12-22）：Release run 50944331814 成功（非 prerelease），AMO listed 自动提交在 6 分钟内返回已签名 xpi（2,270,382 B，sha256 `dff4bd08…`，98 个条目）。
- 已验证（v1.13.1，2026-12-23）：Release run 51330362854 成功（非 prerelease，由 `release/1.13.1` 分支补发），AMO listed 自动提交在 4 分钟内返回已签名 xpi（2,271,589 B，sha256 `7297bedb…`，98 个条目，含 `META-INF/`）；CI run 51330352057 成功。
- 已验证（v1.14.0，2026-12-23）：Release run 51344070985 成功（非 prerelease），AMO listed 自动提交在 3 分钟内返回已签名 xpi（2,277,663 B，sha256 `788e9600…`，98 个条目，含 `META-INF/`）；CI run 51343906038 成功。
- 已验证（v1.15.0，2026-12-23）：Release run 51368244362 的 AMO listed 自动提交约 6 分钟返回已签名 xpi（2,279,549 B，sha256 `36020b4d…`，98 个条目，含 `META-INF/`），CI run 51368033822 成功；该 Release run 仅最后的 Edge 自动提交步骤因 `1.14.0` 仍待审（`InProgressSubmission`）失败，签名步骤与 Release 资产正常。
- 已验证（v1.15.0 商店状态，2026-12-27）：AMO API 返回 `current_version=1.15.0`、`status=public`，`1.10.0`–`1.15.0` 均已公开（Edge 状态见 [edge-store.md](edge-store.md)）。
- 已验证（v1.15.1，2027-01-01）：Release run 53082787192 的 AMO listed 自动提交约 3 分钟返回已签名 xpi（2,280,112 B，sha256 `d9b37019…`，98 个条目，含 `META-INF/`），CI run 53082686246 成功；Release 非 prerelease，GitHub Release 与 Edge 自动提交均成功。
- 已验证（v1.15.1 商店状态，2027-01-01）：AMO API 返回 `current_version=1.15.1`、`status=public`，`1.10.0`–`1.15.1` 均已公开（Edge 状态见 [edge-store.md](edge-store.md)）。
- 已验证（v1.15.2，2027-01-02）：Release run 53226857445 的 AMO listed 自动提交约 3 分钟返回已签名 xpi（2,281,995 B，sha256 `7c7d9529…`，98 个条目，含 `META-INF/`），CI run 53226762491 成功；Release 非 prerelease，GitHub Release 与 Edge 自动提交均成功（Edge 线上仍为 `1.15.1`，`1.15.2` 待审核）。
- 已验证（v1.15.2 商店状态，2027-01-02）：AMO API 返回 `current_version=1.15.2`、`status=public`，`1.10.0`–`1.15.2` 均已公开（Edge 状态见 [edge-store.md](edge-store.md)）。

## 下次不要

- [ ] 不要在 step 的 `if:` 里直接引用 `secrets` 上下文（GitHub 不允许，条件会静默失效），必须经 job 级 `env` 中转。
- [ ] 不要写 `ls x.xpi && files+=(x.xpi)`：GitHub 的 bash step 带 `set -e`，`ls` 失败会让整步退出；用 `if ...; then ...; fi`。
- [ ] 不要依赖 `web-ext` 的默认产物名，必须 `mv` 到 `oj-timer-<version>-firefox.xpi`。
- [ ] 不要给 RC 签名：RC 的 `version` 与正式版相同，一签名就会占掉正式版号（历史 1.4.0-rc.1 → 正式版 1.4.1）；`release.yml` 已对 `-rc.N` 跳过签名，RC 只发 zip。
- [ ] 不要改用四段版本给 RC 留号：Firefox 中 `1.4.0.1 > 1.4.0`，四段 RC 会排到正式版之后，正式版反而像降级。
- [ ] 不要用 web-ext 默认的 300 秒 JWT 直接提交：AMO 上限也是 300 秒，`exp - iat` 偶发落到 301 就会被 `JWT exp (expiration) is too long.` 拒绝；统一走 `.github/scripts/amo-sign.mjs` 的 240 秒版本，补签名脚本也用 240 秒。
- [ ] 不要让签名脚本只读 `AMO_JWT_*` 而 `release.yml` 注入 `WEB_EXT_*`：变量名错配不会报错，只会输出「未配置，跳过签名」并让 Release 成功但没有 xpi（v1.5.2 首次发布）。
- [ ] 不要只看 Release run 是 success 就认为签名成功：正式版必须核对 assets 里有 xpi，缺失时先查 AMO 版本状态，再用 `sign-firefox.yml` 补。
- [ ] 不要把 `release.yml` 因 `skipped:` 只发 zip 当成失败：首次 manual listed 上传后版本已存在、或 add-on 尚未公开上架时，自动提交会按设计跳过。
- [ ] 不要重新 Submit a New Add-on 把现有 add-on 转 listed：会报 `Duplicate add-on ID found`；走现有 add-on 的 Upload a New Version，并在上传窗口点 Change 选 On this site。
- [ ] 不要把 AMO 分类填 Productivity：AMO 当前没有该分类，选 Alerts & Updates（可选 Web Development）。
- [ ] 不要漏声明 `authenticationInfo`：可选 GitHub Token 会发送给 `api.github.com`，属于传输身份验证信息。
- [ ] 不要在 1.5.1 / 1.5.2 这类「AMO 已创建版本但下载失败」的情况下重新上传同版本号：版本号已被占用，直接用 `sign-firefox.yml` 补签名。
- [ ] 不要把 AMO secret 写进 workflow 文件或命令行参数；只走 Secrets → env。
- [ ] 不要按“秒”填 `--approval-timeout`：web-ext 接收毫秒，填 `1800` 等于 1.8 秒，会立刻 `Approval: timeout exceeded`。
- [ ] 不要以为提交就立刻拿到签名：首次 listed 提交和后续版本都要人工审核，`--approval-timeout` 要按小时算，签名步必须 `continue-on-error` 让发布继续。
- [ ] 不要依赖 xpi 内 `manifest.json` 是第一个 zip 条目：AMO 会按字母序重打包（1.3.1 的 xpi 首条目是 `background.js`）。
- [ ] 不要以为 listed 之后还要手动更新：AMO listed 版本审核通过后由浏览器自动更新；unlisted 版本没有更新机制，装了就固定在当前版本。
- [ ] 不要用裸 `file.url` 下载签名包：1.3.1 实测匿名 GET 返回 404，脚本必须带 `Authorization: JWT`。
- [ ] 不要为了等审核把 Release 卡住：审核可能几小时到几天（1.7.0 约 40 小时），用补签名 workflow 后补即可。
- [ ] 不要在 `unzip -d build/firefox` 前省略 `mkdir -p build/firefox`：`unzip` 只创建末级目录，父目录 `build` 不存在时直接以 exit 2 失败（2026-12-05 的 CI run 47480488289 就是这样挂的）。
- [ ] 不要把 `strict_min_version` 定在 140 以下：`data_collection_permissions` 从 Firefox 140 才有，低于它会触发 AMO 警告（1.3.1 的 14 条警告中 2 条来自这里；现已改为 `140.0`）。

## 相关

- 设计：[2026-12-05-firefox-signing-design.md](../superpowers/specs/2026-12-05-firefox-signing-design.md)
- 计划：[2026-12-05-firefox-signing.md](../superpowers/plans/2026-12-05-firefox-signing.md)
- 相关主题：[release-and-git.md](release-and-git.md)、[语义化版本](../versioning.md)
- 相关提交：`663b3e8`（设计与计划）、`2e90fd4`（rc.2 版本号）、`bb79f5f` + `3087d53`（补签名 workflow）