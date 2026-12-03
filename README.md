# OJ Timer — 算法竞赛刷题计时

跨浏览器（Chrome / Edge / Firefox）的刷题计时扩展。打开题目页自动开始计时，检测到 Accepted 自动停止并写入历史。纯原生 JavaScript + Manifest V3，零构建、零依赖。

支持平台：**Codeforces**、**AtCoder**、**洛谷**。

## 功能

- **自动计时**：进入题目页即开始，页面刷新、切标签页、浏览器休眠都不会丢时间（计时基于时间戳差值，不是 `setInterval` 累加）。
- **自动 AC 检测**：后台轮询对应平台的提交记录，命中后冻结用时、写入历史并发送浏览器通知。
- **悬浮胶囊计时器**：页面右下角显示 `⏱ 12:34`，可暂停 / 继续 / 重置 / 标记 AC；整体包在 Shadow DOM 里，不受站点 CSS 影响。
- **切页自动暂停**：离开标签页超过设定分钟数自动暂停，回来可选择继续。
- **历史与统计**：点击工具栏图标查看进行中的计时器、历史 AC 记录（题目、平台、用时、时间），可删除单条记录，可导出 JSON / CSV。
- **已 AC 的题不重复计时**：再次打开已 AC 的题目不会自动开始，需要时用「重做」重新计时。
- **AE 浅色终端界面**：弹窗与页面胶囊沿用 Applied Energistics 2 的浅灰终端材质——2px 垂直倒角（弹窗另有 3px 实色外框与底部侧面）、纯色终端、凹陷物品槽、竖排终端标签与平台芯片图标；弹窗文字用 Ark Pixel 像素字，顶部三条账号通道各显示平台缩写、状态灯与完整用户名（两行布局）。

## 界面

弹窗是 AE 终端的浅色风格（参考 AE-Light-Style 材质包）：

- 左侧竖排标签切换「计时 / 历史 / 设置」，选中标签呈按压态并高亮。
- 面板底色 `#c8c5cf`、终端 `#c5c2cc`，带紫调的灰阶；控件统一 2px 垂直倒角（上亮、下暗，左右无高光）；悬停时底色提亮，按下时底色加深、反向凹陷但不位移，按压态不画底部高光。
- 整个弹窗像一块立体的 AE 方块：顶面与侧面等宽，侧面直接从顶面底部延伸出来，接缝不描边；3px 外框（完成态为紫色）连续包住顶面和侧面，底部 7px 矩形侧面嵌在框内，侧边垂直、不使用梯形收角，不使用模糊投影。
- 终端空白区为纯色，不再铺物品槽网格；列表行和物品槽各自带凹陷边框。
- 平台标识是 12×12 像素的 AE 电路芯片，红色 Codeforces、蓝色 AtCoder、绿色洛谷。
- 界面文字用现成的 Ark Pixel 12px monospaced 像素字（OFL-1.1，原文件未裁剪，授权见 `LICENSES/ark-pixel-OFL.txt`）；标题与计时数字用内置像素字模 SVG。
- 左侧标签用 pixelarticons 单色 24×24 图标（clock / list-box / gear），与行内按钮保持同一套像素线条；标题栏 logo 与扩展图标共用同一枚 16×16 紫色 AE 终端贴片：白色像素沙漏，扩展 PNG 由同一组 16×16 像素行数据生成。
- 「进行中」标题前是静态紫色状态点，不闪烁；暂停、历史、设置页也都静止。
- 行内操作按钮（搜索 / 暂停 / 播放 / 重置 / 勾选 / 删除）来自 pixelarticons（MIT），24×24 像素网格原尺寸渲染，授权见 `LICENSES/pixelarticons.txt`。
- 题目页右下角胶囊同材质，按钮横排，整体在 Shadow DOM 内，站点样式改不到它。

## 安装

### Chrome / Edge

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）。
2. 打开右上角「开发者模式」。
3. 点「加载已解压的扩展程序」，选择本项目根目录（含 `manifest.json` 的那一层）。

### Firefox

Firefox 只认 `manifest.json`，而本项目的 Firefox 版清单叫 `manifest.firefox.json`（Firefox 的后台脚本用 `background.scripts`，Chromium 用 `service_worker`，两者不能共用一份文件）。

临时试用：

1. 复制一份项目目录。
2. 在副本里用 `manifest.firefox.json` 覆盖 `manifest.json`。
3. 打开 `about:debugging#/runtime/this-firefox` → 「临时载入附加组件」→ 选择副本里的 `manifest.json`。

> 临时载入的扩展在重启 Firefox 后会消失。要长期使用需打包并提交 addons.mozilla.org 签名（`web-ext sign` 或网页上传）。

## 首次配置

点工具栏图标，在上方填写：

| 字段 | 说明 |
| --- | --- |
| Codeforces handle | 你的 CF 用户名（用于调用官方 API） |
| AtCoder handle | 你的 AtCoder 用户名（用于 kenkoooo API） |
| 洛谷 UID | 数字 UID，见个人主页 URL `luogu.com.cn/user/123456` |

下方设置项：自动开始计时、离开多久自动暂停、轮询间隔、AC 通知。留空用户名时对应平台会提示「未配置」，计时本身仍然可用。

## AC 检测怎么做的

| 平台 | 数据源 | 判定 |
| --- | --- | --- |
| Codeforces | 官方 API `/api/user.status?handle=&from=1&count=40` | `verdict === "OK"` 且 `contestId + index` 与当前题目一致 |
| AtCoder | 社区 API `kenkoooo.com/atcoder/atcoder-api/v3/user/submissions` | `problem_id` 匹配且 `result === "AC"` |
| 洛谷 | `/record/list?user=&pid=&_contentOnly=1` 返回的 JSON | 记录 `status === 12`（Accepted） |

只认「本次开始计时之后」的提交（留 5 分钟回看余量），因此重做旧题不会被历史 AC 记录误判。轮询默认 10 秒一次，且同一题 6 秒内不重复请求，避免触发平台限流。

## 数据存储

全部存在 `chrome.storage.local`：

- `settings` — 上面的配置项。
- `timers` — 进行中的计时器，键为统一题目标识：`cf:1900A` / `atc:abc350_c` / `lg:P1001`。同一题从题库页、比赛页、gym 进入都会归到同一个键。
- `history` — 最近 500 条 AC 记录（超出自动丢弃最旧的）。

## 目录结构

```
oj-timer/
├── manifest.json          # Chromium / Edge 清单（MV3 + service_worker）
├── manifest.firefox.json  # Firefox 清单（MV3 + background.scripts + gecko id）
├── common.js              # 共享层：URL 解析、计时计算、存储读写、格式化
├── background.js          # 事件页：消息路由、轮询 AC、alarm 兜底、通知、徽标
├── content.js             # 题目页：Shadow DOM 悬浮胶囊 + 暂停检测
├── popup.html / popup.css / popup.js   # 弹窗面板：配置、进行中、历史、导出
├── fonts/                 # Ark Pixel 12px 像素字体（woff2，OFL）
├── LICENSES/              # 第三方字体与图标授权（OFL / MIT）
├── icons/                 # 16 / 32 / 48 / 128 图标（AE 紫终端）
├── scripts/make-icons.py  # 图标生成脚本（纯标准库，无 Pillow）
└── tests/                 # run-tests.js 逻辑自测；preview*.html 界面预览（都不打包）
```

## 自测

```bash
node tests/run-tests.js
```

在 Node 的 `vm` 里用假 `chrome.*` 与可路由的 `fetch` 加载 `common.js` + `background.js`，走真实消息入口验证：URL 解析与题目去重、计时/暂停/格式化、三个平台的 AC 命中与不命中、旧记录不误判、网络错误、节流、手动操作、关闭自动计时等 52 项断言。

界面预览不用加载扩展：浏览器直接打开 `tests/preview.html`，它会内联弹窗的 HTML/CSS/JS 并用示例数据渲染；因为要 `fetch` 本地文件，启动时需加参数：

```bash
chrome --allow-file-access-from-files tests/preview.html
```

`tests/preview-pill.html` 同法预览页面内悬浮胶囊的三种状态（计时中 / 已暂停 / AC）。这两个页面只做界面检查，不参与打包。

## 已知限制

- AtCoder 走 community API，AC 后有几秒到十几秒延迟；WebSocket 式的即时检测需要抓提交页 DOM，本项目为保持轻量未做。
- 洛谷必须填**纯数字 UID**（`luogu.com.cn/user/123456` 末尾那段），填用户名无效；记录列表对未登录/风控请求可能返回 `code=401`，此时请在浏览器里登录洛谷后重试。
- 弹窗里每个计时器左侧的放大镜按钮是「立即检测一次」，会把该平台的真实返回结果或错误原因直接弹出来，排查问题时先点它。
- Codeforces 未登录也能查（公开 API），但匿名请求有限流，轮询间隔不要调得过低。
- 只统计「在浏览器里打开题目页」的时间。用命令行工具提交不影响 AC 检测（后台轮询），但计时需要开着题目页。
- 数据只在本机 `storage.local`，不跨设备同步。

## 发布与打包

仓库里只放源码；商店上传用的 zip 由脚本生成，不进版本库（已在 `.gitignore` 里忽略）。

```bash
python scripts/package.py
```

产物：

- `dist/oj-timer-<version>-chrome.zip` —— Chrome / Edge 上传用
- `dist/oj-timer-<version>-firefox.zip` —— Firefox 上传用（包里已把 `manifest.firefox.json` 改名成 `manifest.json`）

脚本打包后会自动自检：manifest 位于 zip 根部、后台脚本字段与目标浏览器匹配、没有混入 `tests/` 或 `scripts/`。

进包的只有 14 个运行期文件：清单、`common.js`、`background.js`、`content.js`、`popup.html/css/js`、`fonts/ark-pixel-12px-monospaced-zh_hans.woff2`、两份第三方授权（`LICENSES/ark-pixel-OFL.txt`、`LICENSES/pixelarticons.txt`）、4 个图标。`tests/`、`scripts/`、`README.md`、`.gitignore` 都不进包。

### 自动构建（GitHub Actions）

仓库自带两条流水线，定义在 `.github/workflows/`：

| 触发条件 | 做什么 |
| --- | --- |
| push 到 `main`、任意 Pull Request、手动运行 | 跑 `node tests/run-tests.js`（52 项自测）+ `python scripts/package.py`（校验两个清单版本一致、打包自检），两个 zip 作为 artifact 保留 7 天 |
| push 形如 `v1.0.10` 的 tag | 自测 → 校验 tag 与清单版本一致 → 打包 → 生成 `SHA256SUMS.txt` → 创建 GitHub Release 并挂上两个 zip |

发版的固定动作：

1. 把 `manifest.json` 与 `manifest.firefox.json` 的 `version` 一起改成 `1.0.10`（不一致或格式非法时 `package.py` 会直接报错）
2. commit 并 push，等 CI 变绿
3. `git tag -a v1.0.10 -m "OJ Timer v1.0.10" && git push origin v1.0.10`
4. 到 Release 页面直接下载 zip 上传商店

> tag 与清单版本不一致时 release 流水线会失败——这是故意的，避免出了 `v1.0.10` 却挂着旧版本包。

### Firefox 扩展 ID

`browser_specific_settings.gecko.id` 是 Firefox 的扩展唯一标识，Chrome / Edge 完全忽略这个字段。

- AMO 首次签名时会把 id 写进签名包，之后**改 id 等于换了一个扩展**：老用户收不到更新，商店里也会变成一条新记录。所以必须在第一次提交 AMO 之前定稿。
- 格式只接受两种：邮箱样式（`oj-timer@你的域名`）或 GUID。
- 本仓库用的是 GUID：`{04a8d881-cea6-42f2-a4ae-cbd6f7ad95f2}`，自造、全球唯一，不会和别人的插件撞车。
- 如果你有自己的域名，想换成可读形式，就改 `manifest.firefox.json` 里那一行；改完记得重新打包，签名前不要再动。

### 提交前检查

- [ ] 改过代码就把 `manifest.json` 与 `manifest.firefox.json` 的 `version` 一起 +1（商店不接受重复版本号）
- [ ] `node tests/run-tests.js` 全绿（CI 也会跑）
- [ ] `python scripts/package.py` 自检通过（CI 也会跑）
- [ ] Chrome Web Store：上传 chrome zip，另需至少一张截图、商店描述、权限用途说明（`storage` 存计时与历史，`alarms` 定时轮询，`notifications` 发 AC 提醒）
- [ ] Firefox AMO：上传 firefox zip；确认 `gecko.id` 已经定稿（见上一节），签名后不可更改
- [ ] 不要把签名私钥（`*.pem`）或 `web-ext-artifacts/` 提交进仓库

