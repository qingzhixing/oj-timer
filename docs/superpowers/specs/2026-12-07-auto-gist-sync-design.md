# Gist 自动同步与下一次同步时间

> 日期：2026-12-07
> 状态：已实现，已验证。
> 决策来源：用户 m03016 选择扩展数据自动同步到 Gist；m03020 要求增加可选同步间隔；m03065 表示独立闹钟和轮询两种方式都行、5/15/30/60 分钟可接受，并要求每次同步后显示下一次同步时间，手动同步也要刷新间隔。

## 目标

1. 设置页的「跨设备同步」增加「自动同步」下拉框：关闭、每 5 分钟、每 15 分钟、每 30 分钟、每 60 分钟，默认关闭。
2. 开启后，在已连接 Gist 且本机有 Token 时，按所选间隔自动执行现有 Gist 同步。
3. 每次自动或手动同步完成后，在同步状态里显示下一次自动同步的时间；手动同步会重新计时，下一次自动同步从手动同步完成时算起。
4. 自动同步失败时复用现有 `sync.lastError` 和状态行，不弹通知；未连接、没有 Token 或正在同步时静默跳过，不制造错误。

## 非目标

- 不改变 Gist 合并、计时器快照、AC 记录、删除记录或 Token 存储逻辑。
- 不新增通知，不自动创建 Gist；自动同步只使用已经连接的 Gist 和已有 Token。
- 不把 Token、Gist ID 或同步配置写进 Gist、设置备份或诊断信息。
- 不改变手动同步按钮的行为，手动同步仍然立即执行。

## 行为对照

| 场景 | 现状 | 改后 |
| --- | --- | --- |
| 自动同步未开启 | 只能手动点同步 | 不创建自动同步闹钟，状态行不显示下次时间 |
| 选择每 15 分钟 | 无此选项 | 15 分钟后自动同步；状态行显示下一次时间 |
| 手动同步完成 | 只更新上次同步时间 | 重新安排下一次自动同步，状态行显示新时间 |
| 自动同步时没有 Token | 无此场景 | 静默跳过，不写 lastError |
| 自动同步时没有连接 Gist | 无此场景 | 静默跳过，不写 lastError |
| 自动同步和手动同步撞车 | 无保护 | 后到的一次返回「同步正在进行中」，不并发写 Gist |
| 自动同步失败 | 手动失败会显示错误 | 同样写 lastError，状态行显示失败原因和下一次时间 |

## 方案

考虑过两种触发方式：

1. 独立 `oj-sync` 闹钟（采用）。设置间隔变化、手动同步完成、同步成功或失败后重建/续期；后台 service worker 休眠时仍能唤醒。代价是要维护闹钟生命周期和下一次时间字段。
2. 复用现有 `oj-poll` 30 秒轮询，按时间差触发。代码少，但同步时机依赖轮询，且需要在每次轮询里判断间隔。

采用独立闹钟：它和轮询职责分离，间隔准确，手动同步刷新间隔也只需重建闹钟。

## 实现

### 1. 设置字段

- `common.js:8-28` 的 `DEFAULT_SETTINGS` 增加 `autoSyncMinutes: 0`。
- 只接受 `0 / 5 / 15 / 30 / 60`；`sanitizeSettings` 对导入值做归一化，非法值回落到 0。
- `common.js:284-292` 的诊断快照 settings 增加 `autoSyncMinutes`。
- 设置备份会自然包含该字段；因为它属于 `DEFAULT_SETTINGS`，现有白名单逻辑不需要额外分支。

### 2. 下一次同步时间

- `common.js:36-42` 的 `SYNC_DEFAULTS` 增加 `nextSyncAt: 0`；`mergeSyncConfig` 按时间戳清洗。
- `nextSyncAt` 只存本机，不进入 Gist payload、设置备份或诊断。
- `disconnectGist()` 清空它。
- 状态行只在自动同步开启且已连接、已有 Token 时显示「下次同步：…」；没有 Token 时显示「自动同步：填写 Token 后生效」，不显示一个假时间。

### 3. 闹钟生命周期（background.js）

- 新增常量 `AUTO_SYNC_ALARM = "oj-sync"` 和间隔校验函数。
- `ensureAutoSyncAlarm(reset)`：
  - 间隔为 0：清除 `oj-sync`，把 `sync.nextSyncAt` 置 0。
  - `reset` 为真，或现有闹钟不存在/周期不一致：创建 `oj-sync`，周期为所选分钟数，`nextSyncAt = now + 分钟数 * 60000`。
  - 否则保留现有闹钟，并用 `alarm.scheduledTime` 校准 `nextSyncAt`，避免 service worker 重启把倒计时重置。
- 调用点：设置保存、设置导入、手动/自动同步完成后、`onInstalled`、`onStartup`、background 顶层。
- 顶层调用只校验不重置，避免打开 popup 或消息唤醒时把 15 分钟倒计时重新拉满。

### 4. 自动同步

- `ext.alarms.onAlarm` 增加 `oj-sync` 分支，调用 `autoGistSync()`。
- `autoGistSync()` 依次检查：间隔 > 0、`sync.gistId` 存在、Token 存在；任一不满足直接返回跳过，不写 `lastError`。
- 通过检查后调用现有 `runGistSync({ token, gistId })`；同步成功后由 `runGistSync` 统一刷新下一次时间。
- `runGistSync` 增加 `syncInFlight` 保护；并发调用返回 `{ ok:false, code:"busy", error:"同步正在进行中" }`，不写 Gist。
- 手动和自动都走 `runGistSync`；每次真正执行完（成功、部分成功或失败）都调用 `ensureAutoSyncAlarm(true)`，所以手动同步会刷新下一次时间。跳过和 busy 不刷新。

### 5. UI

- `popup.html:126-143` 的跨设备同步区块，在 Token/Gist 之后、同步按钮之前增加：
  - 标签「自动同步」；
  - `<select id="autoSync">`，选项：关闭、每 5 分钟、每 15 分钟、每 30 分钟、每 60 分钟；
  - 说明：「仅在已连接 Gist 且本机有 Token 时生效；手动同步会重新计时。」
- `popup.js` 的 `renderSettings` 设置下拉值；change 时调用 `saveSettings({ autoSyncMinutes: Number(value) })`。
- 状态行 `#syncStatus` 的文案：
  - 有错误：`上次同步失败：… · 下次同步：…`（如果已安排）。
  - 有上次同步：`上次同步：… · … · 下次同步：…`。
  - 自动同步开启但未连接：`尚未同步 · 自动同步：连接 Gist 后生效`。
  - 自动同步开启、已连接但没有 Token：`尚未同步 · 自动同步：填写 Token 后生效`。
- 时间格式复用现有 `formatSyncTime`。

## 测试

1. `tests/run-tests.js`：
   - 默认 `autoSyncMinutes === 0`；导入 15 保留；非法值（如 7、负数）回落到 0。
   - 设置 15 后创建周期 15 的 `oj-sync` 闹钟，`sync.nextSyncAt` 约为 now + 15 分钟。
   - 设置 0 后清除闹钟，`nextSyncAt === 0`。
   - 已有同周期闹钟时再次 ensure 不重置 `scheduledTime`；周期改变时重建。
   - 闹钟触发时无 Token / 无 Gist 不调用 GitHub、不写 `lastError`。
   - 闹钟触发且有 Token + Gist 时执行 PATCH，更新 `lastSyncAt` 和 `nextSyncAt`。
   - 手动同步成功后 `nextSyncAt` 从当前时间重新计算，而不是沿用旧倒计时。
   - 并发同步只执行一次，后到者得到 `busy`。
2. `tests/preview.html`：
   - 设置页有自动同步下拉框，默认「关闭」。
   - 选择 15 分钟会发送 `settings:save`。
   - 自动同步开启且已连接、有 Token 时，状态行包含「下次同步：」。
   - 未连接或没有 Token 时，不显示具体下次时间，显示对应提示。
3. 验证命令：`node --check common.js background.js content.js popup.js`、`node tests/run-tests.js`、`python scripts/package.py`。
4. 实现结果（2026-12-07）：`node --check common.js background.js content.js popup.js` 通过；`node tests/run-tests.js` 为 pass=429 fail=0；`tests/preview.html?autosynctest=ready|notoken|nogist` 均输出 `AUTO_SYNC_PASS`，`?synctest=1`、`?synctest=0` 输出 `SYNC_UI_PASS`，`?syncstatustest=1` 输出 `SYNC_STATUS_PASS`；`python scripts/package.py` 退出码 0。

## 风险

- 浏览器可能延迟闹钟：显示的是计划时间，不保证精确到秒；状态行只显示到分钟。
- 同步失败也会刷新下一次时间，避免失败后状态停在过期时间；错误仍会显示。
- 手动同步在自动同步进行中会被拒绝，用户需要等当前同步结束。
- 用户开启自动同步但未填 Token 时容易以为没生效：UI 明确提示「填写 Token 后生效」。
