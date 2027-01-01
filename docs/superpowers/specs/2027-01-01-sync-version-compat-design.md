# Gist 同步数据版本迁移与向前兼容

> 日期：2027-01-01
> 状态：已实现并验证（2027-01-01）
> 决策来源：用户需求「云端和当前版本不匹配不要直接拒绝更新，看看更新有没有改数据的更新方式呀，也就是维护一个同步数据的版本号」（m02756）；方案 A 获批（m02883：「A」）。

## 目标

1. Gist 同步文件版本低于当前扩展时，先经过显式迁移链再按现有合并规则处理，并回写当前版本。
2. Gist 同步文件版本高于当前扩展（本机不认识的新增字段/更高版本）时不直接报错；按本机已知字段合并且不降级云端版本号；保留本机不认识的字段并原样回写，避免旧设备覆盖掉新设备写入的数据。
3. 嵌套的 `clistRatings.version` 采用同样策略：不因版本高于 1 直接拒绝，按已知字段合并，写回版本号取二者较大值。
4. 版本号继续由独立的 `SYNC_VERSION`（当前 4）维护，不绑定扩展版本。

## 非目标

- 不改变同步文件现有的已知字段结构，不重命名已知字段。
- 不把本机不认识的字段写入扩展本地状态（本地只使用已知字段；未知字段仅随同步文件保留）。
- 不做远端驱动的破坏性字段删除、类型变更或语义重解释；本次兼容以增量字段为前提。
- 不改变 Token、设置、计时器、历史与删除墓碑的既有合并优先级，也不改变「无变化跳过 PATCH」的摘要策略。
- 不修改扩展版本号、清单版本或发布流程。

## 方案

### 1. 独立版本号与迁移链

- 在 `common-backup.js` 增加 `syncPayloadVersion(payload)`：接收对象或直接版本值，取正整数的向下取整值；缺失、非法或非正数视为版本 1。
- 增加显式迁移表 `SYNC_MIGRATIONS`，按「从版本 n 到 n+1」排列：
  - v1 → v2：补齐缺失的 `deletedHistory` 为 `[]`（版本 2 引入删除历史墓碑）。
  - v2 → v3：设置同步引入；缺失 `settings` 表示远端没有设置，不凭空补默认对象（语义迁移，无字段改写）。
  - v3 → v4：补齐缺失的 `deletedTimers` 为 `[]`（版本 4 引入计时器删除墓碑）。
- `migrateSyncPayload(raw)`：
  - 版本低于 `SYNC_VERSION` 时浅拷贝 raw，再逐级执行迁移表，最后把 `version` 置为 `SYNC_VERSION`；
  - 版本等于或高于 `SYNC_VERSION` 时原样返回（保留未来字段与更高版本号）；
  - 不修改调用方传入的原对象。
- `parseGistPayload` 在 app/kind 基础校验后调用 `migrateSyncPayload`，删除「版本过新」与「clist 难度缓存版本过新」两个拒绝分支；已知字段结构校验保持不变。

### 2. 向前兼容合并与未知字段保留

- 在 `common-backup.js` 增加 `applySyncCompat(remote, merged, canonicalKey)`，输入是已经校验/迁移后的远端对象与本机构建的合并结果 `merged`，返回 `merged`。
- 顶层：
  - `merged.version = max(SYNC_VERSION, syncPayloadVersion(remote))`，云端更高版本不降级；
  - 保留 remote 中不在已知顶层字段集合内的未知字段（如未来新增的顶层字段）。
- `settings`：保留 remote 中不在 `sanitizeSettings({})` 已知键集合内的未知键。
- `clistRatings`：
  - 保留未知顶层键；
  - `merged.clistRatings.version = max(1, syncPayloadVersion(remote.clistRatings))`；
  - 保留 `entries[key]` 中不在已知 entry 字段集合内的未知字段。
- 记录数组（`timers`、`history`、`deletedHistory`、`deletedTimers`）：按记录身份匹配，把 remote 记录上本机不认识的字段附加到 merged 中对应记录上：
  - timers：canonical key；
  - history / deletedHistory：canonical key + acAt；
  - deletedTimers：canonical key。
  - 可选 `canonicalKey` 回调用于别名归一，回调缺失或抛错时回退原 key；
  - 同一身份出现多条 remote 记录时，未知字段取时间戳（timers/history 的 updatedAt，deletedHistory 的 deletedAt，deletedTimers 的 deletedAt）较新者；
  - 记录必须能通过既有 normalize 函数识别，未知字段仅写入同步 payload，不进入内部 state。
- 已知字段集合覆盖对应 normalize 函数的输出字段与输入别名（例如 history 的 duration/finishedAt、timer 的 elapsedMs/accumulatedMs）。
- `syncExistingGist` 在 `buildSyncPayload` 结果外包 `OJ.applySyncCompat`（别名归一回调传入 `aliasCanonical` 的安全包装），其他合并逻辑顺序不变。

### 3. 无变化跳过 PATCH 的策略

`syncPayloadDigest` 继续忽略 appVersion/exportedAt（以及 timers[].updatedAt），并摘要已知字段、版本号与同步记录/设置/clist 中保留的未知字段；顶层未知字段不参与摘要。未知字段会原样回传，本机没有修改时摘要不变，仍可跳过 PATCH；已知字段或随记录保留的未知字段有变化时照常 PATCH。若未来某个未知字段在本地被间接改变，本机不感知，需由持有该字段的新版本设备负责同步。

## 测试

- 迁移链：v1/v2/v3 迁移后补齐正确数组/版本为 4；v4 原样；v5 原样且保留未知字段；非对象/非法版本按版本 1 处理。
- 同步集成：远端 version 5 同步成功，回写 version 5，不出现「版本过新」拒绝；顶层、settings、clistRatings、entries、timer、history、deletedHistory、deletedTimers 的未知字段均保留；clistRatings.version 2 不降级。
- 旧版本集成：远端 version 2 仍能同步并写回 version 4，补齐缺失的 deletedTimers。
- 全量 `node tests/run-tests.js` pass=789 fail=0（新增 `testSyncPayloadMigration` 与 `testGistSyncForwardCompat`；原有 version 2 同步测试继续通过）；`node --check`、`python scripts/package.py`、`git diff --check` 通过。

## 实现记录

- `common-backup.js`：新增并导出 `syncPayloadVersion`、`migrateSyncPayload`、`applySyncCompat`；未知字段复制用 `backupSafeKey` 过滤原型键，内部索引表用 `Object.create(null)`。
- `background-sync.js`：`parseGistPayload` 接入 `migrateSyncPayload` 并移除两个版本过新拒绝分支；`syncExistingGist` 在构建负载后应用 `applySyncCompat`。
- `tests/run-tests.js`：新增迁移单测与高版本向前兼容集成测试；修正测试夹具使计时器晚于远端 AC 开始，避免被正常的 `reconcileSyncTimersWithHistory` 历史清理移除。
- 旧版本集成由现有 version 2 同步测试覆盖（`testSyncDropsTimerAcceptedElsewhere`、`testDeletedHistorySync` 断言写回 version 4）。

## 风险与限制

- 未知字段兼容只覆盖本机已知的记录身份键；如果未来版本新增了全新的记录身份维度，旧版本无法准确匹配，只能不保留对应未知字段。
- 如果未来版本改变已知字段语义或类型，仍会被本机按当前结构理解，可能造成合并偏差；需在未来版本中通过字段改名或新增版本来规避。
- 未知字段保留在同步 payload 内存对象中，不落本地存储；本机整文件重写时由 `applySyncCompat` 从远端补回，因此每次同步都能继续保留。
