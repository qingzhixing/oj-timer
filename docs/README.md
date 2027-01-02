# 文档索引

本目录存放开发文档、界面截图和“尝试过但失败”的记录。根目录 [README](../README.md) 只保留用户向说明；[CONTRIBUTING](../CONTRIBUTING.md) 记录开发与贡献流程，[CHANGELOG](../CHANGELOG.md) 只记正式版变化。

## 发布

- [正式版发布时更新 version.json](release-version-json.md)：检查更新的数据源；正式版标签前必须同步。
- [边界界面截图](edge-previews.md)：发布前用无头 Chrome/Edge 生成并校验 >3000 条记录、配额、同步状态与统计等边界界面，输出到 `dist/edge-previews/`。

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
| [GitHub 仓库同步](attempts/repo-sync.md) | 云端存储可选 Gist 或 GitHub 仓库（公开/私有均可，只提示风险）；仓库文件承载完整历史，Gist 与备份仍 3000 条；空仓库首个提交走 Contents API PUT，已有分支走 Git Data API。 |

## 开发规范

- [语义化版本管理](versioning.md)：MAJOR/MINOR/PATCH 的判断、预发布与正式版、版本面清单、发布检查表。改版本号或打标签前先读。
- [架构与脚本加载约定](architecture.md)：无构建步骤的经典脚本结构、加载顺序与所有必须同步的入口。
- [平台支持清单](platforms.md)：各平台题目入口、题目身份、账号要求、AC 检测方式与新增平台同步清单。
- 国际化：运行期文案统一走 `common-i18n.js` 的 `OJ.i18n`（中文原文作键，英文词典在 `common-i18n.js`），清单名称/描述走 `_locales`；英文商店文案与素材见 `store/listing-en.md` 与 `store/assets/en/`，英文说明见 [README.en.md](../README.en.md)。

## 待开发（已记录，暂缓）

- 暂无；GitHub 仓库同步与云端存储方式已于 2027-01-02 实现（未发布，待下个 MINOR），见 [repo-sync.md](attempts/repo-sync.md)。

## 截图

- [screenshot-popup.png](screenshot-popup.png)：当前题目页，396×520；根 README 已改用 `store/assets` 的商店展示图。
- [screenshot-pill.png](screenshot-pill.png)：页面胶囊；根 README 已改用商店展示图。

截图由 headless Chrome 打开 `tests/preview.html` 与 `tests/preview-pill.html` 生成；弹窗图使用 `tests/preview.html?view=now&doc=1`。截图不参与扩展打包。

发布前边界界面截图由 `python scripts/edge_previews.py` 生成到 `dist/edge-previews/`（含 `index.html` 与 `report.json`），覆盖 >3000 条记录、配额耗尽、同步失败/未连接/缺 Token 与单平台统计，详见 [edge-previews.md](edge-previews.md)。