# Gist 同步数据版本迁移与向前兼容 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 让 Gist 同步在云端数据版本低于、等于或高于本机时都可继续，旧版本经迁移链升级、未来版本保留未知字段且不降级版本号。

**Architecture:** 在 `common-backup.js` 维护独立 `SYNC_VERSION` 的迁移与兼容合并纯函数；`background-sync.js` 的解析入口先迁移、构建写入负载前应用兼容保留；测试在 `tests/run-tests.js` 通过模拟 Gist 路由验证端到端行为。

**Tech Stack:** 原生 JavaScript（无构建）、Node.js 自测脚本、Python 打包脚本。

**Spec:** [docs/superpowers/specs/2027-01-01-sync-version-compat-design.md](../../specs/2027-01-01-sync-version-compat-design.md)

## Global Constraints

- 独立使用 `SYNC_VERSION`（当前 4），不得改扩展版本号、`manifest.json`、`version-name.txt` 或 `version.json`。
- 未知字段仅保留在同步 payload，不写入本地 settings/timers/history 状态。
- 已知字段结构非法时仍按原格式错误拒绝；不得放过损坏的同步文件。
- 保持「已知字段无语义变化时跳过 PATCH」的行为。
- 提交信息沿用项目风格：`<type>: 摘要`（不带 emoji）。
- 验证命令：`for f in common*.js polling.js background*.js content*.js popup*.js; do node --check "$f" || exit 1; done`、`node tests/run-tests.js`、`python scripts/package.py`。

## Review Focus

- 迁移链是否从 v1 到 v4 每一步都正确、是否不改原对象、未来版本是否原样保留。
- `applySyncCompat` 是否在保留未知字段时不降级 version、clistRatings.version 与 entries 未知字段。
- 记录匹配是否与别名归一、墓碑合并逻辑一致，时间戳更新的选择是否正确。
- digest 跳过 PATCH 在未知字段存在时是否仍然安全。

## Task 1: 版本识别与迁移链

**Files:**
- Modify: `common-backup.js`
- Modify: `tests/run-tests.js`

**Interfaces:**
- Produce: `OJ.syncPayloadVersion(payload) -> number`
- Produce: `OJ.migrateSyncPayload(raw) -> object`
- Consume: `OJ.SYNC_VERSION`

- [x] Step 1: 在 `tests/run-tests.js` 新增 `testSyncPayloadMigration`，覆盖 v1/v2/v3→4、v4/v5 原样、非法版本、缺失字段补齐；在 main 调用；运行 `node tests/run-tests.js` 确认新测试失败。
- [x] Step 2: 在 `common-backup.js` 实现 `syncPayloadVersion`、`SYNC_MIGRATIONS`、`migrateSyncPayload` 并导出。
- [x] Step 3: 运行测试，确认新增迁移测试通过且现有测试不回归。
- [x] Step 4: 提交（可与 Task 2 合并提交，按仓库习惯一个原子改动）。

## Task 2: 解析接入与向前兼容字段保留

**Files:**
- Modify: `background-sync.js`
- Modify: `common-backup.js`
- Modify: `tests/run-tests.js`

**Interfaces:**
- Produce: `OJ.applySyncCompat(remote, merged, canonicalKey) -> object`
- Consume: `parseGistPayload`、`buildSyncPayload`、`syncExistingGist`

- [x] Step 1: 把 `tests/run-tests.js:2936–2940` 的「version 5 拒绝」断言替换为向后兼容断言，或在 `testGistSettingsSync` 后新增 `testGistSyncForwardCompat`；覆盖 version 5 成功且回写 version 5、clistRatings.version 2 保留、各层未知字段保留；运行测试确认失败。
- [x] Step 2: 在 `common-backup.js` 实现 `applySyncCompat`、已知字段集合、未知字段复制与记录附加逻辑并导出。
- [x] Step 3: 在 `background-sync.js` 的 `parseGistPayload` 中接入 `migrateSyncPayload` 并移除两个版本拒绝分支；在 `syncExistingGist` 的 payload 构建处应用 `applySyncCompat`。
- [x] Step 4: 运行 `node tests/run-tests.js`；修复回归并确认所有测试通过。
- [x] Step 5: 提交实现与测试（`fix: ...` 或 `feat: ...` 按改动性质）。

## Task 3: 文档与最终验证

**Files:**
- Modify: `docs/attempts/gist-sync.md`
- Modify: `docs/superpowers/specs/2027-01-01-sync-version-compat-design.md`
- Modify: `CHANGELOG.md`（本次不改：只记正式版，且不改版本号，当前无未发布段）

**Steps:**
- [x] Step 1: 更新 `docs/attempts/gist-sync.md` 的兼容策略、验证清单、变更记录与「下次不要」条目。
- [x] Step 2: 将设计文档状态改为已实现/已验证，并记录测试结果。
- [x] Step 3: 运行全套验证命令；检查 `git diff --check`；提交文档。
- [x] Step 4: 验证结果：`node tests/run-tests.js` pass=789 fail=0；`node --check`、`python scripts/package.py`、`git diff --check` 通过；CHANGELOG 本次不改（只记正式版，且不改版本号）。
