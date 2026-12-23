/* OJ Timer — clist.by 难度查询：后台统一请求、串行限速与持久缓存。
   仅后台读写 clistConfig / clistRatings / clistRuntime，弹窗通过消息读取摘要。 */
/* global OJ */

var CLIST_API_BASE = "https://clist.by/api/v4/problem/";
var CLIST_MIN_INTERVAL = 8000;
var CLIST_DEFAULT_BACKOFF = 60000;
var CLIST_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
var CLIST_CACHE_MAX = 5000;
var CLIST_PLATFORMS = { codeforces: 1, atcoder: 1, luogu: 1, leetcode: 1, nowcoder: 1, acwing: 1 };

var clistState = {
  queue: [],
  inflight: {},
  busy: false,
  epoch: 0,
  lock: Promise.resolve()
};

function clistConfigDefaults() {
  return { enabled: false, username: "", apiKey: "" };
}

function clistRatingsDefaults() {
  return { version: 1, entries: {} };
}

function clistRuntimeDefaults() {
  return { lastRequestAt: 0, backoffUntil: 0, authFailed: false, lastError: "" };
}

function clistNum(value) {
  var n = Number(value);
  return isFinite(n) && n > 0 ? n : 0;
}

function clistNormalizeConfig(raw) {
  var c = raw && typeof raw === "object" ? raw : {};
  return {
    enabled: !!c.enabled,
    username: typeof c.username === "string" ? c.username : "",
    apiKey: typeof c.apiKey === "string" ? c.apiKey : ""
  };
}

function clistNormalizeRatings(raw) {
  var entries = raw && typeof raw === "object" && raw.entries && typeof raw.entries === "object" && !Array.isArray(raw.entries)
    ? raw.entries : {};
  return { version: 1, entries: entries };
}

function clistNormalizeRuntime(raw) {
  var r = raw && typeof raw === "object" ? raw : {};
  return {
    lastRequestAt: clistNum(r.lastRequestAt),
    backoffUntil: clistNum(r.backoffUntil),
    authFailed: !!r.authFailed,
    lastError: typeof r.lastError === "string" ? r.lastError : ""
  };
}

function clistReadRaw() {
  return OJ.ext.storage.local.get({
    clistConfig: clistConfigDefaults(),
    clistRatings: clistRatingsDefaults(),
    clistRuntime: clistRuntimeDefaults()
  });
}

function clistReadAll() {
  return clistReadRaw().then(function (raw) {
    return {
      config: clistNormalizeConfig(raw.clistConfig),
      ratings: clistNormalizeRatings(raw.clistRatings),
      runtime: clistNormalizeRuntime(raw.clistRuntime)
    };
  });
}

function clistSerialize(task) {
  var run = clistState.lock.then(task, task);
  clistState.lock = run.catch(function () {});
  return run;
}

function clistSummary(data) {
  var entries = data.ratings.entries;
  var rated = 0;
  var unrated = 0;
  Object.keys(entries).forEach(function (key) {
    var e = entries[key];
    if (!e || typeof e !== "object") return;
    if (e.status === "rated") rated++;
    else if (e.status === "unrated") unrated++;
  });
  return {
    ok: true,
    enabled: !!data.config.enabled,
    username: data.config.username,
    hasApiKey: !!data.config.apiKey,
    cache: { rated: rated, unrated: unrated },
    runtime: {
      authFailed: !!data.runtime.authFailed,
      backoffUntil: data.runtime.backoffUntil,
      lastError: data.runtime.lastError
    }
  };
}

function clistHandleGet() {
  return clistReadAll().then(clistSummary);
}

function clistHandleSave(msg) {
  var m = msg && typeof msg === "object" ? msg : {};
  return clistSerialize(function () {
    return clistReadAll().then(function (data) {
      var old = data.config;
      var enabled = typeof m.enabled === "boolean" ? m.enabled : old.enabled;
      var username = typeof m.username === "string" ? m.username.trim().slice(0, 80) : old.username;
      var apiKey = old.apiKey;
      if (typeof m.apiKey === "string") {
        var fresh = m.apiKey.trim();
        if (fresh) apiKey = fresh.slice(0, 256);
      }
      var config = { enabled: enabled, username: username, apiKey: apiKey };
      var runtime = data.runtime;
      runtime.authFailed = false;
      runtime.lastError = "";
      clistState.epoch++;
      clistState.queue = [];
      clistState.inflight = {};
      return OJ.ext.storage.local.set({ clistConfig: config, clistRuntime: runtime }).then(function () {
        return clistSummary({ config: config, ratings: data.ratings, runtime: runtime });
      });
    });
  });
}

function clistHandleClearCredentials() {
  return clistSerialize(function () {
    return clistReadAll().then(function (data) {
      var config = clistConfigDefaults();
      var runtime = data.runtime;
      runtime.authFailed = false;
      runtime.lastError = "";
      clistState.epoch++;
      clistState.queue = [];
      clistState.inflight = {};
      return OJ.ext.storage.local.set({ clistConfig: config, clistRuntime: runtime }).then(function () {
        return clistSummary({ config: config, ratings: data.ratings, runtime: runtime });
      });
    });
  });
}

function clistHandleClearCache() {
  return clistSerialize(function () {
    return clistReadAll().then(function (data) {
      var ratings = clistRatingsDefaults();
      return OJ.ext.storage.local.set({ clistRatings: ratings }).then(function () {
        return clistSummary({ config: data.config, ratings: ratings, runtime: data.runtime });
      });
    });
  });
}

function clistQueueHas(key) {
  for (var i = 0; i < clistState.queue.length; i++) {
    if (clistState.queue[i].key === key) return true;
  }
  return false;
}

function clistHandleEnsure(msg) {
  var items = msg && Array.isArray(msg.items) ? msg.items : [];
  if (!items.length) return Promise.resolve({ ok: true, queued: 0 });
  return clistReadAll().then(function (data) {
    var config = data.config;
    var runtime = data.runtime;
    if (!config.enabled || !config.username || !config.apiKey) return { ok: true, queued: 0 };
    if (runtime.authFailed) return { ok: true, queued: 0 };
    var now = Date.now();
    if (now < runtime.backoffUntil) return { ok: true, queued: 0 };
    var entries = data.ratings.entries;
    var fresh = [];
    var seen = {};
    items.forEach(function (item) {
      if (!item || typeof item.key !== "string" || typeof item.url !== "string") return;
      var p = OJ.parseProblem(item.url);
      if (!p || p.key !== item.key || !CLIST_PLATFORMS[p.platform]) return;
      var key = p.key;
      if (seen[key]) return;
      seen[key] = true;
      var entry = entries[key];
      if (entry && typeof entry === "object") {
        if (entry.status === "rated") return;
        if (entry.status === "unrated" && now - clistNum(entry.fetchedAt) < CLIST_CACHE_TTL) return;
      }
      if (clistState.inflight[key]) return;
      if (clistQueueHas(key)) return;
      fresh.push({
        key: key,
        url: p.url,
        platform: p.platform,
        contestId: p.contestId,
        index: p.index,
        pid: p.pid
      });
    });
    if (!fresh.length) return { ok: true, queued: 0 };
    clistState.queue = fresh.concat(clistState.queue);
    clistKick();
    return { ok: true, queued: fresh.length };
  });
}

/* 进入当前题后预取难度，不阻塞消息响应。 */
function clistWarmProblem(problem) {
  if (!problem || typeof problem.key !== "string" || typeof problem.url !== "string") return;
  clistHandleEnsure({ items: [{ key: problem.key, url: problem.url }] }).catch(function () {});
}

function clistKick() {
  if (clistState.busy) return;
  clistRunLoop().catch(function () {});
}

function clistDelay(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms > 0 ? ms : 0); });
}

function clistEscapeRegex(text) {
  var bs = String.fromCharCode(92);
  var special = ".*+?^$()[]{}|" + bs;
  var out = "";
  String(text).split("").forEach(function (ch) {
    out += special.indexOf(ch) >= 0 ? bs + ch : ch;
  });
  return out;
}

function clistUrlPattern(url) {
  var u;
  try { u = new URL(url); } catch (e) { return ""; }
  var host = u.hostname.toLowerCase();
  if (host.indexOf("www.") === 0) host = host.slice(4);
  var path = u.pathname;
  while (path.length > 1 && path.charAt(path.length - 1) === "/") path = path.slice(0, -1);
  if (!host || !path) return "";
  return "https://(?:www[.])?" + clistEscapeRegex(host) + clistEscapeRegex(path) + "/?";
}

/* clist 保存的 URL 形态因平台而异：Codeforces 用 contest URL、Luogu 带 contestId 查询串、
   LeetCode 只有 archive_url/slug，因此按平台选择查询字段与候选 URL；匹配时同时检查 url 与 archive_url。 */
function clistLookupCandidates(item) {
  if (item.platform === "codeforces" && item.contestId && item.index) {
    return [
      "https://codeforces.com/contest/" + item.contestId + "/problem/" + item.index,
      "https://codeforces.com/problemset/problem/" + item.contestId + "/" + item.index,
      "https://codeforces.com/gym/" + item.contestId + "/problem/" + item.index
    ];
  }
  if (item.platform === "leetcode" && item.pid) {
    return ["https://leetcode.com/problems/" + item.pid + "/"];
  }
  return [item.url];
}

function clistBuildRequestUrl(item) {
  var field = item.platform === "luogu" || item.platform === "leetcode" ? "archive_url__regex" : "url__regex";
  var patterns = [];
  clistLookupCandidates(item).forEach(function (url) {
    var pattern = clistUrlPattern(url);
    if (pattern && patterns.indexOf(pattern) < 0) patterns.push(pattern);
  });
  var regex = "^(?:" + patterns.join("|") + ")$";
  return CLIST_API_BASE + "?" + field + "=" + encodeURIComponent(regex) + "&limit=5";
}

function clistRetryAfterMs(res) {
  var headers = res && res.headers;
  var raw = headers && typeof headers.get === "function" ? headers.get("Retry-After") : null;
  if (raw != null) {
    var text = String(raw).trim();
    if (/^\d+$/.test(text)) {
      var seconds = Number(text);
      if (seconds > 0) return seconds * 1000;
    }
    var when = Date.parse(text);
    if (isFinite(when) && when > Date.now()) return when - Date.now();
  }
  return CLIST_DEFAULT_BACKOFF;
}

function clistUpdateRuntime(patch, epoch) {
  return clistSerialize(function () {
    if (epoch !== undefined && epoch !== clistState.epoch) return Promise.resolve(false);
    return clistReadRaw().then(function (raw) {
      var runtime = clistNormalizeRuntime(raw.clistRuntime);
      Object.keys(patch).forEach(function (key) { runtime[key] = patch[key]; });
      return OJ.ext.storage.local.set({ clistRuntime: runtime }).then(function () { return true; });
    });
  });
}

function clistNormUrl(value) {
  if (typeof value !== "string" || !value) return "";
  try {
    var u = new URL(value);
    var host = u.host.toLowerCase().replace(/^www\./, "");
    var pathname = u.pathname.replace(/\/+$/, "");
    return host + pathname;
  } catch (e) {
    return "";
  }
}

function clistExtractRating(data, item) {
  var list = null;
  if (data && typeof data === "object" && !Array.isArray(data) && Array.isArray(data.objects)) list = data.objects;
  else if (Array.isArray(data)) list = data;
  if (!list) return { bad: true };
  var wants = {};
  clistLookupCandidates(item).concat([item.url]).forEach(function (url) {
    var key = clistNormUrl(url);
    if (key) wants[key] = true;
  });
  var wantSlug = item.platform === "leetcode" && item.pid ? String(item.pid).toLowerCase() : "";
  var rating = null;
  for (var i = 0; i < list.length; i++) {
    var obj = list[i];
    if (!obj || typeof obj !== "object") continue;
    var matched = !!(wants[clistNormUrl(obj.url)] || wants[clistNormUrl(obj.archive_url)]);
    if (!matched && wantSlug && typeof obj.slug === "string" && obj.slug.toLowerCase() === wantSlug) matched = true;
    if (!matched) continue;
    var n = Number(obj.rating);
    if (isFinite(n) && n > 0) {
      rating = Math.round(n);
      break;
    }
  }
  return { bad: false, rating: rating };
}

function clistWriteCache(item, rating, epoch) {
  return clistSerialize(function () {
    if (epoch !== undefined && epoch !== clistState.epoch) return Promise.resolve();
    return clistReadRaw().then(function (raw) {
      var ratings = clistNormalizeRatings(raw.clistRatings);
      var entries = ratings.entries;
      entries[item.key] = {
        url: item.url,
        rating: rating,
        status: rating == null ? "unrated" : "rated",
        fetchedAt: Date.now()
      };
      var keys = Object.keys(entries);
      if (keys.length > CLIST_CACHE_MAX) {
        keys.sort(function (a, b) {
          return (clistNum(entries[a] && entries[a].fetchedAt)) - (clistNum(entries[b] && entries[b].fetchedAt));
        });
        var extra = keys.length - CLIST_CACHE_MAX;
        for (var i = 0; i < extra; i++) delete entries[keys[i]];
      }
      var next = { version: 1, entries: entries };
      return OJ.ext.storage.local.set({ clistRatings: next });
    });
  });
}

/* 编辑题目信息 / 改绑 key 时同步 clist 评分缓存：改绑时搬旧条目；
   用户明确改评分时写入 rated，或写 unrated 阻止 7 天内自动回填（用于清空评分）。 */
function clistApplyEdit(oldKey, newKey, url, hasRating, rating) {
  return clistSerialize(function () {
    return clistReadRaw().then(function (raw) {
      var ratings = clistNormalizeRatings(raw.clistRatings);
      var entries = ratings.entries;
      var changed = false;
      var moved = null;
      if (oldKey && newKey && oldKey !== newKey && entries[oldKey]) {
        moved = entries[oldKey];
        delete entries[oldKey];
        changed = true;
      }
      if (moved && !entries[newKey]) {
        entries[newKey] = Object.assign({}, moved, url ? { url: url } : {});
        changed = true;
      }
      if (hasRating) {
        entries[newKey] = {
          url: url || (entries[newKey] && entries[newKey].url) || "",
          rating: rating,
          status: rating == null ? "unrated" : "rated",
          fetchedAt: Date.now()
        };
        changed = true;
      }
      if (!changed) return;
      return OJ.ext.storage.local.set({ clistRatings: { version: 1, entries: entries } });
    });
  });
}

function clistSyncSnapshot() {
  return clistSerialize(function () {
    return clistReadRaw().then(function (raw) {
      return OJ.mergeSyncClistRatings({ version: 1, entries: {} }, clistNormalizeRatings(raw.clistRatings)).ratings;
    });
  });
}

function clistSyncMerge(remoteRatings) {
  return clistSerialize(function () {
    return clistReadRaw().then(function (raw) {
      var local = clistNormalizeRatings(raw.clistRatings);
      var merged = OJ.mergeSyncClistRatings(local, remoteRatings);
      return OJ.ext.storage.local.set({ clistRatings: merged.ratings }).then(function () { return merged; });
    });
  });
}

async function clistRunLoop() {
  if (clistState.busy) return;
  clistState.busy = true;
  try {
    while (clistState.queue.length) {
      var data = await clistReadAll();
      var config = data.config;
      var runtime = data.runtime;
      if (!config.enabled || !config.username || !config.apiKey || runtime.authFailed) {
        clistState.queue = [];
        break;
      }
      var now = Date.now();
      if (now < runtime.backoffUntil) {
        clistState.queue = [];
        break;
      }
      var earliest = runtime.lastRequestAt + CLIST_MIN_INTERVAL;
      if (now < earliest) {
        await clistDelay(earliest - now);
        continue;
      }
      var epoch = clistState.epoch;
      var item = clistState.queue.shift();
      if (!item) break;
      if (clistState.inflight[item.key]) continue;
      clistState.inflight[item.key] = true;
      try {
        var stamped = await clistSerialize(function () {
          if (epoch !== clistState.epoch) return Promise.resolve(false);
          return clistReadRaw().then(function (raw) {
            var rt = clistNormalizeRuntime(raw.clistRuntime);
            rt.lastRequestAt = now;
            return OJ.ext.storage.local.set({ clistRuntime: rt }).then(function () { return true; });
          });
        });
        if (!stamped || epoch !== clistState.epoch) continue;

        var res;
        try {
          res = await fetch(clistBuildRequestUrl(item), {
            method: "GET",
            headers: {
              "Authorization": "ApiKey " + config.username + ":" + config.apiKey,
              "Accept": "application/json"
            },
            credentials: "omit"
          });
        } catch (err) {
          if (epoch === clistState.epoch) {
            await clistUpdateRuntime({ lastError: "network", backoffUntil: Date.now() + CLIST_DEFAULT_BACKOFF }, epoch);
            clistState.queue = [];
          }
          break;
        }
        if (epoch !== clistState.epoch) continue;

        var status = res && typeof res.status === "number" ? res.status : 0;
        if (status === 429) {
          var waitMs = clistRetryAfterMs(res);
          await clistUpdateRuntime({ lastError: "http_429", backoffUntil: Date.now() + waitMs }, epoch);
          clistState.queue = [];
          break;
        }
        if (status === 401) {
          await clistUpdateRuntime({ lastError: "http_401", authFailed: true }, epoch);
          clistState.queue = [];
          break;
        }
        if (!res || !res.ok || status < 200 || status >= 300) {
          await clistUpdateRuntime({ lastError: "http_" + status, backoffUntil: Date.now() + CLIST_DEFAULT_BACKOFF }, epoch);
          clistState.queue = [];
          break;
        }

        var payload;
        try {
          payload = await res.json();
        } catch (err2) {
          payload = null;
        }
        if (epoch !== clistState.epoch) continue;
        var parsed = clistExtractRating(payload, item);
        if (parsed.bad) {
          await clistUpdateRuntime({ lastError: "bad_response", backoffUntil: Date.now() + CLIST_DEFAULT_BACKOFF }, epoch);
          clistState.queue = [];
          break;
        }
        var rating = parsed.rating;
        await clistWriteCache(item, rating, epoch);
        if (epoch !== clistState.epoch) continue;
        await clistUpdateRuntime({ lastError: "" }, epoch);
      } finally {
        delete clistState.inflight[item.key];
      }
    }
  } finally {
    clistState.busy = false;
  }
}
