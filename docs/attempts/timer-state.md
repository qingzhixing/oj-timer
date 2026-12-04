# 计时状态与重置：重置是“创建后暂停”，AC 重做是删除当前计时器

> 状态：已定
> 最后核对：2026-12-04
> 影响文件：`common.js`、`background.js`、`popup.js`、`content.js`

## 一句话结论

重置必须留下一个 paused 的计时器，用时 00:00，五个动作全部可用；不要把重置写成 idle，也不要把 AC 的“重做”实现成 reset。

## 背景

- 记录页的“正在解题”和平台页应该使用同一份 activeTimers；重置后题目不能从列表里消失。
- 用户要求重置严格等于“创建计时器之后立即暂停”：保留题目和尝试次数，只把本轮用时清零。
- AC 后的“重做”是另一条生命周期：它删除当前计时器，回到未创建状态，但保留最近 AC 记录。

## 尝试过的方案

| # | 方案 | 结果 | 为什么不行 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | 重置后把 `status` 设为 `idle` | 记录页题目消失，时钟回到 `--:--`，按钮只剩少数可用 | `idle` 被当成“没有在解题”，`activeTimers` 又只收 running/paused，整条记录被过滤掉 | `f88cc88`、`e753bbd` |
| 2 | 重置时只把计时器字段清零，不改变 status | 计时器仍在 running，时间从 00:00 继续走 | 清零和暂停必须同时发生；否则用户看到 00:00 但状态还在计时 | `f88cc88`、`tests/run-tests.js` 的“运行中重置清零并暂停” |
| 3 | 让 `reset` 返回一个新建的 timer 对象 | 调用方仍持有旧对象；AC/running 状态没有更新，界面像“重置没生效” | `timerCreate` 返回新对象；重置必须把新字段回写到原对象，保持引用身份 | `common.js:868-871` 的 `Object.keys(fresh).forEach`；`tests/run-tests.js:378-390` |
| 4 | AC 的“重做”复用 reset，并把 reset 文案改成“重做” | 同一个槽位在不同状态执行不同操作；用户分不清“清零”和“删除计时器” | reset 保留 timer，redo 删除 timer；两者不能共用 action，也不能靠状态改 label | `1be07ad`、`34b84be` |
| 5 | `activeTimers` 只收 running/paused | idle 的旧计时器从平台页和记录页一起消失 | “正在解题”应包含所有未完成状态：running、paused、idle | `common.js:132-141`、`e753bbd` |

## 现行方案

- 重置入口：[common.js:860-873](../../common.js#L860-L873)。先 `timerCreate`，把 `attempts` 加一，清空 `acSource` / `lastState`，再 `timerPause(fresh, now, "user")`，最后把字段回写到原对象。结果固定为 `paused`、`accumulatedMs = 0`、`startedAt = null`、`pausedBy = "user"`。
- 重置不清空题目信息、`tabId`、历史记录；只清空本轮计时和检测诊断字段。
- AC 重做在 [background.js:201-205](../../background.js#L201-L205)：仅允许 `status === "ac"`，删除 `s.timers[key]`，返回 `{ ok: true, timer: null }`；历史数组不动。
- 正在解题统一使用 [common.js:132-141](../../common.js#L132-L141)：running / paused / idle，按 `createdAt` 倒序。
- 动作矩阵见 [common.js:942-959](../../common.js#L942-L959)：reset 只负责清零并暂停；AC 的第一格是 redo，reset 在 AC 态禁用。
- 时钟显示：没有 timer 时 `--:--`（[popup.js:584](../../popup.js#L584)、[content.js](../../content.js) 的初始值）；已有 timer 时一律按 `elapsedMs` 显示，paused 的 0 就是 `00:00`。

## 验证

- `tests/run-tests.js:378-390`：canonical reset 后 paused、createdAt 更新、tabId 保留、attempts 由 3 变 4、五个动作全部 enabled。
- `tests/run-tests.js:855-893`：运行中重置后暂停、重置后继续、AC 重做删除 timer 且保留 history、重做后可重新开始、非 AC 不能重做。
- `tests/preview.html`：`?reset=1&nowtest=1` 应得到 paused、五键、`00:00`；`?reset=1&view=history&historytest=1` 应得到 `HISTORY_PASS`；`?idle=1&rowtest=1` 应得到 `ROW_PASS`。

## 下次不要

- [ ] 不要把重置结果写成 `idle`；idle 是兼容状态，不是重置目标。
- [ ] 不要在 `activeTimers` 里只过滤 running/paused。
- [ ] 不要让 reset/redo 共用一个 action 或一个槽位文案。
- [ ] 不要返回新 timer 对象却不回写原对象；调用方和测试都依赖原引用。
- [ ] 不要用 `--:--` 表示“已创建但暂停”；只用于没有 timer。

## 相关

- 动作栏：[action-bar.md](action-bar.md)
- 历史教训中的 AC 记录问题：`1be07ad`、`34b84be`
- 主要重构：`e753bbd`