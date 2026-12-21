# 语义化版本管理

> 状态：已定
> 最后核对：2026-12-17
> 依据：[语义化版本 2.0.0（中文版）](https://semver.org/lang/zh-CN/)
> 交接入口：下一个对话在改版本号、打标签或发布前，先读本文和 [发布与 Git](attempts/release-and-git.md)。

## 一句话规则

公开契约不兼容就升 MAJOR，兼容地新增功能就升 MINOR，兼容地修 Bug 就升 PATCH；预发布用 `-rc.N`，正式版去掉后缀；标签只增不改。

## 1. 标准本身

SemVer 的版本格式是：

```
MAJOR.MINOR.PATCH[-预发布标识][+构建元数据]
```

例如 `1.3.2`、`1.3.2-rc.1`、`1.4.0-rc.2`。核心三个数字必须是非负整数，不能有前导零；比较时按数值比较，不按字符串比较，所以 `1.9.1 < 1.10.0 < 1.11.0`。

### 1.1 三个数字分别管什么

| 变化 | 版本动作 | 说明 |
| --- | --- | --- |
| 不兼容的公开契约变化 | MAJOR + 1，MINOR 和 PATCH 归零 | 老用户/老数据无法按原方式继续使用 |
| 兼容地新增功能，或弃用公开契约 | MINOR + 1，PATCH 归零 | 旧用法仍然有效 |
| 兼容地修复错误 | PATCH + 1 | 只改实现，不改变公开契约 |

已经发布的版本内容不能再改。发现发布内容有错，也只能发一个新版本，不能移动旧标签。

`0.y.z` 表示初始开发阶段；`1.0.0` 用来定义公开 API。本项目已经处于 `1.x`，不再适用 `0.y.z` 的宽松规则。

### 1.2 预发布

预发布标识写在连字符后，用点分隔，例如 `1.3.2-rc.1`。标识只能使用 ASCII 字母、数字和连字符，不能有空白；纯数字标识不能有前导零，所以 `rc.01` 不合法，`rc.1` 合法。

预发布版本优先级低于对应的正式版：

```
1.3.2-rc.1 < 1.3.2-rc.2 < 1.3.2
```

数字标识按数值比较，所以 `rc.9 < rc.10`。标准给出的完整示例：

```
1.0.0-alpha < 1.0.0-alpha.1 < 1.0.0-alpha.beta
< 1.0.0-beta < 1.0.0-beta.2 < 1.0.0-beta.11
< 1.0.0-rc.1 < 1.0.0
```

### 1.3 构建元数据

构建元数据写在加号后，例如 `1.3.2+20261205`。它只用于构建信息，不参与优先级比较；只有构建元数据不同的两个版本优先级相同。本项目发布标签不使用构建元数据。

### 1.4 关于 v 前缀

`v1.3.2` 不是 SemVer 版本号本身，`v` 是 Git 标签的书写习惯。本项目的标签统一用 `v` + 完整版本号，清单和界面里的版本号不带 `v`（界面展示时由代码加 `v`）。

## 2. 本项目的公开契约

SemVer 要求先定义“公开 API”。对本扩展来说，公开契约是用户能感知、能依赖、跨版本必须保持兼容的东西：

1. **用户可见行为**：支持的 OJ 平台、题目识别、计时状态与动作（开始/暂停/继续/重置/完成/重做/清空）、AC 记录、通知、自动暂停、设置项及其含义。
2. **本地数据契约**：`chrome.storage.local` / `browser.storage.local` 中的键（`timers`、`history`、`settings`、`ui`）及字段含义。升级时必须能读旧数据；改名或删除字段必须带迁移。
3. **备份 JSON 契约**：导出文件的 `app`、`kind`、`version`、`timers`、`history`、`settings` 等字段，以及导入时对旧格式的兼容。备份里的 `version` 是**数据格式版本**，和产品 SemVer 是两套版本，不要混用。
4. **安装与权限契约**：支持的浏览器和最低版本、声明的权限、安装/升级后原有计时和记录不丢失。
5. **平台契约**：已支持的平台与对应域名；删掉一个平台、改题目 ID 语义，都是不兼容变化。

以下内容**不是**公开契约，改动它们本身不触发版本升级：内部函数名、文件拆分、DOM 结构、CSS 类名、测试名称、内部消息名、注释和文档措辞。纯重构、补测试、改文档、换构建脚本，等下一次真正发布时再随版本走，不单独造版本号。

备份格式的补充规则：

- 新增**可选**字段、旧导入代码能忽略它：可以保持 `version: 1`，属于兼容新增。
- 改变必填字段、删除字段、改变字段含义，或不再接受旧格式：必须提升备份 `version`，并按兼容性决定产品版本是 MINOR 还是 MAJOR。
- 旧版 AC-only JSON 仍要能导入；取消这种兼容属于不兼容变化。

## 3. 本项目怎么判断升哪一位

| 变更 | 版本 | 本项目例子 |
| --- | --- | --- |
| 不兼容 | MAJOR | 删除平台；删除计时动作；改计时合并身份；改备份 JSON 必填字段且不兼容旧文件；删除旧数据迁移；改存储键且不迁移 |
| 兼容新增 | MINOR | 新增平台；新增设置项（有默认值）；新增导出 kind；新增可选备份字段；新增“复制导出”这类功能 |
| 兼容修复 | PATCH | AC 识别错误；用时计算错误；暂停/继续状态错；导入去重错误；界面遮挡；安全修复但不改变用法 |
| 不单独升版本 | 无 | 文档、测试、注释、纯重构、商店素材、CI 脚本；随下一次发布 |

判断顺序：

1. 先问“旧版本的用户数据、备份文件、操作习惯还能不能继续用”。不能，就是 MAJOR。
2. 再问“是不是新增了用户能感知的能力”。是，就是 MINOR。
3. 否则是修错或内部调整。修错是 PATCH；没有行为变化就不单独升版本。
4. 拿不准时取大的一位，不要用 PATCH 偷偷塞功能。

### 3.1 当前版本线的特别提醒

当前 `main` 是 `1.12.1`（`v1.12.1-rc.2` 已于 2026-12-21 发布（prerelease，无 xpi，修复商店英文描述超 132 字符）；`v1.12.1-rc.1` 已于 2026-12-21 发布（prerelease，无 xpi），核心版本 `1.12.1`；上一个正式版 `v1.12.0` 已于 2026-12-20 发布（含已签名 xpi，AMO listed 自动提交成功并已公开上架；`version.json` 已指向 `v1.12.0`），核心版本 `1.12.0`；`v1.12.0-rc.2` 已于 2026-12-20 发布（prerelease，无 xpi）；`v1.12.0-rc.1` 已于 2026-12-20 发布（prerelease，无 xpi）；上一个正式版 `v1.11.0` 已于 2026-12-20 发布（含已签名 xpi，AMO listed 已公开上架），核心版本 `1.11.0`；`v1.11.0-rc.3` 已于 2026-12-18 发布（prerelease，无 xpi）；`v1.11.0-rc.2` 已于 2026-12-18 发布（prerelease，无 xpi）；`v1.11.0-rc.1` 已于 2026-12-17 发布；`v1.10.1` 正式版已于 2026-12-17 发布；`v1.10.1-rc.1` 已于 2026-12-17 发布；`v1.10.0` 正式版已于 2026-12-17 发布；`1.9.1` 于 2026-12-17 发布正式版），这是「clist 难度标注」的 MINOR 版本线：后台 `background-difficulty.js` 统一请求 clist.by 并按 ≥8 秒间隔限速，缓存 7 天、最多 5000 条且按 `fetchedAt` 淘汰最旧；弹窗当前题与记录行只在 Rating 数字上使用白字配档位色 Y 轴硬阴影（标题保持原样），凭据改为单框粘贴「用户名:API Key」并逐行显示状态、保存后输入框锁定（清除凭据后才能重设）、凭据与运行态仅本机明文且不进备份/同步/诊断/分析数据导出，难度缓存随 Gist 同步（最多 5000 条），设置页「导出分析数据」按 7/14/30/60/90 天、半年、1 年或全部导出含统计、预计算分析与逐条 AC 记录的 JSON（无提示词、过滤空分桶），弹窗只读后台缓存、不直接请求；上一版本线 `1.11.0` 是「中英文国际化」的 MINOR 版本线：运行期用户可见文案、平台元数据与清单名称/描述支持简体中文与英文，默认自动跟随浏览器语言，并可在设置页手动切换（选项以母语名称 English / 简体中文显示，其他语言回退英文，默认 `en`），新增 `common-i18n.js`、`_locales/en`、`_locales/zh_CN`、英文 README（`README.en.md`）、英文商店文案与 `store/assets/en/`，并修复英文模式开关 `Details` 标签在 96px 拨码开关内贴边。上一版本线 `1.10.1` 是 `1.10.0` 正式版之后只修 Bug 的 PATCH 线：`v1.10.1` 汇总 `v1.10.1-rc.1` 的修复（胶囊本题记录面板重绘时重复堆叠，`renderRecords()` 重绘前先清空标题与列表，避免重复追加标题、题号与记录行）。上一版本线 `1.10.0` 是「同步设置与 Firefox 弹窗修复」的 MINOR 版本线：`v1.10.0-rc.1` 让 Gist 跨设备同步同时包含设置（按最近修改时间以较新一方为准，旧同步文件仍可读），并修复 Firefox 弹窗滚动条不可见、统一下拉框样式与 Firefox 加载清单时的 `version_name` 警告。上一版本线 `1.9.0` 已发布（2026-12-15），这是「记录页统计视图与同题历史」的 MINOR 版本线（`v1.9.0-rc.2` 是正式版前最后一个候选）：记录页每条 AC 一行、同题最快一条标 PB，页头可切到统计模式，按 24 小时到半年、1 年或全部的时间窗查看 AC 次数、用时、连续天数、柱状图与平台分布，点击胶囊时间展开本题记录，并按本机配额与 Gist 体积预算管理记录容量；`v1.9.0-rc.1` 引入记录页统计视图、同题历史与 PB 及容量管理，`v1.9.0-rc.2` 收尾统计布局与动作按钮语义色，`v1.9.0` 在正式版前把记录与统计合并为记录页内的明细/统计拨码开关并完成交互打磨。上一版本线「Gist 自动同步」：设置页可选 5/15/30/60 分钟自动同步，默认关闭；仅在已连接 Gist 且本机有 Token 时运行，手动同步会重新计时，状态行显示下次同步时间；`v1.8.0-rc.1` 加入自动同步，`v1.8.0-rc.2` 锁定已绑定的 Gist ID、保留悬停提亮与点击复制，并把同步状态拆成上次同步/同步信息/下次同步三行；`v1.8.0` 汇总以上改动。上一版本线 `1.7.0` 已发正式版（2026-12-06），这是「胶囊开关与反馈诊断」的 MINOR 版本线：设置页可关闭悬浮计时胶囊，记录页只统计已启用的 OJ，设置页可导出脱敏诊断并跳转反馈入口，首次安装默认关闭全部 OJ；`v1.7.0-rc.1` 曾误发撤回，`-rc.2` 重新发布上述功能，`-rc.3` 修复键盘焦点下标签外轮廓，`-rc.4` 让暂停计时显示为灰色并去掉文字阴影；`-rc.5` 修复跨设备同步 AC 后另一台设备残留旧计时器，并让同步结果摘要常驻设置页。上一版本线 `1.6.1` 已发布（2026-12-05），这是「跨设备同步」的 MINOR 版本线：手动把 AC 记录和进行中的计时器写入私有 Gist，不同步设置；计时器在另一台设备以暂停状态恢复，Gist JSON 以两空格缩进美化，Token 输入框在已连接且本机有 Token 时锁定。`v1.6.0-rc.1` 已发布（Gist 同步首版）；`-rc.2` 在正式版前加入进行中计时器同步并去掉设置同步；`-rc.3` 已发布，修复删除的 AC 被 Gist 历史复活（同步文件升到 version 2 并写入删除墓碑），同时改进同步输入框与 Gist 打开按钮；`-rc.4` 已发布，Gist 打开按钮缩到与输入框等高，已保存的 Gist ID 锁定为只读、点击即复制链接，仍留在 `1.6.0` 线内。`v1.6.0` 正式版已发布（2026-12-05），在 `-rc.4` 基础上把记录页提前到平台页之前，并让记录页 AC 统计显示平台全称。`v1.6.1` 已发布（2026-12-05），修复删除 AC 后同步误报新增，并给已锁定的 Gist ID 输入框增加悬停反馈；这次按用户指定直接发正式版，未开 RC。`1.7.0` 已发正式版；`1.8.0` 已于 2026-12-08 发布正式版；`1.9.0` 已于 2026-12-15 发布正式版；`1.9.1` 已于 2026-12-17 发布正式版，1.10.0 的候选从 `1.10.0-rc.1` 起；1.10.0 正式版已发布（2026-12-17）；1.10.1 正式版的 AMO listed 自动提交当时因 Firefox add-on 尚未公开上架（匿名查询 HTTP 401）按设计跳过，只发未签名 zip、暂无 xpi；Firefox AMO listed 首次由维护者手动提交 1.10.0，已于 2026-12-20 通过审核并公开上架，1.10.1 不再单独上传（由 1.11.0 覆盖）。1.11.0 是新增国际化功能的 MINOR 版本线，候选 `v1.11.0-rc.1` 已于 2026-12-17 发布（prerelease，无 xpi），`v1.11.0-rc.2` 已于 2026-12-18 发布（prerelease，无 xpi），`v1.11.0-rc.3` 已于 2026-12-18 发布（prerelease，无 xpi）；`version.json` 已指向 `v1.11.0`。上一版本线 `1.5.2` 已发布（LeetCode 中文站提交查询移除不存在的 `titleSlug`，修复自动 AC 的 HTTP 400；AMO 签名 JWT 缩短到 240 秒），再上一条 `1.5.1` 已发布（洛谷手动标记、AcWing 读页面 DOM、AtCoder 按提交时间收尾）。从 `v1.4.1` 起发布流程固定为 **RC 不签名、只有正式版签名**：`release.yml` 对 `-rc.N` 标签跳过 AMO 签名，RC 只发 zip，因此不会占用 AMO 版本号，正式版沿用 RC 的核心版本。

- 历史例外：`v1.4.0-rc.1` 签名后把 `1.4.0` 占进了 AMO（见 [attempts/firefox-signing.md](attempts/firefox-signing.md)），所以那次的正式版改成了 `1.4.1`；新流程下不会再发生。
- 如果中途加入了原本计划外的不兼容变化：把版本基改成 `2.0.0-rc.1` 再继续。
- 如果有不兼容变化：改成 `2.0.0-rc.1`。
- `1.3.1-rc.6` 曾经在 RC 阶段加入“复制导出”功能，严格按 SemVer 应算 MINOR；但 `v1.3.1` 已经发布且不可变，这条只作为历史偏差记录，不回改已发布版本。

## 4. 预发布与正式版流程

### 4.1 开一条新版本线

先定目标核心版本，再开 `-rc.1`，不要先随便写一个 RC 再倒推：

| 本次计划 | 第一条 RC | 正式版 |
| --- | --- | --- |
| 只修 Bug | `1.3.2-rc.1` | `1.3.2` |
| 只修 Bug（已发布） | `1.5.1-rc.3` | `1.5.1` |
| 只修 Bug（已发布） | `1.5.2-rc.1` | `1.5.2` |
| 有兼容新功能（已发布） | `1.6.0-rc.1` → `1.6.0-rc.4` | `1.6.0` |
| 有兼容新功能 | `1.5.0-rc.1` | `1.5.0` |
| 有不兼容变化 | `2.0.0-rc.1` | `2.0.0` |

RC 不提交 AMO 签名，所以不占 AMO 版本号；正式版始终沿用 RC 的核心版本。

RC 序号只在产生新候选时递增：`rc.1`、`rc.2`、`rc.3`。不要复用旧序号，不要把已经推送的 RC 标签指到新提交。

例外：`v1.6.1` 由用户指定版本，直接从 `main` 发正式版，未开 RC；正常流程仍应先开 `-rc.1`。

### 4.2 正式版

正式版和最后一条 RC 使用同一个核心版本，只去掉后缀：`1.4.0-rc.1` → `1.4.0`。正式版提交可以只改版本展示和清单；如果代码和最后一条 RC 完全一致，这是正常的“去后缀”提交。

RC 不签名，只有正式版把 `version` 提交给 AMO，所以 RC 不会占用版本号。**不要给 RC 加签名，也不要用四段版本号给 RC 留号**：Firefox 按数值比较，`1.4.0.1` 比 `1.4.0` 大，四段 RC 会排到正式版之后。

正式版标签是普通 Release；`-rc.N` 标签是 prerelease。两者都由 `.github/workflows/release.yml` 根据标签是否带 `-rc.` 判断。

### 4.3 标签规则

- 标签名：`v` + 完整 SemVer，例如 `v1.3.2-rc.1`、`v1.3.2`。
- 必须打 annotated tag，不打 lightweight tag。
- 标签不可移动、不可删除后重打。发布错了就发下一个版本；如果只是文档错误，改 main 文档，不要动标签。
- 标签指向的提交必须让 `manifest.json` 的 `version` 等于标签去掉 `v` 后的核心版本；RC 后缀只出现在 `version-name.txt` 的完整版本和标签里（Chrome 包会把它注入 `manifest` 的 `version_name`，Firefox 包不包含 `version_name`）。Release workflow 会检查这一点。

## 5. 版本号出现的位置

改版本号时逐项检查。行号以当前提交为准，改完用 `git grep` 重新找一遍。

| 位置 | 字段/内容 | 说明 |
| --- | --- | --- |
| `manifest.json:4` | `version` | Chrome/Firefox 共用清单的核心版本；只写核心版本，如 `1.3.2` |
| `version-name.txt:1` | 完整版本 | 如 `1.3.2-rc.1`；`scripts/package.py` 校验核心版本与清单一致，并在 Chrome 包注入 `version_name`；Firefox 包不包含 `version_name` |
| `popup.html:20` | `#ver` | 标题栏版本徽标，显示 `v1.3.2-rc.1` |
| `popup.html:126` | `#projectVersion` | 设置页项目信息卡，显示完整版本 |
| `tests/preview.html:17` | `SAMPLE.versionName` | 预览页默认版本 |
| `tests/preview.html:55` | mock `getManifest` 的 version/version_name | 预览页 mock 清单 |
| `store/README.md` | 上传文件名、截图版本要求、当前版本 | 商店上架清单；行号会变，按内容搜索 |
| `store/build_assets.py:118,142,161` | 商店图页脚版本 | 改完必须重新生成素材 |
| `docs/attempts/README.md:5` | 代码基线 | 尝试记录索引的基线 |
| `docs/attempts/release-and-git.md:33` | 当前 main 清单与标签历史 | 发布后补一行；历史标签不要删 |
| `docs/attempts/release-and-git.md:56` | 版本历史链接 | 正式版发布后追加 |
| `docs/privacy.html:127` | “适用版本” | 不随每次发版改；只有隐私政策范围变化才改 |
| `docs/screenshot-popup.png` | 截图内版本 | 由 headless Chrome 重新截图，不是手改 |
| `store/assets/*.png` | 商店截图/宣传图内版本 | 由 `store/build_assets.py` 重新生成 |
| `scripts/package.py` | 无硬编码 | 共用清单的 `version` 决定两个 zip 名，`version-name.txt` 的完整版本写入 Chrome 包的 `version_name`；两个 zip 内的清单由共用清单按目标浏览器生成，不用手改 |
| `tests/run-tests.js:1241` | 备份测试夹具里的 `1.3.1` | 测试数据，不是发布面；除非夹具语义需要，不要为发版改它 |

生成物 `dist/*.zip` 是构建产物，不进版本提交。

## 6. 发布检查清单

1. **定版本**：按第 3 节判断 MAJOR/MINOR/PATCH；先写目标核心版本，再开 `-rc.1`。
2. **改所有版本面**：按第 5 节逐项改；共用清单、`version-name.txt`、界面、预览、商店文档、素材脚本、尝试记录都要同步。发布正式版还要按 [release-version-json.md](release-version-json.md) 把 `version.json` 的 `version` 改成核心版本并推送 `main`（RC 跳过校验）。
3. **处理同尺寸改动**：版本号字节数经常相同，Git 可能认为文件没变。改完后触摸相关文件再 `git add`，并用 `git show :manifest.json`、`git show :version-name.txt`、`git show :version.json` 确认暂存内容，不要只看 `git status`。`1.4.1` → `1.5.0` 的 `version.json` 就是同尺寸改动，v1.5.0 首次打 tag 时因它没进提交而失败。
4. **跑验证**：
   ```bash
   for f in common*.js polling.js background*.js content*.js popup*.js; do node --check "$f" || exit 1; done
   node tests/run-tests.js
   python scripts/package.py
   git diff --cached --check
   ```
5. **分开提交**：功能一个提交，版本号和素材一个提交；不要把功能混进发布提交。
6. **推 main 等 CI**：CI 通过后再打标签，不要在 CI 失败时删标签重打。
7. **打标签并推送**：
   ```bash
   git tag -a v1.3.2-rc.2 -m "v1.3.2-rc.2"
   git push github v1.3.2-rc.2
   ```
8. **核对 Release**：确认 `-rc.N` 是 prerelease、正式版不是；确认两个 zip 和 `SHA256SUMS.txt` 都在，且 zip 内清单版本等于标签核心版本；正式版另确认 `main` 的 `version.json` 已指向该版本。Firefox 正式版由 `release.yml` 按 listed 自动提交（首次 listed 版本需先在 AMO 控制台手动上传），日志出现 `skipped:` 且只发 zip 属于预期；如果 AMO 已创建该版本但 Release 没有 xpi，用 `sign-firefox.yml`（`submit=false`）补挂，不要重新上传同版本号。首次 listed 上传见 `store/README.md` 与 `docs/attempts/firefox-signing.md`。
9. **补文档**：发布后在 `docs/attempts/release-and-git.md` 的标签历史和版本历史里各补一条，再提交一次文档。

## 7. 发布说明怎么写

- 标题用完整版本号，例如 `v1.3.2-rc.2` 或 `v1.3.2`。
- 分组写：新增、修复、变更、移除、安全。只写用户能感知的内容，不写内部函数名和测试细节。
- 涉及备份格式、存储迁移、权限变化时，单独写“兼容性”一段，说明旧数据/旧备份还能不能用。
- RC 说明要写清这是候选版；正式版说明不要写“测试版”。
- 发布说明里的版本必须和标签、清单、界面一致。

## 8. 当前状态

- 上一个候选：`v1.8.0-rc.2`，提交 `1dc5740`，标签与 GitHub Release 已发布（prerelease，2026-12-07）；`oj-timer-1.8.0-chrome.zip`（2177812 B，sha256 `55975e09…`）、`oj-timer-1.8.0-firefox.zip`（2177940 B，sha256 `e262c690…`）与 `SHA256SUMS.txt`（185 B，sha256 `40de2de5…`）已用 Release 资产元数据与 `SHA256SUMS.txt` 核对，并下载后 `sha256sum -c` 通过；CI run 47816106944 与 Release run 47816323503 均成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.7.0`。
- 上一个候选：`v1.9.0-rc.1`，提交 `8a29de4`，标签与 GitHub Release 已发布（prerelease，2026-12-14）；`oj-timer-1.9.0-chrome.zip`（2185921 B，sha256 `87d3fde9…`）、`oj-timer-1.9.0-firefox.zip`（2186048 B，sha256 `3c2eca31…`）与 `SHA256SUMS.txt`（185 B，sha256 `94cce94f…`）已用 Release 资产元数据核对；Release run 49306861291 成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.8.0`。
- 上一个候选：`v1.9.0-rc.2`，提交 `2f02e44`，标签与 GitHub Release 已发布（prerelease，2026-12-15）；`oj-timer-1.9.0-chrome.zip`（2187910 B，sha256 `364988ea…`）、`oj-timer-1.9.0-firefox.zip`（2188037 B，sha256 `8d18d781…`）与 `SHA256SUMS.txt`（185 B，sha256 `e69f53a8…`）已用 Release 资产元数据核对，并下载后 `sha256sum -c` 通过；CI run 49339989075 与 Release run 49340233556 均成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.8.0`。
- 上一个候选：`v1.10.0-rc.1`，提交 `05ac466`，标签与 GitHub Release 已发布（prerelease，2026-12-17）；`oj-timer-1.10.0-chrome.zip`（2201955 B，sha256 `842703d7…`）、`oj-timer-1.10.0-firefox.zip`（2202098 B，sha256 `3af6f7f4…`）与 `SHA256SUMS.txt`（187 B，sha256 `f7fa22a8…`）已用 Release 资产元数据核对，并下载后 `sha256sum -c` 通过；Chrome zip 内 manifest 是 1.10.0 / 1.10.0-rc.1，Firefox zip 内 manifest 是 1.10.0（无 `version_name`），两个 zip 均 87 个条目；CI run 49980914525 与 Release run 49981054041 均成功；无 xpi（RC 不签名），`version.json` 当时仍指向 `v1.9.1`。
- 上一个候选：`v1.10.1-rc.1`，提交 `ffb4469`，标签与 GitHub Release 已发布（prerelease，2026-12-17）；`oj-timer-1.10.1-chrome.zip`（2202021 B，sha256 `f603400b…`）、`oj-timer-1.10.1-firefox.zip`（2202172 B，sha256 `17b6316a…`）与 `SHA256SUMS.txt`（187 B，sha256 `38602ec2…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 1.10.1 / 1.10.1-rc.1，Firefox zip 内 manifest 是 1.10.1（无 `version_name`），两个 zip 均 87 个条目；CI run 50046138912 与 Release run 50046410509 均成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.10.0`。
- 上一个候选：`v1.11.0-rc.1`，提交 `e749d73`，标签与 GitHub Release 已发布（prerelease，2026-12-17）；`oj-timer-1.11.0-chrome.zip`（2,214,228 B，sha256 `bce800b5…`）、`oj-timer-1.11.0-firefox.zip`（2,214,377 B，sha256 `8f75a391…`）与 `SHA256SUMS.txt`（187 B，sha256 `f00b80c4…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.11.0` / `1.11.0-rc.1`，Firefox zip 内 manifest 是 `1.11.0`（无 `version_name`），两个 zip 均 90 个条目并含 `_locales/en/messages.json`、`_locales/zh_CN/messages.json`；CI run 50089173408 与 Release run 50089429183 均成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.10.1`。
- 上一个候选：`v1.11.0-rc.2`，提交 `ef793ca`，标签与 GitHub Release 已发布（prerelease，2026-12-18）；`oj-timer-1.11.0-chrome.zip`（2,215,638 B，sha256 `4f006cf6…`）、`oj-timer-1.11.0-firefox.zip`（2,215,787 B，sha256 `e949a6eb…`）与 `SHA256SUMS.txt`（187 B，sha256 `ee32d4ae…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.11.0` / `1.11.0-rc.2`，Firefox zip 内 manifest 是 `1.11.0`（无 `version_name`），两个 zip 均 90 个条目并含 `_locales/en/messages.json`、`_locales/zh_CN/messages.json`；CI run 50189213487 与 Release run 50189411653 均成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.10.1`。
- 最新候选：`v1.11.0-rc.3`，提交 `4e17a09`，标签与 GitHub Release 已发布（prerelease，2026-12-18）；`oj-timer-1.11.0-chrome.zip`（2,215,691 B，sha256 `358be3c8…`）、`oj-timer-1.11.0-firefox.zip`（2,215,840 B，sha256 `5ea44a91…`）与 `SHA256SUMS.txt`（187 B，sha256 `6ac5a8a4…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.11.0` / `1.11.0-rc.3`，Firefox zip 内 manifest 是 `1.11.0`（无 `version_name`），两个 zip 均 90 个条目并含 `_locales/en/messages.json`、`_locales/zh_CN/messages.json`；CI run 50233932243 与 Release run 50234020178 均成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.10.1`。
- 最新候选：`v1.12.1-rc.2`，提交 `4781f71`，标签与 GitHub Release 已发布（prerelease，2026-12-21，无 xpi）；`oj-timer-1.12.1-chrome.zip`（2,232,045 B）、`oj-timer-1.12.1-firefox.zip`（2,232,201 B）与 `SHA256SUMS.txt`（187 B）；CI run 与 Release run 均成功。
- 候选：`v1.12.1-rc.1`，提交 `2929a11`，标签与 GitHub Release 已发布（prerelease，2026-12-21，无 xpi）；`oj-timer-1.12.1-chrome.zip`（2,232,097 B，`version_name` 为 `1.12.1-rc.1`）、`oj-timer-1.12.1-firefox.zip`（2,232,253 B，无 `version_name`）与 `SHA256SUMS.txt`（187 B）；CI run 与 Release run 均成功。
- 最新正式版：`v1.12.0`，提交 `ae4f97e`，标签与 GitHub Release 已发布（非 prerelease，2026-12-20）；`oj-timer-1.12.0-chrome.zip`（2,230,434 B，sha256 `6094015d…`）、`oj-timer-1.12.0-firefox.zip`（2,230,595 B，sha256 `1e43d9c5…`）、`oj-timer-1.12.0-firefox.xpi`（AMO 签名，2,260,998 B，sha256 `1f7a2cee…`）与 `SHA256SUMS.txt`（281 B，sha256 `180358b8…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.12.0` / `1.12.0`，Firefox zip 与 xpi 内 manifest 是 `1.12.0`（无 `version_name`），两个 zip 均 92 个条目，xpi 共 97 个条目并含 `META-INF/cose.manifest`、`cose.sig`、`manifest.mf`、`mozilla.sf`、`mozilla.rsa`；CI run 50625473760 与 Release run 50625727483（3m7s）均成功，AMO listed 自动提交成功、1.12.0 已公开上架并在 Release 内产出已签名 xpi；`version.json` 指向 `v1.12.0`。
- 上一个正式版：`v1.11.0`，提交 `cdd84d2`，标签与 GitHub Release 已发布（非 prerelease，2026-12-20）；`oj-timer-1.11.0-chrome.zip`（2,215,682 B）、`oj-timer-1.11.0-firefox.zip`（2,215,835 B）、`oj-timer-1.11.0-firefox.xpi`（AMO 签名，2,245,138 B）与 `SHA256SUMS.txt`（281 B）已由 Release 资产元数据核对（未下载复算哈希）；CI run 50598672523 与 Release run 50598677908（4m43s）均成功，AMO listed 自动提交成功、1.11.0 已公开上架并在 Release 内产出已签名 xpi；`version.json` 指向 `v1.11.0`。
- 上一个正式版：`v1.10.1`，提交 `03d6aee`，标签与 GitHub Release 已发布（非 prerelease，2026-12-17）；`oj-timer-1.10.1-chrome.zip`（2,202,013 B，sha256 `53e36e4c…`）、`oj-timer-1.10.1-firefox.zip`（2,202,168 B，sha256 `64b2b7d0…`）与 `SHA256SUMS.txt`（187 B，sha256 `03f5ed5c…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.10.1` / `1.10.1`，Firefox zip 内 manifest 是 `1.10.1`（无 `version_name`），两个 zip 均 87 个条目；CI run 50053318109 与 Release run 50053495368（约 22 秒）均成功，AMO listed 自动提交因 add-on 尚未公开上架（匿名查询 HTTP 401）按设计跳过，只发 zip、暂无 xpi，需在现有 add-on 手动上传 1.10.1，审核通过后用 `sign-firefox.yml`（`submit=false`）补挂；`version.json` 指向 `v1.10.1`。
- 上一个正式版：`v1.10.0`，提交 `38f1eb4`，标签与 GitHub Release 已发布（非 prerelease，2026-12-17）；`oj-timer-1.10.0-chrome.zip`（2201947 B，sha256 `4b26820f…`）、`oj-timer-1.10.0-firefox.zip`（2202103 B，sha256 `9d59fdf9…`）与 `SHA256SUMS.txt`（187 B，sha256 `f0a94da0…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 1.10.0 / 1.10.0，Firefox zip 内 manifest 是 1.10.0（无 `version_name`，9 个 `background.scripts`，三项 `data_collection_permissions`），两个 zip 均 87 个条目；CI run 50019783698 与 Release run 50019962677 均成功，AMO listed 自动提交因版本已存在按设计跳过（`skipped:version-exists`），只发 zip、暂无 xpi；Firefox AMO listed 1.10.0 由维护者首次手动提交，审核通过后用 `sign-firefox.yml`（`submit=false`）补挂；`version.json` 指向 `v1.10.0`。
- 上一个正式版：`v1.9.1`，提交 `6846ecd`，标签与 GitHub Release 已发布（非 prerelease，2026-12-17）；`oj-timer-1.9.1-chrome.zip`（2190446 B，sha256 `d5c753d2…`）、`oj-timer-1.9.1-firefox.zip`（2190568 B，sha256 `8ae64c9f…`）、`oj-timer-1.9.1-firefox.xpi`（AMO 签名，2217133 B，sha256 `bfa522b7…`）与 `SHA256SUMS.txt`（278 B，sha256 `e939608e…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 1.9.1 / 1.9.1，Firefox zip 与 xpi 内 manifest 是 1.9.1（无 `version_name`），xpi 共 80 个条目并含 `META-INF/mozilla.rsa`；CI run 49842901260 与 Release run 49843122492（4m30s）均成功，AMO 签名在 Release run 内完成；本次按用户指定直接发正式版，没有 RC；`version.json` 指向 `v1.9.1`。
- 上一个正式版：`v1.9.0`，提交 `180f0a7`，标签与 GitHub Release 已发布（非 prerelease，2026-12-15）；`oj-timer-1.9.0-chrome.zip`（2189648 B，sha256 `39540453…`）、`oj-timer-1.9.0-firefox.zip`（2189776 B，sha256 `4e51399c…`）、`oj-timer-1.9.0-firefox.xpi`（AMO 签名，2216306 B，sha256 `7889dca7…`）与 `SHA256SUMS.txt`（278 B，sha256 `32ea1a0f…`）已下载并 `sha256sum -c` 全部通过；两个 zip 内 manifest 都是 1.9.0 / 1.9.0，xpi 共 80 个条目（含 `META-INF/mozilla.rsa`）、manifest 也是 1.9.0 / 1.9.0；CI run 49465996929 与 Release run 49466103718（6m49s）均成功，AMO 签名在 Release run 内完成；`version.json` 指向 `v1.9.0`。
- 上一个正式版：`v1.8.0`，提交 `0c420bd`，标签与 GitHub Release 已发布（非 prerelease，2026-12-08）；`oj-timer-1.8.0-chrome.zip`（2177801 B，sha256 `059703e5…`）、`oj-timer-1.8.0-firefox.zip`（2177930 B，sha256 `7a9edfa6…`）、`oj-timer-1.8.0-firefox.xpi`（AMO 签名，2203721 B，sha256 `21b0683e…`）与 `SHA256SUMS.txt`（278 B，sha256 `197adb11…`）已下载并 `sha256sum -c` 全部通过；两个 zip 内 manifest 都是 1.8.0 / 1.8.0，xpi 共 80 个条目（含 `META-INF/mozilla.rsa`）、manifest 也是 1.8.0 / 1.8.0；CI run 47963666579 与 Release run 47963818610（6m13s）均成功，AMO 签名在 Release run 内完成；`version.json` 指向 `v1.8.0`。
- 上一个正式版：`v1.7.0`，提交 `0718ca5`，标签与 GitHub Release 已发布（非 prerelease）；`oj-timer-1.7.0-chrome.zip`（2176584 B，sha256 `26258fcc…`）、`oj-timer-1.7.0-firefox.zip`（2176713 B，sha256 `31d407c9…`）、`oj-timer-1.7.0-firefox.xpi`（AMO 签名，2202429 B，sha256 `46981ae4…`）与 `SHA256SUMS.txt`（278 B，sha256 `82c2b61b…`）已下载并 `sha256sum -c` 全部通过；CI run 47629033975 与 Release run 47629094686（30m28s）均成功。AMO 首次提交在 30 分钟内未返回人工审核，约 40 小时后变为 `public`（审批页 https://addons.mozilla.org/en-US/developers/addon/9ff86a33a14a4d6ca905/versions/6816163 ），补签名 run 47960970521 已把 xpi 附到 Release；xpi 共 80 个条目，manifest 的 `version` 与 `version_name` 都是 1.7.0。
- 上一个正式版：`v1.6.1`，提交 `4cf5c28`，标签和 GitHub Release 已发布（非 prerelease）；`oj-timer-1.6.1-chrome.zip`（2174092 B，sha256 `4b9e4770…`）、`oj-timer-1.6.1-firefox.zip`（2174220 B，sha256 `1cf545b4…`）、`oj-timer-1.6.1-firefox.xpi`（AMO 签名，2199722 B，sha256 `1a7500b0…`）与 `SHA256SUMS.txt`（278 B）已 `sha256sum -c` 核对；CI run 47528581143 与 Release run 47528662332 均成功，AMO 签名在 Release run 内自动完成。这次按用户指定直接发正式版，没有 RC 标签。
- 上一个正式版：`v1.6.0`，提交 `52e3b5e`，标签和 GitHub Release 已发布（非 prerelease）；`oj-timer-1.6.0-chrome.zip`（2174011 B，sha256 `78d5af26…`）、`oj-timer-1.6.0-firefox.zip`（2174140 B，sha256 `525a04ab…`）、`oj-timer-1.6.0-firefox.xpi`（AMO 签名，2199639 B，sha256 `3025fd5c…`）与 `SHA256SUMS.txt`（278 B）已 `sha256sum -c` 核对；CI run 47523503054 与 Release run 47523605489 均成功，AMO 签名在 Release run 内自动完成。
- 上一个正式版：`v1.5.2`，提交 `a6629e9`，标签和 GitHub Release 已发布（非 prerelease）；`oj-timer-1.5.2-chrome.zip`（2166517 B，sha256 `c70a8d6d…`）、`oj-timer-1.5.2-firefox.zip`（2166644 B，sha256 `8dfeaca3…`）、`oj-timer-1.5.2-firefox.xpi`（AMO 签名，2191574 B，sha256 `7fbc963e…`，补签名 run 47506937018）与 `SHA256SUMS.txt`（278 B）已 `sha256sum -c` 核对。Release run 47506624889 的签名步因 `amo-sign.mjs` 只读 `AMO_JWT_*`、而 workflow 注入 `WEB_EXT_*` 被跳过（warning「AMO_JWT_ISSUER / AMO_JWT_SECRET 未配置，跳过签名」），提交 `c52a173` 兼容两套变量名；手动提交 run 47506831212 创建 AMO 版本（version id 6812513，status unreviewed），审核通过后 attach run 47506937018 附上 xpi。
- 上一个正式版 `v1.5.1`（提交 `f08a7be`）：chrome 2166518 B、firefox 2166645 B、xpi 2191586 B；Release run 47500887379 的签名步因 web-ext 默认 JWT 300 秒边界报 `JWT exp (expiration) is too long.`，AMO 已创建并审完版本，补签名 run 47501626252 附上 xpi，签名脚本已改为 240 秒。
- 上一个正式版 `v1.5.0`（提交 `80bd28a`）：chrome 2164055 B、firefox 2164183 B、xpi 2188963 B。
- 上一个正式版 `v1.4.1`（提交 `d3fa28d`）：chrome 2162012 B、firefox 2162139 B、xpi 2186843 B。
- 更早的 `v1.3.3`（提交 `d21bb0a`）的 xpi 为 2186803 B。
- `v1.3.2` 已发布（提交 `894bd3c`），只有 zip 没有 xpi：AMO 拒绝重复使用已删除的版本号，Firefox 签名版改为 `v1.3.3`。
- `v1.4.0-rc.1` 已发布（提交 `07546a5`，prerelease），附已签名 xpi；它把 `1.4.0` 占进了 AMO，所以正式版改号为 `1.4.1`。这是 RC 签名的历史例外：从 `v1.4.1` 起 RC 不再签名。
- `v1.5.0-rc.1` 已发布（提交 `cbdb7a5`，prerelease），只含 `oj-timer-1.5.0-chrome.zip`（2164065 B）、`oj-timer-1.5.0-firefox.zip`（2164192 B）与 `SHA256SUMS.txt`（185 B），无 xpi；RC 跳过签名与 `version.json` 校验两个分支均已实测生效，下载后 `sha256sum -c` 通过。
- `v1.5.1-rc.1` 已发布（提交 `f8c05ac`，prerelease），只含 `oj-timer-1.5.1-chrome.zip`（2165399 B）、`oj-timer-1.5.1-firefox.zip`（2165525 B）与 `SHA256SUMS.txt`（185 B），无 xpi；Release run 47495494313 成功，CI run 47495494267 成功，下载后 `sha256sum -c` 通过。
- `v1.5.1-rc.2` 已发布（提交 `4ab1caf`，prerelease），只含 `oj-timer-1.5.1-chrome.zip`（2165722 B）、`oj-timer-1.5.1-firefox.zip`（2165849 B）与 `SHA256SUMS.txt`（185 B），无 xpi；Release run 47497028581 与 CI run 47497022882 均成功，下载后 `sha256sum -c` 通过。
- `v1.5.1-rc.3` 已发布（提交 `a600990`，prerelease），只含 `oj-timer-1.5.1-chrome.zip`（2166528 B）、`oj-timer-1.5.1-firefox.zip`（2166655 B）与 `SHA256SUMS.txt`（185 B），无 xpi；Release run 47500242793 与 CI run 47500238081 均成功，下载后 `sha256sum -c` 通过。
- `v1.5.2-rc.1` 已发布（提交 `6fbc9af`，prerelease），只含 `oj-timer-1.5.2-chrome.zip`（2166526 B）、`oj-timer-1.5.2-firefox.zip`（2166653 B）与 `SHA256SUMS.txt`（185 B），无 xpi；CI run 47503792805 与 Release run 47503798058 均成功，上传的 `SHA256SUMS.txt` 与两个 asset 的 sha256 digest 一致。
- `v1.6.0-rc.1` 已发布（提交 `9b1c746`，prerelease，2026-12-05），只含 `oj-timer-1.6.0-chrome.zip`（2171197 B，sha256 `dcc11f5f…`）、`oj-timer-1.6.0-firefox.zip`（2171326 B，sha256 `fa5e0f31…`）与 `SHA256SUMS.txt`（185 B），无 xpi；CI run 47511069244 与 Release run 47511074971 均成功，下载后 `sha256sum -c` 通过。
- `v1.7.0-rc.1` 曾误发（提交 `8c506cc`，prerelease，2026-12-05，资产 0 下载），Release 与 tag 已撤回；`1.6.0` 正式版后来已发布。因此 `1.7.0` 线从 `-rc.2` 起，不再复用 `-rc.1`。
- `v1.6.0-rc.2` 已发布（提交 `86e65f4`，prerelease，2026-12-05），只含 `oj-timer-1.6.0-chrome.zip`（2172729 B，sha256 `6348a5c6…`）、`oj-timer-1.6.0-firefox.zip`（2172858 B，sha256 `cb665f33…`）与 `SHA256SUMS.txt`（185 B），无 xpi；CI run 47514074005 与 Release run 47514079887 均成功，下载后 `sha256sum -c` 通过。
- `v1.6.0-rc.3` 已发布（提交 `e07b516`，prerelease，2026-12-05），只含 `oj-timer-1.6.0-chrome.zip`（2173863 B，sha256 `02c3cc26…`）、`oj-timer-1.6.0-firefox.zip`（2173992 B，sha256 `f8eeba82…`）与 `SHA256SUMS.txt`（185 B，sha256 `b6641e71…`），无 xpi；CI run 47515690086 与 Release run 47515742418 均成功，下载后 `sha256sum -c` 通过。
- `v1.6.0-rc.4` 已发布（提交 `aab8ba9`，prerelease，2026-12-05），只含 `oj-timer-1.6.0-chrome.zip`（2174026 B，sha256 `c08ccfdf…`）、`oj-timer-1.6.0-firefox.zip`（2174155 B，sha256 `2614ec35…`）与 `SHA256SUMS.txt`（185 B，sha256 `a7c1c9d1…`），无 xpi；CI run 47522034651 与 Release run 47522093735 均成功，下载后 `sha256sum -c` 通过。
- `v1.7.0-rc.2` 已发布（提交 `2d4e9a8`，prerelease，2026-12-06），只含 `oj-timer-1.7.0-chrome.zip`（2175914 B，sha256 `1e3f7cbd…`）、`oj-timer-1.7.0-firefox.zip`（2176042 B，sha256 `2258a0dc…`）与 `SHA256SUMS.txt`（185 B，sha256 `b5ffb515…`），无 xpi；CI run 47595235476 与 Release run 47595309230 均成功，下载后 `sha256sum -c` 通过。
- `v1.7.0-rc.3` 已发布（提交 `8b183aa`，prerelease，2026-12-06），只含 `oj-timer-1.7.0-chrome.zip`（2176004 B，sha256 `a0c42c76…`）、`oj-timer-1.7.0-firefox.zip`（2176133 B，sha256 `84897f68…`）与 `SHA256SUMS.txt`（185 B，sha256 `624c80a3…`），无 xpi；CI run 47618730576 与 Release run 47618799609 均成功，下载后 `sha256sum -c` 通过。
- `v1.7.0-rc.4` 已发布（提交 `008e56e`，prerelease，2026-12-06），只含 `oj-timer-1.7.0-chrome.zip`（2176055 B，sha256 `7c2aff1d…`）、`oj-timer-1.7.0-firefox.zip`（2176183 B，sha256 `2b7af4ea…`）与 `SHA256SUMS.txt`（185 B，sha256 `b479a1c7…`），无 xpi；CI run 47624571403 与 Release run 47624709092 均成功，下载后 `sha256sum -c` 通过。
- `v1.7.0-rc.5` 已发布（提交 `36c93f2`，prerelease，2026-12-06），只含 `oj-timer-1.7.0-chrome.zip`（2176594 B，sha256 `5f6a3781…`）、`oj-timer-1.7.0-firefox.zip`（2176722 B，sha256 `5452943b…`）与 `SHA256SUMS.txt`（185 B，sha256 `0412c055…`），无 xpi；CI run 47628118482 与 Release run 47628178857 均成功；按当前 RC 流程只核对 Release 元数据与三个资产。
- 当前 `main` 清单版本 `1.12.0`（共用清单的 `version` 为 `1.12.0`，`version-name.txt` 为 `1.12.0`，`v1.12.0` 正式版已于 2026-12-20 发布（含已签名 xpi，AMO listed 自动提交成功并已公开上架；Release run 50625727483）；`v1.12.0-rc.2` 已于 2026-12-20 发布（prerelease，无 xpi；Release run 50624244341）；`v1.12.0-rc.1` 已于 2026-12-20 发布（prerelease，无 xpi；Release run 50607331871）；clist 难度 MINOR：后台限速与 7 天缓存、弹窗仅 Rating 数字白字配档位色 Y 轴硬阴影、设置页单框凭据逐行状态并在保存后锁定（清除凭据后重设）、凭据与运行态仅本机明文不进备份/同步/诊断/分析数据导出、难度缓存随 Gist 同步、设置页导出分析数据（统计+预计算分析+逐条记录，过滤空分桶）；RC 期间 `version.json` 仍指向 `v1.11.0`，正式版 `version.json` 已指向 `v1.12.0`；上一版清单版本 `1.11.0`（共用清单的 `version` 为 `1.11.0`，`version-name.txt` 为 `1.11.0`，`v1.11.0-rc.3` 已于 2026-12-18 发布（prerelease，无 xpi；Release run 50234020178）；`v1.11.0-rc.2` 已于 2026-12-18 发布（prerelease，无 xpi；Release run 50189411653）；`v1.11.0-rc.1` 已于 2026-12-17 发布（prerelease，无 xpi；Release run 50089429183）；中英文国际化 MINOR：运行期文案、平台元数据与清单名称/描述支持 en 与 zh_CN，默认自动跟随浏览器语言，并可在设置页手动切换（选项以母语名称 English / 简体中文显示，其他语言回退 en），新增 `common-i18n.js`、`_locales`、英文 README、英文商店文案与 `store/assets/en/`；英文模式开关标签缩小字号并取消字距，避免 `Details` 在 96px 拨码开关内贴边；`version.json` 已指向 `v1.11.0`；最新正式版 `v1.11.0` 已于 2026-12-20 发布（含已签名 xpi，AMO listed 自动提交成功并已公开上架）；上一正式版 `v1.10.1`（已于 2026-12-17 发布）是 `1.10.0` 正式版之后只修 Bug 的 PATCH 线，包含胶囊本题记录面板重绘时重复堆叠的修复；打包时 Chrome 移除 `background.scripts` 等 Firefox 专用字段并注入 `version_name`，Firefox 移除 `version_name` 等 Chrome 专用字段；含 Gist 设置同步、Firefox 自绘滚动条、统一下拉框样式与清单 `version_name` 拆分等改动；AMO 改为 listed 自动提交，首次 1.10.0 由维护者手动提交并切到 On this site，已于 2026-12-20 通过审核并公开上架，Release 的自动提交按设计跳过、暂无 xpi；Firefox 数据声明补 `authenticationInfo`；`v1.10.0` 正式版已发布（2026-12-17）；`v1.10.1` 正式版的 AMO 自动提交当时因 add-on 尚未公开上架（匿名查询 HTTP 401）跳过、暂无 xpi，1.10.1 不再单独上传（由 1.11.0 覆盖）），`version.json` 指向 `v1.11.0`；`v1.9.1` 正式版已发布（2026-12-17），修复 Firefox 弹窗圆角裁切与关闭后输入草稿丢失，当时从 Firefox 清单移除 `version_name` 并补充 Firefox 临时加载说明；`v1.9.0` 正式版已发布（2026-12-15），汇总记录页统计视图与同题历史、记录页内明细/统计拨码切换、容量管理与胶囊/记录页交互打磨；`v1.9.0-rc.2` 是正式版前最后一个候选（2026-12-15），收尾统计布局与动作按钮语义色；`v1.9.0-rc.1` 已发布（2026-12-14），引入记录页统计视图、同题历史与 PB 及容量管理；`v1.8.0` 正式版已发布（2026-12-08），汇总自动同步、Gist ID 锁定、悬停提亮与点击复制，以及三行同步状态；`v1.8.0-rc.2` 是正式版前最后一个候选（2026-12-07），在 `-rc.1` 的自动同步基础上锁定已绑定的 Gist ID、保留悬停提亮与点击复制，并把同步状态拆成三行；`v1.8.0-rc.1` 已发布（2026-12-07），新增 Gist 自动同步（可选 5/15/30/60 分钟，默认关闭）与下次同步时间显示，手动同步会重新计时；`v1.7.0` 正式版已发布，汇总 `-rc.2` 到 `-rc.5` 的功能与修复；`v1.7.0-rc.4` 已发布，在 `-rc.3` 基础上把暂停计时改为灰色并取消文字阴影；`v1.7.0-rc.3` 已发布，在 `-rc.2` 基础上修复键盘焦点下顶部标签与平台标签的异常外轮廓；`v1.7.0-rc.2` 已发布，新增悬浮胶囊开关、记录页只统计启用 OJ、诊断导出与反馈入口，并默认关闭全部 OJ；`v1.6.1` 已发布，修复删除 AC 后同步误报新增，并给已锁定的 Gist ID 输入框增加悬停反馈；`v1.6.0` 正式版在 `-rc.4` 基础上把记录页提前到平台页之前，并让记录页 AC 统计显示平台全称。
- 从 `v1.4.1` 起 `release.yml` 对 `-rc.N` 跳过 AMO 签名：RC 只发 zip，正式版沿用核心版本；只修 Bug 时，若当前核心版本尚未发正式版，继续当前核心版本的 `-rc.N`；若当前核心版本已发正式版，开下一个 PATCH 的 `-rc.1`（例如 `1.10.0` 正式版之后从 `1.10.1-rc.1` 起）。加入新功能前先确认核心版本是否已发正式版：未发就在同一核心版本下递增 `-rc.N`，已发才开新的 MINOR。新 MINOR 通常从 `-rc.1` 起，但已推送过的 RC 序号不复用（`v1.7.0-rc.1` 误发撤回后，`1.7.0` 线从 `-rc.2` 起，正式版 `1.7.0` 已发布；`1.8.0` 正式版已发布；`1.9.0` 与 `1.9.1` 正式版已发布；`1.10.0-rc.1` 候选与 `1.10.0` 正式版均已发布；`1.10.1-rc.1` 候选与 `1.10.1` 正式版均已发布；`1.11.0` 是国际化新功能 MINOR，从 `1.11.0-rc.1` 起，`1.11.0-rc.2` 已于 2026-12-18 发布（prerelease，无 xpi），`1.11.0-rc.3` 已于 2026-12-18 发布（prerelease，无 xpi）；`1.11.0` 正式版已于 2026-12-20 发布；`1.12.0` 是 clist 难度新功能 MINOR，从 `1.12.0-rc.1` 起，`1.12.0-rc.1` 已于 2026-12-20 发布（prerelease，无 xpi），`1.12.0-rc.2` 已于 2026-12-20 发布（prerelease，无 xpi），`1.12.0` 正式版已于 2026-12-20 发布）。
- 商店上架：Firefox AMO 1.10.0 已由维护者手动提交并从 unlisted 转 listed，已于 2026-12-20 通过审核并公开上架；`v1.10.1` 正式版的 CI 自动提交当时因 add-on 尚未公开上架（匿名查询 HTTP 401）跳过，1.10.1 不再单独上传（由 1.11.0 覆盖），之后正式版由 CI 自动提交 listed（30 分钟内未返回 xpi 时用 `sign-firefox.yml` 补挂），`v1.11.0` 正式版已于 2026-12-20 由 CI 自动提交 listed 成功、已公开上架并返回已签名 xpi；`v1.12.0` 正式版同样由 CI 自动提交 listed 成功、已公开上架并在 Release 内产出已签名 xpi（Release run 50625727483）；Chrome/Edge 仍暂停。上架材料在 `store/`，隐私政策在 `docs/privacy.html`，与版本规则分开维护。

## 9. 相关

- [语义化版本 2.0.0 中文版](https://semver.org/lang/zh-CN/)
- [发布与 Git：同尺寸改动可能被索引忽略](attempts/release-and-git.md)
- [尝试记录索引](attempts/README.md)
- [项目 README](../README.md)
- [打包脚本](../scripts/package.py)
- [发布 workflow](../.github/workflows/release.yml)
