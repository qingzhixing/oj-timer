# Edge 商店与自动提交

> 记录 Microsoft Edge Add-ons 的上架流程、Publish API v1.1 的实测行为，以及本仓库的防误触发开关。
> 最后核对：2027-01-02；代码基线：`manifest.json` 1.15.2。

## 现状

- Edge 扩展已在 Microsoft Partner Center 创建产品，`1.12.1-rc.2` 已于 2026-12-21 通过审核并公开上架（商店产品接口返回 `version: 1.12.1-rc.2`；`manifest.version` 是 `1.12.1`，商店显示的是 Chromium 包的 `version_name`）。
- 产品标识：Store ID `0RDCKDDXQMK6`，CRX ID `ojpeplhicfonpfpmonacomedlehckbae`，Product ID `8cd27a59-5dd3-4f0b-a02e-265bafa9cef4`。
- 审核已通过。之后新版本由工作流提交；同一版本号不能二次上传。`1.13.0` 的 Chrome 包已于 2026-12-22 上传并发布提交，替换了 `1.12.1` 的 `In draft` 草稿；`1.14.0` 的包已于 2026-12-23 上传并发布提交，替换了待审的 `1.13.0`。`1.15.0` 的包已于 2026-12-23 由 `release.yml` 自动上传为草稿，但发布时因 `1.14.0` 仍审核中返回 `InProgressSubmission`，当时停留在草稿；2026-12-27 查询公开商店产品接口确认线上版本为 `1.14.0`，同日用 `edge-upload.yml` 的 `publish_only` 提交发布 `1.15.0`；2027-01-01 查询确认线上版本为 `1.15.0`（已审核通过并公开）。`1.15.1` 已于 2027-01-01 由 `release.yml` 自动提交发布；同日查询公开商店产品接口确认线上版本已为 `1.15.1`（已审核通过并公开）。`1.15.2` 已于 2027-01-02 由 `release.yml` 自动提交发布；同日查询公开商店产品接口线上版本仍为 `1.15.1`（`1.15.2` 待审核）。
- 2026-12-23 起 `EDGE_UPLOAD` 为 `on`，`release.yml` 在正式版创建 GitHub Release 后自动提交 Edge（RC 跳过）。
- 2026-12-21 起仓库变量 `EDGE_UPLOAD` 已设为 `on` 并实测自动上传 `1.12.1`：上传返回 202，但 `Location` 指向未文档化的 `.../submissions/draft/{submissionId}`，脚本按文档轮询 `draft/package/operations/{opId}` 持续 404，未完成自动提交（详见下方「实测记录」）。
- Chrome / Edge 使用同一份 Chromium 包（`dist/oj-timer-<version>-chrome.zip`）。

## Publish API v1.1（实测）

- Endpoint 根：`https://api.addons.microsoftedge.microsoft.com`。
- **v1.1 不改路径**，仍是 `/v1/products/{productId}/...`；版本由凭据决定。v1 用 `Authorization: Bearer <TOKEN>`（先换取 access token），v1.1 直接用 `Authorization: ApiKey <key>` + `X-ClientID: <clientId>`。
- 上传草稿：`POST /v1/products/{productId}/submissions/draft/package`，另加 `Content-Type: application/zip`，body 为 zip 二进制。成功返回 **202**；文档说 `Location` 头指向 `.../submissions/draft/package/operations/{opId}`，但 2026-12-21 实测拿到的是 `.../submissions/draft/{submissionId}`（草稿提交资源，文档未列），对该地址 GET 一直是 404。
- 查上传状态：`GET .../submissions/draft/package/operations/{opId}`，返回 `status` 为 `InProgress` / `Succeeded` / `Failed`。
- 发布：`POST /v1/products/{productId}/submissions`，body 为 JSON，例如 `{"notes": "..."}`（给审核员的备注）。同样返回 202 + Location，指向 `.../submissions/operations/{opId}`。
- 查发布状态：`GET .../submissions/operations/{opId}`。
- **没有**新建产品、修改商店元数据（描述、截图、隐私声明）的接口；这些只能在 Partner Center 网页操作，API 仅用于「更新已有产品」。
- v1（Bearer + access token）已于 2024-12-31 停用；v1.1 需要在 Partner Center 的 Publish API 页面点 **Enable** 切到新界面，再 **Create API credentials** 生成 Client ID 与 API key。

### 排查记录（含一次误判）

- 第一次实测：`/v1/products/{id}/submissions/draft/package` 带 ApiKey + X-ClientID 返回 `410 Gone` + 「The API version you are currently using is deprecated」——路径是对的，是账号当时还绑在已停用的 v1 接口上。
- 随后误以为 v1.1 要在路径里写版本，改用 `/v1.1.1/...` 与 `/v1.1/...` 探测，全部 `404 Resource not found`（换假 Key 也 404）。这是路径写错造成的噪声，不是服务端的问题。
- 正确的判定顺序：路径始终保持 `/v1/...`；`401/403` 才是凭据错，`410` 是凭据仍绑旧版界面（回 Partner Center 点 Enable 后重新生成 key），`404` 在探测未知资源时属正常。
- 脚本因此内置只读探测：`--check` 请求 `GET .../submissions/draft/package/operations/00000000-0000-0000-0000-000000000000`，按上面的状态码区分三种情况，零写入、不改动草稿。

## 本仓库的自动化

- 脚本：`.github/scripts/edge-upload.mjs`，用法 `node .github/scripts/edge-upload.mjs <zip> [--publish] [--dry-run] | --publish-only | --check`；只验证凭据用 `--check`（不需要安装包，也不受 `EDGE_UPLOAD` 限制，因为它只读），发布已存在的草稿用 `--publish-only`（同版本号不能二次上传，所以不要在草稿已存在时重跑上传）。
- 工作流：`.github/workflows/edge-upload.yml`，只有 `workflow_dispatch`（手动触发），默认 `dry_run=true`、只上传草稿不发布；勾选 `check` 时只跑凭据探测，不下载、不上传；勾选 `publish_only` 时跳过下载与上传，直接发布已有草稿。正式版由 `release.yml` 在创建 GitHub Release 后自动执行 `edge-upload.mjs dist/oj-timer-*-chrome.zip --publish`，RC 跳过。
- **防误触发**：仓库变量 `EDGE_UPLOAD` 必须严格等于 `on`，否则脚本打印 `skipped:` 并以 0 退出；缺少凭据时同样跳过而不是失败。
- 需要配置的 Secrets：`EDGE_API_KEY`、`EDGE_CLIENT_ID`、`EDGE_PRODUCT_ID`（后两个 2026-12-21 已写入：Client ID `b53d288b-5608-4308-b57e-f5d87906d06d`、Product ID 见上文）。仓库变量 `EDGE_UPLOAD` 已建，2026-12-21T13:42:36Z 起为 `on`，2026-12-22 曾恢复 `off`，2026-12-23 起重新为 `on`。
- `release.yml` 仅在正式版（tag 不含 `-rc.`）且 `EDGE_UPLOAD == on` 时自动调用 `.github/scripts/edge-upload.mjs dist/oj-timer-*-chrome.zip --publish`；缺 Secrets 时脚本打印 `skipped:` 并成功退出。发布操作遇到 `InProgressSubmission`（上一提交仍在审核）时，脚本打印提示并以 0 退出，草稿保留，Release 不会被标红；不要重跑整个 Release，待当前审核结束后用 `workflow_dispatch` 的 `publish_only` 补发。上传草稿不保证能替换待审提交，且同版本号不能二次上传，因此手动触发保留用于补传旧版本、发布已有草稿（`publish_only`）与只读 `check`。

## 验证到什么程度

- 工作流本身跑通过一次（手动触发、`dry_run=true`）：能读 Release、下载 Chrome 包、解包列表正常，最后一步按 `EDGE_UPLOAD=off` 打印 `skipped:` 并成功退出。
- `--dry-run` 只校验本地包与凭据是否存在，**不发任何请求**，所以它不能证明 key 有效；证明 key 有效用 `--check`（读接口，看返回 404 还是 401/410），不需要上传。
- 2026-12-21 凭据实测：在 Partner Center 重新生成凭据后跑工作流（`check=true`，run 50795601828），脚本打印「凭据可用：只读探测返回 HTTP 404，未改动草稿」——认证已通过（401/410 才会失败），路径与凭据版本都正确。
- 上传草稿不保证能替换待审提交（1.15.0 实测上传成功但发布被 `InProgressSubmission` 拒绝），且同版本号不能二次上传，所以只在没有待审提交时试跑。

## 实测记录（2026-12-21，`1.12.1`）

- run 50814654906（tag `v1.12.1`，`publish=true`）：upload 之后直接按文档轮询 operation，脚本未校验状态码就退出，报 `查询操作状态失败：HTTP 404 Resource not found`。随后修脚本：相对 Location 缺 `/v1` 时补齐、轮询遇 404 继续等到超时、打印上传返回码与操作地址（提交 `167a46a`）。
- run 50815254781（重跑）：`POST .../submissions/draft/package` 返回 **202**，`Location: https://api.addons.microsoftedge.microsoft.com/v1/products/{productId}/submissions/draft/1bcdedd2-8f11-4317-b09a-c3ba8f993217`；对该地址 GET 连续 404，约 15 分钟后按 `EDGE_TIMEOUT_MS` 失败。productId 在 GitHub 日志里被掩码成 `***`。
- 公开文档只有 4 个端点（upload、upload 状态、publish、publish 状态），没有「查询草稿提交」的接口；microsoft/MicrosoftEdge-Extensions discussion #139 的同症状根因是查询 URL 漏了 `/v1`，我们已补，但真实 Location 形状与文档不一致，所以仍 404。
- **真正的根因（2026-12-21 晚）：202 的 `Location` 里只有一个裸 `operationID`**，既不是完整 URL，也不是形如 `.../operations/{id}` 的地址。文档只说它「contains the operationID」，没写形状。脚本原来用 `new URL(location, requestUrl)` 解析，裸 ID 被当成相对路径，拼出 `/v1/products/{productId}/{operationId}` 这种不存在的地址，于是上传和发布的状态查询**都**一直 404。
- 正确的状态地址要自己按端点拼：上传 `GET /v1/products/{pid}/submissions/draft/package/operations/{opId}`，发布 `GET /v1/products/{pid}/submissions/operations/{opId}`。
- 所以「上传成功」的结论是对的（Partner Center 确实出现 `In draft` 的 `1.12.1` 草稿），但当时对 404 的解释错了：不是接口不存在，是我们查错了地址；当时以为「版本比较没问题」也被后面的实测推翻（见下）。
- run 50820041325（`--publish-only`，tag `v1.12.1`）：`POST /submissions` 返回 202，但轮询的是错误地址，5 分钟后人工取消；随后复查 Partner Center **仍是 `In draft`**，说明那次发布没有被真正发起（或操作失败而我们看不到）。
- 脚本据此修正：`operationUrl(location, requestUrl, operationBase)` 在 Location 没有路径分隔符时改用 `operationBase + id`，上传传 `.../submissions/draft/package/operations/`、发布传 `.../submissions/operations/`（提交 `691692c`）；测试用假服务器记录 GET 路径，断言轮询打到这两个文档地址。之前加的 `--publish-only`、`EDGE_UNRESOLVED_GRACE_MS` 兜底（提交 `55a52c1`/`7a63195`）保留，用于真正的异常形状。
- run 50827451780（`--publish-only`，修正后的脚本）：终于拿到真实结论——操作状态接口可用，发布操作**失败**：`操作失败：Extension can't be published as there are submission validation failures. Fix these errors and try again later.`
- run 50827706187（同上，额外打印原始响应体）给出准确原因：`"status":"Failed"`、`"errorCode":"SubmissionValidationError"`、`"errors":[{"message":"The Zip version number needs to be higher than previous version: 1.12.1"}]`。即 Edge 用**清单 `version`** 与「上一个已发布版本」比较，要求严格递增；`1.12.1-rc.2` 的包核心版本就是 `1.12.1`，所以商店记录的线上版本是 `1.12.1`，正式版 `1.12.1` 无法再发布（必须 `> 1.12.1`）。
- **版本规则（务必遵守）：** 不要把 RC 包上传到 Edge。Edge 记录的版本是清单 `version`（`version_name` 只用于展示，且会被忽略），RC 与正式版共用核心版本时，先传的 RC 会把该核心版本永久占掉，之后同核心版本的正式版必然被 `SubmissionValidationError` 拒绝。需要更新 Edge 时，用第一个清单版本更高的正式版提交；若必须先传预发布，只能用 `CI` 之外的临时清单版本，且不再回头发同核心版本。
- 现状（2026-12-21 22:57 +08:00）：`1.12.1` 草稿曾停在 Partner Center 的 `In draft`，无法发布；Edge 线上维持 rc.2 的内容（商店显示 `1.12.1-rc.2`）。
- 2026-12-22 修好版本规则后：用 `v1.13.0` 的 Chrome 包跑 `edge-upload.yml`（`publish=true`、`dry_run=false`，run 50945684173）成功——`POST .../submissions/draft/package` 返回 202（这次 `Location` 是文档形状 `.../draft/package/operations/{opId}`），13 秒后上传完成，`POST /submissions` 返回 202，01:33:59Z 打印「已提交 Edge 商店发布」并成功退出。`1.13.0` 现等待审核；`1.12.1` 草稿被替换，无需再手动删除。
- 2026-12-22 之后 `EDGE_UPLOAD` 曾恢复为 `off`；2026-12-23 重新设为 `on` 并接入 `release.yml` 正式版自动提交。
- 2026-12-23 上传 `v1.14.0`（手动触发 `edge-upload.yml`，`publish=true`、`dry_run=false`，run 51360503833）：上传返回 HTTP 202，约 31 秒后完成（2,245,922 字节），随后 `POST /submissions` 提交成功并打印「已提交 Edge 商店发布」。`1.14.0` 替换了 `1.13.0` 的待审提交，等待审核；`release.yml` 的自动步骤等待下一次正式版 tag 实际触发。
- 2026-12-23 正式版 `v1.15.0` 由 `release.yml` 自动提交（Release run 51368244362）：上传 `oj-timer-1.15.0-chrome.zip` 返回 202，约 30 秒后上传完成（2,247,733 字节），随后 `POST /submissions` 失败：`InProgressSubmission`（`Can't publish extension as your extension submission is in progress. Please try again later.`），因 `1.14.0` 仍在审核；`1.15.0` 停在草稿，待 `1.14.0` 审核结束后用 `publish_only` 补发。该 Release run 仅因这一步（当时脚本尚未软处理该错误）失败，GitHub Release、AMO 签名与资产均正常。
- 2026-12-27 查询公开商店产品接口 `https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/ojpeplhicfonpfpmonacomedlehckbae`（从 GitHub Actions runner 访问；本机直连被重置）：返回 `HTTP 200`、`version: 1.14.0`、`storeProductId: 0RDCKDDXQMK6`，说明 `1.14.0` 已审核通过并公开；`1.15.0` 草稿已于同日用 `publish_only` 提交发布（[GitHub Actions run 52077649702](https://github.com/qingzhixing/oj-timer/actions/runs/52077649702) 成功：跳过上传，直接提交已有草稿发布 → 已提交 Edge 商店发布）；2027-01-01 查询公开商店产品接口确认线上版本为 `1.15.0`（已审核通过并公开）。
- 2027-01-01 正式版 `v1.15.1` 由 `release.yml` 自动提交（Release run 53082787192）：03:36:55Z 上传 `oj-timer-1.15.1-chrome.zip` 返回 202（2,248,241 字节），03:37:11Z 上传完成，03:37:42Z `POST /submissions` 成功并打印「已提交 Edge 商店发布」（上一提交 `1.15.0` 已审核结束，无 `InProgressSubmission`）；同日查询公开商店产品接口确认线上版本为 `1.15.0`，稍后再次查询确认线上版本已为 `1.15.1`（已审核通过并公开）。
- 2027-01-02 正式版 `v1.15.2` 由 `release.yml` 自动提交（Release run 53226857445）：01:06:56Z 上传 `oj-timer-1.15.2-chrome.zip` 返回 202（2,249,987 字节），01:07:26Z 上传完成，01:07:42Z `POST /submissions` 成功并打印「已提交 Edge 商店发布」；同日查询公开商店产品接口线上版本仍为 `1.15.1`（`1.15.2` 待审核）。

## 踩过的坑

- 测试里用 `spawnSync` 启动上传脚本、同时让假服务器跑在同一个 Node 进程里是行不通的：`spawnSync` 阻塞事件循环，假服务器收不到请求，子进程只能超时（表现是 `status: null` + `ETIMEDOUT`）。改用异步 `spawn` 收集输出即可。
- Windows 上脚本末尾直接 `process.exit()`，若还有 keep-alive 套接字在收尾，会触发 libuv 断言 `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)` 并以 0xC0000409 退出。改为请求带 `Connection: close` + 设置 `process.exitCode` 让事件循环自然排空。
- 假服务器的 `Location` 头可以给相对路径，脚本按请求 URL 解析；真实接口返回的是完整 URL，两种都支持。
- Edge 对「上一提交仍在审核」的发布请求返回 `InProgressSubmission`；上传草稿可能成功但发布被拒，不是脚本或包的问题。脚本已按已知情况以 0 退出并保留草稿；等上一版本审核结束后用 `publish_only` 补发，不要反复上传（同版本号不能二次上传）。
