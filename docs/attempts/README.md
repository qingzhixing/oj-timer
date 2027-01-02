# 尝试记录

> 目的：把“已经试过但失败/回退”的路线单独留下来，避免后来的人或 agent 再走一遍。
> 这里不是更新日志，也不是设计文档；只记录会重复踩的坑。
> 最后核对：2027-01-02；代码基线：`manifest.json` 1.15.2 / `version-name.txt` 1.15.2。

## 先读这里

- 改计时状态、重置、重做、正在解题列表前，先读 [timer-state.md](timer-state.md)。
- 改大计时器或列表的动作按钮、禁用态、按下态前，先读 [action-bar.md](action-bar.md)。
- 改用时编辑、滚轮、滚动条前，先读 [time-editor.md](time-editor.md)。
- 改当前题目标题区前，先读 [title-band.md](title-band.md)。
- 改版本号、打标签、发布前，先读 [语义化版本](../versioning.md) 和 [release-and-git.md](release-and-git.md)。
- 改发布流程、Firefox 签名或 AMO 配置前，先读 [firefox-signing.md](firefox-signing.md)。
- 提交 Chrome / Edge 商店，或改 Edge 自动上传前，先读 [edge-store.md](edge-store.md)。
- 改更新检查或 GitHub API 访问前，先读 [update-check-403.md](update-check-403.md)。
- 改洛谷手动标记、AtCoder / AcWing 的 AC 检测或标题识别前，先读 [luogu-atcoder-cookie-relay.md](luogu-atcoder-cookie-relay.md)。
- 改 LeetCode AC 检测或 GraphQL 查询前，先读 [leetcode-submission-query.md](leetcode-submission-query.md)。
- 改跨设备同步、Gist 合并或 Token 存储前，先读 [gist-sync.md](gist-sync.md)；改 GitHub 仓库同步或云端存储方式前，先读 [repo-sync.md](repo-sync.md)。

## 关键术语

| 术语 | 本仓库含义 | 不要误解为 |
| --- | --- | --- |
| 重置 | 保留计时器，用时清零并暂停；`attempts` 加一；等价于创建后立即暂停 | 删除计时器，或回到“未开始” |
| 重做 | 只用于已完成（AC）的计时；删除当前计时器，回到未创建状态，保留最近 AC 记录；之后由“开始”重新创建 | 重置的别名，或清空 AC 记录 |
| 清空 | 删除当前计时器；AC 态禁用 | 重做 |
| 正在解题 | `activeTimers` 中的 running / paused / idle 三类 | 只含 running / paused，或包含 AC |
| 未创建 | 没有 timer 对象；大计时器和胶囊显示 `--:--` | 已有 timer 但状态为 idle |
| 未开始 | 已有 timer 且状态为 idle；显示 `00:00` | 没有 timer |
| 已完成 / AC | 状态为 `ac`；五槽第一格是“重做” | 暂停态 |

## 目录

| 文件 | 一句话教训 |
| --- | --- |
| [timer-state.md](timer-state.md) | 重置不是 idle；AC 重做不是 reset；正在解题必须包含 idle。 |
| [action-bar.md](action-bar.md) | 五个动作位固定展示；不可用只禁用，不隐藏、不换位、不改 reset 文案。 |
| [time-editor.md](time-editor.md) | 不要用原生滚动条拼用时滚轮；独立轨道、短时静音、不要 rAF 包滚动。 |
| [title-band.md](title-band.md) | 标题带不要再做凸起；和计时器同用凹面，用紫色侧栏与字号建立层级。 |
| [release-and-git.md](release-and-git.md) | 同尺寸改版本号可能被 Git 当成没变；暂存后必须核对 diff。 |
| [firefox-signing.md](firefox-signing.md) | 签名只能走 AMO；同一版本号不能二次上传；脚本与 workflow 的凭据变量名必须一致。 |
| [update-check-403.md](update-check-403.md) | GitHub API 会 403/429；更新检查读 main 的 version.json。 |
| [luogu-atcoder-cookie-relay.md](luogu-atcoder-cookie-relay.md) | 洛谷改为手动标记；AcWing 直接读页面 DOM；AtCoder 用同源中继并按提交时间收尾；标题丢弃问候语。 |
| [leetcode-submission-query.md](leetcode-submission-query.md) | `submissionList` 的节点没有 `titleSlug`；查询带上它会 400。 |
| [gist-sync.md](gist-sync.md) | 手动或自动同步 AC、进行中的计时器与设置；设置按最近修改时间合并，计时器暂停恢复；Token 不进备份/Gist。 |
| [repo-sync.md](repo-sync.md) | 云端存储可选 Gist 或 GitHub 仓库；仓库完整历史、Gist/备份 3000 条；Git Data API 写入，公开/私有只提示不拦截。 |

## 收录规则

1. 只写实际尝试过的方案；没有落过代码或提交的猜想不要写成“试过”。
2. 每条失败方案都写清可观察到的症状，不接受“体验不好”“感觉不对”这种结论。
3. 证据至少给一个：提交 hash、测试名、预览页参数或截图路径。
4. 一篇只讲一个主题；跨主题的只放在索引的“一句话教训”里。
5. 现行方案改变时，同步改对应文章和索引；过时结论要删，不要堆叠。

## 新增一篇

1. 复制 [TEMPLATE.md](TEMPLATE.md) 为新的主题文件。
2. 先写“一句话结论”和“下次不要”，再补背景与证据。
3. 在“目录”表加一行；如果跨模块，补到“先读这里”。
4. 只提交 `docs/attempts/` 与 `docs/README.md` 的索引改动，不混入功能提交。