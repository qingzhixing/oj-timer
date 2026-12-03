/* OJ Timer — popup：AE 终端式面板、当前题目、分平台页、设置、AC 历史与导出。 */
(function () {
  "use strict";

  var ext = OJ.ext;
  var state = {
    timers: {},
    history: [],
    settings: OJ.mergeSettings(),
    ui: {}
  };
  var live = [];
  var pendingPatch = null;
  var saveTimer = null;
  var toastTimer = null;
  var currentView = "now";
  var confirmKind = null;
  var clearReturnFocus = null;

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
    trash: pixelIcon('<path d="M18 22H6V20H18V22ZM9 6H15V4H17V6H22V8H20V20H18V8H6V20H4V8H2V6H7V4H9V6ZM15 4H9V2H15V4Z"/>'),
    clock: pixelIcon('<path d="M6 2h12v2H6zM2 6h2v12H2zm18 0h2v12h-2zm-2-2h2v2h-2zM4 4h2v2H4zm2 18h12v-2H6zm12-2h2v-2h-2zM4 20h2v-2H4zm7-14h2v7h-2zm2 7h2v2h-2zm2 2h2v2h-2z"/>'),
    list: pixelIcon('<path d="M4 2h16v2H4zm2 5h2v2H6zm4 0h8v2h-8zm-4 4h2v2H6zm4 0h8v2h-8zm-4 4h2v2H6zm4 0h8v2h-8zm-6 5h16v2H4zM2 4h2v16H2zm18 0h2v16h-2z"/>'),
    gear: pixelIcon('<path d="M18 22H13V24H11V22H6V20H18V22ZM4 22H2V20H4V22ZM22 22H20V20H22V22ZM6 20H4V18H6V20ZM20 20H18V18H20V20ZM4 18H2V13H0V11H2V6H4V18ZM8 18H6V16H8V18ZM22 11H24V13H22V18H20V13H16V16H8V8H16V11H20V6H22V11ZM10 10V14H14V10H10ZM8 8H6V6H8V8ZM6 6H4V4H6V6ZM20 6H18V4H20V6ZM4 4H2V2H4V4ZM13 2H18V4H6V2H11V0H13V2ZM22 4H20V2H22V4Z"/>')
  };

  /* 应用图标与菜单图标共用一套 16×16 像素贴片，全部由行数据生成 SVG。
     扩展图标由 scripts/make-icons.py 用同一组行数据生成 PNG。 */
  var TILE = [
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP"
  ];
  var TILE_COLORS = { P: "#6b3fa0", W: "#f6f1ff" };

  var GLYPH = {
    hourglass: [
      "................",
      "...##########...",
      "...##########...",
      "....#......#....",
      "....#.####.#....",
      ".....#.##.#.....",
      "......####......",
      ".......##.......",
      ".......##.......",
      "......####......",
      ".....#.##.#.....",
      "....#.####.#....",
      "....#......#....",
      "...##########...",
      "...##########...",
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
      "......####......",
      ".....#....#.....",
      "....#.#..#.#....",
      "....#......#....",
      "..#..#....#..#..",
      "..#...####...#..",
      "..#...#..#...#..",
      "..#...#..#...#..",
      "..#...####...#..",
      "..#..#....#..#..",
      "....#......#....",
      "....#.#..#.#....",
      ".....#....#.....",
      "......####......",
      "................"
    ]
  };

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

  /* 计时文字统一用界面无衬线字体，不再使用点阵字形。 */
  function setTime(el, text, color) {
    if (!el) return;
    el.textContent = text;
    if (color) el.style.color = color;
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

  function load(syncActive) {
    var start = syncActive === true ? send({ type: "syncActive" }) : Promise.resolve(null);
    return start.then(function () {
      return ext.storage.local.get({ timers: {}, history: [], settings: {}, ui: {} });
    }).then(function (d) {
      state.timers = d.timers || {};
      state.history = d.history || [];
      state.settings = OJ.mergeSettings(d.settings || {});
      state.ui = d.ui || {};
      render();
    }).catch(function () { /* 忽略 */ });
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
    return status === "ac" ? "#f0e6ff" : "#fcfcfc";
  }

  function statusLabel(t) {
    if (!t) return "未开始";
    if (t.status === "running") return "计时中";
    if (t.status === "paused") {
      if (t.pausedBy === "auto") return "自动暂停";
      if (t.pausedBy === "tab") return "页面已关闭，已暂停";
      return "已暂停";
    }
    if (t.status === "ac") return "已完成";
    return "未开始";
  }

  function textBtn(label, title, handler, danger) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn" + (danger ? " danger" : "");
    b.textContent = label;
    b.title = title;
    b.addEventListener("click", function (event) {
      event.stopPropagation();
      handler(event);
    });
    return b;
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
    var note = t.lastError ? " · 检测异常" : "";
    sub.textContent = t.pid + " · " + statusLabel(t).replace("，已暂停", "") + note;
    if (t.lastError) {
      sub.textContent += "：" + t.lastError;
      sub.title = t.lastError;
    }
    grow.appendChild(title);
    grow.appendChild(sub);

    var idle = t.status === "idle";
    var dur = document.createElement("div");
    dur.className = "dur";
    setTime(dur, idle ? "--:--" : OJ.fmtDuration(OJ.elapsedMs(t)), durationColor(t.status));
    if (!idle) live.push({ key: t.key, el: dur });

    var ops = document.createElement("div");
    ops.className = "ops";
    if (idle) {
      /* 重置/重做后保留未开始状态：显示 --:--，由用户手动开始。 */
      ops.appendChild(textBtn("开始", "开始计时", function () {
        send({
          type: "start",
          problem: {
            key: t.key, platform: t.platform, pid: t.pid,
            contestId: t.contestId, index: t.index, title: t.title, url: t.url
          }
        }).then(load);
      }));
      ops.appendChild(textBtn("清空", "取消本次计时", function () {
        send({ type: "action", key: t.key, action: "remove" }).then(function (r) {
          flash(r && r.ok ? "已删除计时" : "删除失败");
          load();
        });
      }, true));
      row.appendChild(grow);
      row.appendChild(dur);
      row.appendChild(ops);
      return row;
    }
    ops.appendChild(textBtn(t.status === "running" ? "暂停" : "继续",
      t.status === "running" ? "暂停计时" : "继续计时", function () {
        send({ type: "action", key: t.key, action: t.status === "running" ? "pause" : "resume" });
      }));
    ops.appendChild(textBtn("检测", "立即检测一次", function () {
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
    ops.appendChild(textBtn("完成", "手动标记为 AC", function () {
      send({ type: "action", key: t.key, action: "markac" });
    }));
    ops.appendChild(textBtn("重置", "重置计时", function () {
      send({ type: "action", key: t.key, action: "reset" }).then(load);
    }));
    ops.appendChild(textBtn("清空", "取消本次计时", function () {
      send({ type: "action", key: t.key, action: "remove" }).then(function (r) {
        flash(r && r.ok ? "已删除计时" : "删除失败");
        load();
      });
    }, true));
    row.appendChild(grow);
    row.appendChild(dur);
    row.appendChild(ops);
    return row;
  }

  function histRow(h) {
    var row = document.createElement("div");
    row.className = "item hist";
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
    setTime(dur, OJ.fmtDuration(h.durationMs), durationColor("ac"));

    row.appendChild(grow);
    row.appendChild(dur);

    var ops = document.createElement("div");
    ops.className = "ops";
    ops.appendChild(iconBtn("trash", "删除这条记录", function () {
      send({ type: "removeHistory", key: h.key, acAt: h.acAt }).then(function (r) {
        flash(r && r.ok ? "已删除记录" : "删除失败");
        load();
      });
    }));
    row.appendChild(ops);

    if (h.url) {
      row.addEventListener("click", function () { ext.tabs.create({ url: h.url }); });
    }
    return row;
  }

  function renderNow() {
    var cur = state.ui && state.ui.current;
    var empty = $("nowEmpty");
    var card = $("nowCard");
    if (!empty || !card) return;
    empty.hidden = !!cur;
    card.hidden = !cur;
    if (!cur) return;

    var platform = OJ.PLATFORMS[cur.platform] || { name: cur.platform, short: "?" };
    var t = state.timers[cur.key] || null;
    $("nowPlatform").textContent = platform.name;
    $("nowPid").textContent = cur.pid || "";
    $("nowTitle").textContent = cur.title || cur.pid || "";
    $("nowState").textContent = statusLabel(t);
    $("nowState").dataset.status = t ? t.status : "idle";

    var status = t ? t.status : "idle";
    var nowEl = $("nowClock");
    setTime(nowEl, t && status !== "idle" ? OJ.fmtDuration(OJ.elapsedMs(t)) : "--:--", durationColor(status));
    if (t && t.status === "running") live.push({ key: t.key, el: nowEl });

    var toggle = $("nowToggle");
    toggle.hidden = status === "ac";
    if (status === "running") toggle.textContent = "暂停";
    else if (status === "paused") toggle.textContent = "继续";
    else toggle.textContent = "开始";

    var active = status === "running" || status === "paused";
    $("nowCheck").hidden = !active;
    $("nowReset").hidden = !t || status === "idle";
    $("nowReset").textContent = status === "ac" ? "重做" : "重置";
    $("nowMark").hidden = !active;
    /* 完成态只保留“重做”；清空记录请到记录页操作。 */
    $("nowClear").hidden = !active;
    if (confirmKind && (!t || status === "ac" || status === "idle")) closeConfirm();
  }

  function renderPlatform(p) {
    var active = Object.keys(state.timers).map(function (k) { return state.timers[k]; })
      .filter(function (t) { return t && t.platform === p && (t.status === "running" || t.status === "paused" || t.status === "idle"); })
      .sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var hist = state.history.filter(function (h) { return h.platform === p; }).slice(0, 20);

    var list = $("ojActive-" + p);
    list.textContent = "";
    $("ojActiveHint-" + p).textContent = active.length ? active.length + " 个" : "";
    if (!active.length) list.appendChild(emptyBox("这个平台还没有进行中的题目"));
    else active.forEach(function (t) { list.appendChild(activeRow(t)); });

    var hlist = $("ojHist-" + p);
    hlist.textContent = "";
    var total = state.history.filter(function (h) { return h.platform === p; }).length;
    $("ojHistHint-" + p).textContent = total ? total + " 条" : "";
    if (!hist.length) hlist.appendChild(emptyBox("还没有 AC 记录"));
    else hist.forEach(function (h) { hlist.appendChild(histRow(h)); });
  }

  function renderPlatforms() {
    Object.keys(OJ.PLATFORMS).forEach(renderPlatform);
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
    var s = state.settings;
    $("notify").checked = s.notify !== false;
    $("autoPause").value = String(Number(s.autoPauseMinutes) || 0);
    Object.keys(OJ.PLATFORMS).forEach(function (p) {
      var auto = $("auto-" + p);
      if (auto) auto.checked = s.autoStartByPlatform[p] !== false;
      var input = $("handle-" + p);
      if (input && document.activeElement !== input) {
        input.value = s[handleKey(p)] || "";
      }
    });
  }

  function render() {
    renderNow();
    renderPlatforms();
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
      if (t && t.status === "running") {
        setTime(row.el, OJ.fmtDuration(OJ.elapsedMs(t, now)), durationColor(t.status));
      }
    });
  }

  function visibleTabs() {
    var tabs = document.querySelectorAll(".tab[data-view]");
    var out = [];
    for (var i = 0; i < tabs.length; i++) if (!tabs[i].hidden) out.push(tabs[i]);
    return out;
  }

  /* 顶部六项标签条：主标签与 OJ 账号同组，OJ 账号只在这里切换。 */
  function markChannels() {
    var channels = document.querySelectorAll(".chan[data-platform]");
    for (var i = 0; i < channels.length; i++) {
      var p = channels[i].getAttribute("data-platform");
      var on = currentView === p;
      channels[i].classList.toggle("active", on);
      channels[i].setAttribute("aria-selected", on ? "true" : "false");
      if (on) channels[i].setAttribute("aria-current", "page");
      else channels[i].removeAttribute("aria-current");
    }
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
    if (found || OJ.PLATFORMS[name]) {
      currentView = name;
      var activeView = document.querySelector('.view[data-view="' + name + '"]');
      if (activeView) activeView.scrollTop = 0;
    }
    markChannels();
  }

  function setupTabs() {
    var tabs = document.querySelectorAll(".tab[data-view]");
    for (var i = 0; i < tabs.length; i++) {
      (function (tab) {
        var view = tab.getAttribute("data-view");
        if (OJ.PLATFORMS[view]) tab.innerHTML = OJ.gemSvg(view);
        else tab.innerHTML = OJ.navChipSvg(view);
        var tabLabel = document.createElement("span");
        tabLabel.className = "tabLabel";
        tabLabel.textContent = tab.getAttribute("data-label") || "";
        tab.appendChild(tabLabel);
        tab.tabIndex = tab.classList.contains("active") ? 0 : -1;
        tab.addEventListener("click", function () { showView(view); });
        tab.addEventListener("keydown", function (event) {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          var list = visibleTabs();
          var at = list.indexOf(tab);
          if (at < 0) return;
          var next = event.key === "ArrowRight" ? (at + 1) % list.length : (at - 1 + list.length) % list.length;
          var target = list[next];
          target.focus();
          showView(target.getAttribute("data-view"));
        });
      })(tabs[i]);
    }
    showView(currentView);
  }

  function handleKey(p) {
    if (p === "codeforces") return "cfHandle";
    if (p === "atcoder") return "atcoderHandle";
    return "luoguUid";
  }

  function handlePlaceholder(p) {
    if (p === "codeforces") return "例如 tourist";
    if (p === "atcoder") return "例如 chokudai";
    return "数字 UID，如 123456";
  }

  function buildPlatformViews() {
    var terminal = $("terminal");
    var anchor = $("viewHistory");
    Object.keys(OJ.PLATFORMS).forEach(function (p) {
      var meta = OJ.PLATFORMS[p];
      var sec = document.createElement("section");
      sec.className = "view";
      sec.id = "view-" + p;
      sec.dataset.view = p;
      sec.setAttribute("role", "tabpanel");
      sec.hidden = true;
      sec.setAttribute("aria-label", meta.name);
      sec.innerHTML =
        '<div class="ojAccount">' +
          '<label class="ojHandle"><span>用户名</span>' +
            '<input id="handle-' + p + '" data-handle="' + p + '" type="text" autocomplete="off" spellcheck="false" placeholder="' + handlePlaceholder(p) + '">' +
          '</label>' +
        '</div>' +
        '<div class="ojPrefs">' +
          '<label class="switch"><input type="checkbox" id="auto-' + p + '" data-auto="' + p + '">' +
            '<span>进入题目页时自动开始计时</span>' +
          '</label>' +
        '</div>' +
        '<div class="sectionHead"><h3>正在解题</h3><span class="hint" id="ojActiveHint-' + p + '"></span></div>' +
        '<div class="list" id="ojActive-' + p + '"></div>' +
        '<div class="sectionHead"><h3>最近 AC</h3><span class="hint" id="ojHistHint-' + p + '"></span></div>' +
        '<div class="list history" id="ojHist-' + p + '"></div>';
      terminal.insertBefore(sec, anchor);
      var gem = sec.querySelector("[data-gem]");
      if (gem) gem.innerHTML = OJ.gemSvg(p);
    });
  }

  function flash(text) {
    var el = $("toast");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }

  function closeConfirm() {
    confirmKind = null;
    var box = $("nowConfirm");
    if (box) box.hidden = true;
  }

  function closeClearConfirm() {
    var box = $("clearConfirm");
    if (!box) return;
    box.hidden = true;
    if (clearReturnFocus && document.contains(clearReturnFocus)) clearReturnFocus.focus();
    clearReturnFocus = null;
  }

  function openClearConfirm() {
    var box = $("clearConfirm");
    if (!box) return;
    $("clearConfirmText").textContent = "将删除 " + state.history.length + " 条 AC 记录，此操作不可撤销。";
    clearReturnFocus = document.activeElement;
    box.hidden = false;
    $("clearConfirmNo").focus();
  }

  function saveSettings(patch) {
    return ext.storage.local.get({ settings: {} }).then(function (d) {
      var next = OJ.mergeSettings(Object.assign({}, d.settings || {}, patch));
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

  function bindNow() {
    $("nowToggle").addEventListener("click", function () {
      var cur = state.ui && state.ui.current;
      if (!cur) return;
      var t = state.timers[cur.key];
      if (!t || t.status === "idle") {
        send({ type: "start", problem: cur }).then(load);
      } else if (t.status === "running") {
        send({ type: "action", key: cur.key, action: "pause" }).then(load);
      } else if (t.status === "paused") {
        send({ type: "action", key: cur.key, action: "resume" }).then(load);
      }
    });

    $("nowCheck").addEventListener("click", function () {
      var cur = state.ui && state.ui.current;
      var t = cur && state.timers[cur.key];
      if (!t) return;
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
    });

    function askConfirm(kind) {
      var cur = state.ui && state.ui.current;
      var t = cur && state.timers[cur.key];
      if (!t) return;
      confirmKind = kind;
      $("nowConfirmText").textContent = kind === "remove"
        ? "取消本次计时？这条计时会被删除"
        : kind === "markac"
          ? "手动标记为 AC？将结束计时并写入记录"
          : "重置计时？当前进度将清零";
      $("nowConfirm").hidden = false;
      $("nowConfirmYes").focus();
    }

    $("nowReset").addEventListener("click", function () {
      var cur = state.ui && state.ui.current;
      var t = cur && state.timers[cur.key];
      /* 完成后的“重做”直接回到未开始，由用户手动开始，不再多一次确认。 */
      if (t && t.status === "ac") {
        send({ type: "action", key: cur.key, action: "reset" }).then(load);
        return;
      }
      askConfirm("reset");
    });
    $("nowClear").addEventListener("click", function () { askConfirm("remove"); });
    $("nowMark").addEventListener("click", function () { askConfirm("markac"); });
    $("nowConfirmNo").addEventListener("click", closeConfirm);
    $("nowConfirmYes").addEventListener("click", function () {
      var cur = state.ui && state.ui.current;
      var action = confirmKind;
      closeConfirm();
      if (!cur || !action) return;
      send({ type: "action", key: cur.key, action: action }).then(function () {
        if (action === "markac") flash("已完成 · 已写入记录");
        load();
      });
    });
  }

  function bind() {
    var handles = document.querySelectorAll("[data-handle]");
    for (var hi = 0; hi < handles.length; hi++) {
      (function (el) {
        var p = el.getAttribute("data-handle");
        el.addEventListener("input", function () { queueSave(handleKey(p), el.value.trim()); });
        el.addEventListener("blur", flushSave);
      })(handles[hi]);
    }

    $("notify").addEventListener("change", function () { saveSettings({ notify: this.checked }); });
    $("autoPause").addEventListener("change", function () { saveSettings({ autoPauseMinutes: Number(this.value) || 0 }); });

    var autos = document.querySelectorAll("[data-auto]");
    for (var ai = 0; ai < autos.length; ai++) {
      (function (el) {
        var p = el.getAttribute("data-auto");
        el.addEventListener("change", function () {
          var auto = Object.assign({}, state.settings.autoStartByPlatform);
          auto[p] = el.checked;
          state.settings.autoStartByPlatform = auto;
          saveSettings({ autoStartByPlatform: auto });
        });
      })(autos[ai]);
    }

    var channels = document.querySelectorAll(".chan[data-platform]");
    for (var ci = 0; ci < channels.length; ci++) {
      (function (chan) {
        var p = chan.getAttribute("data-platform");
        var meta = OJ.PLATFORMS[p] || {};
        chan.setAttribute("aria-label", "打开 " + (meta.name || p) + " 页");
        chan.addEventListener("click", function () { showView(p); });
      })(channels[ci]);
    }

    $("exportJson").addEventListener("click", exportJson);
    $("exportCsv").addEventListener("click", exportCsv);
    $("clearHist").addEventListener("click", function () {
      if (!state.history.length) { flash("暂无记录"); return; }
      openClearConfirm();
    });
    $("clearConfirmNo").addEventListener("click", closeClearConfirm);
    $("clearConfirmYes").addEventListener("click", function () {
      ext.storage.local.set({ history: [] }).then(function () {
        closeClearConfirm();
        flash("已清空");
      });
    });
    $("clearConfirm").addEventListener("click", function (event) {
      if (event.target === this) closeClearConfirm();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !$("clearConfirm").hidden) closeClearConfirm();
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    buildPlatformViews();
    var logo = $("brandLogo");
    if (logo) logo.innerHTML = tileIcon("hourglass", 24);
    var gems = document.querySelectorAll("[data-gem]");
    for (var gi = 0; gi < gems.length; gi++) {
      gems[gi].innerHTML = OJ.gemSvg(gems[gi].getAttribute("data-gem"));
    }
    setupTabs();
    bindNow();
    bind();
    load(true);
    setInterval(tick, 500);
    ext.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local") return;
      if (changes.timers || changes.history || changes.settings || changes.ui) load();
    });
  });
})();
