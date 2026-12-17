# 架构与脚本加载约定

OJ Timer 是纯静态浏览器扩展，**没有构建步骤**。所有 JS 都是经典脚本（非 ES module），按固定顺序加载；新增、重命名或移动运行期脚本时，必须同步所有入口，并让下面「加载顺序检查」保持通过。

## 文件结构

### 公共脚本（`common.js` → `common-*.js`，字母序）
- [common.js](../common.js)：`OJ` 基础对象、`ext`、默认设置与平台表、题目解析、计时与统计核心、消息类型、同步草稿读写。
- `common-backup.js`：备份导入导出、Gist 同步合并等纯函数，追加到 `OJ`。
- `common-icons.js`：像素图标与 gem SVG，挂到 `OJ.Icons`。
- `common-timer.js`：计时动作规格、解析与计时模型辅助，挂到 `OJ.Timer` 等。

### 弹窗（`popup.html` 中的 `<script src>`）
- 顺序：`common.js` → `common-*.js`（字母序）→ `popup.js` → `popup-*.js`（字母序）。
- [popup.js](../popup.js)：核心状态、当前/记录视图、设置页、标签切换、事件绑定与启动；创建 `window.OJP` 供后续脚本使用。
- `popup-time-editor.js`、`popup-stats.js`、`popup-sync.js`、`popup-backup.js`：分别承载时间编辑器、统计、同步、备份与更新模块，挂到 `OJP`。

### 后台（Chrome service worker / Firefox background）
- 仓库根 `manifest.json` 是 Chrome/Firefox 共用清单：同时声明 `background.service_worker: "background.js"`（Chrome 使用）与 `background.scripts`（Firefox 使用），并保留 Firefox 的 `browser_specific_settings`。`scripts/package.py` 打包时以它为源按目标浏览器剔除对方专用字段：Chrome 包移除 `background.scripts` 与 `browser_specific_settings` 并写入 `version-name.txt` 的完整 `version_name`，Firefox 包移除 `background.service_worker`、`version_name` 与 `minimum_chrome_version`；zip 内清单都叫 `manifest.json`。
- Chrome 由 `background.js` 作为 service worker；它顶部在 `OJ` 未定义时用 `importScripts(...)` 加载其余后台依赖。
- Firefox 读取 `background.scripts`，按顺序列出全部后台脚本；根清单不含 `version_name`，该清单也可直接在 about:debugging 作为临时附加组件加载，不会有该字段警告。
- 顺序：`common.js` → `common-*.js` → `polling.js` → `background-*.js`（字母序）→ `background.js`（最后）。
- 后台文件共享顶层全局作用域（`ext`、`withStore`、`handleMessage` 等）；`background.js` 只负责引导与注册消息/事件监听，必须最后加载。

### 内容脚本（`manifest.json` 的 `content_scripts[].js`）
- 顺序：`common.js` → `common-*.js`（字母序）→ `content-ui.js` → `content.js`。
- `content-ui.js` 把胶囊的 `CSS` 与 `HTML` 模板挂到 `OJ.ContentUI`；`content.js` 只保留页面识别与交互行为。

## 脚本加载入口（改动必须全部同步）

| 位置 | 作用 |
| --- | --- |
| `manifest.json` → `background.scripts`、`background.service_worker`、`content_scripts[].js` | 共用清单是唯一清单源：Firefox 后台与全部内容脚本顺序、Chrome 后台入口；`scripts/package.py` 按目标浏览器剔除专用字段后写入 zip，Firefox 可直接临时加载根清单 |
| `background.js` 顶部 `importScripts(...)` | Chrome 后台在 `background.js` 之前加载的依赖 |
| `popup.html` 底部 `<script src>` | 弹窗脚本顺序 |
| `scripts/package.py` → `COMMON_FILES` | 打包白名单，新增运行期文件必须加入 |
| `tests/run-tests.js` | 逻辑自测通过仓库根共用清单加载后台脚本；静态检查按脚本列表读取源码 |
| `tests/preview.html`、`tests/preview-pill.html` | 本地预览按清单/HTML 顺序内联或加载脚本 |

## 加载顺序检查

`tests/run-tests.js` 的「脚本加载约定」会读取上述清单与文件，检查：
- 清单、`popup.html` 引用的所有脚本都存在且在 `COMMON_FILES` 中；
- `background.js` 的 `importScripts` 列表等于共用清单 `background.scripts` 去掉末尾 `background.js`；
- `common.js` 永远排第一，`common-*.js` 紧随其后；
- `popup.js` 之后才加载 `popup-*.js`；
- `content.js` 排最后，若存在 `content-ui.js` 则紧邻其前；
- `background.js` 排在共用清单后台脚本最后。

## 约束

- 不引入打包器或 ES module；脚本都通过上面的入口按顺序加载。
- 拆分改动保持原有行为：移动函数时只改作用域与引用方式，不顺手改逻辑。
- 运行期脚本的改动完成后再修改版本号并按 [versioning.md](versioning.md) 发布。
