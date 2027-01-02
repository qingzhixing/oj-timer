# 贡献指南

感谢你愿意改进 OJ Timer。项目很小、没有构建步骤，改动的重点是**保持行为稳定**与**同步文档和测试**。开始前请先读根目录 [AGENTS.md](AGENTS.md)、[docs/architecture.md](docs/architecture.md) 与 [docs/platforms.md](docs/platforms.md)。

## 提 Issue 之前

- 先搜索现有 issue，避免重复。
- Bug 请使用 [Bug 报告模板](.github/ISSUE_TEMPLATE/bug.yml)，尽量附上浏览器与扩展版本、题目 URL、复现步骤、期望结果和实际结果。
- 新功能请使用 [功能建议模板](.github/ISSUE_TEMPLATE/feature.yml)；改动运行期代码前请先开 issue 对齐范围。
- 设置页「反馈与诊断」可以导出不含账号、Token、Gist、题目或链接的诊断文件，适合附在 issue 里；不要公开分享浏览器 Cookie、密码、API Key 或完整同步数据。

## 开发环境

需要 Node.js 22+ 与 Python 3.12+。项目没有 `npm install`、打包器或构建步骤。

加载扩展：

- Chrome / Edge：打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启开发者模式，选择「加载已解压的扩展程序」，指向仓库根目录。
- Firefox：打开 `about:debugging#/runtime/this-firefox`，临时加载仓库根目录的 `manifest.json`；发布用的 Firefox 包由 `python scripts/package.py` 生成。
- 改完代码后在扩展管理页重新加载，再刷新题目页。

界面预览与回归测试页在 `tests/preview.html` 与 `tests/preview-pill.html`，参数（包括 `?lang=en`）写在各文件开头。页面通过 `fetch` 读取同目录文件，不能直接以 `file://` 打开；在仓库根目录运行 `python scripts/preview_server.py` 会自动启动本地 HTTP 服务并打开预览页（详见 [docs/edge-previews.md](docs/edge-previews.md)）。直接打开时会显示改用本地服务的提示。

发布前（或改动同步上限、存储配额、记录/统计边界状态时）运行 `python scripts/edge_previews.py`，用本机无头 Chrome/Edge 生成并校验边界界面截图；输出在 `dist/edge-previews/`，不提交，说明见 [docs/edge-previews.md](docs/edge-previews.md)。

## 验证

提交前在仓库根目录运行：

```bash
for f in common*.js polling.js background*.js content*.js popup*.js; do node --check "$f" || exit 1; done
node tests/run-tests.js
python scripts/package.py
git diff --cached --check
```

测试通过时输出类似 `pass=754 fail=0`；失败时先修复再继续，不要只改断言掩盖行为回归。只改文档时也请运行 `node tests/run-tests.js`，它会检查 README 的版本面、i18n 资源和文档链接等约定。

发布前（见 [版本管理规范](docs/versioning.md) 的发布检查清单）再运行：

```bash
python scripts/edge_previews.py
```

它需要本机 Chrome/Edge，会校验边界界面并生成截图到 `dist/edge-previews/`；失败时退出码非零，不要把未通过项当成通过。

## 代码约定

- 不引入构建步骤、打包器或 ES module；运行期脚本按 [架构文档](docs/architecture.md) 的顺序加载。新增或移动脚本时同步入口和脚本加载测试。
- 拆分改动只移动函数与引用方式，不顺手改逻辑。
- 用户可见文案统一走 `common-i18n.js` 的 `OJ.i18n.t/tp`；新增中文文案必须补英文词典，并同步 `store/listing-en.md` 与 `README.en.md`（如涉及功能描述）。
- 平台与别名改动按 [平台支持清单](docs/platforms.md) 和 [AGENTS.md](AGENTS.md) 的清单同步 `PLATFORMS`、设置、解析、轮询、图标、权限、商店文案、隐私说明、打包白名单与测试。
- 界面改动遵循 [AGENTS.md](AGENTS.md) 中的焦点、hover、按钮语义色、胶囊气泡等约定；涉及界面样式时同步 `tests/preview*.html` 与 `tests/run-tests.js` 的界面测试。
- 新增或调整别名、同步、存储结构时注意向后兼容：旧 key 与旧记录要能被迁移或兜底，不要静默丢失用户的计时与 AC 记录。

## 提交与 Pull Request

- 一个 PR 聚焦一件事；提交信息沿用仓库风格：`feat(alias): 摘要`、`fix(edge): 摘要`、`docs: 摘要`（使用英文类型前缀，说明用中文，不加 emoji）。
- 行为改动带对应测试，文档与代码在同一提交或相邻提交中更新。
- 不要提交 `dist/`、临时文件、密钥、Token、Cookie 或生成物；不要在普通功能 PR 里改 `manifest.json`、`version-name.txt`、`version.json` 或 `docs/status.md` 的版本—这些由维护者按 [版本管理规范](docs/versioning.md) 在发布时统一更新。
- 发布、标签与商店提交流程只有维护者执行；详见 [docs/versioning.md](docs/versioning.md) 与 [docs/attempts/README.md](docs/attempts/README.md)。

## 许可证

提交贡献即表示同意以本项目的 [MIT License](LICENSE) 授权发布。