# 更新日志

本文件记录**正式版**的主要变化，不包含 `-rc.N` 候选版；完整标签、预发布与提交对比见 [GitHub Releases](https://github.com/qingzhixing/oj-timer/releases) 和 Git 历史。版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/) 与 [版本管理规范](docs/versioning.md)。

## [1.15.2](https://github.com/qingzhixing/oj-timer/releases/tag/v1.15.2) - 2027-01-02

### 修复

- 跨设备同步：云端数据版本高于本机时不再直接拒绝，而是按已知字段合并并保留本机不认识的字段；旧版同步数据按迁移链升级，写回版本号不再降级，`clistRatings.version` 同样兼容。

## [1.15.1](https://github.com/qingzhixing/oj-timer/releases/tag/v1.15.1) - 2027-01-01

### 修复

- 跨设备同步：合入远端数据后重新执行同题别名对齐与历史清理，避免已完成题目仍以别名计时器出现在“正在解题”且点击完成无效；设置页“归档旧记录”仅在记录超过容量上限时显示。
- 跨设备同步：为进行中的计时器增加删除墓碑，已删除的旧计时器不会被另一台设备复活；内容没有变化时不再重复上传，并保留远端快照时间戳；同步文件升至 v4，旧版客户端会提示先更新扩展。
- 发布流程：Edge 商店发布操作遇到上一提交仍在审核（`InProgressSubmission`）时，保留已上传草稿并提示之后用 `edge-upload.yml` 的 `publish_only` 补发，不再让整个 Release 流水线失败。

### 变更

- 精简设置页说明与平台账号提示，删除与控件重复的辅助文字，缩短同步、clist、导出与反馈文案。
- 设置页平台账号行改为按内容自适应高度，去掉等高占位并压缩行间留白。

### 文档

- 新增[平台支持清单](docs/platforms.md)、本贡献指南与更新日志。

## [1.15.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.15.0) - 2026-12-23

### 新增

- 跨站同题别名扩展：洛谷远程题 `/problem/CF...`、`/problem/AT_...` 反推源站题目身份，旧 `lg:` 记录在后台唤醒时迁移到源站 key；AtCoder 题号统一小写；Codeforces 同题按归一化题名配对（忽略大小写、空白、标点与题号前缀）。
- 发布流程：正式版在创建 GitHub Release 后自动提交 Edge 商店（RC 跳过）。

## [1.14.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.14.0) - 2026-12-23

### 新增

- 支持编辑题目名称、题号与网站；默认只保存展示覆盖，勾选同步改绑时迁移计时器、历史与 clist 难度缓存。

### 修复

- 修复旧版重复题号前缀标题，并回传 canonical 题目信息。
- 统计页最近 AC 显示 clist 难度评分。

## [1.13.1](https://github.com/qingzhixing/oj-timer/releases/tag/v1.13.1) - 2026-12-23

### 修复

- 跨赛同题按别名匹配 AC，并让计时器与当前题的题号、标题对齐 canonical key。
- 记录超过 3000 条时才显示归档入口。

## [1.13.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.13.0) - 2026-12-22

### 新增

- 支持 Virtual Judge 题目页，并在 vjudge 与源站之间共用同一份计时器。

### 修复

- 合并同一道题的重复计时器并统一标题。

## [1.12.1](https://github.com/qingzhixing/oj-timer/releases/tag/v1.12.1) - 2026-12-21

### 新增

- 提示记录容量与同步条数，并支持归档旧记录。
- 发布流程：新增 Edge 商店上传脚本与手动工作流（后续正式版由 `release.yml` 自动提交）。

### 修复

- 修正 Edge Publish API 路径并增加只读凭据探测；缩短商店英文描述以满足长度限制。

## [1.12.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.12.0) - 2026-12-20

### 新增

- 支持 clist 难度标注与缓存，评分按难度档位着色。
- clist 难度缓存纳入 Gist 同步，并支持导出分析数据给 AI。
- 锁定 clist 凭据，支持逐行查看凭据配置状态。

### 修复

- 修复 clist 难度按平台查询匹配与评分在亮色背景下的可读性。

## [1.11.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.11.0) - 2026-12-20

### 新增

- 支持中英文界面国际化与手动切换界面语言。

### 修复

- 适配英文模式的记录页模式开关标签，避免说明文字触发控件 hover 描边。

## [1.10.1](https://github.com/qingzhixing/oj-timer/releases/tag/v1.10.1) - 2026-12-17

### 修复

- 修复胶囊本题记录面板重绘时重复堆叠。

## [1.10.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.10.0) - 2026-12-17

### 新增

- 跨设备同步包含设置项；AMO 改为 listed 自动提交并补充数据声明。

### 变更

- 拆分 background、popup、common 与 content 脚本，并加入脚本加载契约与架构说明。
- 统一 Chrome / Firefox 清单并按目标浏览器打包。

### 修复

- 修复 Firefox 滚动条不可见并统一下拉框样式；修复共用清单加载时的 `version_name` 警告。

## [1.9.1](https://github.com/qingzhixing/oj-timer/releases/tag/v1.9.1) - 2026-12-16

### 修复

- 修复 Firefox 弹窗裁切、草稿丢失与清单兼容。

## [1.9.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.9.0) - 2026-12-15

### 新增

- 新增记录页统计视图：平台芯片、时间范围、AC 数、用时、每日节奏、平台分布与最近 AC。
- 记录页支持明细 / 统计横向拨码开关；记录页与胶囊增加同题历史（个人最佳 PB）展示与记录面板。
- 按本地存储配额推导历史保留上限，并限制 Gist 上传条数。

### 修复

- 按验收反馈统一记录行、PB 配色、动作按钮语义色、hover 描边与胶囊气泡等宽。

## [1.8.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.8.0) - 2026-12-08

### 新增

- 支持按 5 / 15 / 30 / 60 分钟间隔自动同步 Gist，维护自动同步闹钟与下次同步时间。
- 设置页增加自动同步选项，并锁定已绑定的 Gist、分行显示同步状态。

## [1.7.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.7.0) - 2026-12-06

### 新增

- 增加胶囊开关、启用平台统计与诊断反馈入口。
- 首次安装默认关闭全部 OJ，并引导到设置页开启。

### 修复

- 修正键盘焦点下标签栏外轮廓；暂停计时改用灰色并取消阴影；同步 AC 后清理已结束的旧计时器。

## [1.6.1](https://github.com/qingzhixing/oj-timer/releases/tag/v1.6.1) - 2026-12-05

### 修复

- 删除 AC 后同步不再误报新增。
- Gist 锁定输入框增加悬停反馈。

## [1.6.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.6.0) - 2026-12-05

### 新增

- 支持手动同步到私有 Gist，包含进行中的计时器、设置与 AC 记录。
- Gist 输入锁定并支持点击复制链接；同步面板提供打开 Gist 的图标按钮。
- AC 统计改用平台全称，并调整记录 / 平台标签顺序。

### 修复

- 修复删除的 AC 被同步复活并改进同步界面；AMO 签名读取 CI 注入的凭据并支持补提交。

## [1.5.2](https://github.com/qingzhixing/oj-timer/releases/tag/v1.5.2) - 2026-12-05

### 修复

- 修复 LeetCode 自动 AC 检测的 400 错误。
- 缩短 AMO 签名 JWT 以避免 300 秒边界拒绝。

## [1.5.1](https://github.com/qingzhixing/oj-timer/releases/tag/v1.5.1) - 2026-12-05

### 修复

- 洛谷 / AtCoder 检测改由页面同源代取；洛谷只允许手动标记 AC，AtCoder 计时按检测时刻收尾。
- 修复洛谷标题抓取与 AcWing 登录态检测；AcWing 直接读页面 DOM 判定 AC，AtCoder 按提交时间收尾。

## [1.5.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.5.0) - 2026-12-05

### 新增

- 增加版本比较与更新结果判定，设置页支持手动检查更新。

### 修复

- 检查更新改读静态 `version.json`，避开 GitHub API 限流；精简设置页导出说明并重建截图。

## [1.4.1](https://github.com/qingzhixing/oj-timer/releases/tag/v1.4.1) - 2026-12-05

### 变更

- 新安装默认不自动开始计时。

### 修复

- web-ext 审批超时改用毫秒，避免签名步骤立即超时。

## [1.3.3](https://github.com/qingzhixing/oj-timer/releases/tag/v1.3.3) - 2026-12-05

### 变更

- 内容与 1.3.2 相同，仅更换版本号以绕开 AMO 已占用的 1.3.2。

## [1.3.2](https://github.com/qingzhixing/oj-timer/releases/tag/v1.3.2) - 2026-12-05

### 新增

- 加入 Firefox 补签名 workflow。

### 修复

- Firefox 最低版本改为 140，签名超时放宽并可降级；解压 Firefox 包前创建父目录；下载 unlisted 签名包时带上 AMO JWT。

## [1.3.1](https://github.com/qingzhixing/oj-timer/releases/tag/v1.3.1) - 2026-12-05

### 新增

- 强化当前题目标题带（内凹样式、题号下移）。
- 设置页新增项目信息与仓库入口；计时数据与设置支持分别导入导出、复制导出与合并导入。

### 修复

- 补齐平台标签栏下的白边。

## [1.3.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.3.0) - 2026-12-04

### 新增

- 支持编辑用时（滚轮弹窗、分离列表时间编辑入口、输入框与滚轮焦点）。
- 胶囊固定五键并禁用不可用动作，大计时器增加题目入口。
- 重置计时清零并暂停；完成态「重做」清空计时并统一空状态。

### 修复

- 统一用时滚轮、悬停描边与动作按钮的样式细节。

## [1.2.1](https://github.com/qingzhixing/oj-timer/releases/tag/v1.2.1) - 2026-12-04

### 新增

- 支持平台芯片拖动排序并标注测试版。

## [1.2.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.2.0) - 2026-12-04

### 新增

- 支持 LeetCode、牛客与 AcWing，并重排平台页。
- 支持按 OJ 开关入口并统计记录；记录页显示正在解题并精简 AC 统计。
- 非题目页保留当前计时并加速 AC 检测。

### 变更

- 增加共享计时契约，抽离轮询并集中写入口。

### 修复

- 平台二级标签与滚动布局、滚动条留白与标题栏品牌文案。

## [1.1.0](https://github.com/qingzhixing/oj-timer/releases/tag/v1.1.0) - 2026-12-03

### 变更

- 重构为正交浅色工业界面：冷蓝灰材质、蓝色高亮、深灰紫边框与浅色包边、白色边框内嵌窗口。
- 统一标签页、按钮按压、悬浮胶囊与设置页布局。

## 1.0.x（2026-12-03）

| 版本 | 变化 |
| --- | --- |
| [1.0.1](https://github.com/qingzhixing/oj-timer/releases/tag/v1.0.1) | 首个跨浏览器刷题计时扩展（Chrome / Firefox），支持手动开始、AC 检测与记录。 |
| [1.0.6](https://github.com/qingzhixing/oj-timer/releases/tag/v1.0.6) | 合并 1.0.2–1.0.5 的迭代：AE2 ME 终端风格界面、立体材质与 Ark Pixel 字体、图标与胶囊细节。 |
| [1.0.7](https://github.com/qingzhixing/oj-timer/releases/tag/v1.0.7) | 按钮悬停提亮、按下右下偏移。 |
| [1.0.8](https://github.com/qingzhixing/oj-timer/releases/tag/v1.0.8) | 按压态不位移、取消底部高光。 |
| [1.0.9](https://github.com/qingzhixing/oj-timer/releases/tag/v1.0.9) | 完成悬浮框侧面改为矩形。 |
| [1.0.10](https://github.com/qingzhixing/oj-timer/releases/tag/v1.0.10) | 紫色外框连续包住悬浮框侧面。 |
| [1.0.11](https://github.com/qingzhixing/oj-timer/releases/tag/v1.0.11) | 按压高光与 README 重构。 |
| [1.0.12](https://github.com/qingzhixing/oj-timer/releases/tag/v1.0.12) | 胶囊侧边收进内框、移除紫色焦点、图标加灰紫包边。 |
| [1.0.13](https://github.com/qingzhixing/oj-timer/releases/tag/v1.0.13) | 当前题目页、OJ 分页与 MiSans 字体。 |
| [1.0.14](https://github.com/qingzhixing/oj-timer/releases/tag/v1.0.14) | 新界面、MiSans / OPPO Sans 与当前题目跟随标签页。 |

1.0.2–1.0.5 没有单独的 GitHub Release，其改动包含在 1.0.6 中。