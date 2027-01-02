# Gist 跨设备同步

> 一句话结论：默认手动同步，云端存储可选 Gist（默认）或 GitHub 仓库（仓库细节见 [repo-sync.md](repo-sync.md)）；Gist 用用户自己的一个 JSON 文件承载数据，设置页可选 5/15/30/60 分钟自动同步（默认关闭），只在当前存储方式已绑定且本机有 Token 时运行；同步 AC 记录、进行中的计时器与设置，设置按最近修改时间以较新的一方为准；计时器到另一台设备统一以暂停状态恢复，Token 单独存在本机。公开/私有 Gist 均可同步，只提示风险、不拦截。

## 为什么做

- 用户有两台设备，希望 AC 记录和正在做的题能合并；但不想引入开发者后端或账号系统。
- AC 历史上限从 500 提到 3000 后，单份备份已经不小，靠手动导出/导入在两台机器之间搬不现实。
- 计时器本身是运行态数据，跨设备同步会带来“哪台在计时”的冲突。方案是只同步 running/paused 的快照，导入时统一转成 paused，不在另一台设备自动继续。

## 被否方案

- **chrome.storage.sync**：配额小（总量约 100 KB），历史记录很快超限；而且同步由浏览器调度，无法做到“只在我点同步时联网”。
- **开发者后端 / WebDAV**：需要账号、鉴权、冲突处理和运维，超出这个扩展的维护范围。
- **始终自动后台同步（无开关）**：最初否掉，用户明确要求纯手动；后来改为默认手动 + 可选间隔自动（5/15/30/60 分钟，默认关闭），不做用户无法关闭的全自动同步。自动同步仍只在本机有 Token 且当前存储方式（Gist 或仓库）已绑定时运行，跳过时不写错误，也不自动创建 Gist 或仓库。

## 现行方案

- 设置页“跨设备同步”：云端存储方式（Gist / GitHub 仓库）+ GitHub Token + 当前方式的绑定（Gist ID/链接或 owner/repo），按钮“同步”“断开”。切换存储方式会清空上次同步结果、保留另一方式的绑定；同步进行中切换返回 busy。Gist 默认；仓库行与 Gist 行按 provider 切换显示，说明只提示公开存储会暴露同步内容，不要求私有。未连接时“断开”禁用；当前方式已连接且本机存有 Token 时，Token 输入框禁用并显示“已储存 Token 到本地”，换 Token 需先断开。已绑定的 Gist ID/仓库地址锁定为只读，点击可复制链接，悬停提亮；断开后可改。输入框右侧有“打开”按钮，已连接时在新标签页打开对应 Gist/仓库页面，未连接时禁用。下方“自动同步”下拉框提供关闭/5/15/30/60 分钟；设置页状态行显示下次同步时间，未连接或无 Token 时按 provider 显示可操作提示（Gist：连接 Gist 后生效；仓库：连接 GitHub 仓库后生效）。
- 首次没有 Gist ID 时 POST https://api.github.com/gists，public: false 创建 secret gist；响应里的 id 保存到 sync.gistId。
- 已有 Gist 时先 GET，解析单文件 oj-timer-sync.json，与本地合并后再 PATCH。GET 404 直接报“Gist 不存在”，不静默新建；公开 Gist 照常同步（界面提示公开可见风险），不再拒绝。
- payload 字段：app = "OJ Timer"、kind = "sync"、version = 4、appVersion、exportedAt、current、timers、history、deletedHistory、deletedTimers、settings、settingsUpdatedAt。`settings` 由 sanitizeSettings 白名单生成，不含 Token、Gist ID/地址或同步状态；`settingsUpdatedAt` 取本地 sync 状态中的设置修改时间。JSON 以紧凑形式写入 Gist，以控制体积。
- timers：最多 20 条 running/paused 快照，字段含 key/platform/pid/nativeId/contestId/index/title/url/status/elapsedMs/createdAt/updatedAt/pausedBy/attempts/manualAc。current 为当前计时器 key 或 null，仅当它在快照里。
- 计时器合并：保留本地全部计时器；远端新增项以 paused 导入（startedAt=null、tabId=null、pausedBy="sync"）；同 key 本地为 running/ac 时跳过；本地为 paused/idle 时，远端原始 updatedAt 更新才替换。远端快照的 updatedAt 原样保留，不能用本地 now 覆盖，否则别名归并后再套墓碑时会把旧计时器误判成比删除更新。远端 current 只在本地当前题没有 running/paused 计时器时接管。
- 计时器删除传播：删除 running/paused 计时器时写本地墓碑 `deletedTimers`（canonical key、deletedAt），随 Gist 同步。合并时先按墓碑过滤本地与远端的旧活动计时器；远端旧 key 经过别名对齐后，再套一次 canonical 墓碑；墓碑之后重新开始的计时器（updatedAt 更晚）会清掉旧墓碑。墓碑按 key 去重取最晚删除时间，最多 200 条。
- 同题别名：自动同步不经过后台消息入口，合并前也要确保加载别名表；合入远端计时器/历史后先扩展静态别名并执行别名对齐（迁移 key、按题号合并重复计时器、统一标题、迁移删除墓碑），用归一后的 current 匹配本地状态，再做“已 AC 清理”；否则另一台设备上的别名计时器会与本地已完成计时器并存，表现为题目已完成却仍在“正在解题”中，点完成也没有反应。同步产生的别名变化要写回 `storage.local` 并标记已对齐。
- 历史合并：按 key + acAt 匹配；重复项取 updatedAt 较新者；结果按 acAt 倒序。Gist 路径截到 3000 条；仓库路径云端保留完整合并结果、本机按 localHistoryLimit 截断（见 repo-sync.md）。损坏记录计入 historyInvalid，不阻断同步。
- 删除传播：删除 AC 时同时写本地墓碑 `deletedHistory`（key、acAt、deletedAt），并随 Gist 同步；合并时同 key + acAt 的墓碑 `deletedAt >= 记录 updatedAt` 就删除记录，记录更新更晚则丢弃墓碑。墓碑按 key + acAt 去重取最新，最多 1000 条。重新产生同记录或导入备份恢复该记录时清掉墓碑。
- 同步结果的“新增/更新”只统计墓碑过滤后仍保留的记录：删除后首次同步把被删记录计入“删除 N 条 AC”，不会同时误报“新增 1 条 AC”。
- 同步文件 version 升到 4（v4 引入 deletedTimers）；版本号由独立的 `SYNC_VERSION` 维护，不绑定扩展版本。Gist 与仓库共用 payload 解析/迁移/向前兼容；读到低于当前版本时按显式迁移链补齐字段（v1→v2 补 `deletedHistory`；v2→v3 设置同步语义迁移，无字段改写；v3→v4 补 `deletedTimers`），再合并并写回当前版本；读到等于或高于当前版本时不直接拒绝，按本机已知字段合并，写回版本号取 `max(本机, 云端)` 不降级，并保留远端顶层、`settings`、`clistRatings`、`clistRatings.entries` 与各记录中本机不认识的字段（未知字段只随同步文件回写，不进本地状态）。嵌套 `clistRatings.version` 同样处理，不因高于 1 拒绝。version 1 没有 deletedHistory 时迁移补空数组；version 1–3 没有 deletedTimers 时迁移补空数组；version 1/2 没有 settings 时按“远端没有设置”处理，保留本地设置并补传到下一次上传。
- 设置同步：同步全部 DEFAULT_SETTINGS 字段（OJ 账号、平台自动计时/启用开关、平台顺序、自动暂停与轮询选项、通知、胶囊显示、自动同步间隔）；Token、Gist ID/地址、lastSyncAt/lastError/lastSummary/nextSyncAt 等同步状态不进 payload。保存设置或导入设置只有在值真的变化时才更新本机 `sync.settingsUpdatedAt`；同步时若远端 `settings` 存在且 `settingsUpdatedAt` 比本机新，就用 `sanitizeSettings(remote.settings)` 覆盖本地设置并采用远端时间戳，结果显示“已采用远端设置”；否则保留本地设置并上传，PATCH 内容随后写回获胜的一方。自动同步闹钟会按合并后的 autoSyncMinutes 重排。
- 无变化不 PATCH：上传前用 `syncPayloadDigest` 比较远端载荷与合并后的载荷（忽略 appVersion、exportedAt 与 timers[].updatedAt，数组按字段排序；摘要包含已知字段、版本号以及记录/设置/clist 中保留的未知字段，顶层未知字段不参与摘要），语义相同就跳过 PATCH 并直接返回成功（`skippedPatch: true`），结果摘要显示“已是最新”。同步仍以整份快照合并，摘要只用于跳过无变化上传，不用于判定冲突。
- PATCH 失败返回 partial: true：本地已经完成合并，但提示“已合并本地，但上传失败”，不撤销本地结果。
- Token 存在 chrome.storage.local 的独立键 syncToken，不属于 settings，不写入备份，也不写入 Gist 或仓库同步文件。界面用 password 输入框；断开时清除 Token 与当前方式的绑定（另一方式绑定保留）。
- 请求带 Authorization: Bearer、X-GitHub-Api-Version: 2022-11-28 和 15 秒超时；非 2xx 把 HTTP 状态映射为 http-<status>，401 提示 Token 无效或权限不足。
- 同步成功后把结果摘要存到 `sync.lastSummary`（只含数量，最多 400 字，仅本机）；设置页重绘或重开 popup 仍分行显示“上次同步：时间”“同步信息：摘要”“下次同步：时间”，断开时清空。
- 自动同步用独立的 `oj-sync` 闹钟，不与 `oj-poll` 混用；`autoSyncMinutes` 存 settings，`nextSyncAt` 只存本机 sync 状态，不进 Gist、设置备份或诊断。每次真正执行完（成功/partial/失败）都刷新下一次时间并重建闹钟；手动同步也走同一路径，因此会重新计时。并发同步返回 busy（“同步正在进行中”），busy 不刷新倒计时。
- 两个 manifest 的 host_permissions 都加 https://api.github.com/*；未手动同步且未开启自动同步时不会发起任何 GitHub API 请求。

## 验证

- node tests/run-tests.js 覆盖：计时器快照与合并（新增转 paused、running/ac 不覆盖、paused 较新才替换、损坏记录）、current 接管、历史合并去重、删除墓碑覆盖旧记录、比墓碑更新的记录保留、删除后同步不复活、创建 secret gist 且请求体不含 Token 且 settings 只含已知字段、已有 Gist 先拉后合并、PATCH 失败保留本地、401、404 不新建、公开 Gist 成功同步而非拒绝、SYNC_STATUS 返回 hasToken、断开清除 Token；设置同步（保存/导入仅在值变化时更新时间、远端较新覆盖本地、远端较旧保留本地、回写获胜值、拒绝非法 settings）、计时器删除墓碑与别名迁移/新计时器清墓碑/无变化跳过 PATCH、同步版本迁移（v1/v2/v3→4、v4/v5 原样、非法版本）与向前兼容（远端 version 5 合并成功、回写 version 5、clistRatings.version 2 保留、各层未知字段保留且不写入本地）；自动同步闹钟与执行（无 Token/无 Gist/关闭时跳过、正常 PATCH、手动重置、并发 busy）；Gist 3000 上限（3005 条只上传 3000）与共享 payload 解析；仓库 API 封装、首次创建、3005 条完整上传、本机低配额保留云端、非快进重试、partial 失败、公开仓库成功、无效地址/缺 Token/仓库 404、provider 切换/busy、自动同步 no-repo 与断开互不影响。
- 当前全量测试 pass=881 fail=0；删除后同步只报告“删除 N 条 AC”，不再误报新增；预览页同步区实测 token 禁用样式、Gist 只读样式与复制链接、断开按钮、Gist 打开按钮、三行同步状态、provider 切换与仓库只读/复制/打开/断开（`reposynctest=connected|switch`），以及 `autosynctest=ready|notoken|nogist|norepo` 自动同步文案。
- `v1.6.0-rc.2` 已发布（2026-12-05，prerelease，Release run 47514079887，CI run 47514074005）：在 `v1.6.0-rc.1` 的 Gist 同步上加入进行中的计时器、去掉设置同步、格式化 JSON。`v1.6.0-rc.3` 已发布（2026-12-05，prerelease，CI run 47515690086，Release run 47515742418）：修复删除记录被远端历史复活，并加入 Gist 打开按钮与禁用输入框样式。`v1.6.0-rc.4` 已发布（2026-12-05，prerelease，CI run 47522034651，Release run 47522093735）：Gist 打开按钮缩到与输入框等高，已保存的 Gist ID 锁定为只读、点击复制 Gist 链接，字段移出 Tab 序列。`v1.6.0` 已发布（2026-12-05，正式版，CI run 47523503054，Release run 47523605489，含已签名 xpi）：记录页提前到平台页之前，记录页 AC 统计改用平台全称。`v1.6.1` 已发布（2026-12-05，正式版，CI run 47528581143，Release run 47528662332，含已签名 xpi）：删除 AC 后同步不再误报新增，已锁定的 Gist ID 输入框增加悬停反馈。`v1.7.0-rc.2` 已发布（2026-12-06，prerelease，CI run 47595235476，Release run 47595309230，只含 zip 与 SHA256SUMS，无 xpi）：新增胶囊开关、记录页只统计启用 OJ、诊断导出与反馈入口，并默认关闭全部 OJ。`v1.7.0-rc.3` 已发布（2026-12-06，prerelease，CI run 47618730576，Release run 47618799609，只含 zip 与 SHA256SUMS，无 xpi）：修复键盘焦点下顶部标签与平台标签的异常外轮廓。`v1.7.0-rc.4` 已发布（2026-12-06，prerelease，CI run 47624571403，Release run 47624709092，只含 zip 与 SHA256SUMS，无 xpi）：暂停计时改为灰色并取消文字阴影。`v1.7.0-rc.5` 已发布（2026-12-06，prerelease，CI run 47628118482，Release run 47628178857，只含 zip 与 SHA256SUMS，无 xpi）：同步 AC 后清理另一台设备的旧计时器，同步结果摘要常驻设置页。`v1.7.0` 已发布（2026-12-06，正式版，CI run 47629033975，Release run 47629094686，含已签名 xpi）：汇总 1.7.0 线的同步修复与界面改动。
- `v1.8.0-rc.1` 已发布（2026-12-07，prerelease，CI run 47732133087，Release run 47732210405，只含 zip 与 SHA256SUMS，无 xpi）：新增 Gist 自动同步，可选 5/15/30/60 分钟间隔，默认关闭；设置页显示下次同步时间，手动同步会重新计时。
- `v1.8.0-rc.2` 已发布（2026-12-07，prerelease，CI run 47816106944，Release run 47816323503，只含 zip 与 SHA256SUMS，无 xpi）：锁定已绑定的 Gist ID，保留悬停提亮与点击复制；同步状态拆成上次同步、同步信息、下次同步三行。
- `v1.8.0` 已发布（2026-12-08，正式版，CI run 47963666579，Release run 47963818610，含已签名 xpi）：汇总 Gist 自动同步（可选 5/15/30/60 分钟，默认关闭，手动同步重新计时，显示下次同步时间）与 Gist ID 锁定、同步状态三行。
- Gist 内容与文件大小受 GitHub 限制；3000 条记录、最多 1000 条历史墓碑和 200 条计时器墓碑接近上限，若 GitHub 返回 422，界面会显示错误，本地记录不会丢失。记录超过 3000 条或需要更大空间时可改用 GitHub 仓库同步（见 [repo-sync.md](repo-sync.md)）。
- 升级前已经删除的 AC 没有墓碑；第一次同步时远端旧历史仍可能把它带回一次，升级后再删一次即可，之后墓碑会阻止复发。
- 升级前已经删除的进行中计时器没有墓碑；第一次同步时另一台设备保留的旧活动快照仍可能把它带回一次，升级后再删一次即可，之后墓碑会阻止复发。

- `v1.15.1-rc.1` 已发布（2026-12-27，prerelease，无 xpi）：修复 Gist 合并后未重跑同题别名对齐导致已完成题目仍以别名计时器出现在“正在解题”且点击完成无效；新增 `testGistSyncAliasCleanup` 覆盖自动同步路径。
- `v1.15.1-rc.2` 已发布（2026-12-27，prerelease，无 xpi）：同步格式升到 4，加入活动计时器删除墓碑（`deletedTimers`）与别名墓碑迁移，无变化时用语义摘要跳过 PATCH；新增 `testTimerTombstoneSync` 覆盖删除传播、别名迁移与跳过上传。
- `v1.15.2-rc.1` 已发布（2027-01-01，prerelease，无 xpi，CI run 53101342784，Release run 53101417305）：Gist 同步支持数据版本迁移与向前兼容——旧版本经显式迁移链升级；云端版本更高时不拒绝、回写版本号不降级，并保留本机不认识的顶层、settings、clistRatings、entries 与记录字段；嵌套 `clistRatings.version` 同样兼容；全量测试 pass=789 fail=0。

## 下次不要

- 不要用 chrome.storage.sync 存 AC 历史；配额和同步时机都不合适。
- 不要做无法关闭的后台自动同步；自动同步必须默认关闭、只在当前存储方式已绑定且本机有 Token 时运行，手动同步要重置间隔，跳过时不要写错误或自动创建 Gist / 仓库。也不要把 Token 写进 settings、备份 JSON、Gist 或仓库同步文件。
- 不要绕过设置合并规则：只同步 sanitizeSettings 白名单字段，排除 Token、Gist/仓库地址和同步状态；保存/导入设置仅在值变化时更新 `sync.settingsUpdatedAt`，不要改成每次保存都刷新，否则重复保存会改变冲突结果。
- 不要在指定 Gist 404 时自动新建；用户可能填错 ID，静默新建会掩盖错误。仓库同样不自动创建，地址无效或仓库不存在时直接报错。
- 不要强制 Gist 或仓库私有，也不要因此拒绝公开 Gist/仓库；公开存储只提示风险（记录里可能有 OJ 用户名），新建 Gist 仍默认 public:false。
- 不要把远端计时器原样恢复成 running 或带上 tabId；跨设备自动继续计时会造成两端同时走表，统一转 paused 是刻意选择。
- 不要在删除 AC 时只改本地 history 不写墓碑；同步合并是并集，远端没有墓碑就会把记录带回来。
- 不要在 Gist 合并后跳过别名对齐和 `reconcileSyncTimersWithHistory`；自动同步不走 handleMessage，必须自己确保别名表已加载。
- 不要在 mergeSyncTimers 导入远端计时器时把 updatedAt 刷成 now；墓碑判断与别名归并都依赖原始快照时间，刷新后旧计时器会压过删除记录。
- 不要在每次同步都无条件 PATCH 整份 Gist；先比较忽略 exportedAt、appVersion 和 timers[].updatedAt 的语义摘要，内容没变就跳过上传。
- 不要在新增同步字段时忘了提升 `SYNC_VERSION` 并补一条显式迁移；也不要因为云端 version 更高就拒绝同步或用旧版本覆盖云端版本号。
- 不要在仓库模式套用 3000 条上限，或把本机配额截断后的历史回写云端；仓库上传必须使用合并后的完整云端历史，写入走 Git Data API，见 [repo-sync.md](repo-sync.md)。
