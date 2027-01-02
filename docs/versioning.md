# 语义化版本管理

> 状态：已定
> 最后核对：2027-01-02
> 依据：[语义化版本 2.0.0（中文版）](https://semver.org/lang/zh-CN/)
> 交接入口：下一个对话在改版本号、打标签或发布前，先读本文和 [发布与 Git](attempts/release-and-git.md)。

## 一句话规则

公开契约不兼容就升 MAJOR，兼容地新增功能就升 MINOR，兼容地修 Bug 就升 PATCH；预发布用 `-rc.N`，正式版去掉后缀；标签只增不改。

## 1. 标准本身

SemVer 的版本格式是：

```
MAJOR.MINOR.PATCH[-预发布标识][+构建元数据]
```

例如 `1.3.2`、`1.3.2-rc.1`、`1.4.0-rc.2`。核心三个数字必须是非负整数，不能有前导零；比较时按数值比较，不按字符串比较，所以 `1.9.1 < 1.10.0 < 1.11.0`。

### 1.1 三个数字分别管什么

| 变化 | 版本动作 | 说明 |
| --- | --- | --- |
| 不兼容的公开契约变化 | MAJOR + 1，MINOR 和 PATCH 归零 | 老用户/老数据无法按原方式继续使用 |
| 兼容地新增功能，或弃用公开契约 | MINOR + 1，PATCH 归零 | 旧用法仍然有效 |
| 兼容地修复错误 | PATCH + 1 | 只改实现，不改变公开契约 |

已经发布的版本内容不能再改。发现发布内容有错，也只能发一个新版本，不能移动旧标签。

`0.y.z` 表示初始开发阶段；`1.0.0` 用来定义公开 API。本项目已经处于 `1.x`，不再适用 `0.y.z` 的宽松规则。

### 1.2 预发布

预发布标识写在连字符后，用点分隔，例如 `1.3.2-rc.1`。标识只能使用 ASCII 字母、数字和连字符，不能有空白；纯数字标识不能有前导零，所以 `rc.01` 不合法，`rc.1` 合法。

预发布版本优先级低于对应的正式版：

```
1.3.2-rc.1 < 1.3.2-rc.2 < 1.3.2
```

数字标识按数值比较，所以 `rc.9 < rc.10`。标准给出的完整示例：

```
1.0.0-alpha < 1.0.0-alpha.1 < 1.0.0-alpha.beta
< 1.0.0-beta < 1.0.0-beta.2 < 1.0.0-beta.11
< 1.0.0-rc.1 < 1.0.0
```

### 1.3 构建元数据

构建元数据写在加号后，例如 `1.3.2+20261205`。它只用于构建信息，不参与优先级比较；只有构建元数据不同的两个版本优先级相同。本项目发布标签不使用构建元数据。

### 1.4 关于 v 前缀

`v1.3.2` 不是 SemVer 版本号本身，`v` 是 Git 标签的书写习惯。本项目的标签统一用 `v` + 完整版本号，清单和界面里的版本号不带 `v`（界面展示时由代码加 `v`）。

## 2. 本项目的公开契约

SemVer 要求先定义“公开 API”。对本扩展来说，公开契约是用户能感知、能依赖、跨版本必须保持兼容的东西：

1. **用户可见行为**：支持的 OJ 平台、题目识别、计时状态与动作（开始/暂停/继续/重置/完成/重做/清空）、AC 记录、通知、自动暂停、设置项及其含义。
2. **本地数据契约**：`chrome.storage.local` / `browser.storage.local` 中的键（`timers`、`history`、`settings`、`ui`）及字段含义。升级时必须能读旧数据；改名或删除字段必须带迁移。
3. **备份 JSON 契约**：导出文件的 `app`、`kind`、`version`、`timers`、`history`、`settings` 等字段，以及导入时对旧格式的兼容。备份里的 `version` 是**数据格式版本**，和产品 SemVer 是两套版本，不要混用。
4. **安装与权限契约**：支持的浏览器和最低版本、声明的权限、安装/升级后原有计时和记录不丢失。
5. **平台契约**：已支持的平台与对应域名；删掉一个平台、改题目 ID 语义，都是不兼容变化。

以下内容**不是**公开契约，改动它们本身不触发版本升级：内部函数名、文件拆分、DOM 结构、CSS 类名、测试名称、内部消息名、注释和文档措辞。纯重构、补测试、改文档、换构建脚本，等下一次真正发布时再随版本走，不单独造版本号。

备份格式的补充规则：

- 新增**可选**字段、旧导入代码能忽略它：可以保持 `version: 1`，属于兼容新增。
- 改变必填字段、删除字段、改变字段含义，或不再接受旧格式：必须提升备份 `version`，并按兼容性决定产品版本是 MINOR 还是 MAJOR。
- 旧版 AC-only JSON 仍要能导入；取消这种兼容属于不兼容变化。

## 3. 本项目怎么判断升哪一位

| 变更 | 版本 | 本项目例子 |
| --- | --- | --- |
| 不兼容 | MAJOR | 删除平台；删除计时动作；改计时合并身份；改备份 JSON 必填字段且不兼容旧文件；删除旧数据迁移；改存储键且不迁移 |
| 兼容新增 | MINOR | 新增平台；新增设置项（有默认值）；新增导出 kind；新增可选备份字段；新增“复制导出”这类功能 |
| 兼容修复 | PATCH | AC 识别错误；用时计算错误；暂停/继续状态错；导入去重错误；界面遮挡；安全修复但不改变用法 |
| 不单独升版本 | 无 | 文档、测试、注释、纯重构、商店素材、CI 脚本；随下一次发布 |

判断顺序：

1. 先问“旧版本的用户数据、备份文件、操作习惯还能不能继续用”。不能，就是 MAJOR。
2. 再问“是不是新增了用户能感知的能力”。是，就是 MINOR。
3. 否则是修错或内部调整。修错是 PATCH；没有行为变化就不单独升版本。
4. 拿不准时取大的一位，不要用 PATCH 偷偷塞功能。

### 3.1 当前版本线的特别提醒

当前版本线与商店状态见 [status.md](status.md)。当前版本线 `1.15.2` 是 Gist 同步数据版本迁移与高版本兼容的 PATCH；上一正式版 `1.15.1` 修复跨设备同步别名计时器残留、删除墓碑与无变化上传；更早 `1.15.0` 与 `1.14.0` 分别是跨站同题别名与编辑题目信息的 MINOR。各版本的能力细节见 GitHub Release 说明与 `docs/attempts/`。

- 历史例外：`v1.4.0-rc.1` 签名后把 `1.4.0` 占进了 AMO（见 [attempts/firefox-signing.md](attempts/firefox-signing.md)），所以那次的正式版改成了 `1.4.1`；新流程下不会再发生。
- 如果中途加入了原本计划外的不兼容变化：把版本基改成 `2.0.0-rc.1` 再继续。
- 如果有不兼容变化：改成 `2.0.0-rc.1`。
- `1.3.1-rc.6` 曾经在 RC 阶段加入“复制导出”功能，严格按 SemVer 应算 MINOR；但 `v1.3.1` 已经发布且不可变，这条只作为历史偏差记录，不回改已发布版本。

## 4. 预发布与正式版流程

### 4.1 开一条新版本线

先定目标核心版本，再开 `-rc.1`，不要先随便写一个 RC 再倒推：

| 本次计划 | 第一条 RC | 正式版 |
| --- | --- | --- |
| 只修 Bug | `1.3.2-rc.1` | `1.3.2` |
| 只修 Bug（已发布） | `1.5.1-rc.3` | `1.5.1` |
| 只修 Bug（已发布） | `1.5.2-rc.1` | `1.5.2` |
| 有兼容新功能（已发布） | `1.6.0-rc.1` → `1.6.0-rc.4` | `1.6.0` |
| 有兼容新功能 | `1.5.0-rc.1` | `1.5.0` |
| 有不兼容变化 | `2.0.0-rc.1` | `2.0.0` |

RC 不提交 AMO 签名，所以不占 AMO 版本号；正式版始终沿用 RC 的核心版本。

**收尾上一版本线**：发布新的大版本（MINOR/MAJOR）前，如果上一核心版本只有 `-rc.N` 候选、尚未发布正式版，必须先把最后一条 RC 去后缀发成正式版（同步 `version.json` 并打正式标签），不要带着未转正的 RC 直接开下一条版本线；`docs/status.md` 会标出待转正的 RC。

RC 序号只在产生新候选时递增：`rc.1`、`rc.2`、`rc.3`。不要复用旧序号，不要把已经推送的 RC 标签指到新提交。

例外：`v1.6.1` 由用户指定版本，直接从 `main` 发正式版，未开 RC；正常流程仍应先开 `-rc.1`。

### 4.2 正式版

正式版和最后一条 RC 使用同一个核心版本，只去掉后缀：`1.4.0-rc.1` → `1.4.0`。正式版提交可以只改版本展示和清单；如果代码和最后一条 RC 完全一致，这是正常的“去后缀”提交。

RC 不签名，只有正式版把 `version` 提交给 AMO，所以 RC 不会占用版本号。**不要给 RC 加签名，也不要用四段版本号给 RC 留号**：Firefox 按数值比较，`1.4.0.1` 比 `1.4.0` 大，四段 RC 会排到正式版之后。

正式版标签是普通 Release；`-rc.N` 标签是 prerelease。两者都由 `.github/workflows/release.yml` 根据标签是否带 `-rc.` 判断。

### 4.3 标签规则

- 标签名：`v` + 完整 SemVer，例如 `v1.3.2-rc.1`、`v1.3.2`。
- 必须打 annotated tag，不打 lightweight tag。
- 标签不可移动、不可删除后重打。发布错了就发下一个版本；如果只是文档错误，改 main 文档，不要动标签。
- 标签指向的提交必须让 `manifest.json` 的 `version` 等于标签去掉 `v` 后的核心版本；RC 后缀只出现在 `version-name.txt` 的完整版本和标签里（Chrome 包会把它注入 `manifest` 的 `version_name`，Firefox 包不包含 `version_name`）。Release workflow 会检查这一点。

## 5. 版本号出现的位置

改版本号时逐项检查。行号以当前提交为准，改完用 `git grep` 重新找一遍。

| 位置 | 字段/内容 | 说明 |
| --- | --- | --- |
| `manifest.json:4` | `version` | 核心版本，只在这里手改核心版本 |
| `version-name.txt:1` | 完整版本 | 只在这里手改完整版本（含 `-rc.N`）；`scripts/package.py` 校验核心版本与清单一致，并给 Chrome 包注入 `version_name` |
| `docs/status.md` | 当前版本线与商店状态 | 唯一的当前状态快照，发版后手改；守护测试校验它含当前核心版本与完整版本 |
| `popup.html:20,126` | `#ver` / `#projectVersion` | 空元素，`popup.js` 运行时用 `getManifest()` 填充，不要写死 |
| `tests/preview.html` | 预览版本 | 从 `?version=` 查询参数读取，`build_assets.py` 传入 `version-name.txt` 的完整版本 |
| `store/build_assets.py` | `VERSION` / `VERSION_NAME` | 运行时从 `manifest.json` 与 `version-name.txt` 派生 |
| `store/README.md` | 构建产物名 | 一律写 `oj-timer-<version>-*.zip`，不写具体版本 |
| `scripts/package.py` | 无硬编码 | 两个 zip 名取自清单 `version`，Chrome 包的 `version_name` 取自 `version-name.txt` |
| `docs/attempts/**` | 历史记录 | append-only，不随发版改 |
| `docs/privacy.html:127` | 「适用版本」 | 只有隐私政策范围变化才改 |
| `docs/screenshot-popup.png`、`store/assets/*.png` | 截图内版本 | 由 `build_assets.py` 重新生成，不手改 |
| `tests/run-tests.js` 夹具 | 测试数据 | 不随发版改 |

`tests/run-tests.js` 的「文档版本面」测试会拒绝这些文件里的硬编码版本号：README 与 `store/README.md` 里的 `oj-timer-1.x.y-*.zip`、`build_assets.py` 的 `VERSION = "1.x.y"`、`preview.html` 的 `versionName` 与 mock `version`、`popup.html` 的版本字面量。发版只需要改 `manifest.json`、`version-name.txt` 和 `docs/status.md`。

生成物 `dist/*.zip` 是构建产物，不进版本提交。

## 6. 发布检查清单

1. **定版本**：按第 3 节判断 MAJOR/MINOR/PATCH；先写目标核心版本，再开 `-rc.1`。
2. **改版本号**：只改 `manifest.json` 的 `version` 与 `version-name.txt` 的完整版本，再更新 [status.md](status.md) 的版本线与商店状态；界面徽标、预览页、商店素材、README 与 `store/README.md` 都从这两处派生，不要写死。发布正式版还要按 [release-version-json.md](release-version-json.md) 把 `version.json` 的 `version` 改成核心版本并推送 `main`（RC 跳过校验）。
3. **处理同尺寸改动**：版本号字节数经常相同，Git 可能认为文件没变。改完后触摸相关文件再 `git add`，并用 `git show :manifest.json`、`git show :version-name.txt`、`git show :version.json` 确认暂存内容，不要只看 `git status`。`1.4.1` → `1.5.0` 的 `version.json` 就是同尺寸改动，v1.5.0 首次打 tag 时因它没进提交而失败。
4. **跑验证**：
   ```bash
   for f in common*.js polling.js background*.js content*.js popup*.js; do node --check "$f" || exit 1; done
   node tests/run-tests.js
   python scripts/package.py
   git diff --cached --check
   ```
   发布前（含 RC）再运行 `python scripts/edge_previews.py`，用本机 Chrome/Edge 校验边界界面并生成截图到 `dist/edge-previews/`（见 [edge-previews.md](edge-previews.md)）；失败时先修复，或明确记录未通过项。
5. **分开提交**：功能一个提交，版本号和素材一个提交；不要把功能混进发布提交。
6. **推 main 等 CI**：CI 通过后再打标签，不要在 CI 失败时删标签重打。
7. **打标签并推送**：
   ```bash
   git tag -a v1.3.2-rc.2 -m "v1.3.2-rc.2"
   git push github v1.3.2-rc.2
   ```
8. **核对 Release**：确认 `-rc.N` 是 prerelease、正式版不是；确认两个 zip 和 `SHA256SUMS.txt` 都在，且 zip 内清单版本等于标签核心版本；正式版另确认 `main` 的 `version.json` 已指向该版本。Firefox 正式版由 `release.yml` 按 listed 自动提交（首次 listed 版本需先在 AMO 控制台手动上传），日志出现 `skipped:` 且只发 zip 属于预期；如果 AMO 已创建该版本但 Release 没有 xpi，用 `sign-firefox.yml`（`submit=false`）补挂，不要重新上传同版本号。首次 listed 上传见 `store/README.md` 与 `docs/attempts/firefox-signing.md`。Edge 正式版由 `release.yml` 在创建 GitHub Release 后自动提交（需仓库变量 `EDGE_UPLOAD=on` 且 Edge Secrets 齐全，RC 跳过）；补传旧版本、发布已有草稿或只读探测凭据用 `.github/workflows/edge-upload.yml`。若上一提交仍在审核，发布返回 `InProgressSubmission`，脚本提示并以 0 退出、草稿保留；待审核结束后用 `edge-upload.yml` 的 `publish_only` 补发。Edge 要求清单 `version` **严格高于**线上版本，而 RC 与正式版共用核心版本，所以不要把 RC 包传到 Edge，详见 `docs/attempts/edge-store.md`。
9. **补文档**：发布后在 `docs/attempts/release-and-git.md` 的标签历史和版本历史里各补一条，再提交一次文档。

## 7. 发布说明怎么写

- 标题用完整版本号，例如 `v1.3.2-rc.2` 或 `v1.3.2`。
- 分组写：新增、修复、变更、移除、安全。只写用户能感知的内容，不写内部函数名和测试细节。
- 涉及备份格式、存储迁移、权限变化时，单独写“兼容性”一段，说明旧数据/旧备份还能不能用。
- RC 说明要写清这是候选版；正式版说明不要写“测试版”。
- 发布说明里的版本必须和标签、清单、界面一致。

## 8. 发布记录

- 当前版本线与商店状态见 [status.md](status.md)；以下为历史发布记录。
- 最新正式版：`v1.15.2`，提交 `2a322d2`，标签与 GitHub Release 已发布（非 prerelease，2027-01-02T01:06:54Z）；`oj-timer-1.15.2-chrome.zip`（2,249,987 B，sha256 `786b7cf2…`）、`oj-timer-1.15.2-firefox.zip`（2,250,154 B，sha256 `90e8ee15…`）、`oj-timer-1.15.2-firefox.xpi`（AMO 签名，2,281,995 B，sha256 `7c7d9529…`）与 `SHA256SUMS.txt`（281 B，sha256 `747fd149…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.15.2` / `1.15.2`，Firefox zip 与 xpi 内 manifest 是 `1.15.2`（无 `version_name`），两个 zip 均 93 个条目，xpi 共 98 个条目；AMO listed 自动提交约 3 分钟返回已签名 xpi（2027-01-02T01:04:00Z 创建 → 01:06:50Z 下载，`1.15.2` 当前 file status 为 `public`）；CI run 53226762491 与 Release run 53226857445 均成功；Edge 自动提交成功（01:06:56Z 上传返回 202，01:07:42Z 提交，2027-01-02 查询公开商店接口线上仍为 `1.15.1`，`1.15.2` 待审核）；`version.json` 已指向 `v1.15.2`。本版修复：Gist 同步遇到云端数据版本更高时不再直接拒绝，改为按已知字段合并、写回版本号不降级并保留本机不认识的字段；旧版同步数据按显式迁移链升级；嵌套 `clistRatings.version` 同样兼容。
- 最新候选：`v1.15.2-rc.1`，提交 `61c667b`，标签与 GitHub Release 已发布（prerelease，2027-01-01T06:35:46Z，无 xpi）；`oj-timer-1.15.2-chrome.zip`（2,249,992 B，sha256 `2c146fae…`）、`oj-timer-1.15.2-firefox.zip`（2,250,154 B，sha256 `5aa6804c…`）与 `SHA256SUMS.txt`（187 B，sha256 `07951c8d…`）已下载并 `sha256sum -c` 通过；Chrome zip 内 manifest 是 `1.15.2` / `1.15.2-rc.1`，Firefox zip 内 manifest 是 `1.15.2`（无 `version_name`），两个 zip 均 93 个条目；CI run 53101342784 与 Release run 53101417305 均成功；`version.json` 仍指向 `v1.15.1`。本版修复：Gist 同步遇到云端数据版本更高时不再直接拒绝，改为按已知字段合并、写回版本号不降级并保留本机不认识的字段；旧版同步数据按显式迁移链升级；嵌套 `clistRatings.version` 同样兼容；已转正式版 `v1.15.2`。
- 上一个候选：`v1.15.1-rc.3`，提交 `74ca3e5`，标签与 GitHub Release 已发布（prerelease，2026-12-28T02:58:27Z，无 xpi）；`oj-timer-1.15.1-chrome.zip`（2,248,246 B，sha256 `c4ca5ea3…`）、`oj-timer-1.15.1-firefox.zip`（2,248,408 B，sha256 `a23fd514…`）与 `SHA256SUMS.txt`（187 B，sha256 `ddf89e2a…`）已下载并 `sha256sum -c` 通过；Chrome zip 内 manifest 是 `1.15.1` / `1.15.1-rc.3`，Firefox zip 内 manifest 是 `1.15.1`（无 `version_name`），两个 zip 均 93 个条目；CI run 52213004501 与 Release run 52213295565 均成功；`version.json` 仍指向 `v1.15.0`。本版变更：精简设置页说明与平台账号提示；设置页平台账号行按内容自适应高度，去掉等高占位；已转正式版 `v1.15.1`。
- 上一个候选：`v1.15.1-rc.2`，提交 `32ed8ba`，标签与 GitHub Release 已发布（prerelease，2026-12-27T06:41:33Z，无 xpi）；`oj-timer-1.15.1-chrome.zip`（2,250,107 B，sha256 `80bad0e0…`）、`oj-timer-1.15.1-firefox.zip`（2,250,269 B，sha256 `baeeccb7…`）与 `SHA256SUMS.txt`（187 B，sha256 `5b5e8fd0…`）已下载并 `sha256sum -c` 通过；Chrome zip 内 manifest 是 `1.15.1` / `1.15.1-rc.2`，Firefox zip 内 manifest 是 `1.15.1`（无 `version_name`），两个 zip 均 93 个条目；CI run 52070187947 与 Release run 52070267343 均成功；`version.json` 仍指向 `v1.15.0`。本版修复：计时器删除墓碑随 Gist 同步并阻止旧活动快照复活、别名墓碑迁移、无变化跳过 PATCH（同步格式升到 4）；沿用 rc.1 的同步别名对齐与归档按钮隐藏修复。
- 上一个候选：`v1.15.1-rc.1`，提交 `48f8d33`，标签与 GitHub Release 已发布（prerelease，2026-12-27T06:16:20Z，无 xpi）；`oj-timer-1.15.1-chrome.zip`（2,248,112 B，sha256 `cd751c05…`）、`oj-timer-1.15.1-firefox.zip`（2,248,274 B，sha256 `8eef6adb…`）与 `SHA256SUMS.txt`（187 B，sha256 `07f24e05…`）已下载并 `sha256sum -c` 通过；Chrome zip 内 manifest 是 `1.15.1` / `1.15.1-rc.1`，Firefox zip 内 manifest 是 `1.15.1`（无 `version_name`），两个 zip 均 93 个条目；CI run 52067495645 与 Release run 52067607073 均成功；`version.json` 仍指向 `v1.15.0`。本版修复：跨设备同步合并后执行同题别名对齐与历史清理，避免已完成题目仍显示进行中且无法完成；设置页“归档旧记录”仅在记录超过容量上限时显示。
- 上一个正式版：`v1.15.1`，提交 `324877a`，标签与 GitHub Release 已发布（非 prerelease，2027-01-01T03:36:54Z）；`oj-timer-1.15.1-chrome.zip`（2,248,241 B，sha256 `ba9551c8…`）、`oj-timer-1.15.1-firefox.zip`（2,248,408 B，sha256 `df0cbff1…`）、`oj-timer-1.15.1-firefox.xpi`（AMO 签名，2,280,112 B，sha256 `d9b37019…`）与 `SHA256SUMS.txt`（281 B，sha256 `a0f50511…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.15.1` / `1.15.1`，Firefox zip 与 xpi 内 manifest 是 `1.15.1`（无 `version_name`），两个 zip 均 93 个条目，xpi 共 98 个条目；AMO listed 自动提交约 3 分钟返回已签名 xpi（2027-01-01T03:33:38Z 创建 → 03:36:48Z 审核通过并 `public`）；CI run 53082686246 与 Release run 53082787192 均成功；Edge 自动提交成功（2027-01-01 稍后查询线上版本已为 `1.15.1`，已审核通过并公开）；`version.json` 已指向 `v1.15.1`。本版修复：跨设备同步合并后执行同题别名对齐与历史清理，避免已完成题目仍显示进行中且无法完成；“归档旧记录”仅在记录超过容量上限时显示；为进行中的计时器增加删除墓碑防止被另一台设备复活，并用语义摘要跳过内容无变化的 PATCH（同步文件升至 v4，旧客户端需更新）；精简设置页说明与平台账号提示，平台账号行按内容自适应高度并去掉等高占位。
- 上一个正式版：`v1.15.0`，提交 `e986633`，标签与 GitHub Release 已发布（非 prerelease，2026-12-23T15:31:38Z）；`oj-timer-1.15.0-chrome.zip`（2,247,733 B，sha256 `665da642…`）、`oj-timer-1.15.0-firefox.zip`（2,247,900 B，sha256 `4e00fe58…`）、`oj-timer-1.15.0-firefox.xpi`（AMO 签名，2,279,549 B，sha256 `36020b4d…`）与 `SHA256SUMS.txt`（281 B，sha256 `33b0c1c1…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.15.0` / `1.15.0`，Firefox zip 与 xpi 内 manifest 是 `1.15.0`（无 `version_name`），两个 zip 均 93 个条目，xpi 共 98 个条目；AMO listed 自动提交约 6 分钟返回已签名 xpi（15:25:28 Waiting for approval → 15:31:34 Signed xpi downloaded）；CI run 51368033822 成功；Release run 51368244362 仅最后的 Edge 自动提交步骤失败（`1.15.0` 草稿已上传，但 `1.14.0` 仍审核中，发布返回 `InProgressSubmission`），其余步骤成功；2026-12-27 核对 Edge 公开商店线上版本为 `1.14.0`，同日用 `edge-upload.yml` 的 `publish_only` 补发 `1.15.0` 草稿并提交发布（2027-01-01 查询已公开）；`version.json` 已指向 `v1.15.0`。本版新增：跨站同题别名扩展（洛谷远程题页面反推源站 key 并迁移旧 `lg:` 记录、AtCoder 题号统一小写、Codeforces 跨赛同题按归一化题名配对）。
- 上一个候选：`v1.15.0-rc.1`，提交 `2bbfb77`，标签与 GitHub Release 已发布（prerelease，2026-12-23T15:07:13Z，无 xpi）；`oj-timer-1.15.0-chrome.zip`（2,247,737 B，sha256 `56f64112…`）、`oj-timer-1.15.0-firefox.zip`（2,247,900 B，sha256 `a0978fe0…`）与 `SHA256SUMS.txt`（187 B，sha256 `256c1b87…`）已下载并 `sha256sum -c` 通过；Chrome zip 内 manifest 是 `1.15.0` / `1.15.0-rc.1`，Firefox zip 内 manifest 是 `1.15.0`（无 `version_name`），两个 zip 均 93 个条目；CI run 51364093421 与 Release run 51364249669 均成功；`version.json` 仍指向 `v1.14.0`。本版新增：跨站同题别名扩展（洛谷远程题页面反推源站 key 并迁移旧 `lg:` 记录、AtCoder 题号统一小写、Codeforces 跨赛同题按归一化题名配对）。
- 上一个正式版：`v1.14.0`，提交 `604c9fd`，标签与 GitHub Release 已发布（非 prerelease，2026-12-23T13:32:01Z）；`oj-timer-1.14.0-chrome.zip`（2,245,922 B，sha256 `caae2691…`）、`oj-timer-1.14.0-firefox.zip`（2,246,089 B，sha256 `ee67731f…`）、`oj-timer-1.14.0-firefox.xpi`（AMO 签名，2,277,663 B，sha256 `788e9600…`）与 `SHA256SUMS.txt`（281 B，sha256 `dad273ad…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.14.0` / `1.14.0`，Firefox zip 与 xpi 内 manifest 是 `1.14.0`（无 `version_name`），两个 zip 均 93 个条目，xpi 共 98 个条目；AMO listed 自动提交在 3 分钟内返回已签名 xpi（13:29:46 Waiting for approval → 13:31:56 Signed xpi downloaded）；CI run 51343906038 与 Release run 51344070985 均成功；`version.json` 已指向 `v1.14.0`。本版新增：编辑题目信息（题名、题号、网站、clist 评分，可选同步改绑并迁移历史与难度缓存）；修复统计页最近 AC 不显示 clist 评分；包含 `v1.13.1-rc.1` 的 Codeforces 跨赛同题 AC 检测修复。
- 上一个候选：`v1.14.0-rc.1`，提交 `2ce9ee6`，标签与 GitHub Release 已发布（prerelease，2026-12-23T11:32:01Z，无 xpi）；`oj-timer-1.14.0-chrome.zip`（2,245,926 B，sha256 `3ea19f4e…`）、`oj-timer-1.14.0-firefox.zip`（2,246,089 B，sha256 `5311968f…`）与 `SHA256SUMS.txt`（187 B，sha256 `ac6f2b14…`）已下载并 `sha256sum -c` 通过；Chrome zip 内 manifest 是 `1.14.0` / `1.14.0-rc.1`，Firefox zip 内 manifest 是 `1.14.0`（无 `version_name`），两个 zip 均 93 个条目；CI run 51321224765 与 Release run 51321688860 均成功。本版新增：编辑题目信息（题名、题号、网站、clist 评分，可选同步改绑并迁移历史与难度缓存）；修复统计页最近 AC 不显示 clist 评分；包含 `v1.13.1-rc.1` 的 Codeforces 跨赛同题 AC 检测修复。
- 上一个正式版：`v1.13.1`，提交 `5d23ed2`（分支 `release/1.13.1`，基于 `v1.13.1-rc.1` 的 `e1a6084` 代码），标签与 GitHub Release 已发布（非 prerelease，2026-12-23T12:22:46Z）；`oj-timer-1.13.1-chrome.zip`（2,240,253 B，sha256 `4f3ec107…`）、`oj-timer-1.13.1-firefox.zip`（2,240,419 B，sha256 `3ea8ac78…`）、`oj-timer-1.13.1-firefox.xpi`（AMO 签名，2,271,589 B，sha256 `7297bedb…`）与 `SHA256SUMS.txt`（281 B，sha256 `dd5cd6f3…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.13.1` / `1.13.1`，Firefox zip 与 xpi 内 manifest 是 `1.13.1`（无 `version_name`），两个 zip 均 93 个条目，xpi 共 98 个条目；AMO listed 自动提交在 4 分钟内返回已签名 xpi（12:19:02 Waiting for approval → 12:22:44 Signed xpi downloaded）；CI run 51330352057 与 Release run 51330362854 均成功；`version.json` 已指向 `v1.13.1`。本版为补发：把 `v1.13.1-rc.1` 去后缀，只含该候选的 Codeforces 跨赛同题修复，不包含 `v1.14.0-rc.1` 的编辑题目信息与统计页 clist 修复。
- 上一个正式版：`v1.13.0`，提交 `55f50ac`，标签与 GitHub Release 已发布（非 prerelease，2026-12-22T01:24:36Z）；`oj-timer-1.13.0-chrome.zip`（2,239,170 B，sha256 `b937ca8f…`）、`oj-timer-1.13.0-firefox.zip`（2,239,337 B，sha256 `a5a2b3b9…`）、`oj-timer-1.13.0-firefox.xpi`（AMO 签名，2,270,382 B，sha256 `dff4bd08…`）与 `SHA256SUMS.txt`（281 B，sha256 `d4435713…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.13.0` / `1.13.0`，Firefox zip 与 xpi 内 manifest 是 `1.13.0`（无 `version_name`），两个 zip 均 93 个条目，xpi 共 98 个条目；AMO listed 自动提交在 6 分钟内返回已签名 xpi（01:25:30 Waiting for approval → 01:31:39 Signed xpi downloaded）；Release run 50944331814 成功；`version.json` 已指向 `v1.13.0`。
- 上一个候选：`v1.13.1-rc.1`，提交 `e1a6084`，标签与 GitHub Release 已发布（prerelease，2026-12-23T10:33:31Z，无 xpi）；`oj-timer-1.13.1-chrome.zip`（2,240,257 B，sha256 `6ca759dd…`）、`oj-timer-1.13.1-firefox.zip`（2,240,419 B，sha256 `4fa2fa74…`）与 `SHA256SUMS.txt`（187 B，sha256 `a8cacfe5…`）已下载并 `sha256sum -c` 通过；Chrome zip 内 manifest 是 `1.13.1` / `1.13.1-rc.1`，Firefox zip 内 manifest 是 `1.13.1`（无 `version_name`），两个 zip 均 93 个条目；CI run 51310421380 与 Release run 51310568516 均成功。本版修复：Codeforces 跨赛同题别名题目的 AC 检测不到，以及计时器题号与标题被别名页面覆盖成错配（2302A 与 2304D）。
- 上一个候选：`v1.13.0-rc.2`，提交 `cdd47b9`，标签与 GitHub Release 已发布（prerelease，2026-12-22T01:03:13Z，无 xpi）；`oj-timer-1.13.0-chrome.zip`（2,239,175 B，sha256 `fddf4358…`）、`oj-timer-1.13.0-firefox.zip`（2,239,337 B，sha256 `bdb2cf02…`）与 `SHA256SUMS.txt`（187 B）已下载并 `sha256sum -c` 通过；Chrome zip 内 manifest 是 `1.13.0` / `1.13.0-rc.2`，Firefox zip 内 manifest 是 `1.13.0`（无 `version_name`），两个 zip 均 93 个条目并含 `background-alias.js`；CI 与 Release run（50940938320）均成功。本版修复：vjudge 标题统一成源站样式、同题重复计时器合并、旧 key 上的计时器仍可继续与删除。
- 上一个候选：`v1.13.0-rc.1`，提交 `3ae76aa`，标签与 GitHub Release 已发布（prerelease，2026-12-22T00:34:30Z，无 xpi）；`oj-timer-1.13.0-chrome.zip`（2,237,169 B，sha256 `25dd1c00…`）、`oj-timer-1.13.0-firefox.zip`（2,237,332 B，sha256 `94db2057…`）与 `SHA256SUMS.txt`（187 B，sha256 `8168cce4…`）已下载并 `sha256sum -c` 通过；Chrome zip 内 manifest 是 `1.13.0` / `1.13.0-rc.1`，Firefox zip 内 manifest 是 `1.13.0`（无 `version_name`），两个 zip 均 93 个条目并含 `background-alias.js`；CI、Release 与 pages run 在 `3ae76aa` 均成功。
- 上一个正式版：`v1.12.1`，提交 `abc6ce7`，标签与 GitHub Release 已发布（非 prerelease，2026-12-21T13:47:03Z）；`oj-timer-1.12.1-chrome.zip`（2,232,027 B）、`oj-timer-1.12.1-firefox.zip`（2,232,187 B）、`oj-timer-1.12.1-firefox.xpi`（AMO 签名，2,262,698 B）与 `SHA256SUMS.txt`（281 B）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.12.1` / `1.12.1`，Firefox zip 与 xpi 内 manifest 是 `1.12.1`（无 `version_name`）；AMO listed 自动提交在 6 分钟内返回已签名 xpi（13:40:56 Waiting for approval → 13:46:59 Signed xpi downloaded），无需 `sign-firefox.yml` 补挂；`version.json` 已指向 `v1.12.1`。
- 上一个候选：`v1.12.1-rc.3`，提交 `94259d3`，标签与 GitHub Release 已发布（prerelease，2026-12-21，无 xpi）；`oj-timer-1.12.1-chrome.zip`（2,232,031 B，sha256 `c5ab5301…`）、`oj-timer-1.12.1-firefox.zip`（2,232,187 B，sha256 `ac73e5ea…`）与 `SHA256SUMS.txt`（187 B）已下载并 `sha256sum -c` 通过；Chrome zip 内 manifest 是 `1.12.1` / `1.12.1-rc.3`，Firefox zip 内 manifest 是 `1.12.1`（无 `version_name`），两个 zip 均 92 个条目；CI 与 Release run 均成功。
- 上一个候选：`v1.8.0-rc.2`，提交 `1dc5740`，标签与 GitHub Release 已发布（prerelease，2026-12-07）；`oj-timer-1.8.0-chrome.zip`（2177812 B，sha256 `55975e09…`）、`oj-timer-1.8.0-firefox.zip`（2177940 B，sha256 `e262c690…`）与 `SHA256SUMS.txt`（185 B，sha256 `40de2de5…`）已用 Release 资产元数据与 `SHA256SUMS.txt` 核对，并下载后 `sha256sum -c` 通过；CI run 47816106944 与 Release run 47816323503 均成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.7.0`。
- 上一个候选：`v1.9.0-rc.1`，提交 `8a29de4`，标签与 GitHub Release 已发布（prerelease，2026-12-14）；`oj-timer-1.9.0-chrome.zip`（2185921 B，sha256 `87d3fde9…`）、`oj-timer-1.9.0-firefox.zip`（2186048 B，sha256 `3c2eca31…`）与 `SHA256SUMS.txt`（185 B，sha256 `94cce94f…`）已用 Release 资产元数据核对；Release run 49306861291 成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.8.0`。
- 上一个候选：`v1.9.0-rc.2`，提交 `2f02e44`，标签与 GitHub Release 已发布（prerelease，2026-12-15）；`oj-timer-1.9.0-chrome.zip`（2187910 B，sha256 `364988ea…`）、`oj-timer-1.9.0-firefox.zip`（2188037 B，sha256 `8d18d781…`）与 `SHA256SUMS.txt`（185 B，sha256 `e69f53a8…`）已用 Release 资产元数据核对，并下载后 `sha256sum -c` 通过；CI run 49339989075 与 Release run 49340233556 均成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.8.0`。
- 上一个候选：`v1.10.0-rc.1`，提交 `05ac466`，标签与 GitHub Release 已发布（prerelease，2026-12-17）；`oj-timer-1.10.0-chrome.zip`（2201955 B，sha256 `842703d7…`）、`oj-timer-1.10.0-firefox.zip`（2202098 B，sha256 `3af6f7f4…`）与 `SHA256SUMS.txt`（187 B，sha256 `f7fa22a8…`）已用 Release 资产元数据核对，并下载后 `sha256sum -c` 通过；Chrome zip 内 manifest 是 1.10.0 / 1.10.0-rc.1，Firefox zip 内 manifest 是 1.10.0（无 `version_name`），两个 zip 均 87 个条目；CI run 49980914525 与 Release run 49981054041 均成功；无 xpi（RC 不签名），`version.json` 当时仍指向 `v1.9.1`。
- 上一个候选：`v1.10.1-rc.1`，提交 `ffb4469`，标签与 GitHub Release 已发布（prerelease，2026-12-17）；`oj-timer-1.10.1-chrome.zip`（2202021 B，sha256 `f603400b…`）、`oj-timer-1.10.1-firefox.zip`（2202172 B，sha256 `17b6316a…`）与 `SHA256SUMS.txt`（187 B，sha256 `38602ec2…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 1.10.1 / 1.10.1-rc.1，Firefox zip 内 manifest 是 1.10.1（无 `version_name`），两个 zip 均 87 个条目；CI run 50046138912 与 Release run 50046410509 均成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.10.0`。
- 上一个候选：`v1.11.0-rc.1`，提交 `e749d73`，标签与 GitHub Release 已发布（prerelease，2026-12-17）；`oj-timer-1.11.0-chrome.zip`（2,214,228 B，sha256 `bce800b5…`）、`oj-timer-1.11.0-firefox.zip`（2,214,377 B，sha256 `8f75a391…`）与 `SHA256SUMS.txt`（187 B，sha256 `f00b80c4…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.11.0` / `1.11.0-rc.1`，Firefox zip 内 manifest 是 `1.11.0`（无 `version_name`），两个 zip 均 90 个条目并含 `_locales/en/messages.json`、`_locales/zh_CN/messages.json`；CI run 50089173408 与 Release run 50089429183 均成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.10.1`。
- 上一个候选：`v1.11.0-rc.2`，提交 `ef793ca`，标签与 GitHub Release 已发布（prerelease，2026-12-18）；`oj-timer-1.11.0-chrome.zip`（2,215,638 B，sha256 `4f006cf6…`）、`oj-timer-1.11.0-firefox.zip`（2,215,787 B，sha256 `e949a6eb…`）与 `SHA256SUMS.txt`（187 B，sha256 `ee32d4ae…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.11.0` / `1.11.0-rc.2`，Firefox zip 内 manifest 是 `1.11.0`（无 `version_name`），两个 zip 均 90 个条目并含 `_locales/en/messages.json`、`_locales/zh_CN/messages.json`；CI run 50189213487 与 Release run 50189411653 均成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.10.1`。
- 最新候选：`v1.11.0-rc.3`，提交 `4e17a09`，标签与 GitHub Release 已发布（prerelease，2026-12-18）；`oj-timer-1.11.0-chrome.zip`（2,215,691 B，sha256 `358be3c8…`）、`oj-timer-1.11.0-firefox.zip`（2,215,840 B，sha256 `5ea44a91…`）与 `SHA256SUMS.txt`（187 B，sha256 `6ac5a8a4…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.11.0` / `1.11.0-rc.3`，Firefox zip 内 manifest 是 `1.11.0`（无 `version_name`），两个 zip 均 90 个条目并含 `_locales/en/messages.json`、`_locales/zh_CN/messages.json`；CI run 50233932243 与 Release run 50234020178 均成功；无 xpi（RC 不签名），`version.json` 仍指向 `v1.10.1`。
- 最新候选：`v1.12.1-rc.2`，提交 `4781f71`，标签与 GitHub Release 已发布（prerelease，2026-12-21，无 xpi）；`oj-timer-1.12.1-chrome.zip`（2,232,045 B）、`oj-timer-1.12.1-firefox.zip`（2,232,201 B）与 `SHA256SUMS.txt`（187 B）；CI run 与 Release run 均成功。
- 候选：`v1.12.1-rc.1`，提交 `2929a11`，标签与 GitHub Release 已发布（prerelease，2026-12-21，无 xpi）；`oj-timer-1.12.1-chrome.zip`（2,232,097 B，`version_name` 为 `1.12.1-rc.1`）、`oj-timer-1.12.1-firefox.zip`（2,232,253 B，无 `version_name`）与 `SHA256SUMS.txt`（187 B）；CI run 与 Release run 均成功。
- 上一个正式版：`v1.12.0`，提交 `ae4f97e`，标签与 GitHub Release 已发布（非 prerelease，2026-12-20）；`oj-timer-1.12.0-chrome.zip`（2,230,434 B，sha256 `6094015d…`）、`oj-timer-1.12.0-firefox.zip`（2,230,595 B，sha256 `1e43d9c5…`）、`oj-timer-1.12.0-firefox.xpi`（AMO 签名，2,260,998 B，sha256 `1f7a2cee…`）与 `SHA256SUMS.txt`（281 B，sha256 `180358b8…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.12.0` / `1.12.0`，Firefox zip 与 xpi 内 manifest 是 `1.12.0`（无 `version_name`），两个 zip 均 92 个条目，xpi 共 97 个条目并含 `META-INF/cose.manifest`、`cose.sig`、`manifest.mf`、`mozilla.sf`、`mozilla.rsa`；CI run 50625473760 与 Release run 50625727483（3m7s）均成功，AMO listed 自动提交成功、1.12.0 已公开上架并在 Release 内产出已签名 xpi；`version.json` 指向 `v1.12.0`。
- 上一个正式版：`v1.11.0`，提交 `cdd84d2`，标签与 GitHub Release 已发布（非 prerelease，2026-12-20）；`oj-timer-1.11.0-chrome.zip`（2,215,682 B）、`oj-timer-1.11.0-firefox.zip`（2,215,835 B）、`oj-timer-1.11.0-firefox.xpi`（AMO 签名，2,245,138 B）与 `SHA256SUMS.txt`（281 B）已由 Release 资产元数据核对（未下载复算哈希）；CI run 50598672523 与 Release run 50598677908（4m43s）均成功，AMO listed 自动提交成功、1.11.0 已公开上架并在 Release 内产出已签名 xpi；`version.json` 指向 `v1.11.0`。
- 上一个正式版：`v1.10.1`，提交 `03d6aee`，标签与 GitHub Release 已发布（非 prerelease，2026-12-17）；`oj-timer-1.10.1-chrome.zip`（2,202,013 B，sha256 `53e36e4c…`）、`oj-timer-1.10.1-firefox.zip`（2,202,168 B，sha256 `64b2b7d0…`）与 `SHA256SUMS.txt`（187 B，sha256 `03f5ed5c…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 `1.10.1` / `1.10.1`，Firefox zip 内 manifest 是 `1.10.1`（无 `version_name`），两个 zip 均 87 个条目；CI run 50053318109 与 Release run 50053495368（约 22 秒）均成功，AMO listed 自动提交因 add-on 尚未公开上架（匿名查询 HTTP 401）按设计跳过，只发 zip、暂无 xpi，需在现有 add-on 手动上传 1.10.1，审核通过后用 `sign-firefox.yml`（`submit=false`）补挂；`version.json` 指向 `v1.10.1`。
- 上一个正式版：`v1.10.0`，提交 `38f1eb4`，标签与 GitHub Release 已发布（非 prerelease，2026-12-17）；`oj-timer-1.10.0-chrome.zip`（2201947 B，sha256 `4b26820f…`）、`oj-timer-1.10.0-firefox.zip`（2202103 B，sha256 `9d59fdf9…`）与 `SHA256SUMS.txt`（187 B，sha256 `f0a94da0…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 1.10.0 / 1.10.0，Firefox zip 内 manifest 是 1.10.0（无 `version_name`，9 个 `background.scripts`，三项 `data_collection_permissions`），两个 zip 均 87 个条目；CI run 50019783698 与 Release run 50019962677 均成功，AMO listed 自动提交因版本已存在按设计跳过（`skipped:version-exists`），只发 zip、暂无 xpi；Firefox AMO listed 1.10.0 由维护者首次手动提交，审核通过后用 `sign-firefox.yml`（`submit=false`）补挂；`version.json` 指向 `v1.10.0`。
- 上一个正式版：`v1.9.1`，提交 `6846ecd`，标签与 GitHub Release 已发布（非 prerelease，2026-12-17）；`oj-timer-1.9.1-chrome.zip`（2190446 B，sha256 `d5c753d2…`）、`oj-timer-1.9.1-firefox.zip`（2190568 B，sha256 `8ae64c9f…`）、`oj-timer-1.9.1-firefox.xpi`（AMO 签名，2217133 B，sha256 `bfa522b7…`）与 `SHA256SUMS.txt`（278 B，sha256 `e939608e…`）已下载并 `sha256sum -c` 全部通过；Chrome zip 内 manifest 是 1.9.1 / 1.9.1，Firefox zip 与 xpi 内 manifest 是 1.9.1（无 `version_name`），xpi 共 80 个条目并含 `META-INF/mozilla.rsa`；CI run 49842901260 与 Release run 49843122492（4m30s）均成功，AMO 签名在 Release run 内完成；本次按用户指定直接发正式版，没有 RC；`version.json` 指向 `v1.9.1`。
- 上一个正式版：`v1.9.0`，提交 `180f0a7`，标签与 GitHub Release 已发布（非 prerelease，2026-12-15）；`oj-timer-1.9.0-chrome.zip`（2189648 B，sha256 `39540453…`）、`oj-timer-1.9.0-firefox.zip`（2189776 B，sha256 `4e51399c…`）、`oj-timer-1.9.0-firefox.xpi`（AMO 签名，2216306 B，sha256 `7889dca7…`）与 `SHA256SUMS.txt`（278 B，sha256 `32ea1a0f…`）已下载并 `sha256sum -c` 全部通过；两个 zip 内 manifest 都是 1.9.0 / 1.9.0，xpi 共 80 个条目（含 `META-INF/mozilla.rsa`）、manifest 也是 1.9.0 / 1.9.0；CI run 49465996929 与 Release run 49466103718（6m49s）均成功，AMO 签名在 Release run 内完成；`version.json` 指向 `v1.9.0`。
- 上一个正式版：`v1.8.0`，提交 `0c420bd`，标签与 GitHub Release 已发布（非 prerelease，2026-12-08）；`oj-timer-1.8.0-chrome.zip`（2177801 B，sha256 `059703e5…`）、`oj-timer-1.8.0-firefox.zip`（2177930 B，sha256 `7a9edfa6…`）、`oj-timer-1.8.0-firefox.xpi`（AMO 签名，2203721 B，sha256 `21b0683e…`）与 `SHA256SUMS.txt`（278 B，sha256 `197adb11…`）已下载并 `sha256sum -c` 全部通过；两个 zip 内 manifest 都是 1.8.0 / 1.8.0，xpi 共 80 个条目（含 `META-INF/mozilla.rsa`）、manifest 也是 1.8.0 / 1.8.0；CI run 47963666579 与 Release run 47963818610（6m13s）均成功，AMO 签名在 Release run 内完成；`version.json` 指向 `v1.8.0`。
- 上一个正式版：`v1.7.0`，提交 `0718ca5`，标签与 GitHub Release 已发布（非 prerelease）；`oj-timer-1.7.0-chrome.zip`（2176584 B，sha256 `26258fcc…`）、`oj-timer-1.7.0-firefox.zip`（2176713 B，sha256 `31d407c9…`）、`oj-timer-1.7.0-firefox.xpi`（AMO 签名，2202429 B，sha256 `46981ae4…`）与 `SHA256SUMS.txt`（278 B，sha256 `82c2b61b…`）已下载并 `sha256sum -c` 全部通过；CI run 47629033975 与 Release run 47629094686（30m28s）均成功。AMO 首次提交在 30 分钟内未返回人工审核，约 40 小时后变为 `public`（审批页 https://addons.mozilla.org/en-US/developers/addon/9ff86a33a14a4d6ca905/versions/6816163 ），补签名 run 47960970521 已把 xpi 附到 Release；xpi 共 80 个条目，manifest 的 `version` 与 `version_name` 都是 1.7.0。
- 上一个正式版：`v1.6.1`，提交 `4cf5c28`，标签和 GitHub Release 已发布（非 prerelease）；`oj-timer-1.6.1-chrome.zip`（2174092 B，sha256 `4b9e4770…`）、`oj-timer-1.6.1-firefox.zip`（2174220 B，sha256 `1cf545b4…`）、`oj-timer-1.6.1-firefox.xpi`（AMO 签名，2199722 B，sha256 `1a7500b0…`）与 `SHA256SUMS.txt`（278 B）已 `sha256sum -c` 核对；CI run 47528581143 与 Release run 47528662332 均成功，AMO 签名在 Release run 内自动完成。这次按用户指定直接发正式版，没有 RC 标签。
- 上一个正式版：`v1.6.0`，提交 `52e3b5e`，标签和 GitHub Release 已发布（非 prerelease）；`oj-timer-1.6.0-chrome.zip`（2174011 B，sha256 `78d5af26…`）、`oj-timer-1.6.0-firefox.zip`（2174140 B，sha256 `525a04ab…`）、`oj-timer-1.6.0-firefox.xpi`（AMO 签名，2199639 B，sha256 `3025fd5c…`）与 `SHA256SUMS.txt`（278 B）已 `sha256sum -c` 核对；CI run 47523503054 与 Release run 47523605489 均成功，AMO 签名在 Release run 内自动完成。
- 上一个正式版：`v1.5.2`，提交 `a6629e9`，标签和 GitHub Release 已发布（非 prerelease）；`oj-timer-1.5.2-chrome.zip`（2166517 B，sha256 `c70a8d6d…`）、`oj-timer-1.5.2-firefox.zip`（2166644 B，sha256 `8dfeaca3…`）、`oj-timer-1.5.2-firefox.xpi`（AMO 签名，2191574 B，sha256 `7fbc963e…`，补签名 run 47506937018）与 `SHA256SUMS.txt`（278 B）已 `sha256sum -c` 核对。Release run 47506624889 的签名步因 `amo-sign.mjs` 只读 `AMO_JWT_*`、而 workflow 注入 `WEB_EXT_*` 被跳过（warning「AMO_JWT_ISSUER / AMO_JWT_SECRET 未配置，跳过签名」），提交 `c52a173` 兼容两套变量名；手动提交 run 47506831212 创建 AMO 版本（version id 6812513，status unreviewed），审核通过后 attach run 47506937018 附上 xpi。
- 上一个正式版 `v1.5.1`（提交 `f08a7be`）：chrome 2166518 B、firefox 2166645 B、xpi 2191586 B；Release run 47500887379 的签名步因 web-ext 默认 JWT 300 秒边界报 `JWT exp (expiration) is too long.`，AMO 已创建并审完版本，补签名 run 47501626252 附上 xpi，签名脚本已改为 240 秒。
- 上一个正式版 `v1.5.0`（提交 `80bd28a`）：chrome 2164055 B、firefox 2164183 B、xpi 2188963 B。
- 上一个正式版 `v1.4.1`（提交 `d3fa28d`）：chrome 2162012 B、firefox 2162139 B、xpi 2186843 B。
- 更早的 `v1.3.3`（提交 `d21bb0a`）的 xpi 为 2186803 B。
- `v1.3.2` 已发布（提交 `894bd3c`），只有 zip 没有 xpi：AMO 拒绝重复使用已删除的版本号，Firefox 签名版改为 `v1.3.3`。
- `v1.4.0-rc.1` 已发布（提交 `07546a5`，prerelease），附已签名 xpi；它把 `1.4.0` 占进了 AMO，所以正式版改号为 `1.4.1`。这是 RC 签名的历史例外：从 `v1.4.1` 起 RC 不再签名。
- `v1.5.0-rc.1` 已发布（提交 `cbdb7a5`，prerelease），只含 `oj-timer-1.5.0-chrome.zip`（2164065 B）、`oj-timer-1.5.0-firefox.zip`（2164192 B）与 `SHA256SUMS.txt`（185 B），无 xpi；RC 跳过签名与 `version.json` 校验两个分支均已实测生效，下载后 `sha256sum -c` 通过。
- `v1.5.1-rc.1` 已发布（提交 `f8c05ac`，prerelease），只含 `oj-timer-1.5.1-chrome.zip`（2165399 B）、`oj-timer-1.5.1-firefox.zip`（2165525 B）与 `SHA256SUMS.txt`（185 B），无 xpi；Release run 47495494313 成功，CI run 47495494267 成功，下载后 `sha256sum -c` 通过。
- `v1.5.1-rc.2` 已发布（提交 `4ab1caf`，prerelease），只含 `oj-timer-1.5.1-chrome.zip`（2165722 B）、`oj-timer-1.5.1-firefox.zip`（2165849 B）与 `SHA256SUMS.txt`（185 B），无 xpi；Release run 47497028581 与 CI run 47497022882 均成功，下载后 `sha256sum -c` 通过。
- `v1.5.1-rc.3` 已发布（提交 `a600990`，prerelease），只含 `oj-timer-1.5.1-chrome.zip`（2166528 B）、`oj-timer-1.5.1-firefox.zip`（2166655 B）与 `SHA256SUMS.txt`（185 B），无 xpi；Release run 47500242793 与 CI run 47500238081 均成功，下载后 `sha256sum -c` 通过。
- `v1.5.2-rc.1` 已发布（提交 `6fbc9af`，prerelease），只含 `oj-timer-1.5.2-chrome.zip`（2166526 B）、`oj-timer-1.5.2-firefox.zip`（2166653 B）与 `SHA256SUMS.txt`（185 B），无 xpi；CI run 47503792805 与 Release run 47503798058 均成功，上传的 `SHA256SUMS.txt` 与两个 asset 的 sha256 digest 一致。
- `v1.6.0-rc.1` 已发布（提交 `9b1c746`，prerelease，2026-12-05），只含 `oj-timer-1.6.0-chrome.zip`（2171197 B，sha256 `dcc11f5f…`）、`oj-timer-1.6.0-firefox.zip`（2171326 B，sha256 `fa5e0f31…`）与 `SHA256SUMS.txt`（185 B），无 xpi；CI run 47511069244 与 Release run 47511074971 均成功，下载后 `sha256sum -c` 通过。
- `v1.7.0-rc.1` 曾误发（提交 `8c506cc`，prerelease，2026-12-05，资产 0 下载），Release 与 tag 已撤回；`1.6.0` 正式版后来已发布。因此 `1.7.0` 线从 `-rc.2` 起，不再复用 `-rc.1`。
- `v1.6.0-rc.2` 已发布（提交 `86e65f4`，prerelease，2026-12-05），只含 `oj-timer-1.6.0-chrome.zip`（2172729 B，sha256 `6348a5c6…`）、`oj-timer-1.6.0-firefox.zip`（2172858 B，sha256 `cb665f33…`）与 `SHA256SUMS.txt`（185 B），无 xpi；CI run 47514074005 与 Release run 47514079887 均成功，下载后 `sha256sum -c` 通过。
- `v1.6.0-rc.3` 已发布（提交 `e07b516`，prerelease，2026-12-05），只含 `oj-timer-1.6.0-chrome.zip`（2173863 B，sha256 `02c3cc26…`）、`oj-timer-1.6.0-firefox.zip`（2173992 B，sha256 `f8eeba82…`）与 `SHA256SUMS.txt`（185 B，sha256 `b6641e71…`），无 xpi；CI run 47515690086 与 Release run 47515742418 均成功，下载后 `sha256sum -c` 通过。
- `v1.6.0-rc.4` 已发布（提交 `aab8ba9`，prerelease，2026-12-05），只含 `oj-timer-1.6.0-chrome.zip`（2174026 B，sha256 `c08ccfdf…`）、`oj-timer-1.6.0-firefox.zip`（2174155 B，sha256 `2614ec35…`）与 `SHA256SUMS.txt`（185 B，sha256 `a7c1c9d1…`），无 xpi；CI run 47522034651 与 Release run 47522093735 均成功，下载后 `sha256sum -c` 通过。
- `v1.7.0-rc.2` 已发布（提交 `2d4e9a8`，prerelease，2026-12-06），只含 `oj-timer-1.7.0-chrome.zip`（2175914 B，sha256 `1e3f7cbd…`）、`oj-timer-1.7.0-firefox.zip`（2176042 B，sha256 `2258a0dc…`）与 `SHA256SUMS.txt`（185 B，sha256 `b5ffb515…`），无 xpi；CI run 47595235476 与 Release run 47595309230 均成功，下载后 `sha256sum -c` 通过。
- `v1.7.0-rc.3` 已发布（提交 `8b183aa`，prerelease，2026-12-06），只含 `oj-timer-1.7.0-chrome.zip`（2176004 B，sha256 `a0c42c76…`）、`oj-timer-1.7.0-firefox.zip`（2176133 B，sha256 `84897f68…`）与 `SHA256SUMS.txt`（185 B，sha256 `624c80a3…`），无 xpi；CI run 47618730576 与 Release run 47618799609 均成功，下载后 `sha256sum -c` 通过。
- `v1.7.0-rc.4` 已发布（提交 `008e56e`，prerelease，2026-12-06），只含 `oj-timer-1.7.0-chrome.zip`（2176055 B，sha256 `7c2aff1d…`）、`oj-timer-1.7.0-firefox.zip`（2176183 B，sha256 `2b7af4ea…`）与 `SHA256SUMS.txt`（185 B，sha256 `b479a1c7…`），无 xpi；CI run 47624571403 与 Release run 47624709092 均成功，下载后 `sha256sum -c` 通过。
- `v1.7.0-rc.5` 已发布（提交 `36c93f2`，prerelease，2026-12-06），只含 `oj-timer-1.7.0-chrome.zip`（2176594 B，sha256 `5f6a3781…`）、`oj-timer-1.7.0-firefox.zip`（2176722 B，sha256 `5452943b…`）与 `SHA256SUMS.txt`（185 B，sha256 `0412c055…`），无 xpi；CI run 47628118482 与 Release run 47628178857 均成功；按当前 RC 流程只核对 Release 元数据与三个资产。

## 9. 相关

- [语义化版本 2.0.0 中文版](https://semver.org/lang/zh-CN/)
- [发布与 Git：同尺寸改动可能被索引忽略](attempts/release-and-git.md)
- [尝试记录索引](attempts/README.md)
- [项目 README](../README.md)
- [打包脚本](../scripts/package.py)
- [发布 workflow](../.github/workflows/release.yml)
