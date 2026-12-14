/* OJ Timer — 后台逻辑：计时状态机、存储唯一写入口与消息编排。
   Chrome/Edge 以 service worker 运行，Firefox 以 event page 运行。 */
/* global OJ */
if (typeof importScripts === "function" && typeof OJ === "undefined") {
  importScripts("common.js", "polling.js");
}

var ext = OJ.ext;
var MIN_POLL_MS = 6000;            // 两次相邻检测的最小间隔
/* AC 只认本轮计时开始之后提交的；不回看开始前的旧 AC。 */
var STALE_MS = 6 * 60 * 60 * 1000; // 单题连续计时超过 6 小时自动暂停
/* 本机历史条数上限由 storage.local 配额推导，见 OJ.localHistoryLimit。 */
var AUTO_SYNC_ALARM = "oj-sync";

var storeLock = Promise.resolve();
var autoSyncAlarmLock = Promise.resolve();
var syncInFlight = false;

function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

var readState = OJ.readState;

/* 串行化所有写操作，避免轮询与用户操作互相覆盖。 */
function withStore(task) {
  var run = storeLock.then(async function () {
    var state = await readState();
    var result = await task(state);
    await ext.storage.local.set({
      timers: state.timers,
      history: state.history,
      deletedHistory: state.deletedHistory || [],
      settings: state.settings,
      ui: state.ui,
      sync: state.sync
    });
    return result;
  });
  storeLock = run.catch(function () {});
  return run;
}



function currentInfo(p, tabId, t) {
  return {
    key: p.key,
    platform: p.platform,
    pid: p.pid,
    nativeId: (t && t.nativeId) || p.nativeId || null,
    title: (t && t.title) || p.title || "",
    url: (t && t.url) || p.url || "",
    tabId: tabId == null ? (t ? t.tabId : null) : tabId,
    at: Date.now()
  };
}

function cleanTabTitle(raw) {
  return OJ.cleanProblemTitle(raw);
}

function tabTitleIsWeak(title, p) {
  return !title || title === p.index || title === p.pid || title.length <= 2;
}

function betterTabTitle(oldTitle, tabTitle, p) {
  if (!oldTitle) return tabTitle;
  if (!tabTitle) return oldTitle;
  if (tabTitleIsWeak(tabTitle, p)) return oldTitle;
  if (oldTitle.length > tabTitle.length && oldTitle.indexOf(tabTitle) === 0) return oldTitle;
  return tabTitle;
}

function tabProblemInfo(tab, timers, current) {
  if (!tab || tab.id == null) return null;
  var p = OJ.parseProblem(tab.url || "");
  if (!p) return null;
  var t = timers ? timers[p.key] : null;
  var keep = current && current.key === p.key ? current.title || "" : "";
  var tabTitle = cleanTabTitle(tab.title, p.platform);
  p.title = (t && t.title) || betterTabTitle(keep, tabTitle, p);
  return currentInfo(p, tab.id, t);
}

async function syncTab(tab) {
  if (!tab || tab.id == null) return null;
  return withStore(function (s) {
    var info = tabProblemInfo(tab, s.timers, s.ui && s.ui.current);
    /* 非题目页（提交、评测、查资料等）保留上一道题，弹窗大计时器不消失。 */
    if (info) s.ui.current = info;
    return info || (s.ui && s.ui.current) || null;
  });
}

async function syncActiveTab() {
  if (!ext.tabs || !ext.tabs.query) return null;
  try {
    var tabs = await ext.tabs.query({ active: true, lastFocusedWindow: true });
    return await syncTab(tabs && tabs[0]);
  } catch (e) {
    return null;
  }
}

/* storage.local 的配额（Chrome 为 10MB）；Firefox 不提供该字段时按缺省值处理。 */
function localQuotaBytes() {
  try { return ext.storage.local.QUOTA_BYTES; } catch (e) { return undefined; }
}

function pushHistory(state, t, durationMs, acAt) {
  state.deletedHistory = (state.deletedHistory || []).filter(function (d) {
    return !(d.key === t.key && Number(d.acAt) === Number(acAt));
  });
  state.history.unshift({
    key: t.key,
    platform: t.platform,
    pid: t.pid,
    title: t.title,
    url: t.url,
    durationMs: durationMs,
    acAt: acAt,
    updatedAt: acAt,
    manual: !!t.manualAc
  });
  var limit = OJ.localHistoryLimit(localQuotaBytes());
  if (state.history.length > limit) {
    /* 只有配额真的满了才截断；标记给设置页提示，避免静默丢记录。 */
    state.history.length = limit;
    state.ui = state.ui || {};
    state.ui.historyFull = true;
  }
}

/* ---------------- 消息入口 ---------------- */

function senderIsActive(sender) {
  return !(sender && sender.tab) || sender.tab.active !== false;
}

async function handleMessage(msg, sender) {
  var tabId = sender && sender.tab ? sender.tab.id : null;
  switch (msg && msg.type) {
    case "hello": return enterProblem(msg.problem, tabId, senderIsActive(sender));
    case "start": return startProblem(msg.problem, tabId, senderIsActive(sender));
    case "syncActive": return syncActiveTab();
    case "action": return applyAction(msg.key, msg.action);
    case "removeHistory": return removeHistory(msg.key, msg.acAt);
    case OJ.Msg.EDIT_TIMER: return editTimer(msg.key, msg.elapsedMs);
    case OJ.Msg.EDIT_HISTORY: return editHistory(msg.key, msg.acAt, msg.durationMs);
    case "poll": return pollKey(msg.key, !!msg.force);
    case "acFound": return finishAcFound(msg.key);
    case "state": return getTimerState(msg.key);
    case OJ.Msg.SETTINGS_SAVE: return saveSettings(msg.settings);
    case OJ.Msg.SETTINGS_IMPORT: return importSettings(msg.settings);
    case OJ.Msg.TIMER_IMPORT: return importTimerData(msg.payload);
    case OJ.Msg.SYNC_RUN: return runGistSync(msg);
    case OJ.Msg.SYNC_DISCONNECT: return disconnectGist();
    case OJ.Msg.SYNC_STATUS: return getSyncStatus();
    case OJ.Msg.UI_SAVE_PILL: return savePillUI(msg.pos);
    default: return { ok: false, error: "unknown message" };
  }
}

async function getTimerState(key) {
  var s = await readState();
  return { ok: true, timer: s.timers[key] ? clone(s.timers[key]) : null, settings: s.settings };
}

async function enterProblem(p, tabId, active) {
  if (!p || !p.key) return { ok: false, error: "bad problem" };
  var out = await withStore(async function (s) {
    var t = s.timers[p.key];
    if (!t) {
      /* 已经 AC 过的题目不再自动开计时，必须由用户手动开始。 */
      var done = (s.history || []).some(function (h) { return h && h.key === p.key; });
      if (done || !OJ.autoStartFor(p.platform, s.settings)) {
        if (active !== false) s.ui.current = currentInfo(p, tabId, null);
        return { timer: null };
      }
      t = s.timers[p.key] = OJ.Timer.create(p, tabId, Date.now());
    } else {
      if (p.title && p.title !== t.title) t.title = p.title;
      if (p.url) t.url = p.url;
      if (tabId != null) t.tabId = tabId;
      t.lastSeenAt = Date.now();
      if (t.status === "paused" && t.pausedBy === "auto") OJ.Timer.resume(t);
      else if (t.status === "running" && !t.startedAt) OJ.Timer.begin(t);
    }
    if (active !== false) s.ui.current = currentInfo(p, tabId, t);
    return { timer: clone(t) };
  });
  await updateBadge();
  return { ok: true, timer: out.timer };
}

async function startProblem(p, tabId, active) {
  if (!p || !p.key) return { ok: false, error: "bad problem" };
  var out = await withStore(async function (s) {
    if (tabId == null && s.ui.current && s.ui.current.key === p.key) {
      tabId = s.ui.current.tabId != null ? s.ui.current.tabId : null;
    }
    var t = s.timers[p.key];
    if (!t) t = s.timers[p.key] = OJ.Timer.create(p, tabId, Date.now());
    else OJ.Timer.begin(t, Date.now());
    if (tabId != null) t.tabId = tabId;
    if (active !== false) s.ui.current = currentInfo(p, t.tabId != null ? t.tabId : null, t);
    return { timer: clone(t) };
  });
  await updateBadge();
  return { ok: true, timer: out.timer };
}

async function applyAction(key, action) {
  if (!key) return { ok: false, error: "bad key" };
  var out = await withStore(async function (s) {
    var t = s.timers[key];
    if (!t) return { ok: false, error: "timer not found" };
    var now = Date.now();

    if (action === "pause" || action === "autopause") {
      OJ.Timer.pause(t, now, action === "autopause" ? "auto" : "user");
    } else if (action === "resume") {
      OJ.Timer.resume(t, now);
    } else if (action === "reset") {
      /* 重置只清零并暂停，计时器保留；完成态走单独的 redo。 */
      OJ.Timer.reset(t, now);
    } else if (action === "redo") {
      if (t.status !== "ac") return { ok: false, error: "只有已完成的计时可以重做" };
      /* 重做清空计时器，保留当前题目与 AC 记录，等待用户重新点开始。 */
      delete s.timers[key];
      return { ok: true, timer: null };
    } else if (action === "markac") {
      var dur = OJ.Timer.finish(t, now, { manual: true });
      if (dur != null) pushHistory(s, t, dur, now);
    } else if (action === "remove") {
      delete s.timers[key];
      /* 清空计时保留当前题目，弹窗仍显示题名并可直接重新开始。 */
      return { ok: true, timer: null };
    } else {
      return { ok: false, error: "unknown action" };
    }
    t.updatedAt = now;
    return { ok: true, timer: clone(t) };
  });
  await updateBadge();
  return out;
}

/* 用户输入的用时必须先通过共享边界，避免负数、NaN 或超长值写入存储。 */
function durationValue(value) {
  var n = Number(value);
  if (!isFinite(n) || n < 0 || n > OJ.MAX_DURATION_MS) return null;
  return Math.floor(n);
}

async function editTimer(key, elapsedMs) {
  if (!key) return { ok: false, error: "bad key" };
  var ms = durationValue(elapsedMs);
  if (ms == null) return { ok: false, error: "bad duration" };
  var out = await withStore(function (s) {
    var t = s.timers[key];
    if (!t) return { ok: false, error: "timer not found" };
    if (t.status !== "running" && t.status !== "paused") {
      return { ok: false, error: "timer not editable" };
    }
    OJ.Timer.setElapsed(t, ms, Date.now());
    return { ok: true, timer: clone(t) };
  });
  await updateBadge();
  return out;
}

async function editHistory(key, acAt, durationMs) {
  if (!key) return { ok: false, error: "bad key" };
  var ms = durationValue(durationMs);
  if (ms == null) return { ok: false, error: "bad duration" };
  return withStore(function (s) {
    for (var i = 0; i < s.history.length; i++) {
      var h = s.history[i];
      if (h.key === key && Number(h.acAt) === Number(acAt)) {
        h.durationMs = ms;
        h.updatedAt = Date.now();
        return { ok: true, record: clone(h) };
      }
    }
    return { ok: false, error: "history not found" };
  });
}

async function removeHistory(key, acAt) {
  if (!key) return { ok: false, error: "bad key" };
  return withStore(function (s) {
    for (var i = 0; i < s.history.length; i++) {
      var h = s.history[i];
      if (h.key === key && Number(h.acAt) === Number(acAt)) {
        var when = Date.now();
        s.deletedHistory = (s.deletedHistory || []).filter(function (d) {
          return !(d.key === key && Number(d.acAt) === Number(acAt));
        });
        s.deletedHistory.unshift({ key: key, acAt: Number(acAt), deletedAt: when });
        s.deletedHistory.sort(function (a, b) { return b.deletedAt - a.deletedAt; });
        if (s.deletedHistory.length > OJ.SYNC_DELETED_LIMIT) {
          s.deletedHistory.length = OJ.SYNC_DELETED_LIMIT;
        }
        s.history.splice(i, 1);
        return { ok: true, deletedAt: when };
      }
    }
    return { ok: false, error: "history not found" };
  });
}

async function saveSettings(patch) {
  var result = await withStore(function (s) {
    s.settings = OJ.mergeSettings(Object.assign({}, s.settings, patch || {}));
    return { ok: true, settings: clone(s.settings) };
  });
  try { await ensureAutoSyncAlarm(false); } catch (e) { /* 设置保存不应因闹钟失败而失败 */ }
  return result;
}

async function importTimerData(payload) {
  return withStore(function (s) {
    var res = OJ.mergeTimerBackup(s.timers, s.history, payload, Date.now());
    if (!res.ok) return res;
    s.timers = res.timers;
    s.history = res.history;
    var restored = Object.create(null);
    s.history.forEach(function (h) {
      restored[String(h.key) + "\u0000" + String(h.acAt)] = true;
    });
    s.deletedHistory = (s.deletedHistory || []).filter(function (d) {
      return !restored[String(d.key) + "\u0000" + String(d.acAt)];
    });
    return {
      ok: true,
      timersAdded: res.timersAdded,
      timersSkipped: res.timersSkipped,
      timersInvalid: res.timersInvalid,
      historyAdded: res.historyAdded,
      historySkipped: res.historySkipped,
      historyInvalid: res.historyInvalid
    };
  });
}

async function importSettings(raw) {
  var result = await withStore(function (s) {
    s.settings = OJ.sanitizeSettings(raw);
    return { ok: true, settings: clone(s.settings) };
  });
  try { await ensureAutoSyncAlarm(false); } catch (e) { /* 设置导入不应因闹钟失败而失败 */ }
  return result;
}

/* ---------------- Gist 跨设备同步（手动与自动） ---------------- */

var GIST_API = "https://api.github.com/gists";
var GIST_TIMEOUT_MS = 15000;
var GIST_DESCRIPTION = "OJ Timer 跨设备同步（secret gist）";

function readSyncToken() {
  return ext.storage.local.get({ syncToken: "" }).then(function (raw) {
    return raw && typeof raw.syncToken === "string" ? raw.syncToken : "";
  }).catch(function () { return ""; });
}

function saveSyncToken(token) {
  return ext.storage.local.set({ syncToken: token });
}

async function getSyncStatus() {
  var token = await readSyncToken();
  return { ok: true, hasToken: !!token };
}

function clearSyncToken() {
  return ext.storage.local.set({ syncToken: "" });
}

function syncError(message, code) {
  var err = new Error(message);
  err.code = code || "sync";
  return err;
}

function gistHttpError(status) {
  var message = "GitHub 请求失败（HTTP " + status + "）";
  if (status === 401) message = "Token 无效或已过期";
  else if (status === 403) message = "Token 没有 Gist 权限，或触发了 GitHub 限流";
  else if (status === 404) message = "Gist 不存在或无权访问";
  else if (status === 422) message = "Gist 数据被 GitHub 拒绝";
  else if (status >= 500) message = "GitHub 服务暂时不可用（HTTP " + status + "）";
  return syncError(message, "http-" + status);
}

async function gistRequest(method, path, token, body) {
  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, GIST_TIMEOUT_MS);
  var res;
  try {
    res = await fetch(GIST_API + path, {
      method: method,
      headers: {
        "Authorization": "Bearer " + token,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json"
      },
      body: body == null ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store"
    });
  } catch (e) {
    if (e && e.name === "AbortError") throw syncError("GitHub 请求超时", "timeout");
    throw syncError("网络不可达", "network");
  } finally {
    clearTimeout(timer);
  }
  var text = "";
  try {
    text = await res.text();
  } catch (e) {
    throw syncError("读取 GitHub 响应失败", "network");
  }
  var data = null;
  if (text) {
    try { data = JSON.parse(text); } catch (e) { data = null; }
  }
  if (!res.ok) throw gistHttpError(res.status);
  return data || {};
}

function normalizeGistId(raw) {
  var id = String(raw == null ? "" : raw).trim();
  if (!id) return "";
  var match = id.match(/gist\.github\.com\/(?:[^/]+\/)?([^/?#]+)/i);
  if (match) id = match[1];
  return id.replace(/[?#].*$/, "").slice(0, 100);
}

function parseGistPayload(gist) {
  var files = gist && gist.files;
  var file = files && files[OJ.SYNC_FILE];
  if (!file) throw syncError("Gist 里没有 " + OJ.SYNC_FILE, "format");
  if (file.truncated) throw syncError("Gist 文件过大，GitHub 只返回了片段", "format");
  var content = typeof file.content === "string" ? file.content : "";
  if (!content.trim()) throw syncError("Gist 同步文件是空的", "format");
  var raw;
  try { raw = JSON.parse(content); } catch (e) { throw syncError("Gist 同步文件不是有效 JSON", "format"); }
  if (!raw || typeof raw !== "object" || raw.app !== "OJ Timer" || raw.kind !== "sync") {
    throw syncError("Gist 同步文件格式不正确", "format");
  }
  if (Number(raw.version) > 2) throw syncError("Gist 数据版本过新，请先更新扩展", "format");
  if (!Array.isArray(raw.history)) throw syncError("Gist 同步文件缺少 AC 记录", "format");
  if (raw.deletedHistory != null && !Array.isArray(raw.deletedHistory)) {
    throw syncError("Gist 同步文件删除记录格式不正确", "format");
  }
  if (raw.timers != null && !Array.isArray(raw.timers)) throw syncError("Gist 计时器数据格式不正确", "format");
  if (raw.current != null && typeof raw.current !== "string") throw syncError("Gist 当前题目数据格式不正确", "format");
  return raw;
}

function appVersion() {
  try { return ext.runtime.getManifest().version || ""; } catch (e) { return ""; }
}

function buildSyncPayload(s) {
  var normalized = OJ.mergeSyncHistory(s.history, [], null, s.deletedHistory, []);
  var now = Date.now();
  var currentKey = s.ui && s.ui.current ? s.ui.current.key : null;
  var timers = OJ.syncTimerSnapshot(s.timers, currentKey, now);
  return {
    app: "OJ Timer",
    kind: "sync",
    version: 2,
    appVersion: appVersion(),
    exportedAt: OJ.isoTime(now),
    current: timers.current,
    timers: timers.timers,
    history: normalized.history.slice(0, OJ.SYNC_HISTORY_LIMIT),
    deletedHistory: normalized.deletedHistory
  };
}

async function syncFailure(err) {
  var message = String((err && err.message) || err || "同步失败").slice(0, 300);
  var code = (err && err.code) || "sync";
  try {
    await withStore(function (s) { s.sync.lastError = message; });
  } catch (e) { /* 保留原始错误 */ }
  return { ok: false, error: message, code: code };
}

function gistFiles(payload) {
  var files = {};
  files[OJ.SYNC_FILE] = { content: JSON.stringify(payload) };
  return files;
}

/* 上传前估算 Gist 体积，供设置页提示；只记录档位，不阻断同步。 */
function gistBudgetOf(payload) {
  var bytes = OJ.gistPayloadBytes(payload);
  return { bytes: bytes, state: OJ.gistBudgetState(bytes, OJ.GIST_BUDGET_BYTES) };
}

async function createGist(token) {
  var s = await readState();
  var payload = buildSyncPayload(s);
  var budget = gistBudgetOf(payload);
  var gist;
  try {
    gist = await gistRequest("POST", "", token, {
      description: GIST_DESCRIPTION,
      public: false,
      files: gistFiles(payload)
    });
  } catch (e) {
    return syncFailure(e);
  }
  if (!gist || !gist.id) return syncFailure(syncError("GitHub 没有返回 Gist ID", "format"));
  try { await saveSyncToken(token); } catch (e) { return syncFailure(e); }
  var now = Date.now();
  var result = {
    ok: true, created: true, gistId: gist.id, gistUrl: gist.html_url || "",
    lastSyncAt: now, historyCount: payload.history.length, remoteCount: 0,
    historyAdded: 0, historyUpdated: 0, historySkipped: 0, historyInvalid: 0, historyDeleted: 0,
    timersAdded: 0, timersUpdated: 0, timersSkipped: 0, timersInvalid: 0, timersRemoved: 0,
    timerCount: payload.timers.length, currentApplied: false
  };
  result.lastSummary = OJ.syncResultSummary(result);
  await withStore(function (st) {
    st.sync.gistId = gist.id;
    st.sync.gistUrl = gist.html_url || "";
    st.sync.lastSyncAt = now;
    st.sync.lastError = "";
    st.sync.lastSummary = result.lastSummary;
    st.ui = st.ui || {};
    st.ui.gistBytes = budget.bytes;
    st.ui.gistBudget = budget.state;
  });
  return result;
}

async function syncExistingGist(token, gistId) {
  var gist;
  try {
    gist = await gistRequest("GET", "/" + encodeURIComponent(gistId), token);
  } catch (e) {
    if (e.code === "http-404") {
      return syncFailure(syncError("找不到这个 Gist，可能已删除；请检查 ID，或清空后重新创建", "gist-missing"));
    }
    return syncFailure(e);
  }
  if (gist.public === true) {
    return syncFailure(syncError("这个 Gist 是公开的，请换成 secret Gist", "public-gist"));
  }
  var remote;
  try { remote = parseGistPayload(gist); } catch (e) { return syncFailure(e); }

  var merged;
  var mergedBudget = null;
  try {
    merged = await withStore(function (s) {
      var now = Date.now();
      var historyMerge = OJ.mergeSyncHistory(s.history, remote.history, null, s.deletedHistory, remote.deletedHistory);
      s.history = historyMerge.history;
      s.deletedHistory = historyMerge.deletedHistory;
      var timerMerge = OJ.mergeSyncTimers(s.timers, remote.timers, now);
      var reconciled = OJ.reconcileSyncTimersWithHistory(timerMerge.timers, s.history);
      s.timers = reconciled.timers;
      var currentApplied = false;
      var remoteCurrent = typeof remote.current === "string" ? remote.current : "";
      var cur = s.ui && s.ui.current;
      var curTimer = cur && s.timers[cur.key];
      var localActive = !!(curTimer && (curTimer.status === "running" || curTimer.status === "paused"));
      var next = remoteCurrent ? s.timers[remoteCurrent] : null;
      if (next && !localActive && (next.status === "running" || next.status === "paused")) {
        s.ui = s.ui || {};
        s.ui.current = currentInfo(next, null, next);
        currentApplied = true;
      }
      return {
        payload: buildSyncPayload(s),
        stats: {
          historyAdded: historyMerge.added,
          historyUpdated: historyMerge.updated,
          historySkipped: historyMerge.skipped,
          historyInvalid: historyMerge.invalid,
          historyDeleted: historyMerge.deleted,
          remoteCount: historyMerge.remoteCount,
          historyCount: s.history.length,
          timersAdded: timerMerge.added,
          timersUpdated: timerMerge.updated,
          timersSkipped: timerMerge.skipped,
          timersInvalid: timerMerge.invalid,
          timersRemoved: reconciled.removed,
          timerCount: reconciled.count,
          currentApplied: currentApplied
        }
      };
    });
  } catch (e) {
    return syncFailure(e);
  }

  mergedBudget = gistBudgetOf(merged.payload);

  try {
    await gistRequest("PATCH", "/" + encodeURIComponent(gistId), token, { files: gistFiles(merged.payload) });
  } catch (e) {
    try {
      await withStore(function (s) { s.sync.lastError = String((e && e.message) || e).slice(0, 300); });
    } catch (ignored) { /* 保留原始错误 */ }
    return Object.assign({ ok: false, partial: true, error: String((e && e.message) || e), code: (e && e.code) || "sync" }, merged.stats);
  }

  try { await saveSyncToken(token); } catch (e) { return syncFailure(e); }
  var now = Date.now();
  var result = Object.assign({
    ok: true, created: false, gistId: gistId, gistUrl: gist.html_url || "", lastSyncAt: now
  }, merged.stats);
  result.lastSummary = OJ.syncResultSummary(result);
  await withStore(function (s) {
    s.sync.gistId = gistId;
    s.sync.gistUrl = gist.html_url || s.sync.gistUrl;
    s.sync.lastSyncAt = now;
    s.sync.lastError = "";
    s.sync.lastSummary = result.lastSummary;
    s.ui = s.ui || {};
    s.ui.gistBytes = mergedBudget ? mergedBudget.bytes : 0;
    s.ui.gistBudget = mergedBudget ? mergedBudget.state : "ok";
  });
  return result;
}

async function runGistSync(input) {
  if (syncInFlight) {
    return { ok: false, code: "busy", error: "同步正在进行中" };
  }
  syncInFlight = true;
  try {
    return await runGistSyncInner(input);
  } finally {
    syncInFlight = false;
    try { await ensureAutoSyncAlarm(true); } catch (e) { /* 同步结果不应被闹钟错误覆盖 */ }
  }
}

async function runGistSyncInner(input) {
  input = input || {};
  var token = String(input.token || "").trim();
  if (!token) token = await readSyncToken();
  if (!token) return syncFailure(syncError("请先填写 GitHub Token", "token"));
  var gistId = normalizeGistId(input.gistId);
  if (!gistId) return createGist(token);
  return syncExistingGist(token, gistId);
}

async function autoGistSync() {
  var state = await readState();
  var minutes = OJ.normalizeAutoSyncMinutes(state.settings.autoSyncMinutes);
  var skipped = "";
  if (!minutes) skipped = "disabled";
  else if (!state.sync.gistId) skipped = "no-gist";

  var token = skipped ? "" : await readSyncToken();
  if (!skipped && !token) skipped = "no-token";
  if (skipped) {
    try { await ensureAutoSyncAlarm(false); } catch (e) { /* 跳过时只校准计时 */ }
    return { ok: false, skipped: skipped };
  }
  return runGistSync({ token: token, gistId: state.sync.gistId });
}

async function disconnectGist() {
  await withStore(function (s) {
    s.sync.gistId = "";
    s.sync.gistUrl = "";
    s.sync.lastSyncAt = 0;
    s.sync.lastError = "";
    s.sync.lastSummary = "";
    s.sync.nextSyncAt = 0;
  });
  await clearSyncToken();
  return { ok: true };
}

async function savePillUI(pos) {
  if (!pos || typeof pos !== "object") return { ok: false, error: "bad position" };
  return withStore(function (s) {
    s.ui.pos = { left: Number(pos.left) || 0, top: Number(pos.top) || 0 };
    return { ok: true, ui: clone(s.ui) };
  });
}

/* ---------------- AC 检测 ---------------- */

/* 三平台网络适配器在 polling.js；这里只负责调度与状态写入。 */

function isPollable(t) {
  return !!t && (t.status === "running" || t.status === "paused");
}

async function finishAC(key, result) {
  var finished = null;
  await withStore(async function (s) {
    var t = s.timers[key];
    if (!isPollable(t)) return;
    var now = Date.now();
    /* 有提交时间就用它收尾，计时停在真正提交那一刻；不早于开始计时。 */
    var when = now;
    if (result && Number(result.at) === result.at && result.at > 0) {
      when = Math.min(now, Math.max(Number(result.at), t.createdAt || 0));
    }
    var dur = OJ.Timer.finish(t, when, {
      source: (result && result.submissionId) || (result && result.source),
      checked: true
    });
    if (dur == null) return;
    t.lastCheckAt = now;
    t.updatedAt = now;
    pushHistory(s, t, dur, when);
    finished = clone(t);
  });
  await updateBadge();
  if (finished) notifyAC(finished);
  return finished;
}

/* AcWing 提交后不跳页，内容脚本直接读页面 DOM 里的评测状态。 */
async function finishAcFound(key) {
  var t = await finishAC(key, { source: "acwing-dom" });
  return t ? { ok: true, state: "ac", timer: t } : { ok: true, state: "idle" };
}

var pollInflight = {};

/* 同一计时器同时只允许一次网络检测；watcher、alarm 和手动检测共用这条路径。 */
function pollKey(key, force) {
  if (pollInflight[key]) return pollInflight[key];
  var job = runPoll(key, force);
  pollInflight[key] = job;
  job.then(function () { delete pollInflight[key]; }, function () { delete pollInflight[key]; });
  return job;
}

async function runPoll(key, force) {
  var s = await readState();
  var t = s.timers[key];
  if (!isPollable(t)) return { ok: true, state: "idle" };
  if (!OJ.supportsAutoCheck(t.platform)) {
    return { ok: true, state: "manual", message: "洛谷仅支持手动标记 AC" };
  }
  var now = Date.now();
  if (!force && now - (t.lastCheckAt || 0) < MIN_POLL_MS) return { ok: true, state: "throttled" };

  await withStore(async function (st) {
    if (st.timers[key]) st.timers[key].lastCheckAt = Date.now();
  });

  var result;
  try {
    result = await OJ.Polling.checkPlatform(t, s.settings);
  } catch (err) {
    var message = String((err && err.message) || err);
    await withStore(async function (st) {
      var x = st.timers[key];
      if (x) { x.lastError = message; x.lastState = "error"; x.lastCheckAt = Date.now(); }
    });
    return { ok: false, state: "error", error: message };
  }

  if (result.state === "ac") {
    await finishAC(key, result);
    return { ok: true, state: "ac" };
  }

  await withStore(async function (st) {
    var x = st.timers[key];
    if (x) {
      x.lastCheckAt = Date.now();
      x.lastState = result.state;
      x.lastNote = result.message || null;
      x.lastError = result.state === "error" ? result.message : null;
      if (result.acwingPassed != null &&
          (!x.acwingBaselineAt || x.acwingBaselineAt < (x.createdAt || 0))) {
        x.acwingPassed = !!result.acwingPassed;
        x.acwingBaselineAt = Date.now();
      }
    }
  });
  return { ok: true, state: result.state, message: result.message || null };
}

var ticking = null;
function tick(force) {
  if (ticking) return ticking;
  ticking = (async function () {
    try {
      var s = await readState();
      var now = Date.now();
      /* 已关闭的题目标签只保留展示，不再自动轮询；避免对旧 card 永久发请求。 */
      var currentKey = s.ui && s.ui.current && !s.ui.current.closedAt ? s.ui.current.key : null;
      var keys = Object.keys(s.timers).filter(function (k) {
        var t = s.timers[k];
        if (!OJ.supportsAutoCheck(t.platform)) return false;
        /* 暂停中的当前题也要自动检测；其它暂停计时器只在手动检测时查询，避免长期堆积请求。 */
        var watch = t.status === "running" || (t.status === "paused" && k === currentKey);
        return watch && (force || now - (t.lastCheckAt || 0) >= MIN_POLL_MS);
      });
      for (var i = 0; i < keys.length; i++) {
        await pollKey(keys[i], force);
      }
      await autoPauseStale();
    } catch (e) {
      /* 后台轮询失败不阻塞其它任务 */
    } finally {
      ticking = null;
    }
  })();
  return ticking;
}

async function autoPauseStale() {
  await withStore(async function (s) {
    var now = Date.now();
    Object.keys(s.timers).forEach(function (k) {
      var t = s.timers[k];
      if (t.status === "running" && OJ.elapsedMs(t, now) > STALE_MS) {
        OJ.Timer.pause(t, now, "auto");
      }
    });
  });
}

/* 关闭题目页时暂停该标签页里正在走的计时器，并标记当前页已关闭。 */
async function pauseForTab(tabId) {
  if (tabId == null) return;
  await withStore(async function (s) {
    var now = Date.now();
    Object.keys(s.timers).forEach(function (k) {
      var t = s.timers[k];
      if (t && t.status === "running" && Number(t.tabId) === Number(tabId)) {
        OJ.Timer.pause(t, now, "tab");
      }
    });
    if (s.ui.current && Number(s.ui.current.tabId) === Number(tabId)) {
      s.ui.current.closedAt = now;
    }
  });
  await updateBadge();
}

/* ---------------- 徽标 / 通知 / 闹钟 ---------------- */

async function updateBadge() {
  try {
    if (!ext.action || !ext.action.setBadgeText) return;
    var s = await readState();
    var n = Object.keys(s.timers).filter(function (k) { return s.timers[k].status === "running"; }).length;
    await ext.action.setBadgeBackgroundColor({ color: "#16a34a" });
    await ext.action.setBadgeText({ text: n ? String(n) : "" });
  } catch (e) { /* 忽略 */ }
}

function notifyAC(t) {
  try {
    if (!ext.notifications || !ext.notifications.create) return;
    readState().then(function (s) {
      if (s.settings.notify === false) return;
      var platform = (OJ.PLATFORMS[t.platform] || {}).name || t.platform;
      ext.notifications.create("ac:" + t.key, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "Accepted · " + platform,
        message: t.pid + " · 用时 " + OJ.fmtDuration(t.durationMs),
        priority: 1
      }).catch(function () {});
    });
  } catch (e) { /* 忽略 */ }
}

function ensureAutoSyncAlarm(reset) {
  var run = autoSyncAlarmLock.then(function () { return ensureAutoSyncAlarmNow(reset); });
  autoSyncAlarmLock = run.catch(function () {});
  return run;
}

async function ensureAutoSyncAlarmNow(reset) {
  var state = await readState();
  var minutes = OJ.normalizeAutoSyncMinutes(state.settings.autoSyncMinutes);
  var alarm = await Promise.resolve(ext.alarms.get(AUTO_SYNC_ALARM)).catch(function () { return null; });

  if (!minutes) {
    if (alarm) await Promise.resolve(ext.alarms.clear(AUTO_SYNC_ALARM));
    if (state.sync.nextSyncAt) {
      await withStore(function (s) { s.sync.nextSyncAt = 0; });
    }
    return { ok: true, active: false, nextSyncAt: 0 };
  }

  var stale = !alarm || Number(alarm.periodInMinutes) !== minutes || !Number(alarm.scheduledTime);
  if (reset || stale) {
    var scheduledTime = Date.now() + minutes * 60000;
    await Promise.resolve(ext.alarms.create(AUTO_SYNC_ALARM, { periodInMinutes: minutes }));
    await withStore(function (s) { s.sync.nextSyncAt = scheduledTime; });
    return { ok: true, active: true, nextSyncAt: scheduledTime };
  }

  var nextSyncAt = Number(alarm.scheduledTime) || 0;
  if (nextSyncAt !== state.sync.nextSyncAt) {
    await withStore(function (s) { s.sync.nextSyncAt = nextSyncAt; });
  }
  return { ok: true, active: true, nextSyncAt: nextSyncAt };
}

function ensureAlarm() {
  try {
    var p = ext.alarms.get("oj-poll");
    if (p && typeof p.then === "function") {
      p.then(function (a) {
        if (!a) ext.alarms.create("oj-poll", { periodInMinutes: 0.5 });
      }).catch(function () {});
    } else {
      ext.alarms.create("oj-poll", { periodInMinutes: 0.5 });
    }
  } catch (e) { /* 忽略 */ }
}

ext.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || typeof msg !== "object") return;
  handleMessage(msg, sender).then(function (r) {
    sendResponse(r || { ok: true });
  }, function (err) {
    sendResponse({ ok: false, error: String((err && err.message) || err) });
  });
  return true;
});

ext.alarms.onAlarm.addListener(function (alarm) {
  if (alarm && alarm.name === AUTO_SYNC_ALARM) {
    return autoGistSync().catch(function () { return { ok: false }; });
  }
  if (alarm && alarm.name === "oj-poll") tick(false);
});

if (ext.tabs && ext.tabs.onRemoved) {
  ext.tabs.onRemoved.addListener(function (tabId) { pauseForTab(tabId); });
}

if (ext.tabs && ext.tabs.onActivated) {
  ext.tabs.onActivated.addListener(function (info) {
    if (!info || info.tabId == null || !ext.tabs.get) return;
    ext.tabs.get(info.tabId).then(syncTab).catch(function () {});
  });
}

if (ext.tabs && ext.tabs.onUpdated) {
  ext.tabs.onUpdated.addListener(function (tabId, changeInfo, tab) {
    if (!tab || !tab.active) return;
    if (!changeInfo || (!changeInfo.url && !changeInfo.title && changeInfo.status !== "complete")) return;
    syncTab(tab).catch(function () {});
  });
}

ext.runtime.onInstalled.addListener(function () {
  ensureAlarm();
  ensureAutoSyncAlarm(false).catch(function () {});
  updateBadge();
});

ext.runtime.onStartup.addListener(function () {
  ensureAlarm();
  ensureAutoSyncAlarm(false).catch(function () {});
});

if (ext.notifications && ext.notifications.onClicked) {
  ext.notifications.onClicked.addListener(function (id) {
    if (!id || id.indexOf("ac:") !== 0) return;
    var key = id.slice(3);
    readState().then(function (s) {
      var t = s.timers[key];
      if (t && t.url) ext.tabs.create({ url: t.url });
      ext.notifications.clear(id);
    }).catch(function () {});
  });
}

ensureAlarm();
ensureAutoSyncAlarm(false).catch(function () {});
