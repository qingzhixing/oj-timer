# GitHub 仓库同步实现计划

- 日期：2027-01-01
- 状态：Task 1–6 已完成并提交；Task 7 自动化验证完成，真实 GitHub 手动验收待执行
- 需求：m03169（Gist 不够时支持 git 方式同步计时）
- 设计：docs/superpowers/specs/2027-01-01-git-repo-sync-design.md

## Goal

在设置页加入「云端存储方式」（Gist / GitHub 仓库），让仓库模式用 GitHub 仓库（公开或私有均可）的 oj-timer-sync.json 承载同步数据，取消仓库模式的 3000 条历史上限（云端完整、本机按配额截断），同时保持 Gist 行为、同步文件格式、迁移/向前兼容、备份与现有 UI 流程不回归。不强制 Gist/仓库私有：公开 Gist 也可同步；新建 Gist 仍 secret，公开存储只提示风险、不拦截。

## Architecture

- common.js：provider/repo 归一化、SYNC_DEFAULTS 与 mergeSyncConfig、同步草稿扩展、新消息常量；纯函数与状态层。
- background-sync.js：共享 payload 解析/校验、共享远端合并 helper、Gist 流程与 provider 分派（runSync/autoSync/disconnectSync/setSyncProvider）。
- background-repo-sync.js（新增）：GitHub 仓库元数据/文件读取、Git Data API 写入（blob/tree/commit/ref）、空仓库初始提交、冲突重试、syncExistingRepo。
- background.js：消息路由与自动同步闹钟入口。
- common-backup.js：仓库创建结果的摘要键 createdRepo。
- popup.html / popup.css / popup.js / popup-sync.js / common-i18n.js：云端存储方式选择、仓库行、provider-aware 提示与操作、英文词典。
- tests/run-tests.js / tests/preview.html：TDD 测试与 UI 预览测试。
- 文档：docs/architecture.md、新增 docs/attempts/repo-sync.md、docs/attempts/gist-sync.md、docs/roadmap.md、docs/attempts/README.md、README/隐私/商店文案。

## Tech Stack

纯浏览器扩展经典脚本（无构建步骤、无 npm 依赖）：Chrome MV3 service worker + Firefox background scripts、chrome.storage、fetch、GitHub REST API（Contents API 读取 + Git Data API 写入）、原生 HTML/CSS/JS、Node 测试脚本（node tests/run-tests.js）、python scripts/package.py。

## Spec

docs/superpowers/specs/2027-01-01-git-repo-sync-design.md（本计划实现其第 4–7 节）。

## Global Constraints

- 不修改 manifest.json 版本、version-name.txt、version.json，不打标签、不发版；CHANGELOG.md 只在正式版发布时记录，本次不改。新脚本只加入 background.scripts、importScripts 与打包白名单。
- 不改变同步文件 schema/SYNC_VERSION（当前 4）与 deletedTimers/deletedHistory 语义；继续使用 OJ.migrateSyncPayload、OJ.applySyncCompat、OJ.syncPayloadDigest 等现有函数。
- 支持现成的公开或私有 GitHub 仓库，不强制私有，不自动建仓库，不提供分支/路径选项；默认分支根目录固定 oj-timer-sync.json。公开仓库/公开 Gist 只提示隐私风险、不作为拒绝条件；新建 Gist 仍默认 secret。
- 旧消息/旧调用缺省 provider 仍为 gist；Gist 与备份仍 3000 条；仓库模式不得因本机配额截断而回写删除云端旧记录。
- Token 独立存 storage.local 的 syncToken，不进 settings、备份、同步文件、摘要或日志。
- 用户可见文案全部走 OJ.i18n.t/tp 并同步英文词典；项目提交信息沿用 <type>: 摘要（无 emoji）。
- 验证命令：for f in common*.js polling.js background*.js content*.js popup*.js; do node --check "$f" || exit 1; done；node tests/run-tests.js；python scripts/package.py。
- 每个任务先写会失败的测试（TDD），实现后跑全量测试并单独提交；不要在一次提交里混入多个任务。

## Review Focus

1. 仓库模式「云端完整历史、本机配额截断」是否在所有路径（新建文件、已有文件、跳过上传、上传失败、冲突重试）都不会丢云端旧记录。
2. Git Data API 流程是否只快进更新、空仓库/已有分支/并发提交都正确，失败时不留下仓库或 Token 绑定。
3. Gist 既有行为、旧消息兼容、3000 条与备份上限零回归。
4. 公开可见性不强制（公开仓库/公开 Gist 只提示风险、不拒绝）、Token 权限、raw 读取 1MB 规则与 GitHub 错误响应是否有明确提示且不静默降级。
5. 设置页两种 provider 的 Token/只读/打开/复制/提示/断开/草稿是否一致，且不把 Gist 摘要串到仓库模式。

---

## Task 1：同步方式配置、草稿与摘要纯函数

**Files**
- Modify common.js（SYNC_DEFAULTS、SYNC_DRAFT_KEY 附近、mergeSyncConfig、readSyncDraft/saveSyncDraft/clearSyncDraft、Msg、导出）
- Modify common-backup.js（syncResultSummaryData、syncResultSummary）
- Modify tests/run-tests.js（新增 testSyncProviderConfig 并在 main 调用）

**Interfaces**
- OJ.normalizeSyncProvider(raw) -> "gist" | "repo"
- OJ.normalizeSyncRepo(raw) -> "owner/repo" | ""（接受 owner/repo、https://github.com/owner/repo、git@github.com:owner/repo.git，去 .git/尾斜杠/查询串；校验字符并拒绝路径穿越）
- SYNC_DEFAULTS 增加 provider: "gist"、repo: ""；mergeSyncConfig 未知字段继续丢弃，但保留并归一化 provider/repo
- readSyncDraft() / saveSyncDraft(draft) / clearSyncDraft() 的对象字段为 {token, gist, repo}；存储不可用/旧数据回退 {token:"",gist:"",repo:""}
- OJ.Msg.SYNC_SET_PROVIDER = "sync:setProvider"
- syncResultSummaryData 与 common.js 的 mergeSummaryData 允许布尔键 createdRepo；syncResultSummary 在 res.createdRepo 时输出「已创建仓库同步文件」，否则 res.created 维持「已创建 Gist」

**Step**
- [x] 写失败测试 testSyncProviderConfig：
  - normalizeSyncProvider：undefined/null/空串/非法值回退 "gist"，"repo" 返回 "repo"；大小写策略在测试中固定并实现一致。
  - normalizeSyncRepo：ocf/oj-timer、https://github.com/ocf/oj-timer、https://github.com/ocf/oj-timer.git、git@github.com:ocf/oj-timer.git、带尾斜杠/查询串均归一为 ocf/oj-timer；非法输入（../x/y、owner/repo/extra、空、空白、非法字符、只有 owner/）返回空串。
  - mergeSyncConfig：旧对象缺 provider/repo 时补默认；provider:"repo"、repo:"ocf/oj-timer" 保留；非法 provider 回退 gist。
  - 草稿：默认对象含 repo:""；保存 {token:"t",gist:"g",repo:"o/r"} 后读回完整；旧草稿 {token:"t",gist:"g"} 读回 repo:""。
  - 摘要：syncResultSummary({createdRepo:true, historyCount:3}) 含「已创建仓库同步文件」；created:true 仍输出「已创建 Gist」。
- [x] 运行 node tests/run-tests.js，确认新测试在辅助函数缺失/行为不符处失败（红）。
- [x] 在 common.js 实现归一化函数、默认值、草稿读写、消息常量与导出；在 common-backup.js 实现 createdRepo 摘要键与文案。
- [x] 重跑 node tests/run-tests.js 全绿，并执行 node --check common.js common-backup.js。
- [x] 提交：feat: 增加同步存储方式配置与仓库草稿。

## Task 2：共享同步解析/合并与历史上限选项（保持 Gist 不变）

**Files**
- Modify background-sync.js
- Modify tests/run-tests.js（新增 Gist 上限回归/共享 payload 测试）

**Interfaces**
- parseSyncPayloadText(content, messages)：返回 {raw, payload}（校验 JSON、app/kind、数组、settings/clistRatings、调用 OJ.migrateSyncPayload）；parseGistPayload(gist) 改为调用它并使用 Gist 文案。
- buildSyncPayload(s, clistRatings, options)：options.history 存在时使用归一化后的传入历史，否则 slice(0, OJ.SYNC_HISTORY_LIMIT)；无 options 时输出与现在逐字段一致。
- applyRemoteSync(remote, options)：抽出现有 syncExistingGist 的 withStore 合并逻辑（settings、history/timers 合并、别名、tombstone、reconcile、current、clist），参数含 {historyLimit, provider}，返回 {payload, stats, aliasChanged, aliasCanonical}；调用方负责 OJ.applySyncCompat 与最终写回。
- syncExistingGist 仍直接可用，但移除 `gist.public === true` 的硬拒绝（原 `public-gist` 错误），公开 Gist 照常合并；`createGist` 仍发送 `public: false`，其余行为与现有测试一致。

**Step**
- [x] 写失败测试：
  - 新增「Gist 历史保持 3000 上限」测试：构造 3005 条本地历史执行 Gist 同步，断言上传 payload 的 history.length === 3000，且本地状态保留规则不变；同时验证 Gist 文件字段与 version === 4 不变。
  - 新增/扩展现有 Gist 测试覆盖 parseSyncPayloadText 等价错误路径（非法 JSON、app/kind、数组、settings、clistRatings），确认错误文案保持。
  - 更新公开 Gist 测试：`gistMode="public"` fixture 返回带有效 payload 的公开 Gist，断言同步成功、不再返回 `public-gist`；保留创建 Gist 请求体 `public: false` 的断言。
- [x] 运行测试：确认 3005 条 Gist 断言在重构前作为基线；若因 mock 大小/预算限制无法直接跑，先调整测试 fixture，不以改上限实现通过。
- [x] 重构 background-sync.js：抽共享 helper，options 接历史覆盖，移除 Gist 公开拒绝；确认除公开 Gist 新行为外无变化后运行全部 Gist/墓碑/迁移/向前兼容测试。
- [x] 运行 node tests/run-tests.js 全绿。
- [x] 提交：refactor: 抽出同步合并与 payload 历史参数。

## Task 3：GitHub 仓库 API 封装与脚本注册

**Files**
- Create background-repo-sync.js
- Modify manifest.json（background.scripts 加入 background-repo-sync.js，位于 background-sync.js 之前）
- Modify background.js（importScripts 同步加入）
- Modify scripts/package.py（COMMON_FILES 加入）
- Modify docs/architecture.md（脚本加载顺序与职责）
- Modify tests/run-tests.js（新增 testRepoApiHelpers；必要时补 mock routes）

**Interfaces**
- background-repo-sync.js 全局函数（经典脚本风格，与现有文件一致）：
  - repoRequest(method, path, token, options)：GitHub REST 请求；默认 Accept: application/vnd.github+json，可覆写 raw；30 秒超时；cache:"no-store"；错误映射 timeout/network/http-<status>/rate-limit 等。
  - repoHttpError(status, data, fallbackMessage)：401/403/404/422/5xx 的中文错误与 code（403 区分权限/限流，422 携带 GitHub message）。
  - utf8ToBase64(text)：分块 btoa，支持中文与长文本，不抛栈溢出。
  - readRepoMeta(token, repo)：GET /repos/{repo}，返回 {fullName, defaultBranch, private}；private 仅供提示/诊断，公开仓库不拒绝。
  - readRepoFile(token, repo, branch, path)：GET /repos/{repo}/contents/{path}?ref={branch}，Accept: application/vnd.github.raw+json，返回 {exists:boolean, text:string}；404 返回 {exists:false, text:""}。
  - writeRepoFile(token, repo, branch, path, text, options)：完成 Git Data API 提交，返回 {commitSha}；覆盖空分支/已有分支/文件不存在的流程，PATCH ref 422 时抛可识别错误（code non-fast-forward 或等价），冲突重试由 Task 4 调用层驱动。

**Step**
- [x] 在 tests/run-tests.js 添加 testRepoApiHelpers：
  - utf8ToBase64 对 ASCII、中文、大文本（如 1MB 重复文本）与 Buffer.from(text,"utf8").toString("base64") 比较。
  - readRepoMeta：private true/false 均成功取 full_name/default_branch 与 private 标记（不抛 public-repo）；404 错误映射。
  - readRepoFile：断言请求 Accept: application/vnd.github.raw+json、?ref= 编码正确；200 返回文本；404 返回不存在；文件 >1MB（raw 响应体）也能读取。
  - writeRepoFile（文件不存在、空分支）：mock 按序返回 GET git/ref/heads/main 404 -> POST git/blobs -> POST git/trees（base_tree 不存在）-> POST git/commits（无 parents）-> POST git/refs；断言请求路径、方法、base64 content、commit message、ref 名与 force 缺省。
  - writeRepoFile（已有文件/分支）：mock ref->commit->tree；断言 base_tree 为 HEAD tree、parents:[headSha]、PATCH refs/heads/main 且 force:false。
  - PATCH ref 422 时抛出非快进错误，供 Task 4 重试。
- [x] 运行 node tests/run-tests.js，确认因 background-repo-sync.js 缺失/函数未定义失败（红）。
- [x] 实现 background-repo-sync.js 与脚本注册（manifest、importScripts、package.py、architecture）；注意 background-repo-sync.js 在 background-sync.js 前只注册函数，不在加载期调用后者。
- [x] 重跑测试（含「脚本加载约定」）全绿，python scripts/package.py 成功并核对 zip 包含新脚本。
- [x] 提交：feat: 增加 GitHub 仓库同步 API 封装。

## Task 4：仓库同步流程、provider 分派与自动/断开

**Files**
- Modify background-repo-sync.js（syncExistingRepo、重试循环、Token/绑定处理）
- Modify background-sync.js（runSync/autoSync/disconnectSync/setSyncProvider、Gist 流程写入 provider、仓库存取）
- Modify background.js（路由与 alarm 改调新函数）
- Modify tests/run-tests.js（新增仓库集成测试与 provider 分派测试，调整现有预期但保持默认 Gist）

**Interfaces**
- syncExistingRepo(token, repo)：按设计第 4.3 节流程执行；成功返回 {ok:true, provider:"repo", repo:fullName, createdRepo?, skippedPatch, lastSyncAt, ...stats}；失败返回既有 syncError 结构或 {ok:false, partial:true, error, code, ...stats}。
- runSync(input)：input = {token?, provider?, gistId?, repo?}；无 provider 按 gist；内部按 provider 分派 Gist/仓库；保持 syncInFlight 锁与 finally 闹钟校准。
- autoSync()：读取 state.sync.provider；skipped 为 "no-gist" | "no-repo" | "no-token" | "disabled"（后者 autoSyncMinutes 为 0）。
- setSyncProvider(provider)：同步中返回 {ok:false, code:"busy", error:"同步进行中，请稍后再切换"}；否则保存归一化 provider、清空 lastSyncAt/lastError/lastSummary/lastSummaryData、返回 {ok:true, provider}。nextSyncAt 由闹钟校准，不清除。
- disconnectSync(provider)：按传入或当前 provider 清对应绑定与本地 Token，清共享结果字段与 nextSyncAt=0；另一 provider 绑定保留；返回 {ok:true, provider}。
- background.js：SYNC_RUN -> runSync、SYNC_DISCONNECT -> disconnectSync(msg.provider)、SYNC_SET_PROVIDER -> setSyncProvider(msg.provider)、AUTO_SYNC_ALARM -> autoSync()；保留 SYNC_STATUS -> getSyncStatus。
- Gist 创建/同步成功写 s.sync.provider="gist"；仓库成功写 provider="repo" 与 repo=fullName；失败不写新绑定/Token（已有绑定与 Token 保持不变）。

**Step**
- [x] 写失败测试：
  - testRepoCreateFile：仓库（metadata private:false 也可，验证公开仓库不拒绝）、文件 404、无分支；断言初始提交无父、提交后 state.sync.provider==="repo"、repo==="ocf/oj-timer"、syncToken 保存、createdRepo===true、摘要含「已创建仓库同步文件」、payload 历史为本机完整历史（含超过 3000 条时另测）。
  - testRepoHistoryBeyondLimit：构造 3005 条历史（不同 key/acAt 避免重复），仓库上传 payload history.length===3005；第二台设备同步后本地状态含全部（在配额内）；再次同步 digest 相同 skippedPatch===true 且无写入请求；Gist 路径同数据仍只上传 3000 条。
  - testRepoLowQuotaKeepsCloud：模拟本机配额较小（设置 storage.local.QUOTA_BYTES 并读取 localQuotaBytes），本地合并截断后本地状态少于 3005，但上传 payload 仍包含远端 3005 条，证明不会回写删云端。
  - testRepoConflictRetry：首次读文件/写入后 PATCH ref 返回 422 非快进；第二次读取返回另一设备新增记录；断言重试重新合并、最终提交包含双方记录并成功；无法重试时返回 partial 与「远端仓库在同步期间被更新，请重试」。
  - testRepoPartialFailure：合并后上传返回 500；结果 partial:true、本地合并状态保留、lastError 写入、provider/repo 未绑定、Token 未保存、lastSummary 未写新结果。
  - testRepoPublicAllowed / testRepoReject：公开仓库（metadata private:false）照常读取 contents 并同步成功、无 public-repo 错误；无效仓库地址、缺 Token、缺仓库、仓库 404 分别返回明确错误。
  - testSyncProviderDispatch：SYNC_SET_PROVIDER 保存与 busy 行为；自动同步 repo 未绑定返回 skipped:"no-repo"，gist 未绑定仍 no-gist；成功/失败摘要、historyCount 仓库取 payload 长度；断开仓库只清 repo/Token 与共享结果，保留 gistId/gistUrl，断开 Gist 同理。
- [x] 运行测试确认新断言失败（红）。
- [x] 实现 syncExistingRepo 与 background-sync.js 分派、绑定/摘要写入、Gist provider 标记、路由与闹钟。
- [x] 运行全部测试（旧 Gist 测试必须全绿），node --check background*.js，确认无回归。
- [x] 提交：feat: 支持 GitHub 仓库同步与存储方式切换。

## Task 5：设置页 UI、i18n 与预览测试

**Files**
- Modify popup.html、popup.css、popup.js、popup-sync.js、common-i18n.js
- Modify tests/preview.html、tests/run-tests.js（静态 UI 断言与同步 UI 测试）

**Interfaces**
- HTML：新增 #syncProvider（Gist / GitHub 仓库）、#syncGistRow（原 .syncGistRow）、#syncRepoRow、#syncRepo、#syncOpenRepo、#syncGistNote、#syncRepoNote；保留 #syncLimitNote、#gistBudgetNote、#historyCapRow、#syncStatus。#syncGistRow/#syncRepoRow 用 hidden 切换，CSS 需补 [hidden]{display:none}。
- 说明文案：Gist 与仓库说明都只提示公开存储会暴露同步内容，不写强制 secret/私有；新建 Gist 默认 secret。
- OJP：rememberSyncDraft 保存 {token,gist,repo}；runSync 发送 {type: OJ.Msg.SYNC_RUN, token, gistId, repo, provider}；disconnectSync 发送 {type: OJ.Msg.SYNC_DISCONNECT, provider}；setSyncProvider 或 provider change 内联发送 SYNC_SET_PROVIDER；其余导出函数按 provider 更新文案/按钮。
- state.syncDraft 初值 {token:"",gist:"",repo:""}；initPopup 读草稿判空覆盖三字段；provider 变更后重新 load()/render()，若返回 busy/失败则还原选择。

**Step**
- [x] 先更新/新增测试：
  - tests/run-tests.js 静态断言同步为 syncDraft: { token: "", gist: "", repo: "" }、rememberSyncDraft、read/save/clearSyncDraft、syncToken/syncGist/syncRepo 输入监听、SYNC_SET_PROVIDER 存在；i18n 扫描自动检查新英文词条。
  - tests/preview.html：扩展 runSyncUiTest 或新增 runRepoSyncUiTest，断言默认 Gist 显示 Gist 行、隐藏仓库行与仓库说明；切换 repo 后显示仓库行/仓库说明、隐藏 Gist 行与 3000 提示/预算提示；说明含公开存储风险提示且不含「必须私有」字样；token 在已连接且 hasToken 时禁用、未连接可输入；仓库绑定后输入只读、复制按钮复制链接、open 按钮启用；断开按钮/标题按 provider 变化。
  - runAutoSyncTest 增加仓库 provider 未绑定提示「自动同步：连接 GitHub 仓库后生效」。
- [x] 运行 node tests/run-tests.js（预期静态/预览相关断言失败；预览测试按现有测试脚本方式纳入）。
- [x] 实现 HTML/CSS/JS/i18n：provider 切换、两行与两条说明的 hidden、token 可用性、复制/打开/断开/运行、provider-aware 的 3000/预算/备份与公开存储风险提示、草稿三字段、英文词典（不写强制私有）。
- [x] 重跑测试全绿；用 tests/preview.html 同步测试入口验证。
- [x] 提交：feat: 增加云端存储方式选择与仓库同步设置界面。

## Task 6：文档、路线图与商店/隐私说明

**Files**
- Create docs/attempts/repo-sync.md
- Modify docs/architecture.md（新脚本职责/加载顺序，Task 3 已有最小登记可在此补全）
- Modify docs/attempts/gist-sync.md（与仓库模式共享合并/校验、provider 说明）
- Modify docs/attempts/README.md（文档索引/基线核对日期）
- Modify docs/roadmap.md（将 Git 仓库同步项标记完成或转为已实现说明）
- Modify README.md、README.en.md、docs/privacy.html、store/listing-zh.md、store/listing-en.md（云端存储方式、公开/私有仓库均可同步及公开存储风险提示、Token 用途与权限、无新权限；README 中「Gist 必须保持 secret；公开 Gist 会被拒绝」需改为可公开但建议 secret）

**Step**
- [x] 写 docs/attempts/repo-sync.md：功能范围、公开/私有仓库均可与公开存储仅提示风险、文件路径/Token 权限、Contents API raw 读取与 1MB 规则、Git Data API 提交流程、空仓库初始提交、非快进冲突重试、云端完整历史/本机配额、Gist 与备份 3000 上限、错误处理、手动验收清单、下次不要（不要用 Contents API 写大文件、不要自动建仓库、不要强制私有或因此拒绝公开仓库/Gist（只提示风险）、不要给仓库模式套 3000 上限、不要在失败时保存 Token/绑定）。
- [x] 更新其他文档，确保用户可见说明与实际 UI 一致；不改版本号/CHANGELOG。
- [x] 检查文件中的路径与行号引用；执行 git diff --check 与全量测试。
- [x] 提交：docs: 记录 GitHub 仓库同步设计与使用说明。

## Task 7：最终验证与手动验收

**Step**
- [x] 运行：
  - for f in common*.js polling.js background*.js content*.js popup*.js; do node --check "$f" || exit 1; done
  - node tests/run-tests.js
  - python scripts/package.py（核对 chrome/firefox zip 条目数与 manifest 版本未变、包含 background-repo-sync.js）
  - git diff --check、git status --short
- [x] 审查最终 diff：确认无版本号/标签/CHANGELOG 改动，无 Token/仓库凭据泄露，Gist 默认路径与 3000 条逻辑未变，公开仓库/公开 Gist 不被拒绝且仅提示风险，同步文件 schema 未变。
- [ ] 真实 GitHub 手动验收（需要用户提供或用户自行在公开或私有仓库与 Token 下执行，不能用 mock 代替结论）：
  - 空仓库（公开或私有）首次同步：创建初始提交与同步文件、绑定仓库与 Token、摘要正确。
  - 已有同步文件的仓库：合并上传、第二次无变化跳过、文件 >1MB 的读写、>3000 条记录双设备同步。
  - 另一设备在同步间隙提交新 commit：触发非快进并重试成功，或返回明确的 partial 提示。
  - 公开仓库与公开 Gist 均能同步且仅显示风险提示；无效地址/缺 Token/缺仓库错误文案正确。
  - 自动同步（Gist 与仓库）、Gist -> 仓库 与 仓库 -> Gist 切换、断开当前方式不影响另一方式绑定。
- [ ] 若手动验收发现问题：按 systematic-debugging 查因并补回归测试，修复后重跑全部验证再提交。
- [ ] 全部完成并推送后向用户报告：改动摘要、测试计数、提交号、CI 结果、尚未完成的真实 GitHub 手动验收项（如有）；不要声称未执行的验收已通过。

## 执行方式

- 本次用户只要计划，等用户确认后再开始 Task 1；确认后按 Task 1 -> Task 7 顺序逐任务 TDD 实现并提交，每个任务完成后更新本计划勾选状态。
- 新功能正式发版（MINOR）不在本计划内；实现合并后按项目版本规则另行决定候选版/正式版与商店发布。
