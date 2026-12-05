# 悬浮胶囊开关、反馈诊断与记录页统计 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.
>
> **状态：** 已实现并验证（2026-12-05）；单元测试 pass=380，preview 的 pill/stats/feedback 测试通过，打包成功；未做真实扩展加载冒烟，未发布。

**Goal:** 增加默认开启的胶囊显示开关、脱敏诊断导出与反馈入口，并让记录页 AC 统计只展示启用的 OJ。

**Architecture:** `common.js` 负责设置默认值、诊断快照和平台过滤纯函数；`content.js` 只负责把 showPill 映射到 shadow host 的 display；`popup.js` 负责设置页与记录页渲染、下载和打开链接；Issue 表单是纯静态 YAML。

**Tech Stack:** 原生 JavaScript（无构建）、Chrome MV3 / Firefox MV3、Node vm 测试、Chrome headless 预览测试。

**Spec:** `docs/superpowers/specs/2026-12-05-pill-feedback-diagnostics-design.md`

## Global Constraints

- `showPill` 默认 true；旧安装没有该字段时由 `mergeSettings` 补 true，不做迁移写入。
- 胶囊隐藏只改显示，不停止计时、轮询或记录。
- 诊断 JSON 不包含账号值、Token、Gist ID/链接、题目标题/链接/pid/key。
- 诊断导出只写本地文件，不上传；反馈按钮只打开 GitHub。
- 记录页统计只改变展示，不改变 `platformSummary` 的统计口径或历史数据。
- 所有用户可见文案用直白中文，面向普通用户。
- 本次不改版本号、不发布、不提交 AMO。
- 验证命令：`node --check common.js background.js content.js popup.js`、`node tests/run-tests.js`、`python scripts/package.py`。

## Review Focus

- 胶囊隐藏后，计时器仍按原逻辑运行；设置变化能即时反映到已打开的页面。
- 诊断文件的字段全部可解释，且用真实带敏感数据的样本验证不泄漏。
- 全禁用 OJ 时记录页不出现空白网格或六个 0。
- Issue 表单的 id 唯一、必填项合理、标签存在；config 不产生空白 Issue。
- 新增设置项不会破坏旧设置备份导入/导出。

---

### Task 1: 设置默认值与诊断快照纯函数

**Files:**
- Modify: `common.js:8-27`（DEFAULT_SETTINGS）
- Modify: `common.js:1769-1784`（导出块）
- Test: `tests/run-tests.js`（默认设置段、备份段附近）

**Interfaces:**
- Produces: `OJ.DEFAULT_SETTINGS.showPill === true`
- Produces: `OJ.diagnosticsSnapshot(input) -> object`
- Produces: `OJ.browserSnapshot() -> { name, version, userAgent }`（内部使用，可不导出）

- [x] **Step 1: 写失败测试**

在 `tests/run-tests.js` 的默认设置段增加：

```js
ok("默认显示悬浮胶囊", OJ.DEFAULT_SETTINGS.showPill === true);
ok("旧设置补上显示胶囊", OJ.mergeSettings({}).showPill === true);
ok("显式关闭显示胶囊", OJ.mergeSettings({ showPill: false }).showPill === false);
ok("设置备份保留显示胶囊", OJ.sanitizeSettings({ showPill: false }).showPill === false);
```

新增 section「诊断快照：脱敏与计数」，构造：

```js
var diag = OJ.diagnosticsSnapshot({
  settings: {
    cfHandle: "secret-handle",
    autoStartByPlatform: { codeforces: true },
    enabledPlatforms: { codeforces: true, luogu: true },
    showPill: false
  },
  timers: {
    "cf:secret": {
      platform: "codeforces", status: "running", title: "Secret Title",
      url: "https://example.com/secret", pid: "secret", startedAt: 1000,
      accumulatedMs: 2000, lastError: "network https://secret.example/x"
    }
  },
  history: [{ platform: "codeforces", title: "Secret History", url: "https://example.com/h" }],
  sync: { gistId: "gist-secret", gistUrl: "https://gist.github.com/gist-secret", lastError: "boom" },
  hasToken: true,
  manifest: { version: "1.6.1", version_name: "1.6.1" },
  browser: { name: "Chrome", version: "131.0", userAgent: "test-agent" },
  now: 5000
});
var text = JSON.stringify(diag);
ok("诊断快照已导出", typeof OJ.diagnosticsSnapshot === "function");
ok("诊断不含账号/Gist/Token/题目", text.indexOf("secret-handle") < 0 &&
  text.indexOf("gist-secret") < 0 && text.indexOf("Secret Title") < 0 &&
  text.indexOf("Secret History") < 0 && text.indexOf("secret.example") < 0);
ok("诊断统计 AC 数", diag.counts.acByPlatform.codeforces === 1);
ok("诊断统计计时状态", diag.counts.statusCounts.running === 1);
ok("诊断包含同步错误", diag.errors.some(function (e) { return e.source === "sync"; }));
ok("诊断隐藏链接", text.indexOf("https://") < 0);
```

- [x] **Step 2: 跑测试确认失败**

Run: `node tests/run-tests.js`
Expected: 新断言报 `OJ.diagnosticsSnapshot is not a function` 或 `DEFAULT_SETTINGS.showPill` 为 undefined；旧用例仍通过。

- [x] **Step 3: 实现**

- `DEFAULT_SETTINGS` 增加 `showPill: true`（放在 `notify` 前或后均可）。
- 在 `platformSummary` 附近新增 `browserSnapshot()`、`diagText()`、`diagnosticsSnapshot()`：
  - `diagText(s)`：`cleanText` 后把 `https?://\S+` 替换为 `[链接已隐藏]`，邮箱替换为 `[邮箱已隐藏]`，截断 300。
  - 账号布尔按 `PLATFORMS[*].accountKey` 生成，不输出值。
  - 计时器只输出 platform/status/durationMs/lastError；`durationMs` 用 `elapsedMs(t, now)`。
  - `errors` 合并 sync.lastError 和每个计时器 lastError。
- 在导出块增加 `diagnosticsSnapshot: diagnosticsSnapshot`。

- [x] **Step 4: 跑全量测试**

Run: `node tests/run-tests.js`
Expected: 全部通过，pass 数比基线多新增条数。

- [x] **Step 5: Commit**

```bash
git add common.js tests/run-tests.js
git commit -m "feat: 增加诊断快照与胶囊显示默认值"
```

### Task 2: 设置页胶囊开关与内容脚本即时隐藏

**Files:**
- Modify: `popup.html:103`（notify 前）
- Modify: `popup.js:752`（renderSettings）、`popup.js` bind 区
- Modify: `content.js`（buildUI / applyPillVisibility / onChanged）
- Test: `tests/preview.html`（设置页勾选与保存）

**Interfaces:**
- Produces: `#showPill` 复选框，默认勾选。
- Consumes: `showPill` 设置经 background 写入 storage。

- [x] **Step 1: 写失败测试**

在 `tests/preview.html` 新增 `runPillSettingTest`，通过 `?pilltest=1` 触发：

```js
var d = frame.contentDocument;
var w = frame.contentWindow;
var box = d.getElementById("showPill");
if (!box) return fail("no showPill");
if (!box.checked) return fail("default unchecked");
box.checked = false;
box.dispatchEvent(new w.Event("change", { bubbles: true }));
setTimeout(function () {
  if (w.__SAMPLE__.settings.showPill !== false) return fail("not saved");
  document.title = "PILL_PASS";
}, 120);
```

- [x] **Step 2: 跑测试确认失败**

Run: `chrome --headless=new ... "file:///.../tests/preview.html?pilltest=1"`，抓 `<title>`。
Expected: `PILL_FAIL no showPill`。

- [x] **Step 3: 实现**

- popup.html 增加开关和说明。
- popup.js `renderSettings` 设置 checked；bind 时 change 调用 `saveSettings({ showPill: box.checked })`。
- content.js 增加 `applyPillVisibility()`，buildUI 末尾和 settings onChanged 分支调用。
- 隐藏/恢复使用 `setProperty("display","none","important")` / `removeProperty("display")`。

- [x] **Step 4: 跑预览测试与全量测试**

Run: `chrome ... preview.html?pilltest=1`，Expected: `PILL_PASS`。
Run: `node tests/run-tests.js`，Expected: 全部通过。

- [x] **Step 5: Commit**

```bash
git add popup.html popup.js content.js tests/preview.html
git commit -m "feat: 增加悬浮胶囊显示开关"
```

### Task 3: 记录页统计只展示启用 OJ

**Files:**
- Modify: `popup.js:706-729`（renderHistory）
- Modify: `popup.css:853`（.ojStats 空状态）
- Test: `tests/preview.html`（statstest）

**Interfaces:**
- Consumes: `OJ.enabledPlatformIds(settings)`。

- [x] **Step 1: 写失败测试**

新增 `runStatsFilterTest`，通过 `?statstest=1&only=codeforces,luogu` 触发：

```js
var names = Array.prototype.map.call(d.querySelectorAll("#ojStats .ojStatName"), function (el) {
  return el.textContent.trim();
});
if (names.join("|") !== "Codeforces|洛谷") return fail("names=" + names.join(","));
var nums = Array.prototype.map.call(d.querySelectorAll("#ojStats .ojStatNums"), function (el) {
  return el.textContent.trim();
});
if (nums.join(",") !== "1,1") return fail("nums=" + nums.join(","));
document.title = "STATS_PASS";
```

再通过 `?statstest=1&off=1` 断言 `#ojStats .empty` 存在且文案为「还没有启用任何 OJ，去设置里打开一个吧」。

- [x] **Step 2: 跑测试确认失败**

Run: `chrome ... preview.html?statstest=1&only=codeforces,luogu`
Expected: `STATS_FAIL names=Codeforces,AtCoder,...`。

- [x] **Step 3: 实现**

- renderHistory 用 `OJ.enabledPlatformIds(state.settings)` 遍历。
- 无启用平台时追加 `emptyBox(...)`。
- popup.css 增加 `.ojStats .empty { grid-column: 1 / -1; }`。

- [x] **Step 4: 跑预览与全量测试**

Run: 两个 statstest 变体，Expected 均为 PASS。
Run: `node tests/run-tests.js`，Expected 全部通过。

- [x] **Step 5: Commit**

```bash
git add popup.js popup.css tests/preview.html
git commit -m "feat: 记录页只统计启用的 OJ"
```

### Task 4: 反馈与诊断设置区

**Files:**
- Modify: `popup.html:139`（项目信息前）
- Modify: `popup.js`（REPORT_URL、exportDiagnostics、bind）
- Test: `tests/preview.html`（feedbacktest）

**Interfaces:**
- Produces: `#exportDiagnostics` 与 `#reportIssue` 按钮。
- Produces: `exportDiagnostics()` 下载 `oj-timer-diagnostics-YYYYMMDD.json`。

- [x] **Step 1: 写失败测试**

在 preview STUB 里让 `chrome.tabs.create` 记录 URL，并暴露 `window.__openedUrl`。

新增 `runFeedbackTest`，通过 `?feedbacktest=1` 触发：

```js
var d = frame.contentDocument;
var w = frame.contentWindow;
var exportBtn = d.getElementById("exportDiagnostics");
var issueBtn = d.getElementById("reportIssue");
if (!exportBtn || !issueBtn) return fail("buttons missing");
var oldCreateObjectURL = w.URL.createObjectURL;
var captured = null;
w.URL.createObjectURL = function (blob) { captured = blob; return "blob:test"; };
exportBtn.click();
issueBtn.click();
setTimeout(function () {
  if (!captured) return fail("no download");
  if (w.__openedUrl !== "https://github.com/qingzhixing/oj-timer/issues/new/choose") return fail("url=" + w.__openedUrl);
  document.title = "FEEDBACK_PASS";
}, 150);
```

- [x] **Step 2: 跑测试确认失败**

Run: `chrome ... preview.html?feedbacktest=1`
Expected: `FEEDBACK_FAIL buttons missing`。

- [x] **Step 3: 实现**

- popup.html 增加「反馈与诊断」区块与说明。
- popup.js 增加 `REPORT_URL`、`browserSnapshot` 调用、`exportDiagnostics()`，bind 两个按钮。
- 下载 MIME 用 `application/json;charset=utf-8`，提示「已导出诊断信息」。

- [x] **Step 4: 跑预览与全量测试**

Run: `chrome ... preview.html?feedbacktest=1`，Expected `FEEDBACK_PASS`。
Run: `node tests/run-tests.js`，Expected 全部通过。

- [x] **Step 5: Commit**

```bash
git add popup.html popup.js tests/preview.html
git commit -m "feat: 设置页增加诊断导出与反馈入口"
```

### Task 5: GitHub Issue 表单

**Files:**
- Create: `.github/ISSUE_TEMPLATE/bug.yml`
- Create: `.github/ISSUE_TEMPLATE/feature.yml`
- Create: `.github/ISSUE_TEMPLATE/other.yml`
- Create: `.github/ISSUE_TEMPLATE/config.yml`

- [x] **Step 1: 写模板**

按 Spec 第 4 节写三个表单；每个 `id` 唯一，必填字段只问关键信息。config 关闭空白 Issue，链接 README、Releases、隐私说明。

- [x] **Step 2: 校验 YAML**

Run: `python -c "import yaml,glob; [yaml.safe_load(open(p,encoding='utf-8')) for p in glob.glob('.github/ISSUE_TEMPLATE/*.yml')]; print('yaml ok')"`
Expected: `yaml ok`。

- [x] **Step 3: 检查 GitHub 约束**

- 三个 form 的 `name`、`description`、`title`、`labels`、`body` 都有。
- 每个 `id` 只含小写字母、数字、连字符；同文件不重复。
- 只有 input/textarea/dropdown 标 `validations.required`；checkboxes 的必选用 option 级 `required: true`。
- config 的 contact_links 每项有 name/url/about。

- [x] **Step 4: Commit**

```bash
git add .github/ISSUE_TEMPLATE
git commit -m "docs: 增加 Bug、建议与其他问题模板"
```

### Task 6: 文档、验证与收尾

**Files:**
- Modify: `README.md`（如已有反馈段落则补链接；没有则加到合适位置）
- Modify: `docs/attempts/README.md`（记录本次功能与验证）

- [x] **Step 1: 更新 README / 尝试记录**

README 说明：设置页可关闭胶囊、可导出诊断信息、反馈入口。不要写实现细节。

- [x] **Step 2: 全量验证**

Run:
```bash
node --check common.js background.js content.js popup.js
node tests/run-tests.js
python scripts/package.py
```
Expected: 语法检查无输出；测试全部通过；打包成功。

- [ ] **Step 3: 浏览器冒烟（未执行，headless 环境用 preview 测试代替）**

用系统 Chrome 加载扩展，打开一个 OJ 题目页：
1. 设置页关闭胶囊，返回题目页确认胶囊消失。
2. 重新打开，确认胶囊恢复且计时未中断。
3. 记录页只开两个 OJ，确认统计只显示两个。
4. 点击导出诊断，确认文件名、JSON 字段和脱敏。
5. 点击反馈问题，确认打开 GitHub Issue 选择页。

- [x] **Step 4: Commit**

```bash
git add README.md docs/attempts/README.md
git commit -m "docs: 记录胶囊开关与反馈诊断"
```
