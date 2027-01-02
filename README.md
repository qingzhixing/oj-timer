<p align="center">
  <img src="icons/icon128.png" width="76" alt="OJ Timer 图标">
</p>

<h1 align="center">OJ Timer</h1>

<p align="center">
  <strong>算法竞赛刷题计时器</strong><br>
  打开题目页手动开始计时 · 检测 Accepted 自动停止 · 记录每题用时
</p>

<p align="center">
  简体中文 · <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/qingzhixing/oj-timer/actions/workflows/ci.yml">
    <img alt="CI" src="https://github.com/qingzhixing/oj-timer/actions/workflows/ci.yml/badge.svg?branch=main">
  </a>
  <a href="https://github.com/qingzhixing/oj-timer/releases/latest">
    <img alt="Release" src="https://img.shields.io/github/v/release/qingzhixing/oj-timer?display_name=tag&sort=semver&style=flat-square&color=8a5cc4">
  </a>
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-8a5cc4?style=flat-square">
  <img alt="Chrome 102+" src="https://img.shields.io/badge/Chrome-102%2B-4285F4?style=flat-square">
  <img alt="Firefox 140+" src="https://img.shields.io/badge/Firefox-140%2B-FF7139?style=flat-square">
</p>

<p align="center">
  <a href="store/assets/screenshot-1-now-1280x800.png"><img src="store/assets/screenshot-1-now-1280x800.png" width="820" alt="OJ Timer 当前题目：打开题目，一键开始计时"></a>
</p>
<p align="center">
  <a href="store/assets/screenshot-2-stats-1280x800.png"><img src="store/assets/screenshot-2-stats-1280x800.png" width="404" alt="记录页统计视图：AC 数、每日节奏与平台分布"></a>
  <a href="store/assets/screenshot-3-sync-1280x800.png"><img src="store/assets/screenshot-3-sync-1280x800.png" width="404" alt="设置标签：跨设备同步与导出分析数据"></a>
</p>
<p align="center"><sub>商店展示图：当前题目、记录页统计与跨设备同步。点击图片可查看原图。</sub></p>

OJ Timer 是一个跨浏览器扩展（Chrome / Edge / Firefox），为 **Codeforces**、**AtCoder**、**洛谷**、**LeetCode**、**牛客**、**AcWing** 和 **Virtual Judge** 的题目页提供计时：默认进入题目后手动开始，多数平台检测到 AC 后自动停止并记录用时（洛谷与 vjudge 改为手动标记 AC）。刷新、切标签页或暂时离开题目页都不会丢时间；同一道题在 vjudge 与源站之间共用同一份计时。

版本更新见 [GitHub Releases](https://github.com/qingzhixing/oj-timer/releases) 与 [CHANGELOG.md](CHANGELOG.md)。界面默认跟随浏览器语言（内置简体中文与英文，其他语言回退英文），也可在设置页手动切换语言，选项以母语名称显示。

## 功能

- **按需开启**：首次安装默认关闭全部 OJ；到「设置 → OJ 入口」打开需要的平台后，记录、统计和自动计时才会启用。
- **自动计时**：进入题目页后点「开始」计时；想进页即计时，可在设置里按 OJ 打开「进入题目页时自动开始」。刷新、切标签页、休眠都不丢时间。
- **跨站共用计时器**：同一道题在 vjudge、洛谷远程题页与源站之间共用一份计时（vjudge 地址会反推源站题号，洛谷已导入的 CF/AT 远程题直接挂到源站，旧记录自动迁移）；Codeforces 同一场比赛的 Div.1 / Div.2 同题按归一化题名（忽略大小写、空白、标点与题号前缀）合并成一条记录。
- **AC 自动检测**：自动查询提交结果，命中后停止计时、写入记录并发送浏览器通知。
- **当前题目**：大号计时卡显示题目、平台与用时；可暂停、继续、检测、完成、重置或清空。
- **记录与统计**：记录页默认显示正在解题与最近 AC，可编辑用时、题目名称/题号/网站与 clist 评分（勾选「同步修改计时器绑定的题目」会改绑到新题目并迁移历史），也可删除记录；在记录页切到「统计」后，按平台或全部查看 AC 数、用时、每日节奏、平台分布与最近 AC；计时数据（计时器 + AC 记录）与设置可分别导入导出。
- **页面胶囊**：在题目页右下角提供同一套快捷操作，不用打开弹窗；可在设置里关闭显示。
- **跨浏览器**：同一套源码支持 Chrome / Edge 102+ 与 Firefox 140+。
- **手动检查更新**：设置 → 项目信息 → 检查更新，查询 GitHub 最新正式版；发现新版本时提供 Releases 入口，不自动下载或安装。
- **跨设备同步（可选）**：设置 → 跨设备同步，云端存储可选 Gist（默认，单文件）或 GitHub 仓库（公开或私有均可，公开会暴露同步内容）；用 GitHub Token 把 AC 记录、进行中的计时器、设置与已缓存的 clist 难度评分写入所选存储；Gist 云端只保留最近 3000 条 AC，GitHub 仓库云端保留完整历史、本机按存储配额截断；默认手动同步，也可按 5/15/30/60 分钟间隔自动同步；设置按最近修改时间合并，计时器到另一台设备会以暂停状态恢复。Token 只保存在本机。
- **clist 难度标注（可选）**：设置 → clist 难度，粘贴 clist 凭据（用户名:API Key）并启用后，在当前题与最近记录中显示难度评分，评分数字为白色、向下的硬阴影使用档位色，标题保持原样；默认关闭，保存凭据后输入框会锁定，需先点「清除凭据」再更换，凭据只保存在本机、不进入备份、同步、诊断或分析数据导出；难度缓存会随你主动的跨设备同步写入（Gist 或 GitHub 仓库，不含凭据）；难度来自 clist.by，可能滞后或未收录。
- **导出分析数据**：设置 → 导出分析数据可按 7 天、14 天、30 天、60 天、90 天、半年、1 年或全部范围（默认 7 天）下载或复制 JSON，内容包含所选范围的统计、预计算分析与逐条 AC 记录（含已缓存难度评分），不含提示词、设置、账号或凭据，由你自行交给 AI 分析。
- **反馈与诊断**：设置页可导出诊断信息（版本、平台开关、计时状态和错误摘要，不含账号、Token、Gist/仓库地址、题目或链接），也可直接打开 GitHub Issue 模板；诊断文件只下载到本机，不会自动上传。

## 界面

界面参考 Minecraft 模组 **Applied Energistics 2** 的 ME 终端：浅灰蓝面板、深灰紫硬边和立体倒角，不使用圆角或模糊阴影。

弹窗分为三个标签：

- **当前**：最近一道题的计时卡，包含题目信息、用时和五个操作按钮。
- **记录**：默认显示正在解题与最近 AC，列出最近 3000 条 AC 记录；页头右侧可切到「统计」，按平台或全部查看 AC 数、用时、每日节奏、平台分布与最近 AC。
- **设置**：OJ 入口、平台账号、切后台自动暂停、AC 通知、胶囊显示、记录管理、计时与记录、设置备份、跨设备同步、clist 难度、导出分析数据、反馈与诊断、项目信息。

题目页右下角还会显示悬浮胶囊，提供暂停/继续、检测、完成、重置、清空五个快捷按钮；不想看时可在设置里关闭，计时与记录不受影响。

## 支持平台


| 平台                                 | 题目页                                                   | 账号                               |
| -------------------------------------- | ---------------------------------------------------------- | ------------------------------------ |
| [Codeforces](https://codeforces.com) | /contest/1900/problem/A、/problemset/problem/1900/A、gym | 填 Codeforces 用户名               |
| [AtCoder](https://atcoder.jp)        | /contests/abc350/tasks/abc350_c                          | 填 AtCoder 用户名                  |
| [洛谷](https://www.luogu.com.cn)     | /problem/P1001                                           | 无需 UID；用「完成」手动标记 AC    |
| [LeetCode](https://leetcode.com)     | /problems/two-sum/（.com 与 .cn）                        | .com 可填用户名；.cn 或留空需登录  |
| [牛客](https://ac.nowcoder.com)      | 练习 /acm/problem/21303；竞赛 /acm/contest/142560/A      | 练习填数字 UID；竞赛需登录并已参赛 |
| [AcWing](https://www.acwing.com)     | /problem/content/1/                                      | 需浏览器已登录                     |
| [Virtual Judge](https://vjudge.net)  | /problem/CodeForces-1000A、/problem/HDU-1000             | 无需账号；用「完成」手动标记 AC    |

账号只用于读取对应平台的提交记录。未填写账号时仍可手动计时、暂停、完成和编辑用时/题目信息，只是不能自动检测 AC。

各平台的题目入口、题目身份、账号要求、自动检测方式与跨站别名规则见 [平台支持清单](docs/platforms.md)。

## 安装

目前尚未上架 Chrome Web Store；Firefox 可从 [AMO](https://addons.mozilla.org/firefox/addon/oj-timer/) 安装（AMO 页面显示当前已上架版本）。也可以从 [Releases](https://github.com/qingzhixing/oj-timer/releases/latest) 下载：Chrome / Edge 用 `zip` 解压加载；Firefox 的 Release 里提供 AMO 已签名的 `xpi`（打开即可安装），或解压未签名 `zip` 在 `about:debugging` 临时载入。

### Chrome / Edge

1. 下载 oj-timer-&lt;version&gt;-chrome.zip 并解压到固定目录。
2. 打开 chrome://extensions（Edge 为 edge://extensions），开启「开发者模式」。
3. 点「加载已解压的扩展程序」，选择包含 manifest.json 的那一层目录。调试未发布的改动时，先运行 `python scripts/package.py`，再解压并加载生成的 Chrome 包（包内清单已移除 Firefox 专用字段）；直接加载仓库根目录时，Chrome 会报 `'background.scripts' requires manifest version of 2 or lower.`（当前版本仍可加载，但会出现校验错误）。

### Firefox

1. 可直接在 [Firefox 附加组件页面](https://addons.mozilla.org/firefox/addon/oj-timer/) 安装最新版；也可以从 Releases 下载该版本的 `oj-timer-<version>-firefox.xpi`，用 Firefox 打开并按提示安装；已由 Mozilla AMO 签名的包重启浏览器后仍然存在。未签名 `oj-timer-<version>-firefox.zip` 可解压后在 `about:debugging` 临时载入（见下）。
2. 首次安装时 Firefox 会列出扩展会访问的数据（受支持题目页与对应 OJ 的提交记录），接受后才启用完整功能。
3. 调试未发布的改动时，打开 about:debugging#/runtime/this-firefox，点「临时载入附加组件」；建议先运行 `python scripts/package.py`，再解压并加载生成的 Firefox 包里的 `manifest.json`（已移除 Chrome 专用字段）。也可直接选择仓库根目录的 `manifest.json`（根清单不含 Firefox 不支持的 `version_name`）；临时载入在重启 Firefox 后会消失。

## 快速开始

1. 点击工具栏的 OJ Timer 图标，打开弹窗。
2. 切到「设置」，在「平台账号」中选择 OJ 并填写账号；没有平台时先到「设置 → OJ 入口」开启。
3. 打开支持的题目页，看到右下角胶囊即开始计时。

## 使用

- **当前题目**：保留最近打开的题目页，切到提交、评测或资料页时不会消失；只有打开另一道支持的题目才替换。
- **重置与重做**：重置会把用时清零为 00:00 并保持暂停；完成态的「重做」会回到未创建状态，同时保留最近 AC 记录，再由「开始」创建新计时。
- **记录页**：显示「正在解题」与「最近 AC」；卡片上可直接执行五个操作，重置、标记 AC 和取消计时会先弹出确认；支持修改用时、删除单条记录，同题多次 AC 时最快的一条用绿色标出。
- **记录页统计**：在记录页右上方切到「统计」，按平台或全部汇总 AC 次数、总用时与平均用时，柱状图看每天节奏，另有平台分布与最近 AC；时间范围可选 24 小时到全部；切回「明细」可继续查看正在解题与最近 AC，统计筛选只在统计模式出现。
- **设置页**：控制 OJ 入口、切后台自动暂停、AC 通知、胶囊显示与记录管理；计时数据与设置都可分别下载、复制或导入，复制会直接写入剪贴板，导入支持拖入 JSON 文件或粘贴内容；还可用 Gist 或 GitHub 仓库手动或按间隔自动同步（默认关闭，存储方式可在设置页切换），并在「clist 难度」中启用难度标注、管理凭据与缓存（保存后凭据框锁定，清除凭据后可重新设置）；「导出分析数据」可按所选时间范围下载或复制统计、预计算分析与记录；底部显示版本、GitHub 仓库入口和「检查更新」按钮。
- **备份与迁移**：「计时数据」把未完成的计时和最近 3000 条 AC 记录合在一起，不含设置；「设置备份」只包含账号、平台开关、平台顺序和计时选项。两组数据都可以下载 JSON，或用「复制」直接写入剪贴板再粘贴导入；导入时也可把 JSON 文件拖进弹窗。计时数据按题目和开始时间合并，开始时间相同保留本地，不同则作为新的计时导入，运行中的计时会转为暂停；设置会覆盖当前设置，不影响计时和 AC 记录。旧版仅含 AC 记录的 JSON 也能导入。「导出分析数据」独立生成分析用 JSON（含统计、预计算分析与逐条记录），不改变备份与导入流程。本机记录达到或接近 3000 条时，设置页会提示还能保留多少、超出的旧记录不会进入 Gist 同步与备份，并提供「归档旧记录」把这些记录单独导出；使用 GitHub 仓库同步时，超出部分仍保存在本机并上传云端，提示改为备份上限。
- **跨设备同步**：在设置页选择云端存储方式（Gist 或 GitHub 仓库）并填写 GitHub Token（Gist：细粒度 Gists 写权限或 classic `gist` scope；仓库：对目标仓库的 Contents 读写权限，classic `repo` scope 亦可），Gist 留空会创建 secret gist；仓库填写 `owner/repo`（公开或私有均可），不会自动创建仓库。之后两台设备都点「同步」即可合并记录。只同步 AC 记录、进行中的计时器、设置（账号、平台开关与顺序、计时选项）与 clist 难度缓存（题目 URL、评分、状态与抓取时间，不含凭据或运行态）；设置按最近修改时间合并，较新的一方覆盖较旧的一方；远端计时器会以暂停状态恢复，本机正在计时或已完成的同题计时不会被覆盖。Gist 与备份保留最近 3000 条 AC；仓库同步在云端保留完整历史，本机按存储配额截断，上传不会因本机截断而删掉云端旧记录。已连接且本机有 Token 时输入框会锁定，换 Token 需先「断开」；设置页可选择 5/15/30/60 分钟自动同步，默认关闭；只有当前存储方式已连接且本机有 Token 时生效，手动同步会重新计时。Token 不写入备份、Gist 或仓库同步文件。Gist 与仓库都支持公开或私有，公开存储会暴露同步内容，界面只提示风险、不拦截。
- **clist 难度标注**：在设置页粘贴 clist 凭据（用户名:API Key）并启用后，扩展只把题目地址对应的查询正则（含必要的等价 URL 形式）与鉴权头发给 clist.by，为当前题、进行中的计时器和最近 40 条记录显示难度评分；结果缓存在本机，未收录的题 7 天后会重查；遇到限流或错误会暂停并显示状态。难度缓存会随你主动的跨设备同步合并（Gist 或 GitHub 仓库；同一题取较新抓取时间，最多 5000 条），凭据与运行态不会写入。默认关闭；保存凭据后输入框会锁定，清除凭据后才能重新设置；关闭开关或清除凭据后不再发起新请求。
- **页面胶囊**：五个按钮固定展示，不可用时保持禁用态；设置页可关闭显示，重新打开立即恢复。

## 实现思路

题目页脚本识别当前题目并显示胶囊，后台脚本维护计时状态与 AC 检测，弹窗负责展示和操作。计时与历史保存在浏览器本地存储中。

## 隐私与权限

OJ Timer 不运营自己的后端，也不收集遥测数据。设置、计时器和历史默认只保存在本机浏览器存储中；诊断信息只在点击「导出诊断信息」时生成并下载到本机，不会自动上传；只有你在设置页手动点「同步」或开启自动同步后，AC 记录、进行中的计时器、设置与 clist 难度缓存条目（题目 URL、评分、状态、抓取时间）才会写入你指定的 Gist 或 GitHub 仓库（公开或私有均可，公开会暴露同步内容）；计时器会以暂停状态恢复。GitHub Token、Gist/仓库地址与同步状态只保存在本机，不写入备份或同步文件。可选的 clist 用户名与 API Key 只保存在本机（明文），不进入备份、同步、诊断或分析数据导出；难度缓存最多 5000 条，会随你主动的跨设备同步写入 Gist 或 GitHub 仓库，并可在设置页清除。点击「导出分析数据」时，扩展会在本机生成包含所选范围统计、预计算分析、逐条 AC 记录与已缓存难度评分的 JSON，由你自行保存或交给 AI，不会自动上传。只有你启用 clist 难度并填写凭据后，扩展才会把当前和最近记录的题目地址对应的查询正则（含必要的等价 URL 形式）与鉴权头发给 clist.by 查询难度，不发送题目标题、计时数据或历史用时。

扩展只申请本地存储、后台定时、通知、剪贴板写入和题目站点访问权限；剪贴板只在你点击「复制」导出时写入。只有你主动把备份内容粘贴到导入框时，扩展才会读取这次粘贴的文本。查询提交记录时会使用浏览器里对应平台的登录状态，只发送给该平台（AtCoder 使用其公开的 kenkoooo.com API；洛谷不再查询提交记录）。手动或自动同步时会访问 `api.github.com`，只使用你填写的 Token，把 AC 记录、进行中的计时器、设置与 clist 难度缓存写入你指定的 Gist 或 GitHub 仓库（公开或私有均可）；未手动同步且未开启自动同步时不会访问 GitHub API。只有你启用 clist 难度并填写凭据后，扩展才会访问 `clist.by` 查询题目难度；关闭开关、清除凭据或认证失败后不再发起新请求。

完整的数据说明见 [隐私政策](https://qingzhixing.github.io/oj-timer/privacy.html)。

## 已知限制

- AtCoder 的 AC 记录可能有十几秒延迟。
- 洛谷已关闭自动检测和提交轮询；做完题后点胶囊里的「完成」手动标记 AC。
- 跨设备同步默认手动：两台设备都要点「同步」才会合并；可在设置页开启 5/15/30/60 分钟自动同步，自动同步也会推送并拉取。首次连接或更换 Token 后仍需手动同步一次。进行中的计时器会在另一台设备上以暂停状态出现，不会自动继续计时。Gist 与 GitHub 仓库（公开或私有均可）都可用；Gist 与备份只保留最近 3000 条 AC，仓库模式云端保留完整历史、本机按存储配额截断；公开存储会暴露同步内容，设置页只提示风险、不拦截。
- LeetCode .cn 和 AcWing 需要浏览器已登录。
- AcWing 只识别开始计时后「未通过 → 已通过」的变化。
- 数据默认只保存在本机；换电脑前可分别导出计时数据和设置备份，或手动同步 AC 记录、进行中的计时器、设置与 clist 难度缓存。
- clist 难度来自第三方 clist.by，评分可能滞后或未收录；需要自行申请 clist API Key 并遵守其服务条款。

## 开发

环境：Node.js 22+、Python 3.12+。项目没有 npm install，也没有构建步骤。

    for f in common*.js polling.js background*.js content*.js popup*.js; do node --check "$f" || exit 1; done
    node tests/run-tests.js
    python scripts/package.py

界面预览运行 `python scripts/preview_server.py` 后访问 tests/preview.html 和 tests/preview-pill.html（不能直接双击 `file://`，浏览器会阻止页面读取同目录文件）；各状态与回归测试参数见文件内的说明。

版本号、预发布和发布规则见 [docs/versioning.md](docs/versioning.md)。

运行期脚本的拆分结构、加载顺序与所有必须同步的入口见 [docs/architecture.md](docs/architecture.md)。

## 贡献

欢迎 Issue 和 Pull Request。报 Bug 时请附浏览器版本、扩展版本、题目 URL 与复现步骤；改代码前建议先开 Issue 说明问题。更多开发细节与提交前验证命令见 [CONTRIBUTING.md](CONTRIBUTING.md)；正式版变化见 [CHANGELOG.md](CHANGELOG.md)。

## 致谢

- [MiSans](https://hyperos.mi.com/font/zh/) 与 [OPPO Sans](https://www.coloros.com/article/A00000074/) — 界面字体
- [pixelarticons](https://github.com/halfmage/pixelarticons) — 像素图标（MIT）
- [kenkoooo / AtCoderProblems](https://github.com/kenkoooo/AtCoderProblems) — AtCoder 社区提交 API
- [Applied Energistics 2](https://github.com/AppliedEnergistics/Applied-Energistics-2) — UI 风格来源；非官方，仅风格致敬
- **DeepSeek Harness** — 项目的架构设计、代码实现、测试、文档与发布流程

## 许可证

本项目采用 [MIT License](LICENSE) 开源。

第三方字体与图标的授权见 [LICENSES/](LICENSES/)。
