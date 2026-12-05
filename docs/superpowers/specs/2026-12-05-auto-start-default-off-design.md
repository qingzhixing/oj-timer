# 自动计时默认关闭（1.4.0）

> 日期：2026-12-05
> 决策来源：用户 m00649「改默认为关」；范围与界面在 m00654 / m00657 确认（只影响新安装、胶囊保留手动开始）。

## 目标

新安装的用户进入 OJ 题目页时，**不再自动开始计时**；胶囊仍然出现，显示 `--:--` 与「未开始」，用户手动点「开始」才计时。

已有安装不做迁移：存储里的 `autoStartByPlatform` 原样保留，之前默认 true 的用户行为不变。

## 非目标

- 不覆盖老用户已保存的设置，不写迁移标记。
- 不改轮询、AC 判定、记录与统计逻辑。
- 不改设置页布局，只改默认勾选状态。

## 行为对照

| 场景 | 现状 | 改后 |
| --- | --- | --- |
| 新装用户进入题目页 | 自动开表 | 胶囊显示「未开始」，点「开始」才计时 |
| 新装用户进入已 AC 的题 | 不自动开表 | 不变 |
| 老用户（存过 true） | 自动开表 | 不变 |
| 老用户手动关过某平台 | 不自动开表 | 不变 |
| 设置页「进入题目页时自动开始计时」 | 默认勾选 | 新装默认不勾选 |

## 实现

- `common.js:15-18`：`DEFAULT_SETTINGS.autoStartByPlatform` 六个平台改成 `false`。
- `common.js:1046` 的清洗逻辑 `auto[platform] = !(s.autoStartByPlatform[platform] === false)` 保持不变：显式 false 仍是 false，缺字段经 `mergeSettings` 补成新默认 false。
- `background.js:151` 已经用 `OJ.autoStartFor()` 判定，无需改。
- `content.js:363-367` 在没有 timer 时已经显示 `--:--` 与「未开始」，无需改。
- `tests/preview.html:46` 的样例设置改成 false，让预览与默认一致。

## 测试

在 `tests/run-tests.js` 增加：

1. 新装默认：`OJ.autoStartFor("codeforces", OJ.mergeSettings())` 为 false，六个平台都覆盖。
2. 新装 `hello`：返回 `timer === null`，且没有写 `timers`。
3. 新装手动 `start`：仍然能开表并走完 AC → 历史。

## 版本与发布

按 [docs/versioning.md](../../versioning.md) 属于兼容的功能变更 → MINOR：`1.4.0-rc.1`，正式版 `1.4.0`。版本串替换、截图/素材重建、Release 流程沿用现有脚本。

## 风险

- 用户可能把「不自动开始」当成坏了的 bug：胶囊保留「未开始」与「开始」按钮，并在 README 的安装说明里写清楚新装默认关闭。
- 已安装用户看不到变化，可能以为没生效：文档说明只影响新装。

## 验证

- `node --check common.js background.js content.js popup.js`
- `node tests/run-tests.js`（基线 pass=298，新增 3 条）
- `python scripts/package.py`，确认两个 zip 结构不变
- 新装 xpi 手动打开一道题，确认胶囊显示「未开始」、点开始后计时
