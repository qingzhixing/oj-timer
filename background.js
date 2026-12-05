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
var HISTORY_LIMIT = 500;

var storeLock = Promise.resolve();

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
      settings: state.settings,
      ui: state.ui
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

function pushHistory(state, t, durationMs, acAt) {
  state.history.unshift({
    key: t.key,
    platform: t.platform,
    pid: t.pid,
    title: t.title,
    url: t.url,
    durationMs: durationMs,
    acAt: acAt,
    manual: !!t.manualAc
  });
  if (state.history.length > HISTORY_LIMIT) state.history.length = HISTORY_LIMIT;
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
        s.history.splice(i, 1);
        return { ok: true };
      }
    }
    return { ok: false, error: "history not found" };
  });
}

async function saveSettings(patch) {
  return withStore(function (s) {
    s.settings = OJ.mergeSettings(Object.assign({}, s.settings, patch || {}));
    return { ok: true, settings: clone(s.settings) };
  });
}

async function importTimerData(payload) {
  return withStore(function (s) {
    var res = OJ.mergeTimerBackup(s.timers, s.history, payload, Date.now());
    if (!res.ok) return res;
    s.timers = res.timers;
    s.history = res.history;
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
  return withStore(function (s) {
    s.settings = OJ.sanitizeSettings(raw);
    return { ok: true, settings: clone(s.settings) };
  });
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
  updateBadge();
});

ext.runtime.onStartup.addListener(function () {
  ensureAlarm();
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
