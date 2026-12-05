# LeetCode 提交查询不能带 titleSlug

状态：已修复并发布于 1.5.2（2026-12-05）。

## 症状

LeetCode 自动 AC 检测在浏览器里弹出「检测出错：HTTP 400」，计时停在暂停状态。用户截图是 `leetcode.cn/problems/string-to-integer-atoi/submissions/762788096/`，页面本身已显示「通过」。

## 根因

中文站没有 `leetcodeHandle` 时，`polling.js` 走登录态 `submissionList` 查询。原查询把 `titleSlug` 放进了 `submissions`：

```
submissionList(questionSlug:$slug,offset:0,limit:20){
  submissions{id status statusDisplay timestamp titleSlug}
}
```

`leetcode.cn/graphql/` 返回 400：

```json
{"errors":[{"message":"Cannot query field \"titleSlug\" on type \"SubmissionDumpNode\"."}]}
```

`SubmissionDumpNode` 只按 `questionSlug` 限定题目，没有 `titleSlug` 字段。公开的 `recentAcSubmissionList` 返回的是另一种节点，才带 `titleSlug`。

## 修复

- `polling.js` 的 `LEETCODE_SUBMISSIONS` 只请求 `id status statusDisplay timestamp`；题目范围由 `questionSlug` 变量保证。
- `leetcodePick` 保留对 `titleSlug` 的过滤，但用 `if (sub.titleSlug && ...)`，缺失字段时自动跳过。
- `tests/run-tests.js` 的 `stubFetch` 把 `options` 传给路由；中文站路由断言查询字符串不含 `titleSlug`，fixture 也去掉该字段。

## 验证

- 同一查询去掉 `titleSlug` 后，`curl -X POST https://leetcode.cn/graphql/` 返回 HTTP 200；带字段时稳定 400。
- `node tests/run-tests.js`：`pass=323 fail=0`，包含新增断言「中文站提交查询不再请求不存在的 titleSlug」。
- 已验证（用户反馈）：1.5.2-rc.1 发布后用户确认「没问题」；1.5.2 正式版沿用同一检测代码。

## 下次不要

- [ ] 不要把 `recentAcSubmissionList` 的字段直接套到 `submissionList`：两者节点类型不同。
- [ ] 不要只改 fixture 不改查询：假服务器不校验 GraphQL schema，测试仍会绿。
- [ ] 不要用 `leetcode.com` 的公开用户名路径排查中文站问题：中文站走的是登录 Cookie 的 `submissionList`。
