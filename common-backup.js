/* OJ Timer — 备份、导入与同步合并（common.js 之后加载，挂到 OJ）。 */
(function () {
  "use strict";

  var normalizeAutoSyncMinutes = OJ.normalizeAutoSyncMinutes;
  var DEFAULT_SETTINGS = OJ.DEFAULT_SETTINGS;
  var SYNC_HISTORY_LIMIT = OJ.SYNC_HISTORY_LIMIT;
  var SYNC_TIMER_LIMIT = OJ.SYNC_TIMER_LIMIT;
  var SYNC_DELETED_LIMIT = OJ.SYNC_DELETED_LIMIT;
  var SYNC_TIMER_TOMB_LIMIT = OJ.SYNC_TIMER_TOMB_LIMIT;
  var SYNC_CLIST_LIMIT = 5000;
  var SYNC_VERSION = OJ.SYNC_VERSION;
  var mergeSettings = OJ.mergeSettings;
  var PLATFORMS = OJ.PLATFORMS;
  var normalizePlatformOrder = OJ.normalizePlatformOrder;
  var platformOrder = OJ.platformOrder;
  var elapsedMs = OJ.elapsedMs;
  var MAX_DURATION_MS = OJ.MAX_DURATION_MS;
  var backupText = OJ.backupText;
  var backupNumber = OJ.backupNumber;

  function tr(key, params) {
    if (OJ.i18n && typeof OJ.i18n.t === "function") return OJ.i18n.t(key, params);
    return String(key).replace(/\{(\w+)\}/g, function (m, k) {
      return params && params[k] != null ? params[k] : m;
    });
  }

  /* ---------------- 备份与恢复 ---------------- */

  var BACKUP_VERSION = 1;
  var BACKUP_HISTORY_LIMIT = SYNC_HISTORY_LIMIT;

  function backupClone(value) {
    try { return JSON.parse(JSON.stringify(value)); } catch (e) { return null; }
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
    s.showPill = !(s.showPill === false || s.showPill === 0 ||
      s.showPill === "0" || s.showPill === "false");
    return s;
  }

  /** 导入弹窗只做结构检查；真正的字段清洗和合并仍由 background 完成。 */
  function inspectBackup(raw, kind) {
    var backupKind = kind === "settings" ? "settings" : "timer-data";
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, error: tr("备份内容不是有效 JSON") };
    }
    if (raw.app !== "OJ Timer") {
      return { ok: false, error: tr("这不是 OJ Timer 备份") };
    }
    // 旧版 AC JSON 只有 history，没有 kind/timers；按计时数据备份接收。
    var legacy = backupKind === "timer-data" && raw.kind == null &&
      (raw.timers == null || (typeof raw.timers === "object" && !Array.isArray(raw.timers))) &&
      Array.isArray(raw.history);
    if (raw.kind !== backupKind && !legacy) {
      return { ok: false, error: backupKind === "timer-data" ? tr("请选择计时数据备份") : tr("请选择设置备份") };
    }
    if (raw.version != null && Number(raw.version) > BACKUP_VERSION) {
      return { ok: false, error: tr("备份版本过新，请先更新扩展") };
    }
    var exportedAt = typeof raw.exportedAt === "string" ? raw.exportedAt : "";
    if (backupKind === "settings") {
      if (!raw.settings || typeof raw.settings !== "object" || Array.isArray(raw.settings)) {
        return { ok: false, error: tr("设置备份格式不正确") };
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
      return { ok: false, error: tr("计时数据备份格式不正确") };
    }
    return {
      ok: true, kind: backupKind, payload: raw, timers: raw.timers, history: raw.history, exportedAt: exportedAt,
      timerCount: Object.keys(raw.timers).length, historyCount: raw.history.length, legacy: false
    };
  }

  /** 弹窗导入：先去掉 BOM 和首尾空白，再解析并做结构检查。 */
  function parseBackupText(text, kind) {
    var raw = String(text == null ? "" : text).replace(/^\ufeff/, "").trim();
    if (!raw) return { ok: false, error: tr("请粘贴备份 JSON") };
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { ok: false, error: tr("备份不是有效 JSON") };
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
    var t = OJ.Timer.create({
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
      remoteCount: remote.length,
      oldestAcAt: kept.length ? Number(kept[kept.length - 1].acAt) || 0 : 0
    };
  }

  /** 同步前的记录概况：总数、实际同步条数、因上限被排除的条数与最旧保留时间。 */
  function syncHistoryInfo(localHistory, remoteHistory, limit, localDeleted, remoteDeleted) {
    var max = limit == null ? SYNC_HISTORY_LIMIT : limit;
    var merged = mergeSyncHistory(localHistory, remoteHistory, limit, localDeleted, remoteDeleted);
    var total = merged.localCount + merged.added;
    var dropped = total > merged.history.length ? total - merged.history.length : 0;
    return {
      total: total,
      synced: merged.history.length,
      dropped: dropped,
      limit: max,
      oldestAcAt: merged.oldestAcAt
    };
  }

  function normalizeSyncClistEntry(raw, key) {
    if (!key || !backupSafeKey(key) || key.length > 200) return null;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var url = backupText(raw.url, 1000).trim();
    if (!/^https?:\/\//i.test(url)) return null;
    var status = raw.status === "rated" || raw.status === "unrated" ? raw.status : "";
    if (!status) return null;
    var fetchedAt = backupNumber(raw.fetchedAt, 0);
    if (!isFinite(fetchedAt) || fetchedAt <= 0) return null;
    var rating = null;
    if (status === "rated") {
      var n = Number(raw.rating);
      if (!isFinite(n) || n <= 0) return null;
      rating = Math.round(n);
    }
    return { url: url, rating: rating, status: status, fetchedAt: Math.floor(fetchedAt) };
  }

  function clistEntriesOf(raw) {
    var entries = raw && typeof raw === "object" && !Array.isArray(raw) ? raw.entries : null;
    return entries && typeof entries === "object" && !Array.isArray(entries) ? entries : {};
  }

  /** 合并两端的 clist 难度缓存：同一题取 fetchedAt 较新的一条，同时间 rated 优先；保留本地独有并限制总量。 */
  function mergeSyncClistRatings(localRatings, remoteRatings) {
    var local = clistEntriesOf(localRatings);
    var remote = clistEntriesOf(remoteRatings);
    var localKeys = Object.keys(local);
    var remoteKeys = Object.keys(remote);
    var out = Object.create(null);
    localKeys.forEach(function (key) {
      var e = normalizeSyncClistEntry(local[key], key);
      if (e) out[key] = e;
    });
    var added = 0;
    var updated = 0;
    var skipped = 0;
    var invalid = 0;
    remoteKeys.forEach(function (key) {
      var e = normalizeSyncClistEntry(remote[key], key);
      if (!e) { invalid++; return; }
      var cur = out[key];
      if (!cur) {
        out[key] = e;
        added++;
        return;
      }
      if (e.fetchedAt > cur.fetchedAt || (e.fetchedAt === cur.fetchedAt && cur.status === "unrated" && e.status === "rated")) {
        out[key] = e;
        updated++;
      } else {
        skipped++;
      }
    });
    var keys = Object.keys(out);
    if (keys.length > SYNC_CLIST_LIMIT) {
      keys.sort(function (a, b) { return out[a].fetchedAt - out[b].fetchedAt; });
      keys.slice(0, keys.length - SYNC_CLIST_LIMIT).forEach(function (key) { delete out[key]; });
    }
    var entries = {};
    Object.keys(out).forEach(function (key) { entries[key] = out[key]; });
    return {
      ratings: { version: 1, entries: entries },
      added: added,
      updated: updated,
      skipped: skipped,
      invalid: invalid,
      localCount: localKeys.length,
      remoteCount: remoteKeys.length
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

  function normalizeSyncTimerTombstone(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var key = backupText(raw.key, 200);
    var deletedAt = Math.floor(backupNumber(raw.deletedAt, 0));
    if (!key || !backupSafeKey(key) || deletedAt <= 0) return null;
    return { key: key, deletedAt: deletedAt };
  }

  /** 合并两端的计时器删除墓碑：同一个 key 保留删除时间最晚的一条。 */
  function mergeSyncTimerTombstones(localDeleted, remoteDeleted) {
    var out = [];
    var index = Object.create(null);
    var invalid = 0;
    [localDeleted, remoteDeleted].forEach(function (list) {
      (Array.isArray(list) ? list : []).forEach(function (raw) {
        var d = normalizeSyncTimerTombstone(raw);
        if (!d) { invalid++; return; }
        if (index[d.key] != null) {
          if (d.deletedAt > out[index[d.key]].deletedAt) out[index[d.key]] = d;
          return;
        }
        index[d.key] = out.length;
        out.push(d);
      });
    });
    out.sort(function (a, b) { return b.deletedAt - a.deletedAt; });
    if (out.length > SYNC_TIMER_TOMB_LIMIT) out.length = SYNC_TIMER_TOMB_LIMIT;
    return { tombstones: out, invalid: invalid };
  }

  /** 墓碑优先于更旧的活动计时器；墓碑之后重新开始的计时器获胜并清掉旧墓碑。 */
  function applySyncTimerTombstones(timers, tombstones) {
    var out = {};
    Object.keys(timers || {}).forEach(function (k) {
      if (timers[k] && typeof timers[k] === "object") out[k] = timers[k];
    });
    var tombByKey = Object.create(null);
    (Array.isArray(tombstones) ? tombstones : []).forEach(function (raw) {
      var d = normalizeSyncTimerTombstone(raw);
      if (!d) return;
      if (!tombByKey[d.key] || d.deletedAt > tombByKey[d.key].deletedAt) tombByKey[d.key] = d;
    });
    var removed = 0;
    Object.keys(out).forEach(function (k) {
      var t = out[k];
      if (!t || !isSyncTimerActive(t.status)) return;
      var tomb = tombByKey[t.key] || tombByKey[k];
      if (!tomb) return;
      var stamp = Number(t.updatedAt) || Number(t.createdAt) || 0;
      if (tomb.deletedAt >= stamp) {
        delete out[k];
        removed++;
      } else {
        delete tombByKey[t.key];
        if (tombByKey[k]) delete tombByKey[k];
      }
    });
    var kept = Object.keys(tombByKey).map(function (k) { return tombByKey[k]; });
    kept.sort(function (a, b) { return b.deletedAt - a.deletedAt; });
    if (kept.length > SYNC_TIMER_TOMB_LIMIT) kept.length = SYNC_TIMER_TOMB_LIMIT;
    var count = 0;
    Object.keys(out).forEach(function (k) {
      if (isSyncTimerActive(out[k].status)) count++;
    });
    return { timers: out, tombstones: kept, removed: removed, count: count };
  }

  /** 合并同步计时器：本地运行中/已完成的不被覆盖；远端较新的暂停快照才更新；删除墓碑阻止旧计时器复活。 */
  function mergeSyncTimers(localTimers, remoteTimers, now, localDeleted, remoteDeleted) {
    now = now == null ? Date.now() : now;
    var tombMerge = mergeSyncTimerTombstones(localDeleted, remoteDeleted);
    var tombByKey = Object.create(null);
    tombMerge.tombstones.forEach(function (d) { tombByKey[d.key] = d; });
    var out = {};
    var removed = 0;
    var local = localTimers && typeof localTimers === "object" ? localTimers : {};
    Object.keys(local).forEach(function (k) {
      var t = local[k];
      if (!t || !t.key) return;
      if (isSyncTimerActive(t.status)) {
        var tomb = tombByKey[t.key] || tombByKey[k];
        if (tomb) {
          var stamp = Number(t.updatedAt) || Number(t.createdAt) || 0;
          if (tomb.deletedAt >= stamp) { removed++; return; }
          delete tombByKey[t.key];
          if (tombByKey[k]) delete tombByKey[k];
        }
      }
      out[k] = t;
    });
    var remote = Array.isArray(remoteTimers) ? remoteTimers : [];
    var added = 0, updated = 0, skipped = 0, invalid = 0;
    remote.forEach(function (raw) {
      var timer = syncTimerRecord(raw, now);
      if (!timer) { invalid++; return; }
      var remoteTomb = tombByKey[timer.key];
      if (remoteTomb) {
        var remoteStamp = Number(timer.updatedAt) || 0;
        if (remoteTomb.deletedAt >= remoteStamp) { removed++; return; }
        delete tombByKey[timer.key];
      }
      var cur = out[timer.key];
      if (!cur) {
        /* 保留远端快照的 updatedAt，避免导入时刷新成当前时间反过来压过删除墓碑。 */
        out[timer.key] = timer;
        added++;
        return;
      }
      if (cur.status === "running" || cur.status === "ac") { skipped++; return; }
      if (timer.updatedAt > (Number(cur.updatedAt) || 0)) {
        out[timer.key] = timer;
        updated++;
      } else {
        skipped++;
      }
    });
    var tombstones = Object.keys(tombByKey).map(function (k) { return tombByKey[k]; });
    tombstones.sort(function (a, b) { return b.deletedAt - a.deletedAt; });
    if (tombstones.length > SYNC_TIMER_TOMB_LIMIT) tombstones.length = SYNC_TIMER_TOMB_LIMIT;
    var count = 0;
    Object.keys(out).forEach(function (k) {
      if (isSyncTimerActive(out[k].status)) count++;
    });
    return {
      timers: out,
      deletedTimers: tombstones,
      added: added,
      updated: updated,
      skipped: skipped,
      invalid: invalid,
      removed: removed,
      remoteCount: remote.length,
      count: count,
      deletedInvalid: tombMerge.invalid
    };
  }

  function stableJson(value) {
    if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
    if (value && typeof value === "object") {
      return "{" + Object.keys(value).sort().map(function (k) {
        return JSON.stringify(k) + ":" + stableJson(value[k]);
      }).join(",") + "}";
    }
    return JSON.stringify(value);
  }

  /** 同步载荷语义摘要：忽略导出时间、远端快照时间等制造差异的字段，用来避免内容没变也 PATCH。 */
  function syncPayloadDigest(payload) {
    var p = payload && typeof payload === "object" ? payload : {};
    function byKey(a, b) {
      a = String(a == null ? "" : a); b = String(b == null ? "" : b);
      return a < b ? -1 : a > b ? 1 : 0;
    }
    var timers = (Array.isArray(p.timers) ? p.timers : []).map(function (raw) {
      var t = {};
      Object.keys(raw || {}).forEach(function (k) { if (k !== "updatedAt") t[k] = raw[k]; });
      return t;
    }).sort(function (a, b) { return byKey(a.key, b.key); });
    var history = (Array.isArray(p.history) ? p.history : []).slice().sort(function (a, b) {
      return byKey(a && a.key, b && b.key) || byKey(Number(a && a.acAt) || 0, Number(b && b.acAt) || 0);
    });
    var deletedHistory = (Array.isArray(p.deletedHistory) ? p.deletedHistory : []).slice().sort(function (a, b) {
      return byKey(a && a.key, b && b.key) || byKey(Number(a && a.acAt) || 0, Number(b && b.acAt) || 0) || byKey(Number(a && a.deletedAt) || 0, Number(b && b.deletedAt) || 0);
    });
    var deletedTimers = (Array.isArray(p.deletedTimers) ? p.deletedTimers : []).slice().sort(function (a, b) {
      return byKey(a && a.key, b && b.key) || byKey(Number(a && a.deletedAt) || 0, Number(b && b.deletedAt) || 0);
    });
    return stableJson({
      app: p.app, kind: p.kind, version: p.version,
      settings: p.settings || null,
      settingsUpdatedAt: Number(p.settingsUpdatedAt) || 0,
      current: p.current || null,
      timers: timers,
      history: history,
      deletedHistory: deletedHistory,
      deletedTimers: deletedTimers,
      clistRatings: p.clistRatings || null
    });
  }

  function syncIsObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function syncMapOf(keys) {
    var map = Object.create(null);
    keys.forEach(function (key) { map[key] = true; });
    return map;
  }

  /** 读取同步数据版本：兼容数字、数字字符串与缺失值，统一为正整数。 */
  function syncPayloadVersion(payload) {
    var value = syncIsObject(payload) ? payload.version : payload;
    var n = Number(value);
    if (!isFinite(n) || n < 1) return 1;
    return Math.floor(n);
  }

  /** 显式迁移链：索引 0 表示 v1→v2，索引 1 表示 v2→v3，依此类推。 */
  var SYNC_MIGRATIONS = [
    function (payload) {
      if (payload.deletedHistory == null) payload.deletedHistory = [];
    },
    function () { /* v2→v3：设置同步语义变化，不需要改写字段。 */ },
    function (payload) {
      if (payload.deletedTimers == null) payload.deletedTimers = [];
    }
  ];

  /** 旧版同步文件逐级迁移到当前结构；未来版本原样保留。 */
  function migrateSyncPayload(raw) {
    if (!syncIsObject(raw)) return raw;
    var version = syncPayloadVersion(raw);
    if (version >= SYNC_VERSION) return raw;
    var next = {};
    Object.keys(raw).forEach(function (key) {
      if (backupSafeKey(key)) next[key] = raw[key];
    });
    for (var v = version; v < SYNC_VERSION; v++) {
      var step = SYNC_MIGRATIONS[v - 1];
      if (typeof step === "function") step(next);
    }
    next.version = SYNC_VERSION;
    return next;
  }

  var SYNC_PAYLOAD_KNOWN = syncMapOf([
    "app", "kind", "version", "appVersion", "exportedAt", "current",
    "timers", "history", "deletedHistory", "deletedTimers",
    "settings", "settingsUpdatedAt", "clistRatings"
  ]);
  var SYNC_TIMER_KNOWN = syncMapOf([
    "key", "platform", "pid", "nativeId", "contestId", "index", "title", "url",
    "status", "elapsedMs", "accumulatedMs", "startedAt", "createdAt", "updatedAt",
    "pausedBy", "attempts", "manualAc", "acAt", "durationMs", "tabId",
    "lastSeenAt", "lastCheckAt", "lastError", "acwingPassed", "acwingBaselineAt"
  ]);
  var SYNC_HISTORY_KNOWN = syncMapOf([
    "key", "platform", "pid", "title", "url", "durationMs", "acAt",
    "updatedAt", "manual", "duration", "finishedAt"
  ]);
  var SYNC_DELETED_HISTORY_KNOWN = syncMapOf(["key", "acAt", "deletedAt"]);
  var SYNC_DELETED_TIMER_KNOWN = syncMapOf(["key", "deletedAt"]);
  var SYNC_CLIST_KNOWN = syncMapOf(["version", "entries"]);
  var SYNC_CLIST_ENTRY_KNOWN = syncMapOf(["url", "rating", "status", "fetchedAt"]);

  function syncCopyUnknown(source, target, known) {
    if (!syncIsObject(source) || !syncIsObject(target)) return;
    Object.keys(source).forEach(function (key) {
      if (!backupSafeKey(key) || known[key]) return;
      target[key] = source[key];
    });
  }

  function syncAddExtraFields(store, id, raw, known, stamp) {
    if (!syncIsObject(raw)) return;
    var extra = null;
    Object.keys(raw).forEach(function (key) {
      if (!backupSafeKey(key) || known[key]) return;
      if (!extra) extra = {};
      extra[key] = raw[key];
    });
    if (!extra) return;
    stamp = Number(stamp) || 0;
    var current = store[id];
    if (!current || stamp > current.stamp) store[id] = { fields: extra, stamp: stamp };
  }

  function syncAttachExtraFields(store, id, target) {
    var item = store[id];
    if (!item || !syncIsObject(target)) return;
    Object.keys(item.fields).forEach(function (key) {
      if (backupSafeKey(key)) target[key] = item.fields[key];
    });
  }

  function syncCanonicalKey(canonicalKey, key) {
    if (typeof canonicalKey === "function") {
      try {
        var mapped = canonicalKey(key);
        if (mapped) return String(mapped);
      } catch (e) { /* 回退到原始 key。 */ }
    }
    return String(key == null ? "" : key);
  }

  /** 合并远端高版本数据时保留本机不认识的字段，并保证回写版本号不降级。 */
  function applySyncCompat(remote, merged, canonicalKey) {
    if (!syncIsObject(remote) || !syncIsObject(merged)) return merged;
    merged.version = Math.max(SYNC_VERSION, syncPayloadVersion(remote));
    syncCopyUnknown(remote, merged, SYNC_PAYLOAD_KNOWN);
    if (syncIsObject(remote.settings) && syncIsObject(merged.settings)) {
      syncCopyUnknown(remote.settings, merged.settings, syncMapOf(Object.keys(sanitizeSettings({}))));
    }
    if (syncIsObject(remote.clistRatings) && syncIsObject(merged.clistRatings)) {
      merged.clistRatings.version = Math.max(1, syncPayloadVersion(remote.clistRatings));
      syncCopyUnknown(remote.clistRatings, merged.clistRatings, SYNC_CLIST_KNOWN);
      var clistExtras = Object.create(null);
      var remoteEntries = clistEntriesOf(remote.clistRatings);
      Object.keys(remoteEntries).forEach(function (key) {
        var normalized = normalizeSyncClistEntry(remoteEntries[key], key);
        if (!normalized) return;
        syncAddExtraFields(clistExtras, key, remoteEntries[key], SYNC_CLIST_ENTRY_KNOWN, normalized.fetchedAt);
      });
      var mergedEntries = clistEntriesOf(merged.clistRatings);
      Object.keys(mergedEntries).forEach(function (key) {
        syncAttachExtraFields(clistExtras, key, mergedEntries[key]);
      });
    }
    var now = Date.now();
    var timerExtras = Object.create(null);
    (Array.isArray(remote.timers) ? remote.timers : []).forEach(function (raw) {
      var normalized = syncTimerRecord(raw, now);
      if (!normalized) return;
      syncAddExtraFields(timerExtras, syncCanonicalKey(canonicalKey, normalized.key), raw, SYNC_TIMER_KNOWN, normalized.updatedAt);
    });
    (Array.isArray(merged.timers) ? merged.timers : []).forEach(function (item) {
      if (!item || !item.key) return;
      syncAttachExtraFields(timerExtras, syncCanonicalKey(canonicalKey, item.key), item);
    });
    var historyExtras = Object.create(null);
    (Array.isArray(remote.history) ? remote.history : []).forEach(function (raw) {
      var normalized = normalizeBackupHistory(raw);
      if (!normalized) return;
      var id = syncCanonicalKey(canonicalKey, normalized.key) + "\u0000" + normalized.acAt;
      syncAddExtraFields(historyExtras, id, raw, SYNC_HISTORY_KNOWN, normalized.updatedAt);
    });
    (Array.isArray(merged.history) ? merged.history : []).forEach(function (item) {
      if (!item || !item.key || item.acAt == null) return;
      var id = syncCanonicalKey(canonicalKey, item.key) + "\u0000" + item.acAt;
      syncAttachExtraFields(historyExtras, id, item);
    });
    var deletedHistoryExtras = Object.create(null);
    (Array.isArray(remote.deletedHistory) ? remote.deletedHistory : []).forEach(function (raw) {
      var normalized = normalizeSyncTombstone(raw);
      if (!normalized) return;
      var id = syncCanonicalKey(canonicalKey, normalized.key) + "\u0000" + normalized.acAt;
      syncAddExtraFields(deletedHistoryExtras, id, raw, SYNC_DELETED_HISTORY_KNOWN, normalized.deletedAt);
    });
    (Array.isArray(merged.deletedHistory) ? merged.deletedHistory : []).forEach(function (item) {
      if (!item || !item.key || item.acAt == null) return;
      var id = syncCanonicalKey(canonicalKey, item.key) + "\u0000" + item.acAt;
      syncAttachExtraFields(deletedHistoryExtras, id, item);
    });
    var deletedTimerExtras = Object.create(null);
    (Array.isArray(remote.deletedTimers) ? remote.deletedTimers : []).forEach(function (raw) {
      var normalized = normalizeSyncTimerTombstone(raw);
      if (!normalized) return;
      syncAddExtraFields(deletedTimerExtras, syncCanonicalKey(canonicalKey, normalized.key), raw, SYNC_DELETED_TIMER_KNOWN, normalized.deletedAt);
    });
    (Array.isArray(merged.deletedTimers) ? merged.deletedTimers : []).forEach(function (item) {
      if (!item || !item.key) return;
      syncAttachExtraFields(deletedTimerExtras, syncCanonicalKey(canonicalKey, item.key), item);
    });
    return merged;
  }

  /** 提取可重算摘要的字段，供语言切换后重新生成摘要。 */
  function syncResultSummaryData(res) {
    res = res && typeof res === "object" ? res : {};
    var keys = ["created", "createdRepo", "settingsApplied", "timersAdded", "timersUpdated", "timersRemoved", "timersInvalid", "currentApplied", "historyAdded", "historyUpdated", "historyDeleted", "historyInvalid", "timerCount", "historyCount", "clistAdded", "clistUpdated", "clistSkipped", "clistInvalid", "clistCount"];
    var out = {};
    var any = false;
    keys.forEach(function (k) {
      var v = res[k];
      if (v == null) return;
      if (typeof v === "boolean") { out[k] = v; any = true; return; }
      var n = Number(v);
      if (isFinite(n)) { out[k] = n; any = true; }
    });
    return any ? out : null;
  }

  /** 把一次同步的统计压成一行本地摘要；只含数量，不含题目或账号信息。 */
  function syncResultSummary(res) {
    res = res && typeof res === "object" ? res : {};
    var parts = [];
    if (res.createdRepo) parts.push(tr("已创建仓库同步文件"));
    else if (res.created) parts.push(tr("已创建 Gist"));
    if (res.settingsApplied) parts.push(tr("已采用远端设置"));
    if (res.timersAdded) parts.push(tr("新增 {n} 个进行中的计时器", { n: res.timersAdded }));
    if (res.timersUpdated) parts.push(tr("更新 {n} 个进行中的计时器", { n: res.timersUpdated }));
    if (res.timersRemoved) parts.push(tr("清理 {n} 个已结束的计时器", { n: res.timersRemoved }));
    if (res.timersInvalid) parts.push(tr("跳过 {n} 个损坏计时器", { n: res.timersInvalid }));
    if (res.currentApplied) parts.push(tr("已切换到远端当前题目"));
    if (res.historyAdded) parts.push(tr("新增 {n} 条 AC", { n: res.historyAdded }));
    if (res.historyUpdated) parts.push(tr("更新 {n} 条 AC", { n: res.historyUpdated }));
    if (res.historyDeleted) parts.push(tr("删除 {n} 条 AC", { n: res.historyDeleted }));
    if (res.historyInvalid) parts.push(tr("跳过 {n} 条损坏记录", { n: res.historyInvalid }));
    if (res.clistAdded) parts.push(tr("新增 {n} 条难度缓存", { n: res.clistAdded }));
    if (res.clistUpdated) parts.push(tr("更新 {n} 条难度缓存", { n: res.clistUpdated }));
    if (res.clistInvalid) parts.push(tr("跳过 {n} 条损坏难度缓存", { n: res.clistInvalid }));
    if (!parts.length) parts.push(tr("已是最新"));
    if (res.timerCount != null) parts.push(tr("共 {n} 个进行中", { n: res.timerCount }));
    if (res.historyCount != null) parts.push(tr("共 {n} 条 AC", { n: res.historyCount }));
    if (res.clistCount) parts.push(tr("共 {n} 条难度缓存", { n: res.clistCount }));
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
      return { ok: false, error: tr("备份文件格式不正确") };
    }
    if (payload.kind && payload.kind !== "timer-data") {
      return { ok: false, error: tr("不是计时数据备份") };
    }
    var srcTimers = payload.timers;
    var srcHistory = payload.history;
    if (!srcTimers || typeof srcTimers !== "object" || Array.isArray(srcTimers)) {
      return { ok: false, error: tr("备份缺少计时数据") };
    }
    if (!Array.isArray(srcHistory)) {
      return { ok: false, error: tr("备份缺少 AC 历史") };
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

  /** 导出分析数据：只含所选时间窗的统计、预计算分析与逐条 AC 记录，不含提示词、设置或凭据。 */
  function analysisExportData(history, ratings, opts) {
    var options = opts || {};
    var now = Number(options.now);
    if (!isFinite(now)) now = Date.now();
    var minutes = options.minutes == null || options.minutes === "" || options.minutes === "all" ? null : Number(options.minutes);
    if (minutes != null && (!isFinite(minutes) || minutes <= 0)) minutes = null;
    var rows = OJ.historyInWindow(history, { minutes: minutes, now: now });
    var entries = clistEntriesOf(ratings);
    var records = rows.map(function (h) {
      var at = Number(h.acAt);
      var rating = null;
      var cached = entries[h.key];
      if (cached && cached.status === "rated") {
        var n = Number(cached.rating);
        if (isFinite(n) && n > 0) rating = Math.round(n);
      }
      var duration = Number(h.durationMs);
      if (!isFinite(duration) || duration <= 0) duration = 0;
      var updated = Number(h.updatedAt);
      return {
        key: String(h.key == null ? "" : h.key),
        platform: String(h.platform == null ? "" : h.platform),
        pid: String(h.pid == null ? "" : h.pid),
        title: String(h.title == null ? "" : h.title),
        url: String(h.url == null ? "" : h.url),
        acAt: OJ.isoTime(at),
        acAtMs: at,
        durationMs: duration,
        updatedAt: isFinite(updated) ? OJ.isoTime(updated) : "",
        manual: h.manual === true,
        rating: rating
      };
    });
    var full = OJ.statsFor(history, { minutes: minutes, now: now });
    var buckets = full.buckets.filter(function (b) { return b.count > 0 || b.ms > 0; });
    var stats = {
      acs: full.acs,
      problems: full.problems,
      totalMs: full.totalMs,
      avgMs: full.avgMs,
      unit: full.unit,
      buckets: buckets,
      byPlatform: full.byPlatform
    };

    function dayKey(ms) {
      var d = new Date(ms);
      var m = d.getMonth() + 1;
      var day = d.getDate();
      return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
    }
    var platformMap = {};
    var tierOrder = ["gray", "green", "cyan", "blue", "purple", "orange", "red"];
    var tierCounts = {};
    var rated = 0;
    var unrated = 0;
    var ratingSum = 0;
    var dayMap = {};
    var minAt = Infinity;
    var maxAt = -Infinity;
    var fastest = null;
    var slowest = null;
    var fastestMs = Infinity;
    var slowestMs = -1;
    for (var i = 0; i < records.length; i++) {
      var rec = records[i];
      var platform = platformMap[rec.platform] || (platformMap[rec.platform] = { platform: rec.platform, acs: 0, totalMs: 0 });
      platform.acs += 1;
      platform.totalMs += rec.durationMs;
      if (typeof rec.rating === "number" && rec.rating > 0) {
        rated += 1;
        ratingSum += rec.rating;
        var tier = OJ.difficultyTier(rec.rating);
        if (tier) {
          var tierName = tier.replace(/^diff-/, "");
          tierCounts[tierName] = (tierCounts[tierName] || 0) + 1;
        }
      } else {
        unrated += 1;
      }
      var at = rec.acAtMs;
      if (isFinite(at)) {
        if (at < minAt) minAt = at;
        if (at > maxAt) maxAt = at;
        var dk = dayKey(at);
        var day = dayMap[dk] || (dayMap[dk] = { date: dk, count: 0, ms: 0 });
        day.count += 1;
        day.ms += rec.durationMs;
      }
      if (rec.durationMs > 0) {
        var summary = {
          key: rec.key,
          platform: rec.platform,
          pid: rec.pid,
          title: rec.title,
          durationMs: rec.durationMs,
          acAt: rec.acAt,
          rating: rec.rating
        };
        if (rec.durationMs < fastestMs) {
          fastestMs = rec.durationMs;
          fastest = summary;
        }
        if (rec.durationMs > slowestMs) {
          slowestMs = rec.durationMs;
          slowest = summary;
        }
      }
    }
    var platforms = Object.keys(platformMap).map(function (name) {
      var p = platformMap[name];
      return {
        platform: p.platform,
        acs: p.acs,
        sharePct: records.length ? Math.round(p.acs / records.length * 1000) / 10 : 0,
        totalMs: p.totalMs,
        avgMs: Math.round(p.totalMs / p.acs)
      };
    });
    platforms.sort(function (a, b) {
      return b.acs - a.acs || b.totalMs - a.totalMs || (a.platform < b.platform ? -1 : a.platform > b.platform ? 1 : 0);
    });
    var tiers = [];
    for (var t = 0; t < tierOrder.length; t++) {
      var tn = tierOrder[t];
      if (tierCounts[tn]) tiers.push({ tier: tn, count: tierCounts[tn] });
    }
    var dayKeys = Object.keys(dayMap).sort();
    var busiestDay = null;
    for (var d = 0; d < dayKeys.length; d++) {
      var ds = dayMap[dayKeys[d]];
      if (!busiestDay || ds.count > busiestDay.count) {
        busiestDay = { date: ds.date, count: ds.count, ms: ds.ms };
      }
    }
    var busiestBucket = null;
    for (var b = 0; b < buckets.length; b++) {
      var bucket = buckets[b];
      if (!busiestBucket || bucket.count > busiestBucket.count || (bucket.count === busiestBucket.count && bucket.ms > busiestBucket.ms)) {
        busiestBucket = { label: bucket.label, count: bucket.count, ms: bucket.ms };
      }
    }
    var activeDays = dayKeys.length;
    var top = platforms.length ? platforms[0] : null;
    var analysis = {
      activeDays: activeDays,
      avgAcsPerActiveDay: activeDays ? Math.round(records.length / activeDays * 100) / 100 : 0,
      avgMsPerActiveDay: activeDays ? Math.round(stats.totalMs / activeDays) : 0,
      firstAcAt: minAt === Infinity ? null : OJ.isoTime(minAt),
      lastAcAt: maxAt === -Infinity ? null : OJ.isoTime(maxAt),
      platforms: platforms,
      difficulty: {
        rated: rated,
        unrated: unrated,
        avgRating: rated ? Math.round(ratingSum / rated * 10) / 10 : null,
        tiers: tiers
      },
      highlights: {
        fastest: fastest,
        slowest: slowest,
        busiestBucket: busiestBucket,
        busiestDay: busiestDay,
        topPlatform: top ? { platform: top.platform, acs: top.acs, sharePct: top.sharePct, totalMs: top.totalMs, avgMs: top.avgMs } : null
      }
    };
    var exportedAt = OJ.isoTime(now);
    return {
      app: "OJ Timer",
      kind: "analysis-data",
      version: 1,
      appVersion: options.appVersion == null ? "" : String(options.appVersion),
      exportedAt: exportedAt,
      range: {
        minutes: minutes,
        from: minutes == null ? null : OJ.isoTime(now - minutes * 60000),
        to: exportedAt
      },
      stats: stats,
      analysis: analysis,
      records: records
    };
  }

  OJ.analysisExportData = analysisExportData;
  OJ.mergeSyncHistory = mergeSyncHistory;
  OJ.mergeSyncClistRatings = mergeSyncClistRatings;
  OJ.syncHistoryInfo = syncHistoryInfo;
  OJ.syncTimerSnapshot = syncTimerSnapshot;
  OJ.mergeSyncTimers = mergeSyncTimers;
  OJ.mergeSyncTimerTombstones = mergeSyncTimerTombstones;
  OJ.applySyncTimerTombstones = applySyncTimerTombstones;
  OJ.syncPayloadVersion = syncPayloadVersion;
  OJ.migrateSyncPayload = migrateSyncPayload;
  OJ.applySyncCompat = applySyncCompat;
  OJ.syncPayloadDigest = syncPayloadDigest;
  OJ.syncResultSummary = syncResultSummary;
  OJ.syncResultSummaryData = syncResultSummaryData;
  OJ.reconcileSyncTimersWithHistory = reconcileSyncTimersWithHistory;
  OJ.timerBackupSnapshot = timerBackupSnapshot;
  OJ.mergeTimerBackup = mergeTimerBackup;
  OJ.sanitizeSettings = sanitizeSettings;
  OJ.inspectBackup = inspectBackup;
  OJ.parseBackupText = parseBackupText;
})();
