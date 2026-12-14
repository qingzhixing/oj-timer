# OJ Timer 上架材料

这个目录放三套商店共用的素材、文案和审核说明。扩展包仍由
`python scripts/package.py` 生成到 `dist/`，不要把 `store/` 打进扩展包。

## 文件

| 文件 | 用途 |
| --- | --- |
| `assets/screenshot-1-now-1280x800.png` | 当前题目与自动计时 |
| `assets/screenshot-2-platform-1280x800.png` | 平台、正在解题与最近 AC |
| `assets/screenshot-3-backup-1280x800.png` | 计时数据与设置分开备份 |
| `assets/promo-small-440x280.png` | Chrome / Edge 小型宣传图 |
| `assets/promo-large-1400x560.png` | Edge 大型宣传图（可选） |
| `assets/logo-edge-300x300.png` | Edge 扩展 Logo |
| `assets/icon-128-store.png` | 96px 图形 + 16px 透明留白的 128 图标 |
| `listing-zh.md` | 中文商店文案、权限理由、数据披露、审核步骤 |
| `listing-en.md` | 英文商店文案 |
| `build_assets.py` | 从 `tests/preview.html` 重新生成截图与宣传图 |

## 三个商店分别缺什么

### Chrome Web Store

- [ ] 注册 Chrome Web Store 开发者账号并支付一次性注册费
- [ ] 上传 `dist/oj-timer-1.9.0-chrome.zip`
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
- [ ] 新建扩展并上传 `dist/oj-timer-1.9.0-chrome.zip`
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

当前策略是 **unlisted 自托管**：不上架公开列表，签名由 `.github/workflows/release.yml` 调用 `.github/scripts/amo-sign.mjs` 在打 tag 时自动完成，产物是 `dist/oj-timer-<version>-firefox.xpi`。首次 unlisted 提交会进人工审核（可能几小时到几天），`release.yml` 等 30 分钟没回来就先只发 zip；审核通过后手动运行 `Firefox 补签名` workflow（`.github/workflows/sign-firefox.yml`）把签名 xpi 补挂到 Release。最低支持 Firefox 140（`data_collection_permissions` 从 140 才有）。流程细节见 [../docs/attempts/firefox-signing.md](../docs/attempts/firefox-signing.md)。

一次性准备：

- [ ] 注册免费 Mozilla 账号（此后长期持有该 add-on 的账号）
- [ ] 开发者中心生成 API key，写入仓库 Secrets `AMO_JWT_ISSUER` / `AMO_JWT_SECRET`
- [ ] 确认 `browser_specific_settings.gecko.data_collection_permissions.required = ["personallyIdentifyingInfo", "browsingActivity"]`

每次发布核对：

- [ ] Release 里出现 `oj-timer-<version>-firefox.xpi`，且 `SHA256SUMS.txt` 含该行
- [ ] 用正式版 Firefox 安装该 xpi，无「未经验证」提示
- [ ] 预期安装时出现 Firefox 数据收集提示；文案与隐私政策已同步说明

若将来改为公开上架（listed），再补：

- [ ] 名称、摘要、描述、分类（Productivity）、MIT 许可证
- [ ] 隐私政策 URL
- [ ] 截图（1280x800 可直接使用）
- [ ] 审核说明：无远程代码、源码未压缩、无需 source upload
- [ ] 说明理由：AMO 把“传输”定义为在扩展或本机浏览器之外处理；查询提交记录会把 OJ 用户名/UID 与题目/比赛编号发给对应的 OJ，因此不能声明 `none`。扩展无开发者后端、无遥测、无分析、无出售，且只发给该 OJ（AtCoder 为公开的 kenkoooo.com API）。

## 截图重新生成

```bash
python store/build_assets.py
```

脚本会用 headless Chrome 打开 `tests/preview.html?doc=1`，截取当前、平台、
设置（滚动到“计时与记录”）三个视图，再合成 1280x800 画布。必须安装 Chrome；
Pillow 与 numpy 已在本机 Python 环境中可用。

只重新合成、不重新截图：

```bash
python store/build_assets.py --skip-capture
```

`--skip-capture` 会读取
`C:/Users/qingzhixing/AppData/Local/Temp/oj-store-now.png`、
`oj-store-platform.png`、`oj-store-settings2.png`，仅适合本机复现。

> 1.9.0 起平台页已移除，截图 2 应换成统计页：脚本里的 `capture("platform", …)` 与产物名
> `screenshot-2-platform-1280x800.png` 需要一起改成统计页（`view=stats`），并同步
> 根 README、`listing-zh.md`、`listing-en.md` 里的说明。在 DSH 沙箱下 headless Chrome
> 起不来（crashpad 报 `OpenProcess: 拒绝访问。 (0x5)`），生成素材请用普通 Windows 终端。

## 设计约束

- 画布：深色 `#23232d`，硬边网格，紫色 `#8a5cc4` 强调色。
- 不圆角、不模糊阴影；弹窗使用产品本身的浅灰蓝面板和立体倒角。
- 产品字体：中文 MiSans / 英文 OPPO Sans；素材用微软雅黑与 Segoe UI 近似。
- 截图中的版本号必须是 `v1.9.0-rc.1`，与 manifest 的 `version_name` 一致。
- 所有文案必须与实际功能一致；不要写“云端同步”“账号系统”等不存在的能力。

## 打包与提交前检查

```bash
node --check common.js background.js content.js popup.js
node tests/run-tests.js
python scripts/package.py
```

- [ ] `dist/oj-timer-1.9.0-chrome.zip` 与 `dist/oj-timer-1.9.0-firefox.zip` 都是最新构建
- [ ] Firefox 已签名 `dist/oj-timer-<version>-firefox.xpi` 随 Release 发布（仅正式版；RC 不签名，只发 zip）；若本次缺 AMO 凭据，确认日志里的未签名警告是有意为之
- [ ] 两个 zip 都包含 `LICENSE`
- [ ] Chrome 包 manifest 是 `manifest.json`；Firefox 包 manifest 是 `manifest.firefox.json` 且重命名为 `manifest.json`
- [ ] 隐私政策 URL 返回 200，内容与 manifest / 商店披露一致
- [ ] 版本号、截图版本号、商店文案一致
- [ ] 正式版：`main` 的 `version.json` 已改为本次版本；RC 不校验
- [ ] 上架成功后再把 README 的“尚未上架”改成商店链接

## 当前状态

- 版本：1.9.0-rc.1（开发中，尚未提交商店）
- 1.8.0 新增：Gist 自动同步，可选 5/15/30/60 分钟间隔，默认关闭；设置页显示下次同步时间，手动同步会重新计时。
- 截图、宣传图、Edge Logo、隐私政策、中文/英文文案已准备
- 尚未注册商店账号、尚未提交审核
- Chrome / Edge 使用同一份 Chromium 包；Firefox 使用单独 manifest 的包
- Firefox 采用 unlisted 自托管签名；`1.5.0` 的 xpi 由 `release.yml` 自动签名并挂到 Release；`1.5.1` 的签名步因 web-ext 默认 JWT 300 秒边界失败，已用 `sign-firefox.yml` 补上 xpi，并把签名脚本改为 240 秒 JWT；`1.5.2` 起统一走该脚本。仓库 Secrets 已配 `AMO_JWT_ISSUER` / `AMO_JWT_SECRET`；签名失败或超时只发布未签名 zip，不阻断发布，可用 `sign-firefox.yml` 补签名
