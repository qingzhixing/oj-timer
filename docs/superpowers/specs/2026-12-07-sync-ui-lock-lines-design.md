# Gist 绑定锁定与同步状态分行设计

> 状态：已实现，已验证。
> 日期：2026-12-07
> 范围：设置页跨设备同步区块；不改同步协议、存储结构或版本号。

## 目标

- Gist ID 一旦绑定，输入框不能再编辑，外观与“Token 已储存、不允许重新输入”的禁用态一致。
- 设置页同步状态不再把“上次同步 / 同步信息 / 下次同步”挤在一行，改为逐行显示。

## 非目标

- 不新增解锁或更换 Gist ID 的流程；更换仍通过“断开”后重新同步完成。
- 不改变 Token 的禁用逻辑、自动同步闹钟或 Gist 数据格式。
- 不清理 lastSummary 的文案长度；只负责分行显示。

## 行为

### Gist ID 锁定

- 已连接（sync.gistId 非空）时，#syncGist 保持 readOnly，并设置 tabIndex = -1，键盘无法进入。
- 锁定态颜色、背景、边框和内阴影完全复用 input:disabled 的色值：
  - 文字 #c3c6d4
  - 背景 #7f8499
  - 边框 #b9bccb
  - 内阴影 #5b5f76
  - opacity: 1
- 锁定态保留 hover：背景提亮到 #8f94a8，边框 #fcfcfc，outline 2px var(--edge)，作为“可点击复制”的反馈；可编辑态仍使用原有普通输入框样式。
- 保留点击锁定框复制 Gist 链接的现有行为；标题改为“已绑定，点击复制 Gist 链接”。
- 断开后恢复可编辑，颜色回到普通输入框。

### 同步状态分行

- #syncStatus 使用换行分隔，CSS 增加 white-space: pre-line。
- 依次输出以下行，缺失项不输出空行：
  1. 上次同步：时间；失败时为 上次同步失败：错误；从未同步时为 尚未同步。
  2. 同步信息：摘要（仅存在 lastSummary 时）。
  3. 下次同步：时间；未连接或没有 Token 时保留现有的可操作提示。
- 手动同步失败时的错误信息与“下次同步”也分行，不再用 · 拼接。
- “同步中…”和“正在断开…”仍为单行。

## 测试

- preview 的 syncstatustest 增加自动同步间隔与 nextSyncAt，断言状态为三行且分别以“上次同步：”“同步信息：”“下次同步：”开头。
- preview 的 synctest=1 断言 Gist 输入框只读、不可 Tab 进入，计算背景色和文字色与禁用 Token 输入框一致，且锁定态 hover 背景比默认背景更亮；synctest=0 断言断开后 Gist 可编辑。
- 现有单元测试、自动同步 preview 用例保持通过。
- 实现结果（2026-12-07）：node --check 四文件通过；tests pass=429 fail=0；六个同步 preview 全 PASS；package 退出码 0。

## 取舍

锁定态保留 readOnly 而不是 disabled，因为 disabled 会让点击复制 Gist 链接失效；视觉上通过锁定态 CSS 与 Token 禁用态对齐。若用户明确要求完全不可点击，再改为 disabled。
