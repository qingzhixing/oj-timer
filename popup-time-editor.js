/* OJ Timer — popup 用时编辑：三列滚轮、时/分/秒输入框，编辑期间暂停整页重绘。 */
(function () {
  "use strict";
  var OJP = window.OJP;
  var OJ = window.OJ;
  var $ = OJP.$;
  var send = OJP.send;
  var flash = OJP.flash;
  var load = OJP.load;
  var render = OJP.render;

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
    el.textContent = OJ.i18n.t("格式不正确：时、分、秒各输入两位数，上限 99:59:59。");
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
    var current = OJP.editing;
    if (!current || current.done) return;
    current.done = true;
    OJP.editing = null;
    $("timeEditor").hidden = true;
    hideTimeError();
    if (timeReturnFocus && document.contains(timeReturnFocus)) timeReturnFocus.focus();
    timeReturnFocus = null;
    if (!commit) {
      if (OJP.pendingRender) { OJP.pendingRender = false; render(); }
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
    if (OJP.editing || typeof save !== "function") return;
    buildTimeWheels();
    var value = Math.max(0, Math.min(OJ.MAX_DURATION_MS, Math.floor(Number(ms) || 0)));
    OJP.editing = { el: el || null, save: save, originalMs: value, done: false };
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
      flash(r && r.ok ? OJ.i18n.t("已更新用时") : OJ.i18n.t("保存用时失败"));
      load();
    });
  }

  function saveHistoryElapsed(h, ms) {
    return send({
      type: OJ.Msg.EDIT_HISTORY, key: h.key, acAt: h.acAt, durationMs: ms
    }).then(function (r) {
      flash(r && r.ok ? OJ.i18n.t("已更新记录用时") : OJ.i18n.t("保存用时失败"));
      load();
    });
  }

  OJP.bindTimeEditor = bindTimeEditor;
  OJP.beginEditTime = beginEditTime;
  OJP.closeTimeEditor = closeTimeEditor;
  OJP.saveTimerElapsed = saveTimerElapsed;
  OJP.saveHistoryElapsed = saveHistoryElapsed;
})();
