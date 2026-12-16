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

  var DEFAULT_SETTINGS = {
    cfHandle: "",
    atcoderHandle: "",
    luoguUid: "",
    leetcodeHandle: "",
    nowcoderUid: "",
    acwingUid: "",
    autoStartByPlatform: {
      codeforces: false, atcoder: false, luogu: false,
      leetcode: false, nowcoder: false, acwing: false
    },
    enabledPlatforms: {
      codeforces: false, atcoder: false, luogu: false,
      leetcode: false, nowcoder: false, acwing: false
    },
    platformOrder: ["codeforces", "atcoder", "luogu", "leetcode", "nowcoder", "acwing"],
    autoPauseMinutes: 5,
    pollSeconds: 10,
    notify: true,
    showPill: true,
    autoSyncMinutes: 0
  };

  /* 跨设备同步配置。Token 单独存放，不进入任何界面快照或备份。 */
  var SYNC_VERSION = 2;
  var SYNC_FILE = "oj-timer-sync.json";
  var SYNC_HISTORY_LIMIT = 3000;
  var SYNC_TIMER_LIMIT = 20;
  var SYNC_DELETED_LIMIT = 1000;
  var SYNC_DEFAULTS = {
    gistId: "",
    gistUrl: "",
    lastSyncAt: 0,
    lastError: "",
    lastSummary: "",
    nextSyncAt: 0
  };
  var SYNC_DRAFT_KEY = "syncDraft";

  /* 所有界面共用的存储快照默认值；写入仍然只允许 background。 */
  var STATE_DEFAULTS = {
    timers: {},
    history: [],
    deletedHistory: [],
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
      return {
        timers: st.timers && typeof st.timers === "object" ? st.timers : {},
        history: Array.isArray(st.history) ? st.history : [],
        deletedHistory: Array.isArray(st.deletedHistory) ? st.deletedHistory : [],
        settings: mergeSettings(st.settings),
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
      return Promise.resolve({ token: "", gist: "" });
    }
    return Promise.resolve(area.get({ syncDraft: null })).then(function (raw) {
      var d = raw && raw.syncDraft;
      return {
        token: d && typeof d.token === "string" ? d.token : "",
        gist: d && typeof d.gist === "string" ? d.gist : ""
      };
    }).catch(function () {
      return { token: "", gist: "" };
    });
  }

  function saveSyncDraft(draft) {
    var area = draftStorage();
    if (!area || typeof area.set !== "function") return Promise.resolve(false);
    var d = draft && typeof draft === "object" ? draft : {};
    var payload = {};
    payload[SYNC_DRAFT_KEY] = {
      token: typeof d.token === "string" ? d.token : "",
      gist: typeof d.gist === "string" ? d.gist : ""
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
    return base;
  }

  /** 同步配置只保留已知字段；旧版本没有 sync 时得到全默认值。 */
  function mergeSyncConfig(raw) {
    var src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    var lastSyncAt = backupNumber(src.lastSyncAt, 0);
    var nextSyncAt = backupNumber(src.nextSyncAt, 0);
    return {
      gistId: backupText(src.gistId, 100).trim(),
      gistUrl: backupText(src.gistUrl, 300).trim(),
      lastSyncAt: lastSyncAt > 0 ? Math.floor(lastSyncAt) : 0,
      lastError: backupText(src.lastError, 300).trim(),
      lastSummary: backupText(src.lastSummary, 400).trim(),
      nextSyncAt: nextSyncAt > 0 ? Math.floor(nextSyncAt) : 0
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
      hint: "洛谷风控较严，已关闭自动检测；请用“完成”手动标记 AC。"
    },
    leetcode: {
      id: "leetcode", name: "LeetCode", short: "LC", color: "#d98a1f",
      accountKey: "leetcodeHandle", accountLabel: "用户名", placeholder: "例如 leetcode",
      hint: "填写用户名可查公开 AC；留空则使用浏览器登录的账号。"
    },
    nowcoder: {
      id: "nowcoder", name: "牛客", short: "牛客", color: "#2f8f8a",
      accountKey: "nowcoderUid", accountLabel: "牛客 UID", placeholder: "数字 UID，如 123456",
      hint: "练习与竞赛共用；填写个人主页里的数字 UID。"
    },
    acwing: {
      id: "acwing", name: "AcWing", short: "AW", color: "#7d5bb0",
      accountKey: "acwingUid", accountLabel: "AcWing UID", placeholder: "数字 UID，如 93106",
      hint: "检测需先在浏览器登录 AcWing。"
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
    var name = "其他";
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
    t = t.replace(/https?:\/\/[^\s]+/gi, "[链接已隐藏]");
    t = t.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[邮箱已隐藏]");
    if (t.length > 300) t = t.slice(0, 297) + "...";
    return t;
  }

  /** 生成可安全附在 Issue 里的诊断快照。
   * 不输出账号值、Token、Gist ID/链接、题目标题/链接/pid/key。 */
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
        name: String(browser.name || "其他"),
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
        connected: !!sync.gistId,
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
      return { kind: "invalid", text: "检查结果无法识别", newer: false };
    }
    var date = /^\d{4}-\d{2}-\d{2}/.test(String(publishedAt || "")) ? String(publishedAt).slice(0, 10) : "";
    var name = String(currentName || currentVersion || "");
    var isTest = versionInfo({ version_name: name }).isTest;
    var tag = "v" + latest.text;
    if (cmp < 0) {
      return { kind: "newer", text: "发现新版本 " + tag + (date ? "（" + date + "）" : ""), newer: true };
    }
    if (cmp > 0) {
      return { kind: "ahead", text: "当前版本比最新正式版新（最新正式版 " + tag + "）", newer: false };
    }
    if (isTest) {
      return { kind: "test-equal", text: "正式版 " + tag + " 已发布，当前是测试版", newer: true };
    }
    return { kind: "current", text: "已是最新（" + tag + "）", newer: false };
  }

  /** 判断 URL 属于哪个 OJ；题目页和非题目页都返回平台 id。
   * @param {string} rawUrl
   * @returns {"codeforces"|"atcoder"|"luogu"|"leetcode"|"nowcoder"|"acwing"|null} */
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
      pid = decodeURIComponent(m[2]);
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

    return null;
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
    if (diff < 60 * 1000) return "刚刚";
    if (diff < 3600 * 1000) return Math.floor(diff / 60000) + " 分钟前";
    if (diff < 86400 * 1000) return Math.floor(diff / 3600000) + " 小时前";
    if (diff < 7 * 86400 * 1000) return Math.floor(diff / 86400000) + " 天前";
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
    if (unit === "hour") return pad2(d.getHours()) + "时";
    if (unit === "month") {
      if (d.getFullYear() === new Date(nowMs).getFullYear()) return (d.getMonth() + 1) + "月";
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

  /* ---------- 像素素材：AE 风格电路芯片 12×12、5×7 点阵字（popup 与 content 共用） ---------- */
  var CHIP_CORE = {
    codeforces: { screen: "#c94b44", ink: "#fdfbff" },
    atcoder: { screen: "#3f86c5", ink: "#fdfbff" },
    luogu: { screen: "#3f9a4b", ink: "#fdfbff" },
    leetcode: { screen: "#d98a1f", ink: "#fdfbff" },
    nowcoder: { screen: "#2f8f8a", ink: "#fdfbff" },
    acwing: { screen: "#7d5bb0", ink: "#fdfbff" },
    other: { screen: "#77778a", ink: "#fdfbff" }
  };
  var CHIP_FRAME = "#3b3b47";
  var CHIP_MARK = {
    codeforces: "CF", atcoder: "AT", luogu: "LG",
    leetcode: "LC", nowcoder: "NC", acwing: "AW", other: "OJ"
  };

  /* 3×5 点阵大写字母：芯片屏幕只有 8px 宽，两个字刚好放得下。 */
  var CHIP_GLYPH = {
    C: ["111", "100", "100", "100", "111"],
    F: ["111", "100", "110", "100", "100"],
    A: ["010", "101", "111", "101", "101"],
    T: ["111", "010", "010", "010", "010"],
    L: ["100", "100", "100", "100", "111"],
    G: ["111", "100", "101", "101", "111"],
    O: ["111", "101", "101", "101", "111"],
    J: ["001", "001", "001", "101", "011"],
    N: ["101", "111", "111", "101", "101"],
    W: ["101", "101", "111", "111", "101"]
  };

  var CHIP_ART = [
      "...e..e..e..",
      ".eeeeeeeeee.",
      ".e########e.",
      ".e########e.",
      ".e########e.",
      ".e########e.",
      ".e########e.",
      ".e########e.",
      ".e########e.",
      ".e########e.",
      ".eeeeeeeeee.",
      "...e..e..e.."
  ];

  /* 平台芯片图标：viewBox 12×12，按 24px 输出，整数倍缩放保证像素清晰。
     彩色屏幕上放白色 CF / AT / LG 字样，第一眼就能认出平台。 */
  function gemSvg(platform) {
    var core = CHIP_CORE[platform] || CHIP_CORE.other;
    var body = "";
    for (var y = 0; y < CHIP_ART.length; y++) {
      for (var x = 0; x < CHIP_ART[y].length; x++) {
        var code = CHIP_ART[y].charAt(x);
        var fill = code === "e" ? CHIP_FRAME : code === "#" ? core.screen : "";
        if (!fill) continue;
        body += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' +
          fill + '"/>';
      }
    }
    var mark = CHIP_MARK[platform] || CHIP_MARK.other;
    for (var i = 0; i < mark.length; i++) {
      var glyph = CHIP_GLYPH[mark.charAt(i)];
      if (!glyph) continue;
      for (var gy = 0; gy < glyph.length; gy++) {
        for (var gx = 0; gx < glyph[gy].length; gx++) {
          if (glyph[gy].charAt(gx) !== "1") continue;
          body += '<rect x="' + (2 + i * 4 + gx) + '" y="' + (4 + gy) +
            '" width="1" height="1" fill="' + core.ink + '"/>';
        }
      }
    }
    return '<svg viewBox="0 0 12 12" width="24" height="24" shape-rendering="crispEdges"' +
      ' aria-hidden="true">' + body + "</svg>";
  }

  /* 侧栏四个功能页也使用同样的彩色贴片语言：彩色内面 + 白色图案，
     与 OJ 芯片并排时风格一致；不再加内层细黑框。 */
  var NAV_CHIP = {
    now: { color: "#8a5cc4", path: "M6 2h12v2H6zM4 4h2v2H4zM2 6h2v12H2zM4 18h2v2H4zM6 20h12v2H6zM18 18h2v2h-2zM20 6h2v12h-2zM18 4h2v2h-2zM11 6h2v6h-2zM12 11h5v2h-5z" },
    history: { color: "#3f9a4b", rows: [
      ".........",
      "........#",
      ".......##",
      ".....##..",
      "##...##..",
      "##..##...",
      ".#####...",
      "..###....",
      "........."
    ] },
    stats: { color: "#3f8f94", path: "M22 21H2V3h2v16h2v-9h4v9h2v-9h4v13h2v-5h4z" },
    settings: { color: "#a06a24", path: "M18 22H13V24H11V22H6V20H18V22ZM4 22H2V20H4V22ZM22 22H20V20H22V22ZM6 20H4V18H6V20ZM20 20H18V18H20V20ZM4 18H2V13H0V11H2V6H4V18ZM8 18H6V16H8V18ZM22 11H24V13H22V18H20V13H16V16H8V8H16V11H20V6H22V11ZM10 10V14H14V10H10ZM8 8H6V6H8V8ZM6 6H4V4H6V6ZM20 6H18V4H20V6ZM4 4H2V2H4V4ZM13 2H18V4H6V2H11V0H13V2ZM22 4H20V2H22V4Z" }
  };

  function navChipSvg(kind) {
    var spec = NAV_CHIP[kind];
    if (!spec) return "";
    var body = '<rect x="1" y="1" width="22" height="22" fill="' + spec.color + '"/>' +
      '<rect x="1" y="1" width="22" height="1" fill="#ffffff" opacity="0.16"/>';
    if (spec.path) {
      body += '<g fill="#fdfbff" transform="translate(2 2) scale(0.833333)">' +
        '<path d="' + spec.path + '"/></g>';
    } else {
      for (var y = 0; y < spec.rows.length; y++) {
        for (var x = 0; x < spec.rows[y].length; x++) {
          if (spec.rows[y].charAt(x) !== "#") continue;
          body += '<rect x="' + (3 + x * 2) + '" y="' + (3 + y * 2) +
            '" width="2" height="2" fill="#fdfbff"/>';
        }
      }
    }
    return '<svg viewBox="0 0 24 24" width="24" height="24" shape-rendering="crispEdges"' +
      ' aria-hidden="true">' + body + "</svg>";
  }

  /* 5×7 点阵字模：只覆盖界面固定文案用到的拉丁字符与数字。 */
  var PIXEL = {
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
    ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
    ".": ["00000", "00000", "00000", "00000", "00000", "00110", "00110"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
    A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
    H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
    K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"]
  };

  function attrText(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* 点阵文本 SVG：opts = { fill, shadow, shadowColor, extrude, extrudeColor,
     outline, outlineColor }。scale 必须是整数。 */
  function pixelSvg(text, scale, opts) {
    opts = opts || {};
    scale = Math.max(1, Math.round(scale || 1));
    text = String(text == null ? "" : text);
    var pad = opts.outline ? 1 : 0;
    var drop = (opts.extrude || opts.shadow) ? scale : 0;
    var w = Math.max(1, text.length * 6 - 1) * scale;
    var h = 7 * scale;
    var vbW = w + pad * 2;
    var vbH = h + pad * 2 + drop;

    function rects(p, oy) {
      var out = "";
      for (var i = 0; i < text.length; i++) {
        var rows = PIXEL[text.charAt(i)] || PIXEL[" "];
        for (var y = 0; y < 7; y++) {
          for (var x = 0; x < 5; x++) {
            if (rows[y].charAt(x) !== "1") continue;
            out += '<rect x="' + (pad + (i * 6 + x) * scale - p) +
              '" y="' + (pad + y * scale - p + oy) + '" width="' + (scale + p * 2) +
              '" height="' + (scale + p * 2) + '"/>';
          }
        }
      }
      return out;
    }

    var svg = '<svg viewBox="0 0 ' + vbW + " " + vbH + '" width="' + vbW + '" height="' + vbH +
      '" shape-rendering="crispEdges" role="img" aria-label="' + attrText(text) + '">';
    if (opts.shadow) svg += '<g fill="' + (opts.shadowColor || "#14171b") + '">' + rects(0, scale) + "</g>";
    if (opts.extrude) svg += '<g fill="' + (opts.extrudeColor || "#4a2e68") + '">' + rects(0, scale) + "</g>";
    if (pad) svg += '<g fill="' + (opts.outlineColor || "#000000") + '">' + rects(1, 0) + "</g>";
    svg += '<g fill="' + (opts.fill || "currentColor") + '">' + rects(0, 0) + "</g></svg>";
    return svg;
  }

  /* ---------------- 共享图标 ---------------- */

  function pixelIcon(body) {
    return '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"' +
      ' shape-rendering="crispEdges" aria-hidden="true">' + body + "</svg>";
  }

  var ACTION_PATHS = {
    search: '<path d="M22 22h-2v-2h2v2Zm-2-2h-2v-2h2v2Zm-6-2H6v-2h8v2Zm4 0h-2v-2h2v2ZM6 16H4v-2h2v2Zm10 0h-2v-2h2v2ZM4 14H2V6h2v8Zm14 0h-2V6h2v8ZM6 6H4V4h2v2Zm10 0h-2V4h2v2Zm-2-2H6V2h8v2Z"/>',
    pause: '<path d="M10 20H4V4h6v16Zm8-16v16h-6V4h6Zm-4 2v12h2V6h-2ZM6 18h2V6H6v12Z"/>',
    play: '<path d="M15 11h-2V9h2zm0 4h-2v-2h2zm-2 2h-2v-2h2zm0-8h-2V7h2zm-2-2H9V5h2zM9 21H7V3h2zm6-8h2v-2h-2zm-6 4h2v2H9z"/>',
    reset: '<path d="M16 4h2v6h-2zm-2-2h2v2h-2zm0 2h2v8h-2zM4 8H2v5h2z"/><path d="M4 6h16v2H4zm4 14H6v-6h2zm2 2H8v-2h2zm0-2H8v-8h2zm10-4h2v-5h-2z"/><path d="M20 18H4v-2h16z"/>',
    redo: '<path d="M20 8H6v2h14zM4 10h2v8H4zm2 8h6v2H6z"/><path d="M18 6h-2v6h2zm-2-2h-2v8h2zm0 8h-2v2h2z"/>',
    check: '<path d="M10 18H8v-2h2v2Zm-2-2H6v-2h2v2Zm4-2v2h-2v-2h2Zm-6 0H4v-2h2v2Zm8 0h-2v-2h2v2Zm2-2h-2v-2h2v2Zm2-2h-2V8h2v2Zm2-2h-2V6h2v2Z"/>',
    trash: '<path d="M18 22H6V20H18V22ZM9 6H15V4H17V6H22V8H20V20H18V8H6V20H4V8H2V6H7V4H9V6ZM15 4H9V2H15V4Z"/>',
    list: '<path d="M2 4h4v4H2zM8 5h14v2H8zM2 10h4v4H2zM8 11h14v2H8zM2 16h4v4H2zM8 17h14v2H8z"/>',
    open: '<path d="M13 2h9v9h-2V7h-2V5h-5V2ZM4 4h8v2H6v14h14v-6h2v8H4V4Zm9 5h2v2h-2zm-2 2h2v2h-2zm-2 2h2v2h-2z"/>',
    /* 与其余行内图标统一为 pixelarticons 的描边铅笔，避免实心笔形在小尺寸下像箭头。 */
    edit: '<path d="M18 2h-2v2h-2v2h-2v2h-2v2H8v2H6v2H4v2H2v6h6v-2h2v-2h2v-2h2v-2h2v-2h2v-2h2V8h2V6h-2V4h-2zm0 8h-2v2h-2v2h-2v2h-2v2H8v-2H6v-2h2v-2h2v-2h2V8h2V6h2v2h2zM6 16H4v4h4v-2H6z"/>'
  };

  function actionIcon(name) {
    return ACTION_PATHS[name] ? pixelIcon(ACTION_PATHS[name]) : "";
  }

  var TILE = [];
  for (var tileRow = 0; tileRow < 16; tileRow++) TILE.push("PPPPPPPPPPPPPPPP");
  var TILE_COLORS = { P: "#6b3fa0", W: "#f6f1ff" };

  var GLYPH = {
    hourglass: [
      "................",
      "...##########...",
      "...##########...",
      "....#......#....",
      "....#.####.#....",
      ".....#.##.#.....",
      "......####......",
      ".......##.......",
      ".......##.......",
      "......####......",
      ".....#.##.#.....",
      "....#.####.#....",
      "....#......#....",
      "...##########...",
      "...##########...",
      "................"
    ],
    list: [
      "................",
      "................",
      "...##..######...",
      "...##..######...",
      "................",
      "...##..######...",
      "...##..######...",
      "................",
      "...##..######...",
      "...##..######...",
      "................",
      "................",
      "................",
      "................",
      "................",
      "................"
    ],
    gear: [
      "................",
      "......####......",
      ".....#....#.....",
      "....#.#..#.#....",
      "....#......#....",
      "..#..#....#..#..",
      "..#...####...#..",
      "..#...#..#...#..",
      "..#...#..#...#..",
      "..#...####...#..",
      "..#..#....#..#..",
      "....#......#....",
      "....#.#..#.#....",
      ".....#....#.....",
      "......####......",
      "................"
    ]
  };

  function pixelRows(rows, colors) {
    var body = "";
    for (var r = 0; r < rows.length; r++) {
      var c = 0;
      while (c < rows[r].length) {
        var ch = rows[r][c];
        if (ch === ".") { c++; continue; }
        var n = 1;
        while (c + n < rows[r].length && rows[r][c + n] === ch) n++;
        var fill = colors[ch];
        if (fill) {
          body += '<rect x="' + c + '" y="' + r + '" width="' + n + '" height="1" fill="' + fill + '"/>';
        }
        c += n;
      }
    }
    return body;
  }

  function tileIcon(name, size) {
    return '<svg viewBox="0 0 16 16" width="' + size + '" height="' + size +
      '" shape-rendering="crispEdges" aria-hidden="true">' +
      pixelRows(TILE, TILE_COLORS) +
      pixelRows(GLYPH[name], { "#": TILE_COLORS.W }) + "</svg>";
  }

  var Icons = { action: actionIcon, tile: tileIcon };

  /* ---------------- 共享计时模型 ---------------- */

  /**
   * 计时器记录；形状与 background 写入 storage.timers[key] 的记录一致。
   * @typedef {Object} TimerRecord
   * @property {string} key
   * @property {string} platform
   * @property {string} pid
   * @property {?number} contestId
   * @property {?string} index
   * @property {string} title
   * @property {string} url
   * @property {"idle"|"running"|"paused"|"ac"} status
   * @property {?number} startedAt
   * @property {number} accumulatedMs
   * @property {number} createdAt
   * @property {number} updatedAt
   * @property {?number} acAt
   * @property {?number} durationMs
   * @property {?string} pausedBy
   * @property {number} attempts
   * @property {boolean} manualAc
   * @property {?number} tabId
   * @property {number} lastSeenAt
   * @property {number} lastCheckAt
   * @property {?string} lastError
   * @property {?string} acSource
   * @property {?string} lastState
   * @property {?string} lastNote
   */

  /**
   * 按钮动作描述；popup 与 content 只负责按 surface 渲染。
   * @typedef {Object} ActionSpec
   * @property {string} action
   * @property {"start"|"action"|"poll"} type
   * @property {string} label
   * @property {string} title
   * @property {string} icon
   * @property {boolean} danger
   * @property {boolean} success
   * @property {string} tone
   */

  var TIMER_STATUS = { IDLE: "idle", RUNNING: "running", PAUSED: "paused", AC: "ac" };

  /** @param {Object} p @param {?number} tabId @param {number=} now @returns {TimerRecord} */
  function timerCreate(p, tabId, now) {
    p = p || {};
    now = now == null ? Date.now() : now;
    return {
      key: p.key,
      platform: p.platform,
      pid: p.pid,
      nativeId: p.nativeId == null ? null : String(p.nativeId),
      contestId: p.contestId || null,
      index: p.index || null,
      title: p.title || "",
      url: p.url || "",
      status: "running",
      startedAt: now,
      accumulatedMs: 0,
      createdAt: now,
      updatedAt: now,
      acAt: null,
      durationMs: null,
      pausedBy: null,
      attempts: 1,
      manualAc: false,
      tabId: tabId == null ? null : tabId,
      lastSeenAt: now,
      lastCheckAt: 0,
      lastError: null,
      acwingPassed: false,
      acwingBaselineAt: null
    };
  }

  function timerBegin(t, now) {
    if (!t) return null;
    now = now == null ? Date.now() : now;
    if (t.status === "paused") {
      t.status = "running";
      t.startedAt = now;
      t.pausedBy = null;
    } else if (t.status === "idle" || t.status === "ac") {
      var wasAc = t.status === "ac";
      t.status = "running";
      t.startedAt = now;
      t.accumulatedMs = 0;
      t.createdAt = now;
      t.acAt = null;
      t.durationMs = null;
      t.acSource = null;
      t.pausedBy = null;
      t.lastCheckAt = 0;
      t.lastError = null;
      t.manualAc = false;
      t.acwingPassed = false;
      t.acwingBaselineAt = null;
      if (wasAc) t.attempts = (t.attempts || 1) + 1;
    } else if (t.status === "running" && !t.startedAt) {
      t.startedAt = now;
    }
    t.updatedAt = now;
    return t;
  }

  function timerPause(t, now, by) {
    if (!t || t.status !== "running") return t;
    now = now == null ? Date.now() : now;
    t.accumulatedMs = elapsedMs(t, now);
    t.startedAt = null;
    t.status = "paused";
    t.pausedBy = by || "user";
    t.updatedAt = now;
    return t;
  }

  function timerResume(t, now) {
    if (!t || t.status !== "paused") return t;
    now = now == null ? Date.now() : now;
    t.status = "running";
    t.startedAt = now;
    t.pausedBy = null;
    t.updatedAt = now;
    return t;
  }

  function timerReset(t, now) {
    if (!t) return null;
    now = now == null ? Date.now() : now;
    /* 重置严格等价于“创建计时器后立即暂停”：保留题目与标签页，开始新一轮尝试。 */
    var fresh = timerCreate(t, t.tabId, now);
    fresh.attempts = (t.attempts || 1) + 1;
    fresh.acSource = null;
    fresh.lastState = null;
    timerPause(fresh, now, "user");
    Object.keys(fresh).forEach(function (key) { t[key] = fresh[key]; });
    t.acSource = null;
    t.lastState = null;
    return t;
  }

  function timerFinish(t, now, options) {
    if (!t || t.status === "ac") return null;
    now = now == null ? Date.now() : now;
    options = options || {};
    var dur = elapsedMs(t, now);
    t.status = "ac";
    t.startedAt = null;
    t.accumulatedMs = dur;
    t.durationMs = dur;
    t.acAt = now;
    t.pausedBy = null;
    t.manualAc = !!options.manual;
    t.acSource = options.source == null || options.source === "" ? null : String(options.source);
    if (options.checked) {
      t.lastCheckAt = now;
      t.lastError = null;
    }
    t.updatedAt = now;
    return dur;
  }

  /** 改写当前计时用时；只允许运行中/暂停中的计时器。
   * running 以 now 为新起点继续走，paused 只冻结累计值。
   * @param {Object} t @param {number} ms @param {number=} now @returns {Object} */
  function timerSetElapsed(t, ms, now) {
    if (!t || (t.status !== "running" && t.status !== "paused")) return t;
    now = now == null ? Date.now() : now;
    var value = Number(ms);
    if (!isFinite(value) || value < 0) return t;
    t.accumulatedMs = Math.min(MAX_DURATION_MS, Math.floor(value));
    t.startedAt = t.status === "running" ? now : null;
    t.updatedAt = now;
    return t;
  }

  function timerDuration(t, now) {
    return elapsedMs(t, now);
  }

  var ACTION_META = {
    start: { type: "start", label: "开始", title: "开始计时", icon: "play", tone: "blue" },
    pause: { type: "action", label: "暂停", title: "暂停计时", icon: "pause", tone: "amber" },
    resume: { type: "action", label: "继续", title: "继续计时", icon: "play", tone: "blue" },
    check: { type: "poll", label: "检测", title: "检测是否 AC", icon: "search", tone: "cyan" },
    markac: { type: "action", label: "完成", title: "手动标记为 AC", icon: "check", success: true, tone: "success" },
    reset: { type: "action", label: "重置", title: "重置计时", icon: "reset", tone: "yellow" },
    redo: { type: "action", label: "重做", title: "重做", icon: "redo", tone: "purple" },
    remove: { type: "action", label: "清空", title: "取消本次计时", icon: "trash", danger: true, tone: "danger" }
  };

  /* 渲染层按白名单切换 class；顺序与样式表里的 tone 定义保持一致。 */
  var ACTION_TONES = ["danger", "success", "blue", "amber", "cyan", "purple", "yellow"];

  /** @param {string} action @returns {?ActionSpec} */
  function actionMeta(action) {
    var base = ACTION_META[action];
    if (!base) return null;
    var out = {
      action: action,
      type: base.type,
      label: base.label,
      title: base.title,
      icon: base.icon,
      tone: actionTone(action),
      danger: !!base.danger,
      success: !!base.success
    };
    return out;
  }

  /** 动作色调：开始/继续 blue、暂停 amber、检测 cyan、完成 success、重置 yellow、清空 danger、重做 purple。 @param {string} action @returns {string} */
  function actionTone(action) {
    var base = ACTION_META[action];
    if (!base) return "";
    if (base.tone) return base.tone;
    if (base.danger) return "danger";
    if (base.success) return "success";
    return "";
  }

  /** 五槽固定动作矩阵；当前状态不可用的动作只标 disabled，不隐藏也不换位。
   * @param {TimerRecord=} t @returns {ActionSpec[]} */
  function timerSpecs(t) {
    var status = t && t.status ? t.status : "idle";
    /* 完成态首格是重做：回到未创建并保留最近 AC 记录，而不是执行重置。 */
    var toggle = status === "running" ? "pause" :
      status === "paused" ? "resume" : status === "ac" ? "redo" : "start";
    var manualOnly = !!(t && !supportsAutoCheck(t.platform));
    var disabled = {
      start: status === "ac",
      check: !t || status === "idle" || status === "ac" || manualOnly,
      markac: !t || status === "idle" || status === "ac",
      reset: !t || status === "idle" || status === "ac",
      remove: !t || status === "ac"
    };
    return [toggle, "check", "markac", "reset", "remove"].map(function (action) {
      var spec = actionMeta(action);
      spec.disabled = !!disabled[action];
      if (action === "check" && manualOnly) {
        spec.title = ((PLATFORMS[t.platform] && PLATFORMS[t.platform].name) || "该平台") + " 仅支持手动标记 AC";
      }
      return spec;
    });
  }

  function timerStatusText(t) {
    if (!t || t.status === "idle") return "未开始";
    if (t.status === "running") return "计时中";
    if (t.status === "ac") return "已完成";
    if (t.status === "paused") {
      if (t.pausedBy === "auto") return "自动暂停";
      if (t.pausedBy === "tab") return "页面已关闭，已暂停";
      return "已暂停";
    }
    return "未开始";
  }

  function describePoll(res) {
    if (!res) return "后台无响应";
    if (res.state === "ac") return "检测到 AC，已结束计时";
    if (res.ok === false) return "检测出错：" + (res.error || "未知");
    if (res.state === "unconfigured") return res.message || "该平台未配置账号";
    if (res.state === "manual") return res.message || "该平台仅支持手动标记 AC";
    if (res.state === "idle") return "计时器已停止";
    if (res.state === "pending") return "尚未发现 AC";
    return "结果：" + res.state;
  }

  var CONFIRM_TITLE = {
    reset: "重置计时？",
    markac: "标记为 AC？",
    remove: "取消本次计时？"
  };

  var CONFIRM_TEXT = {
    reset: "当前进度将清零，重置后计时保持暂停。",
    markac: "将结束计时并写入 AC 记录。",
    remove: "这条计时会被删除，且无法恢复。",
  };

  function confirmFor(action) {
    if (!CONFIRM_TEXT[action]) return null;
    return {
      action: action,
      title: CONFIRM_TITLE[action] || "确认操作",
      text: CONFIRM_TEXT[action],
      confirmLabel: "确认",
      cancelLabel: "取消"
    };
  }

  /* ---------------- 备份与恢复 ---------------- */

  var BACKUP_VERSION = 1;
  var BACKUP_HISTORY_LIMIT = SYNC_HISTORY_LIMIT;

  function backupClone(value) {
    try { return JSON.parse(JSON.stringify(value)); } catch (e) { return null; }
  }

  function backupText(value, max) {
    if (value == null) return "";
    return String(value).slice(0, max || 200);
  }

  function backupNumber(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function backupSafeKey(key) {
    return key !== "__proto__" && key !== "constructor" && key !== "prototype";
  }

  function backupClamp(value, min, max, fallback) {
    var n = backupNumber(value, fallback);
    return Math.max(min, Math.min(max, Math.round(n)));
  }

  /** 设置备份只接受已知字段，并重新套用默认值与平台归一化。 */
  function sanitizeSettings(raw) {
    var src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    var picked = {};
    Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(src, key)) picked[key] = src[key];
    });
    var s = mergeSettings(picked);
    Object.keys(PLATFORMS).forEach(function (platform) {
      var meta = PLATFORMS[platform];
      if (meta && meta.accountKey) {
        s[meta.accountKey] = backupText(s[meta.accountKey], 80).trim();
      }
    });
    var auto = {};
    var enabled = {};
    Object.keys(PLATFORMS).forEach(function (platform) {
      auto[platform] = !(s.autoStartByPlatform && s.autoStartByPlatform[platform] === false);
      enabled[platform] = !(s.enabledPlatforms && s.enabledPlatforms[platform] === false);
    });
    s.autoStartByPlatform = auto;
    s.enabledPlatforms = enabled;
    s.platformOrder = normalizePlatformOrder(s.platformOrder);
    s.autoPauseMinutes = backupClamp(s.autoPauseMinutes, 0, 1440, 5);
    s.pollSeconds = backupClamp(s.pollSeconds, 5, 3600, 10);
    s.autoSyncMinutes = normalizeAutoSyncMinutes(s.autoSyncMinutes);
    s.notify = !(s.notify === false || s.notify === 0 ||
      s.notify === "0" || s.notify === "false");
    return s;
  }

  /** 导入弹窗只做结构检查；真正的字段清洗和合并仍由 background 完成。 */
  function inspectBackup(raw, kind) {
    var backupKind = kind === "settings" ? "settings" : "timer-data";
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, error: "备份内容不是有效 JSON" };
    }
    if (raw.app !== "OJ Timer") {
      return { ok: false, error: "这不是 OJ Timer 备份" };
    }
    // 旧版 AC JSON 只有 history，没有 kind/timers；按计时数据备份接收。
    var legacy = backupKind === "timer-data" && raw.kind == null &&
      (raw.timers == null || (typeof raw.timers === "object" && !Array.isArray(raw.timers))) &&
      Array.isArray(raw.history);
    if (raw.kind !== backupKind && !legacy) {
      return { ok: false, error: backupKind === "timer-data" ? "请选择计时数据备份" : "请选择设置备份" };
    }
    if (raw.version != null && Number(raw.version) > BACKUP_VERSION) {
      return { ok: false, error: "备份版本过新，请先更新扩展" };
    }
    var exportedAt = typeof raw.exportedAt === "string" ? raw.exportedAt : "";
    if (backupKind === "settings") {
      if (!raw.settings || typeof raw.settings !== "object" || Array.isArray(raw.settings)) {
        return { ok: false, error: "设置备份格式不正确" };
      }
      return { ok: true, kind: backupKind, payload: raw, settings: raw.settings, exportedAt: exportedAt };
    }
    if (legacy) {
      var legacyPayload = {
        app: "OJ Timer",
        kind: "timer-data",
        version: BACKUP_VERSION,
        appVersion: raw.version == null ? "" : raw.version,
        exportedAt: exportedAt,
        timers: raw.timers || {},
        history: raw.history
      };
      return {
        ok: true, kind: "timer-data", payload: legacyPayload, timers: legacyPayload.timers,
        history: legacyPayload.history, exportedAt: exportedAt, timerCount: 0,
        historyCount: legacyPayload.history.length, legacy: true
      };
    }
    if (!raw.timers || typeof raw.timers !== "object" || Array.isArray(raw.timers) || !Array.isArray(raw.history)) {
      return { ok: false, error: "计时数据备份格式不正确" };
    }
    return {
      ok: true, kind: backupKind, payload: raw, timers: raw.timers, history: raw.history, exportedAt: exportedAt,
      timerCount: Object.keys(raw.timers).length, historyCount: raw.history.length, legacy: false
    };
  }

  /** 弹窗导入：先去掉 BOM 和首尾空白，再解析并做结构检查。 */
  function parseBackupText(text, kind) {
    var raw = String(text == null ? "" : text).replace(/^\ufeff/, "").trim();
    if (!raw) return { ok: false, error: "请粘贴备份 JSON" };
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { ok: false, error: "备份不是有效 JSON" };
    }
    return inspectBackup(parsed, kind);
  }

  /** 导出活动计时器：运行中的先冻结为暂停，历史记录原样带走。 */
  function timerBackupSnapshot(timers, history, now) {
    now = now == null ? Date.now() : now;
    var out = {};
    Object.keys(timers || {}).forEach(function (storageKey) {
      var t = timers[storageKey];
      if (!t || typeof t !== "object") return;
      if (t.status !== "running" && t.status !== "paused" && t.status !== "idle") return;
      if (!backupSafeKey(storageKey)) return;
      var key = backupText(t.key || storageKey, 200);
      if (!key || !backupSafeKey(key) || !PLATFORMS[t.platform] || !t.pid) return;
      var copy = backupClone(t);
      if (!copy) return;
      copy.key = key;
      copy.platform = t.platform;
      copy.pid = backupText(t.pid, 80);
      copy.nativeId = t.nativeId == null ? null : backupText(t.nativeId, 80);
      copy.contestId = t.contestId == null ? null : backupNumber(t.contestId, null);
      copy.index = t.index == null ? null : backupText(t.index, 20);
      copy.title = backupText(t.title, 300);
      copy.url = backupText(t.url, 1000);
      copy.status = t.status === "running" ? "paused" : t.status;
      copy.accumulatedMs = t.status === "running"
        ? elapsedMs(t, now)
        : Math.min(MAX_DURATION_MS, Math.max(0, backupNumber(t.accumulatedMs, 0)));
      if (t.status === "idle") copy.accumulatedMs = 0;
      copy.startedAt = null;
      copy.createdAt = Math.max(0, backupNumber(t.createdAt, now));
      copy.updatedAt = now;
      copy.acAt = null;
      copy.durationMs = null;
      copy.pausedBy = t.status === "running" ? "backup"
        : t.status === "paused" ? (t.pausedBy || "user") : null;
      copy.attempts = Math.max(1, Math.round(backupNumber(t.attempts, 1)));
      copy.manualAc = false;
      copy.tabId = null;
      copy.lastSeenAt = 0;
      copy.lastCheckAt = 0;
      copy.lastError = null;
      copy.acwingPassed = false;
      copy.acwingBaselineAt = null;
      copy.acSource = null;
      copy.lastState = null;
      copy.lastNote = null;
      out[key] = copy;
    });
    return {
      timers: out,
      history: Array.isArray(history) ? (backupClone(history) || []) : []
    };
  }

  function normalizeBackupTimer(raw, storageKey, exportedAt, now) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var key = backupText(raw.key || storageKey, 200);
    if (!key || !backupSafeKey(key)) return null;
    if (!PLATFORMS[raw.platform]) return null;
    var pid = backupText(raw.pid, 80).trim();
    if (!pid) return null;
    var status = raw.status;
    if (status !== "idle" && status !== "running" && status !== "paused") return null;
    var t = timerCreate({
      key: key,
      platform: raw.platform,
      pid: pid,
      nativeId: raw.nativeId == null ? null : backupText(raw.nativeId, 80),
      contestId: raw.contestId == null ? null : backupText(raw.contestId, 80),
      index: raw.index == null ? null : backupText(raw.index, 20),
      title: backupText(raw.title, 300),
      url: backupText(raw.url, 1000)
    }, null, now);
    t.createdAt = Math.max(0, backupNumber(raw.createdAt, now));
    t.attempts = Math.max(1, Math.round(backupNumber(raw.attempts, 1)));
    t.accumulatedMs = Math.min(MAX_DURATION_MS,
      Math.max(0, backupNumber(raw.accumulatedMs, 0)));
    t.startedAt = null;
    t.updatedAt = now;
    t.status = status;
    if (status === "idle") {
      t.accumulatedMs = 0;
      t.pausedBy = null;
    } else if (status === "paused") {
      t.pausedBy = raw.pausedBy === "auto" || raw.pausedBy === "tab"
        ? raw.pausedBy : "user";
    } else {
      var started = backupNumber(raw.startedAt, 0);
      if (started > 0 && exportedAt > started) {
        t.accumulatedMs = Math.min(MAX_DURATION_MS,
          t.accumulatedMs + exportedAt - started);
      }
      t.status = "paused";
      t.pausedBy = "backup";
    }
    t.tabId = null;
    t.lastSeenAt = 0;
    t.lastCheckAt = 0;
    t.lastError = null;
    t.acwingPassed = false;
    t.acwingBaselineAt = null;
    t.acSource = null;
    t.lastState = null;
    t.lastNote = null;
    return t;
  }

  function normalizeBackupHistory(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    if (!PLATFORMS[raw.platform]) return null;
    var key = backupText(raw.key, 200);
    if (!key || !backupSafeKey(key)) return null;
    var acAt = backupNumber(raw.acAt == null ? raw.finishedAt : raw.acAt, 0);
    var duration = backupNumber(raw.durationMs == null ? raw.duration : raw.durationMs, -1);
    if (acAt <= 0 || duration < 0) return null;
    return {
      key: key,
      platform: raw.platform,
      pid: backupText(raw.pid, 80),
      title: backupText(raw.title, 300),
      url: backupText(raw.url, 1000),
      durationMs: Math.min(MAX_DURATION_MS, Math.floor(duration)),
      acAt: acAt,
      updatedAt: Math.max(acAt, backupNumber(raw.updatedAt, acAt)),
      manual: !!raw.manual
    };
  }

  function normalizeSyncTombstone(raw) {
    if (!raw || typeof raw !== "object") return null;
    var key = backupText(raw.key, 160);
    var acAt = Math.floor(backupNumber(raw.acAt, 0));
    var deletedAt = Math.floor(backupNumber(raw.deletedAt, 0));
    if (!key || acAt <= 0 || deletedAt <= 0) return null;
    return { key: key, acAt: acAt, deletedAt: deletedAt };
  }

  function mergeSyncTombstones(localDeleted, remoteDeleted) {
    var out = [];
    var index = Object.create(null);
    var invalid = 0;
    var lists = [
      Array.isArray(localDeleted) ? localDeleted : [],
      Array.isArray(remoteDeleted) ? remoteDeleted : []
    ];
    lists.forEach(function (list) {
      list.forEach(function (raw) {
        var d = normalizeSyncTombstone(raw);
        if (!d) { invalid++; return; }
        var sig = String(d.key) + "\u0000" + String(d.acAt);
        if (index[sig] != null) {
          if (d.deletedAt > out[index[sig]].deletedAt) out[index[sig]] = d;
          return;
        }
        index[sig] = out.length;
        out.push(d);
      });
    });
    out.sort(function (a, b) { return b.deletedAt - a.deletedAt; });
    if (out.length > SYNC_DELETED_LIMIT) out.length = SYNC_DELETED_LIMIT;
    return { tombstones: out, invalid: invalid };
  }

  /** 合并两端的 AC 历史与删除墓碑；删除时间不早于记录更新时间时，记录保持删除。 */
  function mergeSyncHistory(localHistory, remoteHistory, limit, localDeleted, remoteDeleted) {
    var max = limit == null ? SYNC_HISTORY_LIMIT : limit;
    var out = [];
    var index = Object.create(null);
    var invalidLocal = 0;
    var local = Array.isArray(localHistory) ? localHistory : [];
    var remote = Array.isArray(remoteHistory) ? remoteHistory : [];

    function sigOf(h) { return String(h.key) + "\u0000" + String(h.acAt); }

    local.forEach(function (raw) {
      var h = normalizeBackupHistory(raw);
      if (!h) { invalidLocal++; return; }
      var sig = sigOf(h);
      if (index[sig] != null) {
        var old = out[index[sig]];
        if (h.updatedAt > old.updatedAt) out[index[sig]] = h;
        return;
      }
      index[sig] = out.length;
      out.push(h);
    });

    var added = 0;
    var updated = 0;
    var skipped = 0;
    var invalid = 0;
    var addedSigs = Object.create(null);
    var updatedSigs = Object.create(null);
    remote.forEach(function (raw) {
      var h = normalizeBackupHistory(raw);
      if (!h) { invalid++; return; }
      var sig = sigOf(h);
      if (index[sig] != null) {
        var cur = out[index[sig]];
        if (h.updatedAt > cur.updatedAt) {
          out[index[sig]] = h;
          updatedSigs[sig] = true;
        } else {
          skipped++;
        }
        return;
      }
      index[sig] = out.length;
      out.push(h);
      addedSigs[sig] = true;
    });

    var tombstoneMerge = mergeSyncTombstones(localDeleted, remoteDeleted);
    var tombBySig = Object.create(null);
    tombstoneMerge.tombstones.forEach(function (d) {
      tombBySig[String(d.key) + "\u0000" + String(d.acAt)] = d;
    });

    var deleted = 0;
    var kept = [];
    out.forEach(function (h) {
      var sig = sigOf(h);
      var tomb = tombBySig[sig];
      if (tomb) {
        if (tomb.deletedAt >= h.updatedAt) { deleted++; return; }
        delete tombBySig[sig];
      }
      if (addedSigs[sig]) added++;
      else if (updatedSigs[sig]) updated++;
      kept.push(h);
    });

    kept.sort(function (a, b) { return (b.acAt || 0) - (a.acAt || 0); });
    if (kept.length > max) kept.length = max;
    var deletedHistory = Object.keys(tombBySig).map(function (k) { return tombBySig[k]; });
    deletedHistory.sort(function (a, b) { return b.deletedAt - a.deletedAt; });
    if (deletedHistory.length > SYNC_DELETED_LIMIT) deletedHistory.length = SYNC_DELETED_LIMIT;

    return {
      history: kept,
      deletedHistory: deletedHistory,
      added: added,
      updated: updated,
      skipped: skipped,
      invalid: invalid,
      invalidLocal: invalidLocal,
      deleted: deleted,
      deletedCount: deletedHistory.length,
      deletedInvalid: tombstoneMerge.invalid,
      localCount: local.length,
      remoteCount: remote.length
    };
  }

  function isSyncTimerActive(status) {
    return status === "running" || status === "paused";
  }

  /** 取当前未完成计时器的轻量快照；不携带 tabId，避免跨设备指向错误标签页。 */
  function syncTimerSnapshot(timers, currentKey, now) {
    now = now == null ? Date.now() : now;
    var list = Object.keys(timers || {}).map(function (k) { return timers[k]; })
      .filter(function (t) { return !!(t && t.key && isSyncTimerActive(t.status)); })
      .sort(function (a, b) { return (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0); })
      .slice(0, SYNC_TIMER_LIMIT)
      .map(function (t) {
        return {
          key: t.key,
          platform: t.platform,
          pid: t.pid,
          nativeId: t.nativeId == null ? null : String(t.nativeId),
          contestId: t.contestId || null,
          index: t.index || null,
          title: backupText(t.title, 300),
          url: backupText(t.url, 1000),
          status: t.status,
          elapsedMs: elapsedMs(t, now),
          createdAt: Number(t.createdAt) || 0,
          updatedAt: now,
          pausedBy: t.status === "paused" ? (t.pausedBy || "user") : null,
          attempts: Math.max(1, Number(t.attempts) || 1),
          manualAc: !!t.manualAc
        };
      });
    var current = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === currentKey) { current = currentKey; break; }
    }
    return { timers: list, current: current };
  }

  /* 远端计时器统一以暂停快照导入：不替用户在其他设备上继续走表。 */
  function syncTimerRecord(raw, now) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    if (!PLATFORMS[raw.platform]) return null;
    var key = backupText(raw.key, 200);
    if (!key || !backupSafeKey(key)) return null;
    if (!isSyncTimerActive(raw.status)) return null;
    var pid = backupText(raw.pid, 80);
    if (!pid) return null;
    var elapsed = backupNumber(raw.elapsedMs, -1);
    if (elapsed < 0) {
      elapsed = backupNumber(raw.accumulatedMs, 0);
      var started = backupNumber(raw.startedAt, 0);
      if (raw.status === "running" && started > 0) elapsed += Math.max(0, now - started);
    }
    elapsed = Math.min(MAX_DURATION_MS, Math.max(0, Math.floor(elapsed)));
    var createdAt = backupNumber(raw.createdAt, 0);
    if (createdAt <= 0) createdAt = now;
    var updatedAt = backupNumber(raw.updatedAt, 0);
    if (updatedAt <= 0) updatedAt = now;
    return {
      key: key,
      platform: raw.platform,
      pid: pid,
      nativeId: raw.nativeId == null ? null : backupText(raw.nativeId, 80),
      contestId: raw.contestId || null,
      index: raw.index || null,
      title: backupText(raw.title, 300),
      url: backupText(raw.url, 1000),
      status: "paused",
      startedAt: null,
      accumulatedMs: elapsed,
      createdAt: createdAt,
      updatedAt: updatedAt,
      acAt: null,
      durationMs: null,
      pausedBy: "sync",
      attempts: Math.max(1, Number(raw.attempts) || 1),
      manualAc: !!raw.manualAc,
      tabId: null,
      lastSeenAt: now,
      lastCheckAt: 0,
      lastError: null,
      acwingPassed: false,
      acwingBaselineAt: null
    };
  }

  /** 合并同步计时器：本地运行中/已完成的不被覆盖；远端较新的暂停快照才更新。 */
  function mergeSyncTimers(localTimers, remoteTimers, now) {
    now = now == null ? Date.now() : now;
    var out = {};
    var local = localTimers && typeof localTimers === "object" ? localTimers : {};
    Object.keys(local).forEach(function (k) {
      var t = local[k];
      if (t && t.key) out[k] = t;
    });
    var remote = Array.isArray(remoteTimers) ? remoteTimers : [];
    var added = 0, updated = 0, skipped = 0, invalid = 0;
    remote.forEach(function (raw) {
      var timer = syncTimerRecord(raw, now);
      if (!timer) { invalid++; return; }
      var cur = out[timer.key];
      if (!cur) {
        timer.updatedAt = now;
        out[timer.key] = timer;
        added++;
        return;
      }
      if (cur.status === "running" || cur.status === "ac") { skipped++; return; }
      if (timer.updatedAt > (Number(cur.updatedAt) || 0)) {
        timer.updatedAt = now;
        out[timer.key] = timer;
        updated++;
      } else {
        skipped++;
      }
    });
    var count = 0;
    Object.keys(out).forEach(function (k) {
      if (isSyncTimerActive(out[k].status)) count++;
    });
    return {
      timers: out,
      added: added,
      updated: updated,
      skipped: skipped,
      invalid: invalid,
      remoteCount: remote.length,
      count: count
    };
  }

  /** 把一次同步的统计压成一行本地摘要；只含数量，不含题目或账号信息。 */
  function syncResultSummary(res) {
    res = res && typeof res === "object" ? res : {};
    var parts = [];
    if (res.created) parts.push("已创建 Gist");
    if (res.timersAdded) parts.push("新增 " + res.timersAdded + " 个进行中的计时器");
    if (res.timersUpdated) parts.push("更新 " + res.timersUpdated + " 个进行中的计时器");
    if (res.timersRemoved) parts.push("清理 " + res.timersRemoved + " 个已结束的计时器");
    if (res.timersInvalid) parts.push("跳过 " + res.timersInvalid + " 个损坏计时器");
    if (res.currentApplied) parts.push("已切换到远端当前题目");
    if (res.historyAdded) parts.push("新增 " + res.historyAdded + " 条 AC");
    if (res.historyUpdated) parts.push("更新 " + res.historyUpdated + " 条 AC");
    if (res.historyDeleted) parts.push("删除 " + res.historyDeleted + " 条 AC");
    if (res.historyInvalid) parts.push("跳过 " + res.historyInvalid + " 条损坏记录");
    if (!parts.length) parts.push("已是最新");
    if (res.timerCount != null) parts.push("共 " + res.timerCount + " 个进行中");
    if (res.historyCount != null) parts.push("共 " + res.historyCount + " 条 AC");
    return parts.join(" · ");
  }

  /** 远端历史里出现 AC 后，删除在 AC 之前开始、已被另一台设备结束的本地活动计时器；
   *  AC 之后才开始的是新一次尝试，保留。 */
  function reconcileSyncTimersWithHistory(timers, history) {
    var out = {};
    Object.keys(timers || {}).forEach(function (k) {
      if (timers[k] && typeof timers[k] === "object") out[k] = timers[k];
    });
    var latest = Object.create(null);
    (Array.isArray(history) ? history : []).forEach(function (h) {
      if (!h || !h.key) return;
      var at = Number(h.acAt);
      if (!isFinite(at) || at <= 0) return;
      if (!(h.key in latest) || at > latest[h.key]) latest[h.key] = at;
    });
    var removed = 0;
    Object.keys(out).forEach(function (k) {
      var t = out[k];
      if (!t || !t.key || !isSyncTimerActive(t.status)) return;
      var acAt = latest[t.key];
      if (!acAt) return;
      var began = Number(t.createdAt);
      if (!isFinite(began) || began <= 0) began = Number(t.startedAt);
      if (!isFinite(began) || began <= 0) began = 0;
      if (began <= acAt) {
        delete out[k];
        removed++;
      }
    });
    var count = 0;
    Object.keys(out).forEach(function (k) {
      if (isSyncTimerActive(out[k].status)) count++;
    });
    return { timers: out, removed: removed, count: count };
  }

  /** 同一道题按开始时间（createdAt）判断：同一开始时间保留本地，不同开始时间作为另一次计时导入。 */
  function uniqueBackupTimerKey(baseKey, createdAt, outTimers) {
    var base = backupText(baseKey, 160) || "timer";
    var candidate = base + "@" + (createdAt || 0);
    var n = 1;
    while (Object.prototype.hasOwnProperty.call(outTimers, candidate)) {
      n++;
      candidate = base + "@" + (createdAt || 0) + "~" + n;
    }
    return backupText(candidate, 200);
  }

  /** 合并计时数据备份：同一道题按开始时间判断，同一次保留本地，不同一次导入；历史按 key+acAt 去重。 */
  function mergeTimerBackup(timers, history, payload, now) {
    now = now == null ? Date.now() : now;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { ok: false, error: "备份文件格式不正确" };
    }
    if (payload.kind && payload.kind !== "timer-data") {
      return { ok: false, error: "不是计时数据备份" };
    }
    var srcTimers = payload.timers;
    var srcHistory = payload.history;
    if (!srcTimers || typeof srcTimers !== "object" || Array.isArray(srcTimers)) {
      return { ok: false, error: "备份缺少计时数据" };
    }
    if (!Array.isArray(srcHistory)) {
      return { ok: false, error: "备份缺少 AC 历史" };
    }
    var exportedAt = now;
    if (typeof payload.exportedAt === "string") {
      var parsed = Date.parse(payload.exportedAt);
      if (isFinite(parsed)) exportedAt = parsed;
    }

    var outTimers = {};
    Object.keys(timers || {}).forEach(function (k) {
      if (backupSafeKey(k)) outTimers[k] = timers[k];
    });
    var timersAdded = 0;
    var timersSkipped = 0;
    var timersInvalid = 0;
    Object.keys(srcTimers).forEach(function (storageKey) {
      if (!backupSafeKey(storageKey)) { timersInvalid++; return; }
      var t = normalizeBackupTimer(srcTimers[storageKey], storageKey, exportedAt, now);
      if (!t) { timersInvalid++; return; }
      var duplicate = false;
      Object.keys(outTimers).some(function (k) {
        var cur = outTimers[k];
        if (!cur || typeof cur !== "object") return false;
        if (cur.platform !== t.platform) return false;
        if (String(cur.pid || "") !== String(t.pid || "")) return false;
        if ((Number(cur.createdAt) || 0) !== (Number(t.createdAt) || 0)) return false;
        duplicate = true;
        return true;
      });
      if (duplicate) { timersSkipped++; return; }
      var key = t.key;
      if (Object.prototype.hasOwnProperty.call(outTimers, key)) {
        key = uniqueBackupTimerKey(key, t.createdAt, outTimers);
        t.key = key;
      }
      outTimers[key] = t;
      timersAdded++;
    });

    var outHistory = Array.isArray(history) ? history.slice() : [];
    var seen = Object.create(null);
    outHistory.forEach(function (h) {
      if (h && h.key != null && h.acAt != null) {
        seen[String(h.key) + "\u0000" + String(h.acAt)] = true;
      }
    });
    var historyAdded = 0;
    var historySkipped = 0;
    var historyInvalid = 0;
    srcHistory.forEach(function (raw) {
      var h = normalizeBackupHistory(raw);
      if (!h) { historyInvalid++; return; }
      var sig = String(h.key) + "\u0000" + String(h.acAt);
      if (seen[sig]) { historySkipped++; return; }
      seen[sig] = true;
      outHistory.push(h);
      historyAdded++;
    });
    outHistory.sort(function (a, b) {
      return (Number(b && b.acAt) || 0) - (Number(a && a.acAt) || 0);
    });
    if (outHistory.length > BACKUP_HISTORY_LIMIT) {
      outHistory.length = BACKUP_HISTORY_LIMIT;
    }
    return {
      ok: true,
      timers: outTimers,
      history: outHistory,
      timersAdded: timersAdded,
      timersSkipped: timersSkipped,
      timersInvalid: timersInvalid,
      historyAdded: historyAdded,
      historySkipped: historySkipped,
      historyInvalid: historyInvalid
    };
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
    SYNC_DISCONNECT: "sync:disconnect",
    SYNC_STATUS: "sync:status",
    UI_SAVE_PILL: "ui:savePill",
    RELAY_FETCH: "relayFetch",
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

  var Timer = {
    STATUS: TIMER_STATUS,
    create: timerCreate,
    begin: timerBegin,
    pause: timerPause,
    resume: timerResume,
    reset: timerReset,
    finish: timerFinish,
    setElapsed: timerSetElapsed,
    duration: timerDuration,
    actionSpecs: timerSpecs,
    actionMeta: actionMeta,
    actionTone: actionTone,
    actionTones: ACTION_TONES,
    statusText: timerStatusText,
    describePoll: describePoll,
    confirmFor: confirmFor
  };

  return {
    ext: ext,
    AUTO_SYNC_OPTIONS: AUTO_SYNC_OPTIONS,
    normalizeAutoSyncMinutes: normalizeAutoSyncMinutes,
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
    STATE_DEFAULTS: STATE_DEFAULTS,
    SYNC_DEFAULTS: SYNC_DEFAULTS,
    SYNC_DRAFT_KEY: SYNC_DRAFT_KEY,
    SYNC_FILE: SYNC_FILE,
    SYNC_HISTORY_LIMIT: SYNC_HISTORY_LIMIT,
    SYNC_TIMER_LIMIT: SYNC_TIMER_LIMIT,
    SYNC_DELETED_LIMIT: SYNC_DELETED_LIMIT,
    GIST_BUDGET_BYTES: GIST_BUDGET_BYTES,
    localHistoryLimit: localHistoryLimit,
    gistPayloadBytes: gistPayloadBytes,
    gistBudgetState: gistBudgetState,
    mergeSyncConfig: mergeSyncConfig,
    mergeSyncHistory: mergeSyncHistory,
    syncTimerSnapshot: syncTimerSnapshot,
    mergeSyncTimers: mergeSyncTimers,
    syncResultSummary: syncResultSummary,
    reconcileSyncTimersWithHistory: reconcileSyncTimersWithHistory,
    readState: readState,
    readSyncDraft: readSyncDraft,
    saveSyncDraft: saveSyncDraft,
    clearSyncDraft: clearSyncDraft,
    timerBackupSnapshot: timerBackupSnapshot,
    mergeTimerBackup: mergeTimerBackup,
    sanitizeSettings: sanitizeSettings,
    inspectBackup: inspectBackup,
    parseBackupText: parseBackupText,
    Msg: Msg,
    Icons: Icons,
    Timer: Timer,
    gemSvg: gemSvg,
    navChipSvg: navChipSvg,
    pixelSvg: pixelSvg
  };
})();
