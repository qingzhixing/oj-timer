# 发布前边界界面截图

每次发布前（候选版与正式版都建议）生成并校验边界情况下的界面表现，避免只靠人工构造数据。脚本用 `tests/preview.html` 的边界夹具在无头 Chrome/Edge 中运行 DOM 断言，同时导出 PNG 截图、`report.json` 与可浏览的 `index.html`。

## 运行

需要 Node.js 22+、Python 3.12+ 与本机已安装的 Chrome 或 Edge，不需要额外安装依赖：

```bash
python scripts/edge_previews.py
```

默认输出到 `dist/edge-previews/`（已被 Git 忽略，不参与扩展打包，也不要提交）。脚本退出码为 0 表示所有场景通过；失败时仍会生成其余场景，并在报告里保留错误。

常用参数：

- `--browser <path>`：指定浏览器；也可用环境变量 `OJ_PREVIEW_BROWSER`。
- `--out <dir>`：输出目录，默认 `dist/edge-previews`。
- `--only <name>`：只运行指定截图场景，可重复传入；未知名称会报错退出。
- `--window-size 400x760`、`--budget 5000`、`--timeout 90`：窗口尺寸、Chrome 虚拟时间预算（毫秒）与单场景超时（秒）。

脚本从 `version-name.txt` 读取完整版本号传入 `?version=`，通过临时本地 HTTP 服务访问 `tests/preview.html?edge=<场景>&edgetest=1&doc=1`。`doc=1` 让预览页左对齐，默认 400px 宽窗口能完整显示弹窗。每个场景的 DOM 标题必须是 `EDGE_UI_PASS ...`，否则记为失败。

## 手动预览

`tests/preview.html` 与 `tests/preview-pill.html` 需要用 `fetch` 读取同目录的 `popup.html`、`popup.css` 和运行期脚本；浏览器会阻止 `file://` 页面这样做（页面会显示改用本地 HTTP 的提示）。在仓库根目录运行：

```bash
python scripts/preview_server.py
```

脚本会启动本地 HTTP 服务并自动打开 `http://127.0.0.1:8000/tests/preview.html`，同时打印胶囊预览 `http://127.0.0.1:8000/tests/preview-pill.html`。端口被占用时用 `--port 9000` 指定其他端口；`--no-open` 只启动服务、不打开浏览器。也可以运行 `python -m http.server 8000` 后手动访问同一地址。截图脚本已自带临时 HTTP 服务，不会受到这个限制影响。

## 场景

当前共 18 个截图场景，覆盖超过 3000 条 AC 记录时的容量/同步提示、Gist 预算与存储配额、记录明细与统计、单平台统计、同步失败/未连接/缺 Token，以及英文文案。

| 截图名 | 覆盖 |
| --- | --- |
| `gist-2401-sync` | Gist 2401 条：接近 3000 条同步上限，不触发容量警告 |
| `gist-3005-capacity` | Gist 3005 条：超过同步与备份上限的警告与归档旧记录入口 |
| `gist-3005-sync` | Gist 3005 条：只同步最近 3000 条的提示 |
| `gist-3005-full-quota` | 存储配额已满与 3000 条容量警告叠加 |
| `gist-3005-full-sync` | Gist 体积预算耗尽与 3005 条同步限制提示 |
| `gist-budget-warn-sync` | Gist 2600 条：接近上限与云端 Gist 八成体积预算警告 |
| `repo-3005-capacity` | 仓库 3005 条：使用备份措辞的容量警告（不写同步上限） |
| `repo-3005-full` | 仓库 3005 条：存储配额已满与备份容量警告叠加，Gist 预算提示隐藏 |
| `repo-3005-sync` | 仓库同步：不显示 3000 条同步限制，保留仓库说明 |
| `records-detail-3005` | 记录页明细：3005 条时只渲染最近 40 条，页头显示总条数 |
| `records-stats-3005` | 记录页统计：3005 条记录下的图表与平台分布（全部平台） |
| `records-stats-platform-3005` | 记录页统计：3005 条记录下选中 Codeforces 后的单平台统计与最近 AC |
| `gist-error-3005` | Gist 3005 条：同步失败状态与下次同步提示 |
| `gist-no-token` | Gist 已绑定但本机缺少 Token：重新输入提示与自动同步提示 |
| `gist-unconnected` | Gist 未绑定：自动同步提示为连接 Gist 后生效 |
| `repo-unconnected` | 仓库未绑定：自动同步提示为连接 GitHub 仓库后生效 |
| `gist-3005-capacity-en` | 英文界面：3005 条容量警告与归档按钮 |
| `gist-3005-sync-en` | 英文界面：3005 条同步限制提示换行 |

## 增加或调整场景

1. 在 `tests/preview.html` 的 `EDGE_SCENARIOS` 里定义夹具，并在 `runEdgeUiTest` 中补充对应的 DOM 断言（可见性、文案、只读/禁用状态、横向溢出等）。
2. 在 `scripts/edge_previews.py` 的 `SCENARIOS` 里加入截图名、夹具名、查询参数与描述。
3. 如果改动涉及容量、配额、同步状态或统计分支，同步更新 `tests/run-tests.js` 中「边界界面预览」的静态约定，并运行 `node tests/run-tests.js`；它会校验脚本场景与预览夹具一一对应。
4. 更新本文件的场景表，并重新生成截图，检查截图里是否有裁切、遮挡或非预期滚动位置。DOM 断言不能替代目视检查。

## 边界与限制

- 这些夹具是合成数据，不访问真实 GitHub；GitHub 仓库的真实 API 验收仍需按 `docs/attempts/repo-sync.md` 用专用测试仓库单独执行。
- 默认窗口只有 400×760，弹窗内容超出视口的部分需要滚动查看；截图前通过 `scrollid` 把目标区域对齐到可视范围。商店素材与 README 展示图仍由 `store/build_assets.py` 生成，本脚本不替代它们。
- 截图内的版本号来自 `version-name.txt`，因此发布前应先生成版本号再运行；截图与预览页数据不参与打包。
- 该脚本不覆盖公开仓库/公开 Gist 的真实 API 授权行为，也不覆盖每个网络错误码；这些由 `tests/run-tests.js` 的模拟测试与真实验收脚本负责。
