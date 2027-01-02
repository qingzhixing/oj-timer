# 架构与脚本加载约定

OJ Timer 是纯静态浏览器扩展，**没有构建步骤**。所有 JS 都是经典脚本（非 ES module），按固定顺序加载；新增、重命名或移动运行期脚本时，必须同步所有入口，并让下面「加载顺序检查」保持通过。

## 文件结构

### 公共脚本（`common.js` → `common-*.js`，字母序）
- [common.js](../common.js)：`OJ` 基础对象、`ext`、默认设置与平台表、题目解析、计时与统计核心、消息类型、同步草稿读写。
- `common-backup.js`：备份导入导出、跨设备同步合并（Gist 与 GitHub 仓库共用）、分析数据导出构建等纯函数，追加到 `OJ`。
- `common-i18n.js`：中英文词典与 `OJ.i18n`（`t` / `tp` / `apply` / `locale` / `init` / `setPreference`），并按当前语言本地化平台元数据。
- `common-icons.js`：像素图标与 gem SVG，挂到 `OJ.Icons`。
- `common-timer.js`：计时动作规格、解析与计时模型辅助，挂到 `OJ.Timer` 等。

### 弹窗（`popup.html` 中的 `<script src>`）
- 顺序：`common.js` → `common-*.js`（字母序）→ `popup.js` → `popup-*.js`（字母序）。
- [popup.js](../popup.js)：核心状态、当前/记录视图、设置页、标签切换、事件绑定与启动；创建 `window.OJP` 供后续脚本使用。
- `popup-time-editor.js`、`popup-stats.js`、`popup-sync.js`、`popup-backup.js`、`popup-clist.js`：分别承载「编辑」弹窗（用时滚轮 + 题目名称/题号/网站/clist 评分，可选同步改绑计时器）、统计、同步、备份与更新及分析数据导出、clist 难度展示与设置模块，挂到 `OJP`。

### 后台（Chrome service worker / Firefox background）
- 仓库根 `manifest.json` 是 Chrome/Firefox 共用清单：同时声明 `background.service_worker: "background.js"`（Chrome 使用）与 `background.scripts`（Firefox 使用），并保留 Firefox 的 `browser_specific_settings`。`scripts/package.py` 打包时以它为源按目标浏览器剔除对方专用字段：Chrome 包移除 `background.scripts` 与 `browser_specific_settings` 并写入 `version-name.txt` 的完整 `version_name`，Firefox 包移除 `background.service_worker`、`version_name` 与 `minimum_chrome_version`；zip 内清单都叫 `manifest.json`。
- 清单名称与描述通过 `default_locale: "en"` 与 `__MSG_extensionName__` / `__MSG_extensionDescription__` 读取 `_locales/en/messages.json` 与 `_locales/zh_CN/messages.json`；打包白名单包含这两个消息文件。
- Chrome 由 `background.js` 作为 service worker；它顶部在 `OJ` 未定义时用 `importScripts(...)` 加载其余后台依赖。
- Firefox 读取 `background.scripts`，按顺序列出全部后台脚本；根清单不含 `version_name`，该清单也可直接在 about:debugging 作为临时附加组件加载，不会有该字段警告。
- 顺序：`common.js` → `common-*.js` → `polling.js` → `background-*.js`（字母序）→ `background.js`（最后）。
- 后台文件共享顶层全局作用域（`ext`、`withStore`、`handleMessage` 等）；`background.js` 只负责引导与注册消息/事件监听，必须最后加载。
- `background-difficulty.js`：clist 难度的配置与缓存（`clistConfig` / `clistRatings` / `clistRuntime`，只由后台写入）、`clist:*` 消息处理、单飞限速队列与错误退避；凭据与运行态不进入设置、备份、Gist 同步、诊断或分析数据导出。难度缓存条目可经 `clistSyncSnapshot` / `clistSyncMerge` 进入用户主动的跨设备同步（Gist 或 GitHub 仓库；仅条目，最多 5000 条，较新抓取时间与 rated 优先），也可被弹窗读取用于显示与分析数据导出；`background-sync.js` 负责把缓存并入同步负载。
- `background-repo-sync.js`：GitHub 仓库同步的 GitHub REST 与 Git Data API 封装：`repoRequest` / `repoHttpError` 负责请求、30 秒超时与错误映射（raw 文本读取、401/403/404/422/5xx 与限流提示），`utf8ToBase64` 分块编码 UTF-8 文本，`readRepoMeta` / `readRepoFile` 读取仓库元数据与默认分支根目录的同步文件，`writeRepoFile` 通过 blobs → trees → commits → refs 写入（空仓库/空分支创建初始提交、已有分支接在 HEAD 上、`PATCH ref` 非快进返回 `non-fast-forward`）；文件位于 `background-sync.js` 之前，运行期才调用共享的 `syncError` 与 `trSync`；`syncExistingRepo` 负责首次创建文件上传、已有文件合并/摘要跳过、非快进重试（最多 2 次尝试）与成功后的 provider/repo/Token 绑定。`background-sync.js` 负责 `runSync` 的 provider 分派、`autoSync` 的 `no-repo`/`no-gist` 跳过判断、`setSyncProvider` 与只清当前方式绑定的 `disconnectSync`。
- `background-alias.js`：跨站/跨赛同题的 key 别名（缓存 `ojAlias`，只由后台写入）。静态归一由 `aliasStaticTarget` 负责：`lg:CF...` / `lg:AT_...` 按 `common.js` 的 `luoguRemoteProblem` 映射到 `cf:` / `atc:`（AtCoder 题号小写、Codeforces 索引大写），其它 key 原样；`aliasCanonical` 先做静态归一，再同步查表把别名换成 canonical key。`aliasResolveGroup(contestId)` 通过 `codeforces.com/api` 把「同 `startTimeSeconds` + 归一化题名相等」（`aliasNameKey`：NFKC、小写、去题号前缀与标点空白）的赛事题目配对，canonical 取 contestId 较小的一场；`aliasAtcMeta` / `aliasCfMeta` / `aliasAlignTimer` / `aliasAlignProblem` 让计时器、当前题与题目对象的 `platform` / `pid` / `contestId` / `index` / `nativeId` 对齐 cf:/atc: canonical key，并用 `normalizeProblemTitle` 统一标题（会剥掉洛谷远程题标题前的 `CF1000A ` / `AT_abc123_a ` 前缀）；`aliasExpandStaticAliases` 扫描计时器/历史/当前题里的旧 `lg:` 等静态别名并写入 map，`aliasReconcile` 在后台每次唤醒时跑一次并配合 `aliasMergeRecords` 把计时器/历史/当前题改挂到 canonical key（两处计时器保留已用时更长的，历史按 `acAt` 去重；用户编辑过的标题以 `titleEdited` 保护，源站英文标题优先于洛谷/ vjudge 的翻译标题）；`aliasEquivalents(key)` 返回 canonical key 及指向它的旧 key，供轮询一起匹配 AC。`background-store.js` 的 `applyProblemInfo` 负责「编辑」弹窗的展示覆盖（`displayPlatform` / `displayPid` / `titleEdited`，不改真实平台与 AC 检测）与同步改绑（按新网站/题号派生 canonical key，迁移计时器、历史与 clist 评分缓存）。

### 内容脚本（`manifest.json` 的 `content_scripts[].js`）
- 顺序：`common.js` → `common-*.js`（字母序）→ `content-ui.js` → `content.js`。
- `content-ui.js` 把胶囊的 `CSS` 与 `HTML` 模板挂到 `OJ.ContentUI`；`content.js` 只保留页面识别与交互行为。

## 脚本加载入口（改动必须全部同步）

| 位置 | 作用 |
| --- | --- |
| `manifest.json` → `background.scripts`、`background.service_worker`、`content_scripts[].js` | 共用清单是唯一清单源：Firefox 后台与全部内容脚本顺序、Chrome 后台入口；`scripts/package.py` 按目标浏览器剔除专用字段后写入 zip，Firefox 可直接临时加载根清单 |
| `background.js` 顶部 `importScripts(...)` | Chrome 后台在 `background.js` 之前加载的依赖 |
| `popup.html` 底部 `<script src>` | 弹窗脚本顺序 |
| `scripts/package.py` → `COMMON_FILES` | 打包白名单，新增运行期文件必须加入 |
| `tests/run-tests.js` | 逻辑自测通过仓库根共用清单加载后台脚本；静态检查按脚本列表读取源码 |
| `tests/preview.html`、`tests/preview-pill.html` | 本地预览按清单/HTML 顺序内联或加载脚本；`?lang=en` / `?lang=zh-CN` 设置自动模式下的浏览器语言，`window.__OJ_LOCALE__` 覆盖语言检测；设置页可手动切换并写入 `sessionStorage` |

## 加载顺序检查

`tests/run-tests.js` 的「脚本加载约定」会读取上述清单与文件，检查：
- 清单、`popup.html` 引用的所有脚本都存在且在 `COMMON_FILES` 中；
- `background.js` 的 `importScripts` 列表等于共用清单 `background.scripts` 去掉末尾 `background.js`；
- `common.js` 永远排第一，`common-*.js` 紧随其后；
- `popup.js` 之后才加载 `popup-*.js`；
- `content.js` 排最后，若存在 `content-ui.js` 则紧邻其前；
- `background.js` 排在共用清单后台脚本最后。

## 国际化（i18n）

- 运行期用户可见文案统一走 `OJ.i18n`（`common-i18n.js`）：中文原文作为键，英文词典 `EN` 提供翻译；`OJ.i18n.t(key, params)` 与 `tp(key, n, params)`（英文支持 `key_one` / `key_other`）处理动态文案，`popup.html` 的静态文案用 `data-i18n`、`data-i18n-title`、`data-i18n-aria-label`、`data-i18n-placeholder`、`data-i18n-label` 等属性，启动时 `OJ.i18n.apply(document)` 统一替换。
- 语言只支持简体中文与英文，默认 `settings.language = "auto"` 跟随浏览器；设置页可手动选 `en` 或 `zh-CN`（选项以母语名称显示），手动值覆盖语言检测并持久化。自动模式的检测顺序为 `window.__OJ_LOCALE__`（预览/测试注入）、`chrome.i18n.getUILanguage()`（或 `browser.i18n`）、`navigator.language`；`zh` / `zh-CN` / `zh-Hans` 等归为 `zh-CN`，其余回退 `en`。`OJ.i18n.init()` 启动时读取 `settings.language`，弹窗、后台与内容脚本监听设置同步切换；弹窗保存后重载界面。
- `OJ.PLATFORMS` 的 name / short / accountLabel / placeholder / hint 由 `common-i18n.js` 的 `applyPlatforms()` 按当前语言可逆地就地本地化，平台 id 与存储键不变。
- 新增运行期文案时必须同步英文词典；`tests/run-tests.js` 的「中英文 i18n 资源与清单」「中英文 i18n 运行期」会扫描运行期 `OJ.i18n.t/tp/tr/trSync` 字面量和 `popup.html` 的 `data-i18n*` 键，校验占位符与英文无中文。预览页用 `?lang=en` 切自动模式下的英文，设置页可手动切换语言。

## 约束

- 不引入打包器或 ES module；脚本都通过上面的入口按顺序加载。
- 拆分改动保持原有行为：移动函数时只改作用域与引用方式，不顺手改逻辑。
- 运行期脚本的改动完成后再修改版本号并按 [versioning.md](versioning.md) 发布。
