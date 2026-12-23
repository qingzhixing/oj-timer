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
    inputError: ""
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

  function fillRatingSpan(span, key) {
    if (!span) return;
    removeTierClasses(span);
    var wrap = span.parentNode && span.parentNode.classList && span.parentNode.classList.contains("diffRatingWrap") ? span.parentNode : null;
    var e = entryFor(key);
    if (!e) {
      span.textContent = "";
      span.hidden = true;
      if (wrap) wrap.hidden = true;
      return;
    }
    var tier = OJ.difficultyTier(e.rating);
    span.textContent = String(Math.round(e.rating));
    span.hidden = false;
    if (wrap) wrap.hidden = false;
    if (tier) span.classList.add(tier);
  }

  function decorateGrow(grow, key) {
    if (!grow) return;
    fillRatingSpan(grow.querySelector("[data-clist-rating]"), key);
  }

  function decorateNow(key) {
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
    var rows = document.querySelectorAll("#activeList .item[data-key], #histList .item[data-key], #statsRecent .item[data-key]");
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var key = row.dataset.key;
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

  function renderStatus(statusEl, lines) {
    if (!statusEl) return;
    statusEl.textContent = "";
    statusEl.removeAttribute("data-tone");
    for (var i = 0; i < lines.length; i++) {
      var span = document.createElement("span");
      span.className = "statusLine";
      if (lines[i].tone) span.setAttribute("data-tone", lines[i].tone);
      span.textContent = lines[i].text;
      statusEl.appendChild(span);
    }
  }

  function renderSettings() {
    var s = clist.summary;
    var enabledEl = $("clistEnabled");
    var credEl = $("clistCredential");
    var saveEl = $("clistSave");
    var statusEl = $("clistStatus");
    if (!s) return;
    if (enabledEl) enabledEl.checked = !!s.enabled;
    if (credEl) {
      credEl.disabled = !!s.hasApiKey;
      if (s.hasApiKey) {
        credEl.value = "";
        credEl.placeholder = s.username
          ? OJ.i18n.t("已保存（{username}），清除凭据后可重新设置").replace("{username}", s.username)
          : OJ.i18n.t("已保存，清除凭据后可重新设置");
      } else {
        credEl.placeholder = OJ.i18n.t("粘贴 用户名:API Key");
      }
    }
    if (saveEl) saveEl.disabled = !!s.hasApiKey;
    var lines = [];
    if (clist.inputError) lines.push({ text: clist.inputError, tone: "error" });
    var runtime = s.runtime || {};
    if (!s.enabled) {
      lines.push({ text: OJ.i18n.t("clist 未启用") });
    } else if (!s.username || !s.hasApiKey) {
      lines.push({ text: OJ.i18n.t("clist 待填写凭据"), tone: "warn" });
    } else if (runtime.authFailed) {
      lines.push({ text: OJ.i18n.t("clist 认证失败，请清除凭据后重新粘贴完整凭据（用户名:API Key）"), tone: "error" });
    } else if (runtime.backoffUntil && runtime.backoffUntil > Date.now()) {
      lines.push({ text: OJ.i18n.t("clist 限流暂停至 {time}").replace("{time}", formatTime(runtime.backoffUntil)), tone: "warn" });
    } else {
      lines.push({ text: OJ.i18n.t("clist 已就绪"), tone: "ok" });
    }
    if (runtime.lastError && !(runtime.authFailed && runtime.lastError === "http_401")) {
      lines.push({ text: OJ.i18n.t("clist 最近错误：{error}").replace("{error}", errorText(runtime.lastError)), tone: "error" });
    }
    lines.push({ text: OJ.i18n.t("clist 缓存：已评分 {rated}，未收录 {unrated}")
      .replace("{rated}", s.cache ? s.cache.rated : 0)
      .replace("{unrated}", s.cache ? s.cache.unrated : 0) });
    renderStatus(statusEl, lines);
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
    if (clist.summary && clist.summary.hasApiKey) return;
    var credEl = $("clistCredential");
    var s = clist.summary || {};
    var parsed = OJ.parseClistCredential(credEl ? credEl.value : "", s.username || "");
    if (!parsed.ok) {
      clist.inputError = parsed.error === "need_username"
        ? OJ.i18n.t("无法识别用户名，请粘贴「用户名:API Key」或整段 ApiKey 凭据")
        : OJ.i18n.t("凭据缺少 API Key，请按「用户名:API Key」粘贴");
      renderSettings();
      flash(clist.inputError);
      return;
    }
    if (parsed.empty && !s.username && !s.hasApiKey) {
      clist.inputError = OJ.i18n.t("请先粘贴 clist 凭据");
      renderSettings();
      flash(clist.inputError);
      return;
    }
    var username = parsed.empty ? (s.username || "") : parsed.username;
    send({ type: OJ.Msg.CLIST_SAVE, username: username, apiKey: parsed.empty ? "" : parsed.apiKey }).then(function (res) {
      if (!res || !res.ok) {
        flash(OJ.i18n.t("保存失败"));
        return;
      }
      clist.summary = res;
      clist.inputError = "";
      if (credEl) credEl.value = "";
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
      clist.inputError = "";
      var credEl = $("clistCredential");
      if (credEl) {
        credEl.value = "";
        if (typeof credEl.focus === "function") credEl.focus();
      }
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
    var credEl = $("clistCredential");
    if (enabledEl) enabledEl.addEventListener("change", toggleEnabled);
    if (credEl) {
      credEl.addEventListener("input", function () {
        if (!clist.inputError) return;
        clist.inputError = "";
        renderSettings();
      });
      credEl.addEventListener("keydown", function (e) {
        if (e.key !== "Enter") return;
        e.preventDefault();
        saveCredentials();
      });
    }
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

  function ratingFor(key) {
    var item = clist.entries && clist.entries[key];
    if (!item || item.status !== "rated" || typeof item.rating !== "number") return null;
    return item.rating;
  }

  function reloadCache() {
    return loadCache();
  }

  OJP.clist = {
    decorateGrow: decorateGrow,
    decorateNow: decorateNow,
    onStateLoaded: onStateLoaded,
    refreshAll: refreshAll,
    ensureVisible: ensureVisible,
    ratingFor: ratingFor,
    reloadCache: reloadCache,
    init: init
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();