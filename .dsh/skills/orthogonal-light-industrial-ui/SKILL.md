---
name: orthogonal-light-industrial-ui
description: 正交 Y 轴浅色工业 UI 设计系统规范。当编写或修改任何前端界面、组件、按钮、标签页、列表或面板样式时，Agent 必须严格遵守本视觉与几何规范。
---

# Orthogonal Light Industrial UI 设计规范

本规范定义了一套**冷灰紫金属质感 + 纯正交 Y 轴立体结构 + 零圆角硬边**的现代浅色工业 UI 设计系统。

---

## 0. 核心禁令（最高优先级）

Agent 在生成 CSS / Tailwind / 组件代码时，严禁触发以下默认习惯：

1. **严禁圆角**：全局所有元素强制 `border-radius: 0 !important`（禁止使用 `rounded-*`）。
2. **严禁模糊阴影与发光**：所有 `box-shadow` 与 `text-shadow` 的模糊半径（blur）必须为 `0`，禁止半透明环境投影、毛玻璃（`backdrop-filter`）或渐变阴影。
3. **严禁斜向光源（45° 倒角）**：所有立体侧面、内凹阴影、文字投影 **100% 沿竖直 Y 轴延伸**（X 轴偏移永远为 `0`），严禁出现左亮右暗或斜向偏移。
4. **严禁按钮按压引起布局抖动**：按钮 `:active` 按下时必须隐藏底部侧面，同时保持外部包围盒（`offsetWidth` / `offsetHeight`）尺寸 `0px` 变化，禁止直接用 `transform: translateY()` 导致留白或挤压相邻元素。
5. **严禁套用框架默认灰阶**：所有面板、边框、凹槽、按钮色值必须严格取自下方色号表，禁止混用 Tailwind 默认 `gray` / `slate` 或纯白背景。

---

## 1. 字体规范（英文/数字 OPPO Sans + 中文 MiSans）

全局采用现代无衬线字体平滑渲染（禁止像素锯齿字体）：**英文、数字与符号强制使用 `OPPO Sans`，中文自动回退至 `MiSans`**。

```css
/* 英文、数字与基础符号锁定 OPPO Sans */
@font-face {
  font-family: 'UI-OPPOSans';
  src: local('OPPO Sans'), local('OPPOSans'), local('OPPO Sans 4.0'),
       local('OPPOSans-Medium'), local('OPPOSans-Regular');
  unicode-range: U+0020-007F, U+00A0-00FF, U+2000-206F, U+2190-21FF;
  font-display: swap;
}

:root {
  --u: 2px; /* 基础几何单位：紧凑界面取 2px，常规/大屏界面可取 3px */
  --font-ui: 'UI-OPPOSans', 'OPPO Sans', 'OPPOSans', 'MiSans', 'MiSans VF',
             'PingFang SC', 'Microsoft YaHei', sans-serif;
}

body {
  font-family: var(--font-ui);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* 动态变化的数字、读数、计数器强制开启等宽数字 */
.ui-tabular {
  font-variant-numeric: tabular-nums;
  font-feature-settings: "tnum" 1;
}
```

### 文字色彩与阴影规则
* **主窗口浅色顶面 (`#cbccd4`) 上的标题/标签文字**：使用 `#3f4152`，字重 `600`，**不加任何文字阴影**。
* **内凹子窗口 (`#9a9fb4`) 与按钮内的文字/图标**：使用 `#fcfcfc`（或按钮文字 `#f2f2f2`），必须加 **Y 轴正下方 `1u` 硬阴影**（子窗口文字阴影 `#3e3e3f`，默认按钮文字阴影 `#4d4d67`）：
  `text-shadow: 0 var(--u) 0 #3e3e3f;`
* **例外：内凹面上的辅助小字**（题目编号、平台/状态行等 10–11px 信息）：使用 `#d5d6df`、字重 `600`，**不加文字阴影**，避免细字被硬阴影糊住，同时与白色标题形成层级。

---

## 2. 几何比例与核心容器规范

设所有窗口与组件的基础包边粗细为 `1u`（即 `var(--u)`）：
* **包边粗细**：统一 `1u`，且顶面包边必须是**四边完全闭合**的矩形框。
* **厚度侧面（沿 Y 轴正下方）**：主窗口侧面厚 `3u`；标签页与按钮侧面厚 `2u`。
* **内凹阴影（沿 Y 轴正上方）**：一级子窗口顶部内阴影高 `2u`；二级深凹子窗口顶部内阴影高 `4u`。

### 2.1 主窗口 (Main Window)
* **外框包边 (`1u`)**：`#413f54`
* **内部侧面（底部 `3u`）**：`#878fa5`
* **内部顶面包边（四边闭合 `1u`）**：`#f2f2f2`
* **内部顶面填充**：`#cbccd4`

```css
.ui-window {
  background: #878fa5;
  padding-bottom: calc(3 * var(--u));
  border: var(--u) solid #413f54;
}

.ui-window-surface {
  background: #cbccd4;
  border: var(--u) solid #f2f2f2;
  padding: calc(6 * var(--u));
}
```

### 2.2 子窗口 / 内凹容器 (Recessed Sub-Window)
用于显示屏、输入框、数据卡片、单元格槽位、进度条轨道等内凹区域：
* **外部闭合包边 (`1u`)**：`#f2f2f2`
* **内部填充**：`#9a9fb4`
* **顶部正交内阴影**：`#696d88`（一级深度 `2u`，二级深度 `4u`）
* **内部文字**：`#fcfcfc` + 正下方 `1u` 阴影 `#3e3e3f`

```css
/* 一级子窗口：常规内凹区、输入框、列表槽、进度条底槽 */
.ui-panel-lv1 {
  border: var(--u) solid #f2f2f2;
  background: #9a9fb4;
  box-shadow: inset 0 calc(2 * var(--u)) 0 0 #696d88;
  color: #fcfcfc;
  text-shadow: 0 var(--u) 0 #3e3e3f;
}

/* 二级子窗口：核心主显示屏、重点高亮内凹容器 */
.ui-panel-lv2 {
  border: var(--u) solid #f2f2f2;
  background: #9a9fb4;
  box-shadow: inset 0 calc(4 * var(--u)) 0 0 #696d88;
  color: #fcfcfc;
  text-shadow: 0 var(--u) 0 #3e3e3f;
}
```
> **成组网格容器**：当多个一级子窗口排成紧密网格时，外围可用 `border: var(--u) solid #f2f2f2; background: #cbccd4; padding: var(--u); gap: var(--u);` 包裹。

### 2.3 浮动窗 / 对话框 / Toast / Tooltip（外框必须包住侧面）

浮起的小窗和主窗口一样，**深色外轮廓必须同时包住顶面与底部侧面**。严禁用“元素自身 border + `box-shadow: 0 Nu 0 side`”来画侧面，因为阴影会落到 border 外面，形成“侧面跑到外轮廓外”的错误。

正确做法是宿主透明，两个伪元素分别画外壳与顶面：

```css
.ui-float {
  position: relative;
  isolation: isolate;
  padding: var(--u) var(--u) calc(4 * var(--u)); /* 1u 外框 + 3u 侧面 */
  background: transparent;
  border: 0;
  box-shadow: none;
}
.ui-float::before { /* 外轮廓 + 侧面，包住整体 */
  content: ""; position: absolute; inset: 0; z-index: -2;
  background: #878fa5;
  border: var(--u) solid #413f54;
  pointer-events: none;
}
.ui-float::after { /* 顶面 + 四边闭合白包边 */
  content: ""; position: absolute; inset: var(--u) var(--u) calc(4 * var(--u)); z-index: -1;
  background: #cbccd4;
  border: var(--u) solid #f2f2f2;
  pointer-events: none;
}
```

* 侧厚 `3u` 的对话框/主窗口外层，`::after` 下边距用 `4u`（`3u` 侧面 + `1u` 外框）。
* 侧厚 `2u` 的 Toast / 提示条，`::after` 下边距改为 `3u`，宿主下 padding 也改为 `3u`。
* 宿主内容盒必须额外让出 `2u`（外框 `1u` + 顶面包边 `1u`），否则文字会压到包边上。
* 内容层保持透明，不要重复画 border/background；弹窗内部按钮直接复用第 4 节按钮模板。

---

## 3. 标签页规范（激活融合 + 切换零位移）

### 3.1 颜色参数
* **未激活标签页**：
  * 外部包边 (`1u`)：`#413f54`（贴靠主窗口一侧无边框）
  * 内部顶面：`#878fa5`
  * 内部顶面包边 (`1u`)：`#acafc3`
  * 内部侧面：**仅侧边标签栏**在底部保留 `2u` `#9a9fb4`；顶部标签栏不画侧面，直接露出主窗口顶边
  * 文字：`#f2f2f2` + 阴影 `#4d4d67`
* **激活的标签页**：
  * 外部包边 (`1u`)：`#413f54`
  * 内部顶面：`#cbccd4`
  * 内部顶面包边 (`1u`)：`#f2f2f2`
  * 内部侧面：顶部标签不画侧面，直接与主窗口连通；侧边标签保留底部侧面，但插片停在底边 `2u` 之上
  * 文字：`#3f4152`（无阴影）

### 3.2 结构融合与防抖动规则
1. **突出 `2u` 尺寸差**：激活标签页在远离主窗口的那一侧比未激活标签页多出 `2u` 的高度（顶栏）或宽度（侧栏）。
2. **布局零位移补偿**：未激活的顶部标签必须设置 `margin-top: calc(2 * var(--u))`（左侧标签设置 `margin-left: calc(2 * var(--u))`），确保切换激活态时外部总占位高度/宽度恒定不变。
3. **无缝桥接主窗口**：标签栏紧贴主窗口上沿（`margin-bottom: 0`），所有标签 `border-bottom: none`。主窗口上沿本身是 `1u #413f54` 外框 + `1u #f2f2f2` 内包边；未激活标签不额外画底线，直接借用这条顶边。激活标签的 `::after` 从标签底边向下伸入主窗口 `2u`（`bottom: calc(-2 * var(--u)); height: calc(2 * var(--u))`），填 `#cbccd4`，左右各 `inset 1u #f2f2f2`，覆盖外框并让白色包边呈 90° L 角；插片左右不得再画深色外框。
4. **顶部标签只向上生长**：标签栏 `align-items: flex-end` 锁死底边，激活标签 `padding-top` 比未激活多 `2u`；不要用向下加高或 `translateY`，否则切换时底边抖动。
5. **文字占位让位**：若标签文字原本由 `::after` 生成，必须先把文字移入 `<span>`，空出 `::after` 作为桥接插片。

---

## 4. 按钮规范（按下无侧面 + 响应式尺寸恒定）

### 4.1 默认按钮色值
* **外框包边 (`1u`)**：`#413f54`
* **内部顶面**：`#9a9fb4`
* **顶面闭合包边 (`1u`)**：`#adb0c4`（Hover 时改为 `#f2f2f2`）
* **内部侧面（底部 `2u`）**：`#878fa5`（Hover 不改变侧面）
* **文字与图标**：`#f2f2f2` + 正下方 `1u` 阴影 `#4d4d67`

### 4.2 零位移按压实现模板（强制使用）
DOM 宿主只负责占位与接收事件，视觉完全由两个绝对定位伪元素绘制。宿主常态 `padding-top: 4u; padding-bottom: 6u`，按下交换为 `6u / 4u`；两者总和恒为 `10u`，外部包围盒 `0px` 变化，文字随内容盒下沉 `2u`。

* `::before` 常态 `inset: 0`，画 `1u` 外框 + `2u` 底部侧面；按下只把 `top` 改为 `2u`，让出顶部 `2u` 透明下沉区。
* `::after` 常态 `top/left/right: 1u; bottom: 3u`，画顶面与四边闭合 `1u` 包边；按下 `top: 3u; bottom: 1u`，同步下移 `2u`，盖住侧面；顶面包边保持闭合。
* 不要用 `transform`、`translateY` 或改 `height`；不要只扩展底边；否则顶面和外框会错位。

```css
.ui-btn {
  --btn-outer: #413f54;
  --btn-top: #9a9fb4;
  --btn-bevel: #adb0c4;
  --btn-side: #878fa5;
  --btn-fg: #f2f2f2;
  --btn-shadow: #4d4d67;

  appearance: none;
  position: relative;
  isolation: isolate;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: calc(18 * var(--u));
  padding: calc(4 * var(--u)) calc(4 * var(--u)) calc(6 * var(--u));
  border: none;
  background: transparent;
  font-family: var(--font-ui);
  font-weight: 600;
  color: var(--btn-fg);
  text-shadow: 0 var(--u) 0 var(--btn-shadow);
  cursor: pointer;
  user-select: none;
}

/* 外框包边 + 底部侧面层 */
.ui-btn::before {
  content: "";
  position: absolute;
  inset: 0;
  background: var(--btn-side);
  border: var(--u) solid var(--btn-outer);
  z-index: -2;
  pointer-events: none;
}

/* 四边闭合顶面包边 + 顶面层（底部留出 2u 侧面 + 1u 外框 = 3u） */
.ui-btn::after {
  content: "";
  position: absolute;
  inset: var(--u) var(--u) calc(3 * var(--u)) var(--u);
  background: var(--btn-top);
  border: var(--u) solid var(--btn-bevel);
  z-index: -1;
  pointer-events: none;
}

/* Hover 只提亮顶面，不改变几何也不改变侧面 */
.ui-btn:hover:not(:disabled):not(:active)::after {
  background: #a9aec1;
  border-color: #f2f2f2;
}

/* 按下态 / 锁定激活态：padding 与两层伪元素同步下移 2u */
.ui-btn:active:not(:disabled),
.ui-btn.is-active {
  padding-top: calc(6 * var(--u));
  padding-bottom: calc(4 * var(--u));
}
.ui-btn:active:not(:disabled)::before,
.ui-btn.is-active::before {
  top: calc(2 * var(--u));
}
.ui-btn:active:not(:disabled)::after,
.ui-btn.is-active::after {
  inset: calc(3 * var(--u)) var(--u) var(--u);
  background: var(--btn-top);
  border-color: var(--btn-bevel);
}
```

> **小尺寸按钮**：`24px` mini 按钮可用 `2u / 4u` 的上下 padding，`32px` 图标按钮可用 `3u / 5u`；按下时互换并保持总和不变，`::before` 仍下移 `2u`，`::after` 仍同步下移 `2u`。
>
> **悬浮胶囊内的图标按钮**：直接复用同一套 `.ic` 双伪元素模板（32px 宿主、顶面 `inset 1u 1u 3u`、20px 图标、1u 闭合包边、2u 底部侧面），不要退回扁平底色加 inset 阴影的旧做法。

---

## 5. 扩展语义与状态色板

需要表达语义操作、进度分段、徽章标签或高亮数值时，使用以下同质感配色变量：

### 5.1 彩色立体按钮变量表
直接覆盖 `.ui-btn` 的 CSS 变量即可生成语义按钮：

| 语义类型 | 顶面 `--btn-top` | 顶包边 `--btn-bevel` | 侧面 `--btn-side` | 外框 `--btn-outer` | 文字阴影 `--btn-shadow` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **确认 / 成功 (Green)** | `#4ca66b` | `#7ad496` | `#357a4d` | `#2a3f33` | `#224d31` |
| **警告 / 暂停 (Amber)** | `#d4882a` | `#f2b45c` | `#9e6018` | `#413528` | `#59350b` |
| **危险 / 重置 (Red)** | `#c45151` | `#e38181` | `#8f3636` | `#452c33` | `#592020` |
| **特殊 / 标记 (Purple)** | `#8655b5` | `#b185db` | `#61398a` | `#382b4a` | `#3d2259` |
| **信息 / 同步 (Blue)** | `#4c8cc7` | `#8ac5ff` | `#356494` | `#2d3d54` | `#1f3d5c` |

### 5.2 正交进度条格段与徽章三层色（上亮边 `1u` + 主体色 + 下暗边 `1u`）
在 `.ui-panel-lv1` 轨道内绘制分段进度条或彩色小标签/芯片时，每个亮起块遵守正交三层色：
* **翠绿 (Emerald)**：上边 `#7bf29b` | 主体 `#3cd070` | 下边 `#218544`
* **琥珀 (Amber)**：上边 `#ffd27d` | 主体 `#f09828` | 下边 `#a8550c`
* **珊瑚红 (Coral)**：上边 `#ff9999` | 主体 `#e05252` | 下边 `#912424`
* **奥术紫 (Purple)**：上边 `#e0aaff` | 主体 `#9d4edd` | 下边 `#5a189a`
* **天青蓝 (Cyan)**：上边 `#bae6fd` | 主体 `#38bdf8` | 下边 `#0284c7`
* **赤金 (Crimson Gold)**：上边 `#f5c542` | 主体 `#b7282e` | 下边 `#6e1418`

### 5.3 内凹深色屏高亮文字色（均配 `0 var(--u) 0 #3e3e3f` 文字阴影）
* **正常/运行绿**：`#55ff55`
* **待机/注意橙**：`#ffaa00`
* **告警/超时红**：`#ff5555`
* **高阶/特殊紫**：`#d56bff`
* **信息/链接青**：`#7dd3fc`

### 5.4 悬浮提示框 (Tooltip)
* 与主窗口/对话框同一套浅色外壳：`#cbccd4` 顶面、`#f2f2f2` 四边闭合包边、`#878fa5` 侧面、`#413f54` 外轮廓，按 2.3 节用双伪元素实现。
* 文字 `#3f4152`，无文字阴影；不得使用深色紫框旧样式。

---

## 6. 滚动条（正面色底 + 中央短槽 + 按钮式滑块）

轨道整条使用主界面正面色 `#cbccd4`，不画左侧深色分界。中央压出一条 `4u` 宽的凹槽（`#9a9fb4`），凹槽四周各 `1u` 白边（`#f2f2f2`），四边粗细一致并上下闭合，形成一个矩形短槽；短槽整体上下各留 `3u`，不要从轨道顶端一直贯到底端。滑块本身就是一个普通按钮：外轮廓包住顶面和底部 `2u` 侧面，顶面四边白包边闭合，顶面与侧面相接处不得再画横向深线；hover 不变色，也不支持按下。

```css
.ui-scroll {
  overflow-y: auto;
  scrollbar-width: auto;
  scrollbar-color: #cbccd4 #9a9fb4;
}

.ui-scroll::-webkit-scrollbar { width: 18px; height: 10px; }

/* 正面色底；中央 4u 槽 + 四周各 1u 白边；短槽整体上下各留 3u */
.ui-scroll::-webkit-scrollbar-track {
  background-color: #cbccd4;
  background-image:
    linear-gradient(#9a9fb4, #9a9fb4),
    linear-gradient(#f2f2f2, #f2f2f2);
  background-repeat: no-repeat;
  background-position: center center;
  background-size:
    8px calc(100% - 16px),
    12px calc(100% - 12px);
}

/* 滑块 = 顶面 + 四边白包边 + 2u 侧面，外面再包 1u 深色轮廓 */
.ui-scroll::-webkit-scrollbar-thumb {
  min-height: 48px;
  background-color: #878fa5; /* 底部 2u 侧面 */
  background-image:
    linear-gradient(#cbccd4, #cbccd4),   /* 顶面 */
    linear-gradient(#f2f2f2, #f2f2f2);   /* 顶面四边闭合白包边 */
  background-repeat: no-repeat;
  background-position: left 2px top 2px, left top;
  background-size:
    calc(100% - 4px) calc(100% - 8px),
    100% calc(100% - 4px);
  border: 2px solid #413f54; /* 外轮廓包住顶面与侧面 */
  box-shadow: none;
}
.ui-scroll::-webkit-scrollbar-thumb:hover { background-color: #878fa5; }
.ui-scroll::-webkit-scrollbar-corner { background: #cbccd4; }
```

一级子窗口的滚动条贴在一级包边内侧；二级深凹子窗口的滚动条贴在二级包边内侧。滚动条占独立窄列，内容不得压到轨道下方；轨道本身必须有不透明底色，不能出现透明缝。

---

## 7. 表单控件焦点框（下拉框与文本输入框）

下拉框与文本输入框在**鼠标点击**和键盘聚焦时都必须显示同一种“黑框”焦点，不能因为基础样式写了 `outline: none` 就在聚焦时没有反馈：

- 覆盖控件：`<select>`（包括自定义容器里的下拉框，例如 `.statsSince select`）、`<input type="text">`、`<input type="password">`、`<textarea>`，以及按字符编辑的时间输入框（如 `.timeField`）。
- 使用 `:focus`（不要只用 `:focus-visible`），保证鼠标点击即出现焦点框。
- 焦点值：`border-color: #fcfcfc; outline: 2px solid #413f54; outline-offset: 0; box-shadow: inset 0 4px 0 #696d88;`。
- 自定义容器里的下拉框，焦点规则要有足够的选择器优先级（例如 `.statsSince select:focus`），避免被后面基础样式的 `outline: none` 覆盖。
- 复选框/开关等非文本控件仍使用现有的 `:focus-visible` 处理；禁用控件不参与焦点。

```css
select:focus,
input[type="text"]:focus,
input[type="password"]:focus,
textarea:focus {
  border-color: #fcfcfc;
  outline: 2px solid #413f54;
  outline-offset: 0;
  box-shadow: inset 0 4px 0 #696d88;
}
```

---

## 8. 交付前自检清单

每次编写或修改 UI 代码后，必须逐项确认：
- [ ] 全局是否没有任何圆角（`border-radius: 0`）和模糊阴影？
- [ ] 所有边框、侧面厚度与内凹阴影是否 **100% 仅沿 Y 轴竖直分布**，没有任何左右明暗不对称？
- [ ] 英文/数字是否命中 `OPPO Sans`（动态数字开启 `tabular-nums`），中文是否命中 `MiSans`？
- [ ] 按钮按下（`:active`）时底部 `2u` 侧面是否完全隐藏，顶面与文字是否一起下沉 `2u`，外框上缘是否仍停在原位？
- [ ] 按钮顶面的四边包边是否完整，没有被底部侧面或外框压住？
- [ ] 激活标签页是否不绘制底部侧面，未激活标签页是否保留侧面？
- [ ] 滚动条是否是正面色底、中央 `4u` 矩形短槽、槽四周 `1u` 白边且上下闭合，且滑块外轮廓包住顶面与 `2u` 侧面、接缝处没有横线？
- [ ] 弹窗 / Toast / Tooltip 的侧面是否被外轮廓完整包住，没有用 `box-shadow: 0 Nu 0 side` 把侧面画到外框之外？
- [ ] 下拉框和文本输入框在鼠标点击/聚焦时是否都有黑框焦点，而没有只写 `outline: none`？
