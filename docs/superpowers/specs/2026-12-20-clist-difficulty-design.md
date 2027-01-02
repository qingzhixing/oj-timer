# clist 难度标注与缓存

> 日期：2026-12-20
> 状态：已实现并迭代（后台限速缓存、单框凭据与保存后锁定、白字档位阴影评分数字、Gist 缓存同步、分析数据导出）。
> 决策来源：用户提出用 clist.by 的 rating 标注题目难度（m00456）；确认范围为弹窗当前题与记录列表、勾选式启用、设置页凭据、显示数字并仅给 Rating 数字按难度着色（m02525 调整）；用户 m01165 同意方案 A（后台模块 + 持久缓存），要求先写设计文档；m02398 改为单框粘贴凭据并逐行显示状态；m02685 要求给评分数字加轮廓并将 clistRatings 纳入 Gist 备份；m02686 要求导出无提示词、含统计与逐条记录、可选时间范围的数据给 AI；m03425 要求保存凭据后锁定输入框直到清除；m03444 要求移除难看清的白色描边评分；m03494 要求改名“导出分析数据”并加入预计算分析、过滤空分桶；m03834 认为深色底牌与现有 UI 不搭，m03871 先选方案 C（亮色数字 + 深色细描边），随后 m03900 改选方案 D（白字 + 档位色 Y 轴阴影）。

## 目标

1. 启用并配置 clist 凭据后，弹窗当前题、正在解题列表和最近 40 条 AC 记录在题号后显示数字 rating，并且只给该数字按难度档位着色（标题保持原样）。
2. 难度数据只由后台获取：进入当前题时触发；弹窗打开期间对可见且未缓存的题目补查；按题目 key 持久缓存，命中缓存不重复请求。
3. 限速请求：一次只发一个请求，请求起点间隔 ≥8 秒（≤10 次/分钟）；429 按 `Retry-After` 暂停；401 停止并提示检查凭据；错误不写入缓存。
4. 开关默认关闭；用户名与 API Key 只保存在本机 `storage.local`，不出现在设置备份、Gist 同步、诊断、分析数据导出、日志或已保存页面值中；题目难度缓存（不含凭据）可随用户主动的 Gist 同步合并。
5. 只向 `clist.by` 发送由题目规范 URL 映射的查询正则与鉴权信息，且仅限 OJ Timer 已支持的六个平台题目。

## 非目标

- 本轮不实现统计页按难度分组/平均耗时、统计导出 Markdown、网页胶囊和内容脚本的难度显示。
- 不修改历史记录/计时器 schema；不把难度缓存写入设置备份、设置项或历史记录。最初未纳入 Gist 同步，后续按 m02685 仅将 clistRatings.entries 纳入用户主动的 Gist 同步，不同步 clistConfig / clistRuntime（凭据与运行态始终排除）。
- 不自动注册 clist 账号、不探测/生成 API Key、不调用 clist 其他 API。
- 不为未收录题目显示占位文案（无 rating 保持原样）；已缓存的 rated 值不自动刷新，直到用户清除缓存。

## 反目标

- 不得让 popup、content script 直接访问 clist.by，也不得在渲染或每次打开弹窗时无缓存地逐条发请求。
- 不得把 API Key 返回给 popup 或写入同步区、备份、日志、错误信息；`clist:get` 只返回 `hasApiKey`。
- 不得把任意 URL 或不受支持平台的 URL 交给 clist；后台必须用 `OJ.parseProblem()` 重新解析并校验 key 与平台，请求 URL 模板固定。
- 不得因错误立即循环重试或遗留失控的后台任务；不得依赖后台定时器/闹钟保证队列继续（MV3 service worker 可能休眠）。
- 不新增 `<label>` 包裹输入框/下拉框（hover 回归约定），新输入框继续用 `.field` + `aria-labelledby`；`<label>` 只保留给复选框开关。

## 行为对照

| 场景 | 现状 | 改后 |
| --- | --- | --- |
| 未启用或未填凭据 | 无难度信息 | 不请求 clist；无难度数字，标题保持原样 |
| 当前题已收录 | 无难度信息 | 题号后显示数字并按档位给数字着色（标题保持原色）；进入题目时后台立即查 |
| 当前题未收录 | 无难度信息 | 请求一次，缓存 unrated 7 天；不显示数字，标题保持原色 |
| 命中 rated 缓存 | 无难度信息 | 不发请求，直接显示 |
| 记录列表 40 条 | 无难度信息 | 弹窗打开期间补齐已缓存/缺失项；当前题优先；按缓存逐条显示 |
| API 返回 401 | 无难度信息 | 停止队列，状态行逐行提示先清除凭据再重新粘贴完整凭据（用户名:API Key） |
| API 返回 429 | 无难度信息 | 按 Retry-After 暂停，期间不发新请求 |
| 清除缓存 | 无 | 删除评分缓存，下次打开弹窗按需重查 |
| 清除凭据 | 无 | 清空用户名/Key 并关闭开关，保留评分缓存和限速时间 |

## 约束与约定

- 新增 `background-difficulty.js`，按 `docs/architecture.md` 的顺序加载：`common*.js → polling.js → background-*.js（字母序）→ background.js`；同步更新 `manifest.json` 的 `background.scripts`、`background.js` 的 `importScripts`、`scripts/package.py` 运行期白名单和 `docs/architecture.md`。
- 继续使用现有 `OJ.Msg` 消息机制、`OJ.i18n.t/tp`、`OJ.parseProblem`、`chrome.storage.local` 和后台 `handleMessage` 的 switch 分发。
- 弹窗记录列表只涉及 `state.history.slice(0, 40)` 与 `OJ.activeTimers(state.timers)`；不改变其他记录行为。
- 设置页新控件沿用现有 `.field`、`.switch`、`.dataActions`、`.backupStatus` 样式；输入框自动继承现有 hover/focus 黑框规则，不改变几何。

## 方案比较

- **A. 后台模块 + 持久缓存（采用）**：后台是唯一能可靠共享缓存、串行限速和执行鉴权请求的地方；弹窗关闭或 service worker 重启后仍保留缓存与限速时间；Gist/备份无需知道难度。后续 m02685 已将 clistRatings 纳入主动 Gist 同步（clistSyncSnapshot/clistSyncMerge，按 key 合并、最多 5000 条），凭据与运行态仍不参与。
- B. popup 直连 clist：每次打开都重新请求，无法与当前题进入事件共享缓存，限速状态只在单个弹窗内有效；不选。
- C. 查询后写入 settings：会污染设置、设置备份和 Gist 同步；不选。
- D. 查询后写进 AC 记录：旧记录没有 rating，clist 更新无法刷新，还要迁移 schema；不选。

## 数据模型（storage.local 独立键，仅后台写）

```js
clistConfig  // { enabled: false, username: "", apiKey: "" }
clistRatings // { version: 1, entries: { [key]: { url, rating, status, fetchedAt } } }
clistRuntime // { lastRequestAt: 0, backoffUntil: 0, authFailed: false, lastError: "" }
```

- `key` 使用 `OJ.parseProblem()` 产生的 `cf:` / `atc:` / `lg:` / `lc:` / `nc:` / `aw:` key；entry 中 `url` 是解析后的规范 URL，`rating` 为四舍五入后的有限正整数（unrated 为 `null`），`status` 为 `"rated"` 或 `"unrated"`，`fetchedAt` 为毫秒时间戳。
- `clistRatings` 上限 5000 条，超限按 `fetchedAt` 淘汰最旧（rated/unrated 都算）；rated 命中永久不再请求；unrated 有效期 7 天，过期后允许重查；请求失败不写条目。清除缓存即删除整个 `clistRatings`（或写回空的 `entries`）。
- `clistRuntime` 持久化 `lastRequestAt`、`backoffUntil`、`authFailed`、`lastError`。`lastError` 只存错误码（如 `network`、`http_429`、`http_500`、`bad_response`），不存本地化文本或响应正文。
- `lastRequestAt` 落盘，保证 service worker 重启后不会绕过 8 秒间隔；`authFailed` 保留到用户显式保存或清除凭据；保存凭据保留 `lastRequestAt` 和 `backoffUntil`（429 是 IP 级限流）。
- 三个键都不属于 `withStore` 管理的 `settings/timers/history/deletedHistory/ui/sync`，不加入 `DEFAULT_SETTINGS` 或 `sanitizeSettings`。clistConfig 与 clistRuntime 不得被设置备份、Gist 同步、诊断或分析数据导出读取/写入；clistRatings 可被 Gist 同步（经 clistSyncSnapshot/clistSyncMerge）与分析数据导出读取，并随用户主动的 Gist 同步写入合并后的条目。测试需证明凭据与运行态不进入这些模块与载荷。
- `storage.local` 是扩展本地明文存储，不加密；clistConfig 与 clistRuntime 不跨设备同步，clistRatings 可经用户主动的 Gist 同步合并；设置页与隐私政策都要明确说明。
- 弹窗不直接读 `apiKey`：配置和运行状态通过 `clist:get` 安全摘要获取；`clistRatings` 可以读取用于显示。

## 消息协议（common.js 的 OJ.Msg + background.js 分发）

| 消息 | 请求 | 响应 |
| --- | --- | --- |
| `clist:get` | `{}` | `{ ok, enabled, username, hasApiKey, cache: { rated, unrated }, runtime: { authFailed, backoffUntil, lastError } }` |
| `clist:save` | `{ enabled?, username?, apiKey? }` | 清洗后保存；`apiKey` 省略或空串表示保持已存 Key；显式保存重置 `authFailed` 与 `lastError`，清空内存队列并使旧凭据的在途响应失效；返回同 `clist:get` 的安全摘要 |
| `clist:clearCredentials` | `{}` | `username=""`、`apiKey=""`、`enabled=false`，重置 `authFailed/lastError`，清空队列并使旧在途响应失效；保留 `clistRatings` 与限速时间；返回安全摘要 |
| `clist:clearCache` | `{}` | 删除评分缓存；返回安全摘要 |
| `clist:ensure` | `{ items: [{ key, url }] }` | 校验后立即返回 `{ ok, queued }`；不等待网络 |

- `clist:save` 清洗：`username` 去首尾空白、限制长度（建议 ≤80）；`apiKey` 去首尾空白、限制长度（建议 ≤256）。`enabled` 只接受布尔值；缺省字段保持原值。即使启用了但没有完整凭据也不发请求，状态显示待配置。
- `clist:ensure` 不信任调用方：逐项用 `OJ.parseProblem(url)` 校验，要求解析成功、`key` 与解析结果一致；只接受已支持平台；忽略重复项和无法解析的项。
- `clist:ensure` 先检查 `enabled && username && apiKey && !authFailed`，再检查 `now >= backoffUntil`；不满足时返回 `queued: 0`。过滤掉 rated 命中、未过期的 unrated，以及已在队列/在途的 key；其余按输入顺序加入队列**前端**（当前题在前），返回 `queued` 数量。
- 所有响应沿用现有 `{ ok, ... }` 风格；失败时返回 `{ ok: false, error: "<code>" }`，不返回 Key。

## 后台请求与队列（background-difficulty.js）

### 请求

- 仅后台发 GET：`https://clist.by/api/v4/problem/?<字段>=<encodeURIComponent(regex)>&limit=5`。按平台选择查询字段与候选 URL：Codeforces / AtCoder / Nowcoder / Acwing 用 `url__regex`；Luogu / LeetCode 用 `archive_url__regex`（LeetCode 按 `leetcode.com` 的 slug 查询，`leetcode.cn` 映射到 `leetcode.com`）。Codeforces 的候选同时包含 `/contest/<cid>/problem/<idx>`、`/problemset/problem/<cid>/<idx>`、`/gym/<cid>/problem/<idx>`。请求头 `Authorization: ApiKey <username>:<apiKey>`、`Accept: application/json`，设置 `credentials: "omit"`，不读取/发送浏览器 Cookie。
- 从 `OJ.parseProblem(url).url` 构造固定候选列表：逐字符转义正则元字符，每个候选忽略 `www.` 并允许可选尾斜杠，最后拼成锚定正则 `^(?:候选1|候选2|...)$`。候选仅来自 parseProblem 规范 URL 的固定每平台映射（例如 Codeforces 的 contest/problemset/gym 三形态），不接收调用方传入的任意 URL。
- 解析响应：支持 DRF 风格的 `{ objects: [...] }` 与裸数组；只取有限正数的 `rating`。返回对象需与请求题目的候选 URL 规范化后匹配（同时检查 `url` 与 `archive_url`，忽略 scheme、host 大小写、`www.`、查询串与尾斜杠；LeetCode 可用 `slug` 兜底）；命中取第一个 rating 并四舍五入。HTTP 200 且 JSON 结构合法但没有 rated 对象（包括空数组）记为 `unrated`。非 JSON 或结构不合法记为 `bad_response`，不写缓存。
- 队列单飞：同一时刻最多一个在途请求。每次请求**开始前**把 `lastRequestAt = Date.now()` 写入 `clistRuntime`；与上一请求开始时间至少间隔 8000ms；同时满足 `backoffUntil`。
- 429：读取 `Retry-After`（秒数或 HTTP 日期），设 `backoffUntil = now + 解析时长`，缺失/非法时用 60 秒兜底；记录 `http_429`，不写缓存，清空队列并停止本轮循环。
- 401：设 `authFailed = true`，记录 `http_401`，不写缓存，清空队列并停止；在用户显式保存/清除凭据前不再请求。
- 其他非 2xx、网络异常：设 `backoffUntil = now + 60000`，记录对应错误码，不写缓存，清空队列并停止本轮循环。不自动创建重试定时器。
- 每次开始处理和每个等待点之后都重新读取配置/运行状态并比较凭据代次（epoch）；若开关关闭、凭据被清空/修改或 `authFailed` 变为真，则丢弃当前响应并结束本轮。在途请求可用 `AbortController` 取消，但无论是否取消都按代次丢弃结果。

### 队列生命周期与触发

- 后台收到 `clist:ensure` 只做校验/入队；队列非空且当前无循环时以不阻塞消息响应的方式启动处理循环。
- 弹窗**打开期间**：加载后立即对可见题目调用一次 `clist:ensure`，之后每约 10 秒检查一次，仅对仍缺失（无条目、unrated 已过期）的可见项重发；没有缺失项就不发。弹窗关闭后循环随 JS 上下文销毁，不再批量补查。
- 进入题目时：后台在更新当前题成功后（不阻塞、不抛错）对当前题调用一次 `clist:ensure`，确保弹窗关闭时当前题也会查。
- MV3 service worker 可能休眠：内存队列丢失不是错误，`clistRatings` 是事实来源，下次 `ensure` 会从缺失项重建。等待 8 秒间隔/退避期间由弹窗每 10 秒消息或下一次事件唤醒；不依赖 `setTimeout` 在无事件时一定存活。
- 40 条历史补查在 8 秒间隔下约需 5.5 分钟，属预期；当前题优先。任务进行中状态可由 `clist:get` 的缓存计数变化间接反映。

## 弹窗展示

- `common.js` 增加难度档位函数，例如 `OJ.difficultyTier(rating)`，对非有限数或 ≤0 返回空字符串；阈值按下表（左闭右开）：

| 区间 | 档位 class | 颜色 |
| --- | --- | --- |
| < 1200 | `diff-gray` | 灰 |
| 1200–1399 | `diff-green` | 绿 |
| 1400–1599 | `diff-cyan` | 青 |
| 1600–1899 | `diff-blue` | 蓝 |
| 1900–2099 | `diff-purple` | 紫 |
| 2100–2399 | `diff-orange` | 橙 |
| ≥ 2400 | `diff-red` | 红 |

- rating 为 0/负数/NaN/Infinity 或 unrated 时不显示数字、不加 class，标题保持现有白色与阴影。
- 当前题（`renderNow`）：在 `#nowPid` 后新增 `nowRatingSep` / `nowRating`，仅 rated 时显示 ` · <rating>` 并只给 `#nowRating` 加 `diffRating` 与档位 class；`#nowTitle` 保持原白色与阴影，不加档位 class。每次只移除旧 `diff-*` class，不覆盖其他 class。
- 记录行（`activeRow` / `histRow`）：`.title` 保持原样，不加档位 class；rated 时在 sub 的题号后（状态/相对时间之前）追加 `.diffRatingWrap`（默认 hidden，内含 ` · ` 文本节点与带 `data-clist-rating` 的 `.diffRating` span），由 `fillRatingSpan` 只给该 span 加档位 class 并同步切换 wrapper 与 span 的显隐；unrated 时 wrapper 不占位。空状态、计数等不变。
- 评分样式与可读性：题目标题保持现有白色字 + 深色阴影，不按档位改色；只有 rating 的 Y 轴硬阴影按档位着色，数字使用与内凹面板一致的白色，不使用底牌或描边。当前实现（用户 m03900 选定的方案 D）`.diffRating { display:inline-block; padding:0; font-weight:800; line-height:14px; letter-spacing:0.02em; color:#fcfcfc; text-shadow: 0 2px 0 #30323f; }`，并保留 `.diffRating[hidden]{display:none}` 与 `.diffRatingWrap[hidden]{display:none}`；七档阴影色为 gray `#30323f`、green `#218544`、cyan `#0284c7`、blue `#356494`、purple `#5a189a`、orange `#a8550c`、red `#912424`（取自界面三段色的下暗边）。白字在 `#9a9fb4` 上的纯文字对比度低于 WCAG AA，沿用界面既有「白字 + 向下硬阴影」方案，以 800 字重与档位色余影表达难度。
- 缓存更新：弹窗初始化时从 `storage.local` 读 `clistRatings` 到内存；监听 `storage.onChanged` 的 `clistRatings` 变化，更新内存后对已渲染的当前标题、列表标题/数字**就地**刷新，不重建操作按钮，避免打断编辑用时或确认气泡。重新渲染列表时从内存缓存读取。
- 弹窗打开时调用 `clist:get` 取得安全摘要，决定是否启动补查；监听 `clistRuntime`（以及需要时的 `clistConfig`）变化，防抖刷新设置页状态行和补查条件。
- 难度显示只覆盖“当前题 + 正在解题 + 首 40 条记录”；不改变旧记录 DOM 结构之外的行为，不涉及胶囊。

## 设置页

- 在 `#viewSettings` 新增「clist 难度」区块，沿用 `.formTitle`、`.formNote`、`.field`、`.dataActions`、`.backupStatus` 和 `.switch`：
  - 启用开关：`<label class="switch"><input type="checkbox" id="clistEnabled"><span>...启用...</span></label>`，change 时立即 `clist:save { enabled }`。
  - 单一凭据输入框：`<div class="field"><span id="clistCredLabel">...</span><input id="clistCredential" type="password" aria-labelledby="clistCredLabel" autocomplete="off" spellcheck="false" autocapitalize="off"></div>`；不预填已存凭据。有已存 Key 时输入框与保存按钮 `disabled`，输入框清空，placeholder 为「已保存（{username}），清除凭据后可重新设置」或「已保存，清除凭据后可重新设置」；无已存 Key 时 placeholder 为「粘贴 用户名:API Key」。说明文字提示可在 clist.by 登录后查看用户名和 API Key，直接粘贴「用户名:API Key」，也接受整段「ApiKey 用户名:API Key」或「Authorization: ApiKey 用户名:API Key」，只粘贴 API Key 时沿用已保存的用户名；保存后凭据输入框会锁定，需要更换时先点「清除凭据」。
  - 保存时用 `OJ.parseClistCredential(raw, 已存用户名)` 拆分：trim、去引号、去 `Authorization:` / `ApiKey` 前缀、按第一个冒号拆用户名和 Key；无法识别用户名或缺少 Key 时在状态区报错且不发送；已保存完整凭据时忽略再次保存（输入框与保存按钮已锁定）；拆分成功后 `clist:save { username, apiKey }`，成功后清空输入框并锁定输入框与保存按钮，刷新 placeholder/状态。
  - 按钮组：保存、清除凭据、清除缓存。保存不会自动打开开关；清除凭据清空输入框与凭据（解除锁定并聚焦输入框）、不删缓存；清除缓存不删凭据。不弹浏览器原生 `confirm`。
  - 状态区逐行显示：每行一个 `<span class="statusLine">` 并按行着色（`ok` / `warn` / `error`）；依次显示当前状态（禁用 / 待填写凭据 / 就绪 / 认证失败请清除凭据后重新粘贴完整凭据（用户名:API Key）/ 暂停到某时间）、最近错误（非 401 时翻译后说明）、缓存计数（已评分、未收录）。不显示 Key。
  - 说明文字：只向 clist.by 发送由题目规范 URL 映射的查询正则和鉴权信息；用户名与 Key 仅保存在本机、不进入备份、同步、诊断或分析数据导出，本地明文存储；难度缓存会随主动跨设备同步写入所选 Gist 或 GitHub 仓库（公开或私有均可，不含凭据）；默认关闭。
- 所有新增可见文案走 `OJ.i18n.t/tp` 或 `data-i18n*`；同步 `common-i18n.js` 的英文词典、`store/listing-en.md`、`README.en.md`。测试会扫描未翻译键和占位符一致性。
- 新增输入框自动继承现有 `.field input[type=text]/[type=password]` 的 hover/focus 黑框；如增加自定义样式，不得改变几何或去掉焦点框。

## 隐私与发布资料

- `manifest.json` 的 `host_permissions` 增加 `https://clist.by/*`；检查 `browser_specific_settings.gecko.data_collection_permissions`（当前已含 `personallyIdentifyingInfo`、`browsingActivity`、`authenticationInfo`）是否已覆盖新增的外部查询，必要时在商店数据披露中补充，不擅自减少已有声明。
- `docs/privacy.html`（中英文）：权限表补充 clist.by；数据表补充 clist 用户名与 API Key（仅本机、不进入备份/同步/诊断/分析数据导出、发往 clist.by 用于鉴权）及难度缓存（本地明文，随主动跨设备同步写入所选 Gist 或 GitHub 仓库，不含凭据）；说明启用后会把由题目规范 URL 映射的查询正则发给 clist.by，不发送题目标题、计时器、历史用时等；补充分析数据导出仅在本机生成 JSON、不上传；更新生效日期/适用版本。
- 同步更新 `README.md`、`README.en.md`、`store/listing-zh.md`、`store/listing-en.md`、`store/README.md` 中的功能与数据披露；设置备份不写 clist；Gist 同步只写 clistRatings 缓存条目（不含 clistConfig/clistRuntime/凭据）；示例备份不包含 clist。
- 文案不承诺实时：难度来自 clist.by，可能滞后或未收录；需用户自行申请 Key 并遵守 clist 服务条款。

## 文件改动清单

- `background-difficulty.js`（新增）：配置/缓存读写、消息处理、URL 构造与响应解析、单飞队列、限速/退避/401 处理、向 popup 提供安全摘要。
- `manifest.json`：`background.scripts` 加入新脚本（按架构加载顺序）、`host_permissions` 加入 `https://clist.by/*`。
- `background.js`：顶部 `importScripts` 加入新脚本；`handleMessage` 分发 `clist:*`；进入当前题成功后调用当前题 ensure（fire-and-forget）。
- `scripts/package.py`：运行期白名单加入 `background-difficulty.js`。
- `common.js`：`OJ.Msg` 增加 clist 消息常量；增加 `OJ.difficultyTier`（以及必要的档位常量）。
- `popup.html`：当前题 meta 增加 rating 占位节点；设置页新增 clist 区块。
- `popup.js`：加载/监听缓存与配置摘要；当前题/记录行应用难度数字与评分档位 class（标题保持原样）；设置页读写、状态行、可见项收集与 10 秒补查；绑定分析数据导出按钮。
- `popup.css`：7 个档位 class 仅作用于 `diffRating`，不覆盖当前题/记录标题颜色；不改动现有布局几何。
- `common-i18n.js`：新增中文文案对应的英文词典。
- `tests/run-tests.js`、`tests/preview.html`：新增测试与预览场景（可用 `?clistdifftest=1` 注入假评分/配置状态）。
- 文档：`docs/architecture.md`（脚本加载约定）、`docs/privacy.html`、`README.md`、`README.en.md`、`store/listing-zh.md`、`store/listing-en.md`、`store/README.md`。

## 真实 Key 验证记录（2026-12-20）

1. 实测 `GET https://clist.by/api/v4/problem/` 与 `Authorization: ApiKey <username>:<apiKey>` 鉴权有效；响应为 `{ objects: [...] }`；`url__regex` 与 `archive_url__regex` 过滤可用；`meta.estimated_count` 不可靠，只看 `objects`。
2. 平台收录形式：Codeforces 只存 `/contest/<cid>/problem/<idx>`（候选三形态可匹配），AtCoder/Nowcoder 按 `url` 可查，Luogu 的 `url` 带 `contestId` 查询串而 `archive_url` 为规范地址，LeetCode 的 `url` 为 null、需用 `archive_url`（或 `slug`），`leetcode.cn` 映射到 `leetcode.com`；clist 资源列表没有 AcWing，预计始终 unrated。
3. 真实 Key 快速探测时未遇到 429/401 的响应细节；退避与 401 逻辑仍由测试 fixture 覆盖秒数、HTTP 日期、缺失与 401 三种情况。
4. 评分样式已用 `tests/preview.html` 与系统 Chrome 截图人工核对：早期「亮色 + 白色描边」被用户认为难看清且不美观（m03444），改为深色底牌后又被认为与 UI 不搭（m03834）；四个无底牌样稿中先选方案 C（m03871），随后改用方案 D（m03900）——白字 + 档位色 2px Y 轴硬阴影 + 800 字重，标题保持原色。

## 测试计划

- 档位边界：0/负数/NaN/Infinity 返回空；1199/1200、1399/1400、1599/1600、1899/1900、2099/2100、2399/2400 及大于 2400 的映射。
- URL 与校验：六个平台 `OJ.parseProblem` 规范 URL/key；按平台生成候选 URL 与查询字段（Codeforces 三形态、Luogu/LeetCode archive_url、leetcode.cn → leetcode.com）；正则非法字符转义与首尾锚定；无效 URL、非题目页、key 不匹配、不支持的平台在 `clist:ensure` 中被忽略；不触发任意 URL 请求。
- 缓存：rated 命中不发请求；未过期 unrated 不发请求；7 天后 unrated 重查；错误不缓存；5000 条上限淘汰最旧 `fetchedAt`；清除缓存后重查；重新加载后台后缓存与限速时间仍生效。
- 网络/限速：`Authorization` 与请求 URL 正确；`objects` 与裸数组都能解析；200 空/无匹配为 unrated；忽略非正/非有限 rating；单飞且请求起点间隔 ≥8000ms（假时钟）；429 秒数/HTTP 日期/缺失的退避；401 置 `authFailed` 并清队列；5xx/网络错误退避且不写缓存；凭据变更/关闭后旧在途响应被丢弃；`clist:get` 响应不含 `apiKey`。
- 消息语义：空 `apiKey` 保存保持旧 Key；显式保存重置 `authFailed` 但保留 `lastRequestAt/backoffUntil`；清除凭据保留缓存；清除缓存保留凭据；开关关闭后 ensure 不入队。
- 设置页/展示：DOM 结构不含多余 `<label>` 关联输入框；单一密码框支持整段凭据自动拆分、保存后清空且不回填已存 Key，保存后输入框与保存按钮锁定、清除凭据后解锁；状态行逐行显示并按行着色，文案全走 i18n；当前题/记录评分数字使用白字 + 档位色 Y 轴硬阴影，无底牌与描边，标题不加档位 class，unrated 保持原样；只处理首 40 条历史；缓存变化就地刷新且不打断按钮；设置页 `?settingslayouttest=1` 不回归。
- 约束/打包/文档：脚本加载约定测试通过；`python scripts/package.py` 生成的两个 zip 都含 `background-difficulty.js` 与 `popup-clist.js`，不含 `tests/`、`scripts/`、文档；设置备份/诊断/分析数据导出禁止包含凭据与运行态（测试断言）；Gist 同步只含 clistRatings 缓存条目（不含 clistConfig/clistRuntime/apiKey），并覆盖旧 Gist 兼容、合并与 5000 上限；隐私政策/README/商店文案更新检查。
- 验证命令（实现完成后）：`for f in common*.js polling.js background*.js content*.js popup*.js; do node --check "$f" || exit 1; done`、`node tests/run-tests.js`、`python scripts/package.py`。真实 Key 冒烟需手工在 Chrome/Firefox 临时加载扩展后验证。

## 风险与边界

- **API 未实测**：仓库没有 clist Key，端点/参数/响应形式以官方文档和本次调研为准，必须按「待实测项」先验证后再发布；测试用 fixture 锁定解析逻辑。
- **URL 覆盖率**：clist 对六个平台的收录和 URL 形式不一致；已实测 Codeforces 只存 contest URL、Luogu 的 url 带 contestId 查询串、LeetCode 只有 archive_url/slug，因此后台按平台白名单生成候选；未匹配的题会缓存 unrated 7 天，过期后或清缓存可重试。扩展候选 URL 时必须在后台用白名单映射，不能让调用方传入任意 URL。
- **MV3 休眠**：后台不带持久闹钟；关闭弹窗后剩余的批量补查停止，已在途请求可能完成，队列丢失由下次 ensure 重建，缓存不会丢。40 条约 5.5 分钟，属于限速下的正常耗时。
- **隐私与密钥**：Key 以明文保存在本机 `storage.local`，用户需自行保护设备；关闭开关不取消已在途请求，但会丢弃响应且不再发新请求。文档需如实说明。
- **视觉**：最终选用白字 + 2px 档位色 Y 轴硬阴影 + 800 字重，不使用底牌或描边；标题保持原色；不改档位阈值。白字对 `#9a9fb4` 的纯文字对比度低于 WCAG AA，沿用界面既有白字 + 阴影方案，这是用户 m03900 选定的取舍。
- **限流与配额**：8 秒间隔只是本客户端保守值，仍可能遇到服务端更低限额；遇到 429 严格退避，不绕过。用户需遵守 clist 服务条款。

## 后续扩展（2026-12-20）

### Gist 同步难度缓存

- 仅同步 `clistRatings.entries`（`version: 1`）；`clistConfig`、`clistRuntime`、`apiKey`、令牌与设置备份均不参与。Gist 负载新增可选 `clistRatings` 字段；旧 Gist 缺该字段时兼容，下次同步会补写本地缓存。
- 合并规则由 `OJ.mergeSyncClistRatings(localRatings, remoteRatings)`（`common-backup.js`）实现：按题目 `key` 合并；仅接受安全 key、`https?://` URL、`status` 为 `rated`/`unrated`、`fetchedAt > 0` 的条目；rated 需有限正数评分并四舍五入，unrated 的 rating 为 `null`；`fetchedAt` 较新者胜，同一时间 `rated` 优先；保留本地独有项；非法或损坏条目跳过并计入 `invalid`；最后按 `fetchedAt` 淘汰到 5000 条。返回 `{ ratings, added, updated, skipped, invalid, localCount, remoteCount }`，不修改输入。
- `background-difficulty.js` 提供 `clistSyncSnapshot()` 与 `clistSyncMerge(remoteRatings)`，在 `clistSerialize` 串行锁内读写，避免与后台限速查询的缓存写入竞争；`background-sync.js` 在创建 Gist 时打包快照，在合并已有 Gist 时先合并缓存再构建新负载；`withStore` 不管理 clist 键。
- 同步摘要/结果新增 `clistAdded`、`clistUpdated`、`clistSkipped`、`clistInvalid`、`clistCount`，并新增对应英文文案。

### 导出分析数据

- 纯函数 `OJ.analysisExportData(history, ratings, opts)`（`common-backup.js`）：按 `historyInWindow` 筛选所选范围（`acAt > now - minutes` 且 `<= now`，不含未来记录；`minutes: null` 为全部）；`records` 字段为 `key, platform, pid, title, url, acAt, acAtMs, durationMs, updatedAt, manual, rating`，`rating` 仅取 `status === "rated"` 的有限正值并四舍五入，否则 `null`；`stats` 复用 `OJ.statsFor` 但剔除依赖全量历史的 `streakDays`，只保留 `acs, problems, totalMs, avgMs, unit, buckets, byPlatform`，并过滤 `count` 与 `ms` 均为 0 的空分桶（buckets 只保留有记录的时间段，不改变统计图表自身用于时间轴补齐的空桶）。
- `analysis` 为预计算分析，避免 AI 重复汇总：`activeDays`、`avgAcsPerActiveDay`（2 位小数）、`avgMsPerActiveDay`、`firstAcAt`/`lastAcAt`（ISO 或 `null`）、`platforms`（按 AC 数降序、总用时降序、平台名升序排列的 `{ platform, acs, sharePct, totalMs, avgMs }`）、`difficulty`（`rated`、`unrated`、`avgRating`（1 位小数或 `null`）、按 gray→red 仅列出计数 >0 的 `tiers: [{ tier, count }]`）、`highlights`（`fastest`/`slowest`：仅 `durationMs > 0` 的 `{ key, platform, pid, title, durationMs, acAt, rating }`，并列取 records 中先出现者；`busiestBucket`：`count` 最大，同 `count` 取 `ms` 更大者；`busiestDay`：按本地日历日统计 `{ date, count, ms }`，同 `count` 取最早；`topPlatform`：`platforms[0]` 或 `null`）。
- 输出 JSON：`{ app: "OJ Timer", kind: "analysis-data", version: 1, appVersion, exportedAt, range: { minutes, from, to }, stats, analysis, records }`；`from` 为 `now - minutes*60000` 的 ISO 时间（全部时为 `null`），`to` 为 `exportedAt`。不含提示词、指令、设置、账号、令牌或 clist 凭据。
- 设置页新增“导出分析数据”区块：独立下拉 `#analysisExportSince`（7/14/30/60/90 天、半年、1 年、全部，默认 7 天），按钮 `#exportAnalysis`（下载 `oj-timer-analysis-<stamp>.json`）与 `#copyAnalysis`（复制 JSON）。逻辑在 `popup-backup.js`，只读本机 `clistRatings` 与本机历史，不发起网络请求、不自动上传；与设置备份、统计页范围互相独立。
