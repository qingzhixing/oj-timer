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
      deletedTimers: state.deletedTimers || [],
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
    platform: (t && t.displayPlatform) || p.platform,
    pid: (t && t.displayPid) || (t && t.pid) || p.pid,
    nativeId: (t && t.nativeId) || p.nativeId || null,
    title: (t && t.title) || p.title || "",
    url: (t && t.url) || p.url || "",
    tabId: tabId == null ? (t ? t.tabId : null) : tabId,
    edited: !!(t && (t.titleEdited || t.displayPlatform || t.displayPid)),
    at: Date.now()
  };
}

/* hello 响应带回 canonical 题目身份，内容脚本据此对齐本地题号与标题；
   展示用的 displayPlatform/displayPid 单独回传，不能污染内容脚本识别用的真实平台。 */
function problemMeta(p, t) {
  return {
    key: p.key,
    platform: p.platform,
    pid: (t && t.pid) || p.pid,
    nativeId: (t && t.nativeId) || p.nativeId || null,
    contestId: (t && t.contestId) || p.contestId || null,
    index: (t && t.index) || p.index || "",
    title: (t && t.title) || p.title || "",
    url: (t && t.url) || p.url || "",
    displayPlatform: (t && t.displayPlatform) || "",
    displayPid: (t && t.displayPid) || ""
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
  var t = timers ? timers[resolveTimerKey({ timers: timers }, p.key)] : null;
  if (!t && timers) {
    /* key 还没对齐到 canonical 时按题目身份兜底，旧 key 上的计时器也要显示出来。 */
    var want = aliasIdentity(p.platform, p.pid);
    Object.keys(timers).some(function (k) {
      var cand = timers[k];
      if (cand && aliasIdentity(cand.platform, cand.pid) === want) {
        t = cand;
        return true;
      }
      return false;
    });
  }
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

/* 别名映射会把消息里的 key 换成 canonical；旧数据可能仍在旧 key 下，
   这里按别名与题目身份找回它，并顺手把 key 改成 canonical。 */
function resolveTimerKey(s, key) {
  if (!key) return key;
  if (s.timers[key]) return key;
  var cand = null;
  Object.keys(s.timers).some(function (k) {
    if (aliasCanonical(k) === key) { cand = k; return true; }
    return false;
  });
  return cand || key;
}

function adoptTimer(s, p) {
  var key = p.key;
  var t = s.timers[key];
  if (t) return t;
  var cand = null;
  Object.keys(s.timers).some(function (k) {
    if (aliasCanonical(k) === key) { cand = k; return true; }
    return false;
  });
  if (!cand) {
    var want = aliasIdentity(p.platform, p.pid);
    Object.keys(s.timers).some(function (k) {
      var c = s.timers[k];
      if (c && aliasIdentity(c.platform, c.pid) === want) { cand = k; return true; }
      return false;
    });
  }
  if (!cand) return null;
  t = s.timers[cand];
  delete s.timers[cand];
  t.key = key;
  s.timers[key] = t;
  return t;
}

/* 记录计时器删除墓碑：同步时用来阻止另一台设备的旧活动计时器把它复活。 */
function recordTimerTombstone(s, key, when) {
  if (!key) return;
  var target = aliasCanonical(key) || key;
  var list = (Array.isArray(s.deletedTimers) ? s.deletedTimers : []).filter(function (d) {
    return d && d.key !== target;
  });
  list.unshift({ key: target, deletedAt: when });
  list.sort(function (a, b) { return b.deletedAt - a.deletedAt; });
  if (list.length > OJ.SYNC_TIMER_TOMB_LIMIT) list.length = OJ.SYNC_TIMER_TOMB_LIMIT;
  s.deletedTimers = list;
}

/* 删除计时器时把同一题的旧 key 一起清掉，避免删完又冒出来；只有删除活动中的计时器才写墓碑。 */
function dropTimer(s, key, tombstone) {
  var resolved = resolveTimerKey(s, key);
  var gone = false;
  var when = Date.now();
  Object.keys(s.timers).forEach(function (k) {
    if (k === resolved || aliasCanonical(k) === resolved || aliasCanonical(k) === key) {
      if (tombstone) recordTimerTombstone(s, k, when);
      delete s.timers[k];
      gone = true;
    }
  });
  if (tombstone && gone) recordTimerTombstone(s, resolved, when);
  return gone;
}

async function enterProblem(p, tabId, active) {
  if (!p || !p.key) return { ok: false, error: "bad problem" };
  var out = await withStore(async function (s) {
    var t = adoptTimer(s, p);
    if (!t) {
      /* 已经 AC 过的题目不再自动开计时，必须由用户手动开始。 */
      var done = (s.history || []).some(function (h) { return h && h.key === p.key; });
      if (done || !OJ.autoStartFor(p.platform, s.settings)) {
        if (active !== false) s.ui.current = currentInfo(p, tabId, null);
        return { key: p.key, timer: null, problem: problemMeta(p, null) };
      }
      t = s.timers[p.key] = OJ.Timer.create(p, tabId, Date.now());
    } else {
      /* 别名页面（如 2304D 与 2302A）不改 canonical 计时器的标题与题号；镜像站（vjudge / 洛谷远程题页）
         的标题可能是翻译或改写过的，也不能覆盖已有 canonical 标题；手动编辑过的标题同样不再被页面覆盖。 */
      var mirrorTitle = p.host === "vjudge" || p.host === "luogu";
      if (!t.titleEdited && p.title && p.title !== t.title) {
        if (!t.title || (!mirrorTitle && p.pid === t.pid)) t.title = p.title;
      }
      if (p.url) t.url = p.url;
      if (tabId != null) t.tabId = tabId;
      t.lastSeenAt = Date.now();
      if (t.status === "paused" && t.pausedBy === "auto") OJ.Timer.resume(t);
      else if (t.status === "running" && !t.startedAt) OJ.Timer.begin(t);
    }
    if (active !== false) s.ui.current = currentInfo(p, tabId, t);
    return { key: p.key, timer: clone(t), problem: problemMeta(p, t) };
  });
  await updateBadge();
  return { ok: true, key: out.key, timer: out.timer, problem: out.problem };
}

async function startProblem(p, tabId, active) {
  if (!p || !p.key) return { ok: false, error: "bad problem" };
  var out = await withStore(async function (s) {
    if (tabId == null && s.ui.current && s.ui.current.key === p.key) {
      tabId = s.ui.current.tabId != null ? s.ui.current.tabId : null;
    }
    var t = adoptTimer(s, p);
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
    key = resolveTimerKey(s, key);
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
      dropTimer(s, key, false);
      return { ok: true, timer: null };
    } else if (action === "markac") {
      var dur = OJ.Timer.finish(t, now, { manual: true });
      if (dur != null) pushHistory(s, t, dur, now);
    } else if (action === "remove") {
      dropTimer(s, key, t.status === "running" || t.status === "paused");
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

/* 编辑题目信息：只改 title/display 字段时不改变计时器的真实平台、题号、key 与轮询身份；
   勾选「同步修改计时器绑定的题目」时才按网站+题号重建 key 并迁移。 */
function editInfoText(value, max) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max);
}

function normalizeEditInfo(raw) {
  if (!raw || typeof raw !== "object") return { ok: true, info: null };
  var platform = String(raw.platform == null ? "" : raw.platform).trim();
  var pid = editInfoText(raw.pid, 64);
  var title = editInfoText(raw.title, 200);
  if (!platform || !OJ.PLATFORMS[platform]) return { ok: false, error: OJ.i18n.t("未知的网站") };
  if (!pid) return { ok: false, error: OJ.i18n.t("题号不能为空") };
  var info = { title: title, pid: pid, platform: platform, hasRating: false, rating: null };
  if (Object.prototype.hasOwnProperty.call(raw, "rating")) {
    info.hasRating = true;
    var value = raw.rating;
    if (value === null || value === undefined || String(value).trim() === "") {
      info.rating = null;
    } else {
      var n = Number(value);
      if (!isFinite(n) || Math.floor(n) !== n || n < 1 || n > 10000) {
        return { ok: false, error: OJ.i18n.t("clist 评分必须是 1–10000 的整数") };
      }
      info.rating = n;
    }
  }
  return { ok: true, info: info };
}

function updateHistoryMeta(h, title, platform, pid, url, now) {
  var sticky = title !== (h.title || "") || platform !== h.platform || pid !== h.pid;
  h.title = title;
  h.platform = platform;
  h.pid = pid;
  if (url) h.url = url;
  if (sticky) h.titleEdited = true;
  h.updatedAt = now;
}

/* 在已加锁的 store 内应用题目信息修改，返回最终 key 供 clist 搬运。 */
function applyProblemInfo(s, oldKey, info, syncProblem) {
  var now = Date.now();
  var timer = s.timers[oldKey] || null;
  var histories = s.history || [];
  var historyUrl = "";
  for (var hi = 0; hi < histories.length; hi++) {
    if (histories[hi] && histories[hi].key === oldKey && histories[hi].url) { historyUrl = histories[hi].url; break; }
  }
  var cur = s.ui && s.ui.current;
  var targetKey = oldKey;
  var derived = null;
  if (syncProblem) {
    derived = OJ.deriveProblem(info.platform, info.pid);
    if (!derived) return { ok: false, error: OJ.i18n.t("题号格式不正确，无法推导题目") };
    targetKey = aliasCanonical(derived.key) || derived.key;
    if (targetKey !== oldKey && s.timers[targetKey]) {
      return { ok: false, error: OJ.i18n.t("目标题目已有计时器") };
    }
  }
  var finalPlatform = derived ? derived.platform : info.platform;
  var finalPid = derived ? derived.pid : info.pid;
  var title = info.title;
  var identityChanged = !!(timer && (targetKey !== oldKey || finalPlatform !== timer.platform || finalPid !== timer.pid));
  var fallbackUrl = (timer && timer.url) || (cur && cur.key === oldKey && cur.url) || historyUrl || (derived ? derived.url : "");
  var ratingUrl = derived && (targetKey !== oldKey || identityChanged) ? derived.url : fallbackUrl;

  if (timer) {
    var sticky = title !== (timer.title || "") || (syncProblem && (finalPlatform !== timer.platform || finalPid !== timer.pid || targetKey !== oldKey));
    timer.title = title;
    if (sticky) timer.titleEdited = true;
    if (syncProblem) {
      if (targetKey !== oldKey) {
        delete s.timers[oldKey];
        s.timers[targetKey] = timer;
      }
      timer.key = targetKey;
      timer.platform = finalPlatform;
      timer.pid = finalPid;
      timer.nativeId = derived.nativeId;
      timer.contestId = derived.contestId;
      timer.index = derived.index;
      delete timer.displayPlatform;
      delete timer.displayPid;
      if (targetKey !== oldKey || identityChanged) timer.url = derived.url;
    } else {
      if (info.platform !== timer.platform) timer.displayPlatform = info.platform;
      else delete timer.displayPlatform;
      if (info.pid !== timer.pid) timer.displayPid = info.pid;
      else delete timer.displayPid;
    }
    timer.updatedAt = now;
  }

  if (syncProblem && targetKey !== oldKey) {
    var next = [];
    var have = {};
    histories.forEach(function (h) { if (h && h.key === targetKey) have[String(h.acAt)] = true; });
    histories.forEach(function (h) {
      if (!h) return;
      if (h.key !== oldKey) { next.push(h); return; }
      if (have[String(h.acAt)]) return;
      have[String(h.acAt)] = true;
      h.key = targetKey;
      next.push(h);
    });
    next.forEach(function (h) {
      if (h && h.key === targetKey) updateHistoryMeta(h, title, finalPlatform, finalPid, derived.url, now);
    });
    s.history = next;
  } else {
    var histPlatform = syncProblem ? finalPlatform : info.platform;
    var histPid = syncProblem ? finalPid : info.pid;
    var histUrl = syncProblem && derived ? derived.url : "";
    histories.forEach(function (h) {
      if (h && h.key === oldKey) updateHistoryMeta(h, title, histPlatform, histPid, histUrl, now);
    });
  }

  if (syncProblem && targetKey !== oldKey) {
    (s.deletedHistory || []).forEach(function (d) { if (d && d.key === oldKey) d.key = targetKey; });
  }
  if (cur && (cur.key === oldKey || (syncProblem && cur.key === targetKey))) {
    var curPlatform = syncProblem ? finalPlatform : info.platform;
    var curPid = syncProblem ? finalPid : info.pid;
    var curSticky = title !== (cur.title || "") || curPlatform !== cur.platform || curPid !== cur.pid;
    if (syncProblem && cur.key === oldKey) cur.key = targetKey;
    cur.title = title;
    cur.platform = curPlatform;
    cur.pid = curPid;
    if (syncProblem) cur.url = derived.url;
    if (curSticky) cur.titleEdited = true;
    cur.edited = true;
  }

  return {
    ok: true,
    key: targetKey,
    hasRating: info.hasRating,
    rating: info.rating,
    ratingUrl: ratingUrl
  };
}

async function editTimer(key, elapsedMs, info, syncProblem) {
  if (!key) return { ok: false, error: "bad key" };
  var ms = durationValue(elapsedMs);
  if (ms == null) return { ok: false, error: "bad duration" };
  var parsed = normalizeEditInfo(info);
  if (!parsed.ok) return parsed;
  var ratingOp = null;
  var out = await withStore(function (s) {
    key = resolveTimerKey(s, key);
    var t = s.timers[key];
    if (!t) return { ok: false, error: "timer not found" };
    var timeEditable = t.status === "running" || t.status === "paused";
    if (!parsed.info && !timeEditable) return { ok: false, error: "timer not editable" };
    var finalKey = key;
    if (parsed.info) {
      var res = applyProblemInfo(s, key, parsed.info, !!syncProblem);
      if (!res.ok) return res;
      finalKey = res.key;
      t = s.timers[finalKey];
      ratingOp = { oldKey: key, newKey: finalKey, url: res.ratingUrl, hasRating: res.hasRating, rating: res.rating };
    }
    if (timeEditable) {
      OJ.Timer.setElapsed(t, ms, Date.now());
      t.updatedAt = Date.now();
    }
    return { ok: true, key: finalKey, timer: clone(t) };
  });
  if (out.ok && ratingOp && (ratingOp.oldKey !== ratingOp.newKey || ratingOp.hasRating) && typeof clistApplyEdit === "function") {
    try { await clistApplyEdit(ratingOp.oldKey, ratingOp.newKey, ratingOp.url, ratingOp.hasRating, ratingOp.rating); } catch (e) { /* 难度缓存失败不影响计时 */ }
  }
  await updateBadge();
  return out;
}

async function editHistory(key, acAt, durationMs, info, syncProblem) {
  if (!key) return { ok: false, error: "bad key" };
  var ms = durationValue(durationMs);
  if (ms == null) return { ok: false, error: "bad duration" };
  var parsed = normalizeEditInfo(info);
  if (!parsed.ok) return parsed;
  var ratingOp = null;
  var out = await withStore(function (s) {
    var start = null;
    for (var i = 0; i < s.history.length; i++) {
      if (s.history[i].key === key && Number(s.history[i].acAt) === Number(acAt)) { start = s.history[i]; break; }
    }
    if (!start) return { ok: false, error: "history not found" };
    var finalKey = key;
    if (parsed.info) {
      var res = applyProblemInfo(s, key, parsed.info, !!syncProblem);
      if (!res.ok) return res;
      finalKey = res.key;
      ratingOp = { oldKey: key, newKey: finalKey, url: res.ratingUrl, hasRating: res.hasRating, rating: res.rating };
    }
    for (var j = 0; j < s.history.length; j++) {
      var h = s.history[j];
      if (h.key === finalKey && Number(h.acAt) === Number(acAt)) {
        h.durationMs = ms;
        h.updatedAt = Date.now();
        return { ok: true, key: finalKey, record: clone(h) };
      }
    }
    return { ok: false, error: "history not found" };
  });
  if (out.ok && ratingOp && (ratingOp.oldKey !== ratingOp.newKey || ratingOp.hasRating) && typeof clistApplyEdit === "function") {
    try { await clistApplyEdit(ratingOp.oldKey, ratingOp.newKey, ratingOp.url, ratingOp.hasRating, ratingOp.rating); } catch (e) { /* 难度缓存失败不影响记录 */ }
  }
  return out;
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
