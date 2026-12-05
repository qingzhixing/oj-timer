# 检查更新：GitHub API 403 后改用静态 version.json

状态：已落地；`v1.5.0-rc.1` 已发布并验证真实读取，`v1.5.0` 正式版的一致性校验已实跑通过。

## 一句话结论

未登录的 GitHub API 会按 IP 限流（403/429）；更新检查改读 `main` 的 `version.json`，发布正式版时同步该文件。

## 背景

设置页「检查更新」最初请求 `https://api.github.com/repos/qingzhixing/oj-timer/releases/latest`。用户真实扩展里点按钮只显示「检查失败，请稍后再试」。复现环境是 Chrome for Testing 158 + 未打包扩展，CDP 观察到正常网络下请求返回 200，但受限流时返回 403；错误被统一文案吞掉，看不出原因。

## 尝试过的方案

| # | 方案 | 结果 | 为什么不行 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | GitHub API `releases/latest` | 失败 | 未登录 60 次/小时/IP，403/429 不可控 | CDP 模拟 403 显示「GitHub 拒绝访问（403）」；用户实际遇到 403 |
| 2 | `github.com` 的 Releases Atom / HTML | 放弃 | 用户网络下 12–15 秒超时，扩展无法等待 | `curl https://github.com/qingzhixing/oj-timer` 返回 000 |
| 3 | API + raw 静态文件双源 | 未采用 | 用户要求完全去掉 API 依赖 | ask_user_question 选择「完全改用静态版本文件」 |

## 现行方案

- 主源 `https://raw.githubusercontent.com/qingzhixing/oj-timer/main/version.json`；网络错误、超时、403、429、5xx 时回退 `https://cdn.jsdelivr.net/gh/qingzhixing/oj-timer@main/version.json`（jsDelivr 的 `@main` 实际会 301 到 raw）。
- `version.json` 格式：`{ "version": "1.5.0", "published_at": "2026-12-05", "html_url": "..." }`。`version` 不带 `v`，代码补成 tag。
- 两个清单删除 `optional_host_permissions`；raw.githubusercontent.com 响应带 `Access-Control-Allow-Origin: *`，扩展页直接 fetch 可读，不需要 host 权限。
- 失败提示分类：`timeout` →「请求超时」、`network` →「网络不可达」、`http-403` →「GitHub 拒绝访问（403）」、其他 HTTP →「HTTP xxx」、`bad-release` →「未找到发布信息」。
- 正式版发布前把 `version.json` 的 `version` 改成同一核心版本并推送 `main`；`release.yml` 的「正式版 version.json 必须与清单一致」步骤会校验，RC 跳过。

## 验证

- `node --check popup.js common.js` 通过；`node tests/run-tests.js` 为 `pass=314 fail=0`。
- `tests/preview.html?updatetest=1` 的 stub 改为静态格式后输出 `UPDATE_PASS newer=1 failure=1`。
- CfT + CDP `Fetch` 拦截三条路径：双源成功 →「发现新版本 v9.9.9（2026-12-06）」；主源失败、备用成功 → 同上；双源失败 →「检查失败：网络不可达」。
- 已验证：推送 `main` 后，真实扩展在 CfT 中读取 `https://raw.githubusercontent.com/qingzhixing/oj-timer/main/version.json`，状态为「当前版本比最新正式版新（最新正式版 v1.4.1）」；`v1.5.0-rc.1` 的 Release 为 prerelease，只含两个 zip 与 `SHA256SUMS.txt`，`sha256sum -c` 通过。
- 已验证（v1.5.0，2026-12-05）：发布 workflow 的「正式版 version.json 必须与清单一致」实跑通过（run 47492013654）；首次 tag 因 `version.json` 同尺寸改动没进提交而失败，补提交后重打 tag 才成功。
- 未验证：无。

## 下次不要

- 不要假设 `github.com` 可达；用户网络下 GitHub 主站超时，但 `api.github.com` 与 `raw.githubusercontent.com` 可用。
- 不要在 `fetch` 的异步 catch 里申请可选权限：在 headless / 无手势时 `permissions.request` 不 resolve，UI 会一直停在「检查中…」。
- raw 的 `@main` 有 CDN 缓存，推送 `version.json` 后可能几分钟才生效；发版后立刻点检查更新，读到的可能是旧版本。
- RC 不需要更新 `version.json`；只有正式版才改，避免候选版污染线上判断。
- 不要漏掉 `version.json` 的 git 索引：`1.4.1` → `1.5.0` 字节数相同，`git status` 可能不显示；改完 `touch` 一下并用 `git show :version.json` 确认。

## 相关

- [firefox-signing.md](firefox-signing.md)
- [release-and-git.md](release-and-git.md)
