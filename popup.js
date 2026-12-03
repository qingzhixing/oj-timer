/* OJ Timer — popup：AE 终端式面板、设置、进行中计时器、AC 历史与导出。 */
(function () {
  "use strict";

  var ext = OJ.ext;
  var state = { timers: {}, history: [], settings: Object.assign({}, OJ.DEFAULT_SETTINGS) };
  var live = [];
  var pendingPatch = null;
  var saveTimer = null;
  var toastTimer = null;
  var autoOpened = false;
  var currentView = "timer";

  /* 按钮图标：pixelarticons（MIT，Gerrit Halfmann），24×24 像素网格原尺寸渲染。 */
  function pixelIcon(body) {
    return '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">' + body + '</svg>';
  }

  var ICON = {
    search: pixelIcon('<path d="M22 22h-2v-2h2v2Zm-2-2h-2v-2h2v2Zm-6-2H6v-2h8v2Zm4 0h-2v-2h2v2ZM6 16H4v-2h2v2Zm10 0h-2v-2h2v2ZM4 14H2V6h2v8Zm14 0h-2V6h2v8ZM6 6H4V4h2v2Zm10 0h-2V4h2v2Zm-2-2H6V2h8v2Z"/>'),
    pause: pixelIcon('<path d="M10 20H4V4h6v16Zm8-16v16h-6V4h6Zm-4 2v12h2V6h-2ZM6 18h2V6H6v12Z"/>'),
    play: pixelIcon('<path d="M15 11h-2V9h2zm0 4h-2v-2h2zm-2 2h-2v-2h2zm0-8h-2V7h2zm-2-2H9V5h2zM9 21H7V3h2zm6-8h2v-2h-2zm-6 4h2v2H9z"/>'),
    reset: pixelIcon('<path d="M16 4h2v6h-2zm-2-2h2v2h-2zm0 2h2v8h-2zM4 8H2v5h2z"/><path d="M4 6h16v2H4zm4 14H6v-6h2zm2 2H8v-2h2zm0-2H8v-8h2zm10-4h2v-5h-2z"/><path d="M20 18H4v-2h16z"/>'),
    check: pixelIcon('<path d="M10 18H8v-2h2v2Zm-2-2H6v-2h2v2Zm4-2v2h-2v-2h2Zm-6 0H4v-2h2v2Zm8 0h-2v-2h2v2Zm2-2h-2v-2h2v2Zm2-2h-2V8h2v2Zm2-2h-2V6h2v2Z"/>'),
    clock: pixelIcon('<path d="M6 2h12v2H6zM2 6h2v12H2zm18 0h2v12h-2zm-2-2h2v2h-2zM4 4h2v2H4zm2 18h12v-2H6zm12-2h2v-2h-2zM4 20h2v-2H4zm7-14h2v7h-2zm2 7h2v2h-2zm2 2h2v2h-2z"/>'),
    list: pixelIcon('<path d="M4 2h16v2H4zm2 5h2v2H6zm4 0h8v2h-8zm-4 4h2v2H6zm4 0h8v2h-8zm-4 4h2v2H6zm4 0h8v2h-8zm-6 5h16v2H4zM2 4h2v16H2zm18 0h2v16h-2z"/>'),
    gear: pixelIcon('<path d="M18 22H13V24H11V22H6V20H18V22ZM4 22H2V20H4V22ZM22 22H20V20H22V22ZM6 20H4V18H6V20ZM20 20H18V18H20V20ZM4 18H2V13H0V11H2V6H4V18ZM8 18H6V16H8V18ZM22 11H24V13H22V18H20V13H16V16H8V8H16V11H20V6H22V11ZM10 10V14H14V10H10ZM8 8H6V6H8V8ZM6 6H4V4H6V6ZM20 6H18V4H20V6ZM4 4H2V2H4V4ZM13 2H18V4H6V2H11V0H13V2ZM22 4H20V2H22V4Z"/>')
  };

  /* 应用图标与菜单图标共用一套 16×16 像素贴片，全部由行数据生成 SVG。
     扩展图标由 scripts/make-icons.py 用同一组行数据生成 PNG。 */
  var TILE = [
    "DDDDDDDDDDDDDDDD",
    "DHPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DPPPPPPPPPPPPPPD",
    "DSPPPPPPPPPPPPSD",
    "DDDDDDDDDDDDDDDD"
  ];
  var TILE_COLORS = { D: "#1c1129", P: "#6b3fa0", H: "#a875e0", S: "#3b2356", W: "#f6f1ff" };

  var GLYPH = {
    stopwatch: [
      "................",
      ".......##.......",
      ".......##.......",
      ".....######.....",
      "....########....",
      "...##......##...",
      "..##........##..",
      "..##...##...##..",
      "..##...####.##..",
      "..##........##..",
      "...##......##...",
      "....########....",
      ".....######.....",
      "................",
      "................",
      "................"
    ],
    list: [
      "................",
      "................",
      "...##..######...",
      "...##..######...",
      "................",
      "...##..######...",
      "...##..######...",
      "................",
      "...##..######...",
      "...##..######...",
      "................",
      "................",
      "................",
      "................",
      "................",
      "................"
    ],
    gear: [
      "................",
      ".......##.......",
      "......####......",
      "..##..####..##..",
      "..############..",
      "..##...##...##..",
      ".##....##....##.",
      ".##....##....##.",
      ".##....##....##.",
      "..##...##...##..",
      "..############..",
      "..##..####..##..",
      "......####......",
      ".......##.......",
      "................",
      "................"
    ]
  };

  var STATUS_ROWS = [
    "....#....",
    "...#M#...",
    "..#MLM#..",
    ".#MLLLM#.",
    "#MLLLLLM#",
    ".#MLLLM#.",
    "..#MLM#..",
    "...#M#...",
    "....#...."
  ];

  function pixelRows(rows, colors) {
    var body = "";
    for (var r = 0; r < rows.length; r++) {
      var c = 0;
      while (c < rows[r].length) {
        var ch = rows[r][c];
        if (ch === ".") { c++; continue; }
        var n = 1;
        while (c + n < rows[r].length && rows[r][c + n] === ch) n++;
        var fill = colors[ch];
        if (fill) {
          body += '<rect x="' + c + '" y="' + r + '" width="' + n + '" height="1" fill="' + fill + '"/>';
        }
        c += n;
      }
    }
    return body;
  }

  function tileIcon(name, size) {
    return '<svg viewBox="0 0 16 16" width="' + size + '" height="' + size +
      '" shape-rendering="crispEdges" aria-hidden="true">' +
      pixelRows(TILE, TILE_COLORS) +
      pixelRows(GLYPH[name], { "#": TILE_COLORS.W }) + "</svg>";
  }

  function statusIcon(size) {
    return '<svg viewBox="0 0 9 9" width="' + size + '" height="' + size +
      '" shape-rendering="crispEdges" aria-hidden="true">' +
      pixelRows(STATUS_ROWS, { "#": "#4a2c6b", M: "#8a5cc4", L: "#d9b8ff" }) + "</svg>";
  }



  /* 标题：AE 面板上的浅刻字（深色字面 + 1 像素白色投影）。 */
  function pixelTitle(el, text, scale) {
    if (!el) return;
    el.innerHTML = OJ.pixelSvg(text, scale || 3, {
      fill: "#3b3b47",
      shadow: true,
      shadowColor: "#ffffff"
    });
  }

  /* 计时数字：同一套点阵，按状态给字面颜色，白色投影保持刻入面板的观感。 */
  function pixelText(el, text, scale, color) {
    if (!el) return;
    el.innerHTML = OJ.pixelSvg(text, scale || 2, {
      fill: color || "#34343e",
      shadow: true,
      shadowColor: "#f4f4f8"
    });
  }

  function $(id) { return document.getElementById(id); }

  function setChannel(id, value) {
    var el = $(id);
    if (!el) return;
    el.textContent = value || "未配置";
    if (el.parentNode) el.parentNode.classList.toggle("on", !!value);
  }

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
        if (!s.cfHandle && !s.atcoderHandle && !s.luoguUid) showView("settings");
      }
    }).catch(function () { /* 忽略 */ });
  }

  function chip(platform) {
    var el = document.createElement("span");
    el.className = "slot";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = OJ.gemSvg(platform);
    return el;
  }

  function iconBtn(kind, label, handler) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ic";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.innerHTML = ICON[kind];
    b.addEventListener("click", function (event) {
      event.stopPropagation();
      handler(event);
    });
    return b;
  }

  function emptyBox(text) {
    var el = document.createElement("div");
    el.className = "empty";
    el.textContent = text;
    return el;
  }

  function durationColor(status) {
    if (status === "running") return "#2f5f3a";
    if (status === "paused") return "#8a5a1f";
    if (status === "ac") return "#5e3a8e";
    return "#34343e";
  }

  function activeRow(t) {
    var row = document.createElement("div");
    row.className = "item";
    row.dataset.status = t.status;
    if (t.url) {
      row.title = "打开题目";
      row.addEventListener("click", function () { ext.tabs.create({ url: t.url }); });
    }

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
    pixelText(dur, OJ.fmtDuration(OJ.elapsedMs(t)), 2, durationColor(t.status));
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
    row.appendChild(chip(t.platform));
    row.appendChild(grow);
    row.appendChild(dur);
    row.appendChild(ops);
    return row;
  }

  function histRow(h) {
    var row = document.createElement("div");
    row.className = "item";
    row.dataset.status = "ac";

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
    pixelText(dur, OJ.fmtDuration(h.durationMs), 2, durationColor("ac"));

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
    var timerView = $("viewTimer");
    if (timerView) {
      timerView.classList.toggle("live", timers.some(function (t) { return t.status === "running"; }));
    }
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
      if (t && t.status === "running") pixelText(row.el, OJ.fmtDuration(OJ.elapsedMs(t, now)), 2,
        durationColor(t.status));
    });
  }

  function showView(name) {
    var tabs = document.querySelectorAll(".tab[data-view]");
    var views = document.querySelectorAll(".view[data-view]");
    var found = false;
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute("data-view") === name;
      tabs[i].classList.toggle("active", on);
      tabs[i].setAttribute("aria-selected", on ? "true" : "false");
      tabs[i].tabIndex = on ? 0 : -1;
      if (on) found = true;
    }
    for (var j = 0; j < views.length; j++) {
      var active = views[j].getAttribute("data-view") === name;
      views[j].classList.toggle("active", active);
      if (active) views[j].removeAttribute("hidden");
      else views[j].setAttribute("hidden", "");
    }
    if (found) currentView = name;
  }

  function setupTabs() {
    var icons = { timer: "clock", history: "list", settings: "gear" };
    var tabs = document.querySelectorAll(".tab[data-view]");
    for (var i = 0; i < tabs.length; i++) {
      (function (tab) {
        var view = tab.getAttribute("data-view");
        tab.innerHTML = ICON[icons[view]] || "";
        tab.tabIndex = tab.classList.contains("active") ? 0 : -1;
        tab.addEventListener("click", function () { showView(view); });
        tab.addEventListener("keydown", function (event) {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          var next = event.key === "ArrowDown" ? (i + 1) % tabs.length : (i - 1 + tabs.length) % tabs.length;
          var target = tabs[next];
          target.focus();
          showView(target.getAttribute("data-view"));
        });
      })(tabs[i]);
    }
    showView(currentView);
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
    var logo = $("brandLogo");
    if (logo) logo.innerHTML = tileIcon("stopwatch", 24);
    var marks = document.querySelectorAll(".statusMark");
    for (var mi = 0; mi < marks.length; mi++) marks[mi].innerHTML = statusIcon(9);
    var gems = document.querySelectorAll("[data-gem]");
    for (var gi = 0; gi < gems.length; gi++) {
      gems[gi].innerHTML = OJ.gemSvg(gems[gi].getAttribute("data-gem"));
    }
    var labels = document.querySelectorAll(".chan b");
    for (var ci = 0; ci < labels.length; ci++) {
      labels[ci].innerHTML = OJ.pixelSvg(labels[ci].textContent, 1, { fill: "#3d3d49" });
    }
    setupTabs();
    bind();
    load();
    setInterval(tick, 500);
    ext.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local") return;
      if (changes.timers || changes.history || changes.settings) load();
    });
  });
})();
