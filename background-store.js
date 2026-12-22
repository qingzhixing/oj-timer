/* OJ Timer — 后台共享状态：存储锁与唯一写入口、计时器操作、设置与备份导入。
   以经典脚本加载，与 background-*.js 共享顶层全局作用域。 */
/* global OJ */

var ext = OJ.ext;

var storeLock = Promise.resolve();

function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

var readState = OJ.readState;

/* 串行化所有写操作，避免轮询与用户操作互相覆盖。 */
function withStore(task) {
  var run = storeLock.then(async function () {
    var state = await readState();
    var result = await task(state);
    if (OJ.i18n && typeof OJ.i18n.setPreference === "function") {
      OJ.i18n.setPreference(state.settings && state.settings.language);
    }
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
  p.key = aliasCanonical(p.key);
  var t = timers ? timers[p.key] : null;
  var keep = current && current.key === p.key ? current.title || "" : "";
  var tabTitle = cleanTabTitle(tab.title, p.platform);
  p.title = (t && t.title) || betterTabTitle(keep, tabTitle, p);
  return currentInfo(p, tab.id, t);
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

async function enterProblem(p, tabId, active) {
  if (!p || !p.key) return { ok: false, error: "bad problem" };
  var out = await withStore(async function (s) {
    var t = s.timers[p.key];
    if (!t) {
      /* 已经 AC 过的题目不再自动开计时，必须由用户手动开始。 */
      var done = (s.history || []).some(function (h) { return h && h.key === p.key; });
      if (done || !OJ.autoStartFor(p.platform, s.settings)) {
        if (active !== false) s.ui.current = currentInfo(p, tabId, null);
        return { key: p.key, timer: null };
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
    return { key: p.key, timer: clone(t) };
  });
  await updateBadge();
  return { ok: true, key: out.key, timer: out.timer };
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
    return { key: p.key, timer: clone(t) };
  });
  await updateBadge();
  return { ok: true, key: out.key, timer: out.timer };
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
      if (t.status !== "ac") return { ok: false, error: OJ.i18n.t("只有已完成的计时可以重做") };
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
    var before = JSON.stringify(s.settings);
    var next = OJ.mergeSettings(Object.assign({}, s.settings, patch || {}));
    if (JSON.stringify(next) !== before) s.sync.settingsUpdatedAt = Date.now();
    s.settings = next;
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
    var before = JSON.stringify(s.settings);
    var next = OJ.sanitizeSettings(raw);
    if (JSON.stringify(next) !== before) s.sync.settingsUpdatedAt = Date.now();
    s.settings = next;
    return { ok: true, settings: clone(s.settings) };
  });
  try { await ensureAutoSyncAlarm(false); } catch (e) { /* 设置导入不应因闹钟失败而失败 */ }
  return result;
}

async function savePillUI(pos) {
  if (!pos || typeof pos !== "object") return { ok: false, error: "bad position" };
  return withStore(function (s) {
    s.ui.pos = { left: Number(pos.left) || 0, top: Number(pos.top) || 0 };
    return { ok: true, ui: clone(s.ui) };
  });
}
