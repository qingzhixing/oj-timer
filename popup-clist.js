/* OJ Timer — popup 难度标注：读取 clist 缓存、就地刷新展示、设置与补查。 */
(function () {
  "use strict";
  var OJP = window.OJP;
  var OJ = window.OJ;
  var ext = OJ.ext;
  var $ = OJP.$;
  var send = OJP.send;
  var flash = OJP.flash;
  var state = OJP.state;

  var TIER_CLASSES = ["diff-gray", "diff-green", "diff-cyan", "diff-blue", "diff-purple", "diff-orange", "diff-red"];
  var clist = {
    entries: {},
    summary: null,
    userDirty: false,
    keyDirty: false
  };

  function normalizeEntries(raw) {
    return raw && raw.entries && typeof raw.entries === "object" && !Array.isArray(raw.entries) ? raw.entries : {};
  }

  function clistActive() {
    var s = clist.summary;
    return !!(s && s.enabled && s.username && s.hasApiKey);
  }

  function entryFor(key) {
    if (!key || !clistActive()) return null;
    var e = clist.entries[key];
    return e && e.status === "rated" && typeof e.rating === "number" && isFinite(e.rating) && e.rating > 0 ? e : null;
  }

  function removeTierClasses(el) {
    if (!el || !el.classList) return;
    for (var i = 0; i < TIER_CLASSES.length; i++) el.classList.remove(TIER_CLASSES[i]);
  }

  function decorateTitle(el, key) {
    if (!el) return;
    removeTierClasses(el);
    var e = entryFor(key);
    if (!e) return;
    var tier = OJ.difficultyTier(e.rating);
    if (tier) el.classList.add(tier);
  }

  function fillRatingSpan(span, key) {
    if (!span) return;
    removeTierClasses(span);
    var e = entryFor(key);
    if (!e) {
      span.textContent = "";
      span.hidden = true;
      return;
    }
    var tier = OJ.difficultyTier(e.rating);
    span.textContent = " · " + Math.round(e.rating);
    span.hidden = false;
    if (tier) span.classList.add(tier);
  }

  function decorateGrow(grow, key) {
    if (!grow) return;
    decorateTitle(grow.querySelector(".title"), key);
    fillRatingSpan(grow.querySelector("[data-clist-rating]"), key);
  }

  function decorateNow(key) {
    var title = $("nowTitle");
    decorateTitle(title, key);
    var sep = $("nowRatingSep");
    var num = $("nowRating");
    if (!num) return;
    removeTierClasses(num);
    var e = entryFor(key);
    if (!e) {
      if (sep) sep.hidden = true;
      num.hidden = true;
      num.textContent = "";
      return;
    }
    var tier = OJ.difficultyTier(e.rating);
    num.textContent = String(Math.round(e.rating));
    num.hidden = false;
    if (sep) sep.hidden = false;
    if (tier) num.classList.add(tier);
  }

  function refreshAll() {
    var cur = state.ui && state.ui.current;
    decorateNow(cur && cur.key);
    var rows = document.querySelectorAll("#activeList .item[data-key], #histList .item[data-key]");
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var key = row.dataset.key;
      decorateTitle(row.querySelector(".title"), key);
      fillRatingSpan(row.querySelector("[data-clist-rating]"), key);
    }
  }

  function formatTime(ts) {
    try { return new Date(Number(ts)).toLocaleString(OJ.i18n.locale() === "zh-CN" ? "zh-CN" : "en-US", { hour12: false }); }
    catch (e) { return ""; }
  }

  function errorText(code) {
    if (code === "network") return OJ.i18n.t("网络不可达");
    if (code === "http_401") return OJ.i18n.t("认证失败");
    if (code === "http_429") return OJ.i18n.t("请求过于频繁");
    if (code === "bad_response") return OJ.i18n.t("响应格式异常");
    if (code && code.indexOf("http_5") === 0) return OJ.i18n.t("服务端错误（{code}）").replace("{code}", code.slice(5));
    return OJ.i18n.t("未知错误");
  }

  function renderSettings() {
    var s = clist.summary;
    var enabledEl = $("clistEnabled");
    var userEl = $("clistUsername");
    var keyEl = $("clistApiKey");
    var statusEl = $("clistStatus");
    if (!s) return;
    if (enabledEl) enabledEl.checked = !!s.enabled;
    if (userEl && !clist.userDirty && document.activeElement !== userEl) userEl.value = s.username || "";
    if (keyEl) keyEl.placeholder = s.hasApiKey ? OJ.i18n.t("已保存，留空不变") : OJ.i18n.t("输入 API Key");
    if (!statusEl) return;
    var lines = [];
    var tone = "";
    if (!s.enabled) {
      lines.push(OJ.i18n.t("clist 未启用"));
    } else if (!s.username || !s.hasApiKey) {
      lines.push(OJ.i18n.t("clist 待填写用户名与 API Key"));
      tone = "warn";
    } else if (s.runtime.authFailed) {
      lines.push(OJ.i18n.t("clist 认证失败，请检查用户名和 API Key"));
      tone = "error";
    } else if (s.runtime.backoffUntil && s.runtime.backoffUntil > Date.now()) {
      lines.push(OJ.i18n.t("clist 限流暂停至 {time}").replace("{time}", formatTime(s.runtime.backoffUntil)));
      tone = "warn";
    } else {
      lines.push(OJ.i18n.t("clist 已就绪"));
      tone = "ok";
    }
    if (s.runtime.lastError && !(s.runtime.authFailed && s.runtime.lastError === "http_401")) {
      lines.push(OJ.i18n.t("clist 最近错误：{error}").replace("{error}", errorText(s.runtime.lastError)));
      if (tone === "ok") tone = "error";
    }
    lines.push(OJ.i18n.t("clist 缓存：已评分 {rated}，未收录 {unrated}")
      .replace("{rated}", s.cache ? s.cache.rated : 0)
      .replace("{unrated}", s.cache ? s.cache.unrated : 0));
    statusEl.textContent = lines.join("\n");
    if (tone) statusEl.setAttribute("data-tone", tone);
    else statusEl.removeAttribute("data-tone");
  }

  function loadSummary() {
    return send({ type: OJ.Msg.CLIST_GET }).then(function (res) {
      if (!res || !res.ok) return;
      clist.summary = res;
      renderSettings();
      refreshAll();
      ensureVisible();
    }).catch(function () { /* 忽略 */ });
  }

  function loadCache() {
    return ext.storage.local.get({ clistRatings: { version: 1, entries: {} } }).then(function (raw) {
      clist.entries = normalizeEntries(raw.clistRatings);
      refreshAll();
    }).catch(function () { /* 忽略 */ });
  }

  function visibleItems() {
    var items = [];
    var seen = {};
    function add(item) {
      if (!item || !item.key || !item.url || seen[item.key]) return;
      var e = clist.entries[item.key];
      if (e && e.status === "rated") return;
      if (e && e.status === "unrated" && Date.now() - Number(e.fetchedAt || 0) < 7 * 24 * 60 * 60 * 1000) return;
      seen[item.key] = true;
      items.push({ key: item.key, url: item.url });
    }
    add(state.ui && state.ui.current);
    var active = OJ.activeTimers(state.timers || {});
    for (var i = 0; i < active.length; i++) add(active[i]);
    var hist = (state.history || []).slice(0, 40);
    for (var j = 0; j < hist.length; j++) add(hist[j]);
    return items;
  }

  function ensureVisible() {
    var s = clist.summary;
    if (!s || !s.enabled || !s.username || !s.hasApiKey) return;
    if (s.runtime.authFailed || (s.runtime.backoffUntil && s.runtime.backoffUntil > Date.now())) return;
    var items = visibleItems();
    if (!items.length) return;
    send({ type: OJ.Msg.CLIST_ENSURE, items: items }).catch(function () { /* 忽略 */ });
  }

  function saveCredentials() {
    var userEl = $("clistUsername");
    var keyEl = $("clistApiKey");
    var username = userEl ? userEl.value : "";
    var apiKey = keyEl ? keyEl.value : "";
    send({ type: OJ.Msg.CLIST_SAVE, username: username, apiKey: apiKey }).then(function (res) {
      if (!res || !res.ok) {
        flash(OJ.i18n.t("保存失败"));
        return;
      }
      clist.summary = res;
      clist.userDirty = false;
      clist.keyDirty = false;
      if (keyEl) keyEl.value = "";
      renderSettings();
      refreshAll();
      ensureVisible();
    }).catch(function () { flash(OJ.i18n.t("保存失败")); });
  }

  function toggleEnabled() {
    var el = $("clistEnabled");
    if (!el) return;
    var next = !!el.checked;
    send({ type: OJ.Msg.CLIST_SAVE, enabled: next }).then(function (res) {
      if (!res || !res.ok) {
        el.checked = !next;
        flash(OJ.i18n.t("保存失败"));
        return;
      }
      clist.summary = res;
      renderSettings();
      refreshAll();
      if (next) ensureVisible();
    }).catch(function () {
      el.checked = !next;
      flash(OJ.i18n.t("保存失败"));
    });
  }

  function clearCredentials() {
    send({ type: OJ.Msg.CLIST_CLEAR_CREDENTIALS }).then(function (res) {
      if (!res || !res.ok) {
        flash(OJ.i18n.t("清除失败"));
        return;
      }
      clist.summary = res;
      clist.userDirty = false;
      clist.keyDirty = false;
      if ($("clistUsername")) $("clistUsername").value = "";
      if ($("clistApiKey")) $("clistApiKey").value = "";
      renderSettings();
      refreshAll();
    }).catch(function () { flash(OJ.i18n.t("清除失败")); });
  }

  function clearCache() {
    send({ type: OJ.Msg.CLIST_CLEAR_CACHE }).then(function (res) {
      if (!res || !res.ok) {
        flash(OJ.i18n.t("清除失败"));
        return;
      }
      clist.summary = res;
      clist.entries = {};
      renderSettings();
      refreshAll();
    }).catch(function () { flash(OJ.i18n.t("清除失败")); });
  }

  function onStateLoaded() {
    refreshAll();
    ensureVisible();
  }

  function init() {
    var enabledEl = $("clistEnabled");
    var userEl = $("clistUsername");
    var keyEl = $("clistApiKey");
    if (enabledEl) enabledEl.addEventListener("change", toggleEnabled);
    if (userEl) userEl.addEventListener("input", function () { clist.userDirty = true; });
    if (keyEl) keyEl.addEventListener("input", function () { clist.keyDirty = true; });
    if ($("clistSave")) $("clistSave").addEventListener("click", saveCredentials);
    if ($("clistClearCredentials")) $("clistClearCredentials").addEventListener("click", clearCredentials);
    if ($("clistClearCache")) $("clistClearCache").addEventListener("click", clearCache);

    Promise.all([
      ext.storage.onChanged.addListener(function (changes, area) {
        if (area !== "local") return;
        if (changes.clistRatings) {
          clist.entries = normalizeEntries(changes.clistRatings.newValue);
          refreshAll();
        }
        if (changes.clistConfig || changes.clistRuntime) loadSummary();
      }),
      loadCache(),
      loadSummary()
    ]).catch(function () { /* 忽略 */ });

    setInterval(ensureVisible, 10000);
  }

  OJP.clist = {
    decorateGrow: decorateGrow,
    decorateNow: decorateNow,
    onStateLoaded: onStateLoaded,
    refreshAll: refreshAll,
    ensureVisible: ensureVisible,
    init: init
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();