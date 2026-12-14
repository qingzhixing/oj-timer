/* OJ Timer — popup：AE 终端式面板、当前题目、分平台页、设置、AC 历史与导出。 */
(function () {
  "use strict";

  var ext = OJ.ext;
  var REPO_URL = "https://github.com/qingzhixing/oj-timer";
  var VERSION_FILES = [
    "https://raw.githubusercontent.com/qingzhixing/oj-timer/main/version.json",
    "https://cdn.jsdelivr.net/gh/qingzhixing/oj-timer@main/version.json"
  ];
  var RELEASES_URL = REPO_URL + "/releases/latest";
  var REPORT_URL = REPO_URL + "/issues/new/choose";
  var state = {
    timers: {},
    history: [],
    settings: OJ.mergeSettings(),
    ui: {},
    sync: OJ.SYNC_DEFAULTS,
    hasToken: false
  };
  var live = [];
  var editing = null;
  var pendingRender = false;
  var pendingPatch = null;
  var saveTimer = null;
  var toastTimer = null;
  var currentView = "now";
  var currentPlatform = "codeforces";
  var expandedRow = null;
  var statsPlatform = "all";
  var statsSince = 10080;
  var statsBound = false;
  var confirmKind = null;
  var actionPending = null;
  var actionReturnFocus = null;
  var backupKind = null;
  var backupReturnFocus = null;
  var syncBusy = false;
  var dragPlatform = null;
  var dragStartOrder = null;
  var dragDropped = false;
  var chipDragAt = 0;

  /* 动作图标统一来自 OJ.Icons，popup 不再维护第二份 SVG。 */

  /* 计时文字统一用界面无衬线字体，不再使用点阵字形。 */
  function setTime(el, text, color) {
    if (!el) return;
    el.textContent = text;
    if (color) el.style.color = color;
  }

  function $(id) { return document.getElementById(id); }

  var send = OJ.Msg.send;

  function load(syncActive) {
    var start = syncActive === true ? send({ type: OJ.Msg.SYNC_ACTIVE }) : Promise.resolve(null);
    return start.then(function () {
      return Promise.all([
        OJ.readState(),
        send({ type: OJ.Msg.SYNC_STATUS })
      ]);
    }).then(function (res) {
      var d = res[0] || {};
      var info = res[1] || {};
      state.timers = d.timers;
      state.history = d.history;
      state.settings = d.settings;
      state.ui = d.ui;
      state.sync = d.sync || OJ.SYNC_DEFAULTS;
      state.hasToken = !!(info && info.hasToken);
      render();
    }).catch(function () { /* 忽略 */ });
  }

  function iconBtn(kind, label, handler) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ic";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.innerHTML = OJ.Icons.action(kind);
    b.addEventListener("click", function (event) {
      event.stopPropagation();
      handler(event);
    });
    return b;
  }

  /* 用时编辑：弹窗内三列滚轮 + 时/分/秒三个输入框；编辑期间暂停整页重绘。
     滚轮行高与 popup.css 的 .timeWheelItem 保持一致。 */
  var TIME_ITEM_H = 32;
  var timeWheels = null;
  var timeWheelMute = 0;
  var timeReturnFocus = null;

  function timeTwo(n) { return n < 10 ? "0" + n : String(n); }

  function timeParts(ms) {
    var total = Math.floor(Math.max(0, Math.min(OJ.MAX_DURATION_MS, Number(ms) || 0)) / 1000);
    return { h: Math.floor(total / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
  }

  function timeMs(parts) {
    return (parts.h * 3600 + parts.m * 60 + parts.s) * 1000;
  }

  function timeFieldEls() {
    return [$("timeHour"), $("timeMinute"), $("timeSecond")];
  }

  function writeTimeFields(parts) {
    var els = timeFieldEls();
    var values = [parts.h, parts.m, parts.s];
    els.forEach(function (el, i) { el.value = timeTwo(values[i]); });
  }

  function readTimeFields() {
    var els = timeFieldEls();
    var max = [99, 59, 59];
    var keys = ["h", "m", "s"];
    var parts = {};
    for (var i = 0; i < 3; i++) {
      var raw = els[i].value.trim();
      if (!/^\d{1,2}$/.test(raw) || Number(raw) > max[i]) return { bad: els[i] };
      parts[keys[i]] = Number(raw);
    }
    return parts;
  }

  /* 三列滚轮只建一次；每列是 spinbutton，鼠标滚动、触控与方向键共用同一套状态。 */
  function buildTimeWheels() {
    if (timeWheels) return;
    timeWheels = {
      els: {},
      items: {},
      rails: {},
      railInners: {},
      railProgrammatic: {},
      railUser: {},
      selected: { h: -1, m: -1, s: -1 },
      max: { h: 99, m: 59, s: 59 }
    };
    [["h", "wheelH"], ["m", "wheelM"], ["s", "wheelS"]].forEach(function (def) {
      var key = def[0];
      var el = $(def[1]);
      var max = timeWheels.max[key];
      var frag = document.createDocumentFragment();
      var items = [];
      for (var i = 0; i <= max; i++) {
        var item = document.createElement("div");
        item.className = "timeWheelItem";
        item.textContent = timeTwo(i);
        item.setAttribute("aria-hidden", "true");
        frag.appendChild(item);
        items.push(item);
      }
      el.appendChild(frag);
      el.addEventListener("scroll", function () { onTimeWheelScroll(key); }, { passive: true });
      el.addEventListener("keydown", function (event) { onTimeWheelKey(event, key); });
      timeWheels.els[key] = el;
      timeWheels.items[key] = items;
      var rail = el.parentNode.querySelector(".timeRail");
      var inner = rail ? rail.querySelector(".timeRailInner") : null;
      timeWheels.rails[key] = rail;
      timeWheels.railInners[key] = inner;
      if (rail && inner) bindTimeRail(key, rail);
    });
  }

  function syncTimeRailSize(key) {
    var wheel = timeWheels.els[key];
    var rail = timeWheels.rails[key];
    var inner = timeWheels.railInners[key];
    if (!wheel || !rail || !inner || !rail.clientHeight) return;
    var height = wheel.scrollHeight + Math.max(0, rail.clientHeight - wheel.clientHeight);
    inner.style.height = Math.max(1, height) + "px";
  }

  function syncTimeRailSizes() {
    ["h", "m", "s"].forEach(syncTimeRailSize);
  }

  function syncTimeRail(key) {
    var wheel = timeWheels.els[key];
    var rail = timeWheels.rails[key];
    if (!wheel || !rail) return;
    var wMax = wheel.scrollHeight - wheel.clientHeight;
    var rMax = rail.scrollHeight - rail.clientHeight;
    timeWheels.railProgrammatic[key] = Date.now();
    rail.scrollTop = wMax > 0 ? wheel.scrollTop / wMax * rMax : 0;
  }

  function syncTimeRails() {
    ["h", "m", "s"].forEach(syncTimeRail);
  }

  function bindTimeRail(key, rail) {
    rail.addEventListener("scroll", function () {
      if (Date.now() - (timeWheels.railProgrammatic[key] || 0) < 120) return;
      timeWheels.railUser[key] = Date.now();
      var wheel = timeWheels.els[key];
      var wMax = wheel.scrollHeight - wheel.clientHeight;
      var rMax = rail.scrollHeight - rail.clientHeight;
      var target = rMax > 0 ? rail.scrollTop / rMax * wMax : 0;
      if (Math.abs(wheel.scrollTop - target) > 0.5) wheel.scrollTop = target;
    }, { passive: true });
  }

  function readTimeWheels() {
    var out = {};
    ["h", "m", "s"].forEach(function (key) {
      var idx = Math.round(timeWheels.els[key].scrollTop / TIME_ITEM_H);
      out[key] = Math.max(0, Math.min(timeWheels.max[key], idx));
    });
    return out;
  }

  function paintTimeWheels(parts) {
    ["h", "m", "s"].forEach(function (key) {
      var items = timeWheels.items[key];
      var prev = timeWheels.selected[key];
      if (prev >= 0 && prev < items.length) items[prev].classList.remove("on");
      var idx = parts[key];
      if (idx >= 0 && idx < items.length) {
        items[idx].classList.add("on");
        timeWheels.els[key].setAttribute("aria-valuenow", String(idx));
      }
      timeWheels.selected[key] = idx;
    });
  }

  function hideTimeError() {
    var el = $("timeError");
    if (el) el.hidden = true;
  }

  function showTimeError() {
    var el = $("timeError");
    if (!el) return;
    el.textContent = "格式不正确：时、分、秒各输入两位数，上限 99:59:59。";
    el.hidden = false;
  }

  function syncTimeFields() {
    if (!timeWheels) return;
    writeTimeFields(timeWheels.selected);
  }

  /* 程序化滚动会触发 scroll 事件，短时间内忽略，避免输入框被回写。 */
  function moveTimeWheels(parts) {
    if (!timeWheels) return;
    timeWheelMute++;
    ["h", "m", "s"].forEach(function (key) {
      timeWheels.els[key].scrollTop = parts[key] * TIME_ITEM_H;
    });
    paintTimeWheels(parts);
    syncTimeFields();
    syncTimeRails();
    hideTimeError();
    setTimeout(function () { timeWheelMute = Math.max(0, timeWheelMute - 1); }, 140);
  }

  /* 滚动事件本身已按帧合并，直接读取位置即可；再套 rAF 会让隐藏页与无头测试延迟更新。 */
  function onTimeWheelScroll(key) {
    if (timeWheelMute || !timeWheels) return;
    var parts = readTimeWheels();
    paintTimeWheels(parts);
    syncTimeFields();
    if (Date.now() - (timeWheels.railUser[key] || 0) > 120) syncTimeRail(key);
    hideTimeError();
  }

  function onTimeWheelKey(event, key) {
    if (!timeWheels) return;
    var next = timeWheels.selected[key] < 0 ? 0 : timeWheels.selected[key];
    if (event.key === "ArrowUp") next--;
    else if (event.key === "ArrowDown") next++;
    else if (event.key === "PageUp") next -= 5;
    else if (event.key === "PageDown") next += 5;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = timeWheels.max[key];
    else return;
    event.preventDefault();
    event.stopPropagation();
    next = Math.max(0, Math.min(timeWheels.max[key], next));
    var parts = readTimeWheels();
    parts[key] = next;
    moveTimeWheels(parts);
  }

  function closeTimeEditor(commit, ms) {
    var current = editing;
    if (!current || current.done) return;
    current.done = true;
    editing = null;
    $("timeEditor").hidden = true;
    hideTimeError();
    if (timeReturnFocus && document.contains(timeReturnFocus)) timeReturnFocus.focus();
    timeReturnFocus = null;
    if (!commit) {
      if (pendingRender) { pendingRender = false; render(); }
      return;
    }
    if (current.el && document.contains(current.el)) {
      current.el.classList.remove("editing");
      current.el.textContent = OJ.fmtDuration(ms);
    }
    Promise.resolve(current.save(ms)).catch(function () { load(); });
  }

  function submitTimeEdit() {
    var parts = readTimeFields();
    if (parts.bad) {
      showTimeError();
      parts.bad.focus();
      parts.bad.select();
      return;
    }
    closeTimeEditor(true, timeMs(parts));
  }

  function beginEditTime(el, ms, save) {
    if (editing || typeof save !== "function") return;
    buildTimeWheels();
    var value = Math.max(0, Math.min(OJ.MAX_DURATION_MS, Math.floor(Number(ms) || 0)));
    editing = { el: el || null, save: save, originalMs: value, done: false };
    timeReturnFocus = document.activeElement;
    var box = $("timeEditor");
    hideTimeError();
    box.hidden = false;
    timeWheelMute = 0;
    syncTimeRailSizes();
    moveTimeWheels(timeParts(value));
  }

  function bindTimeEditor() {
    buildTimeWheels();
    timeFieldEls().forEach(function (input) {
      input.addEventListener("input", function () {
        var digits = input.value.replace(/\D/g, "").slice(0, 2);
        if (digits !== input.value) input.value = digits;
        hideTimeError();
      });
      input.addEventListener("change", function () {
        var parts = readTimeFields();
        if (!parts.bad) moveTimeWheels(parts);
      });
      input.addEventListener("focus", function () { input.select(); });
      input.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          submitTimeEdit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeTimeEditor(false);
        }
      });
    });
    $("timeApply").addEventListener("click", submitTimeEdit);
    $("timeCancel").addEventListener("click", function () { closeTimeEditor(false); });
    $("timeEditor").addEventListener("click", function (event) {
      if (event.target === this) closeTimeEditor(false);
    });
  }

  function saveTimerElapsed(key, ms) {
    return send({ type: OJ.Msg.EDIT_TIMER, key: key, elapsedMs: ms }).then(function (r) {
      flash(r && r.ok ? "已更新用时" : "保存用时失败");
      load();
    });
  }

  function saveHistoryElapsed(h, ms) {
    return send({
      type: OJ.Msg.EDIT_HISTORY, key: h.key, acAt: h.acAt, durationMs: ms
    }).then(function (r) {
      flash(r && r.ok ? "已更新记录用时" : "保存用时失败");
      load();
    });
  }

  function emptyBox(text) {
    var el = document.createElement("div");
    el.className = "empty";
    el.textContent = text;
    return el;
  }

  function durationColor(status) {
    if (status === "paused") return "#5f6274";
    return status === "ac" ? "#f0e6ff" : "#fcfcfc";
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

  function problemSnapshot(p) {
    return {
      key: p.key, platform: p.platform, pid: p.pid, nativeId: p.nativeId,
      contestId: p.contestId, index: p.index, title: p.title, url: p.url
    };
  }

  function runTimerSpec(t, spec, options) {
    options = options || {};
    if (!spec || spec.disabled) return Promise.resolve(null);
    if (!t && spec.type !== "start") return Promise.resolve(null);
    var p;
    if (spec.type === "start") {
      var problem = t ? problemSnapshot(t) : options.problem;
      if (!problem) return Promise.resolve(null);
      p = send({ type: "start", problem: problem });
    } else if (spec.type === "poll") {
      p = send({ type: "poll", key: t.key, force: true }).then(function (r) {
        flash(OJ.Timer.describePoll(r));
        return r;
      });
    } else {
      p = send({ type: "action", key: t.key, action: spec.action }).then(function (r) {
        if (spec.action === "remove" && options.flashRemove) {
          flash(r && r.ok ? "已删除计时" : "删除失败");
        }
        if (spec.action === "markac" && options.flashMarkac && r && r.ok !== false) {
          flash("已完成 · 已写入记录");
        }
        return r;
      });
    }
    return p.then(function () { return load(); });
  }

  function actionButton(spec, handler) {
    var title = spec.disabled ? spec.title + "（当前不可用）" : spec.title;
    var btn = textBtn(spec.label, title, function () { handler(spec); }, spec.danger);
    btn.disabled = !!spec.disabled;
    btn.setAttribute("data-action", spec.action || spec.type);
    return btn;
  }

  function renderActionBar(container, t, ids, handler) {
    if (!container) return;
    container.textContent = "";
    OJ.Timer.actionSpecs(t).forEach(function (spec, index) {
      var btn = actionButton(spec, handler);
      if (ids && ids[index]) btn.id = ids[index];
      container.appendChild(btn);
    });
  }

  function problemRow(className, status, key, url) {
    var row = document.createElement("div");
    row.className = className;
    row.dataset.status = status;
    if (key) row.dataset.key = key;
    if (url) {
      row.title = "打开题目";
      row.addEventListener("click", function () { ext.tabs.create({ url: url }); });
    }
    return row;
  }

  function problemGrow(titleText, titleAttr, subText, subTitle) {
    var grow = document.createElement("div");
    grow.className = "grow";
    var title = document.createElement("div");
    title.className = "title";
    title.textContent = titleText || "";
    if (titleAttr) title.title = titleAttr;
    var sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = subText || "";
    if (subTitle) sub.title = subTitle;
    grow.appendChild(title);
    grow.appendChild(sub);
    return grow;
  }

  function durationEl(ms, status) {
    var dur = document.createElement("div");
    dur.className = "dur";
    dur.dataset.status = status;
    setTime(dur, OJ.fmtDuration(ms), durationColor(status));
    dur.addEventListener("click", function (event) { event.stopPropagation(); });
    return dur;
  }

  function openNowConfirm(action) {
    var confirm = OJ.Timer.confirmFor(action);
    if (!confirm) return;
    confirmKind = action;
    $("nowConfirmText").textContent = confirm.title + " " + confirm.text;
    $("nowConfirm").hidden = false;
    $("nowConfirmYes").focus();
  }

  function requestNowAction(spec) {
    var cur = state.ui && state.ui.current;
    var t = cur && state.timers[cur.key];
    if (!cur || !spec || spec.disabled) return;
    if (spec.type === "start") {
      runTimerSpec(t, spec, { problem: problemSnapshot(cur) });
      return;
    }
    if (spec.action === "redo") {
      runTimerSpec(t, spec);
      return;
    }
    if (OJ.Timer.confirmFor(spec.action)) {
      if (t) openNowConfirm(spec.action);
      return;
    }
    runTimerSpec(t, spec, { flashMarkac: true });
  }

  function closeActionConfirm(restoreFocus) {
    $("actionConfirm").hidden = true;
    actionPending = null;
    var back = actionReturnFocus;
    actionReturnFocus = null;
    if (restoreFocus && back && document.contains(back)) back.focus();
  }

  function openActionConfirm(t, spec, options) {
    var confirm = OJ.Timer.confirmFor(spec.action);
    if (!confirm || !t) return;
    actionPending = { key: t.key, spec: spec, options: options || {} };
    actionReturnFocus = document.activeElement;
    $("actionConfirmTitle").textContent = confirm.title || "确认操作";
    $("actionConfirmText").textContent = confirm.text;
    $("actionConfirm").hidden = false;
    $("actionConfirmYes").focus();
  }

  function requestTimerAction(t, spec, options) {
    if (!spec || spec.disabled) return;
    if (!t && spec.type !== "start") return;
    if (spec.type === "start" || spec.action === "redo") {
      runTimerSpec(t, spec, options);
      return;
    }
    if (OJ.Timer.confirmFor(spec.action)) {
      openActionConfirm(t, spec, options);
      return;
    }
    runTimerSpec(t, spec, options);
  }

  function activeRow(t, showPlatform) {
    var row = problemRow("item", t.status, t.key, t.url);
    var platform = showPlatform ? ((OJ.PLATFORMS[t.platform] || {}).name || t.platform) + " · " : "";
    var note = t.lastError ? " · 检测异常" : "";
    var sub = platform + t.pid + " · " + OJ.Timer.statusText(t).replace("，已暂停", "") + note;
    if (t.lastError) sub += "：" + t.lastError;
    row.appendChild(problemGrow(t.title || t.pid,
      t.pid + (t.title ? " · " + t.title : ""), sub, t.lastError || ""));

    var dur = durationEl(OJ.elapsedMs(t), t.status);
    var durLine = document.createElement("div");
    durLine.className = "durLine";
    durLine.appendChild(dur);
    if (t.status !== "idle") {
      live.push({ key: t.key, el: dur });
      var editTime = iconBtn("edit", "编辑这条计时的用时", function () {
        beginEditTime(dur, OJ.elapsedMs(t), function (ms) { return saveTimerElapsed(t.key, ms); });
      });
      editTime.setAttribute("data-edit-active", t.key);
      durLine.appendChild(editTime);
    }

    var ops = document.createElement("div");
    ops.className = "ops";
    renderActionBar(ops, t, null, function (spec) {
      requestTimerAction(t, spec, { flashRemove: true, flashMarkac: true });
    });
    row.appendChild(durLine);
    row.appendChild(ops);
    return row;
  }

  function isExpanded(h) {
    return !!expandedRow && expandedRow.key === h.key && expandedRow.acAt === h.acAt;
  }

  function expandedRowValid() {
    if (!expandedRow) return false;
    var records = OJ.problemRecords(state.history, expandedRow.key);
    for (var i = 0; i < records.length; i++) {
      if (records[i].acAt === expandedRow.acAt) return true;
    }
    return false;
  }

  function histRow(h, idx) {
    var row = problemRow("item hist", "ac", h.key, h.url);
    var platform = (OJ.PLATFORMS[h.platform] || {}).name || h.platform;
    var sub = platform + " · " + h.pid + " · " + OJ.fmtRel(h.acAt) + (h.manual ? " · 手动标记" : "");
    row.appendChild(problemGrow(h.title || h.pid,
      h.pid + (h.title ? " · " + h.title : ""), sub));

    var dur = durationEl(h.durationMs, "ac");
    row.appendChild(dur);

    var ops = document.createElement("div");
    ops.className = "ops";
    var entry = idx && idx[h.key];
    if (entry && entry.count > 1) {
      var more = document.createElement("button");
      more.type = "button";
      more.className = "ic histMore";
      more.setAttribute("data-key", h.key);
      more.setAttribute("aria-expanded", isExpanded(h) ? "true" : "false");
      more.setAttribute("aria-label", "展开同题历史");
      more.title = "同题已 AC " + entry.count + " 次";
      more.textContent = entry.count + " 次";
      more.addEventListener("click", function (event) {
        event.stopPropagation();
        expandedRow = isExpanded(h) ? null : { key: h.key, acAt: h.acAt };
        renderHistory();
      });
      ops.appendChild(more);
    }
    var editBtn = iconBtn("edit", "编辑这条记录的用时", function () {
      beginEditTime(dur, h.durationMs, function (ms) { return saveHistoryElapsed(h, ms); });
    });
    editBtn.setAttribute("data-edit-history", h.key);
    ops.appendChild(editBtn);
    ops.appendChild(iconBtn("trash", "删除这条记录", function () {
      send({ type: "removeHistory", key: h.key, acAt: h.acAt }).then(function (r) {
        flash(r && r.ok ? "已删除记录" : "删除失败");
        load();
      });
    }));
    row.appendChild(ops);
    return row;
  }

  /* 同题历史：该题最近 10 条，PB 一条带标记；编辑/删除后整页重绘。 */
  function histSubRow(rec, isPB) {
    var row = document.createElement("div");
    row.className = "histSubRow";
    row.setAttribute("data-ac-at", String(rec.acAt));
    var when = document.createElement("span");
    when.className = "histSubWhen";
    when.textContent = OJ.fmtRel(rec.acAt, Date.now());
    row.appendChild(when);
    var spacer = document.createElement("span");
    spacer.className = "histSubGap";
    row.appendChild(spacer);
    var dur = durationEl(rec.durationMs, "ac");
    dur.title = "用时" + OJ.fmtDuration(rec.durationMs);
    row.appendChild(dur);
    if (isPB) {
      var tag = document.createElement("span");
      tag.className = "pbTag";
      tag.textContent = "PB";
      tag.title = "本题历史最快";
      row.appendChild(tag);
    }
    var edit = iconBtn("edit", "编辑这条记录的用时", function () {
      beginEditTime(dur, rec.durationMs, function (ms) { return saveHistoryElapsed(rec, ms); });
    });
    row.appendChild(edit);
    row.appendChild(iconBtn("trash", "删除这条记录", function () {
      send({ type: "removeHistory", key: rec.key, acAt: rec.acAt }).then(function (r) {
        flash(r && r.ok ? "已删除记录" : "删除失败");
        load();
      });
    }));
    return row;
  }

  function histSubPanel(key) {
    var box = document.createElement("div");
    box.className = "histSub";
    var records = OJ.problemRecords(state.history, key);
    var best = OJ.personalBest(records);
    var shown = records.slice(0, 10);
    shown.forEach(function (rec) {
      box.appendChild(histSubRow(rec, best === rec));
    });
    if (records.length > shown.length) {
      var rest = document.createElement("p");
      rest.className = "histSubMore";
      rest.textContent = "还有 " + (records.length - shown.length) + " 条更早记录";
      box.appendChild(rest);
    }
    return box;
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
    $("nowState").textContent = OJ.Timer.statusText(t);
    $("nowState").dataset.status = t ? t.status : "idle";

    var status = t ? t.status : "idle";
    var nowEl = $("nowClock");
    nowEl.dataset.status = status;
    setTime(nowEl, t ? OJ.fmtDuration(OJ.elapsedMs(t)) : "--:--", durationColor(status));
    var openEl = $("nowOpen");
    if (openEl) openEl.hidden = !cur.url;
    var editable = !!t && (status === "running" || status === "paused");
    nowEl.classList.toggle("editable", editable);
    nowEl.tabIndex = editable ? 0 : -1;
    if (editable) {
      nowEl.setAttribute("role", "button");
      nowEl.title = "点击编辑当前用时";
    } else {
      nowEl.removeAttribute("role");
      nowEl.removeAttribute("title");
    }
    if (t && t.status === "running") live.push({ key: t.key, el: nowEl });

    /* 大计时器、列表与胶囊共用同一份五键规格；按钮顺序固定，只在状态变化时重建。 */
    renderActionBar($("nowActions"), t, ["nowToggle", "nowCheck", "nowMark", "nowReset", "nowClear"],
      requestNowAction);
    /* 完成态五键固定，首格为“重做”，其余禁用。 */
    if (confirmKind && (!t || status === "ac" || status === "idle")) closeConfirm();
  }

  function renderPlatform(p) {
    var active = OJ.activeTimers(state.timers).filter(function (t) { return t.platform === p; });
    var hist = state.history.filter(function (h) { return h.platform === p; }).slice(0, 20);

    var list = $("ojActive-" + p);
    list.textContent = "";
    $("ojActiveHint-" + p).textContent = active.length ? active.length + " 个" : "";
    if (!active.length) list.appendChild(emptyBox("这个平台还没有计时器"));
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

  /* 设置里的 OJ 开关只影响入口与自动计时，已有记录/计时数据保留。 */
  function syncPlatformVisibility() {
    var ids = OJ.enabledPlatformIds(state.settings);
    var any = ids.length > 0;
    Object.keys(OJ.PLATFORMS).forEach(function (p) {
      var on = ids.indexOf(p) >= 0;
      var chip = $("pchip-" + p);
      if (chip) chip.hidden = !on;
      var pane = $("platformPane-" + p);
      if (pane && !on) pane.hidden = true;
    });
    var nav = $("platformNav");
    if (nav) nav.hidden = !any;
    var empty = $("platformEmpty");
    if (empty) empty.hidden = any;
    if (!any) {
      currentPlatform = null;
      var box = $("platformPanes");
      if (box) box.scrollTop = 0;
      return;
    }
    if (ids.indexOf(currentPlatform) < 0) {
      currentPlatform = ids[0];
      showPlatform(currentPlatform);
    } else if (!document.querySelector(".pchip.active")) {
      showPlatform(currentPlatform);
    }
  }

  function renderHistory() {
    var idx = OJ.problemIndex(state.history);
    if (!expandedRowValid()) expandedRow = null;

    var active = OJ.activeTimers(state.timers);
    var activeList = $("activeList");
    activeList.textContent = "";
    $("activeHint").textContent = active.length ? active.length + " 个" : "";
    if (!active.length) {
      activeList.appendChild(emptyBox("还没有解题计时"));
    } else {
      active.forEach(function (t) { activeList.appendChild(activeRow(t, true)); });
    }

    var list = $("histList");
    list.textContent = "";
    var hist = state.history.slice(0, 40);
    $("histHint").textContent = state.history.length ? state.history.length + " 条" : "";
    if (!hist.length) {
      list.appendChild(emptyBox("还没有记录，先去 AC 一题吧"));
      return;
    }
    hist.forEach(function (h) {
      list.appendChild(histRow(h, idx));
      if (isExpanded(h)) list.appendChild(histSubPanel(h.key));
    });
  }

  /* 统计页可选平台：全部 + 已启用平台（按设置里的平台顺序）。 */
  function statsPlatformIds() {
    return ["all"].concat(OJ.enabledPlatformIds(state.settings));
  }

  function setStatsPlatform(p) {
    statsPlatform = p;
    renderStats();
  }

  function setStatsSince(v) {
    var n = Number(v);
    statsSince = v === "all" || !isFinite(n) || n <= 0 ? null : n;
    renderStats();
  }

  function statistics(now) {
    return OJ.statsFor(state.history, {
      platform: statsPlatform === "all" ? null : statsPlatform,
      minutes: statsSince === null ? null : Number(statsSince),
      now: now || Date.now()
    });
  }

  /* 统计页：平台芯片 + 时间范围 + 数字与小字行；图表与分布由后续步骤填充。 */
  function renderStats() {
    var nav = $("statsNav");
    var select = $("statsSince");
    if (!nav || !select) return;
    var ids = statsPlatformIds();
    if (ids.indexOf(statsPlatform) < 0) statsPlatform = "all";
    nav.textContent = "";
    ids.forEach(function (p) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "pchip" + (p === statsPlatform ? " active" : "");
      chip.setAttribute("role", "tab");
      chip.setAttribute("data-platform", p);
      chip.setAttribute("aria-selected", p === statsPlatform ? "true" : "false");
      chip.tabIndex = p === statsPlatform ? 0 : -1;
      if (p === "all") {
        chip.setAttribute("aria-label", "全部平台");
        chip.title = "全部平台";
        chip.innerHTML = '<span class="pchipLabel">全部</span>';
      } else {
        var meta = OJ.PLATFORMS[p];
        chip.setAttribute("aria-label", meta.name);
        chip.title = meta.name;
        chip.innerHTML = OJ.gemSvg(p) + '<span class="pchipLabel">' + meta.name + '</span>';
      }
      chip.addEventListener("click", function () { setStatsPlatform(p); });
      nav.appendChild(chip);
    });
    if (document.activeElement !== select) {
      select.value = statsSince === null ? "all" : String(statsSince);
    }
    if (!statsBound) {
      statsBound = true;
      select.addEventListener("change", function () { setStatsSince(select.value); });
    }
    var now = Date.now();
    var minutes = statsSince === null ? null : Number(statsSince);
    var st = statistics(now);
    $("statAcs").textContent = String(st.acs);
    $("statMs").textContent = OJ.fmtDuration(st.totalMs);
    $("statAvg").textContent = st.acs ? OJ.fmtDuration(st.avgMs) : "–";
    $("statsSub").textContent = "独立题目 " + st.problems + " · 当前连续 " + st.streakDays + " 天";
    $("statsHint").textContent = "只统计已 AC 的记录，未通过或中途取消不计";
    renderStatsBars(st, minutes);
    renderStatsDist(st);
    renderStatsPb(now, minutes);
    renderStatsRecent(now, minutes);
  }

  var STATS_UNIT_TEXT = { hour: "按小时", day: "按天", week: "按周", month: "按月" };

  function statsSection(title) {
    var head = document.createElement("h3");
    head.className = "statsHead";
    head.textContent = title;
    return head;
  }

  /* 柱状图：每桶一根柱子，柱高按窗口内最大值归一；单位写在标题里。 */
  function renderStatsBars(st, minutes) {
    var box = $("statsBars");
    if (!box) return;
    box.textContent = "";
    var head = document.createElement("div");
    head.className = "chartHead";
    head.textContent = (STATS_UNIT_TEXT[st.unit] || "按天") + (minutes === null ? " · 最近 24 个月" : "");
    box.appendChild(head);
    var buckets = st.buckets || [];
    var max = 0;
    buckets.forEach(function (b) { if (b.count > max) max = b.count; });
    if (!max) {
      box.appendChild(emptyBox("这个时间窗内还没有 AC"));
      return;
    }
    var row = document.createElement("div");
    row.className = "barRow";
    buckets.forEach(function (b) {
      var bar = document.createElement("div");
      bar.className = "bar";
      bar.title = b.label + "：" + b.count + " 次 · " + OJ.fmtDuration(b.ms);
      var num = document.createElement("b");
      num.textContent = b.count ? String(b.count) : "";
      bar.appendChild(num);
      var fill = document.createElement("i");
      fill.style.height = Math.round(b.count / max * 100) + "%";
      bar.appendChild(fill);
      row.appendChild(bar);
    });
    box.appendChild(row);
    var axis = document.createElement("div");
    axis.className = "barAxis";
    var first = document.createElement("span");
    first.textContent = buckets.length ? buckets[0].label : "";
    var last = document.createElement("span");
    last.textContent = buckets.length ? buckets[buckets.length - 1].label : "";
    axis.appendChild(first);
    axis.appendChild(last);
    box.appendChild(axis);
  }

  /* 平台分布只在「全部」时出现，按窗口内 AC 次数降序。 */
  function renderStatsDist(st) {
    var box = $("statsDist");
    if (!box) return;
    box.textContent = "";
    if (statsPlatform !== "all") { box.hidden = true; return; }
    var rows = (st.byPlatform || []).filter(function (r) { return r.acs > 0; });
    if (!rows.length) { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(statsSection("平台分布"));
    var max = 0;
    rows.forEach(function (r) { if (r.acs > max) max = r.acs; });
    rows.forEach(function (r) {
      var meta = OJ.PLATFORMS[r.platform];
      var line = document.createElement("div");
      line.className = "distRow";
      line.title = (meta ? meta.name : r.platform) + "：" + r.acs + " 次 · " + OJ.fmtDuration(r.ms);
      var gem = document.createElement("span");
      gem.className = "distGem";
      gem.innerHTML = OJ.gemSvg(r.platform);
      line.appendChild(gem);
      var name = document.createElement("span");
      name.className = "distName";
      name.textContent = meta ? meta.name : r.platform;
      line.appendChild(name);
      var track = document.createElement("span");
      track.className = "distBar";
      var fill = document.createElement("i");
      fill.style.width = Math.round(r.acs / max * 100) + "%";
      track.appendChild(fill);
      line.appendChild(track);
      var nums = document.createElement("span");
      nums.className = "distNums";
      nums.textContent = r.acs + " 次 · " + OJ.fmtDuration(r.ms);
      line.appendChild(nums);
      box.appendChild(line);
    });
  }

  /* 窗口内刷新过的 PB，最多 5 条；并列取最早一次。 */
  function renderStatsPb(now, minutes) {
    var box = $("statsPb");
    if (!box) return;
    box.textContent = "";
    if (statsPlatform !== "all") { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(statsSection("最近刷新 PB"));
    var since = minutes ? now - minutes * 60000 : 0;
    var list = OJ.pbRefreshes(state.history, { since: since, now: now }).slice(0, 5);
    if (!list.length) {
      box.appendChild(emptyBox("这个时间窗内还没有刷新 PB"));
      return;
    }
    list.forEach(function (r) {
      var line = document.createElement("div");
      line.className = "pbRow";
      line.dataset.key = r.key;
      line.title = r.title;
      var title = document.createElement("span");
      title.className = "pbTitle";
      title.textContent = r.title || r.key;
      line.appendChild(title);
      var delta = document.createElement("span");
      delta.className = "pbDelta";
      delta.textContent = OJ.fmtDuration(r.from) + " → " + OJ.fmtDuration(r.to);
      line.appendChild(delta);
      var when = document.createElement("span");
      when.className = "pbWhen";
      when.textContent = OJ.fmtRel(r.at, now);
      line.appendChild(when);
      box.appendChild(line);
    });
  }

  /* 单平台时补一份「最近 AC」，复用记录页的行样式但不带编辑/删除。 */
  function statsRecentRow(rec) {
    var row = problemRow("item hist statsRecentRow", "ac", rec.key, rec.url);
    row.appendChild(problemGrow(rec.title || rec.pid || rec.key,
      rec.title || "",
      (OJ.PLATFORMS[rec.platform] ? OJ.PLATFORMS[rec.platform].name : rec.platform) +
        (rec.pid ? " · " + rec.pid : "") + " · " + OJ.fmtRel(rec.acAt, Date.now()),
      rec.title || ""));
    row.appendChild(durationEl(rec.durationMs, "ac"));
    return row;
  }

  function renderStatsRecent(now, minutes) {
    var box = $("statsRecent");
    if (!box) return;
    box.textContent = "";
    if (statsPlatform === "all") { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(statsSection("最近 AC"));
    var rows = OJ.historyInWindow(state.history, {
      platform: statsPlatform,
      minutes: minutes,
      now: now
    }).slice(0, 20);
    if (!rows.length) {
      box.appendChild(emptyBox("这个平台在这段时间还没有 AC"));
      return;
    }
    var list = document.createElement("div");
    list.className = "list history";
    rows.forEach(function (rec) { list.appendChild(statsRecentRow(rec)); });
    box.appendChild(list);
  }

  function renderSettings() {
    var s = state.settings;
    $("showPill").checked = s.showPill !== false;
    $("notify").checked = s.notify !== false;
    $("autoPause").value = String(Number(s.autoPauseMinutes) || 0);
    $("autoSync").value = String(OJ.normalizeAutoSyncMinutes(s.autoSyncMinutes));
    var sy = state.sync || OJ.SYNC_DEFAULTS;
    var gistInput = $("syncGist");
    var connected = !!sy.gistId;
    if (gistInput) {
      if (document.activeElement !== gistInput) gistInput.value = sy.gistId || "";
      gistInput.readOnly = connected;
      gistInput.tabIndex = connected ? -1 : 0;
      gistInput.title = connected ? "已绑定，点击复制 Gist 链接" : "";
    }
    var tokenInput = $("syncToken");
    if (tokenInput) {
      if (connected && state.hasToken) {
        tokenInput.value = "";
        tokenInput.disabled = true;
        tokenInput.placeholder = "已储存 Token 到本地";
      } else {
        tokenInput.disabled = syncBusy;
        tokenInput.placeholder = connected ? "未找到本机 Token，请重新输入" : "只保存在本机，不上传 GitHub";
      }
    }
    var disconnect = $("syncDisconnect");
    if (disconnect) disconnect.disabled = syncBusy || !connected;
    updateSyncOpenButton();
    if (!syncBusy) renderSyncStatus();
    Object.keys(OJ.PLATFORMS).forEach(function (p) {
      var on = $("enabled-" + p);
      if (on) on.checked = OJ.platformEnabled(p, s);
      var auto = $("auto-" + p);
      if (auto) auto.checked = s.autoStartByPlatform[p] !== false;
      var input = $("handle-" + p);
      if (input && document.activeElement !== input) {
        input.value = s[handleKey(p)] || "";
      }
    });
  }

  function render() {
    /* 轮询和设置变化都可能触发重绘；编辑中先记账，提交/取消后再统一重绘。 */
    if (editing) {
      pendingRender = true;
      return;
    }
    pendingRender = false;
    live = [];
    renderNow();
    renderPlatforms();
    applyPlatformOrder();
    syncPlatformVisibility();
    renderHistory();
    renderStats();
    renderSettings();
    try {
      var info = OJ.versionInfo(ext.runtime.getManifest());
      var ver = $("ver");
      ver.textContent = info.text;
      ver.title = "版本 " + info.name;
      ver.classList.toggle("test", info.isTest);
      var projectVer = $("projectVersion");
      if (projectVer) projectVer.textContent = info.text;
    } catch (e) { /* 忽略 */ }
  }

  function tick() {
    if (!live.length) return;
    var now = Date.now();
    live.forEach(function (row) {
      if (editing && row.el === editing.el) return;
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

  /* 平台页内部只切换平台面板，顶部“平台”标签始终保持激活。 */
  function showPlatform(p) {
    if (!OJ.PLATFORMS[p] || !OJ.platformEnabled(p, state.settings)) return;
    currentPlatform = p;
    var chips = document.querySelectorAll(".pchip[data-platform]");
    for (var i = 0; i < chips.length; i++) {
      var on = chips[i].getAttribute("data-platform") === p;
      chips[i].classList.toggle("active", on);
      chips[i].setAttribute("aria-selected", on ? "true" : "false");
      chips[i].tabIndex = on ? 0 : -1;
    }
    var panes = document.querySelectorAll(".platformPane[data-platform]");
    for (var j = 0; j < panes.length; j++) {
      panes[j].hidden = panes[j].getAttribute("data-platform") !== p;
    }
    var box = $("platformPanes");
    if (box) box.scrollTop = 0;
  }

  /* 平台芯片的拖动排序：拖动时即时插入，松手后持久化；取消则恢复原位。 */
  function chipFromEvent(event, nav) {
    var el = event.target;
    while (el && el !== nav) {
      if (el.classList && el.classList.contains("pchip")) return el;
      el = el.parentNode;
    }
    return null;
  }

  function currentChipOrder() {
    var nav = $("platformNav");
    if (!nav) return [];
    return Array.prototype.map.call(nav.querySelectorAll(".pchip[data-platform]"), function (el) {
      return el.getAttribute("data-platform");
    });
  }

  function applyPaneOrder(order) {
    var panes = $("platformPanes");
    if (!panes) return;
    var current = Array.prototype.map.call(panes.querySelectorAll(".platformPane[data-platform]"), function (el) {
      return el.getAttribute("data-platform");
    });
    if (current.join(",") === order.join(",")) return;
    order.forEach(function (p) {
      var pane = $("platformPane-" + p);
      if (pane && pane.parentNode === panes) panes.appendChild(pane);
    });
  }

  function applyPlatformOrder() {
    if (dragPlatform) return;
    var nav = $("platformNav");
    var panes = $("platformPanes");
    if (!nav || !panes) return;
    var order = OJ.platformOrder(state.settings);
    if (currentChipOrder().join(",") !== order.join(",")) {
      order.forEach(function (p) {
        var chip = $("pchip-" + p);
        if (chip && chip.parentNode === nav) nav.appendChild(chip);
      });
    }
    applyPaneOrder(order);
  }

  function restoreChipOrder(order) {
    var nav = $("platformNav");
    if (!nav || !order) return;
    order.forEach(function (p) {
      var chip = $("pchip-" + p);
      if (chip && chip.parentNode === nav) nav.appendChild(chip);
    });
    applyPaneOrder(order);
  }

  function endPlatformDrag() {
    var chip = dragPlatform ? $("pchip-" + dragPlatform) : null;
    if (chip) chip.classList.remove("dragging");
    dragPlatform = null;
    dragStartOrder = null;
    dragDropped = false;
  }

  function saveChipOrder() {
    var order = currentChipOrder();
    if (!order.length) return;
    state.settings.platformOrder = order;
    applyPaneOrder(order);
    saveSettings({ platformOrder: order });
  }

  function bindPlatformDrag(nav) {
    if (!nav || nav.getAttribute("data-drag-bound") === "1") return;
    nav.setAttribute("data-drag-bound", "1");
    nav.addEventListener("dragstart", function (event) {
      var chip = chipFromEvent(event, nav);
      if (!chip) { event.preventDefault(); return; }
      dragPlatform = chip.getAttribute("data-platform");
      dragStartOrder = currentChipOrder();
      dragDropped = false;
      chipDragAt = Date.now();
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        try { event.dataTransfer.setData("text/plain", dragPlatform); } catch (e) { /* 忽略 */ }
      }
      setTimeout(function () { chip.classList.add("dragging"); }, 0);
    });
    nav.addEventListener("dragover", function (event) {
      if (!dragPlatform) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      var chip = chipFromEvent(event, nav);
      var dragged = $("pchip-" + dragPlatform);
      if (!chip || !dragged || chip === dragged) return;
      var rect = chip.getBoundingClientRect();
      var after = event.clientX > rect.left + rect.width / 2;
      nav.insertBefore(dragged, after ? chip.nextSibling : chip);
    });
    nav.addEventListener("drop", function (event) {
      if (!dragPlatform) return;
      event.preventDefault();
      dragDropped = true;
      saveChipOrder();
      endPlatformDrag();
    });
    nav.addEventListener("dragend", function () {
      if (!dragPlatform) return;
      if (!dragDropped) restoreChipOrder(dragStartOrder);
      endPlatformDrag();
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
    if (found) {
      currentView = name;
      var activeView = document.querySelector('.view[data-view="' + name + '"]');
      if (activeView) activeView.scrollTop = 0;
    }
    if (name === "platform") showPlatform(currentPlatform);
  }

  function setupTabs() {
    var tabs = document.querySelectorAll(".tab[data-view]");
    for (var i = 0; i < tabs.length; i++) {
      (function (tab) {
        var view = tab.getAttribute("data-view");
        tab.innerHTML = OJ.navChipSvg(view);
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
    var meta = OJ.PLATFORMS[p];
    return meta ? meta.accountKey : "luoguUid";
  }

  function handlePlaceholder(p) {
    var meta = OJ.PLATFORMS[p];
    return meta ? meta.placeholder : "";
  }

  function buildOjToggles() {
    var box = $("ojToggles");
    if (!box) return;
    Object.keys(OJ.PLATFORMS).forEach(function (p) {
      var meta = OJ.PLATFORMS[p];
      var label = document.createElement("label");
      label.className = "switch ojToggle";
      label.title = "在平台页显示 " + meta.name;
      var input = document.createElement("input");
      input.type = "checkbox";
      input.id = "enabled-" + p;
      input.setAttribute("data-enabled", p);
      var name = document.createElement("span");
      name.className = "ojToggleName";
      name.innerHTML = OJ.gemSvg(p);
      name.appendChild(document.createTextNode(meta.name));
      label.appendChild(input);
      label.appendChild(name);
      box.appendChild(label);
    });
  }

  function buildPlatformViews() {
    var nav = $("platformNav");
    var panes = $("platformPanes");
    OJ.platformOrder(state.settings).forEach(function (p) {
      var meta = OJ.PLATFORMS[p];
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "pchip";
      chip.dataset.platform = p;
      chip.id = "pchip-" + p;
      chip.setAttribute("role", "tab");
      chip.setAttribute("aria-controls", "platformPane-" + p);
      chip.setAttribute("aria-label", meta.name);
      chip.title = meta.name + " · 拖动排序";
      chip.draggable = true;
      chip.innerHTML = OJ.gemSvg(p) + '<span class="pchipLabel">' + meta.name + '</span>';
      chip.addEventListener("click", function () {
        if (Date.now() - chipDragAt < 250) return;
        showPlatform(p);
      });
      chip.addEventListener("keydown", function (event) {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
        event.preventDefault();
        var list = Array.prototype.filter.call(nav.querySelectorAll(".pchip[data-platform]"), function (el) {
          return !el.hidden;
        });
        var at = Array.prototype.indexOf.call(list, chip);
        if (at < 0) return;
        var next;
        if (event.key === "Home") next = 0;
        else if (event.key === "End") next = list.length - 1;
        else if (event.key === "ArrowRight") next = (at + 1) % list.length;
        else next = (at - 1 + list.length) % list.length;
        showPlatform(list[next].getAttribute("data-platform"));
        list[next].focus();
      });
      nav.appendChild(chip);

      var pane = document.createElement("div");
      pane.className = "platformPane";
      pane.dataset.platform = p;
      pane.id = "platformPane-" + p;
      pane.setAttribute("role", "tabpanel");
      pane.setAttribute("aria-labelledby", "pchip-" + p);
      pane.hidden = true;
      pane.innerHTML =
        (meta.manualOnly ? "" :
          '<div class="ojAccount">' +
            '<label class="ojHandle"><span>' + meta.accountLabel + '</span>' +
              '<input id="handle-' + p + '" data-handle="' + p + '" type="text" autocomplete="off" spellcheck="false" placeholder="' + handlePlaceholder(p) + '">' +
            '</label>' +
          '</div>') +
        (meta.hint ? '<p class="platformHint">' + meta.hint + '</p>' : '') +
        '<div class="ojPrefs">' +
          '<label class="switch"><input type="checkbox" id="auto-' + p + '" data-auto="' + p + '">' +
            '<span>进入题目页时自动开始计时</span>' +
          '</label>' +
        '</div>' +
        '<div class="sectionHead"><h3>正在解题</h3><span class="hint" id="ojActiveHint-' + p + '"></span></div>' +
        '<div class="list" id="ojActive-' + p + '"></div>' +
        '<div class="sectionHead"><h3>最近 AC</h3><span class="hint" id="ojHistHint-' + p + '"></span></div>' +
        '<div class="list history" id="ojHist-' + p + '"></div>';
      panes.appendChild(pane);
    });
    bindPlatformDrag(nav);
    showPlatform(currentPlatform);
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

  function saveSettings(patch) {
    state.settings = OJ.mergeSettings(Object.assign({}, state.settings, patch));
    return OJ.Msg.send({ type: OJ.Msg.SETTINGS_SAVE, settings: patch }).then(function (r) {
      if (r && r.ok && r.settings) state.settings = r.settings;
      if (r && r.ok) flash("已保存");
    });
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

  function exportDiagnostics() {
    var manifest = {};
    try { manifest = ext.runtime.getManifest(); } catch (e) { /* 忽略 */ }
    var snap = OJ.diagnosticsSnapshot({
      settings: state.settings,
      timers: state.timers,
      history: state.history,
      sync: state.sync,
      manifest: manifest,
      hasToken: state.hasToken
    });
    download("oj-timer-diagnostics-" + stamp() + ".json", JSON.stringify(snap, null, 2), "application/json;charset=utf-8");
    flash("已导出诊断信息");
  }

  function reportIssue() {
    ext.tabs.create({ url: REPORT_URL });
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

  function appVersion() {
    try { return ext.runtime.getManifest().version; } catch (e) { return "1.0.0"; }
  }

  function copyText(text) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      ta.style.pointerEvents = "none";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      ta.remove();
      return ok;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        return navigator.clipboard.writeText(text).then(function () { return true; }, fallback);
      } catch (e) { /* 回退到 execCommand */ }
    }
    return Promise.resolve(fallback());
  }

  function timerBackupPayload(now) {
    now = now || Date.now();
    var snap = OJ.timerBackupSnapshot(state.timers, state.history, now);
    if (!Object.keys(snap.timers).length && !snap.history.length) return null;
    return {
      app: "OJ Timer",
      kind: "timer-data",
      version: 1,
      appVersion: appVersion(),
      exportedAt: OJ.isoTime(now),
      timers: snap.timers,
      history: snap.history
    };
  }

  function settingsBackupPayload() {
    return {
      app: "OJ Timer",
      kind: "settings",
      version: 1,
      appVersion: appVersion(),
      exportedAt: OJ.isoTime(Date.now()),
      settings: OJ.sanitizeSettings(state.settings)
    };
  }

  function exportTimerData() {
    var payload = timerBackupPayload(Date.now());
    if (!payload) {
      flash("暂无可导出的计时数据");
      return;
    }
    download("oj-timer-data-" + stamp() + ".json", JSON.stringify(payload, null, 2), "application/json");
    flash("已下载计时数据");
  }

  function copyTimerData() {
    var payload = timerBackupPayload(Date.now());
    if (!payload) {
      flash("暂无可复制的计时数据");
      return;
    }
    copyText(JSON.stringify(payload, null, 2)).then(function (ok) {
      flash(ok ? "已复制计时数据，可直接粘贴导入" : "复制计时数据失败");
    });
  }

  function exportSettings() {
    download("oj-timer-settings-" + stamp() + ".json", JSON.stringify(settingsBackupPayload(), null, 2), "application/json");
    flash("已下载设置");
  }

  function copySettings() {
    copyText(JSON.stringify(settingsBackupPayload(), null, 2)).then(function (ok) {
      flash(ok ? "已复制设置，可直接粘贴导入" : "复制设置失败");
    });
  }

  function formatSyncTime(ts) {
    try { return new Date(Number(ts)).toLocaleString("zh-CN", { hour12: false }); }
    catch (e) { return ""; }
  }

  function nextSyncHint() {
    var minutes = OJ.normalizeAutoSyncMinutes(state.settings.autoSyncMinutes);
    if (!minutes) return "";
    var sy = state.sync || OJ.SYNC_DEFAULTS;
    if (!sy.gistId) return "自动同步：连接 Gist 后生效";
    if (!state.hasToken) return "自动同步：填写 Token 后生效";
    if (!sy.nextSyncAt || Number(sy.nextSyncAt) <= Date.now()) return "";
    return "下次同步：" + formatSyncTime(sy.nextSyncAt);
  }

  function appendNextSync(text) {
    var hint = nextSyncHint();
    return hint ? text + "\n" + hint : text;
  }

  function renderSyncStatus(tone) {
    var sy = state.sync || OJ.SYNC_DEFAULTS;
    var lines = [];
    if (sy.lastError) {
      lines.push("上次同步失败：" + sy.lastError);
    } else if (sy.lastSyncAt) {
      lines.push("上次同步：" + formatSyncTime(sy.lastSyncAt));
      if (sy.lastSummary) lines.push("同步信息：" + sy.lastSummary);
    } else {
      lines.push("尚未同步");
    }
    var hint = nextSyncHint();
    if (hint) lines.push(hint);
    showSyncStatus(lines.join("\n"), tone);
  }

  function showSyncStatus(text, tone) {
    var el = $("syncStatus");
    if (!el) return;
    el.textContent = text || "";
    if (tone) el.setAttribute("data-tone", tone);
    else el.removeAttribute("data-tone");
  }

  function syncGistUrl() {
    var sy = state.sync || OJ.SYNC_DEFAULTS;
    if (sy.gistUrl) return sy.gistUrl;
    return sy.gistId ? "https://gist.github.com/" + sy.gistId : "";
  }

  function updateSyncOpenButton() {
    var button = $("syncOpenGist");
    if (!button) return;
    var url = syncGistUrl();
    button.disabled = syncBusy || !url;
    button.title = url ? "在 GitHub 打开 Gist" : "同步创建 Gist 后可打开";
    button.setAttribute("aria-label", button.title);
  }

  function runSync() {
    if (syncBusy) return;
    var tokenEl = $("syncToken");
    var gistEl = $("syncGist");
    var token = tokenEl && !tokenEl.disabled ? tokenEl.value.trim() : "";
    var gistId = gistEl ? gistEl.value.trim() : "";
    syncBusy = true;
    $("syncRun").disabled = true;
    $("syncDisconnect").disabled = true;
    updateSyncOpenButton();
    showSyncStatus("同步中…");
    send({ type: OJ.Msg.SYNC_RUN, token: token, gistId: gistId }).then(function (res) {
      syncBusy = false;
      $("syncRun").disabled = false;
      $("syncDisconnect").disabled = !state.sync.gistId;
      updateSyncOpenButton();
      if (!res || !res.ok) {
        var msg = (res && res.error) || "同步失败";
        if (res && res.partial) msg = "已合并本地，但上传失败：" + msg;
        return load().then(function () { showSyncStatus(appendNextSync(msg), "error"); });
      }
      if (tokenEl) tokenEl.value = "";
      return load().then(function () { renderSyncStatus("ok"); });
    }).catch(function (err) {
      syncBusy = false;
      $("syncRun").disabled = false;
      $("syncDisconnect").disabled = !state.sync.gistId;
      updateSyncOpenButton();
      showSyncStatus(appendNextSync("同步失败：" + ((err && err.message) || "未知错误")), "error");
    });
  }

  function disconnectSync() {
    if (syncBusy) return;
    syncBusy = true;
    $("syncRun").disabled = true;
    $("syncDisconnect").disabled = true;
    updateSyncOpenButton();
    showSyncStatus("正在断开…");
    send({ type: OJ.Msg.SYNC_DISCONNECT }).then(function (res) {
      syncBusy = false;
      $("syncRun").disabled = false;
      if (!res || !res.ok) {
        $("syncDisconnect").disabled = !state.sync.gistId;
        updateSyncOpenButton();
        return showSyncStatus("断开失败", "error");
      }
      var tokenEl = $("syncToken");
      var gistEl = $("syncGist");
      if (tokenEl) tokenEl.value = "";
      if (gistEl) gistEl.value = "";
      return load().then(function () { showSyncStatus("已断开：Gist 绑定与本机 Token 已清除", "ok"); });
    }).catch(function () {
      syncBusy = false;
      $("syncRun").disabled = false;
      $("syncDisconnect").disabled = !state.sync.gistId;
      updateSyncOpenButton();
      showSyncStatus("断开失败", "error");
    });
  }

  function showBackupStatus(text, tone) {
    var el = $("backupImportStatus");
    el.textContent = text || "";
    if (tone) el.setAttribute("data-tone", tone);
    else el.removeAttribute("data-tone");
  }

  function readBackupFile(file) {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      showBackupStatus("文件太大，请选择 4 MB 以内的 JSON", "error");
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      $("backupImportText").value = String(reader.result || "");
      previewBackupImport();
      $("backupImportText").focus();
    };
    reader.onerror = function () { showBackupStatus("读取文件失败，请重试", "error"); };
    reader.readAsText(file, "utf-8");
  }

  function bindBackupDrop() {
    var modal = $("backupImport");
    var drop = $("backupDrop");
    function over(event) {
      event.preventDefault();
      drop.classList.add("over");
    }
    function leave(event) {
      if (event.target === modal || event.target === drop) drop.classList.remove("over");
    }
    function dropFile(event) {
      event.preventDefault();
      drop.classList.remove("over");
      var files = event.dataTransfer && event.dataTransfer.files;
      if (files && files.length) readBackupFile(files[0]);
    }
    modal.addEventListener("dragover", over);
    modal.addEventListener("dragleave", leave);
    modal.addEventListener("drop", dropFile);
    drop.addEventListener("dragover", over);
    drop.addEventListener("dragleave", leave);
    drop.addEventListener("drop", function (event) { event.stopPropagation(); dropFile(event); });
    $("backupImportText").addEventListener("paste", function (event) {
      var files = event.clipboardData && event.clipboardData.files;
      if (!files || !files.length) return;
      event.preventDefault();
      readBackupFile(files[0]);
    });
  }

  function openBackupImport(kind) {
    backupKind = kind === "settings" ? "settings" : "timer-data";
    backupReturnFocus = document.activeElement;
    var isSettings = backupKind === "settings";
    $("backupImportTitle").textContent = isSettings ? "导入设置" : "导入计时数据";
    $("backupImportHint").textContent = isSettings
      ? "把由 OJ Timer 导出的设置 JSON 文件拖到窗口里，或直接粘贴内容。导入会覆盖当前设置，不影响计时和 AC 记录。"
      : "把由 OJ Timer 导出的计时数据 JSON 文件拖到窗口里，或直接粘贴内容。导入按题目和开始时间合并：开始时间相同保留本地，不同则另存为新计时；运行中的计时转为暂停。";
    $("backupImportText").value = "";
    $("backupImportYes").disabled = true;
    $("backupImportYes").textContent = "确认导入";
    showBackupStatus("", "");
    $("backupImport").hidden = false;
    setTimeout(function () { $("backupImportText").focus(); }, 0);
  }

  function closeBackupImport() {
    $("backupImport").hidden = true;
    backupKind = null;
    var back = backupReturnFocus;
    backupReturnFocus = null;
    if (back && document.contains(back)) back.focus();
  }

  function previewBackupImport() {
    var result = backupKind ? OJ.parseBackupText($("backupImportText").value, backupKind) : { ok: false };
    var yes = $("backupImportYes");
    if (!result.ok) {
      yes.disabled = true;
      showBackupStatus(result.error || "备份格式不正确", "error");
      return null;
    }
    if (result.kind === "settings") {
      showBackupStatus("将覆盖当前设置，计时和 AC 记录不变。", "ok");
    } else {
      var prefix = result.legacy ? "识别到旧版 AC 记录备份：" : "";
      showBackupStatus(prefix + "备份中有 " + (result.timerCount || 0) + " 条计时、" +
        (result.historyCount || 0) + " 条 AC 记录。", "ok");
    }
    yes.disabled = false;
    return result;
  }

  function confirmBackupImport() {
    var result = previewBackupImport();
    if (!result) return;
    var yes = $("backupImportYes");
    yes.disabled = true;
    yes.textContent = "导入中…";
    var message = result.kind === "settings"
      ? { type: OJ.Msg.SETTINGS_IMPORT, settings: result.settings }
      : { type: OJ.Msg.TIMER_IMPORT, payload: result.payload };
    OJ.Msg.send(message).then(function (r) {
      yes.textContent = "确认导入";
      if (!r || !r.ok) {
        yes.disabled = false;
        showBackupStatus((r && r.error) || "导入失败", "error");
        return;
      }
      closeBackupImport();
      if (result.kind === "settings") {
        flash("已导入设置");
      } else {
        var text = "已导入 " + (r.timersAdded || 0) + " 条计时、" + (r.historyAdded || 0) + " 条 AC 记录";
        var skipped = (r.timersSkipped || 0) + (r.timersInvalid || 0) +
          (r.historySkipped || 0) + (r.historyInvalid || 0);
        if (skipped) text += "，跳过 " + skipped + " 条";
        flash(text);
      }
      load();
    }).catch(function () {
      yes.textContent = "确认导入";
      yes.disabled = false;
      showBackupStatus("导入失败", "error");
    });
  }

  function bindNow() {
    var clock = $("nowClock");
    var open = $("nowOpen");
    if (open) {
      open.innerHTML = OJ.Icons.action("open");
      open.addEventListener("click", function () {
        var cur = state.ui && state.ui.current;
        if (cur && cur.url) ext.tabs.create({ url: cur.url });
      });
    }
    function editNow() {
      var cur = state.ui && state.ui.current;
      var t = cur && state.timers[cur.key];
      if (!t || (t.status !== "running" && t.status !== "paused")) return;
      beginEditTime(clock, OJ.elapsedMs(t), function (ms) { return saveTimerElapsed(t.key, ms); });
    }
    clock.addEventListener("click", editNow);
    clock.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      editNow();
    });

    $("nowConfirmNo").addEventListener("click", closeConfirm);
    $("nowConfirmYes").addEventListener("click", function () {
      var cur = state.ui && state.ui.current;
      var action = confirmKind;
      closeConfirm();
      if (!cur || !action) return;
      runTimerSpec(state.timers[cur.key], { type: "action", action: action }, { flashMarkac: true });
    });
  }

  /* 手动检查更新：只发一次 GitHub 请求；网络/CORS 失败时才按需申请可选权限并重试一次。 */
  function setUpdateStatus(text, action) {
    var el = $("updateStatus");
    if (!el) return;
    el.textContent = "";
    el.hidden = false;
    el.appendChild(document.createTextNode(text));
    if (action) {
      var link = document.createElement("button");
      link.type = "button";
      link.className = "inlineLink";
      link.textContent = action.label;
      link.addEventListener("click", function () { ext.tabs.create({ url: action.url }); });
      el.appendChild(document.createTextNode(" "));
      el.appendChild(link);
    }
  }

  function fetchVersionFile(url) {
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 8000) : null;
    return fetch(url, {
      cache: "no-cache",
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (!res.ok) {
        var httpErr = new Error("HTTP " + res.status);
        httpErr.code = "http-" + res.status;
        throw httpErr;
      }
      return res.json();
    }).catch(function (err) {
      if (err && err.name === "AbortError") err.code = "timeout";
      else if (err && err.name === "TypeError" && !err.code) err.code = "network";
      throw err;
    }).then(function (out) {
      if (timer) clearTimeout(timer);
      return out;
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  function fetchLatestRelease(index) {
    var i = index || 0;
    return fetchVersionFile(VERSION_FILES[i]).then(function (data) {
      var version = data && typeof data.version === "string" ? data.version.trim() : "";
      if (!version) { var relErr = new Error("bad release"); relErr.code = "bad-release"; throw relErr; }
      var tag = /^v/i.test(version) ? version : "v" + version;
      return {
        tag_name: tag,
        published_at: data && typeof data.published_at === "string" ? data.published_at : "",
        html_url: data && typeof data.html_url === "string" ? data.html_url : ""
      };
    }).catch(function (err) {
      var code = err && err.code ? String(err.code) : "";
      var retryable = code === "network" || code === "timeout" || code === "http-403" || code === "http-429" || code.indexOf("http-5") === 0;
      if (retryable && i + 1 < VERSION_FILES.length) return fetchLatestRelease(i + 1);
      throw err;
    });
  }

  function checkUpdate() {
    var btn = $("checkUpdate");
    if (!btn || btn.disabled) return;
    var info;
    try { info = OJ.versionInfo(ext.runtime.getManifest()); } catch (e) { info = { version: "", name: "" }; }
    btn.disabled = true;
    setUpdateStatus("检查中…", null);
    fetchLatestRelease(0).then(function (data) {
      var tag = data && typeof data.tag_name === "string" ? data.tag_name : "";
      if (!tag) { var relErr = new Error("bad release"); relErr.code = "bad-release"; throw relErr; }
      var published = data && typeof data.published_at === "string" ? data.published_at : "";
      var url = data && typeof data.html_url === "string" ? data.html_url : "";
      if (url.indexOf(REPO_URL + "/releases/") !== 0) url = RELEASES_URL;
      var result = OJ.updateCheckStatus(info.version, info.name, tag, published);
      if (result.kind === "invalid") { var verErr = new Error("bad version"); verErr.code = "bad-version"; throw verErr; }
      setUpdateStatus(result.text, result.newer ? { label: "查看更新", url: url } : null);
    }).catch(function (err) {
      var code = err && err.code ? String(err.code) : "";
      var text = "检查失败，请稍后重试";
      if (code === "timeout") text = "检查失败：请求超时";
      else if (code === "network") text = "检查失败：网络不可达";
      else if (code === "http-403" || code === "http-429") text = "检查失败：GitHub 拒绝访问（" + code.slice(5) + "）";
      else if (code.indexOf("http-") === 0) text = "检查失败：HTTP " + code.slice(5);
      else if (code === "bad-release") text = "检查失败：未找到发布信息";
      else if (code === "bad-version") text = "检查失败：版本信息异常";
      if (typeof console !== "undefined" && console.warn) console.warn("[OJ Timer] 检查更新失败", err);
      setUpdateStatus(text, { label: "打开 Releases", url: RELEASES_URL });
    }).then(function () {
      btn.disabled = false;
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

    $("showPill").addEventListener("change", function () { saveSettings({ showPill: this.checked }); });
    $("notify").addEventListener("change", function () { saveSettings({ notify: this.checked }); });
    $("autoPause").addEventListener("change", function () { saveSettings({ autoPauseMinutes: Number(this.value) || 0 }); });
    $("autoSync").addEventListener("change", function () {
      var minutes = OJ.normalizeAutoSyncMinutes(this.value);
      saveSettings({ autoSyncMinutes: minutes }).then(function () { return load(); });
    });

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

    var enabled = document.querySelectorAll("[data-enabled]");
    for (var ei = 0; ei < enabled.length; ei++) {
      (function (el) {
        var p = el.getAttribute("data-enabled");
        el.addEventListener("change", function () {
          var map = Object.assign({}, state.settings.enabledPlatforms);
          map[p] = el.checked;
          state.settings.enabledPlatforms = map;
          syncPlatformVisibility();
          saveSettings({ enabledPlatforms: map });
        });
      })(enabled[ei]);
    }

    $("actionConfirmNo").addEventListener("click", function () { closeActionConfirm(true); });
    $("actionConfirmYes").addEventListener("click", function () {
      var pending = actionPending;
      closeActionConfirm(false);
      if (!pending) return;
      var t = state.timers[pending.key];
      if (!t) return;
      runTimerSpec(t, pending.spec, pending.options);
    });
    $("actionConfirm").addEventListener("click", function (event) {
      if (event.target === this) closeActionConfirm(true);
    });

    $("exportTimers").addEventListener("click", exportTimerData);
    $("copyTimers").addEventListener("click", copyTimerData);
    $("importTimers").addEventListener("click", function () { openBackupImport("timer-data"); });
    $("exportSettings").addEventListener("click", exportSettings);
    $("copySettings").addEventListener("click", copySettings);
    $("importSettings").addEventListener("click", function () { openBackupImport("settings"); });
    $("syncRun").addEventListener("click", runSync);
    $("syncDisconnect").addEventListener("click", disconnectSync);
    $("syncOpenGist").innerHTML = OJ.Icons.action("open");
    $("syncOpenGist").addEventListener("click", function () {
      var url = syncGistUrl();
      if (url) ext.tabs.create({ url: url });
    });
    $("syncGist").addEventListener("mousedown", function (event) {
      if (this.readOnly) event.preventDefault();
    });
    $("syncGist").addEventListener("click", function () {
      var url = syncGistUrl();
      if (!url) return;
      copyText(url).then(function (ok) { flash(ok ? "已复制 Gist 链接" : "复制失败"); });
    });
    bindBackupDrop();
    $("backupImportText").addEventListener("input", previewBackupImport);
    $("backupImportYes").addEventListener("click", confirmBackupImport);
    $("backupImportNo").addEventListener("click", closeBackupImport);
    $("backupImport").addEventListener("click", function (event) {
      if (event.target === this) closeBackupImport();
    });

    $("exportDiagnostics").addEventListener("click", exportDiagnostics);
    $("reportIssue").addEventListener("click", reportIssue);
    $("openRepo").addEventListener("click", function () {
      ext.tabs.create({ url: REPO_URL });
    });
    $("checkUpdate").addEventListener("click", checkUpdate);
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      if (!$("timeEditor").hidden) { closeTimeEditor(false); return; }
      if (!$("backupImport").hidden) { closeBackupImport(); return; }
      if (!$("actionConfirm").hidden) { closeActionConfirm(true); return; }
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    buildOjToggles();
    bindTimeEditor();
    buildPlatformViews();
    var logo = $("brandLogo");
    if (logo) logo.innerHTML = OJ.Icons.tile("hourglass", 24);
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
      if (changes.timers || changes.history || changes.settings || changes.ui || changes.sync) load();
    });
  });
})();
