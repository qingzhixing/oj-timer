/* OJ Timer — 运行期文案本地化。
   中文文案直接作为 key；英文词典按 key 映射。只支持 en 与 zh-CN，其他语言回退英文。 */
var OJ = (typeof OJ !== "undefined" && OJ) || {};

OJ.i18n = (function () {
  "use strict";

  var EN = {
    "洛谷": "Luogu",
    "牛客": "NowCoder",
    "用户名": "Username",
    "例如 tourist": "e.g. tourist",
    "例如 leetcode": "e.g. leetcode",
    "洛谷 UID": "Luogu UID",
    "数字 UID，如 123456": "Numeric UID, e.g. 123456",
    "牛客 UID": "NowCoder UID",
    "数字 UID，如 93106": "Numeric UID, e.g. 93106",
    "已关闭自动检测，请用“完成”标记 AC。": "Auto-detection is off; use Mark AC to finish manually.",
    "留空使用浏览器登录账号。": "Leave blank to use the signed-in browser account.",
    "填写个人主页里的数字 UID。": "Enter the numeric UID from your profile.",
    "需先在浏览器登录 AcWing。": "Sign in to AcWing in your browser first.",
    "暂不支持自动检测，请用“完成”标记 AC。": "Auto-detection isn't supported yet; use Mark AC to finish manually.",
    "该平台仅支持手动标记 AC": "This platform only supports manual Mark AC",
    "其他": "Other",
    "[链接已隐藏]": "[link hidden]",
    "[邮箱已隐藏]": "[email hidden]",
    "检查结果无法识别": "Unrecognized check result",
    "发现新版本 {tag}": "New version {tag}",
    "（{date}）": " ({date})",
    "当前版本比最新正式版新（最新正式版 {tag}）": "This build is newer than the latest stable release ({tag})",
    "正式版 {tag} 已发布，当前是测试版": "Stable {tag} is released; this build is a pre-release",
    "已是最新（{tag}）": "Up to date ({tag})",
    "刚刚": "Just now",
    "{n} 分钟前": "{n} min ago",
    "{n} 小时前": "{n} h ago",
    "{n} 天前": "{n} d ago",
    "1 个月前": "1 month ago",
    "{h}时": "{h}:00",
    "开始": "Start",
    "开始计时": "Start timer",
    "暂停": "Pause",
    "暂停计时": "Pause timer",
    "继续": "Resume",
    "继续计时": "Resume timer",
    "检测": "Check",
    "检测是否 AC": "Check for AC",
    "完成": "Mark AC",
    "手动标记为 AC": "Mark as AC manually",
    "重置": "Reset",
    "重置计时": "Reset timer",
    "重做": "Redo",
    "清空": "Clear",
    "取消本次计时": "Cancel timer",
    "该平台": "this platform",
    "{platform} 仅支持手动标记 AC": "{platform} only supports manual Mark AC",
    "未开始": "Not started",
    "计时中": "Running",
    "已完成": "Done",
    "自动暂停": "Auto-paused",
    "页面已关闭，已暂停": "Page closed; paused",
    "已暂停": "Paused",
    "后台无响应": "No response from background",
    "检测到 AC，已结束计时": "AC detected; timer stopped",
    "检测出错：{error}": "Check failed: {error}",
    "未知": "unknown",
    "该平台未配置账号": "No account configured for this platform",
    "该平台仅支持手动标记 AC": "This platform only supports manual Mark AC",
    "计时器已停止": "Timer stopped",
    "尚未发现 AC": "No AC detected yet",
    "结果：{state}": "Result: {state}",
    "重置计时？": "Reset timer?",
    "标记为 AC？": "Mark as AC?",
    "取消本次计时？": "Cancel this timer?",
    "当前进度将清零，重置后计时保持暂停。": "Current progress will be cleared; the timer stays paused after reset.",
    "将结束计时并写入 AC 记录。": "This ends the timer and writes an AC record.",
    "这条计时会被删除，且无法恢复。": "This timer will be deleted permanently.",
    "确认操作": "Confirm action",
    "确认": "Confirm",
    "取消": "Cancel",
    "查看本题记录": "View problem records",
    "本题记录": "Problem records",
    "立即检测一次": "Check now",
    "手动标记 AC": "Mark AC manually",
    "本题": "This problem",
    "还没有 AC 记录": "No AC records yet",
    "{n} 次 AC · 最快 {time}": "{n} AC · fastest {time}",
    "还有 {n} 条更早记录_one": "{n} more earlier record",
    "还有 {n} 条更早记录_other": "{n} more earlier records",
    "还有 {n} 条更早记录": "More earlier records: {n}",
    "已取消本次计时": "This timer was cancelled",
    "洛谷仅支持手动标记 AC": "Luogu only supports manual Mark AC",
    "尚未发现 AC（当前：{text}）": "No AC detected yet (current: {text})",
    "尚未发现 AC（页面尚未显示评测结果）": "No AC detected yet (the page has not shown a verdict)",
    "（当前不可用）": " (unavailable)",
    "已完成 · {duration} · 已记录": "Done · {duration} · recorded",
    "AC 检测失败：{error}": "AC check failed: {error}",
    "未知错误": "unknown error",
    "{message}，无法自动检测 AC": "{message}; automatic AC detection is unavailable",
    "未填写 Codeforces 用户名": "Codeforces username is not set",
    "Codeforces API 返回异常": "Codeforces API returned an error",
    "AtCoder 未登录：请先在浏览器登录 AtCoder 再试": "AtCoder is not signed in: sign in to AtCoder in your browser and try again",
    "未填写 AtCoder 用户名": "AtCoder username is not set",
    "AtCoder API 返回异常": "AtCoder API returned an error",
    "LeetCode 接口返回异常": "LeetCode API returned an error",
    "牛客竞赛状态接口不可用（请先在浏览器登录牛客并加入比赛）": "NowCoder contest status API unavailable (sign in to NowCoder in your browser and join the contest)",
    "牛客竞赛返回内容无法解析": "Could not parse the NowCoder contest response",
    "未填写牛客 UID": "NowCoder UID is not set",
    "牛客 UID 必须是纯数字（个人主页链接里的数字）": "NowCoder UID must be numeric (the number in the profile link)",
    "牛客提交列表需要登录（请先在浏览器登录牛客）": "NowCoder submissions require sign-in (sign in to NowCoder in your browser)",
    "牛客返回页面无法解析（可能需要登录）": "Could not parse the NowCoder page (you may need to sign in)",
    "AcWing 需要先在浏览器登录，且题目需在公开题库中": "Sign in to AcWing in your browser; the problem must also be in the public problem set",
    "只有已完成的计时可以重做": "Only completed timers can be redone",
    "用时 {duration}": "Time {duration}",
    "已删除计时": "Timer deleted",
    "删除失败": "Delete failed",
    "已完成 · 已写入记录": "Done · record saved",
    "打开题目": "Open problem",
    " · 检测异常": " · check failed",
    "编辑这条计时的用时": "Edit this timer's time",
    " · 手动标记": " · manual",
    "本题历史最快": "Fastest time for this problem",
    "编辑这条记录的用时": "Edit this record's time",
    "删除这条记录": "Delete this record",
    "已删除记录": "Record deleted",
    "点击编辑当前用时": "Click to edit current time",
    "{n} 个": "{n} active",
    "还没有解题计时": "No problem timers yet",
    "{n} 条": "{n} records",
    "还没有记录，先去 AC 一题吧": "No records yet — go solve a problem!",
    "已绑定，点击复制 Gist 链接": "Connected — click to copy the Gist link",
    "已储存 Token 到本地": "Token saved locally",
    "未找到本机 Token，请重新输入": "No local token found; enter it again",
    "只保存在本机，不上传 GitHub": "Stored locally only; never uploaded to GitHub",
    "版本 {name}": "Version {name}",
    "切换到明细": "Switch to details",
    "切换到统计": "Switch to statistics",
    "在记录页统计中显示 {name}": "Show {name} in history statistics",
    "自动计时": "Auto timer",
    "该平台只支持手动开始与手动标记": "This platform only supports manual start and manual mark",
    "进入题目页时自动开始计时": "Start timing automatically when entering a problem page",
    "已保存": "Saved",
    "已导出诊断信息": "Diagnostics exported",
    "检查中…": "Checking…",
    "查看更新": "View update",
    "检查失败，请稍后重试": "Check failed; try again later",
    "检查失败：请求超时": "Check failed: request timed out",
    "检查失败：网络不可达": "Check failed: network unreachable",
    "检查失败：GitHub 拒绝访问（{code}）": "Check failed: GitHub denied access ({code})",
    "检查失败：HTTP {code}": "Check failed: HTTP {code}",
    "检查失败：未找到发布信息": "Check failed: release info not found",
    "检查失败：版本信息异常": "Check failed: invalid version info",
    "打开 Releases": "Open Releases",
    "已复制 Gist 链接": "Gist link copied",
    "复制失败": "Copy failed",
    "OPEN JUDGE · 解题计时器": "OPEN JUDGE · PROBLEM TIMER",
    "面板切换": "Switch panel",
    "当前": "Now",
    "当前题目": "Current problem",
    "记录": "History",
    "最近 AC": "Recent AC",
    "设置": "Settings",
    "打开任意题目页，这里会显示大号计时器": "Open any problem page to show the large timer here",
    "重新计时？当前进度将清零": "Restart timer? Current progress will be cleared",
    "显示统计视图": "Show statistics",
    "明细": "Details",
    "统计": "Stats",
    "正在解题": "In progress",
    "统计平台切换": "Switch statistics platform",
    "时间范围": "Time range",
    "统计时间范围": "Statistics time range",
    "24 小时": "24 hours",
    "3 天": "3 days",
    "7 天": "7 days",
    "14 天": "14 days",
    "30 天": "30 days",
    "3 个月": "3 months",
    "半年": "6 months",
    "1 年": "1 year",
    "全部": "All",
    "AC 次数": "AC count",
    "总用时": "Total time",
    "平均用时": "Average time",
    "OJ 入口": "OJ sites",
    "关闭后停止计时并从统计中隐藏，已有记录保留。": "When off, timing stops and the site is hidden from statistics; existing records are kept.",
    "平台账号": "Platform accounts",
    "计时与通知": "Timer & notifications",
    "切到后台自动暂停": "Auto-pause in background",
    "关闭": "Off",
    "1 分钟": "1 min",
    "3 分钟": "3 min",
    "5 分钟": "5 min",
    "10 分钟": "10 min",
    "30 分钟": "30 min",
    "显示悬浮计时胶囊": "Show floating timer pill",
    "AC 时弹出系统通知": "System notification on AC",
    "计时与记录": "Timer & records",
    "导出计时数据": "Export timer data",
    "复制计时数据": "Copy timer data",
    "导入计时数据": "Import timer data",
    "不含设置；导入按题目和开始时间合并。": "No settings; import merges by problem and start time.",
    "设置备份": "Settings backup",
    "导出设置": "Export settings",
    "复制设置": "Copy settings",
    "导入设置": "Import settings",
    "不含 Token 与凭据；导入会覆盖当前设置。": "No tokens or credentials; import overwrites current settings.",
    "跨设备同步": "Cross-device sync",
    "GitHub Token": "GitHub Token",
    "Gist ID 或链接": "Gist ID or URL",
    "留空会自动创建 secret gist": "Leave empty to create a secret gist automatically",
    "同步创建 Gist 后可打开": "Available after a Gist is created by sync",
    "在 GitHub 打开 Gist": "Open Gist on GitHub",
    "自动同步": "Auto sync",
    "每 5 分钟": "Every 5 min",
    "每 15 分钟": "Every 15 min",
    "每 30 分钟": "Every 30 min",
    "每 60 分钟": "Every 60 min",
    "同步": "Sync",
    "断开": "Disconnect",
    "合并 AC、进行中计时、设置与难度缓存；云端只保留最近 3000 条 AC，不含 Token 与凭据。": "Sync merges AC records, active timers, settings, and difficulty cache; the cloud keeps only the latest 3000 AC records, without tokens or credentials.",
    "合并 AC、进行中计时、设置与难度缓存；云端只保留最近 3000 条 AC，不含 Token 与凭据；公开 Gist 会让同步内容可见。": "Sync merges AC records, active timers, settings, and difficulty cache; the cloud keeps only the latest 3000 AC records, without tokens or credentials; a public Gist makes synced content visible.",
    "公开或私有仓库均可：同步文件含账号、计时与设置，公开仓库会暴露这些内容；保存本机配额内完整 AC 记录（备份仍只保留最近 3000 条）；Token 需要该仓库 Contents 读写权限。": "Public or private repositories both work: the sync file includes accounts, timers, and settings, and a public repository exposes them; all AC records within the local quota are stored (backups still keep only the latest 3000); the token needs read/write Contents permission for the repository.",
    "云端存储方式": "Cloud storage",
    "Gist": "Gist",
    "GitHub 仓库": "GitHub repository",
    "仓库": "Repository",
    "owner/repo，例如 owner/oj-timer-data": "owner/repo, e.g. owner/oj-timer-data",
    "同步仓库后可打开": "Available after the repository is connected",
    "在 GitHub 打开仓库": "Open repository on GitHub",
    "已绑定，点击复制仓库链接": "Connected — click to copy the repository link",
    "已复制仓库链接": "Repository link copied",
    "自动同步：连接 GitHub 仓库后生效": "Auto sync: takes effect after a GitHub repository is connected",
    "正在切换存储方式…": "Switching storage…",
    "断开 Gist 同步": "Disconnect Gist sync",
    "断开仓库同步": "Disconnect repository sync",
    "已断开：仓库绑定与本机 Token 已清除": "Disconnected: repository binding and local token cleared",
    "本机已存 {n} 条 AC 记录，已超过备份保留上限 {limit} 条：更早的记录不再进入备份，最近的记录写入时也可能被浏览器存储配额挤掉。可以先归档旧记录再清理。": "This device holds {n} AC records, exceeding the backup retention limit of {limit}: older records no longer join backups, and new records may be dropped by the browser storage quota. Archive old records first, then clean up.",
    "反馈与诊断": "Feedback & diagnostics",
    "导出诊断信息": "Export diagnostics",
    "反馈问题": "Report an issue",
    "不含账号、Token、Gist、题目标题或链接；反馈时请描述复现步骤。": "No accounts, tokens, Gists, problem titles, or links; describe the steps to reproduce when reporting.",
    "项目信息": "About",
    "在 OJ 题目页自动计时，AC 后记录每题用时": "Times problems automatically on OJ pages and records each solve after AC",
    "打开 GitHub 仓库": "Open GitHub repository",
    "检查更新": "Check for updates",
    "界面字体：中文 MiSans（小米） · 英文 OPPO Sans": "Interface fonts: MiSans (Xiaomi) for Chinese · OPPO Sans for English",
    "拖入 .json 文件": "Drop a .json file",
    "也可以在下方的输入框粘贴文件内容": "Or paste the file contents into the box below",
    "备份 JSON": "Backup JSON",
    "在这里粘贴备份 JSON": "Paste backup JSON here",
    "确认导入": "Import",
    "编辑用时": "Edit time",
    "小时": "Hours",
    "分钟": "Minutes",
    "秒": "Seconds",
    "时": "h",
    "分": "m",
    "时、分、秒": "Hours, minutes, seconds",
    "确定": "Apply",
    "自动同步：连接 Gist 后生效": "Auto sync: takes effect after a Gist is connected",
    "自动同步：填写 Token 后生效": "Auto sync: takes effect after a Token is entered",
    "下次同步：{time}": "Next sync: {time}",
    "上次同步失败：{error}": "Last sync failed: {error}",
    "上次同步：{time}": "Last sync: {time}",
    "同步信息：{summary}": "Sync info: {summary}",
    "尚未同步": "Not synced yet",
    "本机 AC 记录已达浏览器存储配额上限，最早的记录被丢弃；建议先导出备份再清理旧记录。": "Local AC records reached the browser storage quota; the oldest records were dropped. Export a backup and clean up old records.",
    "云端 Gist 已接近 1 MB 上限：云端只保留最近 {limit} 条记录，请先导出备份，并考虑换用 GitHub 仓库同步。": "The cloud Gist is near the 1 MB limit: only the latest {limit} records are kept. Export a backup and consider switching to GitHub repository sync.",
    "云端 Gist 已用掉八成体积预算：只同步最近 {limit} 条 AC 记录，建议换用 GitHub 仓库同步。": "The cloud Gist has used 80% of its size budget: only the latest {limit} AC records are synced. Consider switching to GitHub repository sync.",
    "同步中…": "Syncing…",
    "已合并本地，但上传失败：{error}": "Merged locally, but upload failed: {error}",
    "同步失败：{error}": "Sync failed: {error}",
    "同步失败": "Sync failed",
    "正在断开…": "Disconnecting…",
    "断开失败": "Disconnect failed",
    "已断开：Gist 绑定与本机 Token 已清除": "Disconnected: Gist binding and local token cleared",
    "格式不正确：时、分、秒各输入两位数，上限 99:59:59。": "Invalid format: enter two digits for hours, minutes and seconds, up to 99:59:59.",
    "已更新用时": "Time updated",
    "保存用时失败": "Failed to save time",
    "已更新记录用时": "Record time updated",
    "全部平台": "All platforms",
    "{name} · 拖动排序": "{name} · drag to reorder",
    "独立题目 {problems} · 当前连续 {days} 天": "{problems} unique problems · {days}-day current streak",
    "按小时": "Hourly",
    "按天": "Daily",
    "按周": "Weekly",
    "按月": "Monthly",
    " · 最近 24 个月": " · last 24 months",
    "这个时间窗内还没有 AC": "No AC in this time window",
    "平台分布": "Platform distribution",
    "{label}：{count} 次 · {duration}": "{label}: {count} · {duration}",
    "{count} 次 · {duration}": "{count} · {duration}",
    "这个平台在这段时间还没有 AC": "No AC on this platform in this period",
    "暂无可导出的计时数据": "No timer data to export",
    "已下载计时数据": "Timer data downloaded",
    "归档旧记录": "Archive old records",
    "本机已存 {n} 条 AC 记录，已超过同步与备份保留上限 {limit} 条：更早的记录不再参与同步和备份，最近的记录写入时也可能被浏览器存储配额挤掉。可以先归档旧记录再清理。": "This device holds {n} AC records, exceeding the sync and backup retention limit of {limit}: older records no longer join sync or backups, and new records may be dropped by the browser storage quota. Archive old records first, then clean up.",
    "同步只包含最近 {n} 条 AC 记录，更早的 {m} 条只保存在本机；需要保留请先「导出计时数据」。": "Sync only covers the most recent {n} AC records; the older {m} stay on this device only. Export timer data first to keep them.",
    "本机记录 {n} 条，接近同步上限 {limit} 条：超出后更早的记录不会进入 Gist。": "This device holds {n} records, close to the sync limit of {limit}: older records will not reach the Gist.",
    "没有超出 {limit} 条的旧记录可归档": "No old records beyond the {limit} limit to archive",
    "已归档 {n} 条旧记录": "Archived {n} old records",
    "暂无可复制的计时数据": "No timer data to copy",
    "已复制计时数据，可直接粘贴导入": "Timer data copied; paste it to import",
    "复制计时数据失败": "Failed to copy timer data",
    "已下载设置": "Settings downloaded",
    "已复制设置，可直接粘贴导入": "Settings copied; paste them to import",
    "复制设置失败": "Failed to copy settings",
    "导出分析数据": "Export analysis data",
    "下载分析数据": "Download analysis data",
    "复制分析数据": "Copy analysis data",
    "60 天": "60 days",
    "90 天": "90 days",
    "不含设置、账号或凭据，可直接交给 AI 分析。": "No settings, accounts, or credentials; the file can be given directly to an AI.",
    "已下载分析数据": "Analysis data downloaded",
    "已复制分析数据，可直接粘贴给 AI": "Analysis data copied; paste it to an AI",
    "复制分析数据失败": "Failed to copy analysis data",
    "导出分析数据失败": "Failed to export analysis data",
    "文件太大，请选择 4 MB 以内的 JSON": "File too large; choose a JSON file under 4 MB",
    "读取文件失败，请重试": "Failed to read the file; try again",
    "导入设置": "Import settings",
    "把由 OJ Timer 导出的设置 JSON 文件拖到窗口里，或直接粘贴内容。导入会覆盖当前设置，不影响计时和 AC 记录。": "Drop the settings JSON exported by OJ Timer into this window, or paste its contents. Import overwrites current settings and does not affect timers or AC records.",
    "把由 OJ Timer 导出的计时数据 JSON 文件拖到窗口里，或直接粘贴内容。导入按题目和开始时间合并：开始时间相同保留本地，不同则另存为新计时；运行中的计时转为暂停。": "Drop the timer data JSON exported by OJ Timer into this window, or paste its contents. Import merges by problem and start time: the same start time keeps the local entry, a different one is added as a new timer; running timers become paused.",
    "备份格式不正确": "Invalid backup format",
    "将覆盖当前设置，计时和 AC 记录不变。": "Current settings will be overwritten; timers and AC records are unchanged.",
    "识别到旧版 AC 记录备份：": "Legacy AC record backup detected: ",
    "备份中有 {timers} 条计时、{history} 条 AC 记录。": "Backup contains {timers} timers and {history} AC records.",
    "导入中…": "Importing…",
    "已导入设置": "Settings imported",
    "已导入 {timers} 条计时、{history} 条 AC 记录": "Imported {timers} timers and {history} AC records",
    "，跳过 {count} 条": ", skipped {count}",
    "导入失败": "Import failed",
    "备份内容不是有效 JSON": "Backup content is not valid JSON",
    "这不是 OJ Timer 备份": "This is not an OJ Timer backup",
    "请选择计时数据备份": "Select a timer data backup",
    "请选择设置备份": "Select a settings backup",
    "备份版本过新，请先更新扩展": "Backup version is newer than this extension; update the extension first",
    "设置备份格式不正确": "Settings backup has an invalid format",
    "计时数据备份格式不正确": "Timer data backup has an invalid format",
    "请粘贴备份 JSON": "Paste backup JSON first",
    "备份不是有效 JSON": "Backup is not valid JSON",
    "备份文件格式不正确": "Backup file has an invalid format",
    "不是计时数据备份": "Not a timer data backup",
    "备份缺少计时数据": "Backup is missing timer data",
    "备份缺少 AC 历史": "Backup is missing AC history",
    "已创建 Gist": "Gist created",
    "已创建仓库同步文件": "Repository sync file created",
    "已采用远端设置": "Applied remote settings",
    "新增 {n} 个进行中的计时器": "Timers added: {n}",
    "更新 {n} 个进行中的计时器": "Timers updated: {n}",
    "清理 {n} 个已结束的计时器": "Ended timers cleaned: {n}",
    "跳过 {n} 个损坏计时器": "Corrupt timers skipped: {n}",
    "已切换到远端当前题目": "Switched to remote current problem",
    "新增 {n} 条 AC": "AC added: {n}",
    "更新 {n} 条 AC": "AC updated: {n}",
    "删除 {n} 条 AC": "AC deleted: {n}",
    "跳过 {n} 条损坏记录": "Corrupt records skipped: {n}",
    "已是最新": "Up to date",
    "共 {n} 个进行中": "Active timers: {n}",
    "共 {n} 条 AC": "AC records: {n}",
    "新增 {n} 条难度缓存": "Difficulty cache entries added: {n}",
    "更新 {n} 条难度缓存": "Difficulty cache entries updated: {n}",
    "跳过 {n} 条损坏难度缓存": "Corrupt difficulty cache entries skipped: {n}",
    "共 {n} 条难度缓存": "Difficulty cache entries: {n}",
    "OJ Timer 跨设备同步（secret gist）": "OJ Timer cross-device sync (secret gist)",
    "GitHub 请求失败（HTTP {status}）": "GitHub request failed (HTTP {status})",
    "Token 无效或已过期": "Token is invalid or expired",
    "Token 没有 Gist 权限，或触发了 GitHub 限流": "Token lacks Gist permission, or hit GitHub rate limiting",
    "Gist 不存在或无权访问": "Gist does not exist or access is denied",
    "Gist 数据被 GitHub 拒绝": "GitHub rejected the Gist data",
    "GitHub 服务暂时不可用（HTTP {status}）": "GitHub service is temporarily unavailable (HTTP {status})",
    "GitHub 请求超时": "GitHub request timed out",
    "网络不可达": "Network unreachable",
    "读取 GitHub 响应失败": "Failed to read GitHub response",
    "Gist 里没有 {file}": "Gist has no {file}",
    "Gist 文件过大，GitHub 只返回了片段": "Gist file is too large; GitHub returned only a truncated copy",
    "Gist 同步文件是空的": "Gist sync file is empty",
    "Gist 同步文件不是有效 JSON": "Gist sync file is not valid JSON",
    "Gist 同步文件格式不正确": "Gist sync file has an invalid format",
    "Gist 数据版本过新，请先更新扩展": "Gist data version is newer than this extension; update the extension first",
    "Gist 设置数据格式不正确": "Gist settings data has an invalid format",
    "Gist 同步文件缺少 AC 记录": "Gist sync file is missing AC history",
    "Gist 同步文件删除记录格式不正确": "Gist sync file has invalid deletion records",
    "Gist 同步文件已删除计时器格式不正确": "Gist sync file has invalid deleted timer records",
    "Gist 计时器数据格式不正确": "Gist timer data has an invalid format",
    "Gist 当前题目数据格式不正确": "Gist current problem data has an invalid format",
    "Gist 难度缓存格式不正确": "Gist difficulty cache has an invalid format",
    "Gist 难度缓存版本过新，请先更新扩展": "Gist difficulty cache version is newer than this extension; update the extension first",
    "GitHub 没有返回 Gist ID": "GitHub did not return a Gist ID",
    "找不到这个 Gist，可能已删除；请检查 ID，或清空后重新创建": "This Gist was not found and may have been deleted; check the ID, or clear it and create a new one",
    "这个 Gist 是公开的，请换成 secret Gist": "This Gist is public; use a secret Gist instead",
    "仓库地址格式不正确": "Repository address has an invalid format",
    "仓库不存在或无权访问": "Repository does not exist or access is denied",
    "Token 没有仓库读写权限，或触发了 GitHub 限流": "Token lacks repository read/write permission, or hit GitHub rate limiting",
    "GitHub 限流，请稍后再试": "GitHub rate limit reached; try again later",
    "GitHub 拒绝了仓库同步请求": "GitHub rejected the repository sync request",
    "GitHub 没有返回仓库信息": "GitHub did not return repository information",
    "GitHub 没有返回提交信息": "GitHub did not return commit information",
    "GitHub 没有返回文件内容": "GitHub did not return file content",
    "远端仓库在同步期间被更新，请重试": "The remote repository was updated during sync; try again",
    "同步正在进行中": "Sync is already in progress",
    "同步进行中，请稍后再切换": "Sync is in progress; try switching again later",
    "仓库同步文件是空的": "Repository sync file is empty",
    "仓库同步文件不是有效 JSON": "Repository sync file is not valid JSON",
    "仓库同步文件格式不正确": "Repository sync file has an invalid format",
    "仓库设置数据格式不正确": "Repository settings data has an invalid format",
    "仓库同步文件缺少 AC 记录": "Repository sync file is missing AC history",
    "仓库同步文件删除记录格式不正确": "Repository sync file has invalid deletion records",
    "仓库同步文件已删除计时器格式不正确": "Repository sync file has invalid deleted timer records",
    "仓库计时器数据格式不正确": "Repository timer data has an invalid format",
    "仓库当前题目数据格式不正确": "Repository current problem data has an invalid format",
    "仓库难度缓存格式不正确": "Repository difficulty cache has an invalid format",
    "请先填写 GitHub Token": "Enter a GitHub Token first",
    "界面语言": "Interface language",
    "自动": "Auto",
    "clist 难度": "clist Difficulty",
    "启用 clist 难度标注": "Show clist difficulty ratings",
    "clist 凭据": "clist credential",
    "粘贴 用户名:API Key": "Paste username:API Key",
    "已保存（{username}），清除凭据后可重新设置": "Saved ({username}); clear the credential to set it again",
    "已保存，清除凭据后可重新设置": "Saved; clear the credential to set it again",
    "保存": "Save",
    "清除凭据": "Clear credentials",
    "清除缓存": "Clear cache",
    "在 clist.by 登录后粘贴「用户名:API Key」或整段 ApiKey 凭据；保存后锁定，更换时先点「清除凭据」。": "In clist.by, paste 'username:API Key' or a full ApiKey credential; the field locks after saving — click 'Clear credentials' before replacing it.",
    "凭据只保存在本机，不进入备份、同步、诊断或分析数据；难度缓存随主动同步写入。": "Credentials stay on this device and are excluded from backups, sync, diagnostics, and analysis data; cached ratings sync when you choose to sync.",
    "clist 未启用": "clist is off",
    "clist 待填写凭据": "clist is waiting for a credential",
    "clist 已就绪": "clist is ready",
    "clist 认证失败，请清除凭据后重新粘贴完整凭据（用户名:API Key）": "clist authentication failed; clear the credential, then paste the full credential again (username:API Key)",
    "无法识别用户名，请粘贴「用户名:API Key」或整段 ApiKey 凭据": "Could not find a username; paste 'username:API Key' or the full ApiKey credential",
    "凭据缺少 API Key，请按「用户名:API Key」粘贴": "Credential is missing the API Key; paste it as 'username:API Key'",
    "请先粘贴 clist 凭据": "Paste a clist credential first",
    "clist 限流暂停至 {time}": "clist rate-limited until {time}",
    "clist 最近错误：{error}": "clist last error: {error}",
    "clist 缓存：已评分 {rated}，未收录 {unrated}": "clist cache: {rated} rated, {unrated} unrated",
    "认证失败": "Authentication failed",
    "请求过于频繁": "Too many requests",
    "响应格式异常": "Unexpected response format",
    "服务端错误（{code}）": "Server error ({code})",
    "保存失败": "Save failed",
    "清除失败": "Clear failed",
    "编辑": "Edit",
    "编辑题目信息": "Edit problem info",
    "编辑这条计时": "Edit this timer",
    "编辑这条记录": "Edit this record",
    "网站": "Site",
    "题号": "Problem ID",
    "题目名称": "Problem name",
    "clist 评分": "clist rating",
    "1–10000，留空清除": "1–10000, leave blank to clear",
    "同步修改计时器绑定的题目": "Also update the problem bound to the timer",
    "请选择网站": "Choose a site",
    "题号不能为空": "Problem ID is required",
    "题目名称不能为空": "Problem name is required",
    "clist 评分必须是 1–10000 的整数": "clist rating must be an integer from 1 to 10000",
    "保存失败：{error}": "Save failed: {error}",
    "已更新": "Updated",
    "未知的网站": "Unknown site",
    "题号格式不正确，无法推导题目": "Invalid problem ID for that site",
    "目标题目已有计时器": "Another timer already exists for that problem",
  };

  function normalize(lang) {
    var s = String(lang || "").toLowerCase().replace(/_/g, "-");
    if (s === "zh" || s === "zh-cn" || s === "zh-hans" || s === "zh-sg" || s.indexOf("zh-hans-") === 0) {
      return "zh-CN";
    }
    return "en";
  }

  function detect() {
    if (typeof window !== "undefined" && window.__OJ_LOCALE__) {
      return normalize(window.__OJ_LOCALE__);
    }
    var api = null;
    if (typeof browser !== "undefined" && browser && browser.i18n) api = browser.i18n;
    else if (typeof chrome !== "undefined" && chrome && chrome.i18n) api = chrome.i18n;
    var lang = "";
    try {
      if (api && typeof api.getUILanguage === "function") lang = api.getUILanguage();
    } catch (e) {}
    if (!lang && typeof navigator !== "undefined") lang = navigator.language || "";
    return normalize(lang);
  }

  var PREFERENCE = "auto";
  var LOCALE = detect();
  var PLATFORM_SOURCE = null;

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function format(text, params) {
    if (!params) return text;
    return String(text).replace(/\{(\w+)\}/g, function (m, name) {
      return has(params, name) && params[name] != null ? String(params[name]) : m;
    });
  }

  function message(key, locale) {
    if (locale !== "zh-CN" && has(EN, key)) return EN[key];
    return key;
  }

  function t(key, params) {
    return format(message(key, LOCALE), params);
  }

  function withCount(params, n) {
    var out = {};
    if (params) {
      for (var k in params) {
        if (has(params, k)) out[k] = params[k];
      }
    }
    if (out.n == null) out.n = n;
    return out;
  }

  function tp(key, n, params) {
    if (LOCALE !== "zh-CN") {
      var suffix = n === 1 ? "_one" : "_other";
      if (has(EN, key + suffix)) return format(EN[key + suffix], withCount(params, n));
      if (has(EN, key)) return format(EN[key], withCount(params, n));
      return key;
    }
    return format(key, withCount(params, n));
  }

  function apply(root) {
    var scope = root || (typeof document !== "undefined" ? document : null);
    if (!scope || !scope.querySelectorAll) return;
    var textNodes = scope.querySelectorAll("[data-i18n]");
    for (var i = 0; i < textNodes.length; i++) {
      var el = textNodes[i];
      el.textContent = t(el.getAttribute("data-i18n"));
    }
    var attrs = ["title", "aria-label", "placeholder"];
    for (var a = 0; a < attrs.length; a++) {
      var attr = attrs[a];
      var nodes = scope.querySelectorAll("[data-i18n-" + attr + "]");
      for (var j = 0; j < nodes.length; j++) {
        nodes[j].setAttribute(attr, t(nodes[j].getAttribute("data-i18n-" + attr)));
      }
    }
    var unitNodes = scope.querySelectorAll("[data-i18n-unit]");
    for (var u = 0; u < unitNodes.length; u++) {
      var unitKey = unitNodes[u].getAttribute("data-i18n-unit");
      unitNodes[u].textContent = LOCALE === "zh-CN" ? unitKey : ({ "时": "h", "分": "m", "秒": "s" }[unitKey] || unitKey);
    }
    var labelNodes = scope.querySelectorAll("[data-i18n-label]");
    for (var k = 0; k < labelNodes.length; k++) {
      labelNodes[k].setAttribute("data-label", t(labelNodes[k].getAttribute("data-i18n-label")));
    }
    if (scope === (typeof document !== "undefined" ? document : null) &&
        scope.documentElement) {
      scope.documentElement.lang = LOCALE;
    }
  }

  function capturePlatforms() {
    if (PLATFORM_SOURCE || typeof OJ === "undefined" || !OJ.PLATFORMS) return;
    var P = OJ.PLATFORMS;
    PLATFORM_SOURCE = {};
    for (var id in P) {
      if (!has(P, id)) continue;
      var p = P[id];
      var raw = {};
      if (p.name) raw.name = p.name;
      if (p.short) raw.short = p.short;
      if (p.accountLabel) raw.accountLabel = p.accountLabel;
      if (p.placeholder) raw.placeholder = p.placeholder;
      if (p.hint) raw.hint = p.hint;
      PLATFORM_SOURCE[id] = raw;
    }
  }

  function applyPlatforms() {
    capturePlatforms();
    if (!PLATFORM_SOURCE || typeof OJ === "undefined" || !OJ.PLATFORMS) return;
    var P = OJ.PLATFORMS;
    var zh = LOCALE === "zh-CN";
    for (var id in PLATFORM_SOURCE) {
      if (!has(PLATFORM_SOURCE, id) || !P[id]) continue;
      var p = P[id];
      var raw = PLATFORM_SOURCE[id];
      if (raw.name) p.name = message(raw.name, LOCALE);
      if (raw.accountLabel) p.accountLabel = message(raw.accountLabel, LOCALE);
      if (raw.placeholder) p.placeholder = message(raw.placeholder, LOCALE);
      if (raw.hint) p.hint = message(raw.hint, LOCALE);
      if (raw.short) p.short = id === "nowcoder" ? (zh ? "牛客" : "NC") : message(raw.short, LOCALE);
    }
  }

  function normalizePreference(value) {
    var s = String(value || "").toLowerCase().replace(/_/g, "-");
    if (s === "en" || s.indexOf("en-") === 0) return "en";
    if (s === "zh" || s === "zh-cn" || s === "zh-hans" || s === "zh-sg" || s.indexOf("zh-hans-") === 0) {
      return "zh-CN";
    }
    return "auto";
  }

  function setPreference(pref) {
    PREFERENCE = normalizePreference(pref);
    LOCALE = PREFERENCE === "auto" ? detect() : PREFERENCE;
    applyPlatforms();
    return LOCALE;
  }

  var initPromise = null;
  function init() {
    if (initPromise) return initPromise;
    initPromise = new Promise(function (resolve) {
      var storage = null;
      try {
        if (typeof browser !== "undefined" && browser && browser.storage) storage = browser.storage;
        else if (typeof chrome !== "undefined" && chrome && chrome.storage) storage = chrome.storage;
      } catch (e) {}
      if (!storage || !storage.local || typeof storage.local.get !== "function") {
        resolve(LOCALE);
        return;
      }
      Promise.resolve(storage.local.get({ settings: null })).then(function (raw) {
        var s = raw && raw.settings;
        setPreference(s && typeof s === "object" ? s.language : "auto");
        resolve(LOCALE);
      }).catch(function () { resolve(LOCALE); });
    });
    return initPromise;
  }

  applyPlatforms();

  return {
    t: t,
    tp: tp,
    apply: apply,
    locale: function () { return LOCALE; },
    preference: function () { return PREFERENCE; },
    setPreference: setPreference,
    normalizePreference: normalizePreference,
    init: init,
    normalize: normalize,
    EN: EN
  };
})();
