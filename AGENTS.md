# OJ Timer 项目约定

给后续 agent / 对话的入口：

- 改版本号、预发布、打标签或发布前，先读 [docs/versioning.md](docs/versioning.md)。已发布标签不可移动；预发布用 `-rc.N`；当前 main 是 `1.8.0-rc.1`（1.8.0 候选；1.7.0 正式版已于 2026-12-06 发布）。只修 Bug 用当前核心版本的 `-rc.N`：核心版本仍在候选期就在该版本线递增（当前为 `1.8.0-rc.N`），核心版本已发正式版才用下一个 patch 的 `-rc.N`。加入新功能时先看当前核心版本是否已发正式版：未发正式版就在同一核心版本下递增 `-rc.N`，已发正式版才开新的 MINOR；新 MINOR 通常从 `-rc.1` 起，但已推送过的 RC 序号不复用（`v1.7.0-rc.1` 曾误发撤回，`1.7.0` 线从 `-rc.2` 起，正式版为 `1.7.0`）。
- 发布操作和同尺寸版本号被 Git 忽略的坑见 [docs/attempts/release-and-git.md](docs/attempts/release-and-git.md)。
- 改发布流程、Firefox 签名或 AMO 凭据配置前，先读 [docs/attempts/firefox-signing.md](docs/attempts/firefox-signing.md)；RC 不签名，只有正式版提交 AMO，审核慢时用 `.github/workflows/sign-firefox.yml` 补签名。
- 更新检查读仓库 `main` 分支的 `version.json`；发布正式版前按 [docs/release-version-json.md](docs/release-version-json.md) 更新并推送 `main`，`release.yml` 会校验（RC 跳过）。
- 项目本身没有构建步骤；日常验证不需要 npm install，只有 `release.yml` 的 AMO 签名步骤会临时安装 `web-ext@8`。验证命令：`node --check common.js background.js content.js popup.js`、`node tests/run-tests.js`、`python scripts/package.py`。
- `scripts/package.py` 只用运行期文件白名单；`tests/`、`scripts/`、文档和 `dist/` 不进扩展包。
