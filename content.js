/* OJ Timer — 页面注入：题目页胶囊、SPA 换题延迟挂载、非题目 OJ 页的 AC 轮询。 */
(function () {
  "use strict";
  if (window.__OJ_TIMER_ACTIVE__) return;
  window.__OJ_TIMER_ACTIVE__ = true;

  var problem = OJ.parseProblem(window.location.href);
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
      /* 固定五格宽（32*5 + 3*4 + 16px 内衬与边框）：任何状态都保留五个按钮，状态切换时胶囊不跳宽。 */
      width: 188px; max-width: 300px; padding: 0 0 4px;
      background: var(--side); border: var(--frame-strong);
      color: var(--edge); user-select: none; -webkit-user-select: none;
      cursor: grab;
      font: 12px/1.3 "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
    }
    .pillFace {
      display: flex; flex-direction: column; align-items: stretch; gap: 4px; padding: 4px;
      background: var(--face); border: 2px solid var(--hi);
    }
    .pill:active { cursor: grabbing; }
    .screen {
      /* 时间独占第一行，按钮排到第二行，避免胶囊横向过长；点击时间打开本题记录。 */
      display: grid; place-items: center; width: 100%; min-width: 96px; height: 32px;
      padding: 0 8px; background: var(--slot); border: 2px solid var(--hi);
      box-shadow: var(--bevel-sunken); cursor: pointer;
    }
    .screen:hover { outline: 2px solid var(--edge); outline-offset: 0; }
    .screen:active { outline: 2px solid #413f54; outline-offset: 0; box-shadow: var(--bevel-pressed); }
    .screen:focus-visible { outline: 2px solid #413f54; outline-offset: 0; }
    .time {
      display: block; color: #fcfcfc; text-shadow: 0 2px 0 #3e3e3f;
      font: 600 16px/1.05 "OPPO Sans", "MiSans", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
      font-variant-numeric: tabular-nums; letter-spacing: .01em; white-space: nowrap;
    }
    .pill.paused .time { color: #5f6274; text-shadow: none; }
    .pill.ac .time { color: #f0e6ff; }
    .pill.ac { border-color: var(--accent); }
    .pill.ac .screen { border-color: var(--accent); }
    .actions { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 3px; width: 100%; }
    .ic {
      --tone-face: var(--slot);
      --tone-bevel: #adb0c4;
      --tone-side: var(--side);
      --tone-edge: var(--edge);
      --tone-text: #fcfcfc;
      --tone-shadow: #4d4d67;
      --tone-hover: #a4a9bd;
      position: relative; isolation: isolate;
      width: 100%; height: 32px; padding: 6px 0 10px;
      border: 0; border-radius: 0; background: transparent; box-shadow: none;
      color: var(--tone-text); cursor: pointer; display: grid; place-items: center; outline: none;
    }
    .ic::before {
      content: ""; position: absolute; inset: 0;
      background: var(--tone-side); border: 2px solid var(--tone-edge);
      z-index: -2; pointer-events: none;
    }
    .ic::after {
      content: ""; position: absolute; inset: 2px 2px 6px;
      background: var(--tone-face); border: 2px solid var(--tone-bevel);
      z-index: -1; pointer-events: none;
    }
    .ic:hover::after { background: var(--tone-hover); border-color: #f2f2f2; }
    .ic:active { padding: 10px 0 6px; background: transparent; box-shadow: none; }
    .ic:active::before { top: 4px; }
    .ic:active::after { inset: 6px 2px 2px; }
    /* 当前状态不可用的按钮保持按下态：侧面收起、icon 变暗，仍占满五格之一。 */
    .ic:disabled {
      padding: 10px 0 6px; cursor: default; color: #c6c9d6;
      background: transparent; box-shadow: none;
    }
    .ic:disabled::before { top: 4px; background: var(--side); border-color: var(--edge); }
    .ic:disabled::after { inset: 6px 2px 2px; background: #8d92a8; border-color: #b9bccb; }
    .ic:disabled svg { opacity: .9; filter: drop-shadow(0 1px 0 #5a5c72); }
    /* 键盘焦点保持深色外框，不改变立体结构。 */
    .ic:focus-visible { outline: 2px solid #413f54; outline-offset: -2px; }
    .ic svg {
      position: relative; z-index: 1; display: block;
      width: 20px; height: 20px; filter: drop-shadow(0 2px 0 var(--tone-shadow));
    }
    .ic[hidden] { display: none; }
    /* 气泡提示与确认框也与胶囊外框等宽（188px）且右缘对齐；包含块是 padding box（184px），right:-2px 到外框。 */
    .toast {
      position: absolute; right: -2px; bottom: 100%; margin-bottom: 9px;
      width: 188px; padding: 9px 13px 13px;
      background: transparent; border: 0; box-shadow: none; isolation: isolate;
      color: #3f4152; font-size: 11px; line-height: 1.35; overflow-wrap: anywhere;
      opacity: 0; transform: translateY(6px);
      transition: opacity .12s ease, transform .12s ease;
      pointer-events: none;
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
      position: absolute; right: -2px; bottom: 100%; margin-bottom: 9px;
      width: 188px; padding: 9px 13px 13px;
      background: transparent; border: 0; box-shadow: none; isolation: isolate;
      color: #3f4152; font-size: 11px; line-height: 1.35; overflow-wrap: anywhere;
    }
    .confirm[hidden] { display: none; }
    .confirmOps { display: flex; justify-content: flex-end; gap: 4px; margin-top: 5px; }
    .cbtn {
      --tone-face: var(--slot);
      --tone-bevel: #adb0c4;
      --tone-side: var(--side);
      --tone-edge: var(--edge);
      --tone-text: #fcfcfc;
      --tone-shadow: transparent;
      --tone-hover: #a4a9bd;
      position: relative; isolation: isolate;
      height: 28px; padding: 5px 8px 7px;
      border: 0; border-radius: 0; background: transparent; box-shadow: none;
      color: var(--tone-text); cursor: pointer; outline: none;
      font: 600 11px/1 "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
      text-shadow: 0 2px 0 var(--tone-shadow);
    }
    .cbtn::before {
      content: ""; position: absolute; inset: 0;
      background: var(--tone-side); border: 2px solid var(--tone-edge);
      z-index: -2; pointer-events: none;
    }
    .cbtn::after {
      content: ""; position: absolute; inset: 2px 2px 4px;
      background: var(--tone-face); border: 2px solid var(--tone-bevel);
      z-index: -1; pointer-events: none;
    }
    .cbtn:hover::after { background: var(--tone-hover); border-color: #f2f2f2; }
    .cbtn:active { padding: 7px 8px 5px; }
    .cbtn:active::before { top: 2px; }
    .cbtn:active::after { inset: 4px 2px 2px; }
    .cbtn:focus-visible { outline: 2px solid #413f54; outline-offset: -2px; }
    /* 动作色调：只切换变量，禁用态由上面的 .ic:disabled 规则压回中性灰。 */
    .ic.danger, .cbtn.danger {
      --tone-face: #c45151; --tone-bevel: #e38181; --tone-side: #8f3636;
      --tone-edge: #452c33; --tone-text: #f2f2f2; --tone-shadow: #592020; --tone-hover: #c45151;
    }
    .ic.success, .cbtn.success {
      --tone-face: #2e8b43; --tone-bevel: #55ad6b; --tone-side: #1e6a31;
      --tone-edge: #1b3424; --tone-text: #f2f2f2; --tone-shadow: #173a22; --tone-hover: #2e8b43;
    }
    .ic.blue, .cbtn.blue {
      --tone-face: #3f7fb5; --tone-bevel: #65a0d0; --tone-side: #2b5a84;
      --tone-edge: #283a4e; --tone-text: #f2f2f2; --tone-shadow: #1b3550; --tone-hover: #3f7fb5;
    }
    .ic.amber, .cbtn.amber {
      --tone-face: #b06b18; --tone-bevel: #cd8f3a; --tone-side: #7f4c0f;
      --tone-edge: #3d2f1e; --tone-text: #f2f2f2; --tone-shadow: #4d2c08; --tone-hover: #b06b18;
    }
    .ic.cyan, .cbtn.cyan {
      --tone-face: #2a7f8e; --tone-bevel: #4ea1ad; --tone-side: #1e5a64;
      --tone-edge: #1c3a40; --tone-text: #f2f2f2; --tone-shadow: #12343a; --tone-hover: #2a7f8e;
    }
    .ic.purple, .cbtn.purple {
      --tone-face: var(--accent); --tone-bevel: #b185db; --tone-side: #5e3a8e;
      --tone-edge: #382b4a; --tone-text: #f2f2f2; --tone-shadow: #3d2259; --tone-hover: var(--accent);
    }
    .ic.yellow, .cbtn.yellow {
      --tone-face: #d1aa2e; --tone-bevel: #e8cb55; --tone-side: #8a6c12;
      --tone-edge: #3f3520; --tone-text: #f2f2f2; --tone-shadow: #4d3a0a; --tone-hover: #d1aa2e;
    }
    /* 同题记录面板：绝对定位，与胶囊外框等宽（188px）且右缘对齐，不参与 host 尺寸，拖动钳制仍按胶囊本身计算。 */
    .recordsPanel {
      position: absolute; right: -2px; bottom: calc(100% + 6px);
      width: 188px; max-height: 220px; overflow: auto;
      display: flex; flex-direction: column; gap: 4px; padding: 8px 10px 10px;
      background: transparent; border: 0; box-shadow: none; isolation: isolate;
      color: #3f4152; font-size: 11px; line-height: 1.35;
      cursor: default; user-select: text; -webkit-user-select: text;
    }
    .recordsPanel[hidden] { display: none; }
    .recordsPanel.up { top: calc(100% + 6px); bottom: auto; }
    .recordsPanel::before {
      content: ""; position: absolute; inset: 0;
      background: #878fa5; border: 2px solid #413f54;
      z-index: -2; pointer-events: none;
    }
    .recordsPanel::after {
      content: ""; position: absolute; inset: 2px 2px 6px;
      background: #cbccd4; border: 2px solid #f2f2f2;
      z-index: -1; pointer-events: none;
    }
    .recordsHead { display: flex; flex-direction: column; gap: 2px; padding-bottom: 4px; border-bottom: 2px solid #b3b4bf; }
    .recordsTitle {
      font-size: 11px; font-weight: 700; color: #2f3040;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .recordsMeta { font-size: 9px; color: #5b5e72; font-variant-numeric: tabular-nums; }
    .recordsBest { font-size: 10px; font-weight: 600; color: #1f7a38; }
    .recordsList { display: flex; flex-direction: column; gap: 2px; }
    .recordsRow { display: flex; align-items: baseline; gap: 5px; font-variant-numeric: tabular-nums; }
    .recordsWhen {
      flex: 1 1 auto; min-width: 0; font-size: 10px; color: #5b5e72;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .recordsDur { flex: none; font-size: 10px; font-weight: 600; color: #2f3040; }
    .recordsRow.pb .recordsDur { color: #1f7a38; font-weight: 700; }
    .recordsEmpty { font-size: 10px; color: #5b5e72; }
    @media (prefers-reduced-motion: reduce) {
      .toast { transition: none; }
    }
  `;

  var HTML = [
    '<div class="pill running" id="pill">',
    '  <div class="pillFace">',
    '  <span class="screen" id="screen" role="button" tabindex="0" title="查看本题记录" aria-label="本题记录" aria-expanded="false" aria-controls="records">',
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
    '  <div class="recordsPanel" id="records" role="region" aria-label="本题记录" hidden>',
    '    <div class="recordsHead" id="recordsHead"></div>',
    '    <div class="recordsList" id="recordsList"></div>',
    '  </div>',
    '</div>'
  ].join("");

  var settings = Object.assign({}, OJ.DEFAULT_SETTINGS);
  var timer = null;
  var host = null;
  var rootEl = null;
  var els = {};
  var dragging = null;
  var panelOpen = false;
  var hiddenTimeout = null;
  var toastTimer = null;
  var lastPollAt = 0;
  var pollMs = 10000;
  var lastShownError = null;
  var pendingAction = null;
  var acwingLastStatus = null;

  var send = OJ.Msg.send;

  /* background 不能带站点 Cookie，AtCoder 提交记录与 AcWing 通过状态改由当前页面同源代取；只放行白名单路径。 */
  function relayAllowed(url) {
    try {
      var u = new URL(url);
      if (u.origin !== location.origin) return false;
      if (u.origin === "https://atcoder.jp") {
        return /^\/contests\/[^/]+\/submissions(?:\/me)?$/.test(u.pathname);
      }
      if (u.origin === "https://www.acwing.com") {
        return /^\/problem\/(?:search|content)\/\d+\/?$/.test(u.pathname);
      }
      return false;
    } catch (e) {
      return false;
    }
  }

  if (OJ.ext && OJ.ext.runtime && OJ.ext.runtime.onMessage) {
    OJ.ext.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || msg.type !== OJ.Msg.RELAY_FETCH) return false;
      if (!relayAllowed(msg.url)) {
        sendResponse({ ok: false, status: 0, error: "blocked" });
        return false;
      }
      fetch(msg.url, {
        credentials: "include",
        cache: "no-store",
        headers: msg.headers || {}
      }).then(function (res) {
        return res.text().then(function (text) {
          sendResponse({ ok: res.ok, status: res.status, text: text });
        });
      }).catch(function (err) {
        sendResponse({ ok: false, status: 0, error: String((err && err.message) || err) });
      });
      return true;
    });
  }

  function setHostPos(left, top) {
    host.style.setProperty("left", left + "px", "important");
    host.style.setProperty("top", top + "px", "important");
    host.style.setProperty("right", "auto", "important");
    host.style.setProperty("bottom", "auto", "important");
  }

  function persistUI(pos) {
    /* 所有写入统一走 background，避免与其它界面并发覆盖 ui。 */
    return send({ type: OJ.Msg.UI_SAVE_PILL, pos: pos });
  }

  function applyPillVisibility() {
    if (!host) return;
    if (settings && settings.showPill === false) {
      host.style.setProperty("display", "none", "important");
    } else {
      host.style.removeProperty("display");
    }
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
    els.screen = rootEl.getElementById("screen");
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
    els.records = rootEl.getElementById("records");
    els.recordsHead = rootEl.getElementById("recordsHead");
    els.recordsList = rootEl.getElementById("recordsList");

    if (ui && ui.pos && typeof ui.pos.left === "number" && typeof ui.pos.top === "number") {
      setHostPos(ui.pos.left, ui.pos.top);
    }
    panelOpen = false;
    els.pill.addEventListener("pointerdown", onPointerDown);
    if (els.screen) {
      els.screen.addEventListener("keydown", function (e) {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        toggleRecords();
      });
    }
    rootEl.addEventListener("pointerdown", function (e) {
      if (!panelOpen) return;
      var t = e.target;
      if (t && t.closest && (t.closest(".recordsPanel") || t.closest("#screen"))) return;
      toggleRecords(false);
    }, true);
    window.addEventListener("keydown", function (e) {
      if (panelOpen && e.key === "Escape") toggleRecords(false);
    });
    els.btnCheck.addEventListener("click", onCheck);
    els.btnToggle.addEventListener("click", onToggle);
    els.btnReset.addEventListener("click", onReset);
    els.btnMark.addEventListener("click", function () { openConfirm("markac"); });
    els.btnClear.addEventListener("click", function () { openConfirm("remove"); });
    els.confirmNo.addEventListener("click", closeConfirm);
    els.confirmYes.addEventListener("click", confirmAction);
    applyPillVisibility();
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    /* 面板上的按下不拖动胶囊，也不把它当作「点外部」。 */
    if (e.target && e.target.closest && e.target.closest(".recordsPanel")) return;
    if (e.target.closest("button")) return;
    var rect = host.getBoundingClientRect();
    var onScreen = !!(e.target && e.target.closest && e.target.closest("#screen"));
    dragging = {
      dx: e.clientX - rect.left, dy: e.clientY - rect.top, left: rect.left, top: rect.top,
      startX: e.clientX, startY: e.clientY, moved: false, screen: onScreen
    };
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    e.preventDefault();
  }

  function onPointerMove(e) {
    if (!dragging) return;
    if (!dragging.moved) {
      if (Math.abs(e.clientX - dragging.startX) <= 3 && Math.abs(e.clientY - dragging.startY) <= 3) return;
      dragging.moved = true;
      setHostPos(dragging.left, dragging.top);
    }
    var x = e.clientX - dragging.dx;
    var y = e.clientY - dragging.dy;
    var w = host.offsetWidth || 180;
    var h = host.offsetHeight || 80;
    x = Math.max(4, Math.min(window.innerWidth - w - 4, x));
    y = Math.max(4, Math.min(window.innerHeight - h - 4, y));
    dragging.left = x;
    dragging.top = y;
    setHostPos(x, y);
  }

  function onPointerUp() {
    window.removeEventListener("pointermove", onPointerMove, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    var wasClick = !!(dragging && !dragging.moved && dragging.screen);
    if (dragging && dragging.moved) persistUI({ left: dragging.left, top: dragging.top });
    dragging = null;
    if (wasClick) toggleRecords();
  }

  function toggleRecords(open) {
    if (!els.records) return;
    panelOpen = open === undefined ? !panelOpen : !!open;
    /* 开合状态同步给辅助技术（spec 无障碍：胶囊按钮与面板有 aria-label / aria-expanded）。 */
    if (els.screen) els.screen.setAttribute("aria-expanded", panelOpen ? "true" : "false");
    if (!panelOpen) {
      els.records.hidden = true;
      els.records.classList.remove("up");
      els.recordsHead.textContent = "";
      els.recordsList.textContent = "";
      els.records.style.left = "";
      els.records.style.right = "-2px";
      return;
    }
    els.records.hidden = false;
    els.recordsHead.textContent = "";
    els.recordsList.textContent = "";
    OJ.readState().then(function (s) {
      if (panelOpen) renderRecords(s);
    }).catch(function () { /* 忽略 */ });
  }

  /* 面板绝对定位在胶囊外：宽度固定，按胶囊矩形左右钳制，上方放不下就翻到下方。 */
  function placeRecords() {
    var panel = els.records;
    if (!panel || panel.hidden || !host) return;
    panel.classList.remove("up");
    var hostRect = host.getBoundingClientRect();
    var panelH = panel.offsetHeight || 200;
    if (hostRect.top - panelH - 12 < 4) panel.classList.add("up");
    panel.style.right = "auto";
    panel.style.left = "0px";
    var rect = panel.getBoundingClientRect();
    var w = rect.width || 188;
    var left = Math.max(4, Math.min(window.innerWidth - w - 4, hostRect.right - w));
    panel.style.left = (left - hostRect.left - 2) + "px";
  }

  function recordRow(rec, isPb) {
    var row = document.createElement("div");
    row.className = "recordsRow" + (isPb ? " pb" : "");
    var when = document.createElement("span");
    when.className = "recordsWhen";
    when.textContent = OJ.fmtRel(rec.acAt);
    var dur = document.createElement("span");
    dur.className = "recordsDur";
    dur.textContent = OJ.fmtDuration(rec.durationMs);
    row.appendChild(when);
    row.appendChild(dur);
    return row;
  }

  function renderRecords(state) {
    if (!els.records || !els.recordsHead || !els.recordsList) return;
    var recs = OJ.problemRecords((state && state.history) || [], problem.key);
    var title = document.createElement("div");
    title.className = "recordsTitle";
    title.textContent = (recs[0] && recs[0].title) || problem.title || problem.pid || "本题";
    els.recordsHead.appendChild(title);
    var meta = document.createElement("div");
    meta.className = "recordsMeta";
    meta.textContent = ((OJ.PLATFORMS[problem.platform] || {}).name || problem.platform) + " · " + (problem.pid || "");
    els.recordsHead.appendChild(meta);
    if (!recs.length) {
      var empty = document.createElement("div");
      empty.className = "recordsEmpty";
      empty.textContent = "还没有 AC 记录";
      els.recordsList.appendChild(empty);
      placeRecords();
      return;
    }
    var best = OJ.personalBest(recs);
    var bestText = document.createElement("div");
    bestText.className = "recordsBest";
    bestText.textContent = recs.length + " 次 AC · 最快 " + (best ? OJ.fmtDuration(best.durationMs) : "–");
    els.recordsHead.appendChild(bestText);
    recs.slice(0, 5).forEach(function (rec) {
      els.recordsList.appendChild(recordRow(rec, best && best.acAt === rec.acAt));
    });
    if (recs.length > 5) {
      var more = document.createElement("div");
      more.className = "recordsEmpty";
      more.textContent = "还有 " + (recs.length - 5) + " 条更早记录";
      els.recordsList.appendChild(more);
    }
    placeRecords();
  }

  function onToggle() {
    if (!timer || timer.status === "idle") {
      send({ type: OJ.Msg.START, problem: problem }).then(function (r) {
        if (r && r.timer) { timer = r.timer; render(); }
      });
      return;
    }
    if (timer.status === "running" || timer.status === "paused") {
      var action = timer.status === "running" ? "pause" : "resume";
      send({ type: OJ.Msg.ACTION, key: problem.key, action: action }).then(function (r) {
        if (r && r.timer) applyTimer(r.timer);
      });
    } else if (timer.status === "ac") redo();
  }

  function closeConfirm() {
    pendingAction = null;
    if (els.confirm) els.confirm.hidden = true;
  }

  /* 动作与确认键共用动作色调；按白名单切换，避免残留上一色。 */
  function applyTone(el, tone) {
    if (!el) return;
    OJ.Timer.actionTones.forEach(function (name) {
      el.classList.toggle(name, tone === name);
    });
  }

  function openConfirm(kind) {
    if (!timer || !els.confirm) return;
    var confirm = OJ.Timer.confirmFor(kind);
    if (!confirm) return;
    pendingAction = kind;
    els.confirmText.textContent = confirm.title + " " + confirm.text;
    applyTone(els.confirmYes, OJ.Timer.actionTone(kind));
    els.confirm.hidden = false;
    els.toast.classList.remove("show");
  }

  function confirmAction() {
    var action = pendingAction;
    closeConfirm();
    if (!action) return;
    send({ type: OJ.Msg.ACTION, key: problem.key, action: action }).then(function (r) {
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
    if (!OJ.supportsAutoCheck(problem.platform)) {
      showNotice("洛谷仅支持手动标记 AC");
      return;
    }
    if (problem.platform === "acwing") {
      var aw = observeAcWingStatus();
      if (aw && aw.accepted) {
        reportAcWingAC();
        return;
      }
      if (aw) {
        showNotice(aw.text ? "尚未发现 AC（当前：" + aw.text + "）" : "尚未发现 AC（页面尚未显示评测结果）");
        return;
      }
    }
    send({ type: OJ.Msg.POLL, key: problem.key, force: true }).then(function (r) {
      showNotice(OJ.Timer.describePoll(r));
      if (r && r.timer) applyTimer(r.timer);
    });
  }

  /* AcWing 提交后不跳页，评测状态直接写在同一页 DOM 里。 */
  function readAcWingStatus() {
    var el = document.querySelector("#submit-code-status-value-id");
    if (!el) return null;
    return String(el.textContent || "").trim();
  }

  /* 首次观察只建立基线；只有从别的状态变成 Accepted 才算新 AC。 */
  function observeAcWingStatus() {
    var text = readAcWingStatus();
    if (text === null) return null;
    var prev = acwingLastStatus;
    acwingLastStatus = text;
    var accepted = OJ.acwingJudgeStatus(text).state === "ac";
    return { text: text, accepted: accepted, fresh: accepted && prev !== text };
  }

  function reportAcWingAC() {
    send({ type: OJ.Msg.AC_FOUND, key: problem.key }).then(function (r) {
      if (r && r.timer) applyTimer(r.timer);
      showNotice("检测到 AC，已结束计时");
    });
  }

  function redo() {
    /* 完成态重做：清空当前计时器，回到未创建计时的状态。 */
    send({ type: OJ.Msg.ACTION, key: problem.key, action: "redo" }).then(function (r) {
      if (r && r.ok) applyTimer(r.timer || null);
    });
  }

  function onReset() {
    openConfirm("reset");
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

    /* 胶囊固定五格：共享动作矩阵决定图标与可用性，不可用按钮保留为按下态。 */
    var ids = ["btnToggle", "btnCheck", "btnMark", "btnReset", "btnClear"];
    OJ.Timer.actionSpecs(timer).forEach(function (spec, index) {
      var el = els[ids[index]];
      if (!el) return;
      el.hidden = false;
      el.disabled = !!spec.disabled;
      applyTone(el, spec.tone || "");
      el.innerHTML = OJ.Icons.action(spec.icon);
      el.title = spec.disabled ? spec.title + "（当前不可用）" : spec.title;
      el.setAttribute("aria-label", el.title);
    });
    if (pendingAction && (!timer || status === "ac" || status === "idle")) closeConfirm();

    els.time.textContent = timer ? OJ.fmtDuration(OJ.elapsedMs(timer)) : "--:--";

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

  /* 牛客竞赛 URL 只有字母题号，页面内联数据里才有数字 problemId。 */
  function detectNativeId(p) {
    if (p && p.platform === "nowcoder" && p.contestId) {
      try {
        var m = document.documentElement.innerHTML.match(/problemId["']?\s*[:=]\s*["']?(\d+)/);
        if (m) return m[1];
      } catch (e) { /* 忽略 */ }
    }
    return p ? p.nativeId : null;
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
        /* 登录后页面会多出一个问候语 h1，题目名在 header 的 lfe-h2 里。 */
        el = document.querySelector("header .lfe-h2") || document.querySelector(".lfe-h2") || document.querySelector("h1");
      } else if (problem.platform === "leetcode") {
        el = document.querySelector('[data-cy="question-title"]') || document.querySelector(".text-title-large") || document.querySelector("h1");
      } else if (problem.platform === "nowcoder") {
        el = document.querySelector(".subject-title") || document.querySelector(".problem-title") || document.querySelector("h1");
      } else if (problem.platform === "acwing") {
        el = document.querySelector(".problem-title") || document.querySelector("h1");
      }
      var raw = [];
      if (el && el.textContent) raw.push(el.textContent);
      raw.push(document.title || "");
      var meta = document.querySelector('meta[property="og:title"]');
      if (meta && meta.content) raw.push(meta.content);
      best = OJ.pickProblemTitle(raw);
    } catch (e) { /* 忽略 */ }
    return best;
  }

  /* LeetCode 等 SPA 切题不会重新注入脚本，URL 变化时主动换题。 */
  function watchForSpaProblem() {
    var href = location.href;
    setInterval(function () {
      if (location.href === href) return;
      href = location.href;
      var next = OJ.parseProblem(href);
      if (!next) return;
      if (next.key === problem.key) {
        problem.url = next.url;
        return;
      }
      closeConfirm();
      problem = next;
      problem.nativeId = detectNativeId(problem) || problem.nativeId;
      problem.title = detectTitle();
      lastPollAt = 0;
      lastShownError = null;
      applyTimer(null);
      send({ type: OJ.Msg.HELLO, problem: problem }).then(function (r) {
        if (r && r.timer) applyTimer(r.timer);
      });
      [900, 2600].forEach(function (delay) {
        setTimeout(function () {
          var t = detectTitle();
          if (t && t !== problem.title) {
            problem.title = t;
            send({ type: OJ.Msg.HELLO, problem: problem });
          }
        }, delay);
      });
    }, 1000);
  }

  /* 从 LeetCode 题库等 SPA 页面点进题目时，脚本不会重新注入。
     先以非题目页启动，URL 出现可识别题目后再挂载胶囊。 */
  function watchForSpaEntry(stopJudge) {
    var href = location.href;
    var iv = setInterval(function () {
      if (location.href === href) return;
      href = location.href;
      var next = OJ.parseProblem(href);
      if (!next) return;
      clearInterval(iv);
      if (stopJudge) stopJudge();
      problem = next;
      start();
    }, 1000);
  }

  function start() {
    OJ.readState().then(function (d) {
      settings = d.settings;
      pollMs = Math.max(5000, (Number(settings.pollSeconds) || 10) * 1000);
      problem.nativeId = detectNativeId(problem) || problem.nativeId;
      problem.title = detectTitle();
      buildUI(d.ui || {});
      applyTimer((d.timers || {})[problem.key] || null);
      if (problem.platform === "acwing") observeAcWingStatus();

      send({ type: OJ.Msg.HELLO, problem: problem }).then(function (r) {
        if (r && r.timer) applyTimer(r.timer);
      });

      [1500, 4000].forEach(function (delay) {
        setTimeout(function () {
          var t = detectTitle();
          if (t && t !== problem.title) {
            problem.title = t;
            send({ type: OJ.Msg.HELLO, problem: problem });
          }
        }, delay);
      });
    }).catch(function () { /* 忽略 */ });

    setInterval(function () {
      if (!timer || (timer.status !== "running" && timer.status !== "paused")) return;
      if (!OJ.supportsAutoCheck(problem.platform)) return;
      if (problem.platform === "acwing") {
        var aw = observeAcWingStatus();
        if (aw) {
          lastPollAt = Date.now();
          if (aw.fresh) reportAcWingAC();
          /* 页面能直接读到评测状态时，不再走会失败的网络轮询。 */
          return;
        }
      }
      if (Date.now() - lastPollAt < pollMs) return;
      lastPollAt = Date.now();
      send({ type: OJ.Msg.POLL, key: problem.key }).then(function (r) {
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

    watchForSpaProblem();

    OJ.ext.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local") return;
      if (changes.settings) {
        settings = OJ.mergeSettings(changes.settings.newValue || {});
        pollMs = Math.max(5000, (Number(settings.pollSeconds) || 10) * 1000);
        applyPillVisibility();
      }
      if (changes.timers) {
        var timers = changes.timers.newValue || {};
        applyTimer(timers[problem.key] || null);
      }
      if (changes.history && panelOpen) {
        OJ.readState().then(function (s) { if (panelOpen) renderRecords(s); }).catch(function () { /* 忽略 */ });
      }
    });
  }

  /* 非题目 OJ 页：不渲染胶囊，只在页面可见时加速当前题目的 AC 检测。
     自动暂停仍由原题目页负责，这里不暂停也不恢复，避免跨标签页互相覆盖。 */
  function watchJudgePage() {
    var platform = OJ.platformFromUrl(window.location.href);
    if (!platform || !OJ.supportsAutoCheck(platform)) return;
    var stopped = false;

    var state = { settings: OJ.mergeSettings(), ui: {}, timers: {} };
    var watchKey = null;
    var timer = null;
    var lastPollAt = 0;

    function pollMs() {
      return Math.max(5000, (Number(state.settings.pollSeconds) || 10) * 1000);
    }

    function sync() {
      var target = OJ.watchTarget(state.ui, state.timers, platform);
      watchKey = target ? target.key : null;
      timer = target ? target.timer : null;
    }

    function poll() {
      if (stopped || document.hidden || !watchKey || !timer || timer.status !== "running") return;
      if (Date.now() - lastPollAt < pollMs()) return;
      lastPollAt = Date.now();
      var key = watchKey;
      OJ.Msg.send({ type: OJ.Msg.POLL, key: key }).then(function (r) {
        if (r && r.state === "idle" && watchKey === key) {
          watchKey = null;
          timer = null;
        }
      });
    }

    OJ.readState().then(function (st) {
      if (stopped) return;
      state = st;
      sync();
      poll();
    }).catch(function () { /* 忽略 */ });

    OJ.ext.storage.onChanged.addListener(function (changes, area) {
      if (stopped || area !== "local") return;
      if (!changes.settings && !changes.ui && !changes.timers) return;
      if (changes.settings) state.settings = OJ.mergeSettings(changes.settings.newValue || {});
      if (changes.ui) state.ui = changes.ui.newValue || {};
      if (changes.timers) state.timers = changes.timers.newValue || {};
      sync();
      poll();
    });

    var iv = setInterval(poll, 2000);

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) poll();
    });

    return function stop() {
      stopped = true;
      clearInterval(iv);
    };
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      var mins = Number(settings.autoPauseMinutes) || 0;
      if (mins > 0 && timer && timer.status === "running") {
        clearTimeout(hiddenTimeout);
        hiddenTimeout = setTimeout(function () {
          if (document.hidden) send({ type: OJ.Msg.ACTION, key: problem.key, action: "autopause" });
        }, mins * 60000);
      }
    } else {
      clearTimeout(hiddenTimeout);
      if (timer && timer.status === "paused" && timer.pausedBy === "auto") {
        send({ type: OJ.Msg.ACTION, key: problem.key, action: "resume" });
      }
    }
  });

  function boot() {
    if (problem) {
      start();
      return;
    }
    watchForSpaEntry(watchJudgePage());
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
