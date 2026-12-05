# 悬浮胶囊开关、反馈诊断与记录页统计过滤

> 日期：2026-12-05
> 状态：已实现并验证（单元测试 380、preview 测试、打包）；未发布。
> 决策来源：用户 m00945 提出三项需求；m00987 确认诊断导出与反馈入口；m01000 确认 Issue 分为 Bug / 新功能建议 / 其他问题三类，并要求所有文案让普通人能看懂。

## 目标

1. 设置页增加「显示悬浮计时胶囊」开关，默认开启。关闭后所有题目页立即隐藏胶囊，计时、轮询和记录不受影响；重新开启立即恢复。
2. 设置页增加「反馈与诊断」：一键导出脱敏的诊断 JSON，以及打开 GitHub 新建 Issue 的入口。
3. 记录页的 AC 统计只展示已启用的 OJ；全部关闭时显示一句空状态，不出现六个 0。
4. 仓库增加 3 类 GitHub Issue 表单（Bug、新功能建议、其他问题），关闭空白 Issue，并给 README、Releases、隐私说明三个入口。

## 非目标

- 不改变计时、自动暂停、AC 判定、同步和历史合并逻辑。
- 不删除或隐藏历史记录；禁用 OJ 只是不在统计行里显示。
- 不增加后台错误日志存储。诊断只读取当前已有的 sync.lastError 和计时器 lastError。
- 不自动上传诊断；导出文件由用户自己决定是否附到 Issue。
- 不修改发布流程、签名或权限。

## 行为对照

| 场景 | 现状 | 改后 |
| --- | --- | --- |
| 新装用户 | 胶囊总显示 | 胶囊默认显示（showPill 默认 true） |
| 设置页关闭胶囊 | 无此开关 | 所有已打开题目页立即隐藏胶囊 |
| 关闭后再打开 | 无此开关 | 胶囊立即回到原位置，计时状态不变 |
| 记录页有禁用的 OJ | 仍显示该 OJ 和 0 | 只显示启用 OJ |
| 六个 OJ 全禁用 | 显示六个 0 | 显示「还没有启用任何 OJ，去设置里打开一个吧」 |
| 用户想反馈问题 | 只能自己找仓库 | 设置页有「反馈问题」按钮 |
| 用户想附错误信息 | 无导出入口 | 「导出诊断信息」下载脱敏 JSON |
| 用户打开新建 Issue | 空白 Issue | 选择 Bug / 新功能建议 / 其他问题表单 |

## 实现

### 1. showPill 设置

- `common.js:8-27` 的 `DEFAULT_SETTINGS` 增加 `showPill: true`。旧安装没有该字段，`mergeSettings` 会补成 true。
- `popup.html:103` 的 notify 开关之前增加：
  - `<label class="switch"><input type="checkbox" id="showPill"><span>显示悬浮计时胶囊</span></label>`
  - 说明文字：「关闭后题目页不再显示胶囊，计时和记录不受影响。」
- `popup.js:752` 的 `renderSettings` 设置 `showPill.checked = s.showPill !== false`；`bind` 中 change 时调用 `saveSettings({ showPill: checked })`。
- `content.js` 增加 `applyPillVisibility()`：
  - 条件为 `settings.showPill !== false`。
  - 隐藏用 `host.style.setProperty("display", "none", "important")`；恢复用 `host.style.removeProperty("display")`。原因是 host 的 `all: initial !important` 会覆盖普通内联样式。
  - `buildUI` 末尾调用一次；`storage.onChanged` 的 settings 分支再调用一次。
- 胶囊隐藏不会停止计时或轮询，content 仍按原逻辑运行。

### 2. 诊断快照

- `common.js` 新增纯函数 `diagnosticsSnapshot(input)`，输入 `{ settings, timers, history, sync, manifest, browser, hasToken, now }`，输出可直接 `JSON.stringify` 的对象。
- 输出字段（全部为排障所需，且不含敏感内容）：
  - `app: "OJ Timer"`、`kind: "diagnostics"`、`version: 1`、`exportedAt`。
  - `extension`：version、version_name、是否测试版。
  - `browser`：名称、版本、User-Agent。
  - `settings`：showPill、autoPauseMinutes、pollSeconds、notify、enabledPlatforms、autoStartPlatforms、accountConfigured（只表示「是否填了账号」，不含账号值）。
  - `counts`：计时器数量、历史条数、各平台 AC 数、各状态计时器数量。
  - `timers`：每项只含 platform、status、durationMs、lastError。
  - `sync`：connected、hasToken、lastSyncAt、lastError；不含 Gist ID 或链接。
  - `errors`：同步错误与计时器错误，带 source、platform、status、message。
- 脱敏规则：
  - 不输出 cfHandle / atcoderHandle / luoguUid / leetcodeHandle / nowcoderUid / acwingUid。
  - 不输出 sync.gistId、sync.gistUrl、Token。
  - 不输出计时器或历史的 title、url、pid、key。
  - 错误文本去掉 http(s) 链接和邮箱，再截断到 300 字符。
- `popup.js` 的 `exportDiagnostics()` 读取当前 state 和 manifest，生成快照，文件名 `oj-timer-diagnostics-YYYYMMDD.json`，用现有 `download` 保存，提示「已导出诊断信息」。
- 浏览器检测：User-Agent 含 Edg/ 为 Edge，Firefox/ 为 Firefox，Chrome/ 为 Chrome，Safari/ 为 Safari，否则「其他」。

### 3. 记录页统计过滤

- `popup.js:707` 改为用 `OJ.enabledPlatformIds(state.settings)` 的返回顺序遍历；每个启用平台仍显示 AC 数（含 0）。
- 没有启用平台时，在 `#ojStats` 内放一个 `.empty` 元素，文案「还没有启用任何 OJ，去设置里打开一个吧」。
- `popup.css` 增加 `.ojStats .empty { grid-column: 1 / -1; }`。
- `OJ.platformSummary` 保持统计全部历史，避免改变导出/同步数据。

### 4. 反馈入口与 Issue 表单

- `popup.js` 顶部增加 `REPORT_URL = REPO_URL + "/issues/new/choose"`。
- 设置页「项目信息」之前增加「反馈与诊断」：
  - 按钮「导出诊断信息」id `exportDiagnostics`。
  - 按钮「反馈问题」id `reportIssue`。
  - 说明：「导出文件只包含版本、浏览器、设置开关和错误信息，不含 Token、账号、Gist 或题目内容。反馈问题会打开 GitHub，可先导出诊断信息再附上。」
- 新增 `.github/ISSUE_TEMPLATE/bug.yml`、`feature.yml`、`other.yml`、`config.yml`：
  - Bug：版本、浏览器、浏览器版本、出问题的 OJ、发生了什么、复现步骤、诊断信息（可选）、提交前确认。
  - 新功能建议：想要什么、为什么需要、和什么有关、希望支持的新 OJ（可选）、补充说明（可选）。
  - 其他问题：问题类型、你的问题、扩展版本（可选）、补充说明（可选）。
  - config：关闭空白 Issue，提供使用说明、最新版本、隐私说明三个链接。
- 所有字段标签和说明用直白中文，避免「复现路径」「环境信息」这类只有开发者熟悉的词。

## 测试

1. `tests/run-tests.js`：
   - 默认设置 `showPill === true`；`mergeSettings({})` 为 true；显式 false 保留；`sanitizeSettings` 保留 false。
   - `diagnosticsSnapshot` 已导出，包含 extension、browser、counts、timers、sync、errors。
   - 传入带账号、Gist、Token、题目标题/链接/pid/key 的 state，序列化结果不包含这些值。
   - 错误文本中的 URL 和邮箱被替换，长度受控。
   - 计时器状态计数和 AC 统计正确。
2. `tests/preview.html`：
   - 全启用时记录页仍显示六个 OJ（保持现有 tabtest）。
   - 只启用 Codeforces / 洛谷时，统计行只显示这两个，数字正确。
   - 全禁用时显示空状态，且跨满三列。
   - 设置页 showPill 默认勾选；取消勾选会发 settings:save。
   - 「导出诊断信息」按钮触发下载，文件名与内容为 diagnostic JSON。
   - 「反馈问题」按钮打开 `https://github.com/qingzhixing/oj-timer/issues/new/choose`。
3. 内容脚本胶囊可见性做手工/浏览器冒烟；纯逻辑由 showPill 合并测试覆盖。
4. YAML 用 Python `yaml.safe_load` 校验结构，并检查每个 form 的 id 唯一、必填字段存在。

## 版本与发布

这是新功能，按 `docs/versioning.md` 属于 MINOR：发布时开 `1.7.0-rc.1`。本次实现不直接改版本号、不提交 AMO；等内容验证完再由发布任务统一升版。

## 风险

- 用户关掉胶囊后忘记怎么打开：说明文字明确指向设置页，且开关默认开启。
- 诊断被误认为会上传：按钮文案和说明都强调只导出本地文件，由用户自己附到 Issue。
- 错误文本仍可能包含题目标题：脱敏只保证不主动输出 title/url/pid；错误文本按 URL/邮箱清洗并截断，若发现仍含题目信息再补规则。
- Issue 表单 YAML 不被 GitHub 接受：提交前用解析器和 GitHub 字段规则检查。
- 统计过滤后用户以为记录丢了：说明只影响统计展示，历史仍在数据里。

## 验证

- `node --check common.js background.js content.js popup.js`
- `node tests/run-tests.js`
- 用系统 Chrome headless 跑 `tests/preview.html` 的 statstest / feedbacktest
- `python scripts/package.py`
- 用 Chrome 加载扩展，打开一个题目页，切换 showPill 验证胶囊即时显示/隐藏
