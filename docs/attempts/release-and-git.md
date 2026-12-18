# 发布与 Git：同尺寸改动可能被索引忽略

> 状态：已定
> 最后核对：2026-12-17
> 影响文件：`manifest.json`、`version-name.txt`、`.github/workflows/release.yml`

## 一句话结论

发布版本号改完后，不要相信 `git status`；必须用 `git diff` 和 `git diff --cached` 确认清单、`version-name.txt` 和 `version.json` 都真的进入提交，再打 tag。

## 背景

- 发布由 tag 触发：[.github/workflows/release.yml:3-5](../../.github/workflows/release.yml#L3-L5) 只监听 `v*`；第 32-39 行要求 tag 去掉 `v` 后的版本基与 `manifest.json` 的 `version` 一致，只有 `-rc.N` 允许预发布；第 41-50 行要求正式版 `version.json` 与清单一致（RC 跳过）。
- 清单只有一份：仓库根 `manifest.json` 同时供 Chrome/Firefox 使用，`scripts/package.py` 打包时以它为源、按目标浏览器剔除对方专用字段；两个 zip 内的清单都叫 `manifest.json`。发布 tag 是公开契约，不能为了修清单再移动。

## 尝试过的方案

| # | 方案 | 结果 | 为什么不行 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | 把两个清单从 `1.2.1` 改成 `1.3.0`，直接看 `git status` / `git add` | 工作区看起来干净，`git add` 也没有把清单放进暂存区 | 两个版本号字节数相同，Git 索引的 racy stat 可能认为文件没变；`status` 不是内容校验 | `3478fbb` |
| 2 | 用 `git hash-object -w` + `git update-index --add --cacheinfo 100644 <hash> <path>` 强行写入索引 | 清单进入了提交，但绕过了正常 `add`，很容易只修一个文件 | 底层命令不会帮你发现另一个清单或后续同尺寸改动 | `3478fbb` 的发布提交 |
| 3 | 改 `tests/preview.html` 的版本号（同尺寸），以为 `git add` 会收进去 | 文件没有出现在待提交列表 | 同一个 racy stat 问题；`touch` 更新时间戳后再 add 才稳定 | `bba2b2e` |
| 4 | `version.json` 从 `1.4.1` 改成 `1.5.0`（同尺寸），提交时没注意 | `git status` 干净，发布提交只改了清单与界面；Release run 47491856836 在「正式版 version.json 必须与清单一致」步骤失败 | 同尺寸 + 同一秒 mtime，Git 仍认为文件没变；`git add -A` 也收不进去。补提交 `80bd28a` 并 `touch version.json` 后才进入索引 | `git show b81029c:version.json` 仍是 1.4.1 |

## 现行方案

- 版本规则见 [语义化版本](../versioning.md)；发布前改共用清单 `manifest.json` 的 `version`，并同步 `version-name.txt` 的完整版本（Chrome 包会注入 `version_name`，Firefox 包不包含该字段）；RC 形式为 `X.Y.Z-rc.N`，正式版为 `X.Y.Z`。
- 正常路径：先 `git diff -- manifest.json version-name.txt version.json`，确认 `manifest.json` 与 `version-name.txt` 都有版本行；再 `git add`，最后 `git diff --cached --stat -- manifest.json version-name.txt version.json`，这两个文件都必须出现；正式版还要确认 `version.json` 也在暂存区。正式版的 `version.json` 必须与清单同版本。
- RC 不签名，只有正式版提交 AMO listed；`release.yml` 对 `-rc.N` 跳过签名，所以 RC 不占版本号。1.10.0 起 AMO 从 unlisted 改为 listed：首次 1.10.0 已由维护者在 AMO 现有 add-on 上手动上传 `dist/oj-timer-1.10.0-firefox.zip` 并在上传窗口选 On this site（审核中）；之后正式版自动提交，脚本会跳过已存在版本与尚未公开上架的 add-on（状态写入 `build/signed/.amo-sign-status`），无 xpi 且状态以 `skipped:` 开头是预期。历史例外 `v1.4.0-rc.1` 曾签名并占掉 `1.4.0`，那次正式版改为 `1.4.1`。规则见 [Firefox 签名](firefox-signing.md) 与 [语义化版本](../versioning.md)。
- 如果 `git diff --cached` 为空：先 `touch` 清单 `manifest.json`、`version-name.txt` 和 `version.json` 再 `git add`；仍为空才检查文件大小、mtime，并用 `git hash-object` 验证内容 hash。不要在看不清暂存内容时提交发布。
- 提交前跑 `node tests/run-tests.js` 和 `python scripts/package.py`；推送 main 等 CI 通过后，再打 annotated tag。
- `release.yml` 会跑测试、打包、生成 `SHA256SUMS.txt`、`gh release create`；只有 `-rc.N` 会加 `--prerelease`。
- 标签不可移动：`v1.3.0` 固定在 `3478fbb`；`v1.3.1-rc.1` 到 `-rc.6` 分别固定在 `664dc67`、`5c631da`、`c5f27d0`、`3830007`、`456606b`、`cb53e15`。`v1.3.1` 正式版固定在 `05009c0`（`release/1.3.1` 分支）；之后依次是 `v1.3.2-rc.2`（`2e90fd4`）→ `v1.3.2`（`894bd3c`，无 xpi）→ `v1.3.3`（`d21bb0a`）→ `v1.4.0-rc.1`（`07546a5`）→ `v1.4.1`（`d3fa28d`）→ `v1.5.0-rc.1`（`cbdb7a5`）→ `v1.5.0`（`80bd28a`）→ `v1.5.1-rc.1`（`f8c05ac`）→ `v1.5.1-rc.2`（`4ab1caf`）→ `v1.5.1-rc.3`（`a600990`）→ `v1.5.1`（`f08a7be`）→ `v1.5.2-rc.1`（`6fbc9af`）→ `v1.5.2`（`a6629e9`）→ `v1.6.0-rc.1`（`9b1c746`）→ `v1.6.0-rc.2`（`86e65f4`）→ `v1.6.0-rc.3`（`e07b516`）→ `v1.6.0-rc.4`（`aab8ba9`）→ `v1.6.0`（`52e3b5e`，正式版，含已签名 xpi）→ `v1.6.1`（`4cf5c28`，正式版，含已签名 xpi；直接发正式版，无 RC）。`v1.7.0-rc.1`（`8c506cc`）是误把未发布的 `1.6.0` 新功能当成新 MINOR 发布，资产 0 下载，Release 与 tag 已撤回，改发 `v1.6.0-rc.2`（`86e65f4`）；之后 `v1.7.0-rc.2`（`2d4e9a8`，prerelease，无 xpi）、`v1.7.0-rc.3`（`8b183aa`，prerelease，无 xpi，修复键盘焦点下标签外轮廓）、`v1.7.0-rc.4`（`008e56e`，prerelease，无 xpi，暂停计时改为灰色并取消阴影）与 `v1.7.0-rc.5`（`36c93f2`，prerelease，无 xpi，同步 AC 后清理旧计时器、同步摘要常驻）已发布；`v1.7.0`（`0718ca5`，正式版，非 prerelease，含已签名 xpi）已发布；`v1.8.0-rc.1`（`1c4698c`，prerelease，无 xpi）与 `v1.8.0-rc.2`（`1dc5740`，prerelease，无 xpi）与 `v1.8.0`（`0c420bd`，正式版，非 prerelease，含已签名 xpi）与 `v1.9.0-rc.1`（`8a29de4`，prerelease，无 xpi）已发布；`v1.9.0-rc.2`（`2f02e44`，prerelease，无 xpi）与 `v1.9.0`（`180f0a7`，正式版，非 prerelease，含已签名 xpi）已发布；`v1.9.1`（`6846ecd`，正式版，非 prerelease，含已签名 xpi；按用户指定直接发正式版，没有 RC）已发布；`v1.10.0-rc.1`（`05ac466`，prerelease，无 xpi）已发布；`v1.10.0`（`38f1eb4`，正式版，非 prerelease，首次 listed 手动提交后 CI 自动提交按设计跳过，暂无 xpi，待审核通过后补）已发布；`v1.10.1-rc.1`（`ffb4469`，prerelease，无 xpi）已发布；`v1.10.1`（`03d6aee`，正式版，非 prerelease，AMO listed 自动提交因 add-on 尚未公开上架跳过，暂无 xpi，需在现有 add-on 手动上传 1.10.1，审核通过后补挂 xpi）已发布；`v1.11.0-rc.1`（`e749d73`，prerelease，无 xpi）已发布；当前 `main` 清单版本是 `1.11.0`（`version-name.txt` 是 `1.11.0-rc.2`，候选版待发布；`v1.11.0-rc.1` 已于 2026-12-17 发布；Chrome 包会注入 `version_name`，Firefox 包不包含 `version_name`），`version.json` 仍指向 `v1.10.1`。

## 验证

- `git diff --cached --check` 无空白错误；`git diff --cached --stat` 的文件数符合预期。
- `git show :manifest.json` 的 `version` 等于 tag 基版本；`git show :version-name.txt` 的完整版本等于 tag 去掉 `v` 后的版本（Chrome 包会注入 `version_name`，Firefox 包不包含该字段）。
- `node tests/run-tests.js` 全部通过；`python scripts/package.py` 生成两个 zip；Release workflow 成功。RC 发布后核对 Release 页面是 prerelease、三个资产（chrome zip、firefox zip、`SHA256SUMS.txt`）都存在即可，不必每次都下载 zip 复算哈希；正式版、或打包脚本/清单有改动时，再下载并 `sha256sum -c`、核对包内 manifest。`v1.8.0-rc.2` 除核对 Release 元数据与 `SHA256SUMS.txt` 外，还下载两个 zip 执行 `sha256sum -c`，并读取包内 `manifest.json` 确认 `1.8.0` / `1.8.0-rc.2`。`v1.8.0` 正式版下载了 chrome zip、firefox zip、已签名 xpi 与 `SHA256SUMS.txt`，`sha256sum -c` 全部通过；两个 zip 的 manifest 都是 `1.8.0` / `1.8.0`，xpi 的 manifest 也是 `1.8.0` / `1.8.0`，共 80 个条目并含 `META-INF/mozilla.rsa`。`v1.9.0` 正式版下载了 chrome zip、firefox zip、已签名 xpi 与 `SHA256SUMS.txt`，`sha256sum -c` 全部通过；两个 zip 的 manifest 都是 `1.9.0` / `1.9.0`，xpi 的 manifest 也是 `1.9.0` / `1.9.0`，共 80 个条目并含 `META-INF/mozilla.rsa`。`v1.9.1` 正式版下载了 chrome zip、firefox zip、已签名 xpi 与 `SHA256SUMS.txt`，`sha256sum -c` 全部通过；Chrome zip 的 manifest 是 `1.9.1` / `1.9.1`，Firefox zip 与 xpi 的 manifest 是 `1.9.1`（无 `version_name`），xpi 共 80 个条目并含 `META-INF/mozilla.rsa`。`v1.10.0-rc.1` 已下载 chrome zip、firefox zip 与 `SHA256SUMS.txt` 并 `sha256sum -c` 通过；Chrome zip 的 manifest 是 `1.10.0` / `1.10.0-rc.1`，Firefox zip 的 manifest 是 `1.10.0`（无 `version_name`），两个 zip 均 87 个条目；CI run 49980914525 与 Release run 49981054041 均成功。 本地 `v1.10.0` 构建：`node tests/run-tests.js` 538 pass；`python scripts/package.py` 生成 chrome zip（2,201,947 B，sha256 `109241af…`）与 firefox zip（2,202,103 B，sha256 `bdb115ca…`），两个 zip 均 87 个条目；Chrome zip 的 manifest 是 `1.10.0` / `1.10.0`，Firefox zip 的 manifest 是 `1.10.0`（无 `version_name`，三项 `data_collection_permissions`）；上述 `bdb115ca…` 即提交到 AMO 的 Firefox 包，本地重跑 `package.py` 会因 zip 条目时间戳不同而得到不同哈希、内容相同。`v1.10.0` 已发布：CI run 50019783698 与 Release run 50019962677（约 20 秒）均成功；下载 `oj-timer-1.10.0-chrome.zip`（2,201,947 B，sha256 `4b26820f…`）、`oj-timer-1.10.0-firefox.zip`（2,202,103 B，sha256 `9d59fdf9…`）与 `SHA256SUMS.txt`（187 B，sha256 `f0a94da0…`）并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.10.0` / `1.10.0`，Firefox zip 内 manifest 是 `1.10.0`（无 `version_name`，三项 `data_collection_permissions`），两个 zip 均 87 个条目；Release 为正式版（非 prerelease），AMO 签名步按 `skipped:version-exists` 跳过，只含 zip 与 `SHA256SUMS.txt`、无 xpi，待 1.10.0 listed 审核通过后用 `sign-firefox.yml` 补挂。`v1.10.1-rc.1` 已发布：CI run 50046138912 与 Release run 50046410509（约 20 秒）均成功；下载 `oj-timer-1.10.1-chrome.zip`（2,202,021 B，sha256 `f603400b…`）、`oj-timer-1.10.1-firefox.zip`（2,202,172 B，sha256 `17b6316a…`）与 `SHA256SUMS.txt`（187 B，sha256 `38602ec2…`）并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.10.1` / `1.10.1-rc.1`，Firefox zip 内 manifest 是 `1.10.1`（无 `version_name`），两个 zip 均 87 个条目；Release 为 prerelease，AMO 签名步跳过，只含 zip 与 `SHA256SUMS.txt`、无 xpi。`v1.10.1` 已发布：CI run 50053318109 与 Release run 50053495368（约 22 秒）均成功；下载 `oj-timer-1.10.1-chrome.zip`（2,202,013 B，sha256 `53e36e4c…`）、`oj-timer-1.10.1-firefox.zip`（2,202,168 B，sha256 `64b2b7d0…`）与 `SHA256SUMS.txt`（187 B，sha256 `03f5ed5c…`）并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.10.1` / `1.10.1`，Firefox zip 内 manifest 是 `1.10.1`（无 `version_name`），两个 zip 均 87 个条目；Release 为正式版（非 prerelease），AMO 签名步因 add-on 尚未公开上架（匿名查询 HTTP 401）跳过，只含 zip 与 `SHA256SUMS.txt`、无 xpi，需在现有 add-on 手动上传 1.10.1，审核通过后用 `sign-firefox.yml`（`submit=false`）补挂。`v1.11.0-rc.1` 已发布：CI run 50089173408 与 Release run 50089429183 均成功；下载 `oj-timer-1.11.0-chrome.zip`（2,214,228 B，sha256 `bce800b5…`）、`oj-timer-1.11.0-firefox.zip`（2,214,377 B，sha256 `8f75a391…`）与 `SHA256SUMS.txt`（187 B，sha256 `f00b80c4…`）并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.11.0` / `1.11.0-rc.1`，Firefox zip 内 manifest 是 `1.11.0`（无 `version_name`），两个 zip 均 90 个条目，均含 `_locales/en/messages.json` 与 `_locales/zh_CN/messages.json`（`default_locale=en`，名称与描述为 `__MSG_*`），脚本顺序含 `common-i18n.js`；Release 为 prerelease，AMO 签名步跳过，只含 zip 与 `SHA256SUMS.txt`、无 xpi。
- 默认关闭全部 OJ 后，商店平台截图必须给 preview 传 `only=codeforces,atcoder,luogu,leetcode,nowcoder,acwing`，否则截到的是空状态；`store/build_assets.py` 已固定该参数。
- 需要核对包内容时，Windows MSYS 没有 `unzip`，用 `python -c` + `zipfile` 读取 zip 内 manifest，不要只凭文件名判断版本。

## 下次不要

- [ ] 不要把 `git status` 干净当成版本号已经暂存。
- [ ] 不要只改或只提交 `manifest.json` / `version-name.txt` / `version.json` 中的一个。
- [ ] 不要在清单未确认进入提交时打 tag；tag 是公开的，不能移动。
- [ ] 不要把版本号提交和功能提交混在一起；发布提交只放清单。
- [ ] 不要在 CI 失败时删 tag 重打；先修 main，再按新版本重新发布。唯一例外是 Release 在创建前失败且已确认 `gh release view <tag>` 为 not found，此时可把 tag 移到修复提交；`v1.5.0` 首次发布就是这样处理的（tag `b81029c` → `80bd28a`），但不要把它当成常规流程。
- [ ] 不要漏掉 `version.json` 的同尺寸改动：正式版漏了它，Release 会在校验步骤直接失败。

## 相关

- 版本规则：[语义化版本](../versioning.md)
- 发布 workflow：[.github/workflows/release.yml](../../.github/workflows/release.yml)
- 版本历史：`v1.3.0`（`3478fbb`）、`v1.3.1-rc.4`（`3830007`）、`v1.3.1-rc.5`（`456606b`）、`v1.3.1-rc.6`（`cb53e15`）、`v1.3.1`（`05009c0`）、`v1.3.2-rc.2`（`2e90fd4`）、`v1.3.2`（`894bd3c`）、`v1.3.3`（`d21bb0a`）、`v1.4.0-rc.1`（`07546a5`）、`v1.4.1`（`d3fa28d`）、`v1.5.0-rc.1`（`cbdb7a5`）、`v1.5.0`（`80bd28a`）、`v1.5.1-rc.1`（`f8c05ac`）、`v1.5.1-rc.2`（`4ab1caf`）、`v1.5.1-rc.3`（`a600990`）、`v1.5.1`（`f08a7be`）、`v1.5.2-rc.1`（`6fbc9af`）、`v1.5.2`（`a6629e9`）、`v1.6.0-rc.1`（`9b1c746`）、`v1.6.0-rc.2`（`86e65f4`）、`v1.6.0-rc.3`（`e07b516`）、`v1.6.0-rc.4`（`aab8ba9`）、`v1.6.0`（`52e3b5e`）、`v1.6.1`（`4cf5c28`）、`v1.7.0-rc.2`（`2d4e9a8`）、`v1.7.0-rc.3`（`8b183aa`）、`v1.7.0-rc.4`（`008e56e`）、`v1.7.0-rc.5`（`36c93f2`）、`v1.7.0`（`0718ca5`，正式版，含已签名 xpi）、`v1.8.0-rc.1`（`1c4698c`，prerelease，无 xpi）、`v1.8.0-rc.2`（`1dc5740`，prerelease，无 xpi）、`v1.9.0-rc.1`（`8a29de4`，prerelease，无 xpi）、`v1.9.0-rc.2`（`2f02e44`，prerelease，无 xpi）、`v1.9.0`（`180f0a7`，正式版，含已签名 xpi）、`v1.9.1`（`6846ecd`，正式版，含已签名 xpi）、`v1.10.0-rc.1`（`05ac466`，prerelease，无 xpi）、`v1.10.0`（`38f1eb4`，正式版，首次 listed 手动提交后 CI 跳过，暂无 xpi）、`v1.10.1-rc.1`（`ffb4469`，prerelease，无 xpi）、`v1.10.1`（`03d6aee`，正式版，AMO 自动签名跳过，暂无 xpi）、`v1.11.0-rc.1`（`e749d73`，prerelease，无 xpi）；[最新 Release](https://github.com/qingzhixing/oj-timer/releases/latest)