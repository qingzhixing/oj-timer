# 发布正式版时更新 version.json

扩展的「检查更新」不调用 GitHub API，而是读取仓库 `main` 分支根目录的 [version.json](../version.json)。这个文件不进扩展包，发布正式版时必须手动更新；漏改会让所有用户一直看到旧的「最新正式版」。

## 什么时候改

- **只有正式版（`vX.Y.Z`）要改**。RC（`vX.Y.Z-rc.N`）不改：RC 不签名，`release.yml` 也会跳过 `version.json` 校验。
- 当前线上最新正式版是 `1.10.0`；发布下一个正式版时把 `version` 改成对应版本。
- 修改必须和清单版本改动在**同一个提交**里，并且这个提交要被打成正式版标签。

## 文件格式

```json
{
  "version": "1.7.0",
  "published_at": "2026-12-06",
  "html_url": "https://github.com/qingzhixing/oj-timer/releases/tag/v1.7.0"
}
```

- `version`：不带 `v` 前缀的三段式版本，必须等于 `manifest.json` 的 `version`。
- `published_at`：发布日期，`YYYY-MM-DD`；扩展只用来显示。
- `html_url`：该版本 Release 的地址；点「查看更新」时打开它。

## 操作步骤

1. 按 [versioning.md](versioning.md) 改好 `manifest.json` 的 `version` 与 `version-name.txt` 的完整版本、界面、预览和商店文档，跑完验证。
2. 改 `version.json`。可以直接编辑，或用脚本：

   ```bash
   python - <<'PY'
   import json
   p = "version.json"
   data = json.load(open(p, encoding="utf-8"))
   data["version"] = "1.7.0"
   data["published_at"] = "2026-12-06"
   data["html_url"] = "https://github.com/qingzhixing/oj-timer/releases/tag/v1.7.0"
   with open(p, "w", encoding="utf-8", newline="\n") as f:
       json.dump(data, f, ensure_ascii=False, indent=2)
       f.write("\n")
   PY
   ```

3. 本地确认两者一致：

   ```bash
   python -c "import json;print(json.load(open('manifest.json'))['version'], json.load(open('version.json'))['version'])"
   ```

4. 把 `version.json` 和版本号改动一起提交，推送 `main`，等 CI 绿。注意 `1.6.0` → `1.7.0` 这类改动字节数相同，Git 可能认为文件没改；编辑后先 `touch version.json`，再用 `git show :version.json` 确认暂存内容，不要只看 `git status`。
5. 确认 `main` 上的文件已经是新值（带时间戳绕开缓存）：

   ```bash
   curl -s "https://raw.githubusercontent.com/qingzhixing/oj-timer/main/version.json?ts=$(date +%s)"
   ```

6. 在同一个提交上打 annotated tag 并推送。此时 `release.yml` 会检查标签里的清单版本与 `version.json` 是否一致；不一致会直接失败，不会创建 Release。

## 顺序与缓存

- `release.yml` 是在**标签指向的提交**里读 `version.json`，不是读当时的 `main`。所以必须先把更新提交推上 `main`，再在那个提交上打标签。
- 扩展读的是 `main` 的最新内容，标签发布后无需再改 `version.json`，除非发布信息本身写错了。
- `raw.githubusercontent.com` 有 CDN 缓存，推送后可能几分钟才更新；扩展自身用了 `cache: "no-cache"`，但仍可能命中边缘缓存。验证时带 `?ts=` 查询参数。

## 失败处理

- **Release 报错 `version.json 是 1.4.1，与清单 1.5.0 不一致`**：先看 `git show <tag>:version.json`。如果内容仍是旧值，通常是同尺寸改动被 Git 忽略、没进提交（`v1.5.0` 首次打标签就是这样失败的），不是文件没改。补一个提交改好并推送 `main`，再处理标签：已创建 Release 就只能发新补丁版本；确认 `gh release view <tag>` 为 not found（Release 尚未创建、AMO 未上传）时，才可把标签移到修复提交。
- **发布后才发现 `version.json` 写错**：直接在 `main` 上修正并推送即可，不影响已经发布的 tag 和资产；用户下次「检查更新」就会读到正确值，不需要重发版本。
- **改了却仍显示旧版本**：先确认 `main` 的 raw 文件内容，再考虑 CDN 缓存；不要急着改扩展代码。

## 相关

- [versioning.md](versioning.md)：版本规则与完整发布清单。
- [attempts/update-check-403.md](attempts/update-check-403.md)：为什么改成静态文件。
- [.github/workflows/release.yml](../.github/workflows/release.yml)：正式版一致性校验。
