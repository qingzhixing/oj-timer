# OJ Timer 上架材料

这个目录放三套商店共用的素材、文案和审核说明。扩展包仍由
`python scripts/package.py` 生成到 `dist/`，不要把 `store/` 打进扩展包。

## 文件

| 文件 | 用途 |
| --- | --- |
| `assets/screenshot-1-now-1280x800.png` | 当前题目与自动计时 |
| `assets/screenshot-2-stats-1280x800.png` | 统计、每日节奏与平台分布 |
| `assets/screenshot-3-sync-1280x800.png` | 跨设备同步与导出分析数据 |
| `assets/promo-small-440x280.png` | Chrome / Edge 小型宣传图 |
| `assets/promo-large-1400x560.png` | Edge 大型宣传图（可选） |
| `assets/logo-edge-300x300.png` | Edge 扩展 Logo |
| `assets/icon-128-store.png` | 96px 图形 + 16px 透明留白的 128 图标 |
| `assets/en/` | 英文版截图、宣传图与图标（结构与 `assets/` 相同） |
| `listing-zh.md` | 中文商店文案、权限理由、数据披露、审核步骤 |
| `listing-en.md` | 英文商店文案（素材用 `assets/en/`） |
| `build_assets.py` | 从 `tests/preview.html` 重新生成中英文截图与宣传图 |

## 三个商店分别缺什么

### Chrome Web Store

- [ ] 注册 Chrome Web Store 开发者账号并支付一次性注册费
- [ ] 上传 `dist/oj-timer-1.12.0-chrome.zip`
- [ ] 商店名称、简短说明、详细说明（用 `listing-zh.md`）
- [ ] 至少 1 张、最多 5 张 1280x800 截图（本目录 3 张）
- [ ] 440x280 小型宣传图
- [ ] 128x128 图标（包内 `icons/icon128.png`；如审核要求留白，使用 `assets/icon-128-store.png`）
- [ ] 隐私政策 URL：https://qingzhixing.github.io/oj-timer/privacy.html
- [ ] 单一用途说明
- [ ] 每项权限的理由（storage / alarms / notifications / clipboardWrite / host_permissions）
- [ ] 远程代码：否
- [ ] 数据使用披露与 Limited Use 认证
- [ ] 审核测试说明（`listing-zh.md` 末尾）

### Microsoft Edge Add-ons

- [ ] 注册 Microsoft Partner Center 账号
- [ ] 新建扩展并上传 `dist/oj-timer-1.12.0-chrome.zip`
- [ ] 可用性：Public；市场默认全部
- [ ] 分类：Productivity
- [ ] 商店列表：描述、截图（最多 6 张，1280x800 可用）
- [ ] 扩展 Logo：1:1，推荐 300x300（`assets/logo-edge-300x300.png`）
- [ ] 小型宣传图 440x280；大型宣传图 1400x560（可选）
- [ ] 隐私：单一用途、权限理由、远程代码否、数据使用认证
- [ ] 隐私政策 URL
- [ ] 认证测试说明（`listing-zh.md` 末尾）
- [ ] 提交前填写 Certification notes

### Firefox AMO

当前策略是 **listed 公开上架（首次手动，之后自动）**：现有 unlisted add-on 的首次 listed 上传由维护者完成——在 AMO Developer Hub 用现有 add-on（不要新建）上传 `dist/oj-timer-1.10.0-firefox.zip`，在版本上传窗口把发布方式从 **On your own (unlisted)** 改为 **On this site (listed)** 并填写商店信息；首次 listed 版本和后续正式版都要人工审核，审核通过后用户可在 AMO 搜索安装并由 AMO 自动更新。

之后的正式版（`-rc.N` 不提交）由 `.github/workflows/release.yml` 调用 `.github/scripts/amo-sign.mjs` 自动提交到 AMO listed：脚本先带 JWT 查该版本是否存在（首次手动上传或重复运行则跳过），再匿名查 add-on 是否已公开上架（尚未上架则跳过），并把结果写入 `build/signed/.amo-sign-status`；通过才用 `web-ext` 提交 `listed` 版本，最多等 30 分钟。审核常超过 30 分钟，此时 Release 只发未签名 zip；审核通过后手动运行 `Firefox 补签名` workflow（`.github/workflows/sign-firefox.yml`，`submit=false`）把 AMO 已签名的 xpi 补挂到 Release。最低支持 Firefox 140（`data_collection_permissions` 从 140 才有）。流程细节见 [../docs/attempts/firefox-signing.md](../docs/attempts/firefox-signing.md)。

一次性准备：

- [ ] 注册免费 Mozilla 账号（此后长期持有该 add-on 的账号）
- [ ] 开发者中心生成 API key，写入仓库 Secrets `AMO_JWT_ISSUER` / `AMO_JWT_SECRET`
- [ ] 确认 `browser_specific_settings.gecko.data_collection_permissions.required = ["personallyIdentifyingInfo", "browsingActivity", "authenticationInfo"]`

每次发布核对：

- [ ] Chrome：`dist/oj-timer-1.12.0-chrome.zip` 是最新构建且 `manifest.version_name` 与截图版本号一致
- [ ] Firefox：未签名 `dist/oj-timer-1.12.0-firefox.zip` 是最新构建；正式版由 CI 自动提交 listed（或首次已手动上传）；Release 是否含 `oj-timer-<version>-firefox.xpi` 取决于审核是否完成
- [ ] 如果 CI 日志显示 `skipped:`，确认是「版本已存在（首次已手动上传或重复运行）」或「add-on 尚未公开上架」；这是预期跳过，不是失败
- [ ] 审核通过后如 Release 尚无 xpi，运行 `Firefox 补签名` workflow（tag 填对应版本，`submit=false`）附上 `oj-timer-<version>-firefox.xpi`，确认 `SHA256SUMS.txt` 含该行
- [ ] 用正式版 Firefox 安装已签名的 xpi（或从 AMO 安装已上架版本），无「未经验证」提示
- [ ] 预期安装时出现 Firefox 数据收集提示；文案与隐私政策已同步说明（数据收集三项）

首次公开上架（listed）上传清单：

- [ ] AMO 路径：Developer Hub → My Add-ons → OJ Timer → Manage Status & Versions → Upload a New Version → 顶部 Change → 选择 **On this site (listed)**（不要重新 Submit a New Add-on，会报 `Duplicate add-on ID found`）
- [ ] 上传 `dist/oj-timer-1.10.0-firefox.zip`（不是 xpi）
- [ ] 名称、摘要、详细说明、支持链接、隐私政策 URL、许可证（MIT）按 `listing-zh.md` / `listing-en.md` 填写
- [ ] AMO Add-on URL 建议用 `oj-timer`（上传时在 Describe Add-on 里确认可用；若被占用再换）
- [ ] 分类选 **Alerts & Updates**（AMO 当前没有 Productivity；第二分类可选 **Web Development**）
- [ ] 截图用 `assets/screenshot-1-now-1280x800.png`、`assets/screenshot-2-stats-1280x800.png`、`assets/screenshot-3-sync-1280x800.png`（1280x800 可直接上传）
- [ ] 审核说明：无远程代码、源码未压缩、无需 source upload；不收集遥测、无开发者后端
- [ ] 数据披露理由：AMO 把“传输”定义为在扩展或本机浏览器之外处理。查询提交记录会把 OJ 用户名/UID 与题目/比赛编号发给对应 OJ（AtCoder 为公开的 kenkoooo.com API），因此需要 `personallyIdentifyingInfo` 与 `browsingActivity`；启用跨设备同步后，可选 GitHub Token 会随请求发送给 `api.github.com`，因此还需要 `authenticationInfo`。Token 只保存在本机，不会写入 Gist。启用 clist 难度后，由题目规范 URL 映射的查询正则（含必要的等价 URL 形式）与用户填写的 clist 用户名/API Key 会发送给 `clist.by` 仅用于查询难度评分；不发送题目标题、计时数据、历史用时或其他设置。clist 用户名与 API Key 只保存在本机，不进入备份、同步、诊断或分析数据导出；难度缓存条目（题目 URL、评分、状态、抓取时间）会随用户主动的 Gist 同步写入私有 Gist，仅含缓存、不含凭据。点击「导出分析数据」时只在用户本机生成所选范围的统计、预计算分析与记录 JSON，不会自动上传。

## 截图重新生成

```bash
python store/build_assets.py
```

脚本会同时生成中文（`store/assets/`）与英文（`store/assets/en/`）素材：用 headless Chrome 打开 `tests/preview.html?doc=1`，中文用 `lang=zh-CN`，英文用 `lang=en`，截取当前、记录页统计模式、设置（中文滚动到“计时与记录”，英文滚动到 “Timer & records”）三个视图，再合成 1280x800 画布与中英文宣传图。必须安装 Chrome；Pillow 与 numpy 已在本机 Python 环境中可用。只生成一种语言：`python store/build_assets.py --lang zh` 或 `--lang en`。

只重新合成、不重新截图（仅中文）：

```bash
python store/build_assets.py --lang zh --skip-capture
```

`--skip-capture` 会读取
`C:/Users/qingzhixing/AppData/Local/Temp/oj-store-now.png`、
`oj-store-stats.png`、`oj-store-settings2.png`，仅适合本机复现。

## 设计约束

- 画布：深色 `#23232d`，硬边网格，紫色 `#8a5cc4` 强调色。
- 不圆角、不模糊阴影；弹窗使用产品本身的浅灰蓝面板和立体倒角。
- 产品字体：中文 MiSans / 英文 OPPO Sans；素材用微软雅黑与 Segoe UI 近似。
- 英文素材与中文素材同一版式，文案为英文；版本号由 `build_assets.py` 的 `VERSION` 统一生成（当前是 `v1.12.1`；Chrome 包由 `version-name.txt` 注入 `version_name=1.12.1-rc.2`，Firefox 包不含 `version_name`）。
- 所有文案必须与实际功能一致；不要写“云端同步”“账号系统”等不存在的能力。

## 打包与提交前检查

```bash
for f in common*.js polling.js background*.js content*.js popup*.js; do node --check "$f" || exit 1; done
node tests/run-tests.js
python scripts/package.py
```

- [ ] `dist/oj-timer-1.12.0-chrome.zip` 与 `dist/oj-timer-1.12.0-firefox.zip` 都是最新构建
- [ ] Firefox 正式版：`release.yml` 按 listed 自动提交或按预期跳过；若 30 分钟内未返回 xpi，审核通过后用 `sign-firefox.yml`（`submit=false`）补挂；RC 不签名，只发 zip
- [ ] 首次 listed 上传（已完成）：1.10.0 已由维护者手动提交并切到 On this site，已于 2026-12-20 通过审核并公开上架；后续版本由 CI 自动提交 listed，30 分钟内未返回 xpi 时用 `sign-firefox.yml`（`submit=false`）补挂
- [ ] 两个 zip 都包含 `LICENSE`
- [ ] 两个 zip 内的 `manifest.json` 都由仓库根共用清单按目标浏览器剔除对方专用字段生成；包内同名
- [ ] 隐私政策 URL 返回 200，内容与 manifest / 商店披露一致
- [ ] 版本号、截图版本号、商店文案一致
- [ ] 正式版：`main` 的 `version.json` 已改为本次版本；RC 不校验
- [ ] 上架成功后再把 README 的“尚未上架”改成商店链接

## 当前状态

- 版本：1.12.1-rc.2（候选已于 2026-12-21 发布 GitHub prerelease，无 xpi；1.12.1-rc.1 已于 2026-12-21 发布 GitHub prerelease，无 xpi；核心版本 1.12.1；上一个正式版 1.12.0 已于 2026-12-20 发布，含已签名 xpi，AMO listed 自动提交成功、1.12.0 已公开上架；核心版本 1.12.0；1.12.0-rc.2 已于 2026-12-20 发布 GitHub prerelease，无 xpi；1.12.0-rc.1 已于 2026-12-20 发布 GitHub prerelease，无 xpi；1.11.0 正式版已于 2026-12-20 发布，含已签名 xpi，AMO listed 自动提交成功、1.11.0 已公开上架；1.11.0-rc.3 已于 2026-12-18 发布 GitHub prerelease，无 xpi；Chrome 与 Edge 商店已提交 1.12.1（Edge 状态 In review、预计 7 个工作日；Chrome 首次上传因英文描述超 132 字符被拒，1.12.1-rc.2 已缩短描述）；1.11.0-rc.2 已于 2026-12-18 发布 GitHub prerelease，无 xpi；1.11.0-rc.1 已于 2026-12-17 发布，prerelease、无 xpi；1.10.1 正式版已于 2026-12-17 发布，AMO listed 自动提交因 add-on 尚未公开上架跳过，Release 暂无 xpi；1.10.1-rc.1 已于 2026-12-17 发布；1.10.0 正式版已于 2026-12-17 发布，Firefox AMO listed 1.10.0 已于 2026-12-20 通过审核并公开上架）
- 1.12.0 新增与修复：clist 凭据改为单框粘贴「用户名:API Key」并逐行显示状态，保存后输入框锁定、清除凭据后可重新设置；修复 clist 平台 URL 匹配（Codeforces 三形态、Luogu/LeetCode archive URL）；仅 Rating 数字使用白字与档位色 Y 轴硬阴影（标题保持原样）；难度缓存纳入 Gist 同步（仅缓存条目，凭据与运行态仍排除）；设置页新增「导出分析数据」（7/14/30/60/90 天、半年、1 年、全部，默认 7 天；下载/复制 JSON，无提示词，含所选范围的统计、预计算分析与逐条 AC 记录及已缓存难度评分，过滤空分桶）
- 1.12.0-rc.1 新增：clist 难度标注——后台统一请求 clist.by 并按 ≥8 秒间隔限速，持久缓存 7 天、最多 5000 条；弹窗当前题与记录行按 7 档难度着色并显示 rating；设置页保存 clist 用户名与 API Key（仅本机明文，不进备份、同步或诊断），弹窗只读后台缓存、不直接请求；新增 clist.by 主机权限与隐私说明
- 1.11.0-rc.1 新增：界面内置简体中文与英文并自动跟随浏览器语言（其他语言回退英文）；运行期全部用户可见文案、平台元数据与清单名称/描述本地化；同步摘要改为结构化本地化存储；新增英文 README、英文商店文案与 `store/assets/en/`
- 1.11.0-rc.3 修复：设置页与统计栏的下拉框、输入框在鼠标悬停同排说明文字时也会触发黑色 hover 描边；现移除 `label` 关联，仅悬停控件本身时触发描边，无障碍名称由 `aria-labelledby` 保留
- 1.11.0-rc.2 新增与修复：设置页语言默认 `auto` 自动跟随浏览器，可手动选 English / 简体中文（选项用母语名称，防止误切换后看不懂），手动选择持久化并同步到后台与内容脚本；英文模式开关标签缩小字号并取消字距，避免 `Details` 在 96px 拨码开关内贴边
- 1.10.1 修复：胶囊本题记录面板重绘前先清空标题与列表，避免 AC 后 history 更新时重复追加标题、题号和记录行
- 1.10.0 新增与修复：跨设备同步包含设置，按最近修改时间以较新一方为准；Firefox 弹窗滚动条改用自绘常显滚动条；统一下拉框样式；Firefox 清单不再包含 version_name；Firefox 数据收集声明补 `authenticationInfo`（GitHub Token）；AMO 从 unlisted 改为 listed 自动提交（首次 1.10.0 手动上传，已有版本或尚未上架自动跳过）
- 截图、宣传图、Edge Logo、隐私政策、中文/英文文案已准备（截图版本 v1.12.1）
- Chrome/Edge 尚未注册商店账号、尚未提交审核；Firefox 已有 add-on（`9ff86a33a14a4d6ca905`）：1.10.0 已通过现有 add-on 的 Upload a New Version 切到 listed 并提交，已于 2026-12-20 通过审核并公开上架（线上仅此一版），不要新建；1.10.1 从未上传 AMO，不再单独上传（1.11.0 已包含其修复）；1.11.0-rc.2 已于 2026-12-18 发布 GitHub prerelease，无 xpi；1.11.0-rc.3 已于 2026-12-18 发布 GitHub prerelease，无 xpi；1.12.0 正式版已于 2026-12-20 发布，由 CI 自动提交 AMO listed 成功、已公开上架并返回已签名 xpi；1.12.0-rc.2 已于 2026-12-20 发布 GitHub prerelease（无 xpi，RC 不提交 AMO）；1.12.0-rc.1 已于 2026-12-20 发布 GitHub prerelease（无 xpi）；1.11.0 正式版已于 2026-12-20 由 CI 自动提交 AMO listed 成功、已公开上架并返回已签名 xpi；Chrome 与 Edge 已提交 1.12.1（Edge In review；Chrome 修正描述后待重新上传）
- Chrome / Edge 使用同一份 Chromium 包；两个 zip 的 `manifest.json` 都由仓库根共用清单按目标浏览器生成
- Edge 自动上传：`.github/workflows/edge-upload.yml` 仅支持手动触发，仓库变量 `EDGE_UPLOAD` 严格等于 `on` 才会真正提交，`release.yml` 暂不提交 Edge；细节见 [../docs/attempts/edge-store.md](../docs/attempts/edge-store.md)
- Firefox 历史：`1.5.0` 的 xpi 由 `release.yml` 自动签名并挂到 Release；`1.5.1` 的签名步因 web-ext 默认 JWT 300 秒边界失败，已用 `sign-firefox.yml` 补上 xpi，并把签名脚本改为 240 秒 JWT；`1.5.2` 起统一走该脚本；`1.3.3` 到 `1.9.1` 一直为 unlisted；1.10.0 由维护者首次手动提交 listed，已于 2026-12-20 通过审核并公开上架，`v1.10.0` Release 的 AMO 自动提交因版本已存在按设计跳过，只发未签名 zip；`v1.10.1` Release 的 AMO 自动提交因 add-on 尚未公开上架（匿名查询 HTTP 401）跳过，只发未签名 zip，1.10.1 不再单独上传、由 1.11.0 覆盖；`v1.11.0` Release 的 AMO listed 自动提交成功、已公开上架并产出已签名 xpi；`v1.12.0` Release 同样 AMO listed 自动提交成功、已公开上架并产出已签名 xpi。仓库 Secrets 已配 `AMO_JWT_ISSUER` / `AMO_JWT_SECRET`；签名失败或超时只发布未签名 zip，不阻断发布，可用 `sign-firefox.yml` 补签名
