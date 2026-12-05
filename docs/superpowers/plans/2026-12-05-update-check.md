# 设置页手动检测更新 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在设置页项目信息里加一个手动「检查更新」按钮，查询 GitHub 最新正式版并展示结果，不自动检查、不写存储。

**Architecture:** 版本比较与结果判定做成 `common.js` 的纯函数（Node 测试可覆盖）；`popup.js` 只负责一次 `fetch`、可选权限兜底和 DOM 渲染；两个清单加 `optional_host_permissions` 作为 CORS 被拦截时的兜底。

**Tech Stack:** 原生 JavaScript（无构建）、Chrome MV3 / Firefox MV3、Node vm 测试。

**Spec:** `docs/superpowers/specs/2026-12-05-update-check-design.md`

## Global Constraints

- 只做手动检查：不加 alarms、不加后台任务、不发通知、不写 storage。
- 请求只发往 `https://api.github.com/repos/qingzhixing/oj-timer/releases/latest`；不携带本地数据。
- 不自动打开页面、不自动下载；发现新版本只提供「查看更新」入口，由用户点击。
- `html_url` 必须匹配 `https://github.com/qingzhixing/oj-timer/releases/` 前缀，否则回退到 `REPO_URL + "/releases/latest"`。
- 版本比较最多 4 段数字、缺段视为 0、忽略前导 `v` 与 `-rc.N` 后缀。
- 新功能 → MINOR：`1.5.0` / `1.5.0-rc.1`；RC 不签名，只有正式版提交 AMO。
- 验证命令：`node --check common.js background.js content.js popup.js`、`node tests/run-tests.js`、`python scripts/package.py`。

## Review Focus

- 网络失败/超时/403 限流时，界面必须有结果文案和 Releases 出口，不能卡在「检查中…」。
- 可选权限被拒绝后不能反复弹窗；一次点击最多申请一次。
- `published_at` 缺失或格式异常时不能把乱码拼进文案。
- `version_name` 带 RC 后缀时，数值相等要区分「正式版已发布」与普通「已是最新」。
- 新按钮不能让设置页在 396×520 的 popup 里溢出或换行错位。

---

### Task 1: 版本比较与结果判定纯函数

**Files:**
- Modify: `common.js`（`versionInfo` 之后，约 `:167`）
- Test: `tests/run-tests.js`（`版本信息` 测试段附近）

**Interfaces:**
- Produces: `OJ.compareVersions(a, b) -> -1 | 0 | 1 | null`
- Produces: `OJ.updateCheckStatus(currentVersion, currentName, latestTag, publishedAt) -> { kind, text, newer }`，kind ∈ `"newer" | "current" | "test-equal" | "ahead" | "invalid"`

- [ ] **Step 1: 写失败测试**

在 `tests/run-tests.js` 新增 section「检查更新：版本比较与文案」，断言：

```js
ok("v 前缀与缺段视为 0", OJ.compareVersions("v1.5", "1.5.0") === 0);
ok("补丁升级", OJ.compareVersions("1.5.0", "v1.5.1") === -1);
ok("次要升级", OJ.compareVersions("1.5.9", "v1.6.0") === -1);
ok("主要升级", OJ.compareVersions("1.9.9", "v2.0.0") === -1);
ok("四段比较", OJ.compareVersions("1.5.0.2", "1.5.0.1") === 1);
ok("非法版本", OJ.compareVersions("abc", "1.5.0") === null);
ok("最新正式版更新", OJ.updateCheckStatus("1.4.1", "1.4.1", "v1.5.0", "2026-12-06T10:00:00Z").kind === "newer");
ok("日期", OJ.updateCheckStatus("1.4.1", "1.4.1", "v1.5.0", "2026-12-06T10:00:00Z").text.indexOf("2026-12-06") >= 0);
ok("已是最新", OJ.updateCheckStatus("1.5.0", "1.5.0", "v1.5.0", "").text === "已是最新（v1.5.0）");
ok("RC 遇上正式版", OJ.updateCheckStatus("1.5.0", "1.5.0-rc.1", "v1.5.0", "").kind === "test-equal");
ok("RC 领先正式版", OJ.updateCheckStatus("1.6.0", "1.6.0-rc.1", "v1.5.0", "").kind === "ahead");
ok("非法 tag", OJ.updateCheckStatus("1.5.0", "1.5.0", "latest", "").kind === "invalid");
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/run-tests.js`
Expected: 新 section 报 `OJ.compareVersions is not a function`（或 `undefined`），其余旧用例仍通过。

- [ ] **Step 3: 实现两个函数并导出**

`compareVersions` 用 `/^(\d+(?:\.\d+){0,3})/` 提取数字段，补零到 4 段逐段比较。`updateCheckStatus` 复用同一解析；`isTest` 用 `versionInfo({ version_name: currentName }).isTest`；日期从 `publishedAt` 取前 10 位且匹配 `/^\d{4}-\d{2}-\d{2}$/`。导出加到 `common.js:1396` 的返回对象。

- [ ] **Step 4: 跑全量测试**

Run: `node tests/run-tests.js`
Expected: `全部通过：pass=302 fail=0`（302 + 新增条数）。

- [ ] **Step 5: Commit**

```bash
git add common.js tests/run-tests.js
git commit -m "feat: 增加版本比较与更新结果判定"
```

### Task 2: 设置页按钮、网络检查与结果渲染

**Files:**
- Modify: `manifest.json`、`manifest.firefox.json`
- Modify: `popup.html:121-132`
- Modify: `popup.js`（`REPO_URL` 附近加常量；`openRepo` 绑定之后加处理）
- Modify: `popup.css`（`.projectInfo` 附近）
- Test: 无 Node 测试，靠 Task 4 的手工/截图检查

**Interfaces:**
- Consumes: `OJ.versionInfo`、`OJ.updateCheckStatus`
- Produces: `#checkUpdate`、`#updateStatus`，以及内部 `checkUpdate()` / `fetchLatestRelease(retried)`

- [ ] **Step 1: 清单加可选权限**

两个清单的 `host_permissions` 之后加：

```json
"optional_host_permissions": ["https://api.github.com/*"],
```

- [ ] **Step 2: 改 popup 结构**

项目信息卡片改为「按钮行（仓库 + 检查更新）→ 仓库地址 → 状态行（默认 `hidden`）」，状态行：

```html
<p class="formNote updateStatus" id="updateStatus" role="status" aria-live="polite" hidden></p>
```

- [ ] **Step 3: 实现检查逻辑**

`popup.js` 加 `API_LATEST`、`API_ORIGIN`、`RELEASES_URL` 常量；点击后禁用按钮、状态「检查中…」；`fetch` 带 `AbortController` 8 秒超时；仅对 `TypeError`（网络/CORS）申请一次 `ext.permissions.request({ origins: [API_ORIGIN] })` 并重试；HTTP 非 2xx 直接失败。成功时校验字符串字段与 `html_url` 前缀，调用 `OJ.updateCheckStatus`，`newer` 时在状态行追加「查看更新」按钮打开 Release；失败时显示「检查失败，请稍后重试」并追加「打开 Releases」按钮。所有路径都用 `finally` 恢复按钮可用。

- [ ] **Step 4: 样式**

`.projectActions` 横向排列两按钮，窄宽度允许换行；`.updateStatus` 设置上边距，`[hidden]` 不占位。

- [ ] **Step 5: 语法检查**

Run: `node --check popup.js`
Expected: 无输出、退出码 0。

- [ ] **Step 6: Commit**

```bash
git add manifest.json manifest.firefox.json popup.html popup.js popup.css
git commit -m "feat: 设置页手动检查更新"
```

### Task 3: 隐私说明与功能文档

**Files:**
- Modify: `docs/privacy.html`（中文 `:145` 表格、`:150` 声明；英文 `:202`、`:212`）
- Modify: `README.md`（`:35` 功能列表、`:99` 设置页说明）
- Modify: `store/listing-zh.md`、`store/listing-en.md`（功能描述）

- [ ] **Step 1: 隐私页中英文补充**

中文加一行：「检查更新」会向 `api.github.com` 请求公开的 Release 信息，只发送 IP 与浏览器 UA，不发送本地数据；结果只在界面展示，不保存。英文对应一句。不改 `data_collection_permissions`。

- [ ] **Step 2: README / 商店文案**

功能列表加「手动检查更新，发现新版本直接打开 Releases」；设置页说明补按钮位置。商店文案各加一句，不宣称自动更新。

- [ ] **Step 3: 检查链接与措辞**

Run: `git diff --check`
Expected: 无空白错误。

- [ ] **Step 4: Commit**

```bash
git add docs/privacy.html README.md store/listing-zh.md store/listing-en.md
git commit -m "docs: 说明手动检查更新与网络请求"
```

### Task 4: 版本号 1.5.0-rc.1、素材与端到端验证

**Files:**
- Modify: `manifest.json:4-5`、`manifest.firefox.json:4-5`、`popup.html:20,126`、`tests/preview.html:17,55,136`、`store/build_assets.py:118,142,161`、`store/README.md`、`docs/attempts/README.md:5`、`docs/versioning.md`、`AGENTS.md`
- Regenerate: `store/assets/*`、`docs/screenshot-popup.png`

- [ ] **Step 1: 全量替换版本串**

`1.4.1` → `1.5.0`，`1.4.1-rc.1` → `1.5.0-rc.1`（只改活字符串；历史记录里的旧版本号不动）。`docs/versioning.md` 同时更新 §3.1 当前 main、§4.1 表格、§8 状态为新版本待发布。

- [ ] **Step 2: 重建素材与截图**

Run: `python store/build_assets.py`
Then: headless Chrome `--headless=new --window-size=396,520 --force-device-scale-factor=1 --screenshot=docs/screenshot-popup.png popup.html`（需要扩展 API shim，沿用上次命令）。
Expected: 素材尺寸校验通过；截图仍 396×520 且按钮不溢出。

- [ ] **Step 3: 全量验证**

Run: `node --check common.js background.js content.js popup.js`
Run: `node tests/run-tests.js`
Run: `python scripts/package.py`
Expected: 语法通过、测试全过、两个 zip 生成且首条目 `manifest.json`。

- [ ] **Step 4: 检查包结构**

用 `zipfile` 断言两个 zip 无 `tests/`、`scripts/`、`dist/` 前缀，Firefox 包 background 为 `scripts`，Chrome 为 `service_worker`，manifest version 为 `1.5.0`、version_name 为 `1.5.0-rc.1`。

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore: 开始 v1.5.0-rc.1"
```

## 发布（需用户确认）

本地验证通过后，打 annotated tag `v1.5.0-rc.1` 并推送；RC 按新规则不签名，Release 只含两个 zip 与 SHA256SUMS。正式版 `v1.5.0` 在用户确认后另发，届时提交 AMO 签名。

## 实现修订（2026-12-05）

原计划用 GitHub API + 可选权限兜底，因未登录限流 403/429 改为静态文件：`popup.js` 的 `VERSION_FILES` 读 `main` 的 `version.json`（备用 jsDelivr），删除 `optional_host_permissions`，新增仓库根 `version.json`；正式版发布前更新该文件，`release.yml` 对正式版校验。Task 2/3 的 API 描述按此修订执行。
