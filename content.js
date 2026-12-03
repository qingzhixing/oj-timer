/* OJ Timer — 题目页注入：Shadow DOM 悬浮计时胶囊 + 自动暂停 + 轮询触发。 */
(function () {
  "use strict";
  if (window.__OJ_TIMER_ACTIVE__) return;
  window.__OJ_TIMER_ACTIVE__ = true;

  var problem = OJ.parseProblem(window.location.href);
  if (!problem) return;
  if (!OJ.ext || !OJ.ext.runtime || !OJ.ext.runtime.id) return;

  var CSS = `
    :host {
      all: initial;
      --edge: #413f54;
      --edge-soft: #413f54;
      --face: #cbccd4;
      --face-hi: #cbccd4;
      --face-hover: #b8bccd;
      --face-press: #9a9fb4;
      --slot: #9a9fb4;
      --hi: #f2f2f2;
      --lo: #878fa5;
      --side: #878fa5;
      --recess-shadow: #696d88;
      --accent: #8a5cc4;
      --accent-dk: #5e3a8e;
      --bevel-raised: inset 0 2px 0 #adb0c4, inset 0 -4px 0 #878fa5;
      --bevel-sunken: inset 0 4px 0 #696d88;
      --bevel-pressed: inset 0 2px 0 #696d88;
      --frame: 2px solid var(--edge-soft);
      --frame-strong: 2px solid var(--edge);
    }
    * { box-sizing: border-box; }
    /* 侧面直接用背景色带画在 padding-box 内：宽度严格等于内框，不会像绝对定位伪元素那样溢出。 */
    .pill {
      position: relative;
      max-width: 300px; width: max-content; padding: 0 0 4px;
      background: var(--side); border: var(--frame-strong);
      color: var(--edge); user-select: none; -webkit-user-select: none;
      cursor: grab;
      font: 12px/1.3 "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
    }
    .pillFace {
      display: flex; align-items: center; gap: 6px; padding: 4px;
      background: var(--face); border: 2px solid var(--hi);
    }
    .pill:active { cursor: grabbing; }
    .screen {
      /* 只有时间一行，水平垂直都居中；固定高度与右侧 32px 按钮齐平。 */
      display: grid; place-items: center; min-width: 96px; height: 32px;
      padding: 0 8px; background: var(--slot); border: 2px solid var(--hi);
      box-shadow: var(--bevel-sunken);
    }
    .time {
      display: block; color: #fcfcfc; text-shadow: 0 2px 0 #3e3e3f;
      font: 600 16px/1.05 "OPPO Sans", "MiSans", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
      font-variant-numeric: tabular-nums; letter-spacing: .01em; white-space: nowrap;
    }
    .pill.paused .time { color: #fcfcfc; }
    .pill.ac .time { color: #f0e6ff; }
    .pill.ac { border-color: var(--accent); }
    .pill.ac .screen { border-color: var(--accent); }
    .actions { display: flex; flex-wrap: nowrap; gap: 3px; }
    .ic {
      position: relative; isolation: isolate;
      width: 32px; height: 32px; padding: 6px 0 10px;
      border: 0; border-radius: 0; background: transparent; box-shadow: none;
      color: #fcfcfc; cursor: pointer; display: grid; place-items: center; outline: none;
    }
    .ic::before {
      content: ""; position: absolute; inset: 0;
      background: var(--side); border: 2px solid var(--edge);
      z-index: -2; pointer-events: none;
    }
    .ic::after {
      content: ""; position: absolute; inset: 2px 2px 6px;
      background: var(--slot); border: 2px solid #adb0c4;
      z-index: -1; pointer-events: none;
    }
    .ic:hover::after { background: #a4a9bd; border-color: #f2f2f2; }
    .ic:active { padding: 10px 0 6px; background: transparent; box-shadow: none; }
    .ic:active::before { top: 4px; }
    .ic:active::after { inset: 6px 2px 2px; }
    /* 键盘焦点保持深色外框，不改变立体结构。 */
    .ic:focus-visible { outline: 2px solid #413f54; outline-offset: -2px; }
    .ic svg {
      position: relative; z-index: 1; display: block;
      width: 20px; height: 20px; filter: drop-shadow(0 2px 0 #4d4d67);
    }
    .ic[hidden] { display: none; }
    .toast {
      position: absolute; right: 0; bottom: 100%; margin-bottom: 9px;
      padding: 9px 13px 13px;
      background: transparent; border: 0; box-shadow: none; isolation: isolate;
      color: #3f4152; font-size: 11px; line-height: 1.35;
      opacity: 0; transform: translateY(6px);
      transition: opacity .12s ease, transform .12s ease;
      pointer-events: none; white-space: nowrap;
    }
    .toast::before,
    .confirm::before {
      content: ""; position: absolute; inset: 0;
      background: #878fa5; border: 2px solid #413f54;
      z-index: -2; pointer-events: none;
    }
    .toast::after,
    .confirm::after {
      content: ""; position: absolute; inset: 2px 2px 6px;
      background: #cbccd4; border: 2px solid #f2f2f2;
      z-index: -1; pointer-events: none;
    }
    .toast.show { opacity: 1; transform: translateY(0); }
    .confirm {
      position: absolute; right: 0; bottom: 100%; margin-bottom: 9px;
      width: max-content; max-width: 300px; padding: 9px 13px 13px;
      background: transparent; border: 0; box-shadow: none; isolation: isolate;
      color: #3f4152; font-size: 11px; line-height: 1.35;
    }
    .confirm[hidden] { display: none; }
    .confirmOps { display: flex; justify-content: flex-end; gap: 4px; margin-top: 5px; }
    .cbtn {
      position: relative; isolation: isolate;
      height: 28px; padding: 5px 8px 7px;
      border: 0; border-radius: 0; background: transparent; box-shadow: none;
      color: #fcfcfc; cursor: pointer; outline: none;
      font: 600 11px/1 "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
    }
    .cbtn::before {
      content: ""; position: absolute; inset: 0;
      background: var(--side); border: 2px solid var(--edge);
      z-index: -2; pointer-events: none;
    }
    .cbtn::after {
      content: ""; position: absolute; inset: 2px 2px 4px;
      background: var(--slot); border: 2px solid #adb0c4;
      z-index: -1; pointer-events: none;
    }
    .cbtn:hover::after { background: #a4a9bd; border-color: #f2f2f2; }
    .cbtn:active { padding: 7px 8px 5px; }
    .cbtn:active::before { top: 2px; }
    .cbtn:active::after { inset: 4px 2px 2px; }
    .cbtn:focus-visible { outline: 2px solid #413f54; outline-offset: -2px; }
    @media (prefers-reduced-motion: reduce) {
      .toast { transition: none; }
    }
  `;

  var HTML = [
    '<div class="pill running" id="pill">',
    '  <div class="pillFace">',
    '  <span class="screen">',
    '    <span class="time" id="time">--:--</span>',
    '  </span>',
    '  <span class="actions">',
    '    <button class="ic" id="btnToggle" type="button" title="暂停"></button>',
    '    <button class="ic" id="btnCheck" type="button" title="立即检测一次"></button>',
    '    <button class="ic" id="btnMark" type="button" title="手动标记 AC"></button>',
    '    <button class="ic" id="btnReset" type="button" title="重置计时"></button>',
    '    <button class="ic" id="btnClear" type="button" title="取消本次计时"></button>',
    '  </span>',
    '  </div>',
    '  <div class="toast" id="toast"></div>',
    '  <div class="confirm" id="confirm" hidden>',
    '    <div id="confirmText"></div>',
    '    <div class="confirmOps">',
    '      <button class="cbtn" id="confirmYes" type="button">确认</button>',
    '      <button class="cbtn" id="confirmNo" type="button">取消</button>',
    '    </div>',
    '  </div>',
    '</div>'
  ].join("");

  /* 按钮图标：pixelarticons（MIT，Gerrit Halfmann），24×24 像素网格原尺寸渲染。 */
  function pixelIcon(body) {
    return '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">' + body + '</svg>';
  }

  var ICON = {
    pause: pixelIcon('<path d="M10 20H4V4h6v16Zm8-16v16h-6V4h6Zm-4 2v12h2V6h-2ZM6 18h2V6H6v12Z"/>'),
    play: pixelIcon('<path d="M15 11h-2V9h2zm0 4h-2v-2h2zm-2 2h-2v-2h2zm0-8h-2V7h2zm-2-2H9V5h2zM9 21H7V3h2zm6-8h2v-2h-2zm-6 4h2v2H9z"/>'),
    reset: pixelIcon('<path d="M16 4h2v6h-2zm-2-2h2v2h-2zm0 2h2v8h-2zM4 8H2v5h2z"/><path d="M4 6h16v2H4zm4 14H6v-6h2zm2 2H8v-2h2zm0-2H8v-8h2zm10-4h2v-5h-2z"/><path d="M20 18H4v-2h16z"/>'),
    redo: pixelIcon('<path d="M20 8H6v2h14zM4 10h2v8H4zm2 8h6v2H6z"/><path d="M18 6h-2v6h2zm-2-2h-2v8h2zm0 8h-2v2h2z"/>'),
    search: pixelIcon('<path d="M22 22h-2v-2h2v2Zm-2-2h-2v-2h2v2Zm-6-2H6v-2h8v2Zm4 0h-2v-2h2v2ZM6 16H4v-2h2v2Zm10 0h-2v-2h2v2ZM4 14H2V6h2v8Zm14 0h-2V6h2v8ZM6 6H4V4h2v2Zm10 0h-2V4h2v2Zm-2-2H6V2h8v2Z"/>'),
    check: pixelIcon('<path d="M10 18H8v-2h2v2Zm-2-2H6v-2h2v2Zm4-2v2h-2v-2h2Zm-6 0H4v-2h2v2Zm8 0h-2v-2h2v2Zm2-2h-2v-2h2v2Zm2-2h-2V8h2v2Zm2-2h-2V6h2v2Z"/>'),
    trash: pixelIcon('<path d="M18 22H6V20H18V22ZM9 6H15V4H17V6H22V8H20V20H18V8H6V20H4V8H2V6H7V4H9V6ZM15 4H9V2H15V4Z"/>')
  };

  var settings = Object.assign({}, OJ.DEFAULT_SETTINGS);
  var timer = null;
  var host = null;
  var rootEl = null;
  var els = {};
  var dragging = null;
  var hiddenTimeout = null;
  var toastTimer = null;
  var lastPollAt = 0;
  var pollMs = 10000;
  var lastShownError = null;
  var pendingAction = null;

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
      if (pos) ui.pos = pos;
      return OJ.ext.storage.local.set({ ui: ui });
    }).catch(function () {});
  }

  function buildUI(ui) {
    host = document.createElement("div");
    host.id = "oj-timer-root";
    host.style.cssText = "all: initial !important; position: fixed !important; z-index: 2147483647 !important; right: 20px !important; bottom: 20px !important;";
    rootEl = host.attachShadow({ mode: "open" });
    rootEl.innerHTML = "<style>" + CSS + "</style>" + HTML;
    document.documentElement.appendChild(host);

    els.pill = rootEl.getElementById("pill");
    els.time = rootEl.getElementById("time");
    els.btnCheck = rootEl.getElementById("btnCheck");
    els.btnToggle = rootEl.getElementById("btnToggle");
    els.btnReset = rootEl.getElementById("btnReset");
    els.btnMark = rootEl.getElementById("btnMark");
    els.btnClear = rootEl.getElementById("btnClear");
    els.confirm = rootEl.getElementById("confirm");
    els.confirmText = rootEl.getElementById("confirmText");
    els.confirmYes = rootEl.getElementById("confirmYes");
    els.confirmNo = rootEl.getElementById("confirmNo");
    els.toast = rootEl.getElementById("toast");

    if (ui && ui.pos && typeof ui.pos.left === "number" && typeof ui.pos.top === "number") {
      setHostPos(ui.pos.left, ui.pos.top);
    }
    els.btnCheck.innerHTML = ICON.search;
    els.btnToggle.innerHTML = ICON.play;
    els.btnReset.innerHTML = ICON.reset;
    els.btnMark.innerHTML = ICON.check;
    els.btnClear.innerHTML = ICON.trash;

    els.pill.addEventListener("pointerdown", onPointerDown);
    els.btnCheck.addEventListener("click", onCheck);
    els.btnToggle.addEventListener("click", onToggle);
    els.btnReset.addEventListener("click", onReset);
    els.btnMark.addEventListener("click", function () { openConfirm("markac"); });
    els.btnClear.addEventListener("click", function () { openConfirm("remove"); });
    els.confirmNo.addEventListener("click", closeConfirm);
    els.confirmYes.addEventListener("click", confirmAction);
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
    if (!timer || timer.status === "idle") {
      send({ type: "start", problem: problem }).then(function (r) {
        if (r && r.timer) { timer = r.timer; render(); }
      });
      return;
    }
    if (timer.status === "running" || timer.status === "paused") {
      var action = timer.status === "running" ? "pause" : "resume";
      send({ type: "action", key: problem.key, action: action }).then(function (r) {
        if (r && r.timer) applyTimer(r.timer);
      });
    } else if (timer.status === "ac") redo();
  }

  function closeConfirm() {
    pendingAction = null;
    if (els.confirm) els.confirm.hidden = true;
  }

  function openConfirm(kind) {
    if (!timer || !els.confirm) return;
    pendingAction = kind;
    els.confirmText.textContent = kind === "remove"
      ? "取消本次计时？这条计时会被删除"
      : kind === "markac"
        ? "手动标记为 AC？将结束计时并写入记录"
        : "重置计时？当前进度将清零";
    els.confirm.hidden = false;
    els.toast.classList.remove("show");
  }

  function confirmAction() {
    var action = pendingAction;
    closeConfirm();
    if (!action) return;
    send({ type: "action", key: problem.key, action: action }).then(function (r) {
      if (action === "remove" && r && r.ok) {
        applyTimer(null);
        showNotice("已取消本次计时");
      } else if (r && r.timer) {
        applyTimer(r.timer);
      }
    });
  }

  function onCheck() {
    if (!timer) return;
    send({ type: "poll", key: problem.key, force: true }).then(function (r) {
      var msg;
      if (!r) msg = "后台无响应";
      else if (r.state === "ac") msg = "检测到 AC，已结束计时";
      else if (r.ok === false) msg = "检测出错：" + (r.error || "未知");
      else if (r.state === "unconfigured") msg = r.message || "该平台未配置账号";
      else if (r.state === "idle") msg = "计时器已停止";
      else if (r.state === "pending") msg = "尚未发现 AC";
      else msg = "结果：" + r.state;
      showNotice(msg);
      if (r && r.timer) applyTimer(r.timer);
    });
  }

  function redo() {
    send({ type: "action", key: problem.key, action: "reset" }).then(function (r) {
      if (r && r.ok) applyTimer(r.timer || null);
    });
  }

  function onReset() {
    /* 完成后的“重做”直接回到未开始，由用户手动开始，不再多一次确认。 */
    if (timer && timer.status === "ac") redo();
    else openConfirm("reset");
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
    var active = status === "running" || status === "paused";
    els.btnCheck.hidden = !active;
    els.btnToggle.hidden = status === "ac";
    els.btnReset.hidden = status === "idle";
    els.btnReset.innerHTML = status === "ac" ? ICON.redo : ICON.reset;
    els.btnReset.title = status === "ac" ? "重做（重新计时）" : "重置计时";
    els.btnMark.hidden = !active;
    /* 完成态只保留“重做”；记录统一到 popup 的记录页删除。 */
    els.btnClear.hidden = !active;
    if (pendingAction && (!timer || status === "ac" || status === "idle")) closeConfirm();

    els.time.textContent = timer && status !== "idle"
      ? OJ.fmtDuration(OJ.elapsedMs(timer))
      : "--:--";

    /* 题目与状态不再占胶囊空间，收进悬停提示。 */
    var tip = [];
    if (!timer || status === "idle") tip.push("未开始");
    else if (status === "ac") tip.push("AC · " + platformShort() + " " + timer.pid);
    else if (status === "paused") tip.push(timer.pausedBy === "auto" ? "自动暂停" : "已暂停");
    else tip.push(platformShort() + " · " + timer.pid);
    var name = (timer && timer.title) || problem.title;
    if (name) tip.push(name);
    if (timer && timer.lastError) tip.push(timer.lastError);
    els.pill.title = tip.join("\n");

    if (!timer) {
      els.btnToggle.innerHTML = ICON.play;
      els.btnToggle.title = "开始计时";
    } else if (status === "running") {
      els.btnToggle.innerHTML = ICON.pause;
      els.btnToggle.title = "暂停";
    } else if (status === "paused") {
      els.btnToggle.innerHTML = ICON.play;
      els.btnToggle.title = "继续";
    } else if (status === "ac") {
      els.btnToggle.innerHTML = ICON.redo;
      els.btnToggle.title = "重做（重新计时）";
    } else {
      els.btnToggle.innerHTML = ICON.play;
      els.btnToggle.title = "开始计时";
    }
  }

  function showNotice(text, ms) {
    if (!els.toast) return;
    els.toast.textContent = text;
    els.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove("show"); }, ms || 2600);
  }

  function showToast(t) {
    showNotice("已完成 · " + OJ.fmtDuration(t.durationMs) + " · 已记录", 5200);
  }

  function applyTimer(next) {
    var prev = timer;
    timer = next || null;
    if (prev && prev.status !== "ac" && timer && timer.status === "ac") showToast(timer);
    render();
  }

  function detectTitle() {
    var best = "";
    try {
      var el = null;
      if (problem.platform === "codeforces") {
        el = document.querySelector(".problem-statement .title") || document.querySelector(".problem-statement .header .title");
      } else if (problem.platform === "atcoder") {
        el = document.querySelector("#task-statement .h2") || document.querySelector(".h2");
      } else if (problem.platform === "luogu") {
        el = document.querySelector("h1");
      }
      var raw = [];
      if (el && el.textContent) raw.push(el.textContent);
      raw.push(document.title || "");
      var meta = document.querySelector('meta[property="og:title"]');
      if (meta && meta.content) raw.push(meta.content);
      for (var i = 0; i < raw.length; i++) {
        var t = OJ.cleanText(raw[i]);
        t = t.replace(/^Problem\s*-\s*/i, "")
             .replace(/\s*-\s*Codeforces\s*$/i, "")
             .replace(/\s*-\s*AtCoder\s*$/i, "")
             .replace(/\s*-\s*Luogu\s*$/i, "")
             .replace(/\s*-\s*洛谷.*$/, "");
        if (t.length > 80) t = t.slice(0, 80);
        if (t.length > best.length) best = t;
      }
    } catch (e) { /* 忽略 */ }
    return best;
  }

  function start() {
    OJ.ext.storage.local.get({ timers: {}, settings: {}, ui: {} }).then(function (d) {
      settings = OJ.mergeSettings(d.settings || {});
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
      if (!timer || (timer.status !== "running" && timer.status !== "paused")) return;
      if (Date.now() - lastPollAt < pollMs) return;
      lastPollAt = Date.now();
      send({ type: "poll", key: problem.key }).then(function (r) {
        if (!r) return;
        var msg = null;
        if (r.ok === false) msg = "AC 检测失败：" + (r.error || "未知错误");
        else if (r.state === "unconfigured") msg = (r.message || "该平台未配置账号") + "，无法自动检测 AC";
        if (!msg || msg === lastShownError) return;
        lastShownError = msg;
        showNotice(msg, 4200);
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
        settings = OJ.mergeSettings(changes.settings.newValue || {});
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
