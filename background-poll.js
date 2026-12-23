/* OJ Timer — 后台 AC 检测与轮询：单题检测、定时轮询、自动暂停与徽标/通知。 */
/* global OJ */

var MIN_POLL_MS = 6000;            // 两次相邻检测的最小间隔
/* AC 只认本轮计时开始之后提交的；不回看开始前的旧 AC。 */
var STALE_MS = 6 * 60 * 60 * 1000; // 单题连续计时超过 6 小时自动暂停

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
    return { ok: true, state: "manual", message: OJ.i18n.t("洛谷仅支持手动标记 AC") };
  }
  var now = Date.now();
  if (!force && now - (t.lastCheckAt || 0) < MIN_POLL_MS) return { ok: true, state: "throttled" };

  await withStore(async function (st) {
    if (st.timers[key]) st.timers[key].lastCheckAt = Date.now();
  });

  var result;
  try {
    /* 同一道题可能挂在别名的比赛号下（如 Div.3 D 与 Div.1 A），检测时一起匹配。 */
    var pollTimer = Object.assign({}, t, { aliasKeys: aliasEquivalents(key) });
    result = await OJ.Polling.checkPlatform(pollTimer, s.settings);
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
        message: t.pid + " · " + OJ.i18n.t("用时 {duration}", { duration: OJ.fmtDuration(t.durationMs) }),
        priority: 1
      }).catch(function () {});
    });
  } catch (e) { /* 忽略 */ }
}
