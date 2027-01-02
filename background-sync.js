/* OJ Timer — 后台 Gist 同步：Token、创建/合并 Gist、自动同步与自动同步闹钟。
   与 background-store.js 共享顶层全局作用域。 */
/* global OJ */

var AUTO_SYNC_ALARM = "oj-sync";
var autoSyncAlarmLock = Promise.resolve();
var syncInFlight = false;

var trSync = function (key, params) {
  if (OJ.i18n && typeof OJ.i18n.t === "function") return OJ.i18n.t(key, params);
  return String(key).replace(/\{(\w+)\}/g, function (m, k) {
    return params && params[k] != null ? params[k] : m;
  });
};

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
  var message = trSync("GitHub 请求失败（HTTP {status}）", { status: status });
  if (status === 401) message = trSync("Token 无效或已过期");
  else if (status === 403) message = trSync("Token 没有 Gist 权限，或触发了 GitHub 限流");
  else if (status === 404) message = trSync("Gist 不存在或无权访问");
  else if (status === 422) message = trSync("Gist 数据被 GitHub 拒绝");
  else if (status >= 500) message = trSync("GitHub 服务暂时不可用（HTTP {status}）", { status: status });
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
    if (e && e.name === "AbortError") throw syncError(trSync("GitHub 请求超时"), "timeout");
    throw syncError(trSync("网络不可达"), "network");
  } finally {
    clearTimeout(timer);
  }
  var text = "";
  try {
    text = await res.text();
  } catch (e) {
    throw syncError(trSync("读取 GitHub 响应失败"), "network");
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

function gistSyncMessages() {
  return {
    empty: trSync("Gist 同步文件是空的"),
    invalidJson: trSync("Gist 同步文件不是有效 JSON"),
    format: trSync("Gist 同步文件格式不正确"),
    settings: trSync("Gist 设置数据格式不正确"),
    history: trSync("Gist 同步文件缺少 AC 记录"),
    deletedHistory: trSync("Gist 同步文件删除记录格式不正确"),
    deletedTimers: trSync("Gist 同步文件已删除计时器格式不正确"),
    timers: trSync("Gist 计时器数据格式不正确"),
    current: trSync("Gist 当前题目数据格式不正确"),
    clist: trSync("Gist 难度缓存格式不正确")
  };
}

function parseSyncPayloadText(content, messages) {
  var m = messages || gistSyncMessages();
  var text = typeof content === "string" ? content : "";
  if (!text.trim()) throw syncError(m.empty, "format");
  var raw;
  try { raw = JSON.parse(text); } catch (e) { throw syncError(m.invalidJson, "format"); }
  if (!raw || typeof raw !== "object" || raw.app !== "OJ Timer" || raw.kind !== "sync") {
    throw syncError(m.format, "format");
  }
  var payload = OJ.migrateSyncPayload(raw);
  if (payload.settings != null && (typeof payload.settings !== "object" || Array.isArray(payload.settings))) {
    throw syncError(m.settings, "format");
  }
  if (!Array.isArray(payload.history)) throw syncError(m.history, "format");
  if (payload.deletedHistory != null && !Array.isArray(payload.deletedHistory)) {
    throw syncError(m.deletedHistory, "format");
  }
  if (payload.deletedTimers != null && !Array.isArray(payload.deletedTimers)) {
    throw syncError(m.deletedTimers, "format");
  }
  if (payload.timers != null && !Array.isArray(payload.timers)) throw syncError(m.timers, "format");
  if (payload.current != null && typeof payload.current !== "string") throw syncError(m.current, "format");
  if (payload.clistRatings != null) {
    if (typeof payload.clistRatings !== "object" || Array.isArray(payload.clistRatings)) {
      throw syncError(m.clist, "format");
    }
    if (payload.clistRatings.entries != null && (typeof payload.clistRatings.entries !== "object" || Array.isArray(payload.clistRatings.entries))) {
      throw syncError(m.clist, "format");
    }
  }
  return { raw: raw, payload: payload };
}

function parseGistPayload(gist) {
  var files = gist && gist.files;
  var file = files && files[OJ.SYNC_FILE];
  if (!file) throw syncError(trSync("Gist 里没有 {file}", { file: OJ.SYNC_FILE }), "format");
  if (file.truncated) throw syncError(trSync("Gist 文件过大，GitHub 只返回了片段"), "format");
  var content = typeof file.content === "string" ? file.content : "";
  return parseSyncPayloadText(content, gistSyncMessages()).payload;
}

function appVersion() {
  try { return ext.runtime.getManifest().version || ""; } catch (e) { return ""; }
}

function buildSyncPayload(s, clistRatings, options) {
  options = options || {};
  var normalized = OJ.mergeSyncHistory(s.history, [], null, s.deletedHistory, []);
  var history = options.history != null
    ? OJ.mergeSyncHistory(options.history, [], Infinity, s.deletedHistory, []).history
    : normalized.history.slice(0, OJ.SYNC_HISTORY_LIMIT);
  var tombstones = OJ.mergeSyncTimerTombstones(s.deletedTimers, []).tombstones;
  var now = Date.now();
  var currentKey = s.ui && s.ui.current ? s.ui.current.key : null;
  var timers = OJ.syncTimerSnapshot(s.timers, currentKey, now);
  var cleanRatings = OJ.mergeSyncClistRatings({ version: 1, entries: {} }, clistRatings).ratings;
  return {
    app: "OJ Timer",
    kind: "sync",
    version: OJ.SYNC_VERSION,
    appVersion: appVersion(),
    exportedAt: OJ.isoTime(now),
    current: timers.current,
    timers: timers.timers,
    history: history,
    deletedHistory: normalized.deletedHistory,
    deletedTimers: tombstones,
    settings: OJ.sanitizeSettings(s.settings),
    settingsUpdatedAt: Number(s.sync.settingsUpdatedAt) > 0 ? Math.floor(Number(s.sync.settingsUpdatedAt)) : 0,
    clistRatings: cleanRatings
  };
}

async function applyRemoteSync(remote, options) {
  options = options || {};
  /* 自动同步不经过消息入口，合并前先确保别名表已加载。 */
  try { await aliasEnsure(); } catch (e) { /* 别名不可用时仍按原 key 合并 */ }
  return await withStore(async function (s) {
    var now = Date.now();
    var localSettingsStamp = Number(s.sync.settingsUpdatedAt) > 0 ? Math.floor(Number(s.sync.settingsUpdatedAt)) : 0;
    var remoteSettingsStamp = Number(remote.settingsUpdatedAt) > 0 ? Math.floor(Number(remote.settingsUpdatedAt)) : 0;
    var settingsApplied = false;
    if (remote.settings && remoteSettingsStamp > localSettingsStamp) {
      s.settings = OJ.sanitizeSettings(remote.settings);
      s.sync.settingsUpdatedAt = remoteSettingsStamp;
      settingsApplied = true;
    }
    var historyMerge = OJ.mergeSyncHistory(s.history, remote.history, options.historyLimit != null ? options.historyLimit : null, s.deletedHistory, remote.deletedHistory);
    s.history = historyMerge.history;
    s.deletedHistory = historyMerge.deletedHistory;
    var timerMerge = OJ.mergeSyncTimers(s.timers, remote.timers, now, s.deletedTimers, remote.deletedTimers);
    s.timers = timerMerge.timers;
    s.deletedTimers = timerMerge.deletedTimers;
    var mergedTimerCount = Object.keys(s.timers).length;
    /* 合并进来的远端旧 key 也要按别名表搬走、合并，避免同一题残留两条。 */
    aliasState = aliasState || aliasNormalize(null);
    aliasState.map = aliasState.map || {};
    var aliasGrew = aliasExpandStaticAliases(s, aliasState.map);
    var aliasChanged = aliasReconcileInStore(s, aliasState.map) || aliasGrew;
    var aliasRemoved = Math.max(0, mergedTimerCount - Object.keys(s.timers).length);
    /* 别名迁移后墓碑也要再套一次，防止远端别名 key 的活动计时器绕过 canonical 墓碑。 */
    var tombApplied = OJ.applySyncTimerTombstones(s.timers, s.deletedTimers);
    s.timers = tombApplied.timers;
    s.deletedTimers = tombApplied.tombstones;
    var reconciled = OJ.reconcileSyncTimersWithHistory(s.timers, s.history);
    s.timers = reconciled.timers;
    var currentApplied = false;
    var rawCurrent = typeof remote.current === "string" ? remote.current : "";
    var remoteCurrent = rawCurrent ? aliasCanonical(rawCurrent) : "";
    var cur = s.ui && s.ui.current;
    var curTimer = cur && s.timers[cur.key];
    var localActive = !!(curTimer && (curTimer.status === "running" || curTimer.status === "paused"));
    var next = remoteCurrent ? s.timers[remoteCurrent] : null;
    if (next && !localActive && (next.status === "running" || next.status === "paused")) {
      s.ui = s.ui || {};
      s.ui.current = currentInfo(next, null, next);
      currentApplied = true;
    }
    var clistMerge = await clistSyncMerge(remote.clistRatings);
    var buildOptions = {};
    if (options.historyLimit != null) {
      var limit = Number(options.historyLimit);
      buildOptions.history = limit === Infinity
        ? s.history.slice()
        : s.history.slice(0, Math.max(0, Math.floor(limit) || 0));
    }
    var payload = buildSyncPayload(s, clistMerge.ratings, buildOptions);
    if (options.localHistoryLimit != null) {
      var localLimit = Number(options.localHistoryLimit);
      if (localLimit !== Infinity) {
        localLimit = Math.max(0, Math.floor(localLimit) || 0);
        if (s.history.length > localLimit) {
          s.history = s.history.slice(0, localLimit);
          s.ui = s.ui || {};
          s.ui.historyFull = true;
        }
      }
    }
    return {
      payload: payload,
      aliasChanged: aliasChanged,
      aliasCanonical: typeof aliasCanonical === "function" ? aliasCanonical : null,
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
        timersRemoved: aliasRemoved + tombApplied.removed + timerMerge.removed + reconciled.removed,
        timerCount: reconciled.count,
        clistAdded: clistMerge.added,
        clistUpdated: clistMerge.updated,
        clistSkipped: clistMerge.skipped,
        clistInvalid: clistMerge.invalid,
        clistCount: Object.keys(clistMerge.ratings.entries).length,
        currentApplied: currentApplied,
        settingsApplied: settingsApplied
      }
    };
  });
}

async function syncFailure(err) {
  var message = String((err && err.message) || err || trSync("同步失败")).slice(0, 300);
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
  var clistRatings = null;
  try { clistRatings = await clistSyncSnapshot(); } catch (e) { clistRatings = null; }
  var s = await readState();
  var payload = buildSyncPayload(s, clistRatings);
  var budget = gistBudgetOf(payload);
  var gist;
  try {
    gist = await gistRequest("POST", "", token, {
      description: trSync(GIST_DESCRIPTION),
      public: false,
      files: gistFiles(payload)
    });
  } catch (e) {
    return syncFailure(e);
  }
  if (!gist || !gist.id) return syncFailure(syncError(trSync("GitHub 没有返回 Gist ID"), "format"));
  try { await saveSyncToken(token); } catch (e) { return syncFailure(e); }
  var now = Date.now();
  var result = {
    ok: true, created: true, provider: "gist", gistId: gist.id, gistUrl: gist.html_url || "",
    lastSyncAt: now, historyCount: payload.history.length, remoteCount: 0,
    historyAdded: 0, historyUpdated: 0, historySkipped: 0, historyInvalid: 0, historyDeleted: 0,
    timersAdded: 0, timersUpdated: 0, timersSkipped: 0, timersInvalid: 0, timersRemoved: 0,
    clistAdded: 0, clistUpdated: 0, clistSkipped: 0, clistInvalid: 0,
    timerCount: payload.timers.length, clistCount: Object.keys(payload.clistRatings.entries).length,
    currentApplied: false, settingsApplied: false
  };
  result.lastSummary = OJ.syncResultSummary(result);
  result.lastSummaryData = OJ.syncResultSummaryData(result);
  await withStore(function (st) {
    st.sync.provider = "gist";
    st.sync.gistId = gist.id;
    st.sync.gistUrl = gist.html_url || "";
    st.sync.lastSyncAt = now;
    st.sync.lastError = "";
    st.sync.lastSummary = result.lastSummary;
    st.sync.lastSummaryData = result.lastSummaryData;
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
      return syncFailure(syncError(trSync("找不到这个 Gist，可能已删除；请检查 ID，或清空后重新创建"), "gist-missing"));
    }
    return syncFailure(e);
  }
  var remote;
  try { remote = parseGistPayload(gist); } catch (e) { return syncFailure(e); }

  var merged;
  var mergedBudget = null;
  try {
    merged = await applyRemoteSync(remote, { historyLimit: OJ.SYNC_HISTORY_LIMIT, provider: "gist" });
    merged.payload = OJ.applySyncCompat(remote, merged.payload, merged.aliasCanonical);
  } catch (e) {
    return syncFailure(e);
  }
  if (merged.aliasChanged) {
    try { await aliasPersist(); } catch (e) { /* 缓存写失败不影响同步 */ }
  }
  aliasReconciled = true;

  mergedBudget = gistBudgetOf(merged.payload);

  var skippedPatch = false;
  try {
    skippedPatch = OJ.syncPayloadDigest(remote) === OJ.syncPayloadDigest(merged.payload);
  } catch (e) { skippedPatch = false; }
  if (!skippedPatch) {
    try {
      await gistRequest("PATCH", "/" + encodeURIComponent(gistId), token, { files: gistFiles(merged.payload) });
    } catch (e) {
      try {
        await withStore(function (s) { s.sync.lastError = String((e && e.message) || e || trSync("同步失败")).slice(0, 300); });
      } catch (ignored) { /* 保留原始错误 */ }
      return Object.assign({ ok: false, partial: true, error: String((e && e.message) || e || trSync("同步失败")), code: (e && e.code) || "sync" }, merged.stats);
    }
  }

  try { await saveSyncToken(token); } catch (e) { return syncFailure(e); }
  var now = Date.now();
  var result = Object.assign({
    ok: true, created: false, provider: "gist", skippedPatch: skippedPatch, gistId: gistId, gistUrl: gist.html_url || "", lastSyncAt: now
  }, merged.stats);
  result.lastSummary = OJ.syncResultSummary(result);
  result.lastSummaryData = OJ.syncResultSummaryData(result);
  await withStore(function (s) {
    s.sync.provider = "gist";
    s.sync.gistId = gistId;
    s.sync.gistUrl = gist.html_url || s.sync.gistUrl;
    s.sync.lastSyncAt = now;
    s.sync.lastError = "";
    s.sync.lastSummary = result.lastSummary;
    s.sync.lastSummaryData = result.lastSummaryData;
    s.ui = s.ui || {};
    s.ui.gistBytes = mergedBudget ? mergedBudget.bytes : 0;
    s.ui.gistBudget = mergedBudget ? mergedBudget.state : "ok";
  });
  return result;
}

async function runSync(input) {
  if (syncInFlight) {
    return { ok: false, code: "busy", error: trSync("同步正在进行中") };
  }
  syncInFlight = true;
  try {
    return await runSyncInner(input);
  } finally {
    syncInFlight = false;
    try { await ensureAutoSyncAlarm(true); } catch (e) { /* 同步结果不应被闹钟错误覆盖 */ }
  }
}

function runGistSync(input) {
  return runSync(input);
}

async function runSyncInner(input) {
  input = input || {};
  var token = String(input.token || "").trim();
  if (!token) token = await readSyncToken();
  if (!token) return syncFailure(syncError(trSync("请先填写 GitHub Token"), "token"));
  var provider = OJ.normalizeSyncProvider(input.provider);
  if (provider === "repo") {
    var repo = OJ.normalizeSyncRepo(input.repo);
    if (!repo) return syncFailure(syncError(trSync("仓库地址格式不正确"), "repo-invalid"));
    return syncExistingRepo(token, repo);
  }
  var gistId = normalizeGistId(input.gistId);
  if (!gistId) return createGist(token);
  return syncExistingGist(token, gistId);
}

async function autoSync() {
  var state = await readState();
  var minutes = OJ.normalizeAutoSyncMinutes(state.settings.autoSyncMinutes);
  var provider = OJ.normalizeSyncProvider(state.sync.provider);
  var skipped = "";
  if (!minutes) skipped = "disabled";
  else if (provider === "repo") {
    if (!state.sync.repo) skipped = "no-repo";
  } else if (!state.sync.gistId) {
    skipped = "no-gist";
  }

  var token = skipped ? "" : await readSyncToken();
  if (!skipped && !token) skipped = "no-token";
  if (skipped) {
    try { await ensureAutoSyncAlarm(false); } catch (e) { /* 跳过时只校准计时 */ }
    return { ok: false, skipped: skipped };
  }
  if (provider === "repo") return runSync({ token: token, provider: "repo", repo: state.sync.repo });
  return runSync({ token: token, provider: "gist", gistId: state.sync.gistId });
}

function autoGistSync() {
  return autoSync();
}

async function setSyncProvider(rawProvider) {
  if (syncInFlight) {
    return { ok: false, code: "busy", error: trSync("同步进行中，请稍后再切换") };
  }
  var provider = OJ.normalizeSyncProvider(rawProvider);
  await withStore(function (s) {
    s.sync.provider = provider;
    s.sync.lastSyncAt = 0;
    s.sync.lastError = "";
    s.sync.lastSummary = "";
    s.sync.lastSummaryData = null;
  });
  return { ok: true, provider: provider };
}

async function disconnectSync(rawProvider) {
  var state = await readState();
  var provider = (rawProvider == null || rawProvider === "")
    ? OJ.normalizeSyncProvider(state.sync.provider)
    : OJ.normalizeSyncProvider(rawProvider);
  await withStore(function (s) {
    if (provider === "repo") {
      s.sync.repo = "";
    } else {
      s.sync.gistId = "";
      s.sync.gistUrl = "";
    }
    s.sync.lastSyncAt = 0;
    s.sync.lastError = "";
    s.sync.lastSummary = "";
    s.sync.lastSummaryData = null;
    s.sync.nextSyncAt = 0;
  });
  await clearSyncToken();
  return { ok: true, provider: provider };
}

function disconnectGist() {
  return disconnectSync();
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
