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

  function hideEditorError() {
    var el = $("timeError");
    if (el) el.hidden = true;
  }

  function hideTimeError() { hideEditorError(); }

  function showEditorError(message) {
    var el = $("timeError");
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
  }

  function showTimeError() {
    showEditorError(OJ.i18n.t("格式不正确：时、分、秒各输入两位数，上限 99:59:59。"));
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

  function fillEditPlatforms(selected) {
    var sel = $("editPlatform");
    if (!sel) return;
    var plats = OJ.PLATFORMS || {};
    var order = (OJP.state.settings && OJP.state.settings.platformOrder) || [];
    var ids = [];
    order.forEach(function (id) { if (plats[id] && ids.indexOf(id) < 0) ids.push(id); });
    Object.keys(plats).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
    if (selected && ids.indexOf(selected) < 0) ids.push(selected);
    sel.textContent = "";
    ids.forEach(function (id) {
      var opt = document.createElement("option");
      opt.value = id;
      opt.textContent = (plats[id] && plats[id].name) || id;
      sel.appendChild(opt);
    });
    sel.value = selected || (ids[0] || "");
  }

  function setEditorBusy(busy) {
    var current = OJP.editing;
    if (current) current.saving = !!busy;
    var apply = $("timeApply");
    var cancel = $("timeCancel");
    if (apply) apply.disabled = !!busy;
    if (cancel) cancel.disabled = !!busy;
  }

  function finishEditor(commit, ms) {
    var current = OJP.editing;
    if (!current || current.done) return;
    current.done = true;
    OJP.editing = null;
    setEditorBusy(false);
    $("timeEditor").hidden = true;
    hideEditorError();
    if (timeReturnFocus && document.contains(timeReturnFocus)) timeReturnFocus.focus();
    timeReturnFocus = null;
    if (!commit) {
      if (OJP.pendingRender) { OJP.pendingRender = false; render(); }
      return;
    }
    if (current.el && current.timeEditable && ms != null && document.contains(current.el)) {
      current.el.classList.remove("editing");
      current.el.textContent = OJ.fmtDuration(ms);
    }
    if (OJP.clist && typeof OJP.clist.reloadCache === "function") OJP.clist.reloadCache();
    load();
  }

  function cancelEdit() {
    var current = OJP.editing;
    if (!current || current.saving) return;
    finishEditor(false);
  }

  function submitEdit() {
    var current = OJP.editing;
    if (!current || current.done || current.saving) return;
    var info = null;
    if (current.info) {
      var platform = $("editPlatform").value;
      var pid = String($("editPid").value || "").replace(/\s+/g, " ").trim();
      var title = String($("editTitle").value || "").replace(/\s+/g, " ").trim();
      var ratingRaw = String($("editRating").value || "").trim();
      if (!platform) return showEditorError(OJ.i18n.t("请选择网站"));
      if (!pid) return showEditorError(OJ.i18n.t("题号不能为空"));
      if (!title) return showEditorError(OJ.i18n.t("题目名称不能为空"));
      info = { platform: platform, pid: pid, title: title };
      if (ratingRaw !== current.originalRating) {
        if (ratingRaw === "") {
          info.rating = null;
        } else if (!/^\d+$/.test(ratingRaw) || Number(ratingRaw) < 1 || Number(ratingRaw) > 10000) {
          return showEditorError(OJ.i18n.t("clist 评分必须是 1–10000 的整数"));
        } else {
          info.rating = Number(ratingRaw);
        }
      }
    }
    var elapsed = null;
    if (current.timeEditable) {
      var parts = readTimeFields();
      if (parts.bad) {
        showTimeError();
        parts.bad.focus();
        parts.bad.select();
        return;
      }
      elapsed = timeMs(parts);
    }
    var syncEl = $("editSyncProblem");
    var payload = {
      elapsedMs: elapsed,
      info: info,
      syncProblem: !!(info && syncEl && syncEl.checked)
    };
    hideEditorError();
    setEditorBusy(true);
    Promise.resolve().then(function () { return current.save(payload); }).then(function (res) {
      if (OJP.editing !== current) return;
      setEditorBusy(false);
      if (!res || res.ok === false) {
        var message = (res && res.error) || OJ.i18n.t("未知错误");
        showEditorError(OJ.i18n.t("保存失败：{error}").replace("{error}", message));
        return;
      }
      flash(OJ.i18n.t("已更新"));
      finishEditor(true, elapsed);
    }, function () {
      if (OJP.editing !== current) return;
      setEditorBusy(false);
      showEditorError(OJ.i18n.t("保存失败"));
    });
  }

  function beginEdit(opts) {
    if (OJP.editing || !opts || typeof opts.save !== "function") return;
    buildTimeWheels();
    var info = opts.info || null;
    var value = Math.max(0, Math.min(OJ.MAX_DURATION_MS, Math.floor(Number(opts.ms) || 0)));
    var rating = "";
    if (info && info.rating != null) rating = String(info.rating);
    if (info && opts.ratingKey && OJP.clist && typeof OJP.clist.ratingFor === "function") {
      var found = OJP.clist.ratingFor(opts.ratingKey);
      if (found != null) rating = String(found);
    }
    OJP.editing = {
      el: opts.el || null,
      save: opts.save,
      originalMs: value,
      timeEditable: opts.timeEditable !== undefined ? !!opts.timeEditable : true,
      info: info,
      originalRating: rating,
      done: false,
      saving: false
    };
    timeReturnFocus = document.activeElement;
    var box = $("timeEditor");
    hideEditorError();
    $("timeEditSection").hidden = !OJP.editing.timeEditable;
    $("editInfoSection").hidden = !info;
    if (info) {
      fillEditPlatforms(info.platform || "");
      $("editPid").value = info.pid || "";
      $("editTitle").value = info.title || "";
      $("editRating").value = rating;
      $("editSyncProblem").checked = false;
    }
    box.hidden = false;
    timeWheelMute = 0;
    if (OJP.editing.timeEditable) {
      syncTimeRailSizes();
      moveTimeWheels(timeParts(value));
    }
  }

  function bindTimeEditor() {
    buildTimeWheels();
    timeFieldEls().forEach(function (input) {
      input.addEventListener("input", function () {
        var digits = input.value.replace(/\D/g, "").slice(0, 2);
        if (digits !== input.value) input.value = digits;
        hideEditorError();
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
          submitEdit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelEdit();
        }
      });
    });
    ["editPid", "editTitle"].forEach(function (id) {
      var input = $(id);
      if (!input) return;
      input.addEventListener("input", hideEditorError);
      input.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          submitEdit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelEdit();
        }
      });
    });
    var ratingInput = $("editRating");
    if (ratingInput) {
      ratingInput.addEventListener("input", function () {
        var digits = ratingInput.value.replace(/\D/g, "").slice(0, 5);
        if (digits !== ratingInput.value) ratingInput.value = digits;
        hideEditorError();
      });
      ratingInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          submitEdit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelEdit();
        }
      });
    }
    var platformSelect = $("editPlatform");
    if (platformSelect) platformSelect.addEventListener("change", hideEditorError);
    var syncBox = $("editSyncProblem");
    if (syncBox) syncBox.addEventListener("change", hideEditorError);
    $("timeApply").addEventListener("click", submitEdit);
    $("timeCancel").addEventListener("click", cancelEdit);
    $("timeEditor").addEventListener("click", function (event) {
      if (event.target === this) cancelEdit();
    });
  }

  /* 旧接口保留：只改用时的调用方仍可用；弹出前会确认 OJP.editing 空闲。 */
  function beginEditTime(el, ms, save) {
    beginEdit({
      el: el,
      ms: ms,
      timeEditable: true,
      info: null,
      save: function (payload) { return save(payload.elapsedMs); }
    });
  }

  function closeTimeEditor(commit, ms) {
    if (!commit) { cancelEdit(); return; }
    finishEditor(true, ms);
  }

  OJP.bindTimeEditor = bindTimeEditor;
  OJP.beginEdit = beginEdit;
  OJP.beginEditTime = beginEditTime;
  OJP.closeTimeEditor = closeTimeEditor;
})();
