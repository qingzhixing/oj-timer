# Gist 跨设备同步

> 一句话结论：只做手动同步，用用户自己的 secret Gist 存一个 JSON；同步 AC 记录与进行中的计时器，不同步设置；计时器到另一台设备统一以暂停状态恢复，Token 单独存在本机。

## 为什么做

- 用户有两台设备，希望 AC 记录和正在做的题能合并；但不想引入开发者后端或账号系统。
- AC 历史上限从 500 提到 3000 后，单份备份已经不小，靠手动导出/导入在两台机器之间搬不现实。
- 计时器本身是运行态数据，跨设备同步会带来“哪台在计时”的冲突。方案是只同步 running/paused 的快照，导入时统一转成 paused，不在另一台设备自动继续。

## 被否方案

- **chrome.storage.sync**：配额小（总量约 100 KB），历史记录很快超限；而且同步由浏览器调度，无法做到“只在我点同步时联网”。
- **开发者后端 / WebDAV**：需要账号、鉴权、冲突处理和运维，超出这个扩展的维护范围。
- **自动后台同步**：用户明确要求纯手动；自动同步还会让“什么时候把数据写出本机”变得不可见，隐私说明更难写清楚。

## 现行方案

- 设置页“跨设备同步”：GitHub Token + Gist ID/链接，按钮“同步”“断开”。未连接时“断开”禁用；已连接且本机存有 Token 时，Token 输入框禁用并显示“已储存 Token 到本地”，换 Token 需先断开。
- 首次没有 Gist ID 时 POST https://api.github.com/gists，public: false 创建 secret gist；响应里的 id 保存到 sync.gistId。
- 已有 Gist 时先 GET，解析单文件 oj-timer-sync.json，与本地合并后再 PATCH。GET 404 直接报“Gist 不存在”，不静默新建；public: true 拒绝。
- payload 字段：app = "OJ Timer"、kind = "sync"、version = 1、appVersion、exportedAt、current、timers、history。不含 Token，也不含 settings/settingsUpdatedAt。JSON 以两空格缩进写入 Gist，便于人工查看。
- timers：最多 20 条 running/paused 快照，字段含 key/platform/pid/nativeId/contestId/index/title/url/status/elapsedMs/createdAt/updatedAt/pausedBy/attempts/manualAc。current 为当前计时器 key 或 null，仅当它在快照里。
- 计时器合并：保留本地全部计时器；远端新增项以 paused 导入（startedAt=null、tabId=null、pausedBy="sync"）；同 key 本地为 running/ac 时跳过；本地为 paused/idle 时，远端原始 updatedAt 更新才替换。远端 current 只在本地当前题没有 running/paused 计时器时接管。
- 历史合并：按 key + acAt 匹配；重复项取 updatedAt 较新者；结果按 acAt 倒序并截到 3000 条。损坏记录计入 historyInvalid，不阻断同步。
- 设置不再同步：payload 无 settings，导入/保存设置也不再写时间戳；两端设置各自独立。
- PATCH 失败返回 partial: true：本地已经完成合并，但提示“已合并本地，但上传失败”，不撤销本地结果。
- Token 存在 chrome.storage.local 的独立键 syncToken，不属于 settings，不写入备份，也不写入 Gist。界面用 password 输入框；断开时清除 Token 和 Gist 绑定。
- 请求带 Authorization: Bearer、X-GitHub-Api-Version: 2022-11-28 和 15 秒超时；非 2xx 把 HTTP 状态映射为 http-<status>，401 提示 Token 无效或权限不足。
- 两个 manifest 的 host_permissions 都加 https://api.github.com/*；不点“同步”不会发起任何 GitHub API 请求。

## 验证

- node tests/run-tests.js 覆盖：计时器快照与合并（新增转 paused、running/ac 不覆盖、paused 较新才替换、损坏记录）、current 接管、历史合并去重、创建 secret gist 且请求体不含 Token/settings、已有 Gist 先拉后合并、PATCH 失败保留本地、401、404 不新建、公开 Gist 拒绝、SYNC_STATUS 返回 hasToken、断开清除 Token。
- 当前全量测试 pass=358 fail=0。
- `v1.6.0-rc.2` 已发布（2026-12-05，prerelease，Release run 47514079887，CI run 47514074005）：在 `v1.6.0-rc.1` 的 Gist 同步上加入进行中的计时器、去掉设置同步、格式化 JSON。
- Gist 内容与文件大小受 GitHub 限制；3000 条记录接近上限，若 GitHub 返回 422，界面会显示错误，本地记录不会丢失。

## 下次不要

- 不要用 chrome.storage.sync 存 AC 历史；配额和同步时机都不合适。
- 不要在后台自动同步，也不要把 Token 写进 settings、备份 JSON 或 Gist 文件。
- 不要在指定 Gist 404 时自动新建；用户可能填错 ID，静默新建会掩盖错误。
- 不要接受公开 Gist；记录里可能有 OJ 用户名。
- 不要把远端计时器原样恢复成 running 或带上 tabId；跨设备自动继续计时会造成两端同时走表，统一转 paused 是刻意选择。
