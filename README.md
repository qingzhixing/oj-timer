<p align="center">
  <img src="icons/icon128.png" width="76" alt="OJ Timer 图标">
</p>

<h1 align="center">OJ Timer</h1>

<p align="center">
  <strong>算法竞赛刷题计时器</strong><br>
  打开题目页自动计时 · 检测 Accepted 自动收尾 · 数据只留在本机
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
  <img alt="Firefox 115+" src="https://img.shields.io/badge/Firefox-115%2B-FF7139?style=flat-square">
  <img alt="Zero dependencies" src="https://img.shields.io/badge/dependencies-0-8a5cc4?style=flat-square">
</p>

<p align="center">
  <a href="docs/screenshot-popup.png"><img src="docs/screenshot-popup.png" width="360" alt="OJ Timer 当前题目页"></a>
   
  <a href="docs/screenshot-pill.png"><img src="docs/screenshot-pill.png" width="332" alt="页面右下角的悬浮胶囊"></a>
</p>
<p align="center"><sub>当前题目页与题目页右下角的悬浮胶囊；胶囊提供暂停/继续、检测、完成、重置与清空五个图标按钮，危险操作先在胶囊上方展开确认条。点击图片可查看原图。</sub></p>

> **项目说明**：本项目由 **DeepSeek Harness** 完成，包括架构设计、代码实现、测试、文档与发布流程。
>
> **UI 风格来源**：界面刻意模仿 Minecraft 模组 **Applied Energistics 2（AE2）** 的 ME 终端——浅灰蓝面板、深灰紫硬边、2px 白包边、像素图标与沿 Y 轴的立体倒角。AE2 是独立开源项目，本项目不是 AE2 或 Minecraft 的官方作品，仅为风格致敬。

OJ Timer 是一个跨浏览器扩展（Chrome / Edge / Firefox），为 **Codeforces**、**AtCoder**、**洛谷**、**LeetCode**、**牛客**（练习与竞赛）、**AcWing** 的题目页提供自动计时与 AC 记录；切到提交、评测或查资料页面时仍保留当前题，并继续检测 AC。纯原生 JavaScript + Manifest V3，**零构建、零运行时依赖**，所有数据只写入本机 `chrome.storage.local`。

## 目录

- [功能](#功能)
- [更新日志](#更新日志)
- [界面](#界面)
- [支持平台](#支持平台)
- [安装](#安装)
- [快速开始](#快速开始)
- [使用](#使用)
- [工作原理](#工作原理)
- [隐私与权限](#隐私与权限)
- [已知限制与排查](#已知限制与排查)
- [开发](#开发)
- [打包与发布](#打包与发布)
- [贡献](#贡献)
- [致谢](#致谢)
- [许可证](#许可证)
- [项目活跃度](#项目活跃度)

## 功能


| 能力                 | 说明                                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **自动计时**         | 进入题目页即开始；刷新、切标签页、休眠都不丢时间；每个 OJ 可在自己的页面单独关闭自动开始。计时基于 `startedAt` / `accumulatedMs` 的时间戳差值，不依赖 `setInterval` 累加。 |
| **按 OJ 控制**       | 设置页可逐个关闭 OJ 入口；关闭后从平台页隐藏并停止自动计时，已有记录保留。每个平台面板内仍保留独立的「进入题目页时自动开始计时」开关。 |
| **当前题目页**       | 独立的大号计时页：保留最近打开的题目页，切到提交、评测或查资料等非题目页时不会消失，只有切到另一道受支持的题目才替换；LeetCode 等 SPA 从题库点进题目也会延迟挂载；显示平台、题号、题目名与用时，题目名放在内凹的标题槽里，平台与题号并排在题目名下方，左侧有紫色侧栏，右侧有打开题目按钮；底部固定五个文字按钮，未开始与完成态把不可用动作显示为按下的禁用态；没有计时器时显示 --:--，重置后计时器保留为暂停并显示 00:00；计时中可暂停、检测、手动完成、重置或清空，完成 / 重置 / 清空先展开确认条；完成态首格为「重做」，点击后回到未创建状态并保留最近 AC 记录，再由「开始」重新计时。 |
| **平台页**          | 顶部「平台」标签是统一入口，页内用已开启的 OJ 二级标签切换（默认六枚：Codeforces / AtCoder / 洛谷 / LeetCode / 牛客 / AcWing）；二级标签可按住拖动排序，松手后记住顺序；标签固定在顶部，滚动只作用于面板内容；每个平台可绑定/修改账号，分「正在解题」与「最近 AC」；计时卡片把题目信息与用时放在同一行，五个文字按钮单独一行。 |
| **自动 AC 检测**     | 后台轮询对应平台的提交记录；停留在同平台非题目页时，可见页面会加速检测。命中后冻结用时、写入历史并发送系统通知。                                                               |
| **用时编辑**         | 当前题目大计时器可直接点击用时打开编辑弹窗；平台页与记录页的计时卡、最近 AC 行改用用时旁的铅笔按钮打开同一个弹窗；弹窗内三列滚轮分别选择时 / 分 / 秒，每列右侧独立复用主界面同款原生滚动条，和滚轮之间保留 4px 空隙，两者包在同一个深色外框块内，滚轮带白色子窗口包边，上下两条主界面色细杠围出上一格 / 当前格 / 下一格，0 与 59 都能滚到中心；下方三个输入框分别输入时 / 分 / 秒，以冒号分隔，始终保留两位小时（如 00:05:30），上限 99:59:59；只允许运行中或暂停中的计时，历史行另有铅笔按钮。 |
| **悬浮胶囊**         | 页面右下角是两行小号胶囊：上排凹陷时间屏，下排暂停/继续、检测、完成、重置、清空五个 32px 图标按钮；宽度固定为五键宽，任何状态都展示全部按钮，未开始与完成态把不可用动作显示为按下的禁用态，开始计时不跳宽也不挪位；完成态首格变「重做」，点击后回到未创建状态并保留最近 AC 记录；危险操作先弹确认条，整体位于 Shadow DOM；悬浮栏不支持改用时。 |
| **切页 / 关闭暂停**  | 离开题目页标签超过设定分钟数自动暂停，回到该题页面自动继续；关闭当前题目标签页会立即暂停并记下关闭时间，当前题目卡仍保留。                                       |
| **历史与统计**       | 记录页按 OJ 汇总已 AC 数量，并列出正在解题与最近 500 条 AC 记录；正在解题的用时旁有铅笔按钮可编辑，也可删除（包括已关闭 OJ 的计时），AC 可用铅笔改用时或单条删除，设置页「记录管理」可导出 JSON / CSV 或清空全部记录。 |
| **已 AC 不重复计时** | 再次打开已 AC 的题目不会自动开始；需要时点「重做」回到未创建状态并保留最近 AC 记录，再点「开始」开始新一轮。                                                                       |
| **跨浏览器**         | 同一套源码提供 Chromium 与 Firefox 两份清单；支持 Chrome / Edge 102+、Firefox 115+。                                               |
| **本地优先**         | 无账号、无后端、无遥测；只向题目平台与 AtCoder 社区 API 发请求。                                                                   |

## 更新日志

### 1.3.1-rc.3 — 2026-12-04

对应发布：[v1.3.1-rc.3](https://github.com/qingzhixing/oj-timer/releases/tag/v1.3.1-rc.3)。

- 设置页新增「项目信息」：显示当前版本与 GitHub 仓库地址，并提供「打开 GitHub 仓库」按钮。

### 1.3.1-rc.2 — 2026-12-04

对应发布：[v1.3.1-rc.2](https://github.com/qingzhixing/oj-timer/releases/tag/v1.3.1-rc.2)。

- 测试版版本徽标改用界面主题紫色，去掉与整体配色不协调的琥珀色；其余内容与 1.3.1-rc.1 相同。

### 1.3.1-rc.1 — 2026-12-04

对应发布：[v1.3.1-rc.1](https://github.com/qingzhixing/oj-timer/releases/tag/v1.3.1-rc.1)。

- 当前题目页的标题区改为内凹标题槽：题目名在上，平台与题号并排在题目名下方，左侧紫色侧栏缩短到内容区，不遮挡顶部内阴影，右侧保留打开题目按钮；与用时同为凹面，不再一凸一凹。

### 1.3.0 — 2026-12-04

对应发布：[v1.3.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.3.0)。

**新增**

- 当前题目标题右侧增加打开题目按钮，可直接回到题目页。
- 平台页账号标签统一为 64px 固定宽度并左对齐。

**变更**

- 完成态首格改为「重做」：清空本次计时并回到未创建状态，保留最近 AC 记录，再由「开始」创建新计时；「重置」不再承担重做语义。
- 平台页与记录页的「正在解题」统一为同一份列表，包含计时中、已暂停与未开始。
- 重置统一为「创建计时器后暂停」：用时清零到 `00:00`，五个按钮全部可用。
- 没有计时器时显示 `--:--`；已有计时器暂停或重置后显示 `00:00`。
- 弹窗正文、按钮与状态文字不可选中，账号与时间输入框仍可选择和编辑。

**修复**

- 修复记录页重置后题目消失的问题。
- 修复禁用按钮只有外框按下、文字没有随之下移的问题。
- 胶囊「重做」的悬停提示不再显示「清空」。

## 界面

弹窗刻意模仿 Minecraft 模组 Applied Energistics 2（AE2）的 ME 终端：正交浅色工业界面，浅灰蓝面板、深灰紫硬边、2px 白包边与 Y 轴立体倒角，不使用圆角或模糊阴影；像素图标沿用 AE2 的材质语言。AE2 是独立开源项目，本项目不是其官方作品，仅为 UI 风格致敬。

- 顶部是四枚等宽标签：**当前 / 平台 / 记录 / 设置**。未激活标签是深一层的凹陷面，激活标签抬高并向下伸出 2px 插片，与内容区白边连成一体，不叠出第二条黑线。
- **当前题目**是一块大号计时卡：题目名放在内凹标题槽里，平台与题号并排在题目名下方，左侧有紫色侧栏；56px 用时与状态，点击用时打开编辑弹窗：三列滚轮分别选择时 / 分 / 秒，每列右侧独立复用主界面同款原生滚动条，和滚轮之间保留 4px 空隙，两者包在同一个深色外框块内，滚轮带白色子窗口包边，上下两条主界面色细杠围出上一格 / 当前格 / 下一格，0 与 59 都能滚到中心；下方三个输入框分别输入时 / 分 / 秒，以冒号分隔，始终保留两位小时（如 00:05:30），滚轮与输入实时同步；题目名右侧有打开题目按钮；计时中显示「暂停」，暂停后显示「继续」；底部五个文字按钮为暂停/继续、检测、完成、重置、清空；完成 / 重置 / 清空先展开确认条，完成态重做不确认；重做后回到未创建状态并显示 --:--，保留最近 AC 记录，再由「开始」创建新计时，重置后显示 00:00 并暂停。
- **平台页**顶部先放平台芯片（默认六枚，关闭的 OJ 自动隐藏），芯片可按住拖动排序，拖动时即时挪位，松手后才保存顺序；下面每个平台面板把账号输入、「进入题目页时自动开始计时」开关平铺在内容区，账号标签固定 64px 宽并左对齐，切换平台时输入框不会横移，输入内容左对齐；再分「正在解题」与「最近 AC」；正在解题卡片把题目名与用时放在同一行，用时旁有铅笔按钮，点击打开同一个编辑弹窗，下面单独一行固定五个文字按钮，已有未开始计时器时「开始」与「清空」可用，重置后五键都可用；最近 AC 卡片单行显示，用时旁带编辑与删除按钮。全部 OJ 关闭时只显示「暂时还没有开启的 OJ」与前往设置的提示。
- **记录页**顶部用六格汇总每个 OJ 的已 AC 数量，下面先列「正在解题」，再列最近 AC；正在解题卡片可暂停、检测、完成、重置、清空，用时旁有铅笔按钮可打开编辑弹窗，关闭 OJ 后仍可在这里修改或清除其计时；最近 AC 每条用时旁有铅笔与删除两个图标按钮。
- **设置页**新增「OJ 入口」六开关，关闭后只隐藏入口并停止自动计时，不删除该 OJ 已有记录或进行中的计时；需要清理时可到记录页删除对应计时；底部「项目信息」显示当前版本、GitHub 仓库地址与「打开 GitHub 仓库」按钮。
- **悬浮胶囊**做小号同款：上半是凹陷的居中时间屏，下半固定五枚 32px 图标按钮（暂停/继续、检测、完成、重置、清空）；没有计时器时只启用「开始」，已有未开始计时器时启用「开始」与「清空」，完成态首格「重做」可用、其余按钮保留为按下的暗色禁用态，按钮位置不随状态变化；不显示网站图标与题号，状态和题目名放在悬停提示里；确认条悬在胶囊上方；悬浮栏不提供用时编辑。
- 弹窗正文、按钮、状态与提示文字都不可选中；只有账号、时间等输入框保留文本选择与编辑，避免拖动界面时误选文字。
- 按钮和图标按钮统一为**宿主透明、双伪元素绘制**：常态露出 2px 顶面包边与 4px 底部侧面；按下时侧面收起、顶面下沉 2px，外包围盒不变。
- 平台标识是 12×12 像素 AE 电路芯片：红色 Codeforces、蓝色 AtCoder、绿色洛谷、橙色 LeetCode、青色牛客、紫色 AcWing；标题栏与扩展图标共用白色像素沙漏，项目图标在标题栏直接平铺，扩展图标是平铺紫底白沙漏。
- 标题栏右侧版本徽章读取清单的 `version_name`；RC / alpha / beta / pre / test / dev 等测试构建显示「vX.Y.Z 测试版」并使用界面主题紫色，正式版只显示版本号。
- 文字中文使用 **MiSans**（小米，免费商用；官方 unicode-range 切片，未改动字形），英文使用 **OPPO Sans**；行内按钮使用 [pixelarticons](https://github.com/halfmage/pixelarticons)（MIT）的 24×24 像素图标；计时数字为普通等宽数字，不再使用点阵 SVG。
- 紫色只保留在状态点、复选框、AC 记录与测试版徽标等小面积强调上；按钮悬停只做中性提亮，不再使用蓝色；标题前的紫色状态点是静态的，不闪烁。

## 支持平台


| 平台                                 | 题目页示例                                                   | AC 数据源                                                           | 说明                                                                      |
| -------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [Codeforces](https://codeforces.com) | `/contest/1900/problem/A`、`/problemset/problem/1900/A`、gym | 官方 API `/api/user.status?handle=&from=1&count=40`                 | 匹配 `verdict === "OK"` 且 `contestId + index` 一致；公开 API，无需登录。 |
| [AtCoder](https://atcoder.jp)        | `/contests/abc350/tasks/abc350_c`                            | [kenkoooo AtCoder API](https://github.com/kenkoooo/AtCoderProblems) | 匹配 `problem_id` 且 `result === "AC"`；社区 API 有几秒到十几秒延迟。     |
| [洛谷](https://www.luogu.com.cn)     | `/problem/P1001`                                             | `/record/list?user=&pid=&_contentOnly=1`                            | 记录 `status === 12` 为 Accepted；必须填数字 UID。                        |
| [LeetCode](https://leetcode.com)     | `/problems/two-sum/`（.com 与 .cn）                          | GraphQL `recentAcSubmissionList` / `submissionList`                | .com 填用户名可查公开 AC；留空或 .cn 需先在浏览器登录。SPA 切题会延迟挂载。 |
| [牛客](https://ac.nowcoder.com)      | 练习 `/acm/problem/21303`；竞赛 `/acm/contest/142560/A`     | 练习 `practice-coding`；竞赛 `status-list`                          | 练习需数字 UID；竞赛需登录并已加入比赛。                                   |
| [AcWing](https://www.acwing.com)     | `/problem/content/1/`                                        | 题库搜索页 / 题目页的「已通过」状态                                   | 需先在浏览器登录；只认开始计时后「未通过 → 已通过」的变化，开始前已通过不会自动 AC。 |

题目标识会统一成 `cf:1900A` / `atc:abc350_c` / `lg:P1001` / `lc:two-sum` / `nc:21303` / `nc:142560:A` / `aw:1`；从题库页、比赛页或 gym 进入同一道题，会归到同一个计时器。

## 安装

> 目前尚未上架 Chrome Web Store / Firefox AMO。请从 [Releases](https://github.com/qingzhixing/oj-timer/releases/latest) 下载 zip，或直接加载源码。

### Chrome / Edge

1. 下载 `oj-timer-<version>-chrome.zip` 并解压到固定目录。
2. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）。
3. 打开右上角「开发者模式」。
4. 点「加载已解压的扩展程序」，选择解压后包含 `manifest.json` 的那一层目录。

源码安装同理：克隆仓库后选择项目根目录即可。

```bash
git clone https://github.com/qingzhixing/oj-timer.git
cd oj-timer
```

### Firefox

Firefox 只读取 `manifest.json`，而 Firefox 版清单在仓库里叫 `manifest.firefox.json`（Firefox 用 `background.scripts`，Chromium 用 `service_worker`，两者不能共用一份文件）。

1. 下载 `oj-timer-<version>-firefox.zip` 并解压；包内已经把 `manifest.firefox.json` 改名为 `manifest.json`。
2. 打开 `about:debugging#/runtime/this-firefox`。
3. 点「临时载入附加组件」，选择解压目录里的 `manifest.json`。

> 临时载入的扩展在重启 Firefox 后会消失。要长期使用，需要打包并提交 addons.mozilla.org 签名（`web-ext sign` 或网页上传）。

## 快速开始

1. 点击浏览器工具栏的 OJ Timer 图标，打开弹窗。
2. 切到「平台」标签，用平台芯片选择 OJ，在面板内填写对应账号（见下表）；平台页没有 OJ 时先到「设置 → OJ 入口」开启。
3. 打开任意支持平台的题目页，看到右下角胶囊即开始计时（默认开启；可在对应 OJ 页关闭）。


| 字段              | 填什么                              | 示例          |
| ------------------- | ------------------------------------- | --------------- |
| Codeforces handle | CF 用户名                           | `qingzhixing` |
| AtCoder handle    | AtCoder 用户名                      | `qzx_coder`   |
| 洛谷 UID          | **纯数字** UID，见个人主页 URL 末尾 | `153956`      |
| LeetCode 用户名   | 可选；.com 可查公开 AC              | `leetcode`    |
| 牛客 UID          | **纯数字** UID，练习与竞赛共用      | `123456`      |
| AcWing UID        | **纯数字** UID，检测需浏览器登录    | `93106`       |

留空时对应平台会显示「未配置」，计时本身仍然可用，只是无法自动检测 AC。用户名 / UID 只用于读取对应平台的提交记录，不会上传到本项目自己的服务器。

设置页分三组：

- **OJ 入口**：逐个开启或关闭 OJ；关闭后从平台页隐藏并停止自动计时，已有记录保留；全部关闭时平台页显示提示。
- **计时与通知**：切到后台自动暂停（默认 5 分钟；可选关闭或调整）、AC 时弹出系统通知（默认开）。
- **记录管理**：导出 JSON / CSV，或清空全部历史。

用户名 / UID 只在对应 OJ 页维护，设置页不再重复保存一份。

## 使用

### 当前题目页

当前题目页保留**最近打开的题目页**：切到提交、评测、资料等非题目页时，卡片仍显示上一道题；只有切到另一道受支持的题目，才替换为新的题目。没有计时器时显示 `--:--` 与「开始」，底部仍固定五个按钮；只要计时器已创建，暂停 / 重置后都显示 `00:00`。

- 未开始显示「开始」，计时中显示「暂停」，暂停后显示「继续」。
- 计时中或暂停时可点「检测」立即查询一次，「完成」会先把当前计时标记为 AC 并写入记录。
- 「重置」确认后等同于新建计时器后立即暂停：用时清零为 `00:00`、状态为暂停、尝试次数加一，计时器保留在当前题目。已 AC 时首格变为「重做」：它会删除计时器、保留题目与 AC 记录，回到未创建状态，再由「开始」创建新计时；重置始终是 `00:00` 的暂停态，两者不是同一动作。
- 「清空」确认后删除当前计时，但保留当前题目信息，方便重新开始。
- 已 AC 的题目显示「已完成」，底部五键固定，首格「重做」可用，其余四键禁用。

### OJ 页

顶部「平台」标签是 OJ 入口，进入后用已开启的 OJ 二级标签切换；默认六枚，关闭的 OJ 不显示，全部关闭时页面提示去设置开启。芯片可按住拖动排序，松手后记住顺序；标签固定在顶部，滚动只作用于面板内容。每个平台面板包含：

- **账号**：只在本平台面板维护，用来读取对应平台的提交记录。
- **自动开始开关**：「进入题目页时自动开始计时」，只控制当前 OJ。
- **正在解题**：该 OJ 所有未 AC 的计时器（未开始 / 计时中 / 暂停），题目信息与用时同一行，下面固定五个文字按钮；未开始时启用「开始」与「清空」，重置后显示 `00:00` 并保持暂停，五键都可用。
- **最近 AC**：该 OJ 最近完成的题目，每行用时旁的铅笔与垃圾桶按钮可编辑或删除单条记录。

每个计时器有五个文字按钮：


| 按钮        | 作用                                                                 |
| ------------- | ---------------------------------------------------------------------- |
| 暂停 / 继续 | 冻结或恢复当前计时。                                                 |
| 检测        | 立即检测一次；会把平台的真实返回或错误原因直接弹出来，排查时先点它。 |
| 完成        | 手动标记为 AC，结束计时并写入记录。                                  |
| 重置        | 等同新建后立即暂停：用时清零为 `00:00`、状态暂停、尝试次数加一，保留计时器。 |
| 清空        | 删除这个计时器；若它正是当前题目，当前题目页显示 `--:--`。         |

已经 AC 的题目不会再出现在「正在解题」，只留在「最近 AC」；需要重做时在题目页胶囊点「重做」，回到未创建状态（`--:--`）并保留最近 AC 记录，再点「开始」。

### 历史页

- 顶部按 OJ 汇总已 AC 数量，六个 OJ 都列出；历史记录只按平台累计 AC，不再显示正在解题数量。
- 「正在解题」单独列出所有未 AC 的计时（未开始 / running / paused），包括已关闭 OJ 的计时；卡片右侧可直接暂停、检测、完成、重置或清空。
- 显示最近 500 条 AC 记录：题目、平台、用时、AC 时间。
- 每行右侧的垃圾桶按钮可删除单条记录；删除后立即从列表移除。
- 「导出 JSON」「导出 CSV」与「清空记录」都在设置页的「记录管理」中；导出用于备份或做统计。

### 页面胶囊

- 计时中显示暂停、检测、完成、重置、清空五个 32px 图标按钮；暂停时第一个变为继续，暂停状态同样会自动检测 AC。
- 悬停胶囊可看到状态、平台题号、题目名与错误信息。
- 重置、完成与清空都会在胶囊上方展开确认条；完成态的「重做」直接回到未创建状态（保留最近 AC 记录），不确认。确认条绝对定位，不改变胶囊高度。
- 自动或手动标记 AC 后会显示「已完成 · 用时 · 已记录」的 toast。
- AC 状态五格固定，首格「重做」可用，其余四格禁用，避免误触重置。
- 关闭题目标签会立即暂停对应计时；回到题目页可继续。
- 胶囊只出现在题目页；提交、评测等非题目 OJ 页不渲染胶囊，但页面可见时会继续加速检测当前题。
- 胶囊和弹窗使用同一套正交浅色工业样式，横向布局贴在题目页右下角。

## 工作原理

```mermaid
flowchart LR
  A[content.js 页面脚本] -->|解析 URL / 标题 / 轮询| C[common.js]
  A -->|消息| B[background.js]
  P[popup.js 弹窗] -->|读状态| S[(chrome.storage.local)]
  P -->|写操作消息| B
  B -->|计时状态机| C
  B -->|平台检测| L[polling.js]
  L -->|提交记录| OJ[平台提交接口]
  B -->|写入 timers / history + 通知| S
  S -->|读取状态| A
```

1. 题目页的 `content.js` 用 `common.js` 的 `parseProblem()` 解析出统一题目标识，交给 `background.js` 建计时器；非题目 OJ 页的脚本不渲染胶囊，只在可见时请求当前题的快速检测。
2. `background.js` 用 `startedAt` 与 `accumulatedMs` 计算真实用时；页面刷新、休眠、切标签页都不会让计时漂移。
3. 计时中或暂停中，题目页默认每 **10 秒**请求一次检测；同平台非题目页只对计时中的当前题做可见时的加速检测；后台 alarm 每 **30 秒**兜底。同一题 **6 秒**内不重复请求，避免触发平台限流。
4. 只认「本次开始计时之后」的提交，不再留回看余量；暂停时命中 AC，直接记录暂停瞬间的用时。
5. 命中 AC 后写入 `history`，发送浏览器通知，并把计时器状态置为 `ac`。

### 分层结构

- **`common.js` — 共享契约层**：平台解析（含非题目页的监听目标选择）、设置合并、时间格式化、计时状态机 `OJ.Timer`、消息名与 `OJ.Msg.send()`、图标与标题清洗。不依赖 DOM，也不发网络请求。
- **`polling.js` — 平台适配层**：只放六个平台的提交记录查询与 AC 判定，不碰存储与界面。
- **`background.js` — 编排与唯一写入口**：消息路由、计时状态落地、轮询调度、`chrome.storage.local` 写入、系统通知与徽标。`timers` / `history` / `settings` / `ui` 的写操作全部串行经过同一把存储锁。
- **`popup.js` / `content.js` — DOM 适配层**：读取状态并渲染计时、按钮和胶囊；非题目 OJ 页只做可见时的轮询，不渲染界面。所有修改通过消息交给后台，不再直接写 `storage`。胶囊样式仍内联在 Shadow DOM 中，避免异步加载造成闪烁。
- **加载顺序**：`common.js` → `polling.js` → `background.js`（Chromium 用 `importScripts`，Firefox 用 `background.scripts`）；`popup.html` 与 content script 也先加载 `common.js`。运行期没有构建步骤。

## 隐私与权限

OJ Timer 不运营任何后端服务，也不收集遥测数据。设置、计时器和历史只存在本机 `chrome.storage.local`，不会跨设备同步。

运行时只会请求这些域名：


| 域名                                  | 用途                         |
| --------------------------------------- | ------------------------------ |
| `codeforces.com` / `*.codeforces.com` | 读取提交记录、注入页面脚本 |
| `atcoder.jp`                          | 注入页面脚本                 |
| `kenkoooo.com`                        | 读取 AtCoder 提交记录        |
| `www.luogu.com.cn`                    | 读取提交记录、注入页面脚本   |
| `leetcode.com` / `leetcode.cn`       | 读取提交记录、注入页面脚本   |
| `ac.nowcoder.com`                    | 读取练习/竞赛提交记录、注入页面脚本 |
| `www.acwing.com` / `acwing.com`     | 读取「已通过」状态、注入页面脚本 |

洛谷、LeetCode、牛客与 AcWing 的查询会带 `credentials: "include"`，也就是使用浏览器里当前的对应平台登录 Cookie；这些 Cookie 只发给各自域名，不会发给其他域名。若未登录或触发风控，先在浏览器登录该平台再点放大镜重试。

申请权限如下：


| 权限               | 用途                                |
| -------------------- | ------------------------------------- |
| `storage`          | 保存设置、进行中的计时器与历史      |
| `alarms`           | 后台轮询与定时兜底                  |
| `notifications`    | AC 时发送系统通知                   |
| `host_permissions` | 仅限上表中的题目平台与 kenkoooo API |

没有申请 `tabs`、`webRequest`、`clipboardRead` 等权限。扩展会监听 `tabs.onActivated` / `tabs.onUpdated` 并查询当前激活标签页来同步「当前题目」；切到非题目页时保留上一次的题目，只有新的受支持题目页才替换。没有 `tabs` 权限时只能读取 `host_permissions` 范围内页面的 URL 与标题。扩展运行时不会请求 Repobeats、Shields.io 或任何统计服务；这些只出现在 README 中。

## 已知限制与排查


| 现象                        | 原因 / 处理                                                                             |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| AC 后十几秒才记录           | AtCoder 走 kenkoooo 社区 API，本身有延迟；Codeforces / 洛谷通常更快。                   |
| 洛谷返回 401 或「请先登录」 | 先在浏览器登录洛谷；确认填的是**数字 UID**，不是用户名；再点放大镜重试。                |
| LeetCode 检测未配置或失败   | .com 可填用户名查公开 AC；.cn 或留空时需在浏览器登录 LeetCode。                          |
| 牛客练习未配置              | 填个人主页里的**数字 UID**；竞赛题只需登录牛客并已加入比赛，不强制 UID。                  |
| AcWing 检测失败             | 需在浏览器登录 AcWing；开始前已通过的题不会自动 AC，只认计时后「未通过 → 已通过」。       |
| Codeforces 请求失败         | 公开 API 有限流；页面默认 10 秒、后台兜底 30 秒，不要多开大量计时器同时检测。           |
| 计时没有开始                | 只在受支持的题目页自动开始；确认题目 URL 匹配上表，该 OJ 入口在设置中已开启，且对应 OJ 页打开了「进入题目页时自动开始计时」。 |
| 关掉题目页后时间还在走      | 关闭题目标签会立即暂停对应计时，当前题目卡保留上一次的题；若只是切到后台，超过「切到后台自动暂停」的分钟数会暂停，回到该题页面自动继续。 |
| 换电脑后没有历史            | 数据只在本机 `storage.local`，不跨设备同步；请用导出 JSON / CSV 备份。                  |
| 想支持 Safari               | 目前只提供 Chromium 与 Firefox 清单，未做 Safari App Extension。                        |

## 开发

环境：Node.js 22+、Python 3.12+。项目没有 `npm install`，也没有构建步骤。

```bash
git clone https://github.com/qingzhixing/oj-timer.git
cd oj-timer

# 逻辑自测：在 Node vm 中用假 chrome.* 和可路由 fetch 加载 common.js + background.js
node tests/run-tests.js

# 语法检查
node --check common.js
node --check background.js
node --check content.js
node --check popup.js

# 生成商店上传包，并做清单 / 版本 / 打包自检
python scripts/package.py
```

界面预览不用加载扩展：

```bash
# 当前题目页；也可以在 URL 后加 ?view=codeforces、?view=history 或 ?view=settings
chrome --allow-file-access-from-files tests/preview.html

# 页面胶囊的运行 / 暂停 / AC / toast / 确认条五种状态
chrome --allow-file-access-from-files tests/preview-pill.html

# 胶囊回归：未开始 / 运行 / 暂停 / 完成四态等宽、五键等宽，未开始 3 个禁用、完成态 4 个禁用，标题输出 PILL_PASS
chrome --allow-file-access-from-files tests/pill-width.html

# 用时编辑弹窗：历史记录与当前计时通过三个输入框提交，标题输出 EDIT_PASS
chrome --allow-file-access-from-files "tests/preview.html?edittest=1"

# 用时编辑滚轮：滚动回写三个输入框、输入回写滚轮、分钟能滚到 59，标题输出 WHEEL_PASS
chrome --allow-file-access-from-files "tests/preview.html?wheeltest=1"

# 大计时器五键：运行 0 个禁用；没有计时器与完成态各 4 个禁用；完成态首格为重做，标题输出 NOW_PASS
chrome --allow-file-access-from-files "tests/preview.html?nowtest=1"
chrome --allow-file-access-from-files "tests/preview.html?cleared=1&nowtest=1"
chrome --allow-file-access-from-files "tests/preview.html?ac=1&nowtest=1"

# 标题行打开题目：点击右上角按钮会打开当前题 URL，标题输出 OPEN_PASS
chrome --allow-file-access-from-files "tests/preview.html?opentest=1"

# 正在解题五键：未开始卡显示 5 个按钮（3 个禁用）且计时 00:00，标题输出 ROW_PASS
chrome --allow-file-access-from-files "tests/preview.html?view=platform&idle=1&rowtest=1"

# 重置后的暂停态：大计时器显示 00:00，五个按钮全部可用，标题输出 NOW_PASS paused
chrome --allow-file-access-from-files "tests/preview.html?reset=1&nowtest=1"

# 记录页重置后仍在「正在解题」，显示 00:00 且五键可用，标题输出 HISTORY_PASS
chrome --allow-file-access-from-files "tests/preview.html?reset=1&view=history&historytest=1"

# 禁用按钮保持按下且文字随按下态下移 4px，标题输出 PRESS_PASS
chrome --allow-file-access-from-files "tests/preview.html?idle=1&view=platform&click=pchip-luogu&presstest=1"

# 平台账号标签固定 64px、左对齐，正文不可选中而输入框可选中，标题输出 LABEL_PASS
chrome --allow-file-access-from-files "tests/preview.html?view=platform&labeltest=1"

# 设置页项目信息：版本与标题栏一致，点击按钮打开 GitHub 仓库，标题输出 PROJECT_PASS
chrome --allow-file-access-from-files "tests/preview.html?view=settings&projecttest=1"

# 编辑期间后台刷新不覆盖弹窗输入，标题输出 GUARD_PASS
chrome --allow-file-access-from-files "tests/preview.html?renderguard=1"
```

### 目录结构

```text
oj-timer/
├── manifest.json          # Chromium / Edge 清单（MV3 + service_worker）
├── manifest.firefox.json  # Firefox 清单（MV3 + background.scripts + gecko id）
├── common.js              # 共享契约：URL 解析、计时状态机、消息、图标、格式化
├── polling.js             # 平台适配：六平台提交记录查询与 AC 判定
├── background.js          # 唯一写入口：消息路由、轮询调度、存储锁、通知、徽标
├── content.js             # 页面脚本：题目页胶囊、SPA 延迟挂载、非题目 OJ 页轮询
├── popup.html / popup.css / popup.js  # 弹窗：当前 / 平台（六平台芯片）/ 记录 / 设置
├── docs/                  # README 截图（不打包）
├── fonts/misans/          # MiSans Regular 的 56 个官方 unicode-range 切片 + CSS
├── fonts/oppo/            # OPPO Sans 拉丁切片 + CSS
├── icons/                 # 16 / 32 / 48 / 128 图标（平铺紫底 + 白色沙漏）
├── LICENSES/              # MiSans / OPPO Sans / pixelarticons 授权与来源说明
├── scripts/make-icons.py  # 图标生成脚本（纯标准库，无 Pillow）
├── scripts/package.py     # 打包与自检
└── tests/                 # run-tests.js；preview*.html 界面预览（都不打包）
```

### 代码约定

- 保持**零依赖、零构建**：不引入框架、打包器或运行时依赖。
- 计时、状态流转与文案优先放进 `common.js`，平台网络与 AC 判定放进 `polling.js`，并在 `tests/run-tests.js` 补对应断言。
- `popup.js` / `content.js` 不直接写 `settings` / `history` / `timers` / `ui`；新增写操作先加到 `background.js` 的消息入口，并走存储锁。
- UI 改动请同时检查 `tests/preview.html` 与 `tests/preview-pill.html`；弹窗与胶囊的视觉规则要保持一致。
- 新增平台时，同步更新 URL 解析、AC 查询、平台芯片配色、README 与测试。

### 外部服务与密钥


| 服务                     | 用途                  | 需要 API Key？                          |
| -------------------------- | ----------------------- | ----------------------------------------- |
| Codeforces 官方 API      | 读取提交记录          | 否                                      |
| kenkoooo AtCoder API     | 读取 AtCoder 提交记录 | 否                                      |
| 洛谷网页接口             | 读取洛谷提交记录      | 否；使用浏览器登录 Cookie               |
| GitHub Actions           | CI / Release          | 仓库自动提供 `GITHUB_TOKEN`             |
| Shields.io / GitHub 徽章 | README 徽章           | 否                                      |
| Repobeats                | README 活跃度图       | 否；需要在仓库安装 Repobeats GitHub App |

## 打包与发布

仓库只放源码；商店上传用的 zip 由脚本生成，不进版本库（已在 `.gitignore` 中忽略）。

```bash
python scripts/package.py
```

产物：

- `dist/oj-timer-<version>-chrome.zip` —— Chrome / Edge 上传用
- `dist/oj-timer-<version>-firefox.zip` —— Firefox 上传用（包里已把 `manifest.firefox.json` 改名成 `manifest.json`）

脚本会自检：manifest 位于 zip 根部、后台脚本字段与目标浏览器匹配、没有混入 `tests/`、`docs/` 或 `scripts/`。进包的只有运行期文件（固定脚本与图标，加上 `fonts/misans/` 的 56 个 woff2 与 `misans.css`、`fonts/oppo/` 的 CSS 与拉丁字体切片）。

<details>
<summary><strong>维护者发布流程</strong></summary>

1. 默认只升第三级（补丁）：每次小更新从 `1.3.0` → `1.3.1`，再加一个功能也仍是 `1.3.2`。只有项目架构发生较大改变时才升第二级（`1.3.x` → `1.4.0`）。把 `manifest.json` 与 `manifest.firefox.json` 的 `version` 一起改成新版本（示例：`1.3.1`）。Chrome 清单版本只能写数字，RC 也写 `1.3.1`，用 tag 后缀区分；同时把两个清单的 `version_name` 改成版本名（正式版 `1.3.1`，RC 写 `1.3.1-rc.1`）。弹窗徽章据此显示「测试版」，`version_name` 不参与 tag 校验。
2. 跑 `node tests/run-tests.js` 和 `python scripts/package.py`。
3. commit 并 push 到 `main`，等 CI 变绿。
4. 小更新默认先发 RC tag（`v1.3.1-rc.1`），确认无误后再发正式补丁 tag（`v1.3.1`）；架构级改动升级到 `v1.4.0` 时同样先走 RC。
   ```bash
   git tag -a v1.3.1-rc.1 -m "OJ Timer v1.3.1-rc.1"
   git push github v1.3.1-rc.1

   git tag -a v1.3.1 -m "OJ Timer v1.3.1"
   git push github v1.3.1
   ```
5. Release 工作流会校验 tag 的版本基与清单版本一致，重新打包、生成 `SHA256SUMS.txt`，并创建 GitHub Release；`-rc.N` 会自动勾选 Pre-Release，正式 tag 才是 Latest。

两条流水线定义在 `.github/workflows/`：


| 触发条件                           | 做什么                                                        |
| ------------------------------------ | --------------------------------------------------------------- |
| push 到任意分支、任意 PR、手动运行 | 跑逻辑自测 + 打包自检，zip 作为 artifact 保留 7 天          |
| push 形如 `v1.3.1` 或 `v1.3.1-rc.1` 的 tag | 自测 → 校验 tag 版本基与清单版本 → 打包 → SHA256 → 创建 Release（RC 为 Pre-Release） |

RC tag 必须是 `vX.Y.Z-rc.N`；tag 的版本基与清单版本不一致时 release 流水线会失败。这是故意的，避免出现 `v1.3.1` 却挂着旧版本包。

**Firefox 扩展 ID**：`manifest.firefox.json` 里的 `gecko.id` 是 `{04a8d881-cea6-42f2-a4ae-cbd6f7ad95f2}`。AMO 首次签名后不可更改；改 id 等于换了一个扩展，老用户收不到更新。

**商店提交前检查**：

- [ ]  两个清单的 `version` 已同步，且与 tag 的版本基一致；`version_name` 与是否为 RC 一致
- [ ]  `node tests/run-tests.js` 全绿
- [ ]  `python scripts/package.py` 自检通过
- [ ]  Chrome Web Store：chrome zip、至少一张截图、商店描述、权限用途说明
- [ ]  Firefox AMO：firefox zip，确认 `gecko.id` 已定稿
- [ ]  不要把 `*.pem`、`*.key` 或 `web-ext-artifacts/` 提交进仓库

</details>

## 贡献

欢迎 Issue 和 Pull Request。

- **报 Bug**：请附浏览器与版本、扩展版本、题目 URL、复现步骤，以及弹窗放大镜返回的错误信息或控制台报错。
- **改代码**：先开 Issue 说明要解决什么问题；大改动请先讨论方案。提交前跑 `node tests/run-tests.js` 和 `node --check`。
- **改 UI**：附上 `tests/preview.html` / `tests/preview-pill.html` 的截图，并确认弹窗与胶囊的外框、凹陷计时窗与按下态一致。
- **提交信息**：沿用 `feat:` / `fix:` / `docs:` / `test:` 前缀即可。

## 致谢

- [MiSans](https://hyperos.mi.com/font/zh/) — 中文界面字体（小米，MiSans 字体许可）
- [misans](https://github.com/dsrkafuu/misans) — 官方 unicode-range 切片的 Web 构建（脚本 Apache-2.0）
- [OPPO Sans](https://www.coloros.com/article/A00000074/) — 英文界面字体（OPPO，OPPO Sans 字体许可；拉丁切片经 npm `@1adybug/oppo-sans` 取得）
- [pixelarticons](https://github.com/halfmage/pixelarticons) — 行内与标签图标（MIT）
- [kenkoooo / AtCoderProblems](https://github.com/kenkoooo/AtCoderProblems) — AtCoder 社区提交 API
- **DeepSeek Harness** — 本项目的架构设计、代码实现、测试、文档与发布流程均由它完成
- [Applied Energistics 2](https://github.com/AppliedEnergistics/Applied-Energistics-2) — Minecraft 模组，本项目 UI 风格（ME 终端）的来源；非官方，仅风格致敬
- [Repobeats](https://repobeats.axiom.co/) 与 [Shields.io](https://shields.io/) — README 活跃度图与徽章

## 许可证

本仓库目前尚未包含顶层 `LICENSE` 文件，版权归作者所有；在维护者补充项目许可证前，如需复用代码或再分发打包产物，请先通过 Issue 联系维护者。第三方字体与图标的授权见 [`LICENSES/`](LICENSES/)。

## 项目活跃度

<p align="center">
  <img alt="Repobeats analytics" src="https://repobeats.axiom.co/api/embed/08f967bf18ac3a3ca20cb87858e9cc8d2eb72aee.svg" title="Repobeats analytics image">
</p>

*Repobeats 图只在 README 渲染时加载，不参与扩展运行，也不需要 API Key。*
