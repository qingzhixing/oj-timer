/* OJ Timer — 题目页注入：Shadow DOM 悬浮计时胶囊 + 自动暂停 + 轮询触发。 */
(function () {
  "use strict";
  if (window.__OJ_TIMER_ACTIVE__) return;
  window.__OJ_TIMER_ACTIVE__ = true;

  var problem = OJ.parseProblem(window.location.href);
  if (!problem) return;
  if (!OJ.ext || !OJ.ext.runtime || !OJ.ext.runtime.id) return;

  var CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .pill {
      display: flex; align-items: center; gap: 8px;
      padding: 7px 8px 7px 10px; border-radius: 4px;
      background: rgba(23, 29, 36, .97); color: #c7d2d9; border: 1px solid #2a333d;
      cursor: grab; user-select: none; -webkit-user-select: none;
      font: 500 13px/1.15 ui-sans-serif, system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, .06),
        inset 0 -1px 0 rgba(0, 0, 0, .55),
        inset 1px 0 0 rgba(255, 255, 255, .03),
        inset -1px 0 0 rgba(0, 0, 0, .45),
        0 10px 26px rgba(0, 0, 0, .5);
      width: max-content; max-width: 340px;
    }
    .pill.ac { border-color: rgba(69, 214, 179, .75);
      background: linear-gradient(160deg, rgba(20, 54, 46, .97), rgba(13, 18, 23, .97));
      box-shadow: inset 0 1px 0 rgba(69, 214, 179, .2), 0 10px 26px rgba(0, 0, 0, .5); }
    .dot { width: 8px; height: 8px; flex: none; background: #45d6b3;
      box-shadow: 0 0 6px rgba(69, 214, 179, .7), inset 0 0 0 1px rgba(0, 0, 0, .35);
      animation: ojpulse 1.8s ease-in-out infinite; }
    .pill.paused .dot { background: #e5b25a; box-shadow: 0 0 6px rgba(229, 178, 90, .6), inset 0 0 0 1px rgba(0, 0, 0, .35); animation: none; }
    .pill.idle .dot { background: #64737f; box-shadow: none; animation: none; }
    @keyframes ojpulse { 0% { opacity: 1; } 50% { opacity: .4; } 100% { opacity: 1; } }
    .time { font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 17px;
      font-weight: 600; letter-spacing: 1px; font-variant-numeric: tabular-nums; color: #45d6b3;
      text-shadow: 0 0 8px rgba(69, 214, 179, .28); }
    .pill.paused .time { color: #e5b25a; text-shadow: none; }
    .pill.ac .time { color: #7ef0cf; }
    .meta { color: #7c8996; font-size: 11px; max-width: 116px;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .actions { display: flex; gap: 4px; margin-left: 2px; }
    .ic { width: 22px; height: 22px; padding: 0; border: 0; border-radius: 2px;
      background: #1a2129; color: #9fb0bd; cursor: pointer; display: grid; place-items: center;
      box-shadow: inset 1px 1px 0 rgba(255, 255, 255, .07), inset -1px -1px 0 rgba(0, 0, 0, .55); }
    .ic:hover { background: #232c36; color: #dfe9ee; }
    .ic:active { box-shadow: inset -1px -1px 0 rgba(255, 255, 255, .06), inset 1px 1px 0 rgba(0, 0, 0, .6); }
    .pill.collapsed .meta, .pill.collapsed .ic[data-fold="1"] { display: none; }
    .toast { position: absolute; right: 0; bottom: 100%; margin-bottom: 8px;
      padding: 7px 11px; border-radius: 3px; background: #171d24; color: #cfe9e1;
      border: 1px solid #2a333d; border-left: 3px solid #45d6b3;
      font: 600 12px/1.2 ui-monospace, Consolas, "Microsoft YaHei", monospace;
      box-shadow: 0 10px 24px rgba(0, 0, 0, .5); opacity: 0; transform: translateY(6px);
      transition: opacity .18s ease, transform .18s ease; pointer-events: none; white-space: nowrap; }
    .toast.show { opacity: 1; transform: translateY(0); }
  `;

  var HTML = [
    '<div class="pill running" id="pill">',
    '  <span class="dot"></span>',
    '  <span class="time" id="time">--:--</span>',
    '  <span class="meta" id="meta"></span>',
    '  <span class="actions">',
    '    <button class="ic" id="btnToggle" type="button" title="暂停"></button>',
    '    <button class="ic" id="btnReset" type="button" title="重置计时" data-fold="1"></button>',
    '    <button class="ic" id="btnFold" type="button" title="收起"></button>',
    '  </span>',
    '</div>'
  ].join("");

  var ICON = {
    pause: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><rect x="2" y="2" width="3" height="8" rx="1" fill="currentColor"/><rect x="7" y="2" width="3" height="8" rx="1" fill="currentColor"/></svg>',
    play: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 1.6l7 4.4-7 4.4z" fill="currentColor"/></svg>',
    reset: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M10 6a4 4 0 1 1-1.3-2.9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M10.2 1.6v2.6H7.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    fold: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    expand: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 7.5L6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  var settings = Object.assign({}, OJ.DEFAULT_SETTINGS);
  var timer = null;
  var host = null;
  var rootEl = null;
  var els = {};
  var collapsed = false;
  var dragging = null;
  var hiddenTimeout = null;
  var toastTimer = null;
  var lastPollAt = 0;
  var pollMs = 10000;
  var lastShownError = null;

  function send(msg) {
    try {
      var p = OJ.ext.runtime.sendMessage(msg);
      if (p && typeof p.then === "function") return p.catch(function () { return null; });
      return Promise.resolve(p || null);
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  function setHostPos(left, top) {
    host.style.setProperty("left", left + "px", "important");
    host.style.setProperty("top", top + "px", "important");
    host.style.setProperty("right", "auto", "important");
    host.style.setProperty("bottom", "auto", "important");
  }

  function persistUI(pos) {
    return OJ.ext.storage.local.get({ ui: {} }).then(function (d) {
      var ui = d.ui || {};
      if (collapsed) ui.collapsed = true; else delete ui.collapsed;
      if (pos) ui.pos = pos;
      return OJ.ext.storage.local.set({ ui: ui });
    }).catch(function () {});
  }

  function buildUI(ui) {
    host = document.createElement("div");
    host.id = "oj-timer-root";
    host.style.cssText = "all: initial !important; position: fixed !important; z-index: 2147483647 !important; right: 20px !important; bottom: 20px !important;";
    rootEl = host.attachShadow({ mode: "open" });
    rootEl.innerHTML = "<style>" + CSS + "</style>" + HTML + '<div class="toast" id="toast"></div>';
    document.documentElement.appendChild(host);

    els.pill = rootEl.getElementById("pill");
    els.time = rootEl.getElementById("time");
    els.meta = rootEl.getElementById("meta");
    els.btnToggle = rootEl.getElementById("btnToggle");
    els.btnReset = rootEl.getElementById("btnReset");
    els.btnFold = rootEl.getElementById("btnFold");
    els.toast = rootEl.getElementById("toast");

    collapsed = !!(ui && ui.collapsed);
    if (ui && ui.pos && typeof ui.pos.left === "number" && typeof ui.pos.top === "number") {
      setHostPos(ui.pos.left, ui.pos.top);
    }
    els.btnFold.innerHTML = collapsed ? ICON.expand : ICON.fold;
    els.btnFold.title = collapsed ? "展开" : "收起";
    els.btnReset.innerHTML = ICON.reset;

    els.pill.addEventListener("pointerdown", onPointerDown);
    els.btnToggle.addEventListener("click", onToggle);
    els.btnReset.addEventListener("click", onReset);
    els.btnFold.addEventListener("click", function (e) {
      e.stopPropagation();
      collapsed = !collapsed;
      els.btnFold.innerHTML = collapsed ? ICON.expand : ICON.fold;
      els.btnFold.title = collapsed ? "展开" : "收起";
      persistUI(null);
      render();
    });
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    if (e.target.closest("button")) return;
    var rect = host.getBoundingClientRect();
    dragging = { dx: e.clientX - rect.left, dy: e.clientY - rect.top, left: rect.left, top: rect.top };
    setHostPos(rect.left, rect.top);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    e.preventDefault();
  }

  function onPointerMove(e) {
    if (!dragging) return;
    var x = e.clientX - dragging.dx;
    var y = e.clientY - dragging.dy;
    x = Math.max(4, Math.min(window.innerWidth - 140, x));
    y = Math.max(4, Math.min(window.innerHeight - 44, y));
    dragging.left = x;
    dragging.top = y;
    setHostPos(x, y);
  }

  function onPointerUp() {
    window.removeEventListener("pointermove", onPointerMove, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    if (dragging && dragging.left != null) persistUI({ left: dragging.left, top: dragging.top });
    dragging = null;
  }

  function onToggle() {
    if (!timer) {
      send({ type: "start", problem: problem }).then(function (r) {
        if (r && r.timer) { timer = r.timer; render(); }
      });
      return;
    }
    if (timer.status === "running") send({ type: "action", key: problem.key, action: "pause" });
    else if (timer.status === "paused") send({ type: "action", key: problem.key, action: "resume" });
    else if (timer.status === "ac") send({ type: "action", key: problem.key, action: "reset" });
  }

  function onReset() {
    send({ type: "action", key: problem.key, action: "reset" });
  }

  function platformShort() {
    var p = OJ.PLATFORMS[problem.platform];
    return p ? p.short : "?";
  }

  function render() {
    if (!els.pill) return;
    var status = timer ? timer.status : "idle";
    var pill = els.pill;
    pill.classList.toggle("running", status === "running");
    pill.classList.toggle("paused", status === "paused");
    pill.classList.toggle("ac", status === "ac");
    pill.classList.toggle("idle", status === "idle");
    pill.classList.toggle("collapsed", collapsed);

    els.time.textContent = timer ? OJ.fmtDuration(OJ.elapsedMs(timer)) : "--:--";

    var meta;
    if (!timer) meta = "未开始";
    else if (status === "ac") meta = "AC · " + platformShort() + " " + timer.pid;
    else if (status === "paused") meta = timer.pausedBy === "auto" ? "自动暂停" : "已暂停";
    else meta = platformShort() + " · " + timer.pid;
    els.meta.textContent = meta;
    els.meta.title = meta + (timer && timer.lastError ? "\n" + timer.lastError : "");

    if (!timer) {
      els.btnToggle.innerHTML = ICON.play;
      els.btnToggle.title = "开始计时";
    } else if (status === "running") {
      els.btnToggle.innerHTML = ICON.pause;
      els.btnToggle.title = "暂停";
    } else if (status === "paused") {
      els.btnToggle.innerHTML = ICON.play;
      els.btnToggle.title = "继续";
    } else {
      els.btnToggle.innerHTML = ICON.reset;
      els.btnToggle.title = "重做（重新计时）";
    }
  }

  function showToast(t) {
    if (!els.toast) return;
    els.toast.textContent = "Accepted · " + OJ.fmtDuration(t.durationMs) + " · 已记录";
    els.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove("show"); }, 5200);
  }

  function applyTimer(next) {
    var prev = timer;
    timer = next || null;
    if (prev && prev.status !== "ac" && timer && timer.status === "ac") showToast(timer);
    render();
  }

  function detectTitle() {
    var t = "";
    try {
      var el = null;
      if (problem.platform === "codeforces") {
        el = document.querySelector(".problem-statement .title") || document.querySelector(".problem-statement .header .title");
      } else if (problem.platform === "atcoder") {
        el = document.querySelector("#task-statement .h2") || document.querySelector(".h2");
      } else if (problem.platform === "luogu") {
        el = document.querySelector("h1");
      }
      if (el && el.textContent) t = el.textContent;
      if (!t) t = document.title || "";
      t = OJ.cleanText(t);
      t = t.replace(/^Problem\s*-\s*/i, "").replace(/\s*-\s*Codeforces\s*$/i, "").replace(/\s*-\s*洛谷.*$/, "");
      if (t.length > 80) t = t.slice(0, 80);
    } catch (e) { /* 忽略 */ }
    return t;
  }

  function start() {
    OJ.ext.storage.local.get({ timers: {}, settings: {}, ui: {} }).then(function (d) {
      settings = Object.assign({}, OJ.DEFAULT_SETTINGS, d.settings || {});
      pollMs = Math.max(5000, (Number(settings.pollSeconds) || 10) * 1000);
      problem.title = detectTitle();
      buildUI(d.ui || {});
      applyTimer((d.timers || {})[problem.key] || null);

      send({ type: "hello", problem: problem }).then(function (r) {
        if (r && r.timer) applyTimer(r.timer);
      });

      [1500, 4000].forEach(function (delay) {
        setTimeout(function () {
          var t = detectTitle();
          if (t && t !== problem.title) {
            problem.title = t;
            send({ type: "hello", problem: problem });
          }
        }, delay);
      });
    }).catch(function () { /* 忽略 */ });

    setInterval(function () {
      if (!timer || timer.status !== "running") return;
      if (Date.now() - lastPollAt < pollMs) return;
      lastPollAt = Date.now();
      send({ type: "poll", key: problem.key }).then(function (r) {
        if (!r) return;
        var msg = null;
        if (r.ok === false) msg = "AC 检测失败：" + (r.error || "未知错误");
        else if (r.state === "unconfigured") msg = (r.message || "该平台未配置账号") + "，无法自动检测 AC";
        if (!msg || msg === lastShownError) return;
        lastShownError = msg;
        showToast(msg);
      });
    }, 2000);

    setInterval(function () {
      if (timer && timer.status === "running" && els.time) {
        els.time.textContent = OJ.fmtDuration(OJ.elapsedMs(timer));
      }
    }, 250);

    OJ.ext.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local") return;
      if (changes.settings) {
        settings = Object.assign({}, OJ.DEFAULT_SETTINGS, changes.settings.newValue || {});
        pollMs = Math.max(5000, (Number(settings.pollSeconds) || 10) * 1000);
      }
      if (changes.timers) {
        var timers = changes.timers.newValue || {};
        applyTimer(timers[problem.key] || null);
      }
    });
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      var mins = Number(settings.autoPauseMinutes) || 0;
      if (mins > 0 && timer && timer.status === "running") {
        clearTimeout(hiddenTimeout);
        hiddenTimeout = setTimeout(function () {
          if (document.hidden) send({ type: "action", key: problem.key, action: "autopause" });
        }, mins * 60000);
      }
    } else {
      clearTimeout(hiddenTimeout);
      if (timer && timer.status === "paused" && timer.pausedBy === "auto") {
        send({ type: "action", key: problem.key, action: "resume" });
      }
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
