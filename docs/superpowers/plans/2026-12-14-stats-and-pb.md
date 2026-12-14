# 统计页 · 同题历史 · Personal Best 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在弹窗主菜单内增加「统计」页、同一题目的历史记录展开与 Personal Best（PB），并在悬浮胶囊里加一个展开当前题记录的按钮与面板。

**Architecture:** 所有统计口径落在 `common.js` 的纯函数里（显式传 `now`），popup 与 content script 只负责渲染；PB 不落库，每次从 `state.history` 现算，删改记录后自动重算。历史容量改为本机按配额推导、Gist 只同步最近 3000 条。

**Tech Stack:** 原生 JS（无构建）、Chrome MV3 + Firefox MV2、shadow DOM 胶囊、`node:vm` 假 chrome 逻辑测试、`tests/preview.html` / `tests/preview-pill.html` 预览回归。

**Spec:** `docs/superpowers/specs/2026-12-14-stats-and-pb-design.md`（修订 3）

## Global Constraints

- 无构建步骤；验证命令固定为 `node --check common.js background.js content.js popup.js`、`node tests/run-tests.js`、`python scripts/package.py`。
- 纯函数一律显式传 `now`，函数体内禁止 `Date.now()`，否则 `tests/run-tests.js`（vm 固定不了时间）无法断言。
- 不改版本号（AGENTS.md：功能走 `1.9.0-rc.N`，发布前统一 bump 版本面）。
- 同步格式保持 v2；本次只裁剪条数与序列化方式，不改 `SYNC_FILE` 结构。
- 时间窗取值固定为分钟数：`1440`(24 小时)、`4320`(3 天)、`10080`(默认 7 天)、`20160`(14 天)、`43200`(30 天)、`129600`(3 个月)、`262800`(半年)、`525600`(1 年)、`null`(全部)。
- 弹窗实际尺寸宽 356px、`body` 最大高 600px（`popup.css:39`、`popup.css:42-46`）；`tests/preview.html` 的 iframe 高 660px，高度验收以 600px 为准。
- 历史记录形状不可变：`{key, platform, pid, title, url, durationMs, acAt, updatedAt, manual}`（`background.js:104-120`）。
- 统计页的「平台 + 时间窗」只存内存，默认全部平台 + 7 天，每次打开弹窗重置，不写入 `ui`/`settings`。
- 界面文案全中文；PB 相关界面不出现「手动」字样。

## Review Focus

1. 空历史、单条记录时统计页与同题展开不崩：AC 次数 0、总用时 `0:00`、平均显示 `--`、连续天数 0、柱状图显示空态。
2. 编辑或删除某条记录后，同题展开区与统计页立刻反映新 PB（`beginEditTime` → `EDIT_HISTORY`、删除 → `removeHistory` 之后必须重绘，不能留旧值）。
3. 历史超过 1 万条时仍可用：`problemIndex`/`statsFor` 各一次遍历，展开区只取该题记录，不做全量嵌套扫描。
4. 胶囊面板在视口顶部/底部自动翻转不出界；在面板上按下拖动不会移动胶囊；点面板外或按 Esc 能关掉。
5. `durationMs` 缺失或非数字（旧数据、同步来的残缺记录、编辑成空）时按 0 计入总用时，且不参与 PB 候选，不产出 `NaN`。

## 实现顺序（小步，每步单独可验证）

| # | 任务 | 为什么排在这里 |
|---|---|---|
| 1 | `bucketPlan` + `historyInWindow` | 分桶与窗口是统计底座，纯函数先落地 |
| 2 | `problemIndex` / `problemRecords` / `personalBest` | 同题历史与 PB 的底座 |
| 3 | `pbRefreshes` | 依赖 2 的「该题历史最优」语义 |
| 4 | `statsFor` | 聚合 1+2，一次遍历出全部数字 |
| 5 | 记录页同题展开（含移除 `#ojStats`） | 先交付用户最想要的「同题历史在主菜单可见」 |
| 6 | 统计 tab 骨架（导航 + 空页 + 图标） | 先让页面存在但不填内容，便于对照排查 |
| 7 | 统计页数字、时间窗、平台芯片 | 依赖 4，控件先接通 |
| 8 | 柱状图、平台分布、刷新 PB、平台最近 AC | 依赖 4，视觉主体 |
| 9 | 撤平台页并把芯片拖拽迁到统计页 | 统计页控件稳定后再删旧页，避免两边同时改 |
| 10 | 胶囊展开按钮与面板 | 依赖 2，独立于弹窗，最后做 |
| 11 | 容量策略（本机配额 / Gist 3000 条 / 预算提醒） | 与界面无关，排在统计功能完成之后 |

---

### Task 1: 分桶与时间窗过滤

**Files:**
- Modify: `common.js`（在 `fmtRel` 之后插入「统计纯函数」段；在文件底部 return 导出块 `common.js:1962` 附近补导出）
- Test: `tests/run-tests.js`（新增 `section("统计纯函数")` 块，置于现有用例之后）

**Interfaces:**
- Produces: `OJ.bucketPlan(minutes) -> {unit: "hour"|"day"|"week"|"month", count: number}`
- Produces: `OJ.historyInWindow(history, opts) -> Array<record>`，`opts = {platform?: string|null, minutes: number|null, now: number}`

- [ ] **Step 1: 写失败测试**

```js
section("统计纯函数");
var T0 = new Date(2026, 11, 14, 12, 0, 0).getTime();
ok("24 小时 = 24 个小时桶", JSON.stringify(OJ.bucketPlan(1440)) === JSON.stringify({ unit: "hour", count: 24 }));
ok("7 天 = 7 个日桶", JSON.stringify(OJ.bucketPlan(10080)) === JSON.stringify({ unit: "day", count: 7 }));
ok("3 个月 = 13 个周桶", JSON.stringify(OJ.bucketPlan(129600)) === JSON.stringify({ unit: "week", count: 13 }));
ok("半年 = 26 个周桶", JSON.stringify(OJ.bucketPlan(262800)) === JSON.stringify({ unit: "week", count: 26 }));
ok("1 年 = 12 个月桶", JSON.stringify(OJ.bucketPlan(525600)) === JSON.stringify({ unit: "month", count: 12 }));
ok("全部 = 24 个月桶", JSON.stringify(OJ.bucketPlan(null)) === JSON.stringify({ unit: "month", count: 24 }));
var winHist = [
  { key: "cf:1A", platform: "codeforces", durationMs: 600000, acAt: T0 - 3600 * 1000 },
  { key: "lg:2", platform: "luogu", durationMs: 600000, acAt: T0 - 8 * 24 * 3600 * 1000 },
  { key: "lg:3", platform: "luogu", durationMs: 600000, acAt: T0 + 1000 }
];
ok("7 天内命中 2 条（未来记录不算）", OJ.historyInWindow(winHist, { minutes: 10080, now: T0 }).length === 2);
ok("平台过滤只剩 luogu 1 条", OJ.historyInWindow(winHist, { platform: "luogu", minutes: 10080, now: T0 }).length === 1);
ok("全部窗口仍不含未来记录", OJ.historyInWindow(winHist, { minutes: null, now: T0 }).length === 2);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/run-tests.js` → 期望 `OJ.bucketPlan is not a function`。

- [ ] **Step 3: 实现**

`bucketPlan` 用固定映射表（spec 的分桶表）：`1440→{hour,24}`、`4320→{day,3}`、`10080→{day,7}`、`20160→{day,14}`、`43200→{day,30}`、`129600→{week,13}`、`262800→{week,26}`、`525600→{month,12}`、`null→{month,24}`；未知值按 `<=` 最近档位兜底，最后兜底 `{day,7}`。

`historyInWindow(history, opts)`：跳过非对象或 `acAt` 非有限数的记录；`minutes == null` 时只做平台过滤与 `acAt <= now` 上界；否则 `acAt > now - minutes * 60000 && acAt <= now`。

- [ ] **Step 4: 跑测试确认通过**

Run: `node tests/run-tests.js` → 期望 `FAIL 0`。

- [ ] **Step 5: 提交**

```bash
git add common.js tests/run-tests.js
git commit -m "feat: add stats bucket plan and time window filter"
```

---

### Task 2: 同题索引、同题记录与 PB

**Files:**
- Modify: `common.js`（紧接 Task 1 段落）
- Test: `tests/run-tests.js`（同段追加）

**Interfaces:**
- Produces: `OJ.problemIndex(history) -> {[key]: {count: number, best: record|null, latest: record|null}}`
- Produces: `OJ.problemRecords(history, key) -> Array<record>`（`acAt` 降序）
- Produces: `OJ.personalBest(records) -> record|null`

- [ ] **Step 1: 写失败测试**

```js
var same = [
  { key: "cf:1900A", title: "A", url: "u", platform: "codeforces", durationMs: 900000, acAt: T0 - 3 * 86400000 },
  { key: "cf:1900A", title: "A", url: "u", platform: "codeforces", durationMs: 300000, acAt: T0 - 2 * 86400000 },
  { key: "cf:1900A", title: "A", url: "u", platform: "codeforces", durationMs: 300000, acAt: T0 - 86400000 },
  { key: "cf:1900A", title: "A", url: "u", platform: "codeforces", durationMs: undefined, acAt: T0 - 4000 }
];
var idx = OJ.problemIndex(same);
ok("problemIndex 计数 4", idx["cf:1900A"].count === 4);
ok("problemIndex best 取最小用时", idx["cf:1900A"].best.acAt === T0 - 2 * 86400000);
ok("problemIndex latest 取最新一条", idx["cf:1900A"].latest.acAt === T0 - 4000);
var recs = OJ.problemRecords(same, "cf:1900A");
ok("problemRecords 4 条且降序", recs.length === 4 && recs[0].acAt === T0 - 4000 && recs[3].acAt === T0 - 3 * 86400000);
ok("并列 PB 取较早一次", OJ.personalBest(recs).acAt === T0 - 2 * 86400000);
ok("全部缺失用时返回 null", OJ.personalBest([{ key: "x", acAt: T0 }]) === null);
ok("未知 key 返回空数组", OJ.problemRecords(same, "cf:none").length === 0);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/run-tests.js` → 期望 `OJ.problemIndex is not a function`。

- [ ] **Step 3: 实现**

`personalBest(records)`：只在 `durationMs` 为有限正数的记录里取最小；相同用时取 `acAt` 更早的；没有候选返回 `null`。
`problemIndex` 单次遍历 history，累积 `{count, best, latest}`；`best` 用 `personalBest` 同样的比较；`latest` 比较 `acAt`（相同取先出现）。
`problemRecords` 过滤后 `sort(function (a, b) { return b.acAt - a.acAt; })`。

- [ ] **Step 4: 跑测试确认通过**

Run: `node tests/run-tests.js` → 期望 `FAIL 0`。

- [ ] **Step 5: 提交**

```bash
git add common.js tests/run-tests.js
git commit -m "feat: add per-problem index, records and personal best"
```

---

### Task 3: 最近刷新的 PB

**Files:**
- Modify: `common.js`
- Test: `tests/run-tests.js`

**Interfaces:**
- Produces: `OJ.pbRefreshes(history, opts) -> [{key, title, url, platform, from, to, at}]`（`at` 降序，`from`/`to` 为毫秒）
- Consumes: 无（内部按 key 分组后线性扫描）

- [ ] **Step 1: 写失败测试**

```js
var pbHist = [
  { key: "cf:1A", title: "A", url: "u1", platform: "codeforces", durationMs: 600000, acAt: T0 - 5 * 86400000 },
  { key: "cf:1A", title: "A", url: "u1", platform: "codeforces", durationMs: 400000, acAt: T0 - 86400000 },
  { key: "lg:9", title: "B", url: "u2", platform: "luogu", durationMs: 500000, acAt: T0 - 2 * 86400000 }
];
var pbr = OJ.pbRefreshes(pbHist, { since: T0 - 3 * 86400000, now: T0 });
ok("只有一次刷新", pbr.length === 1);
ok("刷新记录字段", pbr[0].key === "cf:1A" && pbr[0].from === 600000 && pbr[0].to === 400000 && pbr[0].at === T0 - 86400000);
ok("窗口外的刷新不列", OJ.pbRefreshes(pbHist, { since: T0 - 2 * 86400000, now: T0 }).length === 0);
ok("首条记录不算刷新", OJ.pbRefreshes([pbHist[2]], { since: T0 - 3 * 86400000, now: T0 }).length === 0);
ok("并列不算刷新", OJ.pbRefreshes([pbHist[0], { key: "cf:1A", durationMs: 600000, acAt: T0 - 1000 }], { since: T0 - 3 * 86400000, now: T0 }).length === 0);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/run-tests.js` → 期望 `OJ.pbRefreshes is not a function`。

- [ ] **Step 3: 实现**

按 `key` 分组，组内按 `acAt` 升序扫描：维护当前最优 `{ms, at}`；遇到 `durationMs` 有限且严格小于 `ms` 的记录，先判断 `at` 是否在 `[since, now]` 内，在则推入 `{key, title, url, platform, from: ms, to: durationMs, at}`，然后无论如何更新最优；组内第一条只设最优不入列。结果按 `at` 降序返回。

- [ ] **Step 4: 跑测试确认通过**

Run: `node tests/run-tests.js`。

- [ ] **Step 5: 提交**

```bash
git add common.js tests/run-tests.js
git commit -m "feat: add personal best refresh list"
```

---

### Task 4: 统计聚合

**Files:**
- Modify: `common.js`
- Test: `tests/run-tests.js`

**Interfaces:**
- Produces: `OJ.statsFor(history, opts) -> {acs, problems, totalMs, avgMs, streakDays, unit, buckets: [{label, count, ms}], byPlatform: [{platform, acs, ms}]}`，`opts = {platform, minutes, now}`
- Consumes: `OJ.bucketPlan`、`OJ.historyInWindow`

- [ ] **Step 1: 写失败测试**

```js
var stHist = [
  { key: "cf:1A", platform: "codeforces", durationMs: 600000, acAt: T0 - 3600 * 1000 },
  { key: "cf:2A", platform: "codeforces", durationMs: 1200000, acAt: T0 - 26 * 3600 * 1000 },
  { key: "lg:1", platform: "luogu", durationMs: 300000, acAt: T0 - 86400000 }
];
var st = OJ.statsFor(stHist, { platform: null, minutes: 10080, now: T0 });
ok("AC 次数 3", st.acs === 3);
ok("独立题目 3", st.problems === 3);
ok("总用时 2100000", st.totalMs === 2100000);
ok("平均 700000", st.avgMs === 700000);
ok("连续 2 天（今天 + 昨天）", st.streakDays === 2);
ok("7 天 7 个桶", st.buckets.length === 7 && st.unit === "day");
ok("末桶是今天 2 条、标签 12/14", st.buckets[6].count === 2 && st.buckets[6].label === "12/14");
ok("平台分布按次数降序", st.byPlatform[0].platform === "codeforces" && st.byPlatform[0].acs === 2);
var empty = OJ.statsFor([], { platform: null, minutes: 10080, now: T0 });
ok("空历史平均 0、连续 0", empty.acs === 0 && empty.avgMs === 0 && empty.streakDays === 0);
var hourly = OJ.statsFor(stHist, { platform: null, minutes: 1440, now: T0 });
ok("24 小时 24 个桶、标签 12时", hourly.buckets.length === 24 && hourly.buckets[23].label === "12时");
var monthly = OJ.statsFor(stHist, { platform: null, minutes: 525600, now: T0 });
ok("1 年 12 个桶、末桶 12月", monthly.buckets.length === 12 && monthly.buckets[11].label === "12月");
ok("非数字用时按 0 计入", OJ.statsFor([{ key: "x", platform: "luogu", durationMs: undefined, acAt: T0 - 1000 }], { platform: null, minutes: 10080, now: T0 }).totalMs === 0);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/run-tests.js` → 期望 `OJ.statsFor is not a function`。

- [ ] **Step 3: 实现**

1. `rows = historyInWindow(history, opts)`；`acs = rows.length`；`problems` 用 `problemIndex(rows)` 的键数。
2. `totalMs`：每条 `durationMs` 为有限正数才累加，否则按 0；`avgMs = acs ? Math.round(totalMs / acs) : 0`。
3. `streakDays`：用 `historyInWindow(history, {platform, minutes: null, now})` 建本地日期 `Set`；从今天起往回数；今天没有则从昨天起；遇到缺口停。
4. 桶：`plan = bucketPlan(minutes)`；`bucketStart(ms, unit)` 本地对齐（hour→整点，day→零点，week→本周一零点，month→本月 1 日零点；month 用 `setMonth(getMonth() - 1)` 逐格后退）；每条记录按 `bucketStart(acAt, unit)` 归桶；从当前桶往回 `count` 个，升序输出。
5. `label`：hour → `HH时`（补零），day/week → `M/D`（不补零），month → `M月`，跨年 month 用 `YY/M`（如 `25/12`）。
6. `byPlatform`：按 `acs` 降序、`acs` 相同按 `ms` 降序。

- [ ] **Step 4: 跑测试确认通过**

Run: `node tests/run-tests.js`。

- [ ] **Step 5: 提交**

```bash
git add common.js tests/run-tests.js
git commit -m "feat: add stats aggregation with buckets and streak"
```

---

### Task 5: 记录页同题历史展开（并移除 `#ojStats`）

**Files:**
- Modify: `popup.js:590-615`（`histRow`）、`popup.js:710-758`（`renderHistory` 删除开头 `#ojStats` 渲染块）
- Modify: `popup.html:76` 附近（删除 `<div class="ojStats" id="ojStats"></div>` 与 `#ojStats` 说明文案）
- Modify: `popup.css`（新增 `.histMore`、`.histSub`、`.histSubRow`、`.pbTag` 样式）
- Test: `tests/preview.html`（历史页检查段 `295-326`：删除 `#ojStats` 断言，追加展开断言）

**Interfaces:**
- Consumes: `OJ.problemIndex`、`OJ.problemRecords`、`OJ.personalBest`
- Produces: 模块变量 `expandedKey`；`histRow(record, index)`；`histSubRow(record, isPB)`

- [ ] **Step 1: 写失败检查**

在 `tests/preview.html` 历史页检查段：删掉所有 `#ojStats` 断言，追加

```js
check('ojStats 已移除', !document.getElementById('ojStats'));
var more = document.querySelector('.hist .histMore[data-key]');
check('同题展开按钮出现', !!more);
more.click();
check('展开后出现同题明细', !!document.querySelector('.histSub .histSubRow'));
check('展开区带 PB 徽标', !!document.querySelector('.histSub .pbTag'));
```

- [ ] **Step 2: 确认失败**

Run: `python scripts/package.py` 后打开 `tests/preview.html` → `#ojStats` 还在、没有「N 次」按钮。

- [ ] **Step 3: 实现**

`popup.html` 删 `<div class="ojStats" id="ojStats"></div>`；`renderHistory()` 删掉开头 `var stats = OJ.platformSummary(...)` 到 `box.appendChild(cell);` 的整段（`popup.js:711-737`）。
`renderHistory()` 算一次 `var idx = OJ.problemIndex(state.history);` 再 `histRow(h, idx)`。
`histRow(h, idx)` 在标题后加 `<button class="ic histMore" data-key="…" aria-expanded="true|false" aria-label="展开同题历史">N 次</button>`，仅当 `idx[h.key].count > 1`；点击时 `expandedKey = (expandedKey === h.key ? null : h.key)` 并重绘列表。
展开区插在该行之后：`OJ.problemRecords(state.history, h.key)` 前 10 条，每条 `histSubRow(record, isPB)` 显示「用时 · 相对时间」并带编辑按钮（`beginEditTime` → `saveHistoryElapsed`）与删除按钮（`removeHistory`），PB 那条加 `<span class="pbTag">PB</span>`；超过 10 条显示「还有 N 条更早记录」。
重绘时若 `expandedKey` 已不在 `state.history` 里，清空 `expandedKey`。

- [ ] **Step 4: 验证**

`node --check popup.js`；预览历史页：单条记录不显示「N 次」、多条可展开、PB 徽标只在一条上、编辑/删除后展开区同步刷新。

- [ ] **Step 5: 提交**

```bash
git add popup.js popup.html popup.css tests/preview.html
git commit -m "feat: expand per-problem history in records view"
```

---

### Task 6: 统计 tab 骨架

**Files:**
- Modify: `popup.html:23-28`（加导航按钮）、`popup.html:68` 之后插入 `#viewStats`
- Modify: `popup.js:802-825`（`render()` 调用 `renderStats()`）
- Modify: `common.js:717-732`（`NAV_CHIP`）
- Modify: `popup.css`（`.statsBar` sticky、`#statsNav`、`#statsGrid`、`#statsBars` 等基础样式）
- Test: `tests/preview.html`（新增统计页默认视图检查）

**Interfaces:**
- Produces: `data-view="stats"` 导航按钮、`#viewStats`、`#statsNav`、`#statsSince`、`#statsGrid`（内含 `#statAcs`/`#statMs`/`#statAvg`）、`#statsSub`（小字行）、`#statsBars`、`#statsDist`、`#statsPb`、`#statsRecent`、`#statsHint`
- Produces: 模块变量 `statsPlatform`（默认 `"all"`）、`statsSince`（默认 `10080`）、`renderStats()`
- Produces: `OJ.NAV_CHIP.stats`

- [ ] **Step 1: 写失败检查**

`tests/preview.html` 新增：

```js
check('统计 tab 存在', !!document.querySelector('.tab[data-view="stats"]'));
document.querySelector('.tab[data-view="stats"]').click();
check('统计视图激活', document.getElementById('viewStats').classList.contains('active'));
check('统计控件条存在', !!document.getElementById('statsNav') && !!document.getElementById('statsSince'));
check('三格数字容器存在', !!document.getElementById('statAcs') && !!document.getElementById('statAvg'));
```

- [ ] **Step 2: 确认失败**

预览 → 没有「统计」tab。

- [ ] **Step 3: 实现**

`popup.html` 在 `data-view="history"` 之后插入 `<button class="tab" type="button" role="tab" data-view="stats" data-label="统计" aria-selected="false" aria-controls="viewStats" aria-label="统计" title="统计"></button>`。
在 `#viewPlatform` 之后插入 `<section class="view" id="viewStats" data-view="stats" role="tabpanel" hidden>`，内含：`.statsBar`（`#statsNav` + `<label class="field inline statsSince"><span>时间范围</span><select id="statsSince">…</select></label>`，9 个选项依次 1440「24 小时」、4320「3 天」、10080「7 天」(selected)、20160「14 天」、43200「30 天」、129600「3 个月」、262800「半年」、525600「1 年」、all「全部」）、`<div class="statsGrid" id="statsGrid"></div>`（三格 `.statCell`：`#statAcs`、`#statMs`、`#statAvg`，各带 `.statLabel`）、`<p class="statsSub" id="statsSub"></p>`、`<div class="statsChart" id="statsBars"></div>`、`<div class="statsDist" id="statsDist"></div>`、`<div class="statsPb" id="statsPb"></div>`、`<div class="statsRecent" id="statsRecent"></div>`、`<p class="formNote" id="statsHint"></p>`。
`popup.css`：`.statsBar { position: sticky; top: 0; z-index: 2; background: 与 .view 同色不透明; }`，`.statsGrid` 三列等宽，`#statsBars` 最小高 96px。
`common.js` 的 `NAV_CHIP` 加 `stats: { color: "#b8803a", path: "…" }`：用 better-icons 技能取一个图表类 24×24 单色图标，改写成与现有条目同风格的 path（外层 22×22 色块与 `translate(2 2) scale(0.833333)` 由 `navChipSvg` 统一处理）。
`popup.js`：`render()` 里 `renderHistory();` 之后加 `renderStats();`；`renderStats()` 首帧渲染三格空壳、填充 `#statsNav` 的「全部」芯片、把 `#statsSince.value` 设为当前 `statsSince`，并绑定一次 `change` 与芯片点击监听（用 `nav.getAttribute("data-stats-bound")` 防重复绑定）。

- [ ] **Step 4: 验证**

`node --check popup.js common.js`；预览切到统计 tab 不报错；600px 高下滚动时控件条仍固定在顶部。

- [ ] **Step 5: 提交**

```bash
git add popup.html popup.js popup.css common.js tests/preview.html
git commit -m "feat: add stats tab skeleton"
```

---

### Task 7: 统计页数字、时间窗与平台芯片

**Files:**
- Modify: `popup.js`（`renderStats()` 扩展；新增 `statsPlatformIds()`、`setStatsPlatform(p)`、`setStatsSince(v)`）
- Modify: `popup.css`
- Test: `tests/preview.html`

**Interfaces:**
- Consumes: `OJ.statsFor`、`OJ.enabledPlatformIds`、`OJ.platformOrder`、`OJ.PLATFORMS`、`OJ.fmtDuration`、`OJ.gemSvg`
- Produces: `statsPlatformIds() -> string[]`（`["all"].concat(OJ.platformOrder(state.settings))`，只保留已启用平台）、`setStatsPlatform(p)`、`setStatsSince(v)`

- [ ] **Step 1: 写失败检查**

```js
var since = document.getElementById('statsSince');
since.value = 'all'; since.dispatchEvent(new Event('change'));
check('全部窗口有 AC 数字', Number(document.getElementById('statAcs').textContent) >= 1);
check('平均用时非 NaN', !/NaN/.test(document.getElementById('statAvg').textContent));
check('小字行含独立题目与连续天数', /独立题目.*连续/.test(document.getElementById('statsSub').textContent));
check('全部芯片在首位', document.querySelector('#statsNav .pchip').getAttribute('data-platform') === 'all');
var chip = document.querySelector('#statsNav .pchip[data-platform="luogu"]');
if (chip) { chip.click(); check('切平台后芯片激活', chip.getAttribute('aria-selected') === 'true'); }
```

- [ ] **Step 2: 确认失败**

预览 → 三格为空、没有芯片。

- [ ] **Step 3: 实现**

`renderStats()`：`var minutes = statsSince === "all" ? null : statsSince;` → `var st = OJ.statsFor(state.history, { platform: statsPlatform === "all" ? null : statsPlatform, minutes: minutes, now: Date.now() });`
三格：`#statAcs` = `st.acs`；`#statMs` = `OJ.fmtDuration(st.totalMs)`；`#statAvg` = `st.acs ? OJ.fmtDuration(st.avgMs) : "--"`。
小字行：`独立题目 ` + `st.problems` + ` · 当前连续 ` + `st.streakDays` + ` 天`。
芯片：清空 `#statsNav` 后按 `statsPlatformIds()` 生成 `.pchip`（`data-platform`、`aria-selected`、`tabIndex`），「全部」文字为「全部」并跳过平台图标，其余用 `OJ.gemSvg(p)` + 平台名；点击 → `setStatsPlatform(p)`。
`#statsSince` change → `setStatsSince(v)`（`"all"` 或 `Number(v)`）；两者都改完变量后重新 `renderStats()`。
`#statsHint` 固定文案：「统计只包含已 AC 的记录，未通过或中途取消不计」。

- [ ] **Step 4: 验证**

`node --check popup.js`；预览切 24 小时/7 天/30 天/全部与各平台，数字随之变化且无 `NaN`。

- [ ] **Step 5: 提交**

```bash
git add popup.js popup.css tests/preview.html
git commit -m "feat: render stats numbers, window and platform chips"
```

---

### Task 8: 柱状图、平台分布、刷新 PB 与平台最近 AC

**Files:**
- Modify: `popup.js`（新增 `renderStatsBars(st)`、`renderStatsDist(st)`、`renderStatsPb(now, minutes)`、`renderStatsRecent()`，由 `renderStats()` 调用）
- Modify: `popup.css`
- Test: `tests/preview.html`

**Interfaces:**
- Consumes: `OJ.statsFor(...)` 的 `buckets`/`unit`/`byPlatform`、`OJ.pbRefreshes`、`OJ.problemRecords`、`OJ.fmtDuration`、`OJ.fmtRel`、`OJ.gemSvg`

- [ ] **Step 1: 写失败检查**

```js
check('柱状图有柱', document.querySelectorAll('#statsBars .bar').length >= 7);
check('柱状图有单位说明', /按小时|按天|按周|按月/.test(document.getElementById('statsBars').textContent));
check('全部视图有平台分布', document.querySelectorAll('#statsDist .distRow').length >= 1);
check('平台视图显示最近 AC', (function () {
  var chip = document.querySelector('#statsNav .pchip[data-platform="luogu"]');
  if (!chip) return true;
  chip.click();
  return document.getElementById('statsDist').hidden === true;
})());
```

- [ ] **Step 2: 确认失败**

预览 → 三个容器为空。

- [ ] **Step 3: 实现**

`renderStatsBars(st)`：头部文案按 `st.unit` 取「按小时 / 按天 / 按周 / 按月」，`minutes === null` 时追加「最近 24 个月」；每桶一个 `<div class="bar" title="label：N 次 · 用时"><i style="height:X%"></i><b>count</b></div>`，`X = max ? Math.round(count / max * 100) : 0`；全零时容器显示「这个时间窗内还没有 AC」。
`renderStatsDist(st)`：仅 `statsPlatform === "all"` 时渲染，否则 `#statsDist.hidden = true`；每行 `.distRow` = `OJ.gemSvg(platform)` + 平台名 + `N 次 · 总用时`，条宽按本窗口最大平台归一；`byPlatform` 里 `acs > 0` 为空则整块隐藏。
`renderStatsPb(now, minutes)`：仅全部平台时渲染；`OJ.pbRefreshes(state.history, { since: minutes ? now - minutes * 60000 : 0, now: now })`，取前 5 条，每行「标题 · 旧用时 → 新用时 · 相对时间」；为空显示「暂无刷新」。
`renderStatsRecent()`：仅 `statsPlatform !== "all"` 时渲染该平台窗口内最近 20 条 AC（复用 `histRow` 的行结构，不带删除/编辑按钮），为空显示「这个平台在这段时间还没有 AC」。

- [ ] **Step 4: 验证**

预览 → 柱状图比例正确、空窗显示空态、PB ≤5 条、切到单平台时分布与 PB 隐藏、最近 AC 出现。

- [ ] **Step 5: 提交**

```bash
git add popup.js popup.css tests/preview.html
git commit -m "feat: render stats bars, platform split and recent PBs"
```

---

### Task 9: 撤掉平台页并把芯片拖拽迁到统计页

**Files:**
- Modify: `popup.html:26`（删平台 tab）、`popup.html:63-68`（删 `#viewPlatform` 整段）、`popup.html:90`（文案）
- Modify: `popup.js:802-825`（`render()`）、`popup.js:847-1001`（删 `showPlatform`/`applyPaneOrder`/`applyPlatformOrder`/`syncPlatformVisibility`/`renderPlatforms`；`bindPlatformDrag` 改造）
- Modify: `common.js:717-732`（删 `NAV_CHIP.platform`）
- Test: `tests/preview.html:229-253`（平台页检查换成拖拽检查）、`tests/run-tests.js`（若有导航图标数量断言则同步）

**Interfaces:**
- Produces: `bindChipDrag(nav)`（作用于 `#statsNav`，跳过 `data-platform="all"`）、`currentChipOrder()`、`saveChipOrder()`、`restoreChipOrder(order)`、`endChipDrag()`

- [ ] **Step 1: 写失败检查**

`tests/preview.html` 删掉平台页检查（`229-253`），改为：

```js
check('平台 tab 已移除', !document.querySelector('.tab[data-view="platform"]'));
check('统计页芯片至少两个', document.querySelectorAll('#statsNav .pchip').length >= 2);
check('拖拽后全部仍在首位', (function () {
  var nav = document.getElementById('statsNav');
  var chips = nav.querySelectorAll('.pchip');
  if (chips.length < 3) return true;
  nav.insertBefore(chips[chips.length - 1], chips[1]);
  return nav.querySelector('.pchip').getAttribute('data-platform') === 'all';
})());
```

- [ ] **Step 2: 确认失败**

预览 → 平台 tab 仍在。

- [ ] **Step 3: 实现**

1. `popup.html`：删 `<button … data-view="platform" …>` 与整个 `#viewPlatform`；`popup.html:90` 改为「关闭后该 OJ 停止自动计时，也不出现在统计的平台选择里；已有记录保留」。
2. `popup.js`：删除 `renderPlatforms`、`renderPlatform`、`showPlatform`、`syncPlatformVisibility`、`applyPaneOrder`、`applyPlatformOrder`、`currentPlatform`；`render()` 改为 `renderNow(); renderHistory(); renderStats(); renderSettings();`；`showView` 删 `if (name === "platform")` 分支。
3. 拖拽：`chipFromEvent(event, nav)` 不改；`currentChipOrder()` 读 `#statsNav` 的 `.pchip[data-platform]` 并**排除 `all`**；`saveChipOrder()` 把 order 写入 `state.settings.platformOrder` 并 `saveSettings({ platformOrder: order })`；`restoreChipOrder(order)` 先追加 `all` 芯片再按 order 追加其余；`dragstart` 时 `all` 直接 `preventDefault`；`dragover` 时若目标芯片是 `all`，一律 `nav.insertBefore(dragged, allChip.nextSibling)`。`bindChipDrag($("statsNav"))` 在 `renderStats` 首帧后调用一次。
4. `common.js` 删 `NAV_CHIP.platform`。

- [ ] **Step 4: 验证**

`node --check popup.js common.js`；预览：切平台生效、拖拽后重开预览顺序保持（`platformOrder` 持久化）、「全部」不可拖且始终首位；`node tests/run-tests.js` 全绿。

- [ ] **Step 5: 提交**

```bash
git add popup.html popup.js common.js tests/preview.html tests/run-tests.js
git commit -m "feat: drop platform view and move chip drag to stats"
```

---

### Task 10: 胶囊第 6 个按钮与展开面板

**Files:**
- Modify: `content.js:156-179`（HTML 加 `#btnRecords` 与 `.recordsPanel`）、`content.js:34-153`（CSS）、`content.js:292-314`（拖动排除）、`content.js:575` 附近（`buildUI` 绑定）、`content.js:632-643`（`storage.onChanged`）
- Test: `tests/preview-pill.html`（`actionSpecs` 生成后手工补按钮 + 面板示例）

**Interfaces:**
- Consumes: `OJ.readState`、`OJ.problemRecords`、`OJ.personalBest`、`OJ.fmtDuration`、`OJ.fmtRel`
- Produces: `#btnRecords`、`.recordsPanel`（`hidden` 开关）、`toggleRecords(open)`、`renderRecords(state)`、模块变量 `panelOpen`

- [ ] **Step 1: 写失败检查**

`tests/preview-pill.html`：在由 `actionSpecs` 生成的按钮之后手工 append 一个同 id 的 `<button class="ic" id="btnRecords">`，并加一个 `.recordsPanel` 示例块（`position: absolute`）。

- [ ] **Step 2: 打开预览确认失败**

`tests/preview-pill.html` → 只有 5 个按钮、无面板。

- [ ] **Step 3: 实现**

1. HTML：保留现有 5 个按钮不动，在 `.actions` 末尾加 `<button class="ic" id="btnRecords" type="button" title="本题记录" aria-label="展开本题记录"></button>`；`#pill` 内加 `<div class="recordsPanel" id="records" hidden><div class="recordsHead" id="recordsHead"></div><div class="recordsList" id="recordsList"></div></div>`。该按钮**不进入** `OJ.Timer.actionSpecs`。
2. 点击：`toggleRecords(!panelOpen)`；打开时 `OJ.readState()` → `renderRecords(state)`；再点关闭。
3. `renderRecords(state)`：头部 `题名（单行截断）/ 平台 · pid / N 次 AC / PB 时长`（`OJ.personalBest(OJ.problemRecords(...))`），列表为该题最近 5 条「日期 · 用时 · PB 徽标」（PB 一条加 `.pb`）；无记录显示「还没有 AC 记录」。
4. 定位：`.recordsPanel { position: absolute; width: 260px; max-height: 220px; overflow: auto; right: 0; bottom: calc(100% + 6px); }`；打开前量 `host.getBoundingClientRect()`，若上方空间 < 面板高 + 8 则加 `.up`（`top: calc(100% + 6px); bottom: auto;`）；左右用 `left/right` 钳制在视口内。绝对定位子元素不改变 `host.offsetWidth/offsetHeight`，因此拖拽钳制不受影响。
5. 拖动排除：`onPointerDown` 开头若 `event.target.closest(".recordsPanel")` 则直接 `return`。
6. 关闭：再点按钮、`pointerdown` 落在面板与胶囊之外、`keydown` 的 `Escape` 都调 `toggleRecords(false)`；关闭时清空 `recordsList`。
7. `storage.onChanged` 的 `changes.timers` 分支后补：`if (changes.history && panelOpen) { OJ.readState().then(function (s) { renderRecords(s); }); }`。

- [ ] **Step 4: 验证**

`node --check content.js`；预览：6 个按钮在 5 种状态下不换行、面板在顶部/底部翻转正确、面板上拖动胶囊不动、Esc 与点外部都能关闭。

- [ ] **Step 5: 提交**

```bash
git add content.js tests/preview-pill.html
git commit -m "feat: add records button and panel to pill"
```

---

### Task 11: 容量策略（本机配额、Gist 3000 条、预算提醒）

**Files:**
- Modify: `common.js:41-43`（同步常量区）、新增 `localHistoryLimit` / `gistPayloadBytes` / `gistBudgetState` 并加入导出块
- Modify: `background.js:12`（删 `HISTORY_LIMIT`）、`background.js:119`（截断改用配额推导）、`background.js:483-485`（紧凑序列化）、上传前裁剪 `history`
- Modify: `popup.js`（设置页同步区渲染 `#gistBudgetNote`）、`popup.html`（同步区加 `<p class="formNote" id="gistBudgetNote" hidden></p>`）
- Test: `tests/run-tests.js`

**Interfaces:**
- Produces: `OJ.localHistoryLimit(quotaBytes) -> number`（`Math.floor((Number(quotaBytes) || 10 * 1024 * 1024) * 0.7 / 200)`，缺省得 36700）
- Produces: `OJ.gistPayloadBytes(payload) -> number`（紧凑 `JSON.stringify` 的 UTF-8 字节数）
- Produces: `OJ.gistBudgetState(bytes, limit) -> "ok"|"warn"|"full"`（≥80% warn，≥100% full）

- [ ] **Step 1: 写失败测试**

```js
section("容量策略");
ok("10MB 配额推出 36700 条", OJ.localHistoryLimit(10 * 1024 * 1024) === 36700);
ok("配额缺失按 10MB", OJ.localHistoryLimit(undefined) === 36700);
ok("80% 触发提醒", OJ.gistBudgetState(560000, 700000) === "warn");
ok("100% 强提示", OJ.gistBudgetState(700000, 700000) === "full");
ok("远低于预算正常", OJ.gistBudgetState(100000, 700000) === "ok");
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/run-tests.js` → 期望 `OJ.localHistoryLimit is not a function`。

- [ ] **Step 3: 实现**

1. `localHistoryLimit` / `gistBudgetState` / `gistPayloadBytes` 按上面签名实现，`gistPayloadBytes` 用 `Buffer.byteLength` 不可用时要改用 `JSON.stringify(payload).length` 的 UTF-8 估算（`TextEncoder` 在扩展与 vm 里都可用，优先 `new TextEncoder().encode(s).length`）。
2. `background.js` 截断：`var limit = OJ.localHistoryLimit(chrome.storage.local.QUOTA_BYTES);`，超出才 `state.history.length = limit`，同时 `state.ui.historyFull = true`；设置页据此显示「本机记录已达配额上限，最早记录被丢弃」。
3. Gist 写入：payload 的 `history` 用 `state.history.slice(0, OJ.SYNC_HISTORY_LIMIT)`；序列化改为 `JSON.stringify(payload)`（不带缩进），读回仍是 `JSON.parse`，兼容旧 pretty 文件。
4. 预算提醒：上传前 `var bytes = OJ.gistPayloadBytes(payload);` → `state.ui.gistBudget = OJ.gistBudgetState(bytes, 700 * 1024)`；设置页 `#gistBudgetNote` 在 `warn` 时显示「云端只存最近 3000 条记录，建议改用 GitHub 仓库同步」，`full` 时显示「云端快满了，换同步方式前请先导出备份」。

- [ ] **Step 4: 验证**

`node --check background.js common.js`；`node tests/run-tests.js` 全绿；`python scripts/package.py` 出包。

- [ ] **Step 5: 提交**

```bash
git add common.js background.js popup.js popup.html tests/run-tests.js
git commit -m "feat: derive local history limit from quota and cap gist upload"
```

---

## Self-Review

**Spec coverage:** 记录页同题展开与移除 `#ojStats`（spec 49-53）→ Task 5；统计页控件条、三格、小字行、柱状图、平台分布、刷新 PB、单平台最近 20 条（spec 55-70）→ Task 6/7/8；胶囊第 6 钮、`actionSpecs` 不入契约、`changes.history`、absolute 面板、pointerdown 排除、最近 5 条、关闭方式（spec 72-81）→ Task 10；统计口径与分桶表（spec 83-110）→ Task 1/2/3/4；空态（spec 130-136）→ Task 4/7/8/10；PB 规则（spec 138-142）→ Task 2/5/8；容量策略（spec 112-123）→ Task 11。

**Type consistency:** `bucketPlan`/`historyInWindow`/`problemIndex`/`problemRecords`/`personalBest`/`pbRefreshes`/`statsFor`/`localHistoryLimit`/`gistPayloadBytes`/`gistBudgetState` 在定义与使用处同名同参；UI 侧 `statsPlatform`/`statsSince`/`renderStats`/`statsPlatformIds`/`setStatsPlatform`/`setStatsSince`/`expandedKey`/`panelOpen`/`toggleRecords`/`renderRecords` 同名。

**Review Focus 归属：** 空历史/单条 → Task 4 断言 + Task 5「单条不显示 N 次」+ Task 7 `--`；编辑删除后重算 → Task 5 的 `histSubRow` 走 `EDIT_HISTORY`/`removeHistory` 后整页 `load()` 重算；1 万条 → Task 8 用 `statsFor` 一次遍历、Task 5 用 `problemIndex` 一次遍历；胶囊翻转/拖动/Esc → Task 10 Step 4；`durationMs` 非法 → Task 2 与 Task 4 断言。

**篇幅：** 每步以签名、断言、验证命令为主；只有分桶表、`all` 芯片规则与面板定位规则写了具体规则，其余实现细节留给执行者。