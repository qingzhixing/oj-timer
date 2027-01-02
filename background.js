/* OJ Timer — 后台入口：消息编排、标签页同步、徽标/通知/闹钟事件注册。
   Chrome/Edge 以 service worker 运行，Firefox 以 event page 运行。
   依赖通过 importScripts（Chrome）或 manifest.json 的 background.scripts（Firefox）先加载。 */
/* global OJ */
if (typeof importScripts === "function" && typeof OJ === "undefined") {
  importScripts("common.js", "common-backup.js", "common-i18n.js", "common-icons.js", "common-timer.js", "polling.js", "background-alias.js", "background-difficulty.js", "background-repo-sync.js", "background-store.js", "background-sync.js", "background-poll.js");
}

var i18nReady = Promise.resolve(OJ.i18n && typeof OJ.i18n.init === "function" ? OJ.i18n.init() : null);

async function syncTab(tab) {
  if (!tab || tab.id == null) return null;
  return withStore(async function (s) {
    await aliasEnsure();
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

/* ---------------- 消息入口 ---------------- */

function senderIsActive(sender) {
  return !(sender && sender.tab) || sender.tab.active !== false;
}

async function handleMessage(msg, sender) {
  await i18nReady;
  await aliasEnsure();
  /* 旧版本切换期间可能留下同题的重复计时器或旧 key，先对齐一次再处理消息。 */
  if (!aliasReconciled) {
    try { await aliasReconcile(); } catch (e) { /* 对齐失败不阻塞计时 */ }
  }
  var tabId = sender && sender.tab ? sender.tab.id : null;
  /* vjudge ↔ 源站、Codeforces 跨赛同题统一到同一个 key，之后的读写都走它。 */
  if (msg && typeof msg.key === "string") msg.key = aliasCanonical(msg.key);
  if (msg && msg.problem && msg.problem.key) {
    msg.problem.key = aliasCanonical(msg.problem.key);
    aliasAlignProblem(msg.problem);
  }
  switch (msg && msg.type) {
    case "hello": {
      var helloActive = senderIsActive(sender);
      var entered = await enterProblem(msg.problem, tabId, helloActive);
      if (entered && entered.ok && helloActive) clistWarmProblem(msg.problem);
      aliasKick(msg.problem, tabId);
      return entered;
    }
    case "start":
      aliasKick(msg.problem, tabId);
      return startProblem(msg.problem, tabId, senderIsActive(sender));
    case "syncActive": return syncActiveTab();
    case "action": return applyAction(msg.key, msg.action);
    case "removeHistory": return removeHistory(msg.key, msg.acAt);
    case OJ.Msg.EDIT_TIMER: return editTimer(msg.key, msg.elapsedMs, msg.info, msg.syncProblem);
    case OJ.Msg.EDIT_HISTORY: return editHistory(msg.key, msg.acAt, msg.durationMs, msg.info, msg.syncProblem);
    case "poll": return pollKey(msg.key, !!msg.force);
    case "acFound": return finishAcFound(msg.key);
    case "state": return getTimerState(msg.key);
    case OJ.Msg.SETTINGS_SAVE: return saveSettings(msg.settings);
    case OJ.Msg.SETTINGS_IMPORT: return importSettings(msg.settings);
    case OJ.Msg.TIMER_IMPORT: return importTimerData(msg.payload);
    case OJ.Msg.SYNC_RUN: return runSync(msg);
    case OJ.Msg.SYNC_SET_PROVIDER: return setSyncProvider(msg && msg.provider);
    case OJ.Msg.SYNC_DISCONNECT: return disconnectSync(msg && msg.provider);
    case OJ.Msg.SYNC_STATUS: return getSyncStatus();
    case OJ.Msg.UI_SAVE_PILL: return savePillUI(msg.pos);
    case OJ.Msg.CLIST_GET: return clistHandleGet();
    case OJ.Msg.CLIST_SAVE: return clistHandleSave(msg);
    case OJ.Msg.CLIST_CLEAR_CREDENTIALS: return clistHandleClearCredentials();
    case OJ.Msg.CLIST_CLEAR_CACHE: return clistHandleClearCache();
    case OJ.Msg.CLIST_ENSURE: return clistHandleEnsure(msg);
    default: return { ok: false, error: "unknown message" };
  }
}

async function getTimerState(key) {
  var s = await readState();
  return { ok: true, timer: s.timers[key] ? clone(s.timers[key]) : null, settings: s.settings };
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
  return i18nReady.then(function () {
    if (alarm && alarm.name === AUTO_SYNC_ALARM) {
      return autoSync().catch(function () { return { ok: false }; });
    }
    if (alarm && alarm.name === "oj-poll") return tick(false);
  });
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
