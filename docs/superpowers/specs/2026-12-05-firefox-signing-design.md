# Firefox 签名（AMO unlisted）

- 日期：2026-12-05
- 状态：待批准
- 相关：[版本管理](../versioning.md)、[发布与 Git](release-and-git.md)

## 背景

Firefox 48 以后只允许安装经 AMO 签名（或企业策略强制）的扩展。当前仓库能产出 `dist/oj-timer-<version>-firefox.zip`，用户只能解压后到 `about:debugging#/runtime/this-firefox` 临时载入，重启浏览器即消失（README.md:86 已写明这一点）。要让 Firefox 用户长期使用，必须由 Mozilla 的 AMO 服务签名。

`manifest.firefox.json` 已经具备签名所需的一切：`browser_specific_settings.gecko.id` 与 `data_collection_permissions`（AMO 自 Firefox 140 起强制要求声明数据收集）。因此这次不动扩展源码。

## 目标

1. 打 tag 发布时自动产出已签名 `.xpi`，并和 zip 一起挂到 GitHub Release。
2. 在没有 AMO 凭据的情况下发布流程不失败，只给出明确警告。
3. 仓库不新增 `package.json` / 构建步骤；签名工具只在 CI 里用 `npx` 下载。
4. 文档覆盖：凭据怎么申请、secret 怎么配、本地怎么复现、失败怎么排查。

## 非目标

- 不上架 AMO 公开列表（listed），不走人工审核。
- 不改 `manifest.firefox.json`、不改扩展运行期代码。
- 不改 Chrome / Edge 打包流程。
- 不引入自更新的 `update_url`（AMO unlisted 的 xpi 不含 update_url，扩展不会自动升级，升级靠用户重新下载）。

## 方案

在 `.github/workflows/release.yml` 的现有 job 里，打包之后追加：解包 → `web-ext lint` → `web-ext sign --channel unlisted` → 重命名产物 → 计入校验和 → 附到 Release。

选择官方 `web-ext` 而不是自写 AMO v5 客户端：签名涉及 JWT 签发、multipart 上传、轮询验证结果、错误体解析，自己实现约 150-200 行需要长期维护的代码，而 `web-ext` 由 Mozilla 维护并跟随 AMO 接口变化。代价是 CI 多一个外部 npm 依赖，锁在 `web-ext@8`。

## 工作流改动

job 级注入凭据（用 env 而不是直接写在 step 的 `if` 里，因为 GitHub 不允许在 job 级 `if` 中引用 `secrets`）：

```yaml
env:
  AMO_JWT_ISSUER: ${{ secrets.AMO_JWT_ISSUER }}
  AMO_JWT_SECRET: ${{ secrets.AMO_JWT_SECRET }}
  WEB_EXT: web-ext@8
```

新增步骤（放在 `python scripts/package.py` 之后、校验和之前）：

```yaml
- name: 解开 Firefox 包
  run: unzip -q dist/oj-timer-*-firefox.zip -d build/firefox

- name: 用 AMO 规则校验 Firefox 包
  run: npx --yes $WEB_EXT lint --source-dir build/firefox

- name: AMO 签名（unlisted）
  if: env.AMO_JWT_ISSUER != '' && env.AMO_JWT_SECRET != ''
  run: |
    npx --yes $WEB_EXT sign --channel unlisted \
      --source-dir build/firefox --artifacts-dir build/signed \
      --approval-timeout 15
    ver=$(node -p "require('./manifest.json').version")
    mv build/signed/*.xpi "dist/oj-timer-${ver}-firefox.xpi"

- name: 说明本次未签名
  if: env.AMO_JWT_ISSUER == '' || env.AMO_JWT_SECRET == ''
  run: echo "::warning::未配置 AMO_JWT_ISSUER / AMO_JWT_SECRET，本次只发布未签名 zip"
```

凭据通过 `WEB_EXT_API_KEY` / `WEB_EXT_API_SECRET` 或 `--api-key` / `--api-secret` 传入；实现时用 env 形式（`WEB_EXT_API_KEY: ${{ env.AMO_JWT_ISSUER }}`），避免出现在命令行里。

校验和与 Release 附件要能容忍「没有 xpi」的情况：

```bash
cd dist
files=( *.zip )
ls *.xpi >/dev/null 2>&1 && files+=( *.xpi )
sha256sum "${files[@]}" > SHA256SUMS.txt
```

`gh release create` 的参数同样按是否存在 xpi 追加 `dist/*.xpi`。

## 产物约定

| 文件 | 用途 |
| --- | --- |
| `dist/oj-timer-<v>-firefox.zip` | 未签名，只能 `about:debugging` 临时载入 / 开发调试 |
| `dist/oj-timer-<v>-firefox.xpi` | AMO 已签名，正式版 Firefox 可直接安装 |

`web-ext` 的默认产物名由 manifest 的 `name` 推导（形如 `OJ_Timer-<v>.xpi`），必须重命名成上面的约定，否则每次发版名字都在变。

## 凭据获取（一次性）

1. 用准备长期持有该 add-on 的账号登录 addons.mozilla.org。
2. 开发者中心 → Manage API Keys → Generate new credentials，拿到 JWT issuer 与 secret。
3. 仓库 Settings → Secrets and variables → Actions，新建 `AMO_JWT_ISSUER`、`AMO_JWT_SECRET`。
4. 首次成功签名后，add-on 出现在该账号的 Unlisted 列表；后续版本沿用同一个 `gecko.id` 自动归并。

要点：secret 只显示一次，需自行备份；add-on 与账号绑定，凭据丢失后同一个 `gecko.id` 无法迁移到别的账号。

## 失败与降级

- 没有 secrets：跳过签名，输出 `::warning::`，Release 只含 zip。发布不失败。
- 有 secrets 但签名失败：step 失败 → job 失败。这是真实问题，不吞掉。
- AMO 自动验证拒绝：`web-ext sign` 返回错误信息并写进日志；常见原因是版本号重复、manifest 校验失败、数据收集声明与实际行为不一致。
- 同一版本号只能上传一次。重签必须先提升版本号，这条要和 `docs/versioning.md` 的 RC 节奏一起考虑：每个 `-rc.N` 会占用一个 AMO 版本。

## 验证

1. 本地：解包后 `npx --yes web-ext@8 lint --source-dir build/firefox` 必须通过（不需要凭据）。
2. CI 干跑：把「解包 + lint」也加进 `ci.yml`，push / PR 就能提前发现 AMO 不接受的清单问题，而不必等到发版。
3. 首次真实签名后人工验证：从 Release 下载 xpi，装进正式版 Firefox，确认没有「未经验证」提示、版本号与 tag 一致、扩展出现在 `about:addons`。
4. 无凭据场景冒烟：在本地模拟 `env -u AMO_JWT_ISSUER` 跑一遍 shell 片段，确认走的是「未签名」分支且退出码为 0。

## 版本号影响

按 [docs/versioning.md](../versioning.md) 的分类，CI 脚本与发布流程变更不单独升版本：主线仍是 `1.3.2` / `1.3.2-rc.1`，下一次正式发布自动开始产出 xpi。若同期加入新功能，再按规范改成 `1.4.0-rc.1`。

## 配套文档改动

- `README.md:73-86`：Firefox 安装改为「下载 `-firefox.xpi` 直接安装（已由 Mozilla 签名）」，把 `about:debugging` 临时载入降级为开发方式。
- `store/README.md:52-62`：Firefox AMO 小节改为说明签名由 CI 自动完成，并列出首次需要配置的 secrets。
- 新建 `docs/attempts/firefox-signing.md`：记录凭据申请、secrets 配置、本地复现命令、常见报错与处置、web-ext 版本锁定策略。
- `AGENTS.md` 顶部入口加一行，指向上面这篇，方便后续 agent 在动发布流程前先读。

## 回滚

删掉 `release.yml` 里新增的步骤即可回到今天的状态；已发布的 xpi 不受影响（AMO 上的版本不可撤回，但可以停用）。

## 验收标准

1. 打一个 tag 后，Release 里出现 `oj-timer-<v>-firefox.xpi`，且 `SHA256SUMS.txt` 含它的哈希。
2. 未配置 secrets 时发布成功，日志有未签名警告，Release 里只有 zip。
3. `ci.yml` 里的 AMO lint 步骤在 push / PR 上通过。
4. 下载的 xpi 在正式版 Firefox 直接安装，无「未经验证」提示。

## 风险

- `web-ext` 的校验器对 `data_collection_permissions` 的支持取决于版本；若 lint 报未知字段，升级到支持的最新小版本。
- 每次 CI 用 `npx` 拉取 `web-ext`，多 30-60 秒；可接受，必要时加 `actions/cache`。
- 如果 AMO 将来要求列出源码构建步骤（source submission），当前纯 JS 无构建的包应可继续自动通过。