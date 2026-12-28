# 当前状态

本文件是「当前版本线与商店状态」的唯一来源。历史发布记录见
[docs/versioning.md](versioning.md) 第 8 节与 [docs/attempts/release-and-git.md](attempts/release-and-git.md)。

## 版本线

- 核心版本 `1.15.1`（`manifest.json`）；完整版本 `1.15.1-rc.3`（`version-name.txt`，候选版）。
- 最新正式版 `v1.15.0`（2026-12-23，含已签名 xpi；AMO listed 自动提交约 6 分钟返回签名包，2026-12-27 已 `public`）：扩展跨站同题别名：洛谷远程题页面（`CF...` / `AT_...`）反推源站 key 共用计时并迁移旧 `lg:` 记录，AtCoder 题号统一小写，Codeforces 同一场比赛的同题按归一化题名配对；Edge 自动提交因 `1.14.0` 当时仍审核中仅上传草稿，`1.14.0` 现已公开；`1.15.0` 已于 2026-12-27 用 `edge-upload.yml` 的 `publish_only` 提交发布，等待审核。
- 上一正式版 `v1.14.0`（2026-12-23，含已签名 xpi；AMO listed 自动提交在 3 分钟内返回签名包）：新增编辑题目信息（题目名称、题号、网站、clist 评分，可选同步改绑计时器并迁移历史与难度缓存）；修复统计页最近 AC 不显示 clist 评分；包含 `v1.13.1-rc.1` 的 Codeforces 跨赛同题修复。
- 更早正式版 `v1.13.1`（2026-12-23，含已签名 xpi；AMO listed 自动提交在 4 分钟内返回签名包）：补发自 `v1.13.1-rc.1`，修复 Codeforces 跨赛同题 AC 检测不到与题号/标题错配。
- 已发布候选 `v1.15.1-rc.3`（prerelease，无 xpi，2026-12-28）、`v1.15.1-rc.2`（prerelease，无 xpi，2026-12-27）、`v1.15.1-rc.1`（prerelease，无 xpi，2026-12-27）、`v1.15.0-rc.1`（prerelease，无 xpi，2026-12-23；已转正式版 `v1.15.0`）、`v1.14.0-rc.1`（prerelease，无 xpi，2026-12-23）、`v1.13.1-rc.1`（prerelease，无 xpi，2026-12-23；已转正式版 `v1.13.1`）、`v1.13.0-rc.2`、`v1.13.0-rc.1`（prerelease，无 xpi，2026-12-22）。
- 历史候选 `v1.12.1-rc.3`、`v1.12.1-rc.2`（prerelease，无 xpi，2026-12-21）。
- 更新检查读 `main` 的 `version.json`：已指向 `v1.15.0`。
- `1.15.1`（当前候选）修复：跨设备同步合并后执行同题别名对齐与历史清理，避免已完成题目仍显示进行中且无法完成；“归档旧记录”只在记录超过容量上限时显示；为进行中的计时器增加删除墓碑防止被另一台设备复活，并用语义摘要跳过内容无变化的 PATCH（同步文件升至 v4，旧客户端需更新）；精简设置页说明与平台账号提示，平台账号行按内容自适应高度并去掉等高占位。
- `1.15.0` 扩展跨站同题别名：洛谷远程题页面（`CF...` / `AT_...`）反推源站 key 共用计时并迁移旧 `lg:` 记录，AtCoder 题号统一小写，Codeforces 同一场比赛的同题按归一化题名配对。
- `1.13.0` 新增 vjudge 平台与跨站共用计时器（含 Codeforces Div.1/Div.2 同题合并），并补 `docs/roadmap.md` 记录后续平台拆出计划；`rc.2` 统一 vjudge 与源站标题、合并旧版本遗留的重复计时器，并让旧 key 上的计时器仍可继续与删除。

## 商店

| 渠道 | 状态 |
| --- | --- |
| Firefox AMO | listed 已公开上架，线上版本 `1.15.0`（2026-12-27 查询 AMO API：`current_version=1.15.0`、`status=public`；`1.10.0`–`1.15.0` 均已 `public`） |
| Chrome Web Store | 未上架，从未提交（需先注册开发者账号并支付一次性注册费） |
| Microsoft Edge | 已上架，线上版本 `1.14.0`（2026-12-27 查询公开商店接口：`version=1.14.0`，说明 `1.14.0` 已审核通过并公开）；`1.15.0` 已于 2026-12-23 由 `release.yml` 自动上传草稿，并于 2026-12-27 用 `edge-upload.yml` 的 `publish_only` 提交发布，等待审核；正式版由 `release.yml` 自动提交，规则见 [attempts/edge-store.md](attempts/edge-store.md) |

## 维护

- 每个 RC / 正式版发布后更新本文件的版本线与商店状态；哈希与运行 ID 不写在这里。
- `tests/run-tests.js` 的「文档版本面」会校验本文件含当前核心版本与完整版本。
