# OJ Timer 项目约定

给后续 agent / 对话的入口：

- 改版本号、预发布、打标签或发布前，先读 [docs/versioning.md](docs/versioning.md)。已发布标签不可移动；预发布用 `-rc.N`；当前 main 是 `1.9.0-rc.2`（`v1.9.0-rc.2` 候选已发布，2026-12-15）。在 `1.9.0` 线上修 Bug 用下一个 `-rc.N`（当前下一序号为 `1.9.0-rc.3`）；正式版为 `1.9.0`。加入新功能时开新的 MINOR；新 MINOR 通常从 `-rc.1` 起，但已推送过的 RC 序号不复用（`v1.7.0-rc.1` 曾误发撤回，`1.7.0` 线从 `-rc.2` 起，正式版为 `1.7.0`）。
- 发布操作和同尺寸版本号被 Git 忽略的坑见 [docs/attempts/release-and-git.md](docs/attempts/release-and-git.md)。
- 改发布流程、Firefox 签名或 AMO 凭据配置前，先读 [docs/attempts/firefox-signing.md](docs/attempts/firefox-signing.md)；RC 不签名，只有正式版提交 AMO，审核慢时用 `.github/workflows/sign-firefox.yml` 补签名。
- 更新检查读仓库 `main` 分支的 `version.json`；发布正式版前按 [docs/release-version-json.md](docs/release-version-json.md) 更新并推送 `main`，`release.yml` 会校验（RC 跳过）。
- 项目本身没有构建步骤；日常验证不需要 npm install，只有 `release.yml` 的 AMO 签名步骤会临时安装 `web-ext@8`。验证命令：`node --check common.js background.js content.js popup.js`、`node tests/run-tests.js`、`python scripts/package.py`。
- `scripts/package.py` 只用运行期文件白名单；`tests/`、`scripts/`、文档和 `dist/` 不进扩展包。
- 界面控件焦点：下拉框与文本输入框（`select`、`input[type=text]`/`[type=password]`、`textarea`、`.timeField`）在鼠标点击或键盘聚焦时必须显示黑框焦点（`border-color:#fcfcfc; outline:2px solid #413f54; outline-offset:0; box-shadow: inset 0 4px 0 #696d88`），不能只写 `outline:none` 去掉默认焦点；详细规范见 `orthogonal-light-industrial-ui` 技能文档第 7 节。
- 动作按钮语义色：开始/继续蓝、暂停琥珀、检测青、完成绿、重做紫、重置黄、清空/删除红，编辑用时的铅笔蓝底白图标；动作色由 `common.js` 的 `ACTION_META.tone` / `actionTone()` / `ACTION_TONES` 提供，popup 与胶囊只切 class 并读取同一组 `--tone-*` 变量，禁用态统一灰色；黄色按钮文字为白色（阴影深棕），不要改回深色；色值与验证见 [docs/attempts/action-bar.md](docs/attempts/action-bar.md)。
- 交互 hover：下拉框与文本输入框（含 `.backupText`）hover 时加黑色外描边（2px `#413f54`），禁用/只读/聚焦时不覆盖既有状态；胶囊记录入口 `.screen` 的 hover、按下与键盘焦点都用紧贴自身边框外侧的黑色描边（2px `#413f54`，无间隙），按下同时显示按下内阴影；两者都不改变几何。设置页平台账号行等高（结构固定为标题、账号、提示三段，缺省保留占位），行间用 2px `#878fa5` 分割线，不能靠 `:last-child` 去掉最后一行，验证见 [tests/preview.html](tests/preview.html) 的 `?settingslayouttest=1`。
- 胶囊气泡等宽：胶囊的 toast（`.toast`）与确认气泡（`.confirm`）宽度固定 188px、`right:-2px`，与胶囊外框左右对齐；长文案在气泡内换行（toast 不设 `white-space: nowrap`，两者 `overflow-wrap: anywhere`），不得撑宽或水平溢出；记录面板 `.recordsPanel` 同样 188px 等宽；验证见 `tests/preview-pill.html?bubbletest=1` 与 `tests/run-tests.js` 的「界面样式约定」。
- 主导航与记录页模式：顶层只有「当前 / 记录 / 设置」三个标签；记录页标题右侧是一枚横向拨码开关 `#recordMode`（`button.modeSwitch`，`role="switch"` + `aria-checked`），默认在左=明细（`aria-checked="false"`，`.mode-detail`），点击滑到右=统计（`aria-checked="true"`，`.mode-stats`）并显示平台芯片、时间范围与图表，再点滑回明细；开关外框固定 72×24px（白框凹槽轨道 + 28×16px 凸起旋钮，`translateX(34px)`），当前档位标签深色、另一档白字，`title` 在「切换到统计」/「切换到明细」间切换；不要恢复 `.modeSeg` / `.modeBtn` 两枚按钮；统计模式滚动区 `.statsScroll` 与平台芯片栏之间留 5px（`margin-top: 5px`，`.statsSince` 的 `margin-top: 0`），滚动条不得贴住芯片栏；`#viewStats` 与统计标签已删除，模式只存内存、不写入设置；改动需同步 `tests/preview.html`（`?recordmodetest=1`、`?view=history&mode=stats`）与 `tests/run-tests.js` 的「界面样式约定」。
