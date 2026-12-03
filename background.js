/* OJ Timer — 后台逻辑：计时状态机 + 三平台 AC 轮询。
   Chrome/Edge 以 service worker 运行，Firefox 以 event page 运行。 */
/* global OJ */
if (typeof importScripts === "function" && typeof OJ === "undefined") {
  importScripts("common.js");
}

var ext = OJ.ext;
var MIN_POLL_MS = 6000;            // 两次相邻检测的最小间隔
/* AC 只认本轮计时开始之后提交的；不回看开始前的旧 AC。 */
var STALE_MS = 6 * 60 * 60 * 1000; // 单题连续计时超过 6 小时自动暂停
var HISTORY_LIMIT = 500;

var storeLock = Promise.resolve();

function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

function readState() {
  return ext.storage.local.get({ timers: {}, history: [], settings: {}, ui: {} }).then(function (d) {
    return {
      timers: d.timers || {},
      history: d.history || [],
      settings: OJ.mergeSettings(d.settings || {}),
      ui: d.ui || {}
    };
  });
}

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

function newTimer(p, tabId) {
  var now = Date.now();
  return {
    key: p.key,
    platform: p.platform,
    pid: p.pid,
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
    lastError: null
  };
}

function currentInfo(p, tabId, t) {
  return {
    key: p.key,
    platform: p.platform,
    pid: p.pid,
    title: (t && t.title) || p.title || "",
    url: (t && t.url) || p.url || "",
    tabId: tabId == null ? (t ? t.tabId : null) : tabId,
    at: Date.now()
  };
}

function cleanTabTitle(raw, platform) {
  var t = OJ.cleanText(raw || "");
  t = t.replace(/^Problem\s*-\s*/i, "")
       .replace(/\s*-\s*Codeforces\s*$/i, "")
       .replace(/\s*-\s*AtCoder\s*$/i, "")
       .replace(/\s*-\s*Luogu\s*$/i, "")
       .replace(/\s*-\s*洛谷.*$/, "");
  if (t.length > 80) t = t.slice(0, 80);
  return t;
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
    s.ui.current = info;
    return info;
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
    case "poll": return pollKey(msg.key, !!msg.force);
    case "state": return getTimerState(msg.key);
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
      t = s.timers[p.key] = newTimer(p, tabId);
    } else {
      if (p.title && p.title !== t.title) t.title = p.title;
      if (p.url) t.url = p.url;
      if (tabId != null) t.tabId = tabId;
      t.lastSeenAt = Date.now();
      if (t.status === "paused" && t.pausedBy === "auto") {
        t.status = "running";
        t.startedAt = Date.now();
        t.pausedBy = null;
      }
      if (t.status === "running" && !t.startedAt) t.startedAt = Date.now();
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
    if (!t) {
      t = s.timers[p.key] = newTimer(p, tabId);
    } else if (t.status === "idle") {
      t.status = "running";
      t.startedAt = Date.now();
      t.accumulatedMs = 0;
      t.createdAt = Date.now();
      t.acAt = null;
      t.durationMs = null;
      t.acSource = null;
      t.pausedBy = null;
      t.lastCheckAt = 0;
      t.lastError = null;
      t.manualAc = false;
    } else if (t.status === "ac") {
      t.status = "running";
      t.startedAt = Date.now();
      t.accumulatedMs = 0;
      t.createdAt = Date.now();
      t.acAt = null;
      t.durationMs = null;
      t.pausedBy = null;
      t.lastCheckAt = 0;
      t.lastError = null;
      t.attempts = (t.attempts || 1) + 1;
      t.manualAc = false;
    } else if (t.status === "paused") {
      t.status = "running";
      t.startedAt = Date.now();
      t.pausedBy = null;
    }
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
      if (t.status === "running") {
        t.accumulatedMs = OJ.elapsedMs(t, now);
        t.startedAt = null;
        t.status = "paused";
        t.pausedBy = action === "autopause" ? "auto" : "user";
      }
    } else if (action === "resume") {
      if (t.status === "paused") {
        t.status = "running";
        t.startedAt = now;
        t.pausedBy = null;
      }
    } else if (action === "reset") {
      /* 重置/重做都回到未开始：保留题目，由用户手动点“开始”，不会因重新进入页面自动开计时。 */
      var wasAc = t.status === "ac";
      t.status = "idle";
      t.accumulatedMs = 0;
      t.startedAt = null;
      t.acAt = null;
      t.durationMs = null;
      t.acSource = null;
      t.pausedBy = null;
      t.lastCheckAt = 0;
      t.lastError = null;
      t.manualAc = false;
      if (wasAc) t.attempts = (t.attempts || 1) + 1;
    } else if (action === "markac") {
      if (t.status !== "ac") {
        var dur = OJ.elapsedMs(t, now);
        t.status = "ac";
        t.startedAt = null;
        t.accumulatedMs = dur;
        t.durationMs = dur;
        t.acAt = now;
        t.manualAc = true;
        pushHistory(s, t, dur, now);
      }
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

/* ---------------- AC 检测 ---------------- */

function request(url, opts, timeoutMs) {
  var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs || 15000) : null;
  var init = Object.assign({ cache: "no-store", credentials: "omit" }, opts || {});
  if (controller) init.signal = controller.signal;
  function done() { if (timer) clearTimeout(timer); }
  return fetch(url, init).then(function (res) {
    done();
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res;
  }, function (err) {
    done();
    throw err;
  });
}

function fetchJson(url, opts, timeoutMs) {
  return request(url, opts, timeoutMs).then(function (res) { return res.json(); });
}

function fetchText(url, opts, timeoutMs) {
  return request(url, opts, timeoutMs).then(function (res) { return res.text(); });
}

function checkPlatform(t, s) {
  if (t.platform === "codeforces") return checkCodeforces(t, s);
  if (t.platform === "atcoder") return checkAtCoder(t, s);
  if (t.platform === "luogu") return checkLuogu(t, s);
  return Promise.resolve({ state: "unsupported" });
}

/* Codeforces 官方 API：user.status 取最新 40 条提交，匹配 contestId + index 的 OK。 */
async function checkCodeforces(t, s) {
  var handle = (s.cfHandle || "").trim();
  if (!handle) return { state: "unconfigured", message: "未填写 Codeforces 用户名" };
  var url = "https://codeforces.com/api/user.status?handle=" + encodeURIComponent(handle) + "&from=1&count=40";
  var data = await fetchJson(url);
  if (!data || data.status !== "OK") throw new Error((data && data.comment) || "Codeforces API 返回异常");
  var since = t.createdAt || Date.now();
  var subs = data.result || [];
  var best = null;
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i];
    if (!sub.problem) continue;
    if (String(sub.problem.contestId) !== String(t.contestId)) continue;
    if (String(sub.problem.index || "").toUpperCase() !== String(t.index || "").toUpperCase()) continue;
    if (!sub.creationTimeSeconds) continue;
    var at = sub.creationTimeSeconds * 1000;
    if (at < since) continue;
    if (sub.verdict !== "OK") continue;
    if (!best || at > best.at) best = { state: "ac", at: at, submissionId: sub.id };
  }
  return best || { state: "pending" };
}

/* 洛谷的响应层级不固定（currentData.records.result / records.result / 直接数组），递归找提交数组。 */
function luoguRecordsOf(node, depth) {
  if (!node || depth > 6) return null;
  if (Array.isArray(node)) {
    for (var i = 0; i < node.length; i++) {
      var it = node[i];
      if (it && (typeof it.submitTime === "number" || typeof it.status === "number")) return node;
    }
    return null;
  }
  if (typeof node !== "object") return null;
  var keys = ["result", "records", "currentData", "submissions"];
  for (var k = 0; k < keys.length; k++) {
    if (node[keys[k]]) {
      var found = luoguRecordsOf(node[keys[k]], depth + 1);
      if (found) return found;
    }
  }
  return null;
}

/* 洛谷 HTML 会把页面数据塞进 window._feInjection，用于 _contentOnly 失效时兜底。 */
function luoguEmbeddedState(html) {
  if (!html || typeof html !== "string") return null;
  var m = html.match(/window\._feInjection\s*=\s*JSON\.parse\(decodeURIComponent\("([^"]+)"\)\)/);
  if (m) {
    try { return JSON.parse(decodeURIComponent(m[1])); } catch (e) { /* 继续尝试下一种 */ }
  }
  m = html.match(/window\._feInjection\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
  if (m) {
    try { return JSON.parse(m[1]); } catch (e) { /* 放弃 */ }
  }
  return null;
}

function luoguMatch(list, t, since) {
  var best = null;
  for (var i = 0; i < list.length; i++) {
    var rec = list[i];
    if (!rec) continue;
    if (Number(rec.status) !== 12) continue;
    var when = Number(rec.submitTime) * 1000;
    if (!when || when < since) continue;
    if (rec.problem && rec.problem.pid && t.pid && String(rec.problem.pid) !== String(t.pid)) continue;
    if (!best || when > best.at) best = { state: "ac", at: when, submissionId: rec.id };
  }
  return best;
}

/* 洛谷：record/list 加 _contentOnly=1 返回 JSON，status 12 即 AC；
   未登录/被风控时退回解析页面内嵌的 _feInjection，并把原因报成错误便于排查。 */
async function checkLuogu(t, s) {
  var uid = (s.luoguUid || "").trim();
  if (!uid) return { state: "unconfigured", message: "未填写洛谷 UID" };
  if (!/^\d+$/.test(uid)) throw new Error("洛谷 UID 必须是纯数字（个人主页链接 luogu.com.cn/user/ 后面那段）");
  var since = t.createdAt || Date.now();
  var url = "https://www.luogu.com.cn/record/list?user=" + encodeURIComponent(uid) +
            "&pid=" + encodeURIComponent(t.pid) + "&_contentOnly=1";
  var text = await fetchText(url, {
    credentials: "include",
    headers: { "x-luogu-type": "content-only", "Referer": "https://www.luogu.com.cn/" }
  });

  var data = null;
  try { data = JSON.parse(text); } catch (e) { data = luoguEmbeddedState(text); }

  if (data) {
    var list = luoguRecordsOf(data, 0) || [];
    var hit = luoguMatch(list, t, since);
    if (hit) return hit;
    var code = data.code == null ? null : Number(data.code);
    if (code !== null && code !== 200) {
      throw new Error("洛谷返回 code=" + code + (data.message ? "：" + data.message : "") + "（请先在浏览器登录洛谷再试）");
    }
    return { state: "pending" };
  }

  if (/<html|<!doctype/i.test(text)) {
    throw new Error("洛谷返回的是网页而不是 JSON（可能被风控或未登录）");
  }
  throw new Error("洛谷返回内容无法解析");
}

/* AtCoder：官方无 API，用 AtCoder Problems (kenkoooo) 的公开提交接口，延迟约数秒到数分钟。 */
async function checkAtCoder(t, s) {
  var handle = (s.atcoderHandle || "").trim();
  if (!handle) return { state: "unconfigured", message: "未填写 AtCoder 用户名" };
  var since = t.createdAt || Date.now();
  var from = Math.floor((since - 60000) / 1000);
  var url = "https://kenkoooo.com/atcoder/atcoder-api/v3/user/submissions?user=" +
            encodeURIComponent(handle) + "&from_second=" + from;
  var subs = await fetchJson(url);
  if (!Array.isArray(subs)) throw new Error("AtCoder API 返回异常");
  var best = null;
  for (var i = 0; i < subs.length; i++) {
    var sub = subs[i];
    if (sub.problem_id !== t.pid) continue;
    if (sub.result !== "AC") continue;
    var at = sub.epoch_second ? sub.epoch_second * 1000 : 0;
    if (!at || at < since) continue;
    if (!best || at > best.at) best = { state: "ac", at: at, submissionId: sub.id };
  }
  return best || { state: "pending" };
}

function isPollable(t) {
  return !!t && (t.status === "running" || t.status === "paused");
}

async function finishAC(key, result) {
  var finished = null;
  await withStore(async function (s) {
    var t = s.timers[key];
    if (!isPollable(t)) return;
    var now = Date.now();
    /* 以 AC 提交时间收尾；若接口时间略超前本地时钟，最多按当前时间算。 */
    var at = result && result.at ? Math.min(now, Math.max(result.at, t.createdAt || 0)) : now;
    var dur = OJ.elapsedMs(t, at);
    t.status = "ac";
    t.startedAt = null;
    t.accumulatedMs = dur;
    t.durationMs = dur;
    t.acAt = at;
    t.pausedBy = null;
    t.lastCheckAt = now;
    t.lastError = null;
    t.acSource = result && result.submissionId ? String(result.submissionId) : null;
    pushHistory(s, t, dur, at);
    finished = clone(t);
  });
  await updateBadge();
  if (finished) notifyAC(finished);
  return finished;
}

async function pollKey(key, force) {
  var s = await readState();
  var t = s.timers[key];
  if (!isPollable(t)) return { ok: true, state: "idle" };
  var now = Date.now();
  if (!force && now - (t.lastCheckAt || 0) < MIN_POLL_MS) return { ok: true, state: "throttled" };

  await withStore(async function (st) {
    if (st.timers[key]) st.timers[key].lastCheckAt = Date.now();
  });

  var result;
  try {
    result = await checkPlatform(t, s.settings);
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
      var currentKey = s.ui && s.ui.current ? s.ui.current.key : null;
      var keys = Object.keys(s.timers).filter(function (k) {
        var t = s.timers[k];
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
        t.accumulatedMs = OJ.elapsedMs(t, now);
        t.startedAt = null;
        t.status = "paused";
        t.pausedBy = "auto";
        t.updatedAt = now;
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
        t.accumulatedMs = OJ.elapsedMs(t, now);
        t.startedAt = null;
        t.status = "paused";
        t.pausedBy = "tab";
        t.updatedAt = now;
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
