# GitHub 仓库同步设计

- 日期：2027-01-01
- 状态：已实现（Task 1–6 已完成并提交；Task 7 真实 GitHub 手动验收待执行）
- 需求来源：用户 m03169「当 gist 不够的时候，支持一下 git 方式同步计时。先写计划吧，这个应该工作量不小」
- 相关文档：`docs/roadmap.md`（超过 3000 条记录后的 Git 仓库同步）、`docs/README.md`（GitHub 仓库同步）、`docs/superpowers/specs/2026-12-14-stats-and-pb-design.md`（云端存储方式与仓库同步）、`docs/attempts/gist-sync.md`

## 1. 目标

1. 在设置页提供「云端存储方式」选择：Gist（继续作为默认）与 GitHub 仓库。
2. 仓库模式把同步数据写到用户指定的 **GitHub 仓库（公开或私有均可）** 默认分支根目录的 `oj-timer-sync.json`，复用现有同步文件（payload v4）与迁移/向前兼容逻辑。
3. 仓库模式不再按 3000 条裁剪历史：云端保留完整合并结果，本机按本机存储配额截断；Gist 与备份仍保留 3000 条上限。
4. 手动同步、自动同步、断开、Token 保存、同步摘要与状态提示对两种方式都可工作；已有 Gist 绑定与数据不受影响。
5. 继续使用现有 GitHub Token（独立保存于 `storage.local`），不引入 OAuth 或新权限。
6. 不强制 Gist 或仓库私有：公开 Gist 与公开仓库都能同步；新建 Gist 仍默认 secret（`public: false`），设置页对公开存储只提示隐私风险、不拦截。

## 2. 非目标

- 不支持通用 Git 协议、自建 Git 服务器、GitLab/Gitee 等其他托管平台；本版只做 GitHub 仓库。
- 不自动创建仓库：用户需先在 GitHub 建好仓库（可以是空仓库，公开或私有均可），扩展只读写其中的同步文件。
- 不提供分支、文件路径、多文件配置；固定默认分支根目录 `oj-timer-sync.json`。
- 不改变同步文件 JSON schema、`SYNC_VERSION`、迁移链与未知字段保留策略；不改变本机状态存储协议。
- 不把 Token 写进同步文件、备份或 `settings`；不读取/修改仓库里的其他文件。
- 不在本次实现中改扩展版本号、打标签或发版；新功能发版按 MINOR 另行走发布流程。

## 3. 为什么用 GitHub 仓库

- 现有 Gist 同步使用单个 Gist 文件，GitHub 对 Gist 文件大小与 Gist API 有上限（设置页已按 1MB 警告），且当前只保留最近 3000 条 AC 记录。
- 仓库模式用 GitHub 仓库中的文件承载同步数据，可以用较低层的 Git Data API 提交较大文件，并借仓库本身保留提交历史；这是 `docs/roadmap.md` 与统计/PB 设计文档已经记录的演进方向。
- 不强制私有可见性：同步数据含刷题账号、计时与设置，公开仓库或公开 Gist 会公开这些数据；但用户可能有意使用公开仓库或已有公开 Gist，因此两种可见性都允许。仓库模式不再因 `private === false` 拒绝，Gist 模式不再因 `public === true` 拒绝；新建 Gist 仍默认 `public: false`（secret），设置页仅对公开存储作隐私提示。

## 4. 架构总览

### 4.1 云端存储方式与状态

`state.sync`（`common.js` 的 `SYNC_DEFAULTS`）新增：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `provider` | `"gist"` | `"gist"` 或 `"repo"`；持久化在本地 `state.sync`，不进入同步 settings/备份/同步文件 |
| `repo` | `""` | 仓库模式已绑定的 `owner/repo`（服务端返回的 `full_name`） |

- 原有 `gistId` / `gistUrl` 保留；切换云端存储方式不清除另一方式的绑定，只清空共享的「上次同步结果」字段（`lastSyncAt`、`lastError`、`lastSummary`、`lastSummaryData`），避免把 Gist 的摘要显示在仓库模式。
- `provider` 由新消息 `SYNC_SET_PROVIDER`（`"sync:setProvider"`）持久化；同步进行中返回 `{ok:false, code:"busy"}`，由 UI 重载状态。
- 断开（`SYNC_DISCONNECT`）只清当前 provider 的绑定（Gist：`gistId/gistUrl`；仓库：`repo`）与本地 Token，清空共享结果字段，不改 `provider`，也不清另一种方式的绑定。
- 缺省/旧消息未带 provider 时一律按 `gist` 处理，保持旧调用与现有测试兼容。

### 4.2 仓库解析与绑定

新增纯函数（`common.js`）：

- `normalizeSyncProvider(raw)` → `"gist"` 或 `"repo"`；其他值回退 `"gist"`。
- `normalizeSyncRepo(raw)` → 规范化的 `owner/repo`（无前导/尾随斜杠、无 `.git` 后缀）或 `""`。接受 `owner/repo`、`https://github.com/owner/repo`、`git@github.com:owner/repo.git` 等输入；校验 GitHub owner/repo 字符规则（字母数字与 `-` / `_` / `.`），拒绝路径穿越、查询串和多余路径段。
- 仓库绑定只保存规范化的 `owner/repo`（成功后以 API 返回的 `full_name` 为准），不保存分支/路径。

### 4.3 GitHub API 读写流程

所有请求复用 Gist 那次请求的约定：`Authorization: Bearer <token>`、`X-GitHub-Api-Version: 2022-11-28`、`cache: "no-store"`、`AbortController` 超时（仓库写入/Docs 读取建议 30 秒）；Token 独立存于 `storage.local` 的 `syncToken`。

**读取/校验仓库：**

1. `GET /repos/{owner}/{repo}` → 读取 `default_branch`、`full_name`（`private` 只用于提示/诊断，不作为拒绝条件）；404 提示仓库不存在或 Token 无权访问。公开仓库照常继续。
2. `GET /repos/{owner}/{repo}/contents/{path}?ref={default_branch}`，`Accept: application/vnd.github.raw+json`，路径为 `oj-timer-sync.json`（避免 1MB 以上时 object 响应无内容）；404 视为文件不存在。
3. 文件文本交给共享的 payload 解析校验（`app`/`kind`/数组/settings/clistRatings 结构与 `OJ.migrateSyncPayload`），错误文案改为仓库语境（例如「仓库同步文件不是有效 JSON」）。

**写入仓库（Git Data API）：**

1. 读取文件名相同、路径为默认分支根目录；已存在且 `syncPayloadDigest` 与本地合并结果一致时跳过提交（`skippedPatch: true`）。
2. 文件不存在：构造无父提交的初始 commit（`POST /git/blobs` → `POST /git/trees` → `POST /git/commits`，然后 `POST /git/refs` 创建 `refs/heads/{branch}`）；分支已存在但没有该文件时同样把 commit 接到分支现 HEAD 上，而不是强推覆盖。
3. 文件存在：`GET /git/ref/heads/{branch}` → `GET /git/commits/{headSha}` 取 `tree.sha` → `POST /git/blobs`（`encoding: "base64"`，UTF-8 文本用分块 `btoa` 转换）→ `POST /git/trees`（`base_tree` 只替换目标文件）→ `POST /git/commits`（`parents: [headSha]`）→ `PATCH /git/refs/heads/{branch}`（`force: false`）。
4. 提交信息固定且清晰（例如 `Sync OJ Timer data`）；不修改其他分支、不建 tag、不删文件。
5. `PATCH ref` 因非快进失败（GitHub 通常返回 422，`not a fast forward`）时，重新读取仓库文件与最新 HEAD，合并后再尝试；最多重试 1 次（总计 2 次尝试）。仍失败则返回 `partial: true` 与「远端仓库在同步期间被更新，请重试」。

**合并与历史保留：**

- Gist 继续：`mergeSyncHistory(..., null, ...)` 按 `SYNC_HISTORY_LIMIT`（3000）截断；`buildSyncPayload` 不带 options 时保持旧行为。
- 仓库模式：云端合并历史传 `Infinity`（注意当前函数中 `null` 表示默认 3000，不能传 `null`）；本地落盘合并历史按 `OJ.localHistoryLimit(localQuotaBytes())` 截断。上传的 payload 使用云端完整合并结果，避免本机配额较小的设备回写时删掉云端更早的记录；下一台设备下载时再按自身配额截断本地状态。
- `buildSyncPayload(s, clistRatings, options)` 增加可选的 `options.history`：传入时直接作为 payload 历史（仍经归一化/安全校验），否则保持 `slice(0, SYNC_HISTORY_LIMIT)`。
- 摘要中的 `historyCount` 对仓库模式取上传 payload 的历史条数（表示云端合并后的总数），Gist 维持现有含义；其余统计、tombstone、别名对齐、`OJ.applySyncCompat`（高版本兼容与未知字段保留）完全复用现有合并流程。
- `deletedHistory` / `deletedTimers` 仍沿用现有上限；备份与 Gist 的 3000 上限、本机配额 truncation 行为都不变。

**状态与结果写入：**

- 文件不存在：没有远端数据可合并；成功则上传本机 payload（本机配额内的完整历史），结果 `createdRepo: true`、`skippedPatch: false`，保存 Token、`provider="repo"`、`repo=full_name`；上传失败不绑定仓库/Token，且不标 `partial`。
- 文件存在：先在同一 `withStore` 事务里合并并写入本地状态；digest 相同则成功跳过上传；上传失败保留已合并的本地状态、写 `lastError`、返回 `{ok:false, partial:true, ...stats}`，不保存 Token/绑定；成功后保存 Token、provider/repo 绑定、`lastSyncAt`、摘要与 `lastError=""`。仓库模式不更新 `ui.gistBytes`/`ui.gistBudget`。
- 返回结果含 `repo`、`skippedPatch`、`createdRepo`（若创建）、统计与摘要；`syncResultSummaryData`/`mergeSummaryData` 的已知布尔键增加 `createdRepo`，摘要优先「已创建仓库同步文件」，否则沿用「已创建 Gist」。

### 4.4 后台模块与脚本注册

- `background-sync.js`：拆出共享的 payload 解析与远端合并 helper（`parseSyncPayloadText(content, messages)`、`applyRemoteSync(remote, options)` 等），保留 Gist 创建/同步；新增 provider 分派 `runSync(input)`、`autoSync()`、`disconnectSync(provider)`、`setSyncProvider(provider)`；闹钟与 `SYNC_STATUS` 逻辑沿用。Gist 流程移除 `gist.public === true` 的硬拒绝（原 `public-gist` 错误），公开 Gist 照常合并；`createGist` 仍发送 `public: false`。
- 新增 `background-repo-sync.js`：GitHub 仓库请求封装（错误映射、超时）、元数据/文件读取、Git Data API 写入、空仓库初始提交与冲突重试、`syncExistingRepo`。文件名按字母序位于 `background-sync.js` 之前；运行期代码只通过共享函数协作，不产生加载期依赖。
- 脚本必须同步注册到：`manifest.json` 的 `background.scripts`、`background.js` 的 `importScripts`、`scripts/package.py` 的 `COMMON_FILES`、`docs/architecture.md` 与脚本加载约定测试。
- `background.js`：`SYNC_RUN → runSync`、`SYNC_DISCONNECT → disconnectSync`、`SYNC_STATUS → getSyncStatus`、新增 `SYNC_SET_PROVIDER → setSyncProvider`；`AUTO_SYNC_ALARM` 调 `autoSync()`。
- 自动同步：`autoSync()` 读取 `state.sync.provider`；`gist` 缺 `gistId` → `skipped: "no-gist"`，`repo` 缺 `repo` → `skipped: "no-repo"`；两者均检查 `autoSyncMinutes` 与 Token。手动 `SYNC_RUN` 接受 `{token, provider, gistId, repo}`，缺省 provider 仍为 `gist`。
- 仓库请求的错误映射至少覆盖：401 Token 无效/过期、403 权限不足或限流、404 仓库不存在/无权访问、422 数据被拒绝/冲突、5xx 服务不可用；并区分无效仓库地址、缺少 Token、缺少仓库等本地校验错误；不再使用 `public-repo` / `public-gist` 作为拒绝错误码。

### 4.5 设置页交互

- 「跨设备同步」区新增「云端存储方式」下拉框 `#syncProvider`（Gist / GitHub 仓库）；默认 Gist。
- Gist 行保留原 `#syncGist` 与 `#syncOpenGist`（加 `#syncGistRow`）；新增仓库行 `#syncRepoRow`、输入框 `#syncRepo`（绑定后只读、点击复制仓库链接）与 `#syncOpenRepo`（在 GitHub 打开仓库）。两行用 `hidden` 切换；CSS 需补 `[hidden]{display:none}`（现有 `.syncGistRow{display:flex}` 会覆盖 hidden）。
- 两条静态说明随 provider 切换：`#syncGistNote` 保留「云端只保留最近 3000 条 AC」并提示公开 Gist 会让同步内容可见；`#syncRepoNote` 说明公开或私有仓库均可、同步文件含账号/计时/设置（公开会暴露这些内容）、保存本机配额内完整 AC 记录（备份仍保留最近 3000 条）、Token 需该仓库 Contents 读写权限。`#gistBudgetNote` 与 Gist 3000 提示只在 Gist 模式显示；`#historyCapRow` 在仓库模式改为只提示备份上限。
- Token 仅在「当前 provider 已绑定且本机已有 Token」时锁定并提示已储存；切换 provider 时行、说明、Token 可用性、打开按钮与次同步提示一起重绘。
- 自动同步提示：仓库未绑定为「自动同步：连接 GitHub 仓库后生效」，Gist 未绑定维持「自动同步：连接 Gist 后生效」；两种都保留「填写 Token 后生效」。
- 同步草稿（`state.syncDraft` / `storage.session`）从 `{token,gist}` 扩展为 `{token,gist,repo}`；输入事件同步保存，成功后清空草稿，失败保留。断开成功提示按 provider 区分（Gist 绑定 / 仓库绑定）。
- 新文案全部走 `OJ.i18n.t` / `tp`，英文词典同步补全；`tests/preview.html` 与 `tests/run-tests.js` 的静态 UI 断言、同步 UI 测试、自动同步提示测试同步更新。

## 5. 数据流

```
手动/自动同步
  → 选 provider（gist / repo）
  → 取 Token（输入草稿或 storage.local.syncToken）
  → Gist：GET/POST/PATCH /gists
    仓库：GET /repos → GET contents(raw) → 解析校验
  → 共享合并（历史、timers、tombstones、settings、clist、别名、当前题）
  → 生成 payload（Gist 3000 / 仓库完整历史）→ applySyncCompat 保留未知字段
  → 写回（Gist PATCH 或 Git Data API 提交）
  → 写本地状态、绑定、摘要与预算
```

## 6. 安全与限制

- 不强制私有：公开或私有仓库与 Gist 均可同步，读取元数据得到的 `private` 只用于提示/诊断，不作为拒绝条件；新建 Gist 继续默认 secret（`public: false`）。设置页需说明公开仓库/公开 Gist 会让同步文件中的账号、计时与设置可见，建议使用私有存储，但不阻止同步。
- Token 与 Gist 模式共享现有本地存储；不打印、不放进同步文件/备份/摘要/日志，不上传到其他域。
- 仓库 URL/输入严格校验，避免拼出越权路径；文件路径固定，不提供任意路径输入。
- GitHub 对文件读取（raw，1–100MB）与 Git Data API 本身的限制决定实际容量；达到读取上限或 GitHub 拒绝大文件时返回明确错误，不截断上传。实现前需在真实仓库验证大文件（>1MB）读写，确认不会触发 Contents API 的 1MB 限制（写走 Git Data API）。
- 已知风险：空仓库的首次 `POST /git/refs`、并发提交冲突重试与 422 识别需要在真实 GitHub 上手动验收；GitHub 错误响应体可能因仓库权限/分支保护不同而变化，错误文案要有兜底。

## 7. 测试策略

- 纯函数单测：`normalizeSyncProvider` / `normalizeSyncRepo` 各种输入与拒绝、`mergeSyncConfig` 缺省与非法值、草稿读写、`createdRepo` 摘要。
- 后台仓库流程测试（mock fetch 走现有 `ctx` routes）：公开与私有仓库均可同步（`private: false` 不拒绝）、raw 读取、1MB 以上 Accept 头、创建/已有文件写入、无父提交初始提交、`skippedPatch`、>3000 条历史不截断、低本机配额不回写删云端、冲突重试、上传失败 partial、无效地址/缺 Token/缺仓库、自动同步 `no-repo`、provider 切换与断开、旧 Gist 调用缺省仍走 Gist。
- Gist 可见性：公开 Gist（`public: true`）不再拒绝（无 `public-gist` 错误），仍正常合并与回写；新建 Gist 的请求体保持 `public: false`。
- 回归：现有 Gist 同步/设置同步/墓碑/迁移/向前兼容测试全部保持通过；Gist 3000 上限与备份上限不变。
- UI：`tests/preview.html` 的同步 UI / 自动同步提示测试与新增 provider 切换测试；`tests/run-tests.js` 的静态 UI 与 i18n 扫描；`node --check`、`node tests/run-tests.js`、`python scripts/package.py`。
- 手动验收（需真实 GitHub 仓库与 Token）：空仓库首次同步、已有文件同步与第二次无变化跳过、>3000 条记录在两台设备间同步、另一设备并发更新冲突重试、公开仓库与公开 Gist 均能同步（仅提示风险，不拦截）、Gist ↔ 仓库切换与断开、自动同步。

## 8. Review Focus

1. 仓库模式历史「云端完整、本机配额截断」是否在任何路径都不会因低配额设备上传而丢云端旧记录。
2. Git Data API 提交（空仓库/已有分支/并发 ref 更新）是否只用快进、失败是否正确 fallback 且不留下半成品绑定。
3. 现有 Gist 行为、旧消息调用、3000 条与备份上限是否零回归。
4. 可见性不强制（公开仓库/公开 Gist 只提示风险）、Token 权限与 1MB 读取限制的错误处理是否明确且不会静默降级。
5. 设置页在两种 provider 间的状态（Token、只读、打开/复制、提示、断开）是否一致，且不把 Gist 摘要串到仓库模式。

## 9. 待确认的默认取舍（如无异议按此实现）

- 不自动建仓库，支持现成公开或私有仓库；不强制私有，公开可见性只提示风险、不拦截。
- 固定默认分支根目录 `oj-timer-sync.json`，不提供分支/路径选项。
- 仓库模式本地/云端历史上限按「本机配额 + 云端完整」实现；Gist 与备份保持 3000。
- 切换云端存储方式清空上次同步结果，但保留另一方式的绑定；断开只清当前方式绑定与 Token。
- 本次只实现功能与文档，不升版本号、不发版；正式发布按新 MINOR 走既有流程。
