# Gist 自动同步与下一次同步时间 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> 状态：已完成（2026-12-07，Native 执行），实现提交 `2bfe09c`、`3fea9f6`、`faa93a9`、`6cf1e5a`；下方复选框保留为计划原文。

**Goal:** 在设置页增加可选的 Gist 自动同步间隔（5/15/30/60 分钟），按独立闹钟自动执行现有同步，并在每次自动或手动同步后显示下一次同步时间。

**Architecture:** 在共享设置里增加 `autoSyncMinutes`，在本地同步配置里增加只存本机的 `nextSyncAt`。background 用独立 `oj-sync` 闹钟维护下一次同步，自动和手动同步都走同一个带并发保护的 `runGistSync`。popup 只负责选择间隔和展示状态，不自行计时。

**Tech Stack:** Manifest V3 extension, plain JavaScript (no build step), Chrome/Firefox `chrome.alarms`, Node `vm` test harness, static HTML/CSS preview harness.

**Spec:** [docs/superpowers/specs/2026-12-07-auto-gist-sync-design.md](../specs/2026-12-07-auto-gist-sync-design.md)

## Global Constraints

- 自动同步间隔只接受 `0 / 5 / 15 / 30 / 60` 分钟，默认 `0`（关闭）；非法值一律回落为 `0`。
- `nextSyncAt` 只保存在本机同步配置中；不得写入 Gist payload、设置备份或诊断信息。Token 和 Gist ID 继续不进入诊断或备份。
- 自动同步只在间隔大于 0、已有 `sync.gistId`、本机已有 Token 时执行；任一条件不满足时静默跳过，不写 `sync.lastError`。
- 自动同步不得自动创建 Gist，不得新增通知，不得改变现有 AC/计时器合并规则。
- 手动同步仍立即执行；手动和自动同步共用同一个并发保护。并发时后到的一次返回 `{ ok: false, code: "busy", error: "同步正在进行中" }`，且不刷新 `nextSyncAt`。
- 每次真正执行的同步（成功、部分成功、失败）都刷新 `nextSyncAt`；跳过和 busy 不刷新。
- 顶层的 `ensureAutoSyncAlarm(false)` 只校准、不重置现有闹钟；只有间隔变化、闹钟缺失/损坏、设置保存/导入、同步完成才重建或续期。
- 不新增视觉语言：复用现有 `.field`、`select`、`.formNote`、`.backupStatus`；不引入圆角、渐变或新阴影。
- 实现阶段不改版本；1.7.0 已发正式版，未来发布此功能时按 `docs/versioning.md` 开 `1.8.0-rc.1`，本计划不发布、不改 `version.json`。
- 验证命令：`node --check common.js background.js content.js popup.js`、`node tests/run-tests.js`、`python scripts/package.py`。改动 popup 时还要跑 `tests/preview.html` 的相关参数。

## Review Focus

1. **闹钟生命周期**：同周期重复 ensure 不得重置 `scheduledTime`；service worker 唤醒、浏览器重启、间隔从 15 改到 30、改回 0 时状态必须一致。
2. **副作用边界**：跳过（未开启、无 Gist、无 Token）和 busy 不得发 GitHub 请求、不得写 `lastError`、不得刷新 `nextSyncAt`。
3. **隐私**：`nextSyncAt` 不得出现在 PATCH body、设置备份 JSON 或诊断 JSON；Token/Gist ID 仍不泄漏。
4. **UI 状态**：自动同步关闭时不出现下次时间；已开启但未连接/无 Token 时给出可操作提示；失败状态仍保留“下次同步”。
5. **兼容与测试替身**：旧设置缺少 `autoSyncMinutes`、旧 sync 缺少 `nextSyncAt` 时必须回落默认值；fake `chrome.alarms` 要能表达周期和 `scheduledTime`。

---

## File Structure

- `common.js` — 设置默认值、同步配置清洗、间隔归一化、诊断字段、导出。
- `background.js` — 闹钟生命周期、自动同步入口、`runGistSync` 并发保护与完成后的续期、断开时清空 `nextSyncAt`。
- `popup.html` — 跨设备同步区块中的自动同步下拉框和说明。
- `popup.js` — 渲染下拉值、保存间隔、统一生成同步状态文案、手动同步后刷新状态。
- `tests/run-tests.js` — 共享层、闹钟、自动执行、并发和隐私的 Node 测试。
- `tests/preview.html` — 下拉框存在性/值、三种状态文案、修改后保存的浏览器预览测试。
- `README.md`、`docs/superpowers/specs/2026-12-07-auto-gist-sync-design.md` — 用户文档和设计状态。

不新增 CSS 文件；现有 `.field select` 和 `.formNote` 已覆盖该控件。

---

## Task 1: 共享设置字段与同步配置清洗

**Files:**
- Modify: `common.js`
- Test: `tests/run-tests.js`

**Interfaces:**
- Consumes: 现有 `DEFAULT_SETTINGS`、`SYNC_DEFAULTS`、`sanitizeSettings`、`mergeSyncConfig`、`diagnosticsSnapshot`。
- Produces:
  - `OJ.AUTO_SYNC_OPTIONS: number[] = [0, 5, 15, 30, 60]`
  - `OJ.normalizeAutoSyncMinutes(value): 0 | 5 | 15 | 30 | 60`
  - `OJ.DEFAULT_SETTINGS.autoSyncMinutes: number`（默认 `0`）
  - `OJ.SYNC_DEFAULTS.nextSyncAt: number`（默认 `0`）
  - `OJ.mergeSyncConfig(raw).nextSyncAt: number`（大于 0 时取整，否则 `0`）
  - `OJ.sanitizeSettings(raw).autoSyncMinutes: number`

- [ ] **Step 1: 写默认值和归一化失败测试**

在 `tests/run-tests.js` 现有默认设置测试（约 1062 行）和 sanitize 测试（约 1604 行）附近加入断言：

```js
ok("默认关闭自动同步", OJ.DEFAULT_SETTINGS.autoSyncMinutes === 0, OJ.DEFAULT_SETTINGS.autoSyncMinutes);
ok("默认没有安排下次同步", OJ.SYNC_DEFAULTS.nextSyncAt === 0, OJ.SYNC_DEFAULTS.nextSyncAt);
ok("自动同步间隔 15 保留", OJ.sanitizeSettings({ autoSyncMinutes: 15 }).autoSyncMinutes === 15);
ok("自动同步间隔非法值回落 0", OJ.sanitizeSettings({ autoSyncMinutes: 7 }).autoSyncMinutes === 0);
ok("自动同步间隔负数回落 0", OJ.sanitizeSettings({ autoSyncMinutes: -5 }).autoSyncMinutes === 0);
ok("自动同步间隔字符串 30 归一化", OJ.sanitizeSettings({ autoSyncMinutes: "30" }).autoSyncMinutes === 30);
ok("旧设置缺少自动同步字段时为 0", OJ.mergeSettings({}).autoSyncMinutes === 0);
ok("旧同步配置缺少下次时间为 0", OJ.mergeSyncConfig({}).nextSyncAt === 0);
ok("同步配置保留合法下次时间并取整", OJ.mergeSyncConfig({ nextSyncAt: 1234.9 }).nextSyncAt === 1234);
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node tests/run-tests.js`
Expected: 新增断言失败；至少出现 `default auto sync`、`auto sync interval`、`nextSyncAt` 相关 FAIL，其余既有测试仍通过。

- [ ] **Step 3: 实现共享字段和归一化**

在 `common.js` 顶部加入：

```js
var AUTO_SYNC_OPTIONS = [0, 5, 15, 30, 60];

function normalizeAutoSyncMinutes(value) {
  var n = Number(value);
  return AUTO_SYNC_OPTIONS.indexOf(n) >= 0 ? n : 0;
}
```

在 `DEFAULT_SETTINGS` 的 `showPill: true` 后加入 `autoSyncMinutes: 0`。在 `SYNC_DEFAULTS` 的 `lastSummary` 后加入 `nextSyncAt: 0`。

在 `mergeSyncConfig` 中仿照 `lastSyncAt`：

```js
var nextSyncAt = backupNumber(src.nextSyncAt, 0);
// return 对象中：
nextSyncAt: nextSyncAt > 0 ? Math.floor(nextSyncAt) : 0,
```

在 `sanitizeSettings` 给 `out` 赋值时加入：

```js
out.autoSyncMinutes = normalizeAutoSyncMinutes(src.autoSyncMinutes);
```

在 `diagnosticsSnapshot` 的 `settings` 白名单对象中加入 `autoSyncMinutes: s.autoSyncMinutes`，不要把 `nextSyncAt` 加进去。

在导出对象中加入 `AUTO_SYNC_OPTIONS: AUTO_SYNC_OPTIONS` 和 `normalizeAutoSyncMinutes: normalizeAutoSyncMinutes`。

- [ ] **Step 4: 增加诊断快照断言并确认通过**

在 `testDiagnosticsSnapshot` 中设置 `settings.autoSyncMinutes = 30`，断言诊断 JSON 的 `settings.autoSyncMinutes === 30`，并断言 JSON 文本不包含 `nextSyncAt`。

Run: `node tests/run-tests.js`
Expected: 全部通过，输出 `pass=... fail=0`。

- [ ] **Step 5: 提交**

```bash
git add common.js tests/run-tests.js
git commit -m "feat: 增加自动同步设置项"
```

---

## Task 2: 闹钟生命周期与下一次同步时间

**Files:**
- Modify: `background.js`
- Test: `tests/run-tests.js`

**Interfaces:**
- Consumes: `OJ.DEFAULT_SETTINGS.autoSyncMinutes`、`OJ.SYNC_DEFAULTS.nextSyncAt`、`OJ.normalizeAutoSyncMinutes`、`readState`、`withStore`。
- Produces:
  - `AUTO_SYNC_ALARM = "oj-sync"`
  - `ensureAutoSyncAlarm(reset: boolean): Promise<{ ok: boolean, active: boolean, nextSyncAt: number }>`
  - 设置保存、设置导入、`onInstalled`、`onStartup` 和 background 顶层调用它；同步完成的续期调用点由 Task 3 接入。

- [ ] **Step 1: 扩展 fake chrome.alarms**

在 `tests/run-tests.js` 顶部加入内存闹钟表：

```js
var alarms = {};
```

把 fake `chrome.alarms` 改为：

```js
alarms: {
  get: function (name) {
    return Promise.resolve(alarms[name] ? deepCopy(alarms[name]) : null);
  },
  create: function (name, info) {
    var period = Number(info && info.periodInMinutes) || 0;
    alarms[name] = { name: name, periodInMinutes: period, scheduledTime: Date.now() + period * 60000 };
  },
  clear: function (name) {
    delete alarms[name];
    return Promise.resolve(true);
  },
  onAlarm: { addListener: function (fn) { alarmListener = fn; } }
}
```

- [ ] **Step 2: 写闹钟生命周期失败测试**

新增 `async function testAutoSyncAlarm()`，放在 `testGistSync` 之后，并在 `main` 中调用。测试内容：

```js
section("自动同步闹钟");
alarms = {};
store = { settings: {}, history: [], timers: {}, ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "" };
await new Promise(function (resolve) { setTimeout(resolve, 0); });

var before = Date.now();
var saved = await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { autoSyncMinutes: 15 } });
ok("保存 15 分钟设置成功", saved.ok === true && store.settings.autoSyncMinutes === 15, saved);
ok("创建 15 分钟自动同步闹钟",
  alarms["oj-sync"] && alarms["oj-sync"].periodInMinutes === 15, alarms["oj-sync"]);
ok("安排约 15 分钟后的下次同步",
  store.sync.nextSyncAt >= before + 14 * 60000 &&
  store.sync.nextSyncAt <= Date.now() + 15 * 60000 + 5000, store.sync.nextSyncAt);

var scheduled = alarms["oj-sync"].scheduledTime;
await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { autoSyncMinutes: 15 } });
ok("同周期重复保存不重置闹钟", alarms["oj-sync"].scheduledTime === scheduled, alarms["oj-sync"]);

await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { autoSyncMinutes: 30 } });
ok("改间隔会重建闹钟", alarms["oj-sync"].periodInMinutes === 30 &&
  alarms["oj-sync"].scheduledTime > scheduled, alarms["oj-sync"]);

await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { autoSyncMinutes: 0 } });
ok("关闭自动同步会清除闹钟", !alarms["oj-sync"], alarms["oj-sync"]);
ok("关闭自动同步会清空下次时间", store.sync.nextSyncAt === 0, store.sync.nextSyncAt);
```

再补两条：

```js
var imported = await send({ type: OJ.Msg.SETTINGS_IMPORT, settings: { autoSyncMinutes: 5 } });
ok("导入 5 分钟设置后创建闹钟", imported.ok === true &&
  alarms["oj-sync"] && alarms["oj-sync"].periodInMinutes === 5, alarms["oj-sync"]);

store.sync.nextSyncAt = 123;
alarms["oj-sync"] = { name: "oj-sync", periodInMinutes: 5, scheduledTime: 456 };
await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { autoSyncMinutes: 5 } });
ok("已有闹钟时用 scheduledTime 校准下次时间", store.sync.nextSyncAt === 456, store.sync.nextSyncAt);
```

手动同步刷新 `nextSyncAt` 的断言依赖 Task 3 的 wrapper，放在 Task 3 的测试里；本任务不提前写它。

- [ ] **Step 3: 运行测试确认失败**

Run: `node tests/run-tests.js`
Expected: 新增闹钟断言失败（`alarms["oj-sync"]` 为空或 `nextSyncAt` 为 0），既有测试仍通过。

- [ ] **Step 4: 实现 ensureAutoSyncAlarm**

在 `background.js` 顶部常量区加入 `var AUTO_SYNC_ALARM = "oj-sync";`。实现：

```js
async function ensureAutoSyncAlarm(reset) {
  var state = await readState();
  var minutes = OJ.normalizeAutoSyncMinutes(state.settings.autoSyncMinutes);
  var alarm = await Promise.resolve(ext.alarms.get(AUTO_SYNC_ALARM)).catch(function () { return null; });

  if (!minutes) {
    if (alarm) await Promise.resolve(ext.alarms.clear(AUTO_SYNC_ALARM));
    if (state.sync.nextSyncAt) {
      await withStore(function (s) { s.sync.nextSyncAt = 0; });
    }
    return { ok: true, active: false, nextSyncAt: 0 };
  }

  var stale = !alarm || Number(alarm.periodInMinutes) !== minutes || !Number(alarm.scheduledTime);
  if (reset || stale) {
    var scheduledTime = Date.now() + minutes * 60000;
    await Promise.resolve(ext.alarms.create(AUTO_SYNC_ALARM, { periodInMinutes: minutes }));
    await withStore(function (s) { s.sync.nextSyncAt = scheduledTime; });
    return { ok: true, active: true, nextSyncAt: scheduledTime };
  }

  var nextSyncAt = Number(alarm.scheduledTime) || 0;
  if (nextSyncAt !== state.sync.nextSyncAt) {
    await withStore(function (s) { s.sync.nextSyncAt = nextSyncAt; });
  }
  return { ok: true, active: true, nextSyncAt: nextSyncAt };
}
```

注意：`ext.alarms.create` 在 Chrome 可能返回 `undefined`，所以用 `Promise.resolve(...)` 包住；不要在 `create` 后立即读取 `alarms.get` 来算时间，直接使用本地 `scheduledTime`。

- [ ] **Step 5: 接入调用点**

在 `saveSettings` 和 `importSettings` 的 `withStore` 完成后调用：

```js
try { await ensureAutoSyncAlarm(false); } catch (e) { /* 设置保存不应因闹钟失败而失败 */ }
```

在 `disconnectGist` 的 `withStore` 中把 `s.sync.nextSyncAt = 0`。不要在本任务改 `runGistSync`；同步完成后的续期由 Task 3 的 wrapper 统一处理，避免在多个 return 分支重复调用。

在 `ext.runtime.onInstalled`、`ext.runtime.onStartup` 和 background 末尾的 `ensureAlarm();` 旁加入：

```js
ensureAutoSyncAlarm(false).catch(function () {});
```

- [ ] **Step 6: 运行测试确认通过**

Run: `node tests/run-tests.js`
Expected: 全部通过，`fail=0`。

- [ ] **Step 7: 提交**

```bash
git add background.js tests/run-tests.js
git commit -m "feat: 维护自动同步闹钟与下次同步时间"
```

---

## Task 3: 自动执行、并发保护与手动刷新

**Files:**
- Modify: `background.js`
- Test: `tests/run-tests.js`

**Interfaces:**
- Consumes: `ensureAutoSyncAlarm`、现有 `runGistSync`、`readSyncToken`、`syncFailure`。
- Produces:
  - `syncInFlight: boolean`（模块级）
  - `runGistSync(input): Promise<...>` 在并发时返回 `{ ok:false, code:"busy", error:"同步正在进行中" }`
  - `autoGistSync(): Promise<...>`，跳过时返回 `{ ok:false, skipped: "disabled" | "no-gist" | "no-token" }`
  - `ext.alarms.onAlarm` 的 `oj-sync` 分支返回自动同步 Promise。

- [ ] **Step 1: 写自动执行与跳过失败测试**

在 `testAutoSyncAlarm` 所在的 section 后新增 `async function testAutoGistSync()`，复用 `testGistSync` 的路由模式，但建立独立最小路由：

```js
section("自动同步执行");
alarms = {};
var calls = [];
var slowPatch = false;
routes["https://api.github.com/gists"] = function (url, opt) {
  var method = (opt && opt.method) || "GET";
  calls.push({ url: url, method: method, body: opt && opt.body });
  if (method === "GET") {
    return { id: "g1", public: false, html_url: "https://gist.github.com/u/g1",
      files: { "oj-timer-sync.json": { content: JSON.stringify({ app: "OJ Timer", kind: "sync", version: 1, timers: {}, history: [] }) } } };
  }
  if (method === "PATCH") {
    if (slowPatch) return new Promise(function (resolve) { setTimeout(function () { resolve({ id: "g1" }); }, 20); });
    return { id: "g1" };
  }
  return {};
};
```

依次断言：

```js
store = { settings: { autoSyncMinutes: 15 }, history: [], timers: {}, ui: {},
  sync: { gistId: "g1", gistUrl: "", lastSyncAt: 0, lastError: "keep", lastSummary: "", nextSyncAt: 0 },
  syncToken: "" };
calls.length = 0;
var skippedToken = await alarmListener({ name: "oj-sync" });
ok("无 Token 时自动同步跳过", skippedToken && skippedToken.skipped === "no-token", skippedToken);
ok("无 Token 跳过不请求 GitHub", calls.length === 0, calls);
ok("无 Token 跳过不写 lastError", store.sync.lastError === "keep", store.sync.lastError);

store.sync.gistId = "";
calls.length = 0;
var skippedGist = await alarmListener({ name: "oj-sync" });
ok("无 Gist 时自动同步跳过", skippedGist && skippedGist.skipped === "no-gist", skippedGist);
ok("无 Gist 跳过不请求 GitHub", calls.length === 0, calls);

store.sync.gistId = "g1";
store.syncToken = "tok";
store.settings.autoSyncMinutes = 0;
calls.length = 0;
var disabled = await alarmListener({ name: "oj-sync" });
ok("关闭时自动同步跳过", disabled && disabled.skipped === "disabled", disabled);
ok("关闭时自动同步不请求 GitHub", calls.length === 0, calls);
```

然后测正常执行：

```js
store.settings.autoSyncMinutes = 15;
store.sync.nextSyncAt = 0;
calls.length = 0;
var auto = await alarmListener({ name: "oj-sync" });
ok("有 Token 和 Gist 时自动同步执行", auto && auto.ok === true, auto);
ok("自动同步 PATCH 回写", calls.some(function (c) { return c.method === "PATCH"; }), calls);
ok("自动同步更新 lastSyncAt", store.sync.lastSyncAt > 0, store.sync.lastSyncAt);
ok("自动同步刷新 nextSyncAt", store.sync.nextSyncAt > Date.now() + 14 * 60000, store.sync.nextSyncAt);
var patch = calls.filter(function (c) { return c.method === "PATCH"; })[0];
ok("PATCH 内容不含 nextSyncAt", patch && patch.body.indexOf("nextSyncAt") === -1, patch && patch.body);
```

再测手动同步刷新间隔：

```js
store.syncToken = "tok";
store.sync.nextSyncAt = 1000;
store.settings.autoSyncMinutes = 15;
var manual = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
ok("手动同步成功", manual && manual.ok === true, manual);
ok("手动同步重新安排下一次", store.sync.nextSyncAt > Date.now() + 14 * 60000, store.sync.nextSyncAt);
ok("手动同步刷新闹钟周期", alarms["oj-sync"] && alarms["oj-sync"].periodInMinutes === 15, alarms["oj-sync"]);
```

最后测并发：

```js
slowPatch = true;
calls.length = 0;
var first = send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
var second = send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
var pair = await Promise.all([first, second]);
var busy = pair.filter(function (r) { return r && r.code === "busy"; });
ok("并发同步只有一个执行", pair.filter(function (r) { return r && r.ok === true; }).length === 1, pair);
ok("并发同步另一个返回 busy", busy.length === 1 && /同步正在进行中/.test(busy[0].error), pair);
ok("并发 busy 不产生第二次 PATCH",
  calls.filter(function (c) { return c.method === "PATCH"; }).length === 1, calls);
slowPatch = false;
```

并在 `main` 中 `await testAutoGistSync();`。

- [ ] **Step 2: 运行测试确认失败**

Run: `node tests/run-tests.js`
Expected: 自动同步分支不存在导致 `alarmListener({name:"oj-sync"})` 返回 undefined 或超时；并发断言失败。既有同步测试仍通过。

- [ ] **Step 3: 拆分 runGistSync 并加入并发保护**

把现有 `async function runGistSync(input)` 改名为 `runGistSyncInner`，新增 wrapper：

```js
var syncInFlight = false;

async function runGistSync(input) {
  if (syncInFlight) {
    return { ok: false, code: "busy", error: "同步正在进行中" };
  }
  syncInFlight = true;
  try {
    return await runGistSyncInner(input);
  } finally {
    syncInFlight = false;
    try { await ensureAutoSyncAlarm(true); } catch (e) { /* 同步结果不应被闹钟错误覆盖 */ }
  }
}
```

`runGistSyncInner` 内部逻辑保持不变。busy 分支必须在设置 `syncInFlight` 之前返回，确保不触发 `finally` 中的续期。

- [ ] **Step 4: 增加 autoGistSync 和闹钟分支**

```js
async function autoGistSync() {
  var state = await readState();
  var minutes = OJ.normalizeAutoSyncMinutes(state.settings.autoSyncMinutes);
  if (!minutes) return { ok: false, skipped: "disabled" };
  if (!state.sync.gistId) return { ok: false, skipped: "no-gist" };
  var token = await readSyncToken();
  if (!token) return { ok: false, skipped: "no-token" };
  return runGistSync({ token: token, gistId: state.sync.gistId });
}
```

把 `ext.alarms.onAlarm` 监听改为：

```js
ext.alarms.onAlarm.addListener(function (alarm) {
  if (alarm.name === AUTO_SYNC_ALARM) {
    return autoGistSync().catch(function () { return { ok: false }; });
  }
  if (alarm.name === "oj-poll") tick(false);
});
```

保留原有 `oj-poll` 行为；不要在 `autoGistSync` 里写 `lastError`。

- [ ] **Step 5: 运行测试确认通过**

Run: `node tests/run-tests.js`
Expected: 全部通过，`fail=0`，包含原 `testGistSync` 的 401/404/public/partial/断开断言。

- [ ] **Step 6: 提交**

```bash
git add background.js tests/run-tests.js
git commit -m "feat: 按间隔自动同步 Gist"
```

---

## Task 4: 设置页下拉框与同步状态文案

**Files:**
- Modify: `popup.html`
- Modify: `popup.js`
- Test: `tests/preview.html`

**Interfaces:**
- Consumes: `state.settings.autoSyncMinutes`、`state.sync.nextSyncAt`、`state.hasToken`、`formatSyncTime`、`saveSettings`、`load`。
- Produces:
  - `#autoSync` 下拉框（值 `"0" / "5" / "15" / "30" / "60"`）
  - `nextSyncHint(): string`
  - `appendNextSync(text): string`
  - `renderSyncStatus(tone?): void`

- [ ] **Step 1: 写预览失败测试**

在 `tests/preview.html` 的 `synctest` 参数块后增加：

```js
if (params.get("autosynctest")) {
  var autoMode = params.get("autosynctest");
  SAMPLE.settings.autoSyncMinutes = 15;
  SAMPLE.hasToken = autoMode !== "notoken";
  SAMPLE.sync = {
    gistId: autoMode === "nogist" ? "" : "gist123",
    gistUrl: autoMode === "nogist" ? "" : "https://gist.github.com/gist123",
    lastSyncAt: Date.now() - 60000,
    lastError: "",
    lastSummary: "新增 2 个进行中的计时器",
    nextSyncAt: Date.now() + 15 * 60000
  };
}
```

新增 `runAutoSyncTest()`，放在 `runSyncStatusTest` 后：

```js
function runAutoSyncTest() {
  function fail(message) { document.title = "AUTO_SYNC_FAIL " + message; }
  try {
    var d = frame.contentDocument;
    var w = frame.contentWindow;
    var mode = params.get("autosynctest");
    var tab = d.querySelector('.tab[data-view="settings"]');
    if (tab) tab.click();
    var select = d.getElementById("autoSync");
    if (!select) return fail("missing select");
    if (select.value !== "15") return fail("value=" + select.value);
    var values = Array.prototype.map.call(select.options, function (o) { return o.value; }).join(",");
    if (values !== "0,5,15,30,60") return fail("options=" + values);
    var status = d.getElementById("syncStatus");
    if (!status) return fail("missing status");
    setTimeout(function () {
      if (mode === "notoken") {
        if (status.textContent.indexOf("填写 Token 后生效") < 0) return fail("token text=" + status.textContent);
      } else if (mode === "nogist") {
        if (status.textContent.indexOf("连接 Gist 后生效") < 0) return fail("gist text=" + status.textContent);
      } else {
        if (status.textContent.indexOf("下次同步：") < 0) return fail("next missing=" + status.textContent);
      }
      select.value = "30";
      select.dispatchEvent(new w.Event("change", { bubbles: true }));
      setTimeout(function () {
        if (w.__SAMPLE__.settings.autoSyncMinutes !== 30) {
          return fail("saved=" + w.__SAMPLE__.settings.autoSyncMinutes);
        }
        document.title = "AUTO_SYNC_PASS mode=" + mode + " text=" + status.textContent;
      }, 160);
    }, 160);
  } catch (err) { fail(err.message); }
}
```

在参数触发链中加入 `else if (params.get("autosynctest")) runAutoSyncTest();`（与 `syncstatustest` 同级）。

- [ ] **Step 2: 运行预览确认失败**

用现有 headless Chrome 命令打开：
- `tests/preview.html?autosynctest=ready`
- `tests/preview.html?autosynctest=notoken`
- `tests/preview.html?autosynctest=nogist`

Expected: title 为 `AUTO_SYNC_FAIL missing select`（或等价失败），不是 PASS。

- [ ] **Step 3: 加 HTML 控件**

在 `popup.html:137` 的 Gist 行后、同步按钮前插入：

```html
<label class="field">
  <span>自动同步</span>
  <select id="autoSync">
    <option value="0">关闭</option>
    <option value="5">每 5 分钟</option>
    <option value="15">每 15 分钟</option>
    <option value="30">每 30 分钟</option>
    <option value="60">每 60 分钟</option>
  </select>
</label>
<p class="formNote">仅在已连接 Gist 且本机有 Token 时生效；手动同步会重新计时。</p>
```

- [ ] **Step 4: 实现状态文案和下拉保存**

在 `popup.js` 的 `formatSyncTime` 后加入：

```js
function nextSyncHint() {
  var minutes = OJ.normalizeAutoSyncMinutes(state.settings.autoSyncMinutes);
  if (!minutes) return "";
  var sy = state.sync || OJ.SYNC_DEFAULTS;
  if (!sy.gistId) return "自动同步：连接 Gist 后生效";
  if (!state.hasToken) return "自动同步：填写 Token 后生效";
  if (!sy.nextSyncAt || Number(sy.nextSyncAt) <= Date.now()) return "";
  return "下次同步：" + formatSyncTime(sy.nextSyncAt);
}

function appendNextSync(text) {
  var hint = nextSyncHint();
  return hint ? text + " · " + hint : text;
}

function renderSyncStatus(tone) {
  var sy = state.sync || OJ.SYNC_DEFAULTS;
  var parts = [];
  if (sy.lastError) {
    parts.push("上次同步失败：" + sy.lastError);
  } else if (sy.lastSyncAt) {
    parts.push("上次同步：" + formatSyncTime(sy.lastSyncAt));
    if (sy.lastSummary) parts.push(sy.lastSummary);
  } else {
    parts.push("尚未同步");
  }
  var hint = nextSyncHint();
  if (hint) parts.push(hint);
  showSyncStatus(parts.join(" · "), tone);
}
```

在 `renderSettings` 顶部加入 `$("autoSync").value = String(OJ.normalizeAutoSyncMinutes(s.autoSyncMinutes));`。把原 788-793 行的三段 `showSyncStatus` 替换为：

```js
if (!syncBusy) renderSyncStatus();
```

在 `runSync` 的失败分支把 `showSyncStatus(msg, "error")` 改为 `showSyncStatus(appendNextSync(msg), "error")`；成功分支改为：

```js
return load().then(function () { renderSyncStatus("ok"); });
```

在 `catch` 分支把 `showSyncStatus("同步失败：" + ..., "error")` 改为 `showSyncStatus(appendNextSync("同步失败：" + ...), "error")`。

在 `bind` 中加入：

```js
$("autoSync").addEventListener("change", function () {
  var minutes = OJ.normalizeAutoSyncMinutes(this.value);
  saveSettings({ autoSyncMinutes: minutes }).then(function () { return load(); });
});
```

- [ ] **Step 5: 运行预览确认通过**

Run: 同上三个 `autosynctest` URL。
Expected:
- `AUTO_SYNC_PASS mode=ready ...`
- `AUTO_SYNC_PASS mode=notoken ...`
- `AUTO_SYNC_PASS mode=nogist ...`

再跑既有 `?synctest=1`、`?synctest=0`、`?syncstatustest=1`，Expected 分别仍是 `SYNC_UI_PASS` 两态和 `SYNC_STATUS_PASS`。

- [ ] **Step 6: 提交**

```bash
git add popup.html popup.js tests/preview.html
git commit -m "feat: 设置页增加自动同步选项"
```

---

## Task 5: 文档、全量验证与收尾

**Files:**
- Modify: `README.md`
- Modify: `docs/superpowers/specs/2026-12-07-auto-gist-sync-design.md`

- [ ] **Step 1: 更新用户文档**

`README.md` 至少更新以下四处，保持与实现一致：
- 功能列表第 47 行：把“手动把 AC 记录…”改为“手动或按 5/15/30/60 分钟间隔自动同步…”。
- 使用说明第 105、107 行：说明设置页新增自动同步，默认关闭，只有已连接且本机有 Token 时生效。
- 隐私第 116 行：把“只有你手动点「同步」时”改为“只有你手动点「同步」或开启自动同步后”。
- FAQ 第 126 行：把“跨设备同步是手动的”改为“默认手动；可开启自动同步，首次/换 Token 后仍需手动同步”。

- [ ] **Step 2: 更新设计文档状态**

把 `docs/superpowers/specs/2026-12-07-auto-gist-sync-design.md` 第 4 行改为：

```md
> 状态：已实现，已验证。
```

并在测试段末尾补一行实际验证结果（日期、`node tests/run-tests.js` 的 pass 数、preview 参数）。

- [ ] **Step 3: 全量验证**

Run:
```bash
node --check common.js background.js content.js popup.js
node tests/run-tests.js
python scripts/package.py
```

Expected:
- 四个文件语法检查无输出。
- `全部通过：pass=... fail=0`。
- `scripts/package.py` 成功生成 `dist/` 包。

Preview：
- `?autosynctest=ready`、`?autosynctest=notoken`、`?autosynctest=nogist` 全部 `AUTO_SYNC_PASS`。
- `?synctest=1`、`?synctest=0` 仍 `SYNC_UI_PASS`。
- `?syncstatustest=1` 仍 `SYNC_STATUS_PASS`。

- [ ] **Step 4: 手工检查（可选，不阻塞）**

加载未打包扩展，在设置页确认：自动同步下拉框默认“关闭”；选中 15 分钟后状态行出现“下次同步：…”；断开 Gist 后提示改为“连接 Gist 后生效”。不要等待真实的 5 分钟闹钟，自动触发已由 fake 闹钟测试覆盖。

- [ ] **Step 5: 提交**

```bash
git add README.md docs/superpowers/specs/2026-12-07-auto-gist-sync-design.md
git commit -m "docs: 记录 Gist 自动同步"
```

---

## Plan Self-Review

- [ ] **Spec 覆盖**：目标 1（间隔下拉）→ Task 4；目标 2（自动同步）→ Task 3；目标 3（下次时间/手动刷新）→ Task 2 + Task 4；目标 4（失败/跳过）→ Task 3；非目标（不改合并、不新增通知）→ Task 3 明确保留现有逻辑。
- [ ] **步骤可执行**：每条断言都给出函数名、选择器、接口签名和期望值；每个 Task 都有 RED/GREEN 命令。
- [ ] **类型/命名一致**：`autoSyncMinutes`、`nextSyncAt`、`AUTO_SYNC_ALARM = "oj-sync"`、`ensureAutoSyncAlarm`、`autoGistSync`、`runGistSyncInner` 全计划统一。
- [ ] **Review Focus 可测**：生命周期（Task 2）、副作用边界（Task 3）、隐私（Task 1/3）、UI（Task 4）、兼容（Task 1/2）均有断言。
- [ ] **篇幅比例**：共享字段 1 个 Task，后台生命周期/执行 2 个 Task，UI 1 个 Task，文档验证 1 个 Task；没有把同一行为拆成重复测试。
