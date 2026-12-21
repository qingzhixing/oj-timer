# 当前状态

本文件是「当前版本线与商店状态」的唯一来源。历史发布记录见
[docs/versioning.md](versioning.md) 第 8 节与 [docs/attempts/release-and-git.md](attempts/release-and-git.md)。

## 版本线

- 核心版本 `1.12.1`（`manifest.json`）；完整版本 `1.12.1-rc.3`（`version-name.txt`）。
- 最新候选 `v1.12.1-rc.3`（prerelease，无 xpi，2026-12-21，已发布；RC 不签名，Release 只含 zip 与 `SHA256SUMS.txt`）。
- 上一候选 `v1.12.1-rc.2`（prerelease，无 xpi，2026-12-21）。
- 最新正式版 `v1.12.0`（2026-12-20，含已签名 xpi，AMO listed 已公开上架）。
- 更新检查读 `main` 的 `version.json`：RC 阶段仍指向 `v1.12.0`，发正式版前改成 `1.12.1`。
- `1.12.1` 只修 Bug 与容量提示（记录容量提示、归档旧记录）。

## 商店

| 渠道 | 状态 |
| --- | --- |
| Firefox AMO | listed 已公开上架，线上版本 `1.12.0` |
| Chrome Web Store | 未上架；首次上传因英文描述超 132 字符被拒，`1.12.1-rc.2` 已缩短描述，待重新提交 |
| Microsoft Edge | `1.12.1` 已提交，In review（预计 7 个工作日）；仓库变量 `EDGE_UPLOAD` 为 `off`，通过前不要上传新包 |

## 维护

- 每个 RC / 正式版发布后更新本文件的版本线与商店状态；哈希与运行 ID 不写在这里。
- `tests/run-tests.js` 的「文档版本面」会校验本文件含当前核心版本与完整版本。
