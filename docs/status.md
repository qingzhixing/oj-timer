# 当前状态

本文件是「当前版本线与商店状态」的唯一来源。历史发布记录见
[docs/versioning.md](versioning.md) 第 8 节与 [docs/attempts/release-and-git.md](attempts/release-and-git.md)。

## 版本线

- 核心版本 `1.12.1`（`manifest.json`）；完整版本 `1.12.1`（`version-name.txt`，正式版不带 `-rc` 后缀）。
- 最新正式版 `v1.12.1`（2026-12-21，含已签名 xpi；AMO listed 自动提交在 6 分钟内返回签名包，无需 `sign-firefox.yml` 补挂）。
- 上一正式版 `v1.12.0`（2026-12-20，含已签名 xpi，AMO listed 已公开上架）。
- 候选 `v1.12.1-rc.3`、`v1.12.1-rc.2`（prerelease，无 xpi，2026-12-21）。
- 更新检查读 `main` 的 `version.json`：已指向 `v1.12.1`。
- `1.12.1` 只修 Bug 与容量提示（记录容量提示、归档旧记录）。

## 商店

| 渠道 | 状态 |
| --- | --- |
| Firefox AMO | listed 已公开上架，线上版本 `1.12.0`；`1.12.1` 已由 CI listed 自动提交并返回签名 xpi，待审核通过后线上更新 |
| Chrome Web Store | 未上架，从未提交（需先注册开发者账号并支付一次性注册费） |
| Microsoft Edge | 已上架，线上版本 `1.12.1-rc.2`（2026-12-21 通过审核）；提交的是 rc.2 的 Chromium 包，商店版本显示的是 `version_name`；自动上传仍在排查（`1.12.1` 上传返回 202，但 Location 是未文档化的草稿提交地址，轮询 404），见 [attempts/edge-store.md](attempts/edge-store.md) |

## 维护

- 每个 RC / 正式版发布后更新本文件的版本线与商店状态；哈希与运行 ID 不写在这里。
- `tests/run-tests.js` 的「文档版本面」会校验本文件含当前核心版本与完整版本。
