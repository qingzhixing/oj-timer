# 记录页统计视图与同题记录设计

- 日期：2026-12-14（修订至 2026-12-15；修订 22：胶囊记录入口 `.screen:active` 只保留外描边，不再改内部阴影（删除 `--bevel-pressed`，不做按压凹凸特效）；修订 21：记录页明细内容包进独立滚动区 `#detailScroll`，明细与统计模式的 `#viewHistory` 都固定页头、`overflow: hidden; padding-right: 0`，滚动条只从页头下方开始、不伸进切换开关，模式切换或滚动时开关不再左右移动；修订 20：记录页页头去掉 `#historyHint` / `HISTORY_HINTS` 说明文字，拨码开关移到最右侧并加大为 96×32px（旋钮 40×24px、`translateX(46px)`、标签 46×24px），轨道按明细蓝 `#2b5a84` / 统计紫 `#5e3a8e` 分色，旋钮 180ms 滑动、背景与标签 180ms 过渡（`prefers-reduced-motion` 关闭），`.statsScroll` 顶部内缩 4px 让时间范围下拉 hover/focus 黑框不被上沿裁切；修订 19：记录页「明细 / 统计」两枚按钮改为单枚横向拨码开关（`#recordMode`，`role="switch"` + `aria-checked`，72×24px，旋钮 `translateX(34px)` 在左=明细 / 右=统计两档间切换；原 `.modeSeg` / `.modeBtn` 删除）；修订 18：胶囊 toast 与确认框改为固定宽 188px（`width: 188px; right: -2px`），与胶囊外框左右对齐，长文案在气泡内换行；修订 17：记录页「明细 / 统计」改为两枚独立 mini 实体按钮（`.btn.mini.modeBtn`，选中按下、另一枚弹起，外框尺寸不变），统计滚动区 `.statsScroll` 增加 `margin-top: 5px`、`.statsSince` 的 `margin-top` 归 0，让滚动条与平台芯片栏之间留出 5px 间隙；修订 16：顶层导航只保留「当前 / 记录 / 设置」三个标签，记录页页头新增「明细 / 统计」切换（默认明细）；原统计标签与 `#viewStats` 移除，统计内容并入 `#viewHistory` 的统计模式（`#viewHistory.mode-stats`），平台芯片、时间范围与图表只在统计模式出现；模式与统计选择只存内存；修订 15：胶囊记录入口 `.screen` 的 hover/按下/键盘焦点黑描边紧贴自身边框外侧（`outline-offset: 0`，无间隙）；修订 14：hover 外描边由白改黑，输入框/下拉框与胶囊记录入口统一使用 `#413f54`；修订 13：黄按钮文字改白字、胶囊时间悬停/按下描边、下拉框与文本输入框加 hover 白描边、设置页平台账号行等高且分割线加粗为 2px `#878fa5`；修订 12：重置由红改黄、编辑用时铅笔改蓝底白图标、记录页页头补「每条 AC 一行 · 绿色为本题最快」；修订 11：动作按钮全彩，弹窗与胶囊共用色调变量；修订 10：统计页时间范围移入滚动区、消除柱状图日期轴溢出与记录页「已 AC」残留；修订 9：完成按钮顶面内部包边由 `#7bd98f` 调暗为 `#55ad6b`，弹窗、胶囊图标与确认按钮一致；修订 8：PB 绿由 `#2fa84c` 加深为 `#1f7a38`；危险动作（重置/清空/删除记录及确认）统一红色，手动完成（标记 AC）及确认为绿色，胶囊图标与确认按钮同步；共享动作元数据新增 `success` 与 `actionTone()`；修订 7：统计页时间范围下拉补上黑框点击焦点，表单下拉框与文本输入框统一焦点框规范并写入 UI 规范文档；修订 6：PB 记录页与胶囊最快一条改为绿色加粗无阴影、胶囊去掉第 6 个记录按钮改为点击时间展开、面板与胶囊等宽 188px、统计页滚动条移入内容容器不再挤占芯片、二级标签与内容间距加大；修订 5：按验收反馈去掉统计页「最近刷新 PB」；记录页不合并同题，每条 AC 一行、同题最快一条带 PB 标记；容量策略为「本机全留、Gist 最近 3000 条 + 提醒」）
- 状态：已实施（含修订 22，记录/统计合并方案 1）
- 参与者：用户（qingzhixing）、lead

## 背景

设计开始时弹窗只有四个页签：当前 / 记录 / 平台 / 设置。「记录」页是各 OJ 已 AC 数 + 正在解题 + 最近 40 条 AC 流水；没有时间维度统计，也没有按题聚合。「平台」页很少被使用。此后先撤掉平台页、加入统计页；修订 16 又把统计页并入记录页，当前顶层只有 当前 / 记录 / 设置。

用户想要：在弹窗内查看最近练得怎么样的统计；同一题的历史记录能在弹窗里看到、也能在胶囊里点击时间展开；在两者之上提供 personal best。

## 目标

1. 把「记录」与「统计」合并在同一页：顶层只保留「当前 / 记录 / 设置」三个标签，记录页页头用「明细 / 统计」切换，默认明细；统计内容与筛选只在统计模式出现（修订 16）。
2. 统计模式支持全部平台合计与逐平台查看，时间窗 24 小时、3 天、7 天、14 天、30 天、3 个月、半年、1 年、全部。
3. 记录页每条 AC 一行，同题最快一条在行内以绿色加粗标出 PB；胶囊不新增按钮，点击时间展开同题记录。
4. 每题 PB = 该题所有 AC 事件里用时最短的一次，在记录页与胶囊中展示。
5. 平台页撤掉，其「该平台最近 AC」并入记录页的统计视图；正在解题仍只在明细模式。

## 非目标

- 不记录未 AC 的尝试（WA / TLE / 取消 / 重置），历史仍只存 AC 事件。
- 不改计时、AC 检测、同步协议与存储结构；统计全部由现有 `history` 现算，零迁移。
- 不引入图表库或 canvas；柱状图用 div + CSS。
- 不做记录页模式与统计选择的服务端/跨设备偏好同步；模式（明细/统计）、平台与时间窗只存内存。
- 不改变芯片拖拽排序的行为，只把它从平台页搬到记录页的统计模式（「全部」芯片固定首位、不参与拖拽；其余沿用现有 `platformOrder` 持久化通路）。

## 术语

- **AC 事件**：`state.history` 里的一条记录 `{key, platform, pid, title, url, durationMs, acAt, updatedAt, manual}`。
- **同题记录**：同一 `key` 的全部 AC 事件。
- **PB**：同题记录中 `durationMs` 最小的一次。
- **明细模式 / 统计模式**：记录页页头切换的两种内容。默认明细；统计模式才显示平台芯片、时间范围与图表，明细模式隐藏这些筛选与统计内容。模式只存内存，每次打开弹窗回到明细。
- **时间窗**：统计模式当前选中的时间范围，默认 7 天。
- **当前连续**：按当前平台选择的全量历史，截至今天（或昨天）连续有 AC 的天数。

## 方案

考虑过三条路：

- **A. 汇总压在记录页顶部**：改动最小，但记录页会变长，统计只能做一行数字。
- **B. 新增独立统计页签，平台页保留**：空间充足，但导航变 5 个，356px 下挤。
- **C. 拆「记录/统计」，平台页并入统计**：用户提出；导航仍是 4 个，统计有独立空间，平台页的内容不会丢。后续被修订 16 取代。
- **D.（修订 16 采纳，即样张方案 1）记录页内「明细 / 统计」切换**：顶层只留 当前 / 记录 / 设置；记录页页头右侧放一枚横向拨码开关（修订 19；修订 20 加大为 96×32px 并靠右），默认明细，切到统计才显示平台标签、时间范围和图表；不压缩现有空间，筛选只在统计模式出现，不干扰改用时、删记录。

选 D 的原因：保留 C 的全部统计内容与平台芯片拖拽，同时让顶层导航回到 3 个标签；平台和时间筛选只在统计模式出现，日常改用时、删记录不被干扰，改动成本低。

## 信息架构

### 记录页

- 页头模式切换：页头只有标题「记录」和靠右的单枚横向拨码开关 `#recordMode.modeSwitch`（`button`，`role="switch"`，`aria-checked="false"` 默认在左=明细，`true` 在右=统计，`title` 分别为「切换到统计」/「切换到明细」），二者垂直居中（`#viewHistory .viewHead { align-items: center; }`、开关 `margin-left: auto`），不再有 `#historyHint` / `HISTORY_HINTS` 说明文字；外框固定 96×32px、白框凹槽轨道，内部 40×24px 凸起旋钮（`left: 3px; top: 2px`，外测 5×4），开启时 `transform: translateX(46px)`；两枚 46px 宽、24px 高的 12px 标签「明细」「统计」。轨道按档位分色：明细（`false`）背景 `#2b5a84`、内阴影 `inset 0 4px 0 #283a4e`、hover `#326b9d`；统计（`true`）背景 `#5e3a8e`、内阴影 `#382b4a`、hover `#7b4fb4`；当前档位标签 `#3f4152` 无阴影，另一档白字 `#f2f2f2` 带深色文字阴影。旋钮位移 `180ms cubic-bezier(0.23, 1, 0.32, 1)`，轨道背景/内阴影与标签颜色 `180ms ease` 过渡；`@media (prefers-reduced-motion: reduce)` 下三者过渡均关闭。`#viewHistory` 默认 `mode-detail`，统计模式加 `mode-stats`。`setHistoryMode(mode)` 切 class、`aria-checked` / `title`，变化时重置 `.detailScroll` 与 `.statsScroll` 的 `scrollTop`；点击整枚开关在明细/统计间切换。
- 明细内容（默认）：
- 正在解题（沿用 `activeList`）。
- 最近 AC（沿用 `histList`，40 条）：每条 AC 一行，不再合并同题也不展开；编辑/删除沿用。同题多次 AC 时最快一条的用时用绿色加粗显示（无阴影、不写字），带 `title` 说明 PB；只有 1 条不标 PB。
- 移除 `#ojStats` 网格（移入统计模式）；页头去掉残留的「已 AC」标记，只保留记录数。
- 页头与明细内容分开滚动：页头固定，明细节点（两个分区标题、`#activeList`、`#histList`）包在 `#detailScroll.detailScroll.detailOnly` 内；`.detailScroll` 为 `flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 5px; padding: 0 3px 0 0; overflow-y: auto`，子项 `flex-shrink: 0`。滚动条只从页头下方开始，不占页头宽度、不伸进切换开关；`#viewHistory.mode-detail, #viewHistory.mode-stats` 均为 `gap: 0; overflow: hidden; padding-right: 0`（修订 21）。

### 记录页 · 统计模式

`#statsNav` 与 `#statsScroll` 位于 `#viewHistory` 内，带 `.statsOnly`；明细节点（含 `#detailScroll`）带 `.detailOnly`。明细模式隐藏统计节点，统计模式隐藏明细节点；原 `#viewStats` 已删除。布局（2026-12-15 起）：页头与平台芯片栏 `.statsNav` 固定在内容区上方、不进入滚动容器；滚动条只出现在下方内容区（明细为 `.detailScroll`，统计为 `.statsScroll`），不再挤占二级芯片宽度，也不进入页头；`.statsScroll` 与芯片栏之间留 5px 间隙，滚动条不贴住芯片栏；`.statsScroll` 顶部内缩 4px（`padding: 4px 3px 0 0`），时间范围下拉 hover/focus 的 2px 黑色外描边完整显示、不被上沿裁切（修订 20）。时间范围下拉 `label.statsSince` 放进 `.statsScroll` 顶部、三格数字之前，随内容一起滚动；原来的固定控件条 `.statsBar` 已删除，不再有悬浮效果和分割线下方残留空白。`.statsScroll` 的每个子项 `flex-shrink: 0`，柱状图按自然高度显示，日期轴不会溢出压住下方区块。

1. 平台：`#statsNav` 内「全部」芯片（固定首位、不可拖拽）+ 已启用平台芯片，顺序取 `platformOrder`，可拖拽改序并即时持久化（复用现有芯片拖拽与 `saveChipOrder` 通路）；样式复用现有 `.pchip`。芯片左对齐（`justify-content: flex-start`），按芯片数量（`nav.dataset.chipCount`）放宽 `max-width`：1 枚 108px、2 枚 100px、其余 96px；「全部」芯片用 `OJ.gemSvg("other")` + 「全部」文字。
2. 时间窗：`.statsScroll` 顶部的 `#statsSince` 下拉，选项 `24 小时 / 3 天 / 7 天 / 14 天 / 30 天 / 3 个月 / 半年 / 1 年 / 全部`，默认 `7 天`；聚焦时沿用黑框焦点规范。

下方数字、柱状图、平台分布与最近 AC 继续放在 `.statsScroll` 内（`flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 5px; padding: 4px 3px 0 0; overflow-y: auto`）。`#viewHistory.mode-detail, #viewHistory.mode-stats` 为 `gap: 0; overflow: hidden; padding-right: 0`。`.statsNav` 设 `margin-top: 5px`，`.statsScroll` 设 `margin-top: 5px`，`.statsSince` 设 `margin-top: 0`，拉开二级标签与内容的间距，同时让滚动条起点离开芯片栏；顶部 4px 内边距给下拉的 2px 黑色外描边留出空间。

内容：

- 三格数字：AC 次数 / 总用时 / 平均每次 AC。
- 一行小字：独立题目 N · 当前连续 N 天。
- 柱状图（分桶见下），每根柱 `title` 显示日期与次数；全零时显示空态文案。
- 仅「全部平台」：平台分布条（窗口内 AC 次数降序）。（修订 4：原「最近刷新 PB」区块按验收反馈移除。）
- 仅选中某平台：该平台的数字与柱状图 + 该平台最近 20 条 AC（复用记录页行组件）；无记录时显示空态。

记录页模式与统计选择状态（平台、时间窗）只存内存：模式默认明细，平台/时间窗默认「全部平台 + 7 天」，每次打开弹窗重置；不写入 `ui`/`settings`。

### 胶囊

- 动作栏保持 5 个按钮（沿用 `OJ.Timer.actionSpecs`），不再新增记录按钮，因此 `tests/preview-pill.html` 无需手工补按钮。

- 数据来源：点击时调用 `OJ.readState()` 取 `history`（content script 现已只在 `watchJudgePage` 里读一次，不常驻 `history`）。
- 面板打开期间 `history` 变化要重绘：给现有 `storage.onChanged` 监听器（content.js:632-643，目前只处理 `settings`/`timers`）补 `changes.history` 分支，面板开着就重读并重绘。
- 面板用 `position: absolute` 挂在 host 内（absolute 子元素不参与 `host.offsetWidth/offsetHeight`，避免拖拽钳制被撑大）：默认在胶囊上方 `bottom: calc(100% + 6px)`，上方空间不足时翻到下方；面板宽度 188px 与胶囊等宽，`right: -2px` 使面板外缘与胶囊外缘对齐（定位包含块是 `.pill` 的 padding box）；左右按 `pill.getBoundingClientRect()` 钳制在视口内。
- 胶囊 toast（`.toast`）与确认框（`.confirm`）同样固定宽 188px、`right: -2px`，与胶囊外框左右对齐；toast 去掉 `white-space: nowrap`，两者加 `overflow-wrap: anywhere`，长文案在气泡内换行，不得撑宽或水平溢出（修订 18）。
- 时间区 `.screen` 的按下态只保留紧贴边框的 2px 黑色外描边（`outline: 2px solid #413f54; outline-offset: 0`），不再改内部阴影，`--bevel-pressed` 已删除；基础态仍为 `box-shadow: var(--bevel-sunken)`（修订 22）。
- `onPointerDown`（content.js:292-301）除 `button` 外还要排除面板区域（`e.target.closest(".recordsPanel")`）；点击时间区 `.screen` 与拖动区分：pointerdown 只记录起点，pointermove 位移超过 3px 才进入拖动并移动胶囊，pointerup 时若未拖动且起点在 `.screen` 上则开关面板，拖动则不触发开关。
- 内容：题名（单行截断）、平台 · pid、`N 次 AC · 最快 12:04`（不再出现「PB」字样）、最近 5 条（日期、用时；最快一条用时绿色加粗，不再加 PB 文字徽标）。
- 关闭：再次点击时间、点面板外、Esc；无记录时显示「还没有 AC 记录」。
- 时间区 `.screen` 保持 `span`（避免参与按钮网格与拖拽判定），加 `role="button"`、`tabindex="0"`、`aria-expanded`/`aria-controls`，Enter/Space 开关面板；面板为 `role="region"` + `aria-label`。

## 统计口径

- **AC 次数**：窗口内记录条数。
- **独立题目**：窗口内按 `key` 去重后的数量。
- **总用时**：窗口内 `durationMs` 之和；非数字或负数按 0 计（缺失值只可能来自旧数据/同步/导入，`pushHistory` 调用点已用 `dur != null` 拦截）。
- **平均每次 AC**：总用时 ÷ AC 次数；AC 次数为 0 时显示 `--`。
- **当前连续**：取当前平台选择的全量历史（不受时间窗影响）。今天有 AC 则从今天往前数；否则昨天有则从昨天往前数；都没有则 0。按本地自然日。
- **平台分布**：仅全部平台视图；窗口内各平台 AC 次数，条宽按本窗口内最大平台归一。
- **刷新 PB**：（修订 4 起不再展示，代码与纯函数已删除，仅作历史记录）对每道在窗口内出现过 AC 的题，按 `acAt` 升序跑全量历史最优；若某条记录严格小于它之前的全量历史最优，记一次刷新。
- **并列 PB**：用时相同取最早一条带 PB 标记，其余不标。

### 时间窗、分桶与标签

窗口 = `[now - minutes*60000, now]`；「全部」`minutes = null`，取最早记录到 now（数字按全量，柱状图最多最近 24 个月）。分桶按本地时区，**末桶对齐到当前小时/天/周/月**，首尾桶可能不满：

| 时间窗 | 单位 | 根数 | 末桶 | 标签 |
|---|---|---|---|---|
| 24 小时 | 小时 | 24 | 当前小时 | `14时` |
| 3 天 | 天 | 3 | 今天 | `12/8` |
| 7 天 | 天 | 7 | 今天 | `12/8` |
| 14 天 | 天 | 14 | 今天 | `12/8` |
| 30 天 | 天 | 30 | 今天 | `12/8` |
| 3 个月 | 周（周一起） | 13 | 本周 | `12/8`（周起始日） |
| 半年 | 周（周一起） | 26 | 本周 | `12/8` |
| 1 年 | 月 | 12 | 本月 | `12月`，跨年用 `25/12` |
| 全部 | 月 | ≤24 | 本月 | 同上 |

按月/周/日分桶为日历桶（不是滑动桶），所以数字窗口与柱状图覆盖的边界可能略有差异，接受并在文档层面注明。

## 历史容量

- `state.history` 上限 `HISTORY_LIMIT = 3000`（background.js:12），超出时 `pushHistory` 直接把数组截到 3000（background.js:119），**最早的记录被静默丢弃，没有墓碑，也不会进 `deletedHistory`**；同步侧同样按 3000 条（`SYNC_HISTORY_LIMIT`）上传。
- 影响：丢弃后「全部 / 1 年」等窗口的 AC 次数、总用时、连续天数会随之缩水；若被丢的那条恰好是某题最快记录，该题 PB 也会回退。
- **硬约束**：GitHub Gist API 每个文件最多返回 1MB（超了 `truncated=true`，现有代码 background.js:434 会直接报「Gist 文件过大」）。按 30% 余量，同步文件预算约 700KB。
- **实测**（3000 条、含 20 个计时器与 200 条墓碑、UTF-8 字节）：现在 `JSON.stringify(payload, null, 2)` 是 953KB，已占 1MB 的 95%——标题稍长就会同步失败，这是现有隐患。预算 700KB 下各编码的容量：紧凑瘦身对象 ≈ 3600 条；列式数组 ≈ 5100 条；gzip+base64 ≈ 2.6 万条。
- **已定策略（用户 2026-12-14 拍板）**：本机全留、云端口径独立。
  - 本机：`HISTORY_LIMIT` 不再固定 3000，改由 `storage.local.QUOTA_BYTES` 的 70% 推导（Chrome 10MB → 约 7MB，≈3.8 万条），**本机永不主动丢弃**；只有真的写不进去（配额耗尽）才按原规则截断，并且必须提示。
  - Gist：只上传**最近 3000 条**（直接复用现有 `SYNC_HISTORY_LIMIT`），文件按紧凑 JSON 序列化，把 953KB 压到约 580KB，远低于 1MB。
  - Gist 文件体积逼近预算（≥ 80%，约 560KB）时，在设置页同步区显示一行提醒：云端只存最近的记录，建议改用别的同步方式（见下面「后续」）。达到 100% 时提示升级为强提示但不阻断同步。
  - 换设备恢复时只能拿回最近 3000 条，更早的靠本机导出——这一点写进设置页说明。
- 本次**不改**同步格式版本号（仍是 v2），因为裁剪只影响条数、不影响结构；旧版本读到 3000 条以内的文件照常工作。

## 修订记录

- 修订 3（2026-12-14）：容量策略定为「本机全留、Gist 最近 3000 条 + 提醒」，同步序列化改紧凑 JSON。
- 修订 4（2026-12-14，按验收反馈）：去掉统计页「最近刷新 PB」区块与 `pbRefreshes` 纯函数；「最近 AC」按题目合并成一行，行尾「N 次」按钮复用现有 `.btn` 样式；统计页平台芯片改为与内容相连的页签样式（沿用旧「平台」页做法），芯片较少时均分填充，时间窗预设从下拉框移到数字格上方；设置页新增「平台账号」区块，只支持手动标记的平台（洛谷）禁用自动计时开关。
- 修订 6（2026-12-14，按用户反馈）：记录页不再按同题合并/展开，每条 AC 一行、同题最快一条绿色加粗标 PB（去掉阴影）；胶囊去掉第 6 个按钮改为点击时间打开记录面板，面板与胶囊等宽 188px，PB 行去字改绿色加粗；统计页滚动条移入 `.statsScroll` 不再挤占二级芯片，二级标签与内容间距加大；PB 绿提亮为 `#2fa84c`，柱状图/平台分布条改奥术紫，平台芯片少时按数量放宽宽度，「全部」芯片补图标，禁用中的自动计时开关补明显禁用样式。
- 修订 7（2026-12-14，按用户反馈）：统计页时间范围下拉 `#statsSince` 补上与其他下拉框一致的 `:focus` 黑框（`outline: 2px solid #413f54; outline-offset: 0; border-color: #fcfcfc`）；`orthogonal-light-industrial-ui` 技能文档新增「表单控件焦点框（下拉框与文本输入框）」章节，并在 `AGENTS.md` 记录约定；文本输入框沿用同一焦点规则。
- 修订 8（2026-12-14，按用户反馈）：PB 绿从 `#2fa84c` 加深为 `#1f7a38`（记录页与胶囊一致）；危险动作（重置、清空、删除记录及对应确认按钮）统一红色，成功动作（完成/手动标记 AC 及确认按钮）统一绿色，弹窗按钮、胶囊图标与胶囊确认按钮同步；共享动作元数据新增 `success` 标记与 `actionTone()`，禁用态保持灰色。
- 修订 9（2026-12-14，按用户反馈）：完成按钮顶面内部包边高光过亮，由 `#7bd98f` 调暗为 `#55ad6b`；保留成功绿主体 `#2e8b43` 与文字阴影，弹窗按钮、胶囊动作图标与胶囊确认按钮同步，危险按钮红色包边不变。
- 修订 10（2026-12-15，按用户反馈）：统计页去掉固定在顶部的 `.statsBar` 与分割线下方残留空白，时间范围下拉移入 `.statsScroll` 顶部、三格数字之前并随内容滚动，不再浮动；`.statsScroll > * { flex-shrink: 0; }` 防止柱状图被压扁，修复日期轴溢出压住下方组件；记录页页头去掉残留「已 AC」标记。`#viewStats` 改为 `gap: 0; overflow: hidden; padding-right: 0`，滚动条仍只属于内容区，平台芯片栏固定在滚动区上方。
- 修订 11（2026-12-15，按用户反馈）：动作按钮改为全彩语义色——开始/继续蓝、暂停琥珀、检测青、完成绿、重做紫（`#8a5cc4`）、重置/清空红；编辑用时的铅笔图标黄色。颜色统一由 `common.js` 的 `ACTION_META.tone` / `actionTone()` / `ACTION_TONES` 白名单提供，popup 与胶囊只切换 class 并读取同一组 `--tone-*` 变量；确认按钮随动作色调，禁用态保持中性灰。
- 修订 12（2026-12-15，按用户反馈）：重置按钮及重置确认由危险红改为黄色，危险色只剩清空与删除记录；编辑用时的铅笔图标由黄色改为蓝底白图标；记录页页头右侧补说明「每条 AC 一行 · 绿色为本题最快」，不再留空。
- 修订 13（2026-12-15，按用户反馈）：黄色动作按钮（含胶囊确认按钮）文字由 `#33270a` 改为 `#f2f2f2`，文字阴影加深为 `#4d3a0a`；胶囊记录入口 `.screen` 增加 hover 白色外描边与 `:active` 深色外描边 + 按下内阴影；下拉框与文本输入框（含 `.backupText`）增加 hover 白描边，禁用/只读/聚焦时不覆盖既有状态；设置页平台账号改成等高 flex 三段结构（无账号或提示的平台保留空占位），行间分割线改为 2px `#878fa5` 且每行都保留。
- 修订 14（2026-12-15，按用户反馈）：下拉框与文本输入框（含 `.backupText`）hover 外描边由白色改为项目黑框色 `#413f54`；胶囊记录入口 `.screen` hover 外描边同步改为 `#413f54`；输入框仍保留 hover 时的 `border-color:#fcfcfc` 与内阴影，按下/聚焦与几何不变。
- 修订 15（2026-12-15，按用户反馈）：胶囊记录入口 `.screen` 的 hover、按下与 `:focus-visible` 黑色描边由 `outline-offset: 2px`（与 `.screen` 边框间留 2px 空隙）改为 `outline-offset: 0`，紧贴自身边框外侧一圈；边框、按下内阴影与几何不变。
- 修订 22（2026-12-15，按用户反馈）：胶囊记录入口 `.screen` 的按下态不再改内部阴影（去掉 `--bevel-pressed` 与 `:active` 的 `box-shadow`），只保留紧贴边框的 2px 黑色外描边（`outline-offset: 0`）；基础态 `box-shadow: var(--bevel-sunken)` 不变。`tests/run-tests.js` 同步移除按压内阴影断言。
- 修订 21（2026-12-15，按用户反馈）：明细内容包进 `#detailScroll.detailScroll.detailOnly`，页头与滚动分离，明细滚动条只从页头下方开始、不再把右对齐的开关挤动；`#viewHistory.mode-detail, #viewHistory.mode-stats` 统一 `gap: 0; overflow: hidden; padding-right: 0`，`.detailScroll` 与 `.statsScroll` 均为 `flex: 1 1 auto; min-height: 0; overflow-y: auto`；`setHistoryMode` / `showView` 重置明细滚动；预览测试与契约测试同步覆盖 `#detailScroll`。
- 修订 20（2026-12-15，按用户反馈）：记录页页头去掉 `#historyHint` 与 `HISTORY_HINTS`，开关改为靠右（`margin-left: auto`）并与标题垂直居中；外框 96×32px、旋钮 40×24px（`translateX(46px)`，位移 46px）、标签 46×24px 12px 字；轨道按档位分色（明细 `#2b5a84` / 内阴影 `#283a4e` / hover `#326b9d`，统计 `#5e3a8e` / `#382b4a` / hover `#7b4fb4`），当前档位标签 `#3f4152`、另一档白字，旋钮 180ms 滑动与背景/标签颜色 180ms 过渡，`prefers-reduced-motion` 关闭动画；`.statsScroll` 顶部内缩 4px（`padding: 4px 3px 0 0`），修复时间范围下拉 hover 黑框顶部被芯片栏/滚动容器裁切。
- 修订 19（2026-12-15，按用户反馈）：记录页「明细 / 统计」从两枚独立 mini 按钮改为单枚横向拨码开关 `#recordMode.modeSwitch`（`role="switch"` + `aria-checked`，72×24px，白框凹槽轨道 + 28×16px 浅色凸起旋钮）；关闭（`aria-checked="false"`）旋钮在左显示明细，点击滑到右（`translateX(34px)`，`aria-checked="true"`）显示统计，再点滑回左侧；当前档位标签深色、另一档白字；原 `.modeSeg` / `.modeBtn` 规则与两按钮结构删除，模式显隐、`HISTORY_HINTS` 与统计选择保留。
- 修订 18（2026-12-15，按用户反馈）：胶囊 toast（`.toast`）与确认框（`.confirm`）改为固定宽 188px、`right: -2px`，与胶囊外框左右对齐；toast 去掉 `white-space: nowrap`，两者加 `overflow-wrap: anywhere`，长文案在气泡内换行不撑宽；`tests/preview-pill.html` 新增 `?bubbletest=1`。
- 修订 17（2026-12-15，按用户反馈）：记录页「明细 / 统计」改为两枚独立 mini 实体按钮（`.btn.mini.modeBtn`，高 24px，间距 4px），选中的一枚常驻按下（`::before top 4px`、`::after inset 6px 2px 2px`、上 8px 下 4px 内边距）、另一枚弹起，外框尺寸保持不变；`.statsScroll` 增加 `margin-top: 5px`、`.statsSince` 的 `margin-top` 改为 0，统计滚动条与平台芯片栏之间留出 5px 间隙。
- 修订 16（2026-12-15，按用户选择方案 1）：记录/统计合并。顶层导航删除「统计」标签，只保留 当前 / 记录 / 设置；记录页页头新增「明细 / 统计」小开关（`#recordMode`，默认明细）；统计内容、平台芯片与 `.statsScroll` 迁入 `#viewHistory`，明细节点加 `.detailOnly`、统计节点加 `.statsOnly`；`#viewHistory.mode-detail` 隐藏统计内容，`#viewHistory.mode-stats` 隐藏明细内容并设 `gap: 0; overflow: hidden; padding-right: 0`；删除 `#viewStats` 与 `#statsHint`，记录页提示由 `HISTORY_HINTS` 按模式切换；模式只存内存、默认明细。

## 后续（本次不做，已记录）

- **GitHub 仓库同步**：用整个仓库而不是单个 Gist 文件做同步通道，绕开单文件 1MB 限制。届时在设置页提供「云端存储方式」选项（Gist / 仓库 / 未来的其他后端）。
- 顺序：先完成记录页统计视图 + 同题历史 + PB（本文档范围），再做仓库同步与云端存储选择。

## 空态

- AC = 0：三格数字显示 `0` / `0:00` / `--`，柱状图区显示「这个时间窗内还没有 AC」。
- 平台分布为空：整块隐藏。
- 同题只有 1 条：不显示 PB 标记（仅同题多次 AC 中最快一条标 PB）。
- 胶囊无同题记录：「还没有 AC 记录」。

## PB

- PB = 同题记录中用时最小的一次；并列取较早一次。
- 不区分手动标记（用户明确不需要）；PB 相关的新界面不显示「手动」。
- 删除或编辑记录后 PB 自动重算，不新增存储字段。

## 代码结构

`common.js`（纯函数，挂 `OJ` 导出，供 popup / content / tests 共用，**全部显式传 now，禁止内部取 Date.now()**）：

- `bucketPlan(minutes)` → `{unit: "hour"|"day"|"week"|"month", count}`，按上文分桶表固定映射（`1440→hour×24`、`4320/10080/20160/43200→day×3/7/14/30`、`129600/262800→week×13/26`、`525600→month×12`、`null→month×24`）。
- `historyInWindow(history, {platform, minutes, now})` → 过滤后的记录。
- `problemIndex(history)` → `{"cf:1900A": {count, best, latest}}`。
- `problemRecords(history, key)` → 按 `acAt` 降序。
- `personalBest(records)` → 记录或 null。
- `statsFor(history, {platform, minutes, now})` → `{acs, problems, totalMs, avgMs, streakDays, buckets: [{label, count, ms}], byPlatform}`。

`popup.js`：

- 删除：`renderPlatform`、`renderPlatforms`、`showPlatform`、`syncPlatformVisibility`、`applyPaneOrder`、`applyPlatformOrder`、`currentPlatform`。
- 迁移：`chipFromEvent`、`currentChipOrder`、`saveChipOrder`、`restoreChipOrder`、`endPlatformDrag`、`bindPlatformDrag` 与拖拽状态（`dragPlatform` / `dragDropped` / `dragStartOrder` / `chipDragAt`）改为作用于 `#statsNav`，跳过「全部」芯片；拖到最左时插到「全部」之后。
- `render()` 改为 `renderNow(); renderHistory(); renderStats(); renderSettings();`。
- `showView` 删除 `if (name === "platform") showPlatform(...)` 分支。
- 新增 `renderStats()`、柱状图、平台芯片（点击切 `statsPlatform`）、时间窗 `<select>`；记录页每条 AC 一行，同题最快一条在行内标 PB（修订 6 起不再做同题展开）。
- 修订 16：新增 `historyMode`（默认 `detail`）、`setHistoryMode(mode)`、`setupHistoryMode()`；`showView` 重置当前视图与 `.statsScroll` 的滚动；`render()` 仍始终调用 `renderStats()`（即使当前在明细模式）；删除 `$("statsHint")` 赋值；`buildOjToggles` 的提示改为「在记录页统计中显示 …」。修订 20 删除 `HISTORY_HINTS` 与 `$("historyHint")` 赋值，`setHistoryMode` 只切模式、`aria-checked` / `title` 与滚动区；修订 21 的 `setHistoryMode` 变化时重置 `#detailScroll.scrollTop`，`showView` 用 `activeView.querySelector(".detailScroll")` 一并重置明细滚动区。

`popup.html` / `popup.css`：

- 删除导航按钮 `data-view="platform"`（popup.html:26）与 `#viewPlatform` 整段（popup.html:63-68）。
- 统计内容（平台芯片容器、时间窗下拉、三格数字、柱状图、分布、平台最近 AC）现在放在 `#viewHistory` 内并带 `.statsOnly`；修订 16 起删除旧 `#viewStats` 与统计导航标签，新增 `#recordMode`、`.detailOnly` / `.statsOnly` 与 `#viewHistory.mode-stats` 布局规则（`#historyHint` 已在修订 20 删除）；修订 19 把 `#recordMode` 从两枚 `.btn.mini.modeBtn` 实体按钮改为单枚 `.modeSwitch` 横向拨码开关（`role="switch"` + `aria-checked`），删除 `.modeSeg` / `.modeBtn` 样式；修订 20 将开关调整为 96×32px、旋钮 40×24px、`translateX(46px)`、标签 46×24px，去掉页头说明文字并靠右，增加蓝/紫分色与 180ms 过渡（含 reduced-motion），`.statsScroll` 顶部内缩 4px；修订 21 新增 `#detailScroll` 明细独立滚动区，`.detailScroll` 与 `.statsScroll` 一样 `flex: 1 1 auto; min-height: 0; overflow-y: auto`，两模式共用 `#viewHistory.mode-detail, #viewHistory.mode-stats { gap: 0; overflow: hidden; padding-right: 0 }`；修订 17 给 `.statsScroll` 增加 `margin-top: 5px`、`.statsSince` 的 `margin-top` 改为 0，滚动条与平台芯片栏留 5px 间隙；修订 10 起固定控件条 `.statsBar` 已删除，`.statsScroll` 为独立滚动容器。
- 设置页说明文案（popup.html:90）由「关闭后该 OJ 会从「平台」页隐藏…」改为「关闭后该 OJ 停止自动计时，也不出现在统计的平台选择里；已有记录保留」。

`common.js` 其他：

- `NAV_CHIP` 增加 `stats` 图标：用 better-icons 技能挑一个图表/统计类 24×24 图形，再按现有像素风改成单色 `path`；删除 `NAV_CHIP.platform`（成死条目），并检查 `tests/run-tests.js` 是否有导航图标数量的断言需同步。修订 16 后顶层不再有统计标签，`stats` 图标条目已无调用（暂保留，后续清理时可删）。
- 本机上限改为按配额推导（导出 `OJ.localHistoryLimit()` 一类的纯函数，入参 quotaBytes / 单条平均字节），background.js 的截断逻辑改为调用它；界面不再显示「历史已满 3000 条」，改为只在真的逼近本机配额时提示。
- Gist 侧新增 `OJ.gistHistoryBudget` 相关常量与体积估算，供设置页提示使用。
- 修订 16 后不再有统计 tab；修订 19 起记录页模式是单枚开关 `#recordMode`，用 `role="switch"` + `aria-checked`（`aria-label` + 动作提示 `title`），不再用 `role="group"` / `aria-pressed`；记录 tab 仍以 `aria-controls="viewHistory"` 关联。

`content.js`：

- `HTML` 加 `#btnRecords`；`buildUI` 绑定点击与面板 DOM；新增面板与 `position: absolute` 定位/翻转逻辑；`storage.onChanged` 增补 `changes.history`。

`tests/run-tests.js`：为纯函数补用例（空历史、边界恰好落在窗口两端、同题多条、并列 PB、streak 今天/昨天/断档、各时间窗桶数与末桶标签），全部传固定 `now`。

`tests/preview.html`：SAMPLE 补同题多条与跨天数据；提供 `openHistoryMode(mode)` 先打开记录页、必要时点 `#recordMode` 切模式；`?view=stats` 兼容映射为 history + mode=stats，`?mode=` 默认打开记录页；新增 `?recordmodetest=1` 检查三标签、无页头提示、默认明细、单枚拨码开关（96×32、旋钮 40×24、左 5→51、位移 46、轨道背景蓝/紫、180ms 过渡/transitionend、标签色）与 aria 状态、模式切换显隐，以及明细滚动区（`#detailScroll` 在页头下方、视图不滚、滚动后开关不动、切到统计隐藏、`#recordMode` left 全程一致、再点回明细）和再次点击回到明细；统计检查在统计模式下运行（7 个平台芯片需 `tabtest=1` 启用全部 OJ），并校验芯片栏到 `.statsScroll` 的 5px 间隙、`.statsScroll` 顶部 4px 内缩（`.statsSince` 顶到滚动容器顶部 ≥ 3.5px）与 `.statsSince` 的 0 外边距；历史页检查（295-326）同步去掉 `#ojStats` 与页头 hint，PB 检查在默认明细模式运行。

`tests/preview-pill.html`：由 `actionSpecs` 生成 5 个按钮，不再手工补 `#btnRecords`；时间区带记录面板所需的 ARIA；新增一个「面板展开」示例块；新增 `?bubbletest=1` 检查 toast / confirm 与胶囊外框等宽、左右对齐且长文案在固定宽度内换行（修订 18）。

## 验收

- `node --check common.js background.js content.js popup.js` 通过。
- `node tests/run-tests.js` 全绿（含新增用例）。
- `python scripts/package.py` 能出包。
- `tests/preview.html`：记录页切到统计模式后，7 天 / 30 天 / 全部间切换正常；切回明细隐藏统计内容与筛选；「明细 / 统计」为单枚横向拨码开关：默认旋钮在左（明细）、点一下滑到右（统计）并 180ms 滑动、再点回左，外框 96×32px 不变、轨道随档位蓝/紫切换、页头无说明文字；明细滚动条从页头下方开始，滚动或切换模式时开关不位移；统计滚动条与平台芯片栏之间留 5px 间隙，顶部内缩 4px 保证时间范围下拉 hover/focus 黑框不被裁切；注意 iframe 高 660px，**真实弹窗只有 600px**（popup.css:44），高度验收要以 600px 为准另看。
- `tests/preview-pill.html`：5 个按钮在 5 种状态下不换行、不溢出；toast 与确认框宽 188px、与胶囊左右对齐且长文案在气泡内换行；点击时间区打开/关闭面板，拖动胶囊不会误触；面板在视口顶部/底部时自动翻转且不出界；在面板上拖动不会移动胶囊；胶囊时间按下只保留外描边、内部阴影不变（修订 22）。
- 边界：history 为空、1 条、同题 5 条、`durationMs` 缺失、跨本地午夜、全部窗口超过 24 个月。
- 无障碍：记录页模式开关是 `role="switch"` + `aria-checked`，带 `aria-label` 与动作提示 `title`；平台芯片与时间窗有可读标签；PB 标记带 `title` 说明；时间区与面板有 `aria-label` / `aria-expanded`。
- 本机记录超过 1 万条后统计与同题历史仍正常渲染，且不被截断；Gist 上传文件体积 < 700KB 时无提醒，构造接近预算的样本时设置页出现提醒。
- 拖拽芯片改序后重开弹窗顺序保持，且「全部」始终在首位。

## 风险与取舍

- 撤平台页会失去「按平台看正在解题」与芯片拖拽排序；用户已确认接受。
- 「全部」超过 24 个月时柱状图截断，文案说明「最近 24 个月」。
- 统计模式平台芯片栏固定在滚动区上方，600px 弹窗内可用内容高度更小，图表区域相应变短（滚动条已限制在 `.statsScroll` 内，不挤占芯片宽度；时间范围随内容滚动）。
- 胶囊记录入口改为点击时间区后，必须用 3px 阈值区分点击与拖动；时间区是 `span`，键盘可达性由 `role="button"` + Enter/Space 手动补齐。
- 统计模式芯片拖拽：要保证「全部」芯片不被拖动、也不会被插到平台芯片右边。
- 记录页的 `.view` 不再自身滚动（两模式均 `overflow: hidden; padding-right: 0`），滚动交给 `.detailScroll` / `.statsScroll`；flex 列滚动容器里子元素默认会被压扁（`.statsChart` 的 `min-height` 会把收缩下限钉死），柱状图轴会溢出叠到下一节，因此两者都有 `> * { flex-shrink: 0 }` 让子元素保持内容高度。

## 版本

按 `AGENTS.md`，新功能走 `1.9.0-rc.N`。记录/统计合并（修订 16）先实现与自测，不改版本号；发布前再按 `docs/versioning.md` 统一 bump 版本面（已推送的 RC 序号不复用）。
