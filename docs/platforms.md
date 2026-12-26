# 平台支持清单

本文件记录 OJ Timer 当前支持的平台、题目入口、题目身份、账号要求与 AC 检测方式。平台开关、账号输入与自动计时选项都在扩展的设置页；实现位置和新增平台时需要同步的入口见 [架构与脚本加载约定](architecture.md) 与根目录 [AGENTS.md](../AGENTS.md)。

## 一览

| 平台 | 题目入口 | 题目 key | 自动 AC 检测 | 账号 / 登录 |
| --- | --- | --- | --- | --- |
| Codeforces | `/contest/<id>/problem/<index>`、`/problemset/problem/<id>/<index>`、`/gym/<id>/problem/<index>` | `cf:<比赛号><题号>`（题号大写） | 支持 | 需填写 Codeforces 用户名 |
| AtCoder | `/contests/<contest>/tasks/<task>` | `atc:<task>`（小写） | 支持 | 页面内登录态，或填写 AtCoder 用户名 |
| 洛谷 | `/problem/<pid>` | `lg:<pid>`；远程 CF / AtCoder 题使用源站 key | 不支持，手动标记 AC | 无需账号 |
| LeetCode | `leetcode.com` / `leetcode.cn` 的 `/problems/<slug>/` | `lc:<slug>` | 支持 | 用户名可查公开 AC；否则需登录 |
| 牛客 | 练习 `/acm/problem/<id>`；竞赛 `/acm/contest/<contest>/<letter>` | `nc:<id>` 或 `nc:<contest>:<INDEX>` | 支持 | 练习填数字 UID；竞赛需登录并加入比赛 |
| AcWing | `/problem/content/<id>/` 与活动页对应地址 | `aw:<id>` | 支持（页面状态变化） | 需先在浏览器登录 |
| Virtual Judge | `/problem/<源站>-<题号>` | 可反推源站时复用源站 key；否则 `<源站前缀>:<题号>` | 不支持，手动标记 AC | 无需账号 |

题目的 `platform` 与 `key` 由 `common.js` 的 `parseProblem` 生成；`key` 是计时器、历史记录和别名映射的稳定身份。改变平台映射时，已有 key 必须保持可迁移，不能静默丢记录。

## Codeforces

- **题目形态**：比赛、题库与 Gym 的题目页；标题以题号开头（如 `A. Title`），归一化会补齐或修正题号前缀。
- **自动检测**：填写用户名后，后台请求官方 `user.status` 接口的最新 40 条提交，匹配题目、`OK` 且提交时间不早于计时开始时间；取最新一条作为 AC 时间。
- **同题别名**：同一场比赛（`startTimeSeconds` 相同且都已结束）的 Div.1 / Div.2 同名题按归一化题名配对；题名比较忽略大小写、空白、标点和开头题号前缀。canonical key 取比赛号较小的一场，轮询 AC 时同时匹配别名表。
- **标题**：`normalizeProblemTitle` 会去掉重复的题号前缀后重排为 `<题号>. <题名>`，历史记录与当前题在后台唤醒时一并对齐。

## AtCoder

- **题目形态**：`/contests/<contest>/tasks/<task>`；题号统一转小写，`key` 与 `pid` 都用小写 task，`contestId` 保留比赛路径。
- **自动检测**：优先由当前 AtCoder 标签页（content script）同源读取登录后的「我的提交」页，按本题与 AC 状态匹配；未登录时会提示先登录。无法使用页面中继时，若填写了 AtCoder 用户名，则回退 kenkoooo / AtCoder Problems 提交接口。
- **收尾时间**：页面中继与 kenkoooo 都按提交时间作为 AC 时间；没有可用提交时间时使用检测时刻。

## 洛谷

- **题目形态**：普通题目 `/problem/<pid>` 使用 `lg:<pid>`；远程题 `/problem/CF1000A`、`/problem/AT_abc123_a` 会反推为 Codeforces / AtCoder 的题目身份并复用源站 key，与源站页面共用计时器。
- **旧记录迁移**：旧版本写下的 `lg:CF...`、`lg:AT_...` 由 `background-alias.js` 的静态别名在后台唤醒时迁移到源站 key。
- **自动检测**：洛谷风控会拦截检测请求，平台被标记为 `autoCheck: false`，只能用「完成」手动标记 AC。
- **标题**：洛谷远程题页的标题可带 `CF1000A `、`AT_abc123_a ` 之类的前缀；归一化会剥离前缀，镜像页标题不会覆盖源站 canonical 标题。

## LeetCode

- **题目形态**：`leetcode.com` 与 `leetcode.cn` 的 `/problems/<slug>/` 共用 `lc:<slug>` 身份；URL 保留实际域名。
- **自动检测**：`.com` 且填写用户名时查询公开的 `recentAcSubmissionList`；否则使用登录 Cookie 查询 `submissionList`。`.cn` 始终使用登录态查询。
- **匹配规则**：接受状态为 Accepted 且提交时间不早于计时开始时间；列表项没有 `titleSlug` 时直接按状态匹配，避免查询该字段导致 400。

## 牛客

- **题目形态**：练习题为 `/acm/problem/<id>`，竞赛题为 `/acm/contest/<contest>/<letter>`（也接受 `/acm/contest/<contest>/problem/<letter>`）；竞赛题号转大写。
- **自动检测**：练习需要填写个人主页里的数字 UID，读取练习提交列表；竞赛需要先在浏览器登录并加入比赛，后台读取竞赛提交状态接口。两者都要求提交时间不早于计时开始时间。
- **账号提示**：UID 必须是纯数字；未填写竞赛所需登录态或接口不可用时会给出对应错误提示。

## AcWing

- **题目形态**：`/problem/content/<id>/`、`/problem/content/description/<id>/` 与 `/activity/content/problem/content/<id>/`；身份为 `aw:<id>`。
- **自动检测**：AcWing 没有带时间戳的公开提交接口，后台改写为读取题目页或题库搜索页的「已通过 / 尝试过」状态；优先通过当前标签页同源代取，以携带登录 Cookie。
- **基线机制**：开始计时后建立「未通过」基线，只把之后发生的未通过 → 已通过变化记为 AC，AC 时间取检测时刻；因此必须先在浏览器登录，且题目需在公开题库中可检索。

## Virtual Judge 与跨站共用

- **能反推源站的题**：vjudge 题号 slug（如 `CodeForces-1000A`、`AtCoder-abc123_a`、`Luogu-P1001`、`NowCoder-12345`、`AcWing-1`）直接复用源站平台与 key，vjudge 页与源站页共用同一份计时器；旧版本留下的重复计时器由 `aliasReconcile` 合并。
- **暂未独立支持的源站**：HDU、POJ、ZOJ、SPOJ、CodeChef 等目前挂在 `vjudge` 平台下，key 仍保留源站前缀（如 `hdu:1000`、`poj:1000`）。以后拆成独立平台时保持 key 不变，迁移的是 `platform` 字段，不是记录身份。
- **自动检测**：vjudge 页面靠 JS 渲染，源站 AC 也不在 vjudge 侧体现，因此 `vjudge` 平台只支持手动「完成」；从 vjudge 反推到源站的题目使用源站平台的检测方式。
- **镜像页限制**：镜像页（vjudge、洛谷远程题）的题名只做展示归一化，不覆盖计时器已有标题；编辑弹窗里的展示覆盖（`displayPlatform` / `displayPid` / `titleEdited`）也不会被后台对齐逻辑改写。
- **尚未支持**：vjudge 虚拟赛页 `/contest/<id>#problem/<letter>` 的地址不含题号，需要读取页面数据，暂不支持；题名被翻译或完全改写时仍不会自动合并。

## 新增或调整平台时

先读 [架构与脚本加载约定](architecture.md) 和 [AGENTS.md](../AGENTS.md) 的平台同步清单，至少同步以下位置：

- `common.js`：`PLATFORMS`、`DEFAULT_SETTINGS`、`platformFromUrl`、`parseProblem`（及必要的别名/标题归一化）；
- `polling.js`：新的 AC 检测适配器；`content.js`：题目识别、标题选择器与允许的同源中继；
- `common-icons.js`、`_locales/{en,zh_CN}/messages.json`、`manifest.json` 的 host permissions；
- 商店文案与权限表、`docs/privacy.html`、`scripts/package.py` 白名单、`tests/run-tests.js` 的解析/检测/界面测试；
- 本文件和其他开发文档。
