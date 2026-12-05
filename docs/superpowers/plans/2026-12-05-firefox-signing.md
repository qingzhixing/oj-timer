# Firefox 签名（AMO unlisted）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 打 tag 发布时用官方 `web-ext` 把 Firefox 包提交 AMO unlisted 渠道签名，产出可直接安装的 `.xpi` 并附到 GitHub Release；缺少凭据时发布降级为只发 zip。

**Architecture:** 复用现有单 job 的 `release.yml`，在「打包」之后插入解包 → `web-ext lint` → `web-ext sign` → 重命名 → 计入校验和；凭据从 GitHub Secrets 注入 job 级 `env`，step 用 `if: env.WEB_EXT_API_KEY != ''` 判断是否跳过。`ci.yml` 加一条同样的 lint 门禁，让清单问题在 PR 阶段暴露，而不是等发版。

**Tech Stack:** GitHub Actions（ubuntu-latest）、Node 22、Python 3.12、`web-ext@8`（仅 CI 通过 `npx` 下载）、现有 `scripts/package.py`。

**Spec:** [docs/superpowers/specs/2026-12-05-firefox-signing-design.md](../specs/2026-12-05-firefox-signing-design.md)

## Global Constraints

- 仓库不新增 `package.json`、不加构建步骤；`web-ext` 只在 CI 用 `npx --yes web-ext@8` 下载。
- 不修改 `manifest.json`、`manifest.firefox.json`、`scripts/package.py` 和任何扩展运行期代码。
- 不升版本号：按 [docs/versioning.md](../../versioning.md) 的分类，CI 与发布流程变更不属于版本面，主线保持 `1.3.2` / `1.3.2-rc.1`。
- 产物命名固定为 `dist/oj-timer-<version>-firefox.zip`（未签名）与 `dist/oj-timer-<version>-firefox.xpi`（已签名）。
- 未配置 AMO 凭据时 `release.yml` 必须成功退出（exit 0），只输出 `::warning::`。
- 已发布标签不可移动；本计划只在 `main` 上推进，不创建 tag。
- 验证命令保持项目约定：`node --check common.js polling.js background.js content.js popup.js`、`node tests/run-tests.js`、`python scripts/package.py`。

## Review Focus

- **无凭据路径**：Secret 未设置时 `${{ secrets.X }}` 展开为空串，`if: env.WEB_EXT_API_KEY != ''` 必须为假并跳过签名；若错写成在 `if:` 里直接引用 `secrets`，GitHub 不会报错但条件恒为假，签名永远不跑。
- **无 xpi 的校验和**：`sha256sum dist/*.zip dist/*.xpi` 在 xpi 不存在时 glob 原样传给 sha256sum，命令失败；必须用数组按存在性拼参数。
- **产物改名**：`web-ext` 的默认 xpi 名由 manifest `name` 推导，随版本变动；必须 `mv` 到约定名，否则 Release 附件和文档都跟着漂。
- **重复版本号**：AMO 拒绝同一版本号二次上传；同一 tag 重跑发布会在签名步骤失败，重签必须先升版本。
- **包根结构**：`dist/*-firefox.zip` 里 `manifest.json` 已在包根且是第一个条目；解包后 `--source-dir` 必须指向含 `manifest.json` 的那一层，不是 `dist/`。

## File Structure

| 文件 | 职责 | 动作 |
| --- | --- | --- |
| `.github/workflows/release.yml` | 发布流水线：打包、签名、校验和、建 Release | 修改：新增 3 个 step，改写校验和与 `gh release create` 参数 |
| `.github/workflows/ci.yml` | push / PR 自测 | 修改：新增解包 + AMO lint 两个 step |
| `docs/attempts/firefox-signing.md` | 签名流程的踩坑记录：凭据申请、secrets、本地复现、报错处置 | 新建 |
| `docs/attempts/README.md` | 尝试记录索引 | 修改：目录表加一行，必要时加「先读这里」 |
| `docs/README.md` | 文档总索引 | 修改：开发规范或尝试记录表加一行 |
| `AGENTS.md` | 交接入口 | 修改：发布相关加一行指向新文档 |
| `README.md` | 用户向安装说明 | 修改：Firefox 小节改为优先安装已签名 xpi |
| `store/README.md` | 上架 / 发布核对清单 | 修改：Firefox AMO 小节改为 CI 自动签名 + secrets 配置 |

---

## Task 1: `release.yml` 加入 AMO 签名与产物附件

**Files:**
- Modify: `.github/workflows/release.yml`

**Interfaces:**
- 产出 `dist/oj-timer-<version>-firefox.xpi`；`SHA256SUMS.txt` 每行两字段（哈希 + 文件名），只含 `*.zip` 与存在的 `*.xpi`。
- job 级 `env` 新增 `WEB_EXT_API_KEY`、`WEB_EXT_API_SECRET`、`WEB_EXT`（值为 `web-ext@8`）。

- [ ] **Step 1: 写「先失败」的检查**

在仓库根执行，确认当前工作流还没有签名步骤（期望失败）：

```bash
! grep -q 'web-ext sign' .github/workflows/release.yml
! grep -q 'WEB_EXT_API_KEY' .github/workflows/release.yml
```

两条都应返回 0（`!` 取反后成立）。若有任意一条打印失败信息，说明基线已变，先停下来核对。

- [ ] **Step 2: 加 job 级 env**

在 `release` job 的 `runs-on: ubuntu-latest` 下一行插入：

```yaml
    env:
      WEB_EXT_API_KEY: ${{ secrets.AMO_JWT_ISSUER }}
      WEB_EXT_API_SECRET: ${{ secrets.AMO_JWT_SECRET }}
      WEB_EXT: web-ext@8
```

不要把 secrets 直接写进 step 的 `if:`；GitHub 不允许在 `if` 中引用 `secrets` 上下文，只能经 `env` 中转。

- [ ] **Step 3: 在「打包」之后插入解包与 lint**

```yaml
      - name: 解开 Firefox 包
        run: unzip -q dist/oj-timer-*-firefox.zip -d build/firefox

      - name: 用 AMO 规则校验 Firefox 包
        run: npx --yes "$WEB_EXT" lint --source-dir build/firefox
```

lint 不带 `--warnings-as-errors`：只有 AMO 会拒绝的 error 才失败。

- [ ] **Step 4: 插入签名步骤**

```yaml
      - name: AMO 签名（unlisted）
        if: env.WEB_EXT_API_KEY != '' && env.WEB_EXT_API_SECRET != ''
        run: |
          npx --yes "$WEB_EXT" sign --channel unlisted \
            --source-dir build/firefox --artifacts-dir build/signed \
            --approval-timeout 15
          ver=$(python -c "import json;print(json.load(open('manifest.json'))['version'])")
          mv build/signed/*.xpi "dist/oj-timer-${ver}-firefox.xpi"

      - name: 说明本次未签名
        if: env.WEB_EXT_API_KEY == '' || env.WEB_EXT_API_SECRET == ''
        run: echo "::warning::未配置 AMO_JWT_ISSUER / AMO_JWT_SECRET，本次只发布未签名 zip"
```

`--approval-timeout 15` 单位是分钟（AMO 自动验证偶尔需要重试）。

- [ ] **Step 5: 让校验和与附件容忍缺失 xpi**

把现有 `生成校验和` 步骤替换为：

```yaml
      - name: 生成校验和
        run: |
          cd dist
          files=( *.zip )
          if ls *.xpi >/dev/null 2>&1; then files+=( *.xpi ); fi
          sha256sum "${files[@]}" > SHA256SUMS.txt
          cat SHA256SUMS.txt
```

把 `创建 GitHub Release` 里的 `args=(...)` 改为：

```yaml
          args=(dist/*.zip dist/SHA256SUMS.txt --title "OJ Timer ${GITHUB_REF_NAME}" --generate-notes)
          if ls dist/*.xpi >/dev/null 2>&1; then args+=(dist/*.xpi); fi
```

- [ ] **Step 6: 语法与本地模拟校验**

```bash
bash -n <(sed -n '/name: 生成校验和/,$p' .github/workflows/release.yml | sed '1d' | sed 's/^          //') 2>/dev/null || true
python -c "import yaml,sys; yaml.safe_load(open('.github/workflows/release.yml')); print('yaml ok')"
```

第二条若报 `ModuleNotFoundError: yaml`，改用 `npx --yes js-yaml .github/workflows/release.yml > /dev/null && echo yaml ok`。

再模拟两种校验和场景：

```bash
python scripts/package.py
tmp=$(mktemp -d); cp dist/*.zip "$tmp"; cd "$tmp"
files=( *.zip ); if ls *.xpi >/dev/null 2>&1; then files+=( *.xpi ); fi
sha256sum "${files[@]}" > SHA256SUMS.txt; wc -l < SHA256SUMS.txt   # 期望 2
touch oj-timer-0.0.0-firefox.xpi
files=( *.zip ); if ls *.xpi >/dev/null 2>&1; then files+=( *.xpi ); fi
sha256sum "${files[@]}" > SHA256SUMS.txt; wc -l < SHA256SUMS.txt   # 期望 3
```

- [ ] **Step 7: 提交**

```bash
git add .github/workflows/release.yml
git commit -m "chore: 发布流程加入 Firefox AMO 签名"
```

---

## Task 2: `ci.yml` 加 AMO lint 门禁

**Files:**
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- 在「清单与版本号校验 + 打包」之后、上传产物之前插入两步；lint 失败即 job 失败。

- [ ] **Step 1: 确认基线缺这一步**

```bash
! grep -q 'web-ext' .github/workflows/ci.yml
```

- [ ] **Step 2: 插入步骤**

```yaml
      - name: 解开 Firefox 包
        run: unzip -q dist/oj-timer-*-firefox.zip -d build/firefox

      - name: 用 AMO 规则校验 Firefox 包
        run: npx --yes web-ext@8 lint --source-dir build/firefox
```

- [ ] **Step 3: 本地跑一次 lint（可选，需要网络）**

```bash
python scripts/package.py
rm -rf build/firefox && unzip -q dist/oj-timer-*-firefox.zip -d build/firefox
npx --yes web-ext@8 lint --source-dir build/firefox
```

若报 `data_collection_permissions` 之类的未知字段，把 `web-ext@8` 升到支持该字段的最新小版本，并在 `docs/attempts/firefox-signing.md` 里记下实际版本号。

- [ ] **Step 4: 提交**

```bash
git add .github/workflows/ci.yml
git commit -m "chore: CI 增加 Firefox 包 AMO lint"
```

---

## Task 3: 记录签名流程与凭据申请

**Files:**
- Create: `docs/attempts/firefox-signing.md`
- Modify: `docs/attempts/README.md`（目录表加一行）、`docs/README.md`（尝试记录表加一行）、`AGENTS.md`（顶部入口加一行）

**Interfaces:**
- 新文档按 [docs/attempts/TEMPLATE.md](../attempts/TEMPLATE.md) 的骨架：一句话结论 / 背景 / 尝试过的方案 / 现行方案 / 验证 / 下次不要 / 相关。

- [ ] **Step 1: 写文档**

必须包含以下可核对的事实，不要只写「配置好 secret 即可」：

1. Firefox 48+ 只安装 AMO 签名的扩展；`about:debugging` 临时载入重启即失效。
2. 凭据来源：addons.mozilla.org 开发者中心 → Manage API Keys → Generate new credentials，得到 JWT issuer 与 secret；secret 只显示一次。
3. Secret 名称固定为 `AMO_JWT_ISSUER`、`AMO_JWT_SECRET`；CI 在 job 级映射成 `WEB_EXT_API_KEY` / `WEB_EXT_API_SECRET`（`web-ext` 原生读取这两个变量）。
4. add-on 与账号绑定：`browser_specific_settings.gecko.id` 固定为 `{04a8d881-cea6-42f2-a4ae-cbd6f7ad95f2}`，凭据丢失后同一 id 无法迁移账号。
5. 同一版本号只能上传一次；AMO 上的版本不可删除，只能停用。
6. 本地复现命令（与 CI 等价）：`python scripts/package.py` → 解包 → `npx --yes web-ext@8 lint` → `npx --yes web-ext@8 sign --channel unlisted --source-dir build/firefox --artifacts-dir build/signed`。
7. 常见报错：版本重复、manifest 校验失败、数据收集声明与实际行为不一致、`--approval-timeout` 超时。

- [ ] **Step 2: 索引三处各加一行**

`docs/attempts/README.md` 目录表：

```markdown
| [Firefox 签名](firefox-signing.md) | 签名只能走 AMO；同一版本号不能二次上传。 |
```

`docs/README.md` 尝试记录表同样加一行，措辞一致。

`AGENTS.md` 第一条后追加：

```markdown
- 改发布流程或 Firefox 签名相关配置前，先读 [docs/attempts/firefox-signing.md](docs/attempts/firefox-signing.md)。
```

- [ ] **Step 3: 校验索引没有断链**

```bash
node -e "const fs=require('fs');const p='docs/attempts/firefox-signing.md';console.log(fs.existsSync(p)?'doc ok':'missing')"
grep -c 'firefox-signing.md' docs/attempts/README.md docs/README.md AGENTS.md
```

期望三行都至少为 1。

- [ ] **Step 4: 提交**

```bash
git add docs/attempts/firefox-signing.md docs/attempts/README.md docs/README.md AGENTS.md
git commit -m "docs: 记录 Firefox AMO 签名流程"
```

---

## Task 4: 用户向说明改为安装已签名 xpi

**Files:**
- Modify: `README.md`（安装小节的 Firefox 部分）、`store/README.md`（Firefox AMO 小节与发布前核对表）

- [ ] **Step 1: 改写 `README.md` Firefox 小节**

现状是「解压 + `about:debugging` 临时载入 + 一句『长期使用需要提交 AMO 签名』」。改成：

1. 下载 `oj-timer-<version>-firefox.xpi`，用 Firefox 打开即可安装（已由 Mozilla AMO 签名）。
2. 开发调试才用 `-firefox.zip` + `about:debugging#/runtime/this-firefox` 临时载入，重启失效。
3. 首次打开时 Firefox 会显示数据收集权限提示，接受后功能才完整。

同时保留第 73 行附近「尚未上架 Chrome Web Store / Firefox AMO」的现状说明，但要说明 Firefox 版**可以从 Release 安装已签名版本**。

- [ ] **Step 2: 改写 `store/README.md` Firefox AMO 小节**

把 `- [ ] 上传 dist/oj-timer-1.3.2-firefox.zip` 改成 CI 自动完成的事实，并列出首次发布前要做的一次性准备：

```markdown
- [ ] 首次发布前：在 AMO 开发者中心生成 API key，写入仓库 Secrets `AMO_JWT_ISSUER` / `AMO_JWT_SECRET`
- [ ] Release 里存在 `oj-timer-<version>-firefox.xpi`，且 `SHA256SUMS.txt` 含该行
- [ ] 用正式版 Firefox 安装该 xpi，确认无「未经验证」提示
```

发布前核对表里「两个 zip 都在」保留，另加一条 xpi 存在性检查。

- [ ] **Step 3: 校验文案一致性**

```bash
grep -n 'xpi' README.md store/README.md
grep -n 'about:debugging' README.md
```

确认 README 里不再出现「需要提交 AMO 签名」这类把责任推给用户的措辞。

- [ ] **Step 4: 提交**

```bash
git add README.md store/README.md
git commit -m "docs: Firefox 安装改为已签名 xpi"
```

---

## Task 5: 端到端验证

**Files:** 无改动（只验证）

- [ ] **Step 1: 项目约定验证命令全绿**

```bash
node --check common.js && node --check background.js && node --check content.js && node --check popup.js
node tests/run-tests.js
python scripts/package.py
```

- [ ] **Step 2: 确认包内容没被改动**

```bash
python -c "import zipfile,glob;p=sorted(glob.glob('dist/*-firefox.zip'))[-1];n=zipfile.ZipFile(p).namelist();print(p, len(n));print(n[0]);print([x for x in n if x.startswith(('tests/','scripts/','dist/'))])"
```

期望：第一个条目是 `manifest.json`，第三个列表为空。

- [ ] **Step 3: 无凭据路径冒烟**

本地以空凭据跑一遍签名判断逻辑：

```bash
env -u WEB_EXT_API_KEY -u WEB_EXT_API_SECRET bash -c 'if [ -z "$WEB_EXT_API_KEY" ]; then echo skipped; else echo sign; fi'
```

期望输出 `skipped`。

- [ ] **Step 4: 推送分支，等 CI**

```bash
git push -u origin <branch>
```

在 Actions 里确认 `CI` job 的「用 AMO 规则校验 Firefox 包」通过；`Release` workflow 只在 tag 时触发，不在本任务范围内。

- [ ] **Step 5: 记录验证结果**

把 lint 输出里的 web-ext 版本号与警告数写进 `docs/attempts/firefox-signing.md` 的「验证」小节，再提交：

```bash
git add docs/attempts/firefox-signing.md
git commit -m "docs: 补记 Firefox lint 实测结果"
```

---

## 首次真实签名（需要你本人操作，不属于本计划的代码改动）

1. 在 AMO 生成 API 凭据并写入仓库 Secrets。
2. 按 `docs/versioning.md` 走一次发布：升版本 → 提交 → `git tag -a v<version> -m ...` → push tag。
3. 核对 Release：`oj-timer-<version>-firefox.xpi` 存在、`SHA256SUMS.txt` 含该行、xpi 在正式版 Firefox 可直接安装。
4. 把这次实测（版本、日期、AMO 上出现的版本号）补进 `docs/attempts/firefox-signing.md`。