# 路线图与待考虑项

本文件记录已确认要做但尚未开工、或有意暂缓的条目。当前版本线与商店状态见 [status.md](status.md)，发布流程见 [versioning.md](versioning.md)。

## vjudge 与跨站共用计时器（1.13.0 起）

- vjudge 题目按地址 slug 反推源站：Codeforces / Gym、AtCoder、洛谷、牛客、AcWing 直接复用源站 key，与源站页面共用同一份计时。
- HDU、POJ、ZOJ、SPOJ、CodeChef 等尚未正式支持的源站先挂在 `vjudge` 平台下，key 仍保留源站前缀（如 `hdu:1000`），平台元数据里显示为 Virtual Judge。
- **待考虑**：正式支持这些源站后，把它们从 vjudge 平台移出、改为独立平台；迁移时保持既有 key 不变（记录与统计无需重建），改为在原站页面正常显示，同时在 vjudge 页面加一个「来源：vjudge」的标记，vjudge 页与源站页继续共用同一份计时。移动动作等源站适配真正实现后再决定。
- vjudge 虚拟赛页 `/contest/<id>#problem/<letter>` 的地址不含题号，需要读取页面数据才能定位题目，暂不支持。
- 跨站/跨赛别名（下一个 MINOR 1.15.0 起）：vjudge 与洛谷远程题地址（`CF...` / `AT_...`）反推源站 key 共用计时，旧 `lg:` 记录在后台唤醒时静态迁移到源站 key；AtCoder 题号统一小写；Codeforces 同一场比赛的 Div.1 / Div.2 同题按归一化题名配对（忽略大小写、空白、标点与题号前缀），题名翻译或完全改写仍不合并。
- 标题统一：vjudge 的「题名 - <源站> <题号> - Virtual Judge」由 `normalizeProblemTitle` 剥成源站样式（Codeforces 补 `C. ` 前缀），历史记录与当前题在启动时一并校正。
- 旧版本留下的重复计时器：后台每次唤醒先 `aliasReconcile`，按「平台 + 题号」合并同题计时器（保留用时最长的一条）、迁移别名 key 并修正标题；查计时器时按别名与题目身份兜底，删除时连同同题的旧 key 一起清掉。
- 别名题目的 AC 检测：轮询把 canonical key 与别名表里的等价 key 一起匹配，提交挂在任一比赛题号下都记到 canonical 计时器；计时器与当前题的题号、标题按 canonical key 对齐（如 2302A 对应「A. Ooowl」，不会被 2304D 覆盖成「D. Ooowl」）。

## 其它待办

- 支持平台清单文档：记录各平台题目页形态、AC 检测方式与账号要求。
- README 的许可证段落之外，补 CONTRIBUTING 与 CHANGELOG。
- 分析数据的提问模板。
- 超过 3000 条记录后的 Git 仓库同步：用仓库文件承载完整的 AC 记录，取消条数上限（当前 Gist 同步只保留最近 3000 条）。先记录需求，暂不实现。
- 测试重构：把 `tests/run-tests.js` 拆分成多个文件，并补 Playwright 冒烟测试。
