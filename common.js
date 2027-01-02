/* OJ Timer — 共享工具层（background / content script / popup 共用）。
   不依赖任何构建工具，直接以 <script> / content_scripts / importScripts 加载。 */
var OJ = (function () {
  "use strict";

  var ext = (typeof browser !== "undefined" && browser && browser.runtime) ? browser : chrome;

  var AUTO_SYNC_OPTIONS = [0, 5, 15, 30, 60];

  function normalizeAutoSyncMinutes(value) {
    var n = Number(value);
    return AUTO_SYNC_OPTIONS.indexOf(n) >= 0 ? n : 0;
  }

  function normalizeLanguagePreference(value) {
    var s = String(value || "").toLowerCase().replace(/_/g, "-");
    if (s === "en" || s.indexOf("en-") === 0) return "en";
    if (s === "zh" || s === "zh-cn" || s === "zh-hans" || s === "zh-sg" || s.indexOf("zh-hans-") === 0) {
      return "zh-CN";
    }
    return "auto";
  }

  var DEFAULT_SETTINGS = {
    cfHandle: "",
    atcoderHandle: "",
    luoguUid: "",
    leetcodeHandle: "",
    nowcoderUid: "",
    acwingUid: "",
    autoStartByPlatform: {
      codeforces: false, atcoder: false, luogu: false,
      leetcode: false, nowcoder: false, acwing: false, vjudge: false
    },
    enabledPlatforms: {
      codeforces: false, atcoder: false, luogu: false,
      leetcode: false, nowcoder: false, acwing: false, vjudge: false
    },
    platformOrder: ["codeforces", "atcoder", "luogu", "leetcode", "nowcoder", "acwing", "vjudge"],
    autoPauseMinutes: 5,
    pollSeconds: 10,
    notify: true,
    showPill: true,
    autoSyncMinutes: 0,
    language: "auto"
  };

  /* 跨设备同步配置。Token 单独存放，不进入任何界面快照或备份。 */
  var SYNC_VERSION = 4;
  var SYNC_FILE = "oj-timer-sync.json";
  var SYNC_HISTORY_LIMIT = 3000;
  var SYNC_TIMER_LIMIT = 20;
  var SYNC_DELETED_LIMIT = 1000;
  var SYNC_TIMER_TOMB_LIMIT = 200;
  var SYNC_DEFAULTS = {
    provider: "gist",
    repo: "",
    gistId: "",
    gistUrl: "",
    lastSyncAt: 0,
    lastError: "",
    lastSummary: "",
    lastSummaryData: null,
    nextSyncAt: 0,
    settingsUpdatedAt: 0
  };
  var SYNC_DRAFT_KEY = "syncDraft";

  /* 所有界面共用的存储快照默认值；写入仍然只允许 background。 */
  var STATE_DEFAULTS = {
    timers: {},
    history: [],
    deletedHistory: [],
    deletedTimers: [],
    settings: DEFAULT_SETTINGS,
    ui: {},
    sync: SYNC_DEFAULTS
  };

    /* 历史容量：本机按 storage.local 配额的 70% 存，单条按 200 字节估算；
     Gist 单文件上限 1MB，上传前留 30% 余量触发提醒。 */
  var LOCAL_QUOTA_FALLBACK = 10 * 1024 * 1024;
  var LOCAL_QUOTA_RATIO = 0.7;
  var LOCAL_BYTES_PER_RECORD = 200;
  var GIST_BUDGET_BYTES = 700 * 1024;

  /** 由 storage.local 配额推导本机历史条数上限；配额不可读时按 Chrome 默认 10MB。 */
  function localHistoryLimit(quotaBytes) {
    var quota = Number(quotaBytes);
    if (!isFinite(quota) || quota <= 0) quota = LOCAL_QUOTA_FALLBACK;
    return Math.floor(quota * LOCAL_QUOTA_RATIO / LOCAL_BYTES_PER_RECORD);
  }

  /** 序列化后的 UTF-8 字节数，用来判断 Gist 单文件是否接近 1MB 上限。 */
  function gistPayloadBytes(payload) {
    var text;
    try { text = JSON.stringify(payload) || ""; } catch (e) { return 0; }
    if (typeof TextEncoder === "function") return new TextEncoder().encode(text).length;
    var bytes = 0;
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      if (code < 0x80) bytes += 1;
      else if (code < 0x800) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdbff) { bytes += 4; i++; }
      else bytes += 3;
    }
    return bytes;
  }

  /** Gist 体积档位：达到 80% 预算提醒换同步方式，达到 100% 强提示但不阻断。 */
  function gistBudgetState(bytes, limit) {
    var size = Number(bytes);
    if (!isFinite(size) || size < 0) size = 0;
    var cap = Number(limit);
    if (!isFinite(cap) || cap <= 0) cap = GIST_BUDGET_BYTES;
    if (size >= cap) return "full";
    if (size >= cap * 0.8) return "warn";
    return "ok";
  }
/** 读取所有界面需要的完整快照，并补齐默认值。
   * @returns {Promise<{timers:Object, history:Array, settings:Object, ui:Object, sync:Object}>} */
  function readState() {
    return ext.storage.local.get(STATE_DEFAULTS).then(function (raw) {
      var st = raw || {};
      var settings = mergeSettings(st.settings);
      if (typeof OJ !== "undefined" && OJ.i18n && typeof OJ.i18n.setPreference === "function") {
        OJ.i18n.setPreference(settings.language);
      }
      return {
        timers: st.timers && typeof st.timers === "object" ? st.timers : {},
        history: Array.isArray(st.history) ? st.history : [],
        deletedHistory: Array.isArray(st.deletedHistory) ? st.deletedHistory : [],
        deletedTimers: Array.isArray(st.deletedTimers) ? st.deletedTimers : [],
        settings: settings,
        ui: st.ui && typeof st.ui === "object" ? st.ui : {},
        sync: mergeSyncConfig(st.sync)
      };
    });
  }

  /* 同步输入草稿只保留在浏览器会话内存里，不写入 local 主存储或备份。 */
  function draftStorage() {
    return ext.storage && ext.storage.session ? ext.storage.session : null;
  }

  function readSyncDraft() {
    var area = draftStorage();
    if (!area || typeof area.get !== "function") {
      return Promise.resolve({ token: "", gist: "", repo: "" });
    }
    return Promise.resolve(area.get({ syncDraft: null })).then(function (raw) {
      var d = raw && raw.syncDraft;
      return {
        token: d && typeof d.token === "string" ? d.token : "",
        gist: d && typeof d.gist === "string" ? d.gist : "",
        repo: d && typeof d.repo === "string" ? d.repo : ""
      };
    }).catch(function () {
      return { token: "", gist: "", repo: "" };
    });
  }

  function saveSyncDraft(draft) {
    var area = draftStorage();
    if (!area || typeof area.set !== "function") return Promise.resolve(false);
    var d = draft && typeof draft === "object" ? draft : {};
    var payload = {};
    payload[SYNC_DRAFT_KEY] = {
      token: typeof d.token === "string" ? d.token : "",
      gist: typeof d.gist === "string" ? d.gist : "",
      repo: typeof d.repo === "string" ? d.repo : ""
    };
    return Promise.resolve(area.set(payload)).then(function () { return true; }).catch(function () { return false; });
  }

  function clearSyncDraft() {
    var area = draftStorage();
    if (!area || typeof area.remove !== "function") return Promise.resolve(false);
    return Promise.resolve(area.remove(SYNC_DRAFT_KEY)).then(function () { return true; }).catch(function () { return false; });
  }

  /* 深合并存储里的设置，避免旧版本缺字段时读不到默认值。 */
  function mergeSettings(raw) {
    var base = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    var src = raw && typeof raw === "object" ? raw : {};
    Object.keys(src).forEach(function (k) {
      var v = src[k];
      if (v && typeof v === "object" && !Array.isArray(v) &&
          base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) {
        Object.keys(v).forEach(function (kk) { base[k][kk] = v[kk]; });
      } else if (v !== undefined) {
        base[k] = v;
      }
    });
    base.platformOrder = normalizePlatformOrder(base.platformOrder);
    base.language = normalizeLanguagePreference(base.language);
    return base;
  }

  /* 备份和同步配置清洗用的基础工具；common-backup.js 通过 OJ 复用。 */
  function backupText(value, max) {
    if (value == null) return "";
    return String(value).slice(0, max || 200);
  }

  function backupNumber(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  /** 同步摘要的可重算数据；只保留数字与布尔字段，损坏输入返回 null。 */
  function mergeSummaryData(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var keys = ["created", "createdRepo", "settingsApplied", "timersAdded", "timersUpdated", "timersRemoved", "timersInvalid", "currentApplied", "historyAdded", "historyUpdated", "historyDeleted", "historyInvalid", "timerCount", "historyCount"];
    var out = null;
    keys.forEach(function (k) {
      var v = raw[k];
      if (v == null) return;
      if (!out) out = {};
      if (typeof v === "boolean") {
        out[k] = v;
      } else {
        var n = Number(v);
        if (isFinite(n)) out[k] = n;
      }
    });
    return out;
  }

  /** 同步存储方式：目前支持 Gist 与 GitHub 仓库，未知值回退 Gist。 */
  function normalizeSyncProvider(raw) {
    return String(raw == null ? "" : raw).trim().toLowerCase() === "repo" ? "repo" : "gist";
  }

  /** 仓库输入接受 owner/repo、HTTPS 与 SSH 地址；非法或带额外路径返回空串。 */
  function normalizeSyncRepo(raw) {
    var text = String(raw == null ? "" : raw).trim();
    if (!text || text.length > 300) return "";
    var rest;
    if (/^git@github\.com:/i.test(text)) {
      rest = text.slice("git@github.com:".length);
    } else if (/^https:\/\/github\.com\//i.test(text)) {
      rest = text.slice("https://github.com/".length);
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(text)) {
      return "";
    } else {
      rest = text;
    }
    rest = rest.replace(/[?#].*$/, "").replace(/\/+$/, "");
    var parts = rest.split("/");
    if (parts.length !== 2) return "";
    var owner = parts[0];
    var repo = parts[1];
    if (/\.git$/i.test(repo)) repo = repo.slice(0, -4);
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(owner)) return "";
    if (!/^[A-Za-z0-9._-]+$/.test(repo) || repo === "." || repo === ".." || repo.indexOf("..") >= 0) return "";
    if (owner.length > 39 || repo.length > 100) return "";
    return owner + "/" + repo;
  }

  /** 同步配置只保留已知字段；旧版本没有 sync 时得到全默认值。 */
  function mergeSyncConfig(raw) {
    var src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    var lastSyncAt = backupNumber(src.lastSyncAt, 0);
    var nextSyncAt = backupNumber(src.nextSyncAt, 0);
    var settingsUpdatedAt = backupNumber(src.settingsUpdatedAt, 0);
    return {
      provider: normalizeSyncProvider(src.provider),
      repo: normalizeSyncRepo(src.repo),
      gistId: backupText(src.gistId, 100).trim(),
      gistUrl: backupText(src.gistUrl, 300).trim(),
      lastSyncAt: lastSyncAt > 0 ? Math.floor(lastSyncAt) : 0,
      lastError: backupText(src.lastError, 300).trim(),
      lastSummary: backupText(src.lastSummary, 400).trim(),
      lastSummaryData: mergeSummaryData(src.lastSummaryData),
      nextSyncAt: nextSyncAt > 0 ? Math.floor(nextSyncAt) : 0,
      settingsUpdatedAt: settingsUpdatedAt > 0 ? Math.floor(settingsUpdatedAt) : 0
    };
  }

  /* 每个 OJ 独立决定是否启用；关闭后从平台页隐藏，并停止自动计时。 */
  function platformEnabled(platform, settings) {
    var s = settings || mergeSettings();
    var by = s.enabledPlatforms || {};
    return by[platform] !== false;
  }

  function autoStartFor(platform, settings) {
    var s = settings || mergeSettings();
    var by = s.autoStartByPlatform || {};
    return platformEnabled(platform, s) && by[platform] !== false;
  }

  var PLATFORMS = {
    codeforces: {
      id: "codeforces", name: "Codeforces", short: "CF", color: "#ef4444",
      accountKey: "cfHandle", accountLabel: "用户名", placeholder: "例如 tourist"
    },
    atcoder: {
      id: "atcoder", name: "AtCoder", short: "AT", color: "#0ea5e9",
      accountKey: "atcoderHandle", accountLabel: "用户名", placeholder: "例如 tourist"
    },
    luogu: {
      id: "luogu", name: "洛谷", short: "LG", color: "#22c55e",
      accountKey: "luoguUid", accountLabel: "洛谷 UID", placeholder: "数字 UID，如 123456",
      /* 洛谷风控会拦截检测请求；只保留手动“完成”标记 AC。 */
      autoCheck: false, manualOnly: true,
      hint: "已关闭自动检测，请用“完成”标记 AC。"
    },
    leetcode: {
      id: "leetcode", name: "LeetCode", short: "LC", color: "#d98a1f",
      accountKey: "leetcodeHandle", accountLabel: "用户名", placeholder: "例如 leetcode",
      hint: "留空使用浏览器登录账号。"
    },
    nowcoder: {
      id: "nowcoder", name: "牛客", short: "牛客", color: "#2f8f8a",
      accountKey: "nowcoderUid", accountLabel: "牛客 UID", placeholder: "数字 UID，如 123456",
      hint: "填写个人主页里的数字 UID。"
    },
    acwing: {
      id: "acwing", name: "AcWing", short: "AW", color: "#7d5bb0",
      accountKey: "acwingUid", accountLabel: "AcWing UID", placeholder: "数字 UID，如 93106",
      hint: "需先在浏览器登录 AcWing。"
    },
    vjudge: {
      id: "vjudge", name: "Virtual Judge", short: "VJ", color: "#4a5568",
      /* vjudge 题页靠 JS 渲染，源站 AC 也不在 vjudge 侧体现；只保留手动“完成”。 */
      autoCheck: false, noAccount: true,
      hint: "暂不支持自动检测，请用“完成”标记 AC。"
    }
  };

  /** 平台是否支持网络自动检测；autoCheck === false 的平台只允许手动标记 AC。 */
  function supportsAutoCheck(platform) {
    var meta = PLATFORMS[platform];
    return !meta || meta.autoCheck !== false;
  }

  /** AcWing 提交后页面里的评测状态文案；只把 Accepted 视为通过。 */
  function acwingJudgeStatus(text) {
    var s = String(text == null ? "" : text).trim();
    if (!s) return { state: "pending", text: "" };
    if (/^accepted$/i.test(s)) return { state: "ac", text: s };
    return { state: "pending", text: s };
  }

  /* 平台页排序：丢弃未知/重复项，缺失的平台按内置顺序补到末尾。 */
  function normalizePlatformOrder(order) {
    var canonical = Object.keys(PLATFORMS);
    var out = [];
    (Array.isArray(order) ? order : []).forEach(function (p) {
      if (typeof p === "string" && PLATFORMS[p] && out.indexOf(p) < 0) out.push(p);
    });
    canonical.forEach(function (p) { if (out.indexOf(p) < 0) out.push(p); });
    return out;
  }

  function platformOrder(settings) {
    var s = settings || mergeSettings();
    return normalizePlatformOrder(s.platformOrder);
  }

  function enabledPlatformIds(settings) {
    var s = settings || mergeSettings();
    return platformOrder(s).filter(function (p) { return platformEnabled(p, s); });
  }

  /* 平台页与记录页共用的“正在解题”列表：所有未完成状态，最近开始的排在前面。 */
  function activeTimers(timers) {
    return Object.keys(timers || {}).map(function (k) { return timers[k]; })
      .filter(function (t) {
        return t && (t.status === "running" || t.status === "paused" || t.status === "idle");
      })
      .sort(function (a, b) {
        return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
      });
  }

  /* 记录页按 OJ 汇总已 AC 数量；正在解题在列表中单独展示。 */
  function platformSummary(history) {
    var out = {};
    Object.keys(PLATFORMS).forEach(function (p) {
      out[p] = { ac: 0 };
    });
    (history || []).forEach(function (h) {
      if (h && out[h.platform]) out[h.platform].ac += 1;
    });
    return out;
  }

  /* 诊断导出用：浏览器名称、版本与 UA，只用于排障。 */
  function browserSnapshot() {
    var ua = "";
    try { ua = String((typeof navigator !== "undefined" && navigator.userAgent) || ""); } catch (e) { ua = ""; }
    var name = OJ.i18n.t("其他");
    if (/Edg\//.test(ua)) name = "Edge";
    else if (/Firefox\//.test(ua)) name = "Firefox";
    else if (/Chrome\//.test(ua) || /CriOS\//.test(ua)) name = "Chrome";
    else if (/Safari\//.test(ua)) name = "Safari";
    var m = /(?:Edg|Firefox|Chrome|CriOS|Version)\/([\d.]+)/.exec(ua);
    return { name: name, version: m ? m[1] : "", userAgent: ua };
  }

  /* 诊断文本不保留链接、邮箱和过长内容。 */
  function diagText(value) {
    var t = cleanText(value);
    t = t.replace(/https?:\/\/[^\s]+/gi, OJ.i18n.t("[链接已隐藏]"));
    t = t.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, OJ.i18n.t("[邮箱已隐藏]"));
    if (t.length > 300) t = t.slice(0, 297) + "...";
    return t;
  }

  /** 生成可安全附在 Issue 里的诊断快照。
   * 不输出账号值、Token、Gist ID/链接、仓库地址、题目标题/链接/pid/key。 */
  function diagnosticsSnapshot(raw) {
    var src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    var s = mergeSettings(src.settings);
    var timers = src.timers && typeof src.timers === "object" && !Array.isArray(src.timers)
      ? src.timers : {};
    var history = Array.isArray(src.history) ? src.history : [];
    var sync = mergeSyncConfig(src.sync);
    var now = Number(src.now) > 0 ? Number(src.now) : Date.now();
    var manifest = src.manifest && typeof src.manifest === "object" ? src.manifest : {};
    var version = versionInfo(manifest);
    var browser = src.browser && typeof src.browser === "object" ? src.browser : browserSnapshot();

    var acByPlatform = {};
    Object.keys(PLATFORMS).forEach(function (p) { acByPlatform[p] = 0; });
    history.forEach(function (h) {
      if (h && acByPlatform[h.platform] !== undefined) acByPlatform[h.platform] += 1;
    });

    var statusCounts = {};
    var timerRows = [];
    var errors = [];
    Object.keys(timers).forEach(function (key) {
      var t = timers[key];
      if (!t || !t.platform) return;
      var row = {
        platform: String(t.platform),
        status: String(t.status || "idle"),
        durationMs: Math.max(0, Math.round(Number(elapsedMs(t, now)) || 0)),
        lastError: t.lastError ? diagText(t.lastError) : ""
      };
      timerRows.push(row);
      statusCounts[row.status] = (statusCounts[row.status] || 0) + 1;
      if (row.lastError) {
        errors.push({ source: "timer", platform: row.platform, status: row.status, message: row.lastError });
      }
    });
    var syncError = diagText(sync.lastError);
    if (syncError) errors.unshift({ source: "sync", platform: "", status: "", message: syncError });

    var accountConfigured = {};
    Object.keys(PLATFORMS).forEach(function (p) {
      var meta = PLATFORMS[p];
      accountConfigured[p] = !!(meta && meta.accountKey && cleanText(s[meta.accountKey]));
    });

    return {
      app: "OJ Timer",
      kind: "diagnostics",
      version: 1,
      exportedAt: isoTime(now),
      extension: { version: version.version, name: version.name, isTest: !!version.isTest },
      browser: {
        name: String(browser.name || OJ.i18n.t("其他")),
        version: String(browser.version || ""),
        userAgent: String(browser.userAgent || "")
      },
      settings: {
        showPill: s.showPill !== false,
        autoSyncMinutes: normalizeAutoSyncMinutes(s.autoSyncMinutes),
        autoPauseMinutes: Number(s.autoPauseMinutes) || 0,
        pollSeconds: Number(s.pollSeconds) || 0,
        notify: s.notify !== false,
        enabledPlatforms: enabledPlatformIds(s),
        autoStartPlatforms: Object.keys(PLATFORMS).filter(function (p) { return autoStartFor(p, s); }),
        accountConfigured: accountConfigured
      },
      counts: {
        timers: timerRows.length,
        history: history.length,
        acByPlatform: acByPlatform,
        statusCounts: statusCounts
      },
      timers: timerRows,
      sync: {
        connected: sync.provider === "repo" ? !!sync.repo : !!sync.gistId,
        hasToken: !!src.hasToken,
        lastSyncAt: sync.lastSyncAt ? isoTime(sync.lastSyncAt) : "",
        lastError: syncError
      },
      errors: errors
    };
  }

  /* 清单 version 只能写数字；version_name 用于标记 RC / beta 等测试构建。 */
  function versionInfo(manifest) {
    var m = manifest || {};
    var version = String(m.version || "");
    var name = String(m.version_name || version);
    var isTest = /(?:^|[\s._-])(?:rc|alpha|beta|pre|test|dev)(?:[\s._-]?\d+)?(?:$|[\s._-])/i.test(name);
    return {
      version: version,
      name: name,
      isTest: isTest,
      text: "v" + name
    };
  }

  /* 版本比较：只比较最多四段数字，忽略前导 v 与 -rc.N 等后缀。 */
  function parseVersionParts(value) {
    var m = String(value == null ? "" : value).trim().match(/^[vV]?(\d+(?:\.\d+){0,3})/);
    if (!m) return null;
    var parts = m[1].split(".").map(function (n) { return Number(n); });
    while (parts.length < 4) parts.push(0);
    return { parts: parts, text: m[1] };
  }

  function compareVersions(a, b) {
    var pa = parseVersionParts(a);
    var pb = parseVersionParts(b);
    if (!pa || !pb) return null;
    for (var i = 0; i < 4; i++) {
      if (pa.parts[i] !== pb.parts[i]) return pa.parts[i] < pb.parts[i] ? -1 : 1;
    }
    return 0;
  }

  /* 把「当前版本 vs 最新 Release」变成一段可直接展示的结果。 */
  function updateCheckStatus(currentVersion, currentName, latestTag, publishedAt) {
    var latest = parseVersionParts(latestTag);
    var cmp = compareVersions(currentVersion, latestTag);
    if (!latest || cmp === null) {
      return { kind: "invalid", text: OJ.i18n.t("检查结果无法识别"), newer: false };
    }
    var date = /^\d{4}-\d{2}-\d{2}/.test(String(publishedAt || "")) ? String(publishedAt).slice(0, 10) : "";
    var name = String(currentName || currentVersion || "");
    var isTest = versionInfo({ version_name: name }).isTest;
    var tag = "v" + latest.text;
    if (cmp < 0) {
      return { kind: "newer", text: OJ.i18n.t("发现新版本 {tag}", { tag: tag }) + (date ? OJ.i18n.t("（{date}）", { date: date }) : ""), newer: true };
    }
    if (cmp > 0) {
      return { kind: "ahead", text: OJ.i18n.t("当前版本比最新正式版新（最新正式版 {tag}）", { tag: tag }), newer: false };
    }
    if (isTest) {
      return { kind: "test-equal", text: OJ.i18n.t("正式版 {tag} 已发布，当前是测试版", { tag: tag }), newer: true };
    }
    return { kind: "current", text: OJ.i18n.t("已是最新（{tag}）", { tag: tag }), newer: false };
  }

  /** 判断 URL 属于哪个 OJ；题目页和非题目页都返回平台 id。
   * @param {string} rawUrl
   * @returns {"codeforces"|"atcoder"|"luogu"|"leetcode"|"nowcoder"|"acwing"|"vjudge"|null} */
  function platformFromUrl(rawUrl) {
    var url;
    try { url = new URL(rawUrl); } catch (e) { return null; }
    var host = url.hostname.replace(/^www\./i, "").toLowerCase();
    if (host === "codeforces.com" || host === "m1.codeforces.com" || host === "m2.codeforces.com") {
      return "codeforces";
    }
    if (host === "atcoder.jp") return "atcoder";
    if (host === "luogu.com.cn") return "luogu";
    if (host === "leetcode.com" || host === "leetcode.cn") return "leetcode";
    if (host === "ac.nowcoder.com") return "nowcoder";
    if (host === "acwing.com") return "acwing";
    if (host === "vjudge.net") return "vjudge";
    return null;
  }

  /* vjudge 的题目 slug 直接编码了源站与原题号（CodeForces-1000A / AtCoder-abc123_a / HDU-1000）。
     能反推源站题号时直接复用源站 key，源站页面与 vjudge 页面共用同一份计时器；反推不出的源站
     先挂在 vjudge 平台下，key 仍保留源站前缀（如 hdu:1000），日后正式支持时只需改 platform。 */
  var VJ_ORIGIN_PLATFORM = {
    codeforces: "codeforces",
    gym: "codeforces",
    atcoder: "atcoder",
    luogu: "luogu",
    nowcoder: "nowcoder",
    acwing: "acwing"
  };

  function vjudgeOriginPrefix(ojName) {
    var s = String(ojName || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    return s || "oj";
  }

  function parseVjudgeProblem(url) {
    var m = url.pathname.match(/^\/problem\/([^/]+)\/?$/);
    if (!m) return null;
    var slug = decodeURIComponent(m[1]);
    var at = slug.lastIndexOf("-");
    if (at <= 0 || at >= slug.length - 1) return null;
    var ojName = slug.slice(0, at);
    var nativeId = slug.slice(at + 1);
    var origin = vjudgeOriginPrefix(ojName);
    var pageUrl = "https://vjudge.net/problem/" + slug;
    var platform = VJ_ORIGIN_PLATFORM[origin] || null;

    if (platform === "codeforces") {
      var cf = nativeId.match(/^(\d{1,6})([A-Za-z][0-9]{0,2})$/);
      if (cf) {
        var index = cf[2].toUpperCase();
        var pid = cf[1] + index;
        return {
          platform: "codeforces",
          key: "cf:" + pid,
          pid: pid,
          contestId: cf[1],
          index: index,
          nativeId: pid,
          title: "",
          url: pageUrl,
          host: "vjudge"
        };
      }
    } else if (platform === "atcoder") {
      var atPid = nativeId.toLowerCase();
      return {
        platform: "atcoder", key: "atc:" + atPid, pid: atPid,
        contestId: null, index: null, nativeId: atPid,
        title: "", url: pageUrl, host: "vjudge"
      };
    } else if (platform === "luogu") {
      return {
        platform: "luogu", key: "lg:" + nativeId, pid: nativeId,
        contestId: null, index: null, nativeId: nativeId,
        title: "", url: pageUrl, host: "vjudge"
      };
    } else if (platform === "nowcoder" && /^\d+$/.test(nativeId)) {
      return {
        platform: "nowcoder", key: "nc:" + nativeId, pid: nativeId,
        contestId: null, index: null, nativeId: nativeId,
        title: "", url: pageUrl, host: "vjudge"
      };
    } else if (platform === "acwing" && /^\d+$/.test(nativeId)) {
      return {
        platform: "acwing", key: "aw:" + nativeId, pid: nativeId,
        contestId: null, index: null, nativeId: nativeId,
        title: "", url: pageUrl, host: "vjudge"
      };
    }

    return {
      platform: "vjudge",
      key: origin + ":" + nativeId,
      pid: ojName + "-" + nativeId,
      contestId: null,
      index: null,
      nativeId: nativeId,
      title: "",
      url: pageUrl,
      host: "vjudge",
      origin: ojName
    };
  }

  /* 洛谷远程评测题号直接编码了源站与原题号（CF1000A / AT_abc123_a）。能反推源站时复用源站的
     canonical key，让洛谷远程题页与源站共用同一份计时器；其它远程题号仍挂在 luogu 平台。 */
  function luoguRemoteProblem(pid) {
    var raw = String(pid == null ? "" : pid).trim();
    if (!raw) return null;
    var cf = raw.match(/^CF(\d{1,6})([A-Za-z][0-9]{0,2})$/i);
    if (cf) {
      var contestId = cf[1];
      var index = cf[2].toUpperCase();
      var cfPid = contestId + index;
      return {
        platform: "codeforces",
        key: "cf:" + cfPid,
        pid: cfPid,
        contestId: contestId,
        index: index,
        nativeId: cfPid
      };
    }
    var at = raw.match(/^AT_([A-Za-z0-9]+(?:_[A-Za-z0-9]+)+)$/i);
    if (at) {
      var task = at[1].toLowerCase();
      return {
        platform: "atcoder",
        key: "atc:" + task,
        pid: task,
        contestId: task.replace(/_[^_]+$/, ""),
        index: null,
        nativeId: task
      };
    }
    return null;
  }

  /* 从题目页 URL 解析出统一的题目标识；不是题目页则返回 null。 */
  function parseProblem(rawUrl) {
    var url;
    try { url = new URL(rawUrl); } catch (e) { return null; }
    if (!url) return null;
    var platform = platformFromUrl(rawUrl);
    var path = url.pathname;
    var m, contestId, index, pid;

    if (platform === "codeforces") {
      m = path.match(/^\/problemset\/problem\/(\d+)\/([A-Za-z][0-9]{0,2})\/?$/) ||
          path.match(/^\/contest\/(\d+)\/problem\/([A-Za-z][0-9]{0,2})\/?$/) ||
          path.match(/^\/gym\/(\d+)\/problem\/([A-Za-z][0-9]{0,2})\/?$/);
      if (!m) return null;
      contestId = m[1];
      index = m[2].toUpperCase();
      pid = contestId + index;
      return {
        platform: "codeforces",
        key: "cf:" + pid,
        pid: pid,
        contestId: contestId,
        index: index,
        nativeId: pid,
        title: "",
        url: "https://codeforces.com" + path.replace(/\/$/, "")
      };
    }

    if (platform === "atcoder") {
      m = path.match(/^\/contests\/([^/]+)\/tasks\/([^/]+)\/?$/);
      if (!m) return null;
      pid = decodeURIComponent(m[2]).toLowerCase();
      return {
        platform: "atcoder",
        key: "atc:" + pid,
        pid: pid,
        contestId: m[1],
        index: null,
        nativeId: pid,
        title: "",
        url: "https://atcoder.jp" + path
      };
    }

    if (platform === "luogu") {
      m = path.match(/^\/problem\/([A-Za-z0-9_]+)\/?$/);
      if (!m) return null;
      pid = m[1];
      var remote = luoguRemoteProblem(pid);
      if (remote) {
        return {
          platform: remote.platform,
          key: remote.key,
          pid: remote.pid,
          contestId: remote.contestId,
          index: remote.index,
          nativeId: remote.nativeId,
          title: "",
          url: "https://www.luogu.com.cn/problem/" + pid,
          host: "luogu"
        };
      }
      return {
        platform: "luogu",
        key: "lg:" + pid,
        pid: pid,
        contestId: null,
        index: null,
        nativeId: pid,
        title: "",
        url: "https://www.luogu.com.cn/problem/" + pid
      };
    }

    if (platform === "leetcode") {
      m = path.match(/^\/problems\/([A-Za-z0-9-]+)(?:\/[^/]+)?\/?$/);
      if (!m) return null;
      pid = m[1];
      return {
        platform: "leetcode",
        key: "lc:" + pid,
        pid: pid,
        contestId: null,
        index: null,
        nativeId: pid,
        title: "",
        url: "https://" + url.hostname + "/problems/" + pid + "/"
      };
    }

    if (platform === "nowcoder") {
      m = path.match(/^\/acm\/problem\/(\d+)\/?$/);
      if (m) {
        pid = "NC" + m[1];
        return {
          platform: "nowcoder",
          key: "nc:" + m[1],
          pid: pid,
          contestId: null,
          index: null,
          nativeId: m[1],
          title: "",
          url: "https://ac.nowcoder.com/acm/problem/" + m[1]
        };
      }
      m = path.match(/^\/acm\/contest\/(\d+)\/problem\/([A-Za-z][0-9]{0,2})\/?$/) ||
          path.match(/^\/acm\/contest\/(\d+)\/([A-Za-z][0-9]{0,2})\/?$/);
      if (!m) return null;
      contestId = m[1];
      index = m[2].toUpperCase();
      return {
        platform: "nowcoder",
        key: "nc:" + contestId + ":" + index,
        pid: "NC" + contestId + index,
        contestId: contestId,
        index: index,
        nativeId: contestId + ":" + index,
        title: "",
        url: "https://ac.nowcoder.com/acm/contest/" + contestId + "/" + index
      };
    }

    if (platform === "acwing") {
      m = path.match(/^\/problem\/content\/(?:description\/)?(\d+)\/?$/) ||
          path.match(/^\/activity\/content\/problem\/content\/(\d+)\/?$/);
      if (!m) return null;
      pid = "AW" + m[1];
      return {
        platform: "acwing",
        key: "aw:" + m[1],
        pid: pid,
        contestId: null,
        index: null,
        nativeId: m[1],
        title: "",
        url: "https://www.acwing.com/problem/content/" + m[1] + "/"
      };
    }

    if (platform === "vjudge") return parseVjudgeProblem(url);

    return null;
  }

  /* 编辑题目信息时按网站与题号重建题目身份；题号只接受纯题号（不带 URL/空格）。
     返回与 parseProblem 相同的结构；格式不合法或无法形成题目页时返回 null。 */
  function deriveProblem(platform, pid) {
    var raw = String(pid == null ? "" : pid).trim();
    if (!raw) return null;
    var url = "";
    var m;
    if (platform === "codeforces") {
      m = raw.match(/^(\d{1,6})[\s_-]?([A-Za-z][0-9]{0,2})$/);
      if (!m) return null;
      url = "https://codeforces.com/problemset/problem/" + m[1] + "/" + m[2].toUpperCase();
    } else if (platform === "atcoder") {
      m = raw.match(/^([A-Za-z0-9]+)_[A-Za-z0-9_]+$/);
      if (!m) return null;
      url = "https://atcoder.jp/contests/" + m[1] + "/tasks/" + raw;
    } else if (platform === "luogu") {
      if (!/^[A-Za-z0-9_]+$/.test(raw)) return null;
      url = "https://www.luogu.com.cn/problem/" + raw;
    } else if (platform === "leetcode") {
      if (!/^[A-Za-z0-9-]+$/.test(raw)) return null;
      url = "https://leetcode.com/problems/" + raw.toLowerCase() + "/";
    } else if (platform === "nowcoder") {
      m = raw.match(/^(?:NC)?(\d+)([A-Za-z][0-9]{0,2})$/i);
      if (m) {
        url = "https://ac.nowcoder.com/acm/contest/" + m[1] + "/" + m[2].toUpperCase();
      } else {
        m = raw.match(/^(?:NC)?(\d+)$/i);
        if (!m) return null;
        url = "https://ac.nowcoder.com/acm/problem/" + m[1];
      }
    } else if (platform === "acwing") {
      m = raw.match(/^(?:AW)?(\d+)$/i);
      if (!m) return null;
      url = "https://www.acwing.com/problem/content/" + m[1] + "/";
    } else if (platform === "vjudge") {
      if (!/^[^\s/]+-[^\s/]+$/.test(raw)) return null;
      url = "https://vjudge.net/problem/" + encodeURIComponent(raw);
    } else {
      return null;
    }
    return parseProblem(url);
  }

  /** 选出非题目页应继续轮询的当前计时器；仅监听正在计时且原标签页未关闭的当前题。
   * @param {{current?:Object}} ui
   * @param {Object} timers
   * @param {string} platform
   * @returns {{key:string,timer:Object}|null} */
  function watchTarget(ui, timers, platform) {
    var cur = ui && ui.current;
    if (!cur || !cur.key || cur.closedAt || !platform || cur.platform !== platform) return null;
    var t = timers && timers[cur.key];
    if (!t || t.status !== "running") return null;
    return { key: cur.key, timer: t };
  }

  /* 已累计毫秒数；running 时实时累加，暂停/AC 时用累计值；超过 99:59:59 后保持上限。 */
  function elapsedMs(timer, now) {
    if (!timer) return 0;
    var base = Number(timer.accumulatedMs) || 0;
    if (timer.status === "running" && timer.startedAt) {
      base += Math.max(0, (now || Date.now()) - timer.startedAt);
    }
    return Math.min(MAX_DURATION_MS, Math.max(0, base));
  }

  function pad2(n) { return n < 10 ? "0" + n : String(n); }

  /* 用时编辑上限 99:59:59；与 background 的校验共用同一常量。 */
  var MAX_DURATION_MS = 99 * 60 * 60 * 1000 + 59 * 60 * 1000 + 59 * 1000;

  /** 解析用户输入的用时；支持「分:秒」「时:分:秒」和纯秒数。
   * @param {string} text
   * @returns {?number} 毫秒；格式非法或超出上限时返回 null */
  function parseDuration(text) {
    var s = String(text == null ? "" : text).trim().replace(/：/g, ":");
    if (!s) return null;
    var m = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(s);
    var total;
    if (m) {
      if (Number(m[2]) > 59 || Number(m[3]) > 59) return null;
      total = (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000;
    } else {
      m = /^(\d+):(\d{1,2})$/.exec(s);
      if (m) {
        if (Number(m[2]) > 59) return null;
        total = (Number(m[1]) * 60 + Number(m[2])) * 1000;
      } else {
        if (!/^\d+$/.test(s)) return null;
        total = Number(s) * 1000;
      }
    }
    if (!isFinite(total) || total < 0 || total > MAX_DURATION_MS) return null;
    return total;
  }

  function fmtDuration(ms) {
    var total = Math.floor(Math.min(MAX_DURATION_MS, Math.max(0, Number(ms) || 0)) / 1000);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    return h > 0 ? h + ":" + pad2(m) + ":" + pad2(s) : pad2(m) + ":" + pad2(s);
  }

  function fmtRel(ts, now) {
    if (!ts) return "";
    var diff = Math.max(0, (now || Date.now()) - ts);
    if (diff < 60 * 1000) return OJ.i18n.t("刚刚");
    if (diff < 3600 * 1000) return OJ.i18n.t("{n} 分钟前", { n: Math.floor(diff / 60000) });
    if (diff < 86400 * 1000) return OJ.i18n.t("{n} 小时前", { n: Math.floor(diff / 3600000) });
    if (diff < 7 * 86400 * 1000) return OJ.i18n.t("{n} 天前", { n: Math.floor(diff / 86400000) });
    var d = new Date(ts);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  /* ---------------- 统计纯函数 ---------------- */

  /* 时间窗（分钟）到分桶单位的固定映射：[minutes, unit, count]。 */
  var BUCKET_PLANS = [
    [1440, "hour", 24],
    [4320, "day", 3],
    [10080, "day", 7],
    [20160, "day", 14],
    [43200, "day", 30],
    [129600, "week", 13],
    [262800, "week", 26],
    [525600, "month", 12]
  ];

  /* minutes 为 null 表示「全部」；未知值按最近档位兜底。 */
  function bucketPlan(minutes) {
    if (minutes == null) return { unit: "month", count: 24 };
    var m = Number(minutes);
    if (!isFinite(m) || m <= 0) return { unit: "day", count: 7 };
    for (var i = 0; i < BUCKET_PLANS.length; i++) {
      if (m <= BUCKET_PLANS[i][0]) return { unit: BUCKET_PLANS[i][1], count: BUCKET_PLANS[i][2] };
    }
    return { unit: "month", count: 24 };
  }

  /* 时间窗内的 AC 记录；minutes 为 null 时只做平台过滤与「不晚于 now」上界。 */
  function historyInWindow(history, opts) {
    var options = opts || {};
    var platform = options.platform == null || options.platform === "" ? null : String(options.platform);
    var minutes = options.minutes == null ? null : Number(options.minutes);
    var now = Number(options.now);
    if (!isFinite(now)) now = Date.now();
    var lower = (minutes == null || !isFinite(minutes)) ? null : now - minutes * 60000;
    var rows = Array.isArray(history) ? history : [];
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var h = rows[i];
      if (!h || typeof h !== "object") continue;
      var at = Number(h.acAt);
      if (!isFinite(at) || at > now) continue;
      if (lower != null && at <= lower) continue;
      if (platform && h.platform !== platform) continue;
      out.push(h);
    }
    return out;
  }

  /* 同题历史最优：只在用时为有限正数的记录里取最小，相同取更早一次。 */
  function personalBest(records) {
    var rows = Array.isArray(records) ? records : [];
    var best = null;
    var bestMs = 0;
    var bestAt = 0;
    for (var i = 0; i < rows.length; i++) {
      var h = rows[i];
      if (!h || typeof h !== "object") continue;
      var ms = Number(h.durationMs);
      if (!isFinite(ms) || ms <= 0) continue;
      var at = Number(h.acAt);
      if (!isFinite(at)) at = 0;
      if (!best || ms < bestMs || (ms === bestMs && at < bestAt)) {
        best = h;
        bestMs = ms;
        bestAt = at;
      }
    }
    return best;
  }

  /* 单次遍历得到每题的次数、最优与最新一条。 */
  function problemIndex(history) {
    var rows = Array.isArray(history) ? history : [];
    var index = {};
    for (var i = 0; i < rows.length; i++) {
      var h = rows[i];
      if (!h || typeof h !== "object" || !h.key) continue;
      var at = Number(h.acAt);
      if (!isFinite(at)) at = 0;
      var entry = index[h.key];
      if (!entry) entry = index[h.key] = { count: 0, best: null, latest: null };
      entry.count++;
      var ms = Number(h.durationMs);
      if (isFinite(ms) && ms > 0) {
        if (!entry.best) entry.best = h;
        else {
          var bestMs = Number(entry.best.durationMs);
          var bestAt = Number(entry.best.acAt);
          if (!isFinite(bestAt)) bestAt = 0;
          if (ms < bestMs || (ms === bestMs && at < bestAt)) entry.best = h;
        }
      }
      if (!entry.latest) entry.latest = h;
      else {
        var latestAt = Number(entry.latest.acAt);
        if (!isFinite(latestAt)) latestAt = 0;
        if (at > latestAt) entry.latest = h;
      }
    }
    return index;
  }

  /* 同一题目的全部记录，按 acAt 降序。 */
  function problemRecords(history, key) {
    var rows = Array.isArray(history) ? history : [];
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var h = rows[i];
      if (h && typeof h === "object" && h.key === key) out.push(h);
    }
    out.sort(function (a, b) { return (Number(b.acAt) || 0) - (Number(a.acAt) || 0); });
    return out;
  }

  /* 本地时区的桶起点：小时整点、日零点、周一零点、月初零点。 */
  function bucketStart(ms, unit) {
    var d = new Date(ms);
    if (unit === "hour") {
      d.setMinutes(0, 0, 0);
    } else if (unit === "week") {
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    } else if (unit === "month") {
      d.setHours(0, 0, 0, 0);
      d.setDate(1);
    } else {
      d.setHours(0, 0, 0, 0);
    }
    return d.getTime();
  }

  function shiftBucket(ms, unit, delta) {
    var d = new Date(ms);
    if (unit === "hour") d.setHours(d.getHours() + delta);
    else if (unit === "week") d.setDate(d.getDate() + delta * 7);
    else if (unit === "month") d.setMonth(d.getMonth() + delta);
    else d.setDate(d.getDate() + delta);
    return bucketStart(d.getTime(), unit);
  }

  function bucketLabel(ms, unit, nowMs) {
    var d = new Date(ms);
    if (unit === "hour") return OJ.i18n.t("{h}时", { h: pad2(d.getHours()) });
    if (unit === "month") {
      if (d.getFullYear() === new Date(nowMs).getFullYear()) {
        var month = d.getMonth();
        return OJ.i18n.locale() === "zh-CN" ? (month + 1) + "月" : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][month];
      }
      return String(d.getFullYear()).slice(-2) + "/" + (d.getMonth() + 1);
    }
    return (d.getMonth() + 1) + "/" + d.getDate();
  }

  function dayKey(ts) {
    var d = new Date(ts);
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }

  function streakDaysIn(history, opts) {
    var rows = historyInWindow(history, { platform: opts.platform, minutes: null, now: opts.now });
    var seen = {};
    for (var i = 0; i < rows.length; i++) seen[dayKey(Number(rows[i].acAt))] = true;
    var ref = new Date(opts.now);
    ref.setHours(0, 0, 0, 0);
    if (!seen[dayKey(ref.getTime())]) ref.setDate(ref.getDate() - 1);
    var count = 0;
    while (seen[dayKey(ref.getTime())]) {
      count++;
      ref.setDate(ref.getDate() - 1);
    }
    return count;
  }

  /* 统计视图所需的全部数字：一次窗口过滤 + 一次分桶遍历。 */
  function statsFor(history, opts) {
    var options = opts || {};
    var platform = options.platform == null || options.platform === "" ? null : String(options.platform);
    var minutes = options.minutes == null ? null : Number(options.minutes);
    var now = Number(options.now);
    if (!isFinite(now)) now = Date.now();
    var rows = historyInWindow(history, { platform: platform, minutes: minutes, now: now });
    var totalMs = 0;
    var perPlatform = {};
    var plan = bucketPlan(minutes);
    var index = {};
    var starts = [];
    var last = bucketStart(now, plan.unit);
    starts[plan.count - 1] = last;
    for (var s = plan.count - 2; s >= 0; s--) starts[s] = shiftBucket(starts[s + 1], plan.unit, -1);
    var buckets = [];
    for (var b = 0; b < plan.count; b++) {
      var slot = { label: bucketLabel(starts[b], plan.unit, now), count: 0, ms: 0 };
      buckets.push(slot);
      index[starts[b]] = slot;
    }
    for (var i = 0; i < rows.length; i++) {
      var h = rows[i];
      var ms = Number(h.durationMs);
      if (!isFinite(ms) || ms <= 0) ms = 0;
      totalMs += ms;
      var p = h.platform || "";
      if (!perPlatform[p]) perPlatform[p] = { platform: p, acs: 0, ms: 0 };
      perPlatform[p].acs++;
      perPlatform[p].ms += ms;
      var slot2 = index[bucketStart(Number(h.acAt), plan.unit)];
      if (slot2) {
        slot2.count++;
        slot2.ms += ms;
      }
    }
    var byPlatform = Object.keys(perPlatform).map(function (k) { return perPlatform[k]; });
    byPlatform.sort(function (a, b2) {
      return b2.acs - a.acs || b2.ms - a.ms;
    });
    return {
      acs: rows.length,
      problems: Object.keys(problemIndex(rows)).length,
      totalMs: totalMs,
      avgMs: rows.length ? Math.round(totalMs / rows.length) : 0,
      streakDays: streakDaysIn(history, { platform: platform, now: now }),
      unit: plan.unit,
      buckets: buckets,
      byPlatform: byPlatform
    };
  }

  function isoTime(ts) {
    try { return new Date(ts).toISOString(); } catch (e) { return ""; }
  }

  function cleanText(s) {
    return String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  }

  /* 去掉浏览器标题里的站点后缀；background 与 content 共用同一套规则。 */
  function cleanProblemTitle(raw) {
    var t = cleanText(raw || "");
    t = t.replace(/^Problem\s*-\s*/i, "")
         .replace(/\s*-\s*Codeforces\s*$/i, "")
         .replace(/\s*-\s*AtCoder\s*$/i, "")
         .replace(/\s*-\s*Luogu\s*$/i, "")
         .replace(/\s*-\s*洛谷.*$/, "")
         .replace(/\s*-\s*LeetCode.*$/i, "")
         .replace(/\s*-\s*力扣.*$/, "")
         .replace(/\s*[-_]\s*牛客网.*$/, "")
         .replace(/\s*-\s*AcWing.*$/i, "")
         .replace(/\s*[-_]\s*AcWing.*$/i, "")
         .replace(/\s*(?:题解|解説|MarkDown\s*视图|复制|翻译|Editorial|Copy|Translate)(?:\s*[✕×]\s*(?:题解|解説|MarkDown\s*视图|复制|翻译|Editorial|Copy|Translate))*\s*$/i, "")
         .replace(/\s*[✕×]\s*$/, "");
    if (t.length > 80) t = t.slice(0, 80);
    return t;
  }

  /* 翻译插件会把工具栏文字塞进标题元素；按清理后的长度选，残留噪声的候选降权。 */
  function pickProblemTitle(candidates) {
    var best = "";
    var bestScore = -1;
    var noise = /(?:题解|解説|MarkDown\s*视图|复制|翻译|Editorial|Copy|Translate|[✕×])/i;
    /* 洛谷登录后的问候语也会被当成标题候选，直接丢弃。 */
    var greeting = /^(?:👋\s*)?(?:Hi|Hello|你好|您好)\s*[,，]\s*\S+\s*[!！]?$/i;
    for (var i = 0; i < (candidates || []).length; i++) {
      var t = cleanProblemTitle(candidates[i]);
      if (!t || greeting.test(t)) continue;
      var score = t.length - (noise.test(t) ? 1000 : 0);
      if (score > bestScore) { best = t; bestScore = score; }
    }
    return best;
  }

  /* vjudge 的页面标题是「题名 - <源站> <题号> - Virtual Judge」，本站是「C. 题名」。
     统一成源站样式，避免同一道题在两个站点显示成不同标题。 */
  function normalizeProblemTitle(raw, platform, index) {
    var t = cleanProblemTitle(raw);
    if (!t) return "";
    t = t.replace(/\s*[-–—]\s*Virtual Judge\s*$/i, "");
    t = t.replace(/\s*[-–—]\s*(?:CodeForces|Codeforces|AtCoder|Luogu|NowCoder|AcWing|Gym)\s+[A-Za-z0-9_-]+\s*$/i, "");
    t = t.replace(/\s*[-–—]\s*\d{4,6}[A-Za-z][0-9]{0,2}\s*$/i, "");
    t = t.trim();
    /* 洛谷远程题页标题常以源题号开头（如「CF1000A Theatre Square」），先剥掉再套源站样式。 */
    t = t.replace(/^CF\d{1,6}[A-Za-z][0-9]{0,2}\s+/, "");
    t = t.replace(/^AT_[A-Za-z0-9_]+\s+/, "");
    var idx = String(index || "").toUpperCase();
    if (platform === "codeforces" && idx) {
      /* 标签页标题自带题号前缀；别名归一时索引会变（如 2304D -> 2302A），这里统一替换成目标题号。
         旧版本可能把源题号前缀叠成「A. D. 题名」，重复前缀一并剥掉。 */
      var rest = t.replace(/^(?:[A-Za-z][0-9]{0,2}\.\s+)+/, "");
      t = idx + ". " + rest;
    }
    return t;
  }

  /* 题目难度档位：非正数/非有限数返回空字符串，阈值左闭右开。 */
  function difficultyTier(rating) {
    var n = Number(rating);
    if (!isFinite(n) || n <= 0) return "";
    var r = Math.round(n);
    if (r <= 0) return "";
    if (r < 1200) return "diff-gray";
    if (r < 1400) return "diff-green";
    if (r < 1600) return "diff-cyan";
    if (r < 1900) return "diff-blue";
    if (r < 2100) return "diff-purple";
    if (r < 2400) return "diff-orange";
    return "diff-red";
  }

  /* 解析 clist.by 凭据：支持 username:api_key、ApiKey 前缀、Authorization 整段，或裸 API Key 沿用已保存用户名。 */
  function parseClistCredential(raw, fallbackUsername) {
    var s = String(raw == null ? "" : raw).replace(/^\s+|\s+$/g, "");
    if (!s) return { ok: true, empty: true, username: "", apiKey: "" };
    if (s.length >= 2 && ((s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') || (s.charAt(0) === "'" && s.charAt(s.length - 1) === "'"))) {
      s = String(s.slice(1, -1)).replace(/^\s+|\s+$/g, "");
    }
    s = s.replace(/^authorization\s*:\s*/i, "").replace(/^apikey(?:\s*:\s*|\s+)/i, "");
    s = String(s).replace(/^\s+|\s+$/g, "");
    if (!s) return { ok: true, empty: true, username: "", apiKey: "" };
    var at = s.indexOf(":");
    if (at >= 0) {
      var username = String(s.slice(0, at)).replace(/^\s+|\s+$/g, "");
      var apiKey = String(s.slice(at + 1)).replace(/^\s+|\s+$/g, "");
      if (!username) return { ok: false, empty: false, username: "", apiKey: "", error: "need_username" };
      if (!apiKey) return { ok: false, empty: false, username: "", apiKey: "", error: "missing_key" };
      return { ok: true, empty: false, username: username, apiKey: apiKey };
    }
    var fallback = String(fallbackUsername == null ? "" : fallbackUsername).replace(/^\s+|\s+$/g, "");
    if (!fallback) return { ok: false, empty: false, username: "", apiKey: "", error: "need_username" };
    return { ok: true, empty: false, username: fallback, apiKey: s };
  }

  /* ---------------- 共享消息 ---------------- */

  var Msg = {
    HELLO: "hello",
    START: "start",
    SYNC_ACTIVE: "syncActive",
    ACTION: "action",
    REMOVE_HISTORY: "removeHistory",
    EDIT_TIMER: "editTimer",
    EDIT_HISTORY: "editHistory",
    POLL: "poll",
    AC_FOUND: "acFound",
    STATE: "state",
    SETTINGS_SAVE: "settings:save",
    SETTINGS_IMPORT: "settings:import",
    TIMER_IMPORT: "timer-data:import",
    SYNC_RUN: "sync:run",
    SYNC_SET_PROVIDER: "sync:setProvider",
    SYNC_DISCONNECT: "sync:disconnect",
    SYNC_STATUS: "sync:status",
    UI_SAVE_PILL: "ui:savePill",
    RELAY_FETCH: "relayFetch",
    ALIAS: "alias",
    CLIST_GET: "clist:get",
    CLIST_SAVE: "clist:save",
    CLIST_CLEAR_CREDENTIALS: "clist:clearCredentials",
    CLIST_CLEAR_CACHE: "clist:clearCache",
    CLIST_ENSURE: "clist:ensure",
    send: function (msg) {
      try {
        var p = ext.runtime.sendMessage(msg);
        if (p && typeof p.then === "function") return p.catch(function () { return null; });
        return Promise.resolve(p || null);
      } catch (e) {
        return Promise.resolve(null);
      }
    }
  };

  return {
    ext: ext,
    AUTO_SYNC_OPTIONS: AUTO_SYNC_OPTIONS,
    normalizeAutoSyncMinutes: normalizeAutoSyncMinutes,
    normalizeLanguagePreference: normalizeLanguagePreference,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    PLATFORMS: PLATFORMS,
    mergeSettings: mergeSettings,
    platformEnabled: platformEnabled,
    normalizePlatformOrder: normalizePlatformOrder,
    platformOrder: platformOrder,
    enabledPlatformIds: enabledPlatformIds,
    supportsAutoCheck: supportsAutoCheck,
    acwingJudgeStatus: acwingJudgeStatus,
    versionInfo: versionInfo,
    compareVersions: compareVersions,
    updateCheckStatus: updateCheckStatus,
    activeTimers: activeTimers,
    platformSummary: platformSummary,
    diagnosticsSnapshot: diagnosticsSnapshot,
    autoStartFor: autoStartFor,
    parseProblem: parseProblem,
    luoguRemoteProblem: luoguRemoteProblem,
    deriveProblem: deriveProblem,
    difficultyTier: difficultyTier,
    parseClistCredential: parseClistCredential,
    platformFromUrl: platformFromUrl,
    watchTarget: watchTarget,
    elapsedMs: elapsedMs,
    MAX_DURATION_MS: MAX_DURATION_MS,
    parseDuration: parseDuration,
    fmtDuration: fmtDuration,
    fmtRel: fmtRel,
    bucketPlan: bucketPlan,
    historyInWindow: historyInWindow,
    problemIndex: problemIndex,
    problemRecords: problemRecords,
    personalBest: personalBest,
    statsFor: statsFor,
    isoTime: isoTime,
    cleanText: cleanText,
    cleanProblemTitle: cleanProblemTitle,
    pickProblemTitle: pickProblemTitle,
    normalizeProblemTitle: normalizeProblemTitle,
    STATE_DEFAULTS: STATE_DEFAULTS,
    SYNC_VERSION: SYNC_VERSION,
    SYNC_DEFAULTS: SYNC_DEFAULTS,
    SYNC_DRAFT_KEY: SYNC_DRAFT_KEY,
    SYNC_FILE: SYNC_FILE,
    SYNC_HISTORY_LIMIT: SYNC_HISTORY_LIMIT,
    SYNC_TIMER_LIMIT: SYNC_TIMER_LIMIT,
    SYNC_DELETED_LIMIT: SYNC_DELETED_LIMIT,
    SYNC_TIMER_TOMB_LIMIT: SYNC_TIMER_TOMB_LIMIT,
    GIST_BUDGET_BYTES: GIST_BUDGET_BYTES,
    localHistoryLimit: localHistoryLimit,
    gistPayloadBytes: gistPayloadBytes,
    gistBudgetState: gistBudgetState,
    normalizeSyncProvider: normalizeSyncProvider,
    normalizeSyncRepo: normalizeSyncRepo,
    mergeSyncConfig: mergeSyncConfig,
    backupText: backupText,
    backupNumber: backupNumber,
    readState: readState,
    readSyncDraft: readSyncDraft,
    saveSyncDraft: saveSyncDraft,
    clearSyncDraft: clearSyncDraft,
    Msg: Msg
  };
})();
