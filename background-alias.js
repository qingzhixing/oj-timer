/* OJ Timer — Codeforces 跨赛同题别名：同一道题出现在拆分的 Div.1 / Div.2（或更多）时，
   统一成一个 canonical key，让两场比赛里的同一道题共用同一份计时器与 AC 记录。
   判定依据是同一开始时间的两场比赛里题名完全相等（Div.1 A1 == Div.2 B1 这类平移不固定，
   不能按题号偏移推断）；canonical 取 contestId 较小的那场。结果缓存在 storage.local，
   只在遇到没解析过的比赛且确实存在同名题时才写记录、搬计时器。 */
/* global OJ */

var ALIAS_STORAGE_KEY = "ojAlias";
var ALIAS_API = "https://codeforces.com/api/";
var ALIAS_LIST_TTL = 12 * 3600 * 1000;
var ALIAS_RETRY_TTL = 6 * 3600 * 1000;
var ALIAS_PROB_TTL_FINISHED = 30 * 24 * 3600 * 1000;
var ALIAS_PROB_TTL_OTHER = 6 * 3600 * 1000;
var aliasState = null;
var aliasLoading = null;
var aliasBusy = {};

function aliasSleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function aliasNormalize(raw) {
  var out = { v: 1, listAt: 0, contests: {}, probs: {}, map: {} };
  if (!raw || typeof raw !== "object") return out;
  out.listAt = Number(raw.listAt) || 0;
  if (raw.contests && typeof raw.contests === "object") {
    Object.keys(raw.contests).forEach(function (id) {
      var c = raw.contests[id];
      if (!c || typeof c !== "object") return;
      out.contests[id] = {
        start: Number(c.start) || 0,
        phase: String(c.phase || ""),
        checkedAt: Number(c.checkedAt) || 0
      };
    });
  }
  if (raw.probs && typeof raw.probs === "object") {
    Object.keys(raw.probs).forEach(function (id) {
      var pr = raw.probs[id];
      if (!pr || !Array.isArray(pr.list)) return;
      var list = pr.list.filter(function (x) { return x && x.index && x.name; }).map(function (x) {
        return { index: String(x.index), name: String(x.name) };
      });
      if (list.length) out.probs[id] = { at: Number(pr.at) || 0, list: list };
    });
  }
  if (raw.map && typeof raw.map === "object") {
    Object.keys(raw.map).forEach(function (k) {
      var v = raw.map[k];
      if (typeof v === "string" && v && v !== k) out.map[k] = v;
    });
  }
  return out;
}

function aliasEnsure() {
  if (aliasState) return Promise.resolve(aliasState);
  if (aliasLoading) return aliasLoading;
  aliasLoading = (async function () {
    var raw = null;
    try {
      var got = await ext.storage.local.get({ [ALIAS_STORAGE_KEY]: null });
      raw = got ? got[ALIAS_STORAGE_KEY] : null;
    } catch (e) {
      raw = null;
    }
    return aliasNormalize(raw);
  })().then(function (state) {
    aliasState = state;
    aliasLoading = null;
    return state;
  }, function (err) {
    aliasLoading = null;
    throw err;
  });
  return aliasLoading;
}

function aliasPersist() {
  if (!aliasState) return Promise.resolve();
  var payload = {};
  payload[ALIAS_STORAGE_KEY] = aliasState;
  return ext.storage.local.set(payload).catch(function () { /* 缓存写失败不影响计时 */ });
}

/* 同步查询：异步加载完成前的调用按原 key 处理。 */
function aliasCanonical(key) {
  if (!aliasState || !key) return key;
  return (aliasState.map && aliasState.map[key]) || key;
}

function aliasRequest(url, timeoutMs) {
  var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs || 20000) : null;
  var init = { cache: "no-store", credentials: "omit" };
  if (controller) init.signal = controller.signal;
  function done() { if (timer) clearTimeout(timer); }
  return fetch(url, init).then(function (res) {
    done();
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }, function (err) {
    done();
    throw err;
  });
}

async function aliasCf(path) {
  var data = await aliasRequest(ALIAS_API + path);
  if (!data || data.status !== "OK") {
    throw new Error((data && data.comment) || OJ.i18n.t("Codeforces API 返回异常"));
  }
  return data.result;
}

async function aliasEnsureList() {
  if (aliasState.listAt && Date.now() - aliasState.listAt < ALIAS_LIST_TTL) return;
  var list = await aliasCf("contest.list?gym=false");
  var contests = {};
  (list || []).forEach(function (c) {
    if (!c || c.id == null) return;
    var prev = aliasState.contests[String(c.id)];
    contests[String(c.id)] = {
      start: Number(c.startTimeSeconds) || 0,
      phase: String(c.phase || ""),
      checkedAt: prev ? prev.checkedAt : 0
    };
  });
  aliasState.contests = contests;
  aliasState.listAt = Date.now();
  await aliasPersist();
}

async function aliasStandings(contestId) {
  var id = String(contestId);
  var meta = aliasState.contests[id] || {};
  var cached = aliasState.probs[id];
  var ttl = meta.phase === "FINISHED" ? ALIAS_PROB_TTL_FINISHED : ALIAS_PROB_TTL_OTHER;
  if (cached && Date.now() - cached.at < ttl) return cached.list;
  var res = await aliasCf("contest.standings?contestId=" + encodeURIComponent(id));
  var list = ((res && res.problems) || []).filter(function (p) {
    return p && p.index && p.name;
  }).map(function (p) {
    return { index: String(p.index), name: String(p.name) };
  });
  if (list.length) aliasState.probs[id] = { at: Date.now(), list: list };
  await aliasPersist();
  return list;
}

/* 解析一场已结束比赛：找同开始时间的其它比赛，按题名配对，登记别名。 */
async function aliasResolveGroup(contestId) {
  var id = String(contestId);
  if (aliasBusy[id]) return aliasBusy[id];
  var run = (async function () {
    await aliasEnsure();
    try { await aliasEnsureList(); } catch (e) { return false; }
    var meta = aliasState.contests[id];
    if (!meta || meta.phase !== "FINISHED" || !meta.start) return false;
    if (meta.checkedAt && Date.now() - meta.checkedAt < ALIAS_RETRY_TTL) return false;
    var peers = Object.keys(aliasState.contests).filter(function (cid) {
      var c = aliasState.contests[cid];
      return cid !== id && c.start === meta.start && c.phase === "FINISHED";
    });
    if (!peers.length) return false;
    meta.checkedAt = Date.now();
    await aliasPersist();

    var group = [id].concat(peers).sort(function (a, b) { return Number(a) - Number(b); });
    var tables = {};
    for (var i = 0; i < group.length; i++) {
      if (i > 0) await aliasSleep(1200);
      try {
        tables[group[i]] = await aliasStandings(group[i]);
      } catch (e) {
        return false;
      }
    }
    var canonByName = {};
    group.forEach(function (cid) {
      (tables[cid] || []).forEach(function (p) {
        if (p && p.name && !canonByName[p.name]) {
          canonByName[p.name] = { contestId: cid, index: p.index };
        }
      });
    });
    var before = JSON.stringify(aliasState.map);
    group.forEach(function (cid) {
      (tables[cid] || []).forEach(function (p) {
        var canon = p && p.name ? canonByName[p.name] : null;
        if (!canon) return;
        var fromKey = "cf:" + cid + p.index;
        var toKey = "cf:" + canon.contestId + canon.index;
        if (fromKey !== toKey) aliasState.map[fromKey] = toKey;
      });
    });
    var changed = JSON.stringify(aliasState.map) !== before;
    if (changed) await aliasPersist();
    return changed;
  })();
  aliasBusy[id] = run;
  try {
    return await run;
  } finally {
    delete aliasBusy[id];
  }
}

/* 统一的题目身份：平台 + 题号（忽略大小写），兜住 key 不一致但其实是同一道题的情况。 */
function aliasIdentity(platform, pid) {
  return String(platform || "") + "|" + String(pid || "").toUpperCase();
}

/* 从题号里取字母序号（目前只有 Codeforces 的 2188C 形式），用来把标题统一成「C. 题名」。 */
function aliasPidIndex(platform, pid) {
  if (platform !== "codeforces") return "";
  var m = String(pid || "").match(/^([0-9]+)([A-Za-z][0-9]{0,2})$/);
  return m ? m[2].toUpperCase() : "";
}

function aliasTidyTitle(title, platform, pid) {
  return OJ.normalizeProblemTitle(title || "", platform, aliasPidIndex(platform, pid));
}

/* Codeforces canonical key 里的比赛号与题号（cf:2302A -> 2302 / A）。 */
function aliasCfMeta(key) {
  var m = String(key || "").match(/^cf:([0-9]+)([A-Za-z][0-9]{0,2})$/);
  if (!m) return null;
  var index = m[2].toUpperCase();
  return { contestId: m[1], index: index, pid: m[1] + index, nativeId: m[1] + index };
}

/* 让计时器/题目对象的题号字段与 canonical key 对齐，避免显示 2302A 却带 2304D 的题号。 */
function aliasAlignTimer(t, key) {
  if (!t || t.platform !== "codeforces") return false;
  var meta = aliasCfMeta(key);
  if (!meta) return false;
  var changed = false;
  if (t.pid !== meta.pid) { t.pid = meta.pid; changed = true; }
  if (String(t.contestId || "") !== meta.contestId) { t.contestId = meta.contestId; changed = true; }
  if (String(t.index || "").toUpperCase() !== meta.index) { t.index = meta.index; changed = true; }
  if (t.nativeId !== meta.nativeId) { t.nativeId = meta.nativeId; changed = true; }
  return changed;
}

/* 页面/消息里的题目对象在进入存储前先对齐题号与标题。 */
function aliasAlignProblem(p) {
  if (!p || !p.key) return false;
  var changed = aliasAlignTimer(p, p.key);
  var tidy = aliasTidyTitle(p.title, p.platform, p.pid);
  if (tidy && tidy !== p.title) { p.title = tidy; changed = true; }
  return changed;
}

/* 与 key 表示同一道题的所有 key：canonical key 本身，加上别名表里挂在它名下的旧 key。 */
function aliasEquivalents(key) {
  var out = [];
  function add(k) { if (k && out.indexOf(k) < 0) out.push(k); }
  add(key);
  var map = (aliasState && aliasState.map) || {};
  Object.keys(map).forEach(function (from) {
    var cur = from, guard = 0;
    while (map[cur] && guard++ < 8) cur = map[cur];
    if (cur === key || from === key) add(from);
  });
  return out;
}

/* 把 h.key === from 的记录改挂到 to，并按 acAt 去重（两边都有的记录只留一条）。 */
function aliasRetagHistory(s, from, to) {
  var seen = {};
  var changed = false;
  (s.history || []).forEach(function (h) {
    if (h && h.key === to) seen[String(h.acAt)] = true;
  });
  var next = [];
  (s.history || []).forEach(function (h) {
    if (!h || h.key !== from) { next.push(h); return; }
    changed = true;
    var stamp = String(h.acAt);
    if (seen[stamp]) return;
    seen[stamp] = true;
    h.key = to;
    next.push(h);
  });
  if (changed) s.history = next;
  (s.deletedHistory || []).forEach(function (d) {
    if (d && d.key === from) { d.key = to; changed = true; }
  });
  if (s.ui && s.ui.current && s.ui.current.key === from) {
    s.ui.current.key = to;
    changed = true;
  }
  return changed;
}

/* 同步部分：按别名表搬记录、按「平台 + 题号」合并重复计时器、把标题统一成源站样式。 */
function aliasReconcileInStore(s, map) {
  var changed = false;
  Object.keys(map).forEach(function (from) {
    var to = map[from];
    if (!to || from === to) return;
    var tf = s.timers[from];
    if (tf) {
      var tt = s.timers[to];
      if (!tt || OJ.elapsedMs(tf) > OJ.elapsedMs(tt)) {
        tf.key = to;
        s.timers[to] = tf;
      }
      delete s.timers[from];
      changed = true;
    }
    if (aliasRetagHistory(s, from, to)) changed = true;
  });

  var byId = {};
  Object.keys(s.timers || {}).forEach(function (k) {
    var t = s.timers[k];
    if (!t) { delete s.timers[k]; changed = true; return; }
    var id = aliasIdentity(t.platform, t.pid) || ("key|" + k);
    (byId[id] = byId[id] || []).push(k);
  });
  Object.keys(byId).forEach(function (id) {
    var list = byId[id];
    /* 用时最长的那条算原计时器，其余并进来，避免同一题出现两条。 */
    list.sort(function (a, b) { return OJ.elapsedMs(s.timers[b]) - OJ.elapsedMs(s.timers[a]); });
    var keep = list[0];
    var win = s.timers[keep];
    for (var i = 1; i < list.length; i++) {
      var drop = list[i];
      var lose = s.timers[drop];
      if (!win.url && lose.url) win.url = lose.url;
      delete s.timers[drop];
      map[drop] = keep;
      if (aliasRetagHistory(s, drop, keep)) changed = true;
      changed = true;
    }
    if (aliasAlignTimer(win, keep)) changed = true;
    if (!win.titleEdited) {
      var tidy = aliasTidyTitle(win.title, win.platform, win.pid);
      if (tidy && tidy !== win.title) { win.title = tidy; changed = true; }
    }
  });

  (s.history || []).forEach(function (h) {
    if (!h || h.titleEdited) return;
    var tidy = aliasTidyTitle(h.title, h.platform, h.pid);
    if (tidy && tidy !== h.title) { h.title = tidy; changed = true; }
  });
  if (s.ui && s.ui.current && !s.ui.current.edited) {
    var cur = s.ui.current;
    if (cur.platform === "codeforces") {
      var curMeta = aliasCfMeta(cur.key);
      if (curMeta && (cur.pid !== curMeta.pid || String(cur.contestId || "") !== curMeta.contestId ||
          String(cur.index || "").toUpperCase() !== curMeta.index)) {
        cur.pid = curMeta.pid;
        cur.contestId = curMeta.contestId;
        cur.index = curMeta.index;
        cur.nativeId = curMeta.nativeId;
        changed = true;
      }
    }
    var tidyCur = aliasTidyTitle(cur.title, cur.platform, cur.pid);
    if (tidyCur && tidyCur !== cur.title) {
      cur.title = tidyCur;
      changed = true;
    }
  }
  return changed;
}

/* 别名生效后把旧 key 下的计时器与记录搬到 canonical key，避免同一题出现两条。 */
function aliasMergeRecords() {
  var map = (aliasState && aliasState.map) || {};
  if (!Object.keys(map).length) return Promise.resolve(false);
  var changed = false;
  return withStore(function (s) {
    changed = aliasReconcileInStore(s, map);
  }).then(function () { return changed; });
}

/* 启动后对齐一次：搬别名 key、合并重复计时器、统一标题；之后每条消息都不必再扫。 */
var aliasReconciled = false;
function aliasReconcile() {
  if (aliasReconciled) return Promise.resolve(false);
  var changed = false;
  return withStore(function (s) {
    aliasState = aliasState || aliasNormalize(null);
    changed = aliasReconcileInStore(s, aliasState.map || {});
  }).then(async function () {
    if (changed) {
      try { await aliasPersist(); } catch (e) { /* 缓存写失败不影响计时 */ }
    }
    aliasReconciled = true;
    return changed;
  }, function (err) {
    aliasReconciled = true;
    throw err;
  });
}

async function aliasNotify(tabId, key) {
  if (tabId != null) {
    try {
      if (ext.tabs && typeof ext.tabs.sendMessage === "function") {
        await ext.tabs.sendMessage(tabId, { type: OJ.Msg.ALIAS, key: key });
      }
    } catch (e) { /* 页面可能已经关闭 */ }
  }
  try { await syncActiveTab(); } catch (e) { /* 忽略 */ }
}

/* 进入 Codeforces 题目时后台解析；拿到别名就通知页面并合并旧记录。 */
async function aliasKick(p, tabId) {
  if (!p || p.platform !== "codeforces" || !p.contestId) return;
  try {
    await aliasEnsure();
    if (aliasCanonical(p.key) !== p.key) {
      await aliasNotify(tabId, aliasCanonical(p.key));
      return;
    }
    var changed = await aliasResolveGroup(p.contestId);
    var after = aliasCanonical(p.key);
    if (after !== p.key) await aliasNotify(tabId, after);
    if (changed) await aliasMergeRecords();
  } catch (e) { /* 网络失败就继续用原 key 计时 */ }
}
