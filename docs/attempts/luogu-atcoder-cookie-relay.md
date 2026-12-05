# 洛谷 / AtCoder / AcWing 的登录态请求：只能由页面自己发（洛谷部分已停用）

状态：洛谷已改为仅手动标记 AC；AtCoder 保留同源中继并按提交时间收尾；AcWing 改为直接读页面 DOM（2026-12-05）。

## 一句话结论

背景页的跨站 `fetch` 不会带站点登录 Cookie，洛谷 `record/list` 因此返回 401 登录页；改为让当前 OJ 标签页的 content script 同源代取，不再依赖背景页请求。翻译插件污染标题则用“先裁工具栏、再给候选打分”解决。

洛谷的风控仍然会让中继拿到登录页，2026-12-05 起洛谷关闭自动检测与提交轮询，只保留「完成」手动标记 AC；AtCoder 中继继续使用，检测到 AC 后按提交时间收尾。AcWing 提交后页面不会跳转，登录态请求又只能由页面自己发，因此改为直接读题目页上的评测结果 DOM，不再轮询网络。

## 症状

- 洛谷检测报「洛谷返回的是网页而不是 JSON（可能被风控或未登录）」；截图里用户明明已登录。
- AtCoder 检测没有可见错误，计时器一直「已暂停」；kenkoooo 可能延迟数分钟。
- 装了翻译插件后，AtCoder 标题变成 `A - Same Side 题解 ✕ MarkDown视图 ✕ 复制 ✕ 翻译`。
- 洛谷登录后，标题被问候语 `👋 Hi, qzx_luogu !` 取代。
- AcWing 检测始终失败（rc.2 及之前）：背景页请求题目搜索页或题目页都只拿到登录页；即使中继成功，提交后页面不跳转，轮询也看不到新结果。

## 已经确认的

- 本机 curl 未登录请求 `https://www.luogu.com.cn/record/list?user=...&pid=...&_contentOnly=1` 返回 401，正文是登录页 HTML；`/problem/B2004` 正常 200。
- 用 Chrome for Testing 在扩展 service worker 里直接调用 `OJ.Polling.checkLuogu`，同样得到 `HTTP 401`；扩展自己的 background fetch 确实等于未登录。
- 同一页面由 content script 发 `relayFetch`，请求确实带页面源、可通过白名单；未登录时拿到 401 HTML，说明请求路径通了。
- AtCoder 未登录时 `/contests/<contest>/submissions/me` 返回 200 登录页（title `Sign In - AtCoder`），可据此给出明确提示。
- AtCoder 的 `/contests/<contest>/submissions/me?f.Task=<pid>&f.Status=AC` 登录后是“我的提交”页，能立即看到本题 AC，不依赖 kenkoooo 延迟或用户名配置。
- 标题污染直接来自 `#task-statement .h2` 的 `textContent`：翻译插件把工具栏按钮文字注入同一元素，旧逻辑“取最长候选”必然选中污染串。
- 洛谷题目页没有 `h1`，题目名在 `header .lfe-h2`；登录后站点注入的问候语 `h1` 比真标题长，旧逻辑会选中它。
- AcWing 提交后页面不跳转，评测结果直接更新在题目页的 `#submit-code-status-value-id` 上；用户给出的真实节点是 `<span id="submit-code-status-value-id" class="submit-code-status-value" style="color: rgb(68, 157, 68);">Accepted</span>`。未登录时 `/problem/content/<id>/` 与 `/problem/search/1/` 都返回 200 登录页，背景页 fetch 不带 Cookie。

## 现行方案

代码入口：

- `polling.js` 的 `relayFetch(t, url, headers)`：有 `t.tabId` 时向该标签页 content script 发 `OJ.Msg.RELAY_FETCH`，只接受 `{ok:true,text}`，失败返回 `null`。
- `content.js` 的 `relayAllowed(url)`：必须同 origin；放行 AtCoder 的 `/contests/<contest>/submissions` 与 `/submissions/me`，以及 AcWing 的 `/problem/search/<id>/` 与 `/problem/content/<id>/`（洛谷白名单已删除）。content script 用 `credentials:"include"` 代取后回 `{ok,status,text}`。
- 平台分派：`polling.js` 的 `ADAPTERS` 按平台 ID 注册适配器，`checkPlatform` 只查表；新增平台要同时更新 `common.js` 的 `PLATFORMS` 与这里。洛谷注册为 `luoguManual`，直接返回 `{state:"manual"}`，不再请求 `/record/list`；`content.js` 的 `onCheck` 与自动轮询都会跳过洛谷，`common.js` 的 `supportsAutoCheck` 是统一判断入口。
- `polling.js` 不再自带 `cleanText`，统一复用 `common.js` 导出的 `OJ.cleanText`。
- AtCoder `checkAtCoder` 先走中继；中继看到 AC 直接返回，看到登录页直接报「AtCoder 未登录」；否则再查 kenkoooo。
- AcWing：`content.js` 的 `readAcWingStatus()` 读 `#submit-code-status-value-id`，`OJ.acwingJudgeStatus` 只把 `Accepted` 判为 AC；`onCheck` 与自动轮询先读 DOM，命中就发 `OJ.Msg.AC_FOUND`，由 `background.js` 的 `finishAcFound` 结束计时并写 `acSource: "acwing-dom"`；只有 DOM 节点不存在时才回退旧的网络 `checkAcWing`。
- AtCoder：`background.js` 的 `finishAC` 以检测到 AC 的时刻收尾，不再用 `result.at` 回填，避免评测/轮询延迟让计时倒退。
- 洛谷标题优先 `header .lfe-h2`，再退 `.lfe-h2` 与 `h1`；`pickProblemTitle` 另外丢弃匹配问候语形式的候选。
- 标题：`cleanProblemTitle` 裁掉末尾工具栏片段；`pickProblemTitle` 先清理，再对仍含噪声的候选扣 1000 分，最后才比长度。

## 验证

- 历史：`node tests/run-tests.js` 曾为 `pass=318 fail=0`，新增洛谷中继 AC、AtCoder 中继 AC、标题清洗与候选评分断言。改为手动标记后为 `pass=315 fail=0`：删除洛谷解析测试，新增 `testLuoguManualOnly` 与 AtCoder 计时回归断言。`pass=319` 时新增洛谷问候语标题与 AcWing 中继断言。当前为 `pass=322 fail=0`：AcWing 改为 DOM 判定，新增 `acwingJudgeStatus` 与 `acFound` 全链路断言；AtCoder 计时断言改为停在提交时刻（55000–65000ms）。
- 历史 CDP 实测（洛谷中继已停用）：AtCoder 页面 `relayFetch` 到 `/submissions/me` 返回 200 登录页；洛谷页面 `relayFetch` 到 `/record/list` 返回 401；在洛谷页面请求 AtCoder URL 被白名单拒绝（`blocked`）。
- 未验证：AtCoder 真实登录用户下中继请求是否带回 Cookie。标准行为是 content script 的 fetch 使用页面源与 Cookie jar，但仍需一次真实登录态验证。AcWing 的 DOM 选择器来自用户给出的真实页面节点，尚未在真实提交后做端到端复测。
- 洛谷标题选择器已用真实页面 DOM 核对：首个标题是 `<h2 class="title lfe-h2">B2004 对齐输出</h2>`。

## 下次不要

- 不要用 background service worker 的 `fetch` 抓需要登录的 OJ 提交记录；MV3 下它不等同于页面请求。
- 不要为了带 Cookie 去加 `scripting` 权限或把页面脚本注入主世界；同源中继权限面更小。
- 不要用“取最长标题”处理 DOM 候选；噪声文本通常更长。
- 不要把洛谷登录后的 `h1` 当题目名；题目名在 `header .lfe-h2`。
- 不要把 kenkoooo 的延迟当成立即失败；它只是回退源，不是唯一来源。
- 不要试图长期维护洛谷的登录态检测；站点风控变化后已改为手动标记 AC。
- 不要用网络轮询判断 AcWing 是否 AC；提交不刷新页面，直接读 `#submit-code-status-value-id`。

## 相关

- [title-band.md](title-band.md)
- [update-check-403.md](update-check-403.md)
- 代码：`polling.js`、`content.js`、`common.js`
