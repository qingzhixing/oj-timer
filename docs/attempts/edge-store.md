# Edge 商店与自动提交

> 记录 Microsoft Edge Add-ons 的上架流程、Publish API v1.1 的实测行为，以及本仓库的防误触发开关。
> 最后核对：2026-12-21；代码基线：`manifest.json` 1.12.1。

## 现状

- Edge 扩展已在 Microsoft Partner Center 创建产品，1.12.1 已提交审核（状态 In review，预计 7 个工作日）。
- 产品标识：Store ID `0RDCKDDXQMK6`，CRX ID `ojpeplhicfonpfpmonacomedlehckbae`，Product ID `8cd27a59-5dd3-4f0b-a02e-265bafa9cef4`。
- 首次审核通过前**不要再提交新版本**：新提交会撤回当前提交，且同一版本号不能二次上传。
- Chrome / Edge 使用同一份 Chromium 包（`dist/oj-timer-<version>-chrome.zip`）。

## Publish API v1.1（实测）

- Endpoint 根：`https://api.addons.microsoftedge.microsoft.com`。
- 上传：`POST /v1.1.1/products/{productId}/submissions/draft/package`，头 `Authorization: ApiKey <key>`、`X-ClientID: <clientId>`、`Content-Type: application/zip`，body 为 zip 二进制。成功返回 **202**，`Location` 头指向操作资源。
- 查状态：`GET <Location>`，返回 `status` 为 `InProgress` / `Succeeded` / `Failed`。
- 发布：`POST /v1.1.1/products/{productId}/submissions/publish`，同样返回 202 + Location，需轮询到成功。
- **没有**新建产品、修改商店元数据（描述、截图、隐私声明）的接口；这些只能在 Partner Center 网页操作，API 仅用于「更新已有产品」。
- v1 已于 2024-12-31 停用。

### 排查时的两个现象

- 用 v1 路径请求返回 `410 Gone` + 「API version deprecated」：说明打到旧版接口。
- 用 v1.1 路径但服务端仍返回 `404 Resource not found`（连列产品的请求也 404，换假 Key 同样 404）：说明 `X-ClientID` 头没被识别，请求被当成匿名请求。根因通常是 Partner Center 的 Publish API 页面还没切到 v1.1 界面（页面上的 **Enable**），切之前生成的 key 仍绑定旧版；切换后需重新生成 key。

## 本仓库的自动化

- 脚本：`.github/scripts/edge-upload.mjs`，用法 `node .github/scripts/edge-upload.mjs <zip> [--publish] [--dry-run]`。
- 工作流：`.github/workflows/edge-upload.yml`，只有 `workflow_dispatch`（手动触发），默认 `dry_run=true`、只上传草稿不发布。
- **防误触发**：仓库变量 `EDGE_UPLOAD` 必须严格等于 `on`，否则脚本打印 `skipped:` 并以 0 退出；缺少凭据时同样跳过而不是失败。
- 需要配置的 Secrets：`EDGE_API_KEY`、`EDGE_CLIENT_ID`、`EDGE_PRODUCT_ID`（后两个 2026-12-21 已写入：Client ID `b53d288b-5608-4308-b57e-f5d87906d06d`、Product ID 见上文）。仓库变量 `EDGE_UPLOAD` 已建，值为 `off`。
- `release.yml` 目前**不**提交 Edge：首次审核未完成，自动提交只会撤回提审。等 1.12.1 上架后再决定是否把脚本接进正式版流水线。

## 验证到什么程度

- 工作流本身跑通过一次（手动触发、`dry_run=true`）：能读 Release、下载 Chrome 包、解包列表正常，最后一步按 `EDGE_UPLOAD=off` 打印 `skipped:` 并成功退出。
- `--dry-run` 只校验本地包与凭据是否存在，**不发任何请求**，所以它不能证明 key 有效；真正的凭据验证要等 1.12.1 上架后再做。

## 踩过的坑

- 测试里用 `spawnSync` 启动上传脚本、同时让假服务器跑在同一个 Node 进程里是行不通的：`spawnSync` 阻塞事件循环，假服务器收不到请求，子进程只能超时（表现是 `status: null` + `ETIMEDOUT`）。改用异步 `spawn` 收集输出即可。
- Windows 上脚本末尾直接 `process.exit()`，若还有 keep-alive 套接字在收尾，会触发 libuv 断言 `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)` 并以 0xC0000409 退出。改为请求带 `Connection: close` + 设置 `process.exitCode` 让事件循环自然排空。
- 假服务器的 `Location` 头可以给相对路径，脚本按请求 URL 解析；真实接口返回的是完整 URL，两种都支持。
