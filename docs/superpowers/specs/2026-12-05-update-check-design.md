# 设置页手动检测更新 — 设计

日期：2026-12-05
状态：待批准

## 目标

在设置页「项目信息」里加一个**手动**「检查更新」按钮：

- 点击后向 GitHub 查询最新正式版 Release，与本扩展的版本比较。
- 结果直接显示在按钮下方：已是最新 / 发现新版本（含版本号与发布日期）。
- 发现新版本时提供「查看更新」入口，打开对应 Release 页面；不自动下载、不自动安装。
- 不做后台定时检查、不发通知、不新增任何自动行为。

## 非目标

- 自动更新或静默下载；Chrome zip / Firefox unlisted 都没有可用的自动更新通道。
- 检查预发布（RC）版本。GitHub 的 `releases/latest` 本来就排除 prerelease 与 draft。
- 区分浏览器给出直链下载。包都在 Release 页面，由用户自己选 zip / xpi。
- 上架商店后的商店更新机制（由商店负责）。

## 现状与约束（recon）

- 设置页项目信息在 `popup.html:121-132`：版本号 `#projectVersion`（`:126`）、「打开 GitHub 仓库」`#openRepo`（`:130`）、仓库地址文本（`:131`）。
- 打开仓库的处理在 `popup.js:1451-1453`，仓库常量 `REPO_URL` 在 `popup.js:6`。
- 版本信息来自 `common.js:156-167` 的 `versionInfo()`：`version` 是清单里的核心版本（如 `1.4.1`），`name` 是 `version_name`（RC 构建形如 `1.5.0-rc.1`），`isTest` 标记测试构建。
- 两个清单目前都没有 GitHub 的 host 权限。扩展页跨域 fetch 在服务端返回 CORS 头时可直接成功；GitHub API 返回 `Access-Control-Allow-Origin: *`，所以正常路径不需要新权限。
- 兜底：如果浏览器仍然拦截（无 CORS 放行 / 企业策略），再按需申请 `https://api.github.com/*` 的可选 host 权限并重试一次；声明为 `optional_host_permissions`，安装时不提示、不预先授予。
- 测试在 Node 里用 vm 加载 `common.js`；`popup.js` 不进 Node 测试，所以版本比较与结果判定放在 `common.js` 的纯函数里。

## 行为

### 入口

`popup.html` 项目信息卡片里，在「打开 GitHub 仓库」旁加：

- `<button id="checkUpdate">检查更新</button>`
- 状态行 `<p id="updateStatus" role="status" aria-live="polite"></p>`（默认空，不占视觉重量）

### 检查流程

1. 点击按钮 → 禁用按钮，状态显示「检查中…」。
2. `fetch("https://api.github.com/repos/qingzhixing/oj-timer/releases/latest", { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(8000) })`。
3. 成功：读取 `tag_name`、`html_url`、`published_at`，只接受前两者均为字符串的响应；`html_url` 必须以 `https://github.com/qingzhixing/oj-timer/releases/` 开头，否则回退到 `REPO_URL + "/releases/latest"`。
4. 失败（网络错误、超时、非 2xx、JSON 解析失败）：若 `ext.permissions && ext.permissions.request` 可用，申请 `https://api.github.com/*` 后重试一次；仍失败则显示「检查失败，请稍后重试」。
5. 最终恢复按钮可用，状态保留本次结果，直到下一次点击。

### 版本比较与文案

比较对象：`versionInfo(manifest).version`（数值核心版本）与 Release `tag_name` 去掉前缀 `v` 后的数值核心版本。比较按段做数值比较，最多 4 段，缺段视为 0；RC 后缀只在「当前是测试构建」时影响文案，不改变数值比较。

| 情况 | 状态文案 |
| --- | --- |
| 最新版 > 当前核心版 | 「发现新版本 vX.Y.Z（YYYY-MM-DD）」+「查看更新」按钮 |
| 相等，当前不是测试构建 | 「已是最新（vX.Y.Z）」 |
| 相等，当前是测试构建（如 1.5.0-rc.1 vs 1.5.0） | 「正式版 vX.Y.Z 已发布，当前是测试版」+「查看更新」 |
| 最新版 < 当前核心版（当前 RC 走在正式版前面） | 「当前版本比最新正式版新（最新正式版 vX.Y.Z）」 |
| 失败 | 「检查失败，请稍后重试；也可直接打开 Releases」 |

「查看更新」打开 `html_url`；失败时打开 `REPO_URL + "/releases/latest"`。日期用 `published_at` 的 `YYYY-MM-DD` 部分；缺失就不显示括号。

### 纯函数（放 `common.js`，供测试）

- `compareVersions(a, b)`：解析开头的 `v`、1–4 段数字；返回 -1 / 0 / 1；任一侧无数字段时返回 `null`。
- `updateCheckStatus(currentVersion, currentName, latestTag, publishedAt)`：返回 `{ kind, text, newer, url }`，kind 为 `"newer" | "current" | "test-equal" | "ahead" | "invalid"`。不发起网络请求，不读 DOM。

### 存储与自动行为

无。不写 storage、不加 alarms、不发通知；关闭 popup 即结束，不保留「上次检查时间」。

## 涉及文件

- `manifest.json`、`manifest.firefox.json`：加 `"optional_host_permissions": ["https://api.github.com/*"]`。
- `common.js`：`compareVersions`、`updateCheckStatus` 并导出。
- `popup.html`：按钮与状态行。
- `popup.js`：点击处理、fetch、权限兜底、渲染结果；`REPO_URL` 复用。
- `popup.css`：状态行与「查看更新」入口的排版（沿用现有表单/按钮风格）。
- `tests/run-tests.js`：纯函数用例（相等、补丁/次要/主要升级、`v` 前缀、四段、RC 当前版本、非法 tag）。
- 文档：`README.md` 功能列表与设置页说明；`docs/privacy.html` 中英文补充「检查更新会向 api.github.com 发请求，只有 IP 与 UA」；`docs/versioning.md`、`AGENTS.md`、`store/README.md` 的版本串。
- 版本号全量改为 `1.5.0` / `1.5.0-rc.1`（新功能 → MINOR，按 `docs/versioning.md`）。

## 隐私

请求只发往 `https://api.github.com`，不携带任何本地数据（无账号、无计时、无设置），服务端能看到 IP 与 User-Agent。结果只读展示，不落盘。需要在隐私页中英文各补一行说明。Firefox 的 `data_collection_permissions` 声明不变（仍是查询 OJ 提交所需的两项）。

## 验证

- `node --check common.js popup.js` 等五个脚本。
- `node tests/run-tests.js`：现有 302 条 + 新增纯函数用例全过。
- `python scripts/package.py`：两个 zip 仍只含白名单文件，manifest 含新键。
- 手工：无网络时显示失败并可打开 Releases；正常网络下 `v1.4.1` 显示「已是最新」；把本地 `version_name` 临时改小/改大各看一次文案（不提交）。
- CI：push 后 CI 绿。

## 风险

- 未认证 GitHub API 限流 60 次/小时/IP；手动检查的频率远低于此，失败时仍有 Releases 入口。
- 少数浏览器/策略可能拦截扩展页跨域请求；失败时按需申请可选权限重试，仍失败则给出明确出口，不影响其他功能。
- 纯字符串版本比较不处理 `v1.5` 与 `v1.5.0` 的差异（视为相等），对当前发布规则足够。

## 回滚

删除按钮与处理函数、移除两个清单里的 `optional_host_permissions`，即回到现状；不涉及数据迁移。

## 实现修订（2026-12-05）：改用静态 version.json

原设计调用 GitHub API。实测未登录 API 会 403/429（60 次/小时/IP），且 `github.com` 在用户网络下不可达，因此不再调用 API：

- 主源 `https://raw.githubusercontent.com/qingzhixing/oj-timer/main/version.json`，网络错误 / 超时 / 403 / 429 / 5xx 时备用 `https://cdn.jsdelivr.net/gh/qingzhixing/oj-timer@main/version.json`。
- 格式：`{ "version": "1.4.1", "published_at": "2026-12-05", "html_url": "https://github.com/qingzhixing/oj-timer/releases/tag/v1.4.1" }`。
- 删除两个清单的 `optional_host_permissions` 与 `permissions.request` 兜底；失败提示按 `http-403`、`timeout`、`network` 等分类。
- 发布正式版前必须更新 `version.json` 并推送 `main`；`release.yml` 校验清单与 `version.json` 一致（RC 跳过）。
