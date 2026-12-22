# 路线图与待考虑项

本文件记录已确认要做但尚未开工、或有意暂缓的条目。当前版本线与商店状态见 [status.md](status.md)，发布流程见 [versioning.md](versioning.md)。

## vjudge 与跨站共用计时器（1.13.0 起）

- vjudge 题目按地址 slug 反推源站：Codeforces / Gym、AtCoder、洛谷、牛客、AcWing 直接复用源站 key，与源站页面共用同一份计时。
- HDU、POJ、ZOJ、SPOJ、CodeChef 等尚未正式支持的源站先挂在 `vjudge` 平台下，key 仍保留源站前缀（如 `hdu:1000`），平台元数据里显示为 Virtual Judge。
- **待考虑**：正式支持这些源站后，把它们从 vjudge 平台移出、改为独立平台；迁移时保持既有 key 不变（记录与统计无需重建），改为在原站页面正常显示，同时在 vjudge 页面加一个「来源：vjudge」的标记，vjudge 页与源站页继续共用同一份计时。移动动作等源站适配真正实现后再决定。
- vjudge 虚拟赛页 `/contest/<id>#problem/<letter>` 的地址不含题号，需要读取页面数据才能定位题目，暂不支持。
- Codeforces 跨赛同题别名目前只覆盖「同 `startTimeSeconds` + 题名完全相等」的 Div.1 / Div.2 组合；AtCoder 等其它平台的跨站同题、以及题名翻译或改写造成的差异尚未处理。

## 其它待办

- 支持平台清单文档：记录各平台题目页形态、AC 检测方式与账号要求。
- README 的许可证段落之外，补 CONTRIBUTING 与 CHANGELOG。
- 分析数据的提问模板。
- 测试重构：把 `tests/run-tests.js` 拆分成多个文件，并补 Playwright 冒烟测试。
