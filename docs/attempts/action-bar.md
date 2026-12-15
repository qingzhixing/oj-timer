# 五键动作栏：固定槽位，只禁用不隐藏

> 状态：已定
> 最后核对：2026-12-15
> 影响文件：`common.js`、`popup.js`、`popup.css`、`content.js`

## 一句话结论

大计时器、平台/记录列表、胶囊都固定五格：切换、检测、完成、重置、清空。当前状态不可用的动作只标 disabled，不隐藏、不删除、不换位；禁用和按下都必须让文字下沉，不能只换底色。

## 背景

- 用户发现“正在解题”卡片只有两个按钮，和“当前题目”的五个按钮不一致。
- 重置后如果中间三个按钮不可用，它们仍应保留按下的外观，但文字不能停在原位。
- 这个项目没有圆角、没有模糊阴影，按钮的“按下”靠硬边偏移和文字位移表达；禁用态也必须遵守同一套几何。

## 尝试过的方案

| # | 方案 | 结果 | 为什么不行 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | 用 `timerActions(t, surface)` 返回“当前可用动作”的短列表，按状态隐藏按钮 | 未开始时只有开始/清空，AC 时只有重做；列表和当前页按钮数量不一致 | 槽位随状态变化，布局跳动，用户无法形成肌肉记忆；也让“重置后全部可用”无法成立 | `8c4cda5`、`e753bbd` |
| 2 | AC 时把 reset 的 label 改成“重做”，仍占 reset 槽 | 同一个按钮在不同状态做不同事，reset 文案不稳定 | reset 和 redo 是不同生命周期；AC 应使用独立的 redo 动作，reset 保持“重置”并禁用 | `1be07ad`、`34b84be`、`tests/run-tests.js:287-291` |
| 3 | 禁用态只换底色，不移动文字 | 按钮看起来“按下了”，文字却还停在抬起位置，像坏掉 | 禁用态和 active 态必须共享同一套 padding 位移；否则硬边面板的几何不成立 | `e753bbd`、`tests/preview.html:537-562` |
| 4 | 每个列表行单独写 `:active` / `:disabled` 的 padding | 行级覆盖互相打架，新加一个按钮就漏一个状态 | 把位移量抽成 `--press`，把每个组件的基准 padding 抽成变量，行样式只覆盖变量 | `popup.css:1196-1277` |

## 现行方案

- [common.js:942-959](../../common.js#L942-L959) 只有一个 `timerSpecs(t)`，固定返回五个槽：`toggle`、`check`、`markac`、`reset`、`remove`。
- 矩阵：没有 timer 时只有开始可用；已有 idle timer 时开始和清空可用；running/paused 五键全开；AC 时只有第一格“重做”可用，reset 禁用。
- toggle 按状态映射：running → pause，paused → resume，ac → redo，其余 → start；不会改动 reset 的 label。
- 渲染入口：[popup.js:430](../../popup.js#L430) 的 `renderActionBar`；按钮工厂在 [popup.js:394](../../popup.js#L394) 的 `runTimerSpec` / `actionButton`。
- 按下几何：[popup.css:1196-1277](../../popup.css#L1196-L1277)。`--press: 4px`；`:active` 和 `:disabled` 都执行 `padding-top: base + press`、`padding-bottom: base - press`，并同步 `::before` / `::after` 的 inset。
- 行级覆盖只改变量：`.item:not(.hist) .ops .btn` 设 5/2/9，`.item.hist .ops .ic` 设 5/9，`.nowTitleRow .nowOpen` 设 5/9。
- 语义色：动作色统一由 `common.js` 的 `ACTION_META.tone` 提供，`actionTone(action)` 返回 `danger` / `success` / `blue` / `amber` / `cyan` / `purple` / `yellow` 之一，`ACTION_TONES` 是弹窗与胶囊切 class 的白名单。映射：开始/继续 `blue`、暂停 `amber`、检测 `cyan`、完成 `markac` 为 `success`、重置 `reset` 为 `yellow`、清空 `remove` 为 `danger`、重做 `redo` 为 `purple`；编辑用时的铅笔图标为 `blue`（蓝底白图标，`--tone-text: #f2f2f2`）。popup 的 `.btn`/`.ic` 与胶囊的 `.ic`/`.cbtn` 都只定义 `--tone-face`/`--tone-bevel`/`--tone-side`/`--tone-edge`/`--tone-text`/`--tone-shadow`/`--tone-hover` 变量，由 `.danger`/`.success`/`.blue`/`.amber`/`.cyan`/`.purple`/`.yellow` class 组选择，不再为每个色调复制伪元素规则。色值：danger 顶面 `#c45151`、包边 `#e38181`（文字阴影 `#592020`）；success 顶面 `#2e8b43`、包边 `#55ad6b`（包边不要再用更亮的 `#7bd98f`）；blue `#3f7fb5`/`#65a0d0`；amber `#b06b18`/`#cd8f3a`；cyan `#2a7f8e`/`#4ea1ad`；purple 顶面 `var(--accent)`（`#8a5cc4`）/`#b185db`；yellow 顶面 `#d1aa2e`/`#e8cb55`、文字 `#f2f2f2`（阴影 `#4d3a0a`）。确认框（`openActionConfirm`、`openNowConfirm`、胶囊 `openConfirm`）的确认按钮随动作切换色调；禁用态统一压回中性灰，不能漏出动作色。历史删除图标为 `danger`。

## 验证

- `tests/run-tests.js:255-290`：五槽顺序、AC 首格 redo、reset 文案不随状态变化、无 timer/idle/running/paused 的 disabled 矩阵。
- `tests/preview.html:537-562`：`?idle=1&view=history&presstest=1` 应输出 `PRESS_PASS enabled=5px disabled=9px text=4.0`（idle 行在当前界面位于 history 视图的 activeList，不再是旧的 platform 视图）。
- `?idle=1&rowtest=1` 应输出 `ROW_PASS idle=5/3 running=5/0 time=00:00`；`?reset=1&nowtest=1` 应输出 paused、slots=5、disabled=0。
- 语义色验证：`tests/preview.html?actiontest=1` 检查暂停琥珀、检测青、完成绿、重置黄（按钮与确认按钮文字均为白字 `rgb(242, 242, 242)`）、清空/删除红、继续蓝与编辑铅笔蓝底白图标，以及确认按钮随动作变色（重置确认黄）；`tests/preview.html?ac=1&redotest=1` 检查完成态「重做」紫色；`tests/preview-pill.html?tonetest=1` 检查胶囊七种色调、禁用灰与重置确认黄；两处都会校验完成按钮顶面包边为 `rgb(85, 173, 107)`。`tests/run-tests.js` 检查 `actionTone()` 映射与 `ACTION_TONES` 白名单。

## 下次不要

- [ ] 不要按状态隐藏动作，或让按钮数量变化。
- [ ] 不要用状态改 reset 的 label；AC 用独立的 redo 槽。
- [ ] 不要让禁用态只换颜色；文字必须和 active 一样下沉 4px。
- [ ] 不要在行级样式里硬编码 padding；只覆盖变量。
- [ ] 不要只测启用态；每个状态都要检查五格数量和 disabled 数。
- [ ] 不要把黄色按钮的文字改回深色；黄色顶面对白字，阴影用深棕 `#4d3a0a` 托住。
- [ ] 不要把确认按钮写死为红色；必须由 `actionTone()` 按动作语义判定。
- [ ] 不要把重置当成危险色；危险色只用于清空与删除记录，重置及其确认按钮为黄色。
- [ ] 不要为每个新色调复制 `.btn`/`.ic` 的伪元素规则；只新增 tone 变量组并同步 `ACTION_TONES`。

## 相关

- 计时生命周期：[timer-state.md](timer-state.md)
- 胶囊同一套矩阵：[content.js](../../content.js)