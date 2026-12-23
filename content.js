/* OJ Timer — 页面注入：题目页胶囊、SPA 换题延迟挂载、非题目 OJ 页的 AC 轮询。 */
(function () {
  "use strict";
  if (window.__OJ_TIMER_ACTIVE__) return;
  window.__OJ_TIMER_ACTIVE__ = true;

  var problem = OJ.parseProblem(window.location.href);
  if (!OJ.ext || !OJ.ext.runtime || !OJ.ext.runtime.id) return;

  var CSS = OJ.ContentUI.CSS;
  var HTML = OJ.ContentUI.HTML;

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

  /* vjudge 页面不跑自动检测：AtCoder/AcWing 的取数依赖同源页面，vjudge 上拿不到，统一手动标记。 */
  function canAutoCheck() {
    return Boolean(problem) && problem.host !== "vjudge" && OJ.supportsAutoCheck(problem.platform);
  }

  /* background 返回的题目标识可能已被归一化（vjudge ↔ 源站、Codeforces 跨赛同题），以它为准。 */
  function adoptHello(r) {
    if (r && r.problem && problem) {
      ["key", "platform", "pid", "nativeId", "contestId", "index", "title", "url"].forEach(function (k) {
        var v = r.problem[k];
        if (v != null && v !== "") problem[k] = v;
      });
    }
    if (r && r.key && problem && r.key !== problem.key) problem.key = r.key;
    if (r && r.timer) applyTimer(r.timer);
  }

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
      /* background 解析出跨站/跨赛别名后把归一化后的 key 推过来。 */
      if (msg && msg.type === OJ.Msg.ALIAS) {
        if (problem && msg.key && msg.key !== problem.key) {
          problem.key = msg.key;
          /* 只读一次状态，避免在后台搬记录之前又自动开一份计时器。 */
          send({ type: OJ.Msg.STATE, key: problem.key }).then(function (r) {
            if (r && r.timer) applyTimer(r.timer);
            else render();
          });
        }
        return false;
      }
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
    OJ.i18n.apply(rootEl);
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
    /* 每次重绘都从空容器开始，history 变化时替换而不是追加。 */
    els.recordsHead.textContent = "";
    els.recordsList.textContent = "";
    var recs = OJ.problemRecords((state && state.history) || [], problem.key);
    var cur = state && state.ui && state.ui.current;
    var curHere = cur && cur.key === problem.key ? cur : null;
    var shownPlatform = (recs[0] && recs[0].platform) || (curHere && curHere.platform) || problem.platform;
    var shownPid = (recs[0] && recs[0].pid) || (curHere && curHere.pid) || problem.pid;
    var title = document.createElement("div");
    title.className = "recordsTitle";
    title.textContent = (recs[0] && recs[0].title) || (curHere && curHere.title) || problem.title || problem.pid || OJ.i18n.t("本题");
    els.recordsHead.appendChild(title);
    var meta = document.createElement("div");
    meta.className = "recordsMeta";
    meta.textContent = ((OJ.PLATFORMS[shownPlatform] || {}).name || shownPlatform) + " · " + (shownPid || "");
    els.recordsHead.appendChild(meta);
    if (!recs.length) {
      var empty = document.createElement("div");
      empty.className = "recordsEmpty";
      empty.textContent = OJ.i18n.t("还没有 AC 记录");
      els.recordsList.appendChild(empty);
      placeRecords();
      return;
    }
    var best = OJ.personalBest(recs);
    var bestText = document.createElement("div");
    bestText.className = "recordsBest";
    bestText.textContent = OJ.i18n.t("{n} 次 AC · 最快 {time}", { n: recs.length, time: best ? OJ.fmtDuration(best.durationMs) : "–" });
    els.recordsHead.appendChild(bestText);
    recs.slice(0, 5).forEach(function (rec) {
      els.recordsList.appendChild(recordRow(rec, best && best.acAt === rec.acAt));
    });
    if (recs.length > 5) {
      var more = document.createElement("div");
      more.className = "recordsEmpty";
      more.textContent = OJ.i18n.tp("还有 {n} 条更早记录", recs.length - 5, { n: recs.length - 5 });
      els.recordsList.appendChild(more);
    }
    placeRecords();
  }

  function onToggle() {
    if (!timer || timer.status === "idle") {
      send({ type: OJ.Msg.START, problem: problem }).then(function (r) {
        if (r && r.key && r.key !== problem.key) problem.key = r.key;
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
        showNotice(OJ.i18n.t("已取消本次计时"));
      } else if (r && r.timer) {
        applyTimer(r.timer);
      }
    });
  }

  function onCheck() {
    if (!timer) return;
    if (!canAutoCheck()) {
      showNotice(problem.platform === "luogu" ? OJ.i18n.t("洛谷仅支持手动标记 AC") : OJ.i18n.t("该平台仅支持手动标记 AC"));
      return;
    }
    if (problem.platform === "acwing") {
      var aw = observeAcWingStatus();
      if (aw && aw.accepted) {
        reportAcWingAC();
        return;
      }
      if (aw) {
        showNotice(aw.text ? OJ.i18n.t("尚未发现 AC（当前：{text}）", { text: aw.text }) : OJ.i18n.t("尚未发现 AC（页面尚未显示评测结果）"));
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
      showNotice(OJ.i18n.t("检测到 AC，已结束计时"));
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

  function platformShort(platform) {
    var p = OJ.PLATFORMS[platform || problem.platform];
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
      el.title = spec.disabled ? spec.title + OJ.i18n.t("（当前不可用）") : spec.title;
      el.setAttribute("aria-label", el.title);
    });
    if (pendingAction && (!timer || status === "ac" || status === "idle")) closeConfirm();

    els.time.textContent = timer ? OJ.fmtDuration(OJ.elapsedMs(timer)) : "--:--";

    /* 题目与状态不再占胶囊空间，收进悬停提示。 */
    var tipPlatform = timer ? (timer.displayPlatform || timer.platform || problem.platform) : problem.platform;
    var tipPid = timer ? (timer.displayPid || timer.pid || problem.pid) : problem.pid;
    var tip = [];
    if (!timer || status === "idle") tip.push(OJ.i18n.t("未开始"));
    else if (status === "ac") tip.push("AC · " + platformShort(tipPlatform) + " " + tipPid);
    else if (status === "paused") tip.push(timer.pausedBy === "auto" ? OJ.i18n.t("自动暂停") : OJ.i18n.t("已暂停"));
    else tip.push(platformShort(tipPlatform) + " · " + tipPid);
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
    showNotice(OJ.i18n.t("已完成 · {duration} · 已记录", { duration: OJ.fmtDuration(t.durationMs) }), 5200);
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
      if (problem.host === "vjudge") {
        /* vjudge 题页是 JS 渲染的壳，标题常只留在 document.title / og:title 里。 */
        el = document.querySelector(".problem-title") || document.querySelector("h3") || document.querySelector("h2");
      } else if (problem.host === "luogu") {
        /* 洛谷远程题页（如 CF1000A / AT_abc123_a）沿用洛谷标题元素，但 key 已归到源站平台。 */
        el = document.querySelector("header .lfe-h2") || document.querySelector(".lfe-h2") || document.querySelector("h1");
      } else if (problem.platform === "codeforces") {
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
      best = OJ.normalizeProblemTitle(OJ.pickProblemTitle(raw), problem.platform, problem.index);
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
      send({ type: OJ.Msg.HELLO, problem: problem }).then(adoptHello);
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

      send({ type: OJ.Msg.HELLO, problem: problem }).then(adoptHello);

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
      if (!canAutoCheck()) return;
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
        if (r.ok === false) msg = OJ.i18n.t("AC 检测失败：{error}", { error: r.error || OJ.i18n.t("未知错误") });
        else if (r.state === "unconfigured") msg = OJ.i18n.t("{message}，无法自动检测 AC", { message: r.message || OJ.i18n.t("该平台未配置账号") });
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
        var prevLocale = OJ.i18n.locale();
        OJ.i18n.setPreference(settings.language);
        pollMs = Math.max(5000, (Number(settings.pollSeconds) || 10) * 1000);
        applyPillVisibility();
        if (OJ.i18n.locale() !== prevLocale && rootEl) {
          OJ.i18n.apply(rootEl);
          render();
          if (pendingAction) {
            var conf = OJ.Timer.confirmFor(pendingAction);
            if (conf) els.confirmText.textContent = conf.title + " " + conf.text;
          }
          if (panelOpen) {
            OJ.readState().then(function (s) {
              if (panelOpen) renderRecords(s);
            }).catch(function () { /* 忽略 */ });
          }
        }
      }
      if (changes.timers) {
        var timers = changes.timers.newValue || {};
        applyTimer(timers[problem.key] || null);
      }
      if ((changes.timers || changes.history) && panelOpen) {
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
