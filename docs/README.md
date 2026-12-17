# 文档索引

本目录存放开发文档、界面截图和“尝试过但失败”的记录。根目录 [README](../README.md) 只保留用户向说明。

## 发布

- [正式版发布时更新 version.json](release-version-json.md)：检查更新的数据源；正式版标签前必须同步。

## 尝试记录

把已经试过、失败或回退的路线单独记下来，避免后来的人或 agent 再走一遍。先读 [尝试记录索引](attempts/README.md)。

| 主题 | 一句话教训 |
| --- | --- |
| [计时状态与重置](attempts/timer-state.md) | 重置是“创建后暂停”，AC 重做是删除当前计时器。 |
| [五键动作栏](attempts/action-bar.md) | 五个槽位固定展示；不可用只禁用，不隐藏、不换位。 |
| [用时编辑](attempts/time-editor.md) | 不要用原生滚动条拼滚轮；独立轨道、短时静音、不要 rAF 包滚动。 |
| [标题带](attempts/title-band.md) | 标题带和计时器同为凹面，不要再做凸起。 |
| [发布与 Git](attempts/release-and-git.md) | 同尺寸版本号可能被 Git 忽略；暂存后必须核对 diff。 |
| [Firefox 签名](attempts/firefox-signing.md) | 签名只能走 AMO；同一版本号不能二次上传；脚本与 workflow 的凭据变量名必须一致。 |
| [检查更新](attempts/update-check-403.md) | GitHub API 会 403/429；改读 main 的 version.json。 |
| [洛谷/AtCoder/AcWing 登录态检测](attempts/luogu-atcoder-cookie-relay.md) | 洛谷改为手动标记；AcWing 直接读页面 DOM；AtCoder 用同源中继并按提交时间收尾。 |
| [LeetCode 提交查询](attempts/leetcode-submission-query.md) | `submissionList` 的节点没有 `titleSlug`；查询带上它会 400。 |
| [Gist 跨设备同步](attempts/gist-sync.md) | 默认手动，可选按间隔自动同步；已连接的 Gist ID 锁定，同步状态分行；同步 AC、计时器与设置（设置按最近修改时间合并），计时器暂停恢复；Token 不进备份/Gist。 |

## 开发规范

- [语义化版本管理](versioning.md)：MAJOR/MINOR/PATCH 的判断、预发布与正式版、版本面清单、发布检查表。改版本号或打标签前先读。
- [架构与脚本加载约定](architecture.md)：无构建步骤的经典脚本结构、加载顺序与所有必须同步的入口。

## 待修复（已知 Bug，下个版本）

- **胶囊记录面板在自动 AC 检测时重复堆叠**：打开胶囊的「本题记录」面板后，如果自动 AC 检测写入 history，面板里的题目标题、`平台 · 题号` 以及记录行会一份份叠加上去（例如同一行 `B. Secret String Patterns` / `Codeforces · 2280B` 反复出现）。原因在 [content.js](../content.js) 的 `renderRecords()`：它每次调用都向 `#recordsHead` 和 `#recordsList` 追加节点，只有 `toggleRecords()` 在打开时清空一次；而 `content.js` 的 `storage.onChanged` 在 `panelOpen` 为真时，每次 `history` 变化都会再次调用 `renderRecords(state)`。面板里的重复是无清空重绘造成的显示问题，不是 history 里真的多出了重复记录。下个版本修复时可在 `renderRecords()` 开头清空两个容器（或改为替换子节点），并补一条面板打开时 history 更新不重复的回归测试。

## 待开发（已记录，暂缓）

- **GitHub 仓库同步**：用仓库代替单个 Gist 文件，绕开 Gist 单文件 1MB 的 API 上限。等 [统计与 PB 设计](superpowers/specs/2026-12-14-stats-and-pb-design.md) 落地后再做。
- **云端存储方式可选**：设置页提供「Gist / 仓库」等通道选项，与上一条一起做。

## 截图

- [screenshot-popup.png](screenshot-popup.png)：当前题目页，396×520；根 README 已改用 `store/assets` 的商店展示图。
- [screenshot-pill.png](screenshot-pill.png)：页面胶囊；根 README 已改用商店展示图。

截图由 headless Chrome 打开 `tests/preview.html` 与 `tests/preview-pill.html` 生成；弹窗图使用 `tests/preview.html?view=now&doc=1`。截图不参与扩展打包。