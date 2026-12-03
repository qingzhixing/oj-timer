/* OJ Timer — popup：设置、进行中计时器、AC 历史与导出。 */
(function () {
  "use strict";

  var ext = OJ.ext;
  var state = { timers: {}, history: [], settings: Object.assign({}, OJ.DEFAULT_SETTINGS) };
  var live = [];
  var pendingPatch = null;
  var saveTimer = null;
  var toastTimer = null;
  var autoOpened = false;

  var ICON = {
    pause: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><rect x="2" y="2" width="3" height="8" rx="1" fill="currentColor"/><rect x="7" y="2" width="3" height="8" rx="1" fill="currentColor"/></svg>',
    play: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M3 1.6l7 4.4-7 4.4z" fill="currentColor"/></svg>',
    reset: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M10 6a4 4 0 1 1-1.3-2.9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M10.2 1.6v2.6H7.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    check: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M2 6.4l2.6 2.6L10 3.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    open: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M5 2.5H2.5v7h7V7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M6.8 2.2h3v3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.7 2.3L5.9 6.1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    search: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><circle cx="5.2" cy="5.2" r="3.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M7.7 7.7l2.3 2.3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>'
  };

  /* 5x7 点阵字模：只渲染拉丁标题，中文仍走系统字体 */
  var PIXEL = {
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
    O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
    T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    M: ["10001", "11011", "10101", "10001", "10001", "10001", "10001"],
    E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"]
  };

  function pixelTitle(el, text, scale) {
    if (!el) return;
    scale = scale || 2;
    var w = (text.length * 6 - 1) * scale;
    var h = 7 * scale;
    var rects = "";
    for (var i = 0; i < text.length; i++) {
      var rows = PIXEL[text[i]] || PIXEL[" "];
      for (var y = 0; y < 7; y++) {
        for (var x = 0; x < 5; x++) {
          if (rows[y].charAt(x) !== "1") continue;
          rects += '<rect x="' + ((i * 6 + x) * scale) + '" y="' + (y * scale) +
            '" width="' + scale + '" height="' + scale + '"/>';
        }
      }
    }
    el.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + (h + scale) + '" width="' + w +
      '" height="' + (h + scale) + '" role="img" aria-label="' + text + '">' +
      '<g fill="rgba(0,0,0,.55)" transform="translate(' + scale + ',' + scale + ')">' + rects + "</g>" +
      '<g fill="currentColor">' + rects + "</g></svg>";
  }

  function setChannel(id, value) {
    var el = $(id);
    if (!el) return;
    el.textContent = value || "未配置";
    if (el.parentNode) el.parentNode.classList.toggle("on", !!value);
  }

  function $(id) { return document.getElementById(id); }

  function send(msg) {
    try {
      var p = ext.runtime.sendMessage(msg);
      if (p && typeof p.then === "function") return p.catch(function () { return null; });
      return Promise.resolve(p || null);
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  function load() {
    return ext.storage.local.get({ timers: {}, history: [], settings: {} }).then(function (d) {
      state.timers = d.timers || {};
      state.history = d.history || [];
      state.settings = Object.assign({}, OJ.DEFAULT_SETTINGS, d.settings || {});
      render();
      if (!autoOpened) {
        autoOpened = true;
        var s = state.settings;
        if (!s.cfHandle && !s.atcoderHandle && !s.luoguUid) $("settingsCard").open = true;
      }
    }).catch(function () { /* 忽略 */ });
  }

  function chip(platform) {
    var el = document.createElement("span");
    el.className = "chip";
    el.dataset.platform = platform;
    el.textContent = (OJ.PLATFORMS[platform] || {}).short || "?";
    return el;
  }

  function iconBtn(kind, label, handler) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ic";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.innerHTML = ICON[kind];
    b.addEventListener("click", handler);
    return b;
  }

  function emptyBox(text) {
    var el = document.createElement("div");
    el.className = "empty";
    el.textContent = text;
    return el;
  }

  function activeRow(t) {
    var row = document.createElement("div");
    row.className = "item";

    var grow = document.createElement("div");
    grow.className = "grow";
    var title = document.createElement("div");
    title.className = "title";
    title.textContent = t.title || t.pid;
    title.title = t.pid + (t.title ? " · " + t.title : "");
    var sub = document.createElement("div");
    sub.className = "sub";
    var label = t.status === "running" ? "计时中" : (t.pausedBy === "auto" ? "自动暂停" : "已暂停");
    var note = t.lastError ? " · 检测异常" : "";
    sub.textContent = t.pid + " · " + label + note;
    if (t.lastError) {
      sub.textContent += "：" + t.lastError;
      sub.title = t.lastError;
    }
    grow.appendChild(title);
    grow.appendChild(sub);

    var dur = document.createElement("div");
    dur.className = "dur";
    dur.textContent = OJ.fmtDuration(OJ.elapsedMs(t));
    live.push({ key: t.key, el: dur });

    var ops = document.createElement("div");
    ops.className = "ops";
    ops.appendChild(iconBtn("search", "立即检测一次", function () {
      send({ type: "poll", key: t.key, force: true }).then(function (r) {
        var msg;
        if (!r) msg = "后台无响应";
        else if (r.state === "ac") msg = "检测到 AC，已结束计时";
        else if (r.ok === false) msg = "检测出错：" + (r.error || "未知");
        else if (r.state === "unconfigured") msg = r.message || "该平台未配置账号";
        else if (r.state === "idle") msg = "计时器已停止";
        else if (r.state === "pending") msg = "尚未发现 AC";
        else msg = "结果：" + r.state;
        flash(msg);
        load();
      });
    }));
    ops.appendChild(iconBtn(t.status === "running" ? "pause" : "play",
      t.status === "running" ? "暂停" : "继续", function () {
        send({ type: "action", key: t.key, action: t.status === "running" ? "pause" : "resume" });
      }));
    ops.appendChild(iconBtn("reset", "重置计时", function () {
      send({ type: "action", key: t.key, action: "reset" });
    }));
    ops.appendChild(iconBtn("check", "手动标记 AC", function () {
      send({ type: "action", key: t.key, action: "markac" });
    }));
    ops.appendChild(iconBtn("open", "打开题目", function () {
      if (t.url) ext.tabs.create({ url: t.url });
    }));

    row.appendChild(chip(t.platform));
    row.appendChild(grow);
    row.appendChild(dur);
    row.appendChild(ops);
    return row;
  }

  function histRow(h) {
    var row = document.createElement("div");
    row.className = "item";
    row.style.cursor = "pointer";

    var grow = document.createElement("div");
    grow.className = "grow";
    var title = document.createElement("div");
    title.className = "title";
    title.textContent = h.title || h.pid;
    var sub = document.createElement("div");
    sub.className = "sub";
    var platform = (OJ.PLATFORMS[h.platform] || {}).name || h.platform;
    sub.textContent = platform + " · " + h.pid + " · " + OJ.fmtRel(h.acAt) + (h.manual ? " · 手动标记" : "");
    grow.appendChild(title);
    grow.appendChild(sub);

    var dur = document.createElement("div");
    dur.className = "dur";
    dur.textContent = OJ.fmtDuration(h.durationMs);

    row.appendChild(chip(h.platform));
    row.appendChild(grow);
    row.appendChild(dur);
    if (h.url) {
      row.addEventListener("click", function () { ext.tabs.create({ url: h.url }); });
    }
    return row;
  }

  function renderActive() {
    var list = $("activeList");
    list.textContent = "";
    live = [];
    var timers = Object.keys(state.timers).map(function (k) { return state.timers[k]; })
      .filter(function (t) { return t && (t.status === "running" || t.status === "paused"); })
      .sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    $("activeHint").textContent = timers.length ? timers.length + " 个" : "";
    if (!timers.length) {
      list.appendChild(emptyBox("打开任意题目页即可自动计时"));
      return;
    }
    timers.forEach(function (t) { list.appendChild(activeRow(t)); });
  }

  function renderHistory() {
    var list = $("histList");
    list.textContent = "";
    var hist = state.history.slice(0, 40);
    $("histHint").textContent = state.history.length ? state.history.length + " 条" : "";
    if (!hist.length) {
      list.appendChild(emptyBox("还没有记录，先去 AC 一题吧"));
      return;
    }
    hist.forEach(function (h) { list.appendChild(histRow(h)); });
  }

  function renderSettings() {
    ["cfHandle", "atcoderHandle", "luoguUid"].forEach(function (k) {
      var el = $(k);
      if (el && document.activeElement !== el) el.value = state.settings[k] || "";
    });
    $("autoStart").checked = state.settings.autoStart !== false;
    $("notify").checked = state.settings.notify !== false;
    $("autoPause").value = String(Number(state.settings.autoPauseMinutes) || 0);
    setChannel("chanCf", state.settings.cfHandle);
    setChannel("chanAt", state.settings.atcoderHandle);
    setChannel("chanLg", state.settings.luoguUid);
  }

  function render() {
    renderActive();
    renderHistory();
    renderSettings();
    try {
      $("ver").textContent = "v" + ext.runtime.getManifest().version;
    } catch (e) { /* 忽略 */ }
  }

  function tick() {
    if (!live.length) return;
    var now = Date.now();
    live.forEach(function (row) {
      var t = state.timers[row.key];
      if (t && t.status === "running") row.el.textContent = OJ.fmtDuration(OJ.elapsedMs(t, now));
    });
  }

  function flash(text) {
    var el = $("toast");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }

  function saveSettings(patch) {
    return ext.storage.local.get({ settings: {} }).then(function (d) {
      var next = Object.assign({}, OJ.DEFAULT_SETTINGS, d.settings || {}, patch);
      return ext.storage.local.set({ settings: next });
    }).then(function () {
      flash("已保存");
    }).catch(function () { /* 忽略 */ });
  }

  function queueSave(key, value) {
    if (!pendingPatch) pendingPatch = {};
    pendingPatch[key] = value;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 500);
  }

  function flushSave() {
    clearTimeout(saveTimer);
    var patch = pendingPatch;
    pendingPatch = null;
    if (!patch) return;
    saveSettings(patch);
  }

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function stamp() {
    var d = new Date();
    function p(n) { return n < 10 ? "0" + n : String(n); }
    return String(d.getFullYear()) + p(d.getMonth() + 1) + p(d.getDate());
  }

  function exportJson() {
    var payload = {
      exportedAt: OJ.isoTime(Date.now()),
      app: "OJ Timer",
      version: (function () { try { return ext.runtime.getManifest().version; } catch (e) { return "1.0.0"; } })(),
      count: state.history.length,
      history: state.history
    };
    download("oj-timer-" + stamp() + ".json", JSON.stringify(payload, null, 2), "application/json");
    flash("已导出 JSON");
  }

  function exportCsv() {
    var rows = [["platform", "problem", "title", "duration_seconds", "accepted_at", "manual"]];
    state.history.forEach(function (h) {
      rows.push([
        h.platform,
        h.pid,
        h.title || "",
        Math.round((h.durationMs || 0) / 1000),
        OJ.isoTime(h.acAt),
        h.manual ? "1" : "0"
      ]);
    });
    var text = "\ufeff" + rows.map(function (r) { return r.map(OJ.csvEscape).join(","); }).join("\r\n");
    download("oj-timer-" + stamp() + ".csv", text, "text/csv;charset=utf-8");
    flash("已导出 CSV");
  }

  function bind() {
    ["cfHandle", "atcoderHandle", "luoguUid"].forEach(function (k) {
      var el = $(k);
      el.addEventListener("input", function () { queueSave(k, el.value.trim()); });
      el.addEventListener("blur", flushSave);
    });
    $("autoStart").addEventListener("change", function () { saveSettings({ autoStart: this.checked }); });
    $("notify").addEventListener("change", function () { saveSettings({ notify: this.checked }); });
    $("autoPause").addEventListener("change", function () { saveSettings({ autoPauseMinutes: Number(this.value) || 0 }); });
    $("exportJson").addEventListener("click", exportJson);
    $("exportCsv").addEventListener("click", exportCsv);
    $("clearHist").addEventListener("click", function () {
      if (!state.history.length) { flash("暂无记录"); return; }
      if (!window.confirm("确定清空 " + state.history.length + " 条 AC 记录？此操作不可撤销。")) return;
      ext.storage.local.set({ history: [] }).then(function () { flash("已清空"); });
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    pixelTitle($("brandTitle"), "OJ TIMER", 2);
    bind();
    load();
    setInterval(tick, 500);
    ext.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local") return;
      if (changes.timers || changes.history || changes.settings) load();
    });
  });
})();
