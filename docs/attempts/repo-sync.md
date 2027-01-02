# GitHub 仓库同步：用仓库文件承载完整 AC 记录

> 状态：已定（未发布，待下个 MINOR）
> 最后核对：2027-01-02
> 影响文件：`common.js`、`common-backup.js`、`background-repo-sync.js`、`background-sync.js`、`background.js`、`popup.html`、`popup.css`、`popup.js`、`popup-sync.js`、`common-i18n.js`、`manifest.json`、`scripts/package.py`

## 一句话结论

设置页的「云端存储方式」可选 Gist（默认）或 GitHub 仓库；仓库模式把同一份 payload v4 写到仓库默认分支根目录的 `oj-timer-sync.json`，**云端保留完整历史，本机按存储配额截断**，Gist 与备份仍保留 3000 条上限；公开/私有仓库和公开/私有 Gist 都可以用，公开存储只提示风险，不拦截。

## 背景

- 用户需求：Gist 单文件有 1MB 上限，且 Gist 同步只保留最近 3000 条 AC；记录超过 3000 条时需要另一种同步通道，用仓库文件承载完整计时数据。
- 相关规划：`docs/roadmap.md`「超过 3000 条记录后的 Git 仓库同步」、`docs/superpowers/specs/2026-12-14-stats-and-pb-design.md`「云端存储方式可选」。
- 约束：纯静态扩展、无构建步骤、无后端；复用现有 payload v4、迁移链、向前兼容与别名/墓碑合并；Token 独立保存且不进备份/Gist/仓库文件；公开/私有可见性由用户决定，只提示风险。
- 范围：只支持 GitHub 现成仓库的默认分支根目录固定文件；不自动建仓库，不提供分支、路径、多文件或其它平台。

## 尝试过的方案

| # | 方案 | 结果 | 为什么不行 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | 继续只靠 Gist，把 3000 条上限提高 | 回退 | Gist 单文件 1MB 限制仍在，增大历史上限只会更早触发 422，且无法承载完整记录 | `docs/roadmap.md`、`docs/attempts/gist-sync.md` 的 Gist 大小限制说明 |
| 2 | 用 Contents API PUT 直接写 `oj-timer-sync.json` | 回退 | 普通 Contents API 对大文件支持有限（社区实现确认超过 1MB 需改用 Git Data API）；PUT 失败时也无法原子地只快进提交 | 2027-01-01 查 GitHub REST Contents 文档与公开实现证据；实现改用 Git Data API |
| 3 | 仓库模式也套用 3000 条上限 | 放弃 | 失去仓库通道“取消条数上限”的意义；本机存储配额由 `localHistoryLimit` 控制，云端不应被截断 | 设计第 1/4.3 节与测试 `testRepoHistoryBeyondLimit` |
| 4 | 强制 Gist/仓库私有，公开就拒绝 | 放弃 | 用户明确要求不强制私有；公开存储的风险应由用户知情选择，扩展只做提示 | 用户 m03523；设计第 1/2/3 节；Gist 同步测试 `testGistSync` 公开 Gist 分支 |

## 现行方案

### 入口与设置

- 设置页「跨设备同步」顶部新增「云端存储方式」下拉：`#syncProvider`，值 `gist`（默认）或 `repo`；切换发送 `OJ.Msg.SYNC_SET_PROVIDER`，同步中返回 `busy`（「同步进行中，请稍后再切换」），切换成功清空上次同步结果但保留另一方式的绑定。
- Gist 行显示 `#syncGist` 与 `#syncOpenGist`；仓库行显示 `#syncRepo`（占位 `owner/repo，例如 owner/oj-timer-data`）与 `#syncOpenRepo`。仓库地址接受 `owner/repo`、`https://github.com/owner/repo`、`git@github.com:owner/repo.git`，由 `OJ.normalizeSyncRepo` 归一并校验字符与路径穿越。
- 公开/私有提示：Gist 说明「公开 Gist 会让同步内容可见」；仓库说明「公开或私有仓库均可……公开仓库会暴露这些内容；保存本机配额内完整 AC 记录（备份仍只保留最近 3000 条）；Token 需要该仓库 Contents 读写权限」。代码与文案中不出现“必须私有/必须 secret”的拦截。
- Token 只在当前方式已绑定且本机存有 Token 时锁定；已绑定的 Gist ID/仓库地址只读、点击复制链接，`#syncOpenGist` / `#syncOpenRepo` 打开对应页面；断开按钮只清当前方式的绑定和本机 Token，保留另一方式的绑定。
- 同步状态与文案按 provider 区分：仓库未绑定提示「自动同步：连接 GitHub 仓库后生效」；Gist 未绑定仍提示「自动同步：连接 Gist 后生效」；仓库模式隐藏 Gist 的 3000 条同步上限提示与 Gist 预算提示，备份上限提示改为说明云端保存本机配额内完整记录。
- 草稿 `syncDraft` 为 `{token, gist, repo}`，保存在 `storage.session`；后端状态 `sync.provider`、`sync.repo` 与 `sync.gistId`/`sync.gistUrl` 并存，旧数据缺省 provider 为 `gist`。

### 仓库 API 流程

- 读取元数据：`GET /repos/{owner}/{repo}`（`readRepoMeta`）取 `full_name`、`default_branch`（缺失回退 `main`）与 `private`；公开仓库不拒绝，`private` 仅供诊断/提示。
- 读取同步文件：`GET /repos/{owner}/{repo}/contents/oj-timer-sync.json?ref={default_branch}`，请求头 `Accept: application/vnd.github.raw+json`（`readRepoFile`）；404 视为文件不存在，其余错误抛出。使用 raw 是 Contents API 读取 1–100MB 文件的唯一方式；超过 100MB 的文件 GitHub 不支持。
- 文件不存在（包括空仓库）时首次同步：构造当前本机配额内的完整历史（`OJ.localHistoryLimit(localQuotaBytes())` 截断），`writeRepoFile` 先 `GET git/ref/heads/{branch}`；404（ref 不存在）或 409（空仓库 `Git Repository is empty.`）时改用 Contents API `PUT /repos/{owner}/{repo}/contents/oj-timer-sync.json`（body：`message: "Sync OJ Timer data"`、base64 `content`、`branch`，空仓库不带 `sha`），由 GitHub 创建初始提交并建立分支（真实空仓库对 `POST git/blobs` 也返回 409，不能走 Git Data API）；成功后保存 Token 并绑定 provider/repo，结果 `createdRepo: true`。
- 文件已存在：`parseSyncPayloadText` 校验并迁移，`applyRemoteSync({historyLimit: Infinity, localHistoryLimit: OJ.localHistoryLimit(localQuotaBytes()), provider:"repo"})` 合并，`OJ.applySyncCompat` 保留远端未知字段；摘要相同则 `skippedPatch` 不上传。需要上传时 `writeRepoFile` 先 `GET git/ref/heads/{branch}` → `GET git/commits/{headSha}` 取 `tree.sha` → `POST git/blobs` → `POST git/trees`（`base_tree` 为 HEAD tree）→ `POST git/commits`（`parents: [headSha]`）→ `PATCH git/refs/heads/{branch}`（`force: false`）。
- 非快进冲突：`PATCH ref` 返回 422 时映射为 `code: "non-fast-forward"` 与「远端仓库在同步期间被更新，请重试」；`syncExistingRepo` 重新读取仓库文件与最新 HEAD、重新合并后最多重试 1 次（总尝试 2 次）。仍失败返回 `{ok:false, partial:true, error, code, ...stats}`，本地已合并状态保留，不回滚。
- 已有分支的文件更新使用 Git Data API，不受 Contents API 1MB 限制；仅空仓库的首次初始化用 Contents API 创建单文件初始提交；Git Data API 每次只产生一个快进提交，`force:false` 避免覆盖另一台设备的提交。

### 历史、合并与兼容

- 仓库模式历史：`applyRemoteSync` 传 `historyLimit: Infinity`，本机落盘用 `localHistoryLimit(localQuotaBytes())` 截断并标记 `ui.historyFull`；上传 payload 使用合并后的完整云端历史（`buildSyncPayload(..., {history})`），不会因本机配额小而回写删掉云端旧记录。
- Gist 模式仍用 `historyLimit: OJ.SYNC_HISTORY_LIMIT`（3000）；备份仍最多 3000 条，不变。
- payload schema 不变（v4，`OJ.SYNC_VERSION = 4`），沿用 `migrateSyncPayload`、`applySyncCompat`、`syncPayloadDigest`；云端更高版本字段与未知字段照旧保留并回写，不降级。
- 设置合并按 `settingsUpdatedAt` 较新者；计时器、墓碑、别名对齐、current 接管与 clist 难度缓存合并共用 `applyRemoteSync`，与 Gist 路径一致；Token 不写入同步文件、settings、备份或摘要。
- 保存 Token 与 provider/repo 绑定只在成功后执行；读取/解析/写入失败不保存 Token、不绑定新仓库，仍保留既有绑定。

### 错误处理

- 请求带 `Authorization: Bearer`、`Accept`、`X-GitHub-Api-Version: 2022-11-28`、`cache: "no-store"` 和 30 秒超时；错误映射：401「Token 无效或已过期」、403 限流/「Token 没有仓库读写权限，或触发了 GitHub 限流」、404「仓库不存在或无权访问」、422 带 GitHub message、5xx「GitHub 服务暂时不可用（HTTP {status}）」、超时、网络不可达。
- 仓库文件解析错误用仓库语境文案（空文件、非法 JSON、格式错误、设置/历史/删除记录/计时器/当前题目/难度缓存格式不正确），与 Gist 文案分开；`repoHttpError` 的 422 分支保留 `fallbackMessage` 以支持 `non-fast-forward` 提示。
- `runSync` 先校验 Token（否则「请先填写 GitHub Token」），仓库模式校验 `normalizeSyncRepo`；同步锁仍在 `runSync`，并发返回 busy；`autoSync` 按 provider 返回 `no-repo` / `no-gist` / `no-token` / `disabled`，跳过不写错误、不自动创建仓库或 Gist。
- 摘要字段沿用 `syncResultSummaryData`，新增 `createdRepo`；首次创建仓库文件显示「已创建仓库同步文件」，之后按新增/更新数量显示，摘要不含 Token/仓库凭据。

## 验证

- `node tests/run-tests.js`：2027-01-02 全量 pass=894 fail=0。
- 覆盖：`testRepoApiHelpers`（utf8ToBase64 分块编码、GET raw/ref/404、空分支 404/409 用 Contents API 初始化、已有分支 Git Data API 流程、422 非快进）、`testRepoCreateFile`（Contents API 初始提交）、`testRepoHistoryBeyondLimit`（3005 条上传完整、第二次跳过）、`testRepoLowQuotaKeepsCloud`、`testRepoConflictRetry`、`testRepoPartialFailure`、`testRepoPublicAllowed`、`testRepoReject`、`testSyncProviderDispatch`（provider 切换/busy、自动同步 skipped、断开只清当前方式）、`testGistHistoryLimit`（3005 条 Gist 仍只上传 3000）、`testGistSync`（公开 Gist 成功）与既有 Gist/迁移/向前兼容测试全部保持通过。
- 静态/UI：`node --check` 全通过；`tests/run-tests.js` 的脚本加载、i18n 与静态 UI 断言通过；`tests/preview.html?synctest=1|0`（SYNC_UI_PASS）、`?reposynctest=connected|switch`（REPO_SYNC_UI_PASS）、`?autosynctest=ready|notoken|nogist|norepo`（AUTO_SYNC_PASS）、`?selectstyletest=1`（SELECT_STYLE_PASS）。
- 发布前边界界面截图：`python scripts/edge_previews.py` 2027-01-02 通过 18 / 18（Gist 3005/2401/配额、仓库 3005/配额、记录明细/统计/单平台、同步失败/未连接/缺 Token、英文界面），输出 `dist/edge-previews/`；说明见 [edge-previews.md](../edge-previews.md)。
- 打包：`python scripts/package.py` 生成 Chrome/Firefox 包各 94 files，包含 `background-repo-sync.js`，manifest 仍为 1.15.2。
- 真实验收（2027-01-02，私有测试仓库 `little-qzx/oj-timer-sync-test`，仓库外自动验收脚本 82 项全过）：空私有仓库首次同步（Contents API 初始提交、同步文件、绑定、摘要，初始提交无父提交）；第二设备跳过写入；未知字段保留与本地/远端合并；同步间隙外部提交触发 422 → 重读重试成功且 PATCH 全程 `force:false`；>1MB（6509 条、约 2.36MB）文件读写与 >3000 条双设备同步；缺 Token/无效地址/仓库不存在错误文案；自动同步与闹钟；Gist ↔ 仓库切换、断开互不影响另一绑定。公开仓库/公开 Gist 的真实 API 未专门验证（仅单元测试）。

## 下次不要

- 除空仓库首次初始化（Contents API `PUT` 不带 `sha`）外，不要用 Contents API `PUT` 写 `oj-timer-sync.json`（大文件不可靠）；读取用 raw，已有分支写入统一走 Git Data API 的 blobs → trees → commits → refs。
- 不要自动创建仓库，也不要静默改分支/路径/多文件；固定默认分支根目录 `oj-timer-sync.json`，仓库不存在时直接报错。
- 不要强制 Gist/仓库私有，也不要因此拒绝公开 Gist/仓库；公开存储只提示风险，新建 Gist 仍默认 `public:false`。
- 不要给仓库模式套 3000 条上限，也不要把本机配额截断后的历史回写成云端完整历史；上传 payload 必须用合并后的云端历史。
- 不要在失败时保存 Token 或写入新的 provider/repo 绑定；不要用 `force:true` 覆盖并发提交，冲突只做非快进重试（最多 2 次尝试）并返回明确 partial。
- 不要把 Gist 的 3000 条/预算提示或「已创建 Gist」摘要串到仓库模式；仓库模式摘要用 `createdRepo` 与「已创建仓库同步文件」。
- 不要在仓库模式忘记 `applySyncCompat` 或共享合并里的别名对齐/墓碑/reconcile；否则未知字段、别名旧计时器与删除复活会回归。

## 相关

- 相关主题：[gist-sync.md](gist-sync.md)（Gist 默认通道、合并规则与 payload 迁移）、[docs/architecture.md](../architecture.md)（脚本加载顺序）。
- 设计/计划：`docs/superpowers/specs/2027-01-01-git-repo-sync-design.md`、`docs/superpowers/plans/2027-01-01-git-repo-sync.md`。
- 相关提交：a5163e3（配置与草稿）、6822e52（共享合并与历史上限）、89ba291（仓库 API 封装）、7e7d9ff（仓库同步与 provider 分派）、f536470（设置页 UI）。
