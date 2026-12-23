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
    syncDraft: { token: "", gist: "" },
    hasToken: false
  };
  var live = [];
  var pendingPatch = null;
  var saveTimer = null;
  var toastTimer = null;
  var currentView = "now";
  var historyMode = "detail";
  var confirmKind = null;
  var actionPending = null;
  var actionReturnFocus = null;
  var dragPlatform = null;
  var dragStartOrder = null;
  var dragDropped = false;

  /* 动作图标统一来自 OJ.Icons，popup 不再维护第二份 SVG。 */

  /* 计时文字统一用界面无衬线字体，不再使用点阵字形。 */
  function setTime(el, text, color) {
    if (!el) return;
    el.textContent = text;
    if (color) el.style.color = color;
  }

  function $(id) { return document.getElementById(id); }

  var send = OJ.Msg.send;

  /* popup 模块共享接口：popup-*.js 在 popup.js 之后加载并挂到 window.OJP。 */
  var OJP = window.OJP = {
    state: state,
    editing: null,
    pendingRender: false,
    syncBusy: false,
    chipDragAt: 0,
    $: $,
    send: send,
    load: load,
    render: render,
    flash: flash,
    download: download,
    copyText: copyText,
    stamp: stamp,
    appVersion: appVersion,
    emptyBox: emptyBox,
    problemRow: problemRow,
    problemGrow: problemGrow,
    durationEl: durationEl,
    bindChipDrag: bindChipDrag
  };

  /* 模块函数入口：实现位于 popup-*.js。 */
  function bindTimeEditor() { return OJP.bindTimeEditor.apply(OJP, arguments); }
  function beginEdit() { return OJP.beginEdit.apply(OJP, arguments); }
  function closeTimeEditor() { return OJP.closeTimeEditor.apply(OJP, arguments); }
  function renderStats() { return OJP.renderStats.apply(OJP, arguments); }
  function rememberSyncDraft() { return OJP.rememberSyncDraft.apply(OJP, arguments); }
  function updateSyncOpenButton() { return OJP.updateSyncOpenButton.apply(OJP, arguments); }
  function renderSyncStatus() { return OJP.renderSyncStatus.apply(OJP, arguments); }
  function renderStorageNotes() { return OJP.renderStorageNotes.apply(OJP, arguments); }
  function archiveOldRecords() { return OJP.archiveOldRecords.apply(OJP, arguments); }
  function runSync() { return OJP.runSync.apply(OJP, arguments); }
  function disconnectSync() { return OJP.disconnectSync.apply(OJP, arguments); }
  function syncGistUrl() { return OJP.syncGistUrl.apply(OJP, arguments); }
  function exportTimerData() { return OJP.exportTimerData.apply(OJP, arguments); }
  function copyTimerData() { return OJP.copyTimerData.apply(OJP, arguments); }
  function exportSettings() { return OJP.exportSettings.apply(OJP, arguments); }
  function copySettings() { return OJP.copySettings.apply(OJP, arguments); }
  function exportAnalysisData() { return OJP.exportAnalysisData.apply(OJP, arguments); }
  function copyAnalysisData() { return OJP.copyAnalysisData.apply(OJP, arguments); }
  function bindBackupDrop() { return OJP.bindBackupDrop.apply(OJP, arguments); }
  function openBackupImport() { return OJP.openBackupImport.apply(OJP, arguments); }
  function closeBackupImport() { return OJP.closeBackupImport.apply(OJP, arguments); }
  function previewBackupImport() { return OJP.previewBackupImport.apply(OJP, arguments); }
  function confirmBackupImport() { return OJP.confirmBackupImport.apply(OJP, arguments); }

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
      if (OJP.clist && typeof OJP.clist.onStateLoaded === "function") OJP.clist.onStateLoaded();
    }).catch(function () { /* 忽略 */ });
  }

  function iconBtn(kind, label, handler, tone) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ic" + (tone ? " " + tone : "");
    b.title = label;
    b.setAttribute("aria-label", label);
    b.innerHTML = OJ.Icons.action(kind);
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
    if (status === "paused") return "#5f6274";
    return "var(--hi)";
  }

  function setActionTone(el, tone) {
    if (!el) return;
    OJ.Timer.actionTones.forEach(function (name) {
      el.classList.toggle(name, tone === name);
    });
  }

  function textBtn(label, title, handler, tone) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn" + (tone ? " " + tone : "");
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
          flash(r && r.ok ? OJ.i18n.t("已删除计时") : OJ.i18n.t("删除失败"));
        }
        if (spec.action === "markac" && options.flashMarkac && r && r.ok !== false) {
          flash(OJ.i18n.t("已完成 · 已写入记录"));
        }
        return r;
      });
    }
    return p.then(function () { return load(); });
  }

  function actionButton(spec, handler) {
    var title = spec.disabled ? spec.title + OJ.i18n.t("（当前不可用）") : spec.title;
    var tone = spec.tone || "";
    var btn = textBtn(spec.label, title, function () { handler(spec); }, tone);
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
      row.title = OJ.i18n.t("打开题目");
      row.addEventListener("click", function () { ext.tabs.create({ url: url }); });
    }
    return row;
  }

  function problemGrow(titleText, titleAttr, subText, subTitle, key) {
    var grow = document.createElement("div");
    grow.className = "grow";
    var title = document.createElement("div");
    title.className = "title";
    title.textContent = titleText || "";
    if (titleAttr) title.title = titleAttr;
    var sub = document.createElement("div");
    sub.className = "sub";
    if (Array.isArray(subText)) {
      subText.forEach(function (part) {
        if (part && typeof part === "object") {
          if (part.ratingKey) {
            var ratingWrap = document.createElement("span");
            ratingWrap.className = "diffRatingWrap";
            ratingWrap.hidden = true;
            ratingWrap.appendChild(document.createTextNode(" · "));
            var rating = document.createElement("span");
            rating.className = "diffRating";
            rating.setAttribute("data-clist-rating", part.ratingKey);
            rating.hidden = true;
            ratingWrap.appendChild(rating);
            sub.appendChild(ratingWrap);
          }
          return;
        }
        sub.appendChild(document.createTextNode(String(part)));
      });
    } else {
      sub.textContent = subText || "";
    }
    if (subTitle) sub.title = subTitle;
    grow.appendChild(title);
    grow.appendChild(sub);
    if (key && OJP.clist && typeof OJP.clist.decorateGrow === "function") OJP.clist.decorateGrow(grow, key);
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
    setActionTone($("nowConfirmYes"), OJ.Timer.actionTone(action));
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
    $("actionConfirmTitle").textContent = confirm.title || OJ.i18n.t("确认操作");
    $("actionConfirmText").textContent = confirm.text;
    setActionTone($("actionConfirmYes"), OJ.Timer.actionTone(spec.action));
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

  /* 打开统一的「编辑」弹窗：用时 + 题目信息 + 是否同步改绑计时器。 */
  function openTimerEditor(t, el, timeEditable) {
    beginEdit({
      el: el,
      ms: OJ.elapsedMs(t),
      timeEditable: !!timeEditable,
      info: {
        title: t.title || "",
        pid: t.displayPid || t.pid || "",
        platform: t.displayPlatform || t.platform || ""
      },
      ratingKey: t.key,
      save: function (payload) {
        return send({
          type: OJ.Msg.EDIT_TIMER,
          key: t.key,
          elapsedMs: payload.elapsedMs == null ? OJ.elapsedMs(t) : payload.elapsedMs,
          info: payload.info,
          syncProblem: payload.syncProblem
        });
      }
    });
  }

  function openHistoryEditor(h, el) {
    beginEdit({
      el: el,
      ms: h.durationMs,
      timeEditable: true,
      info: {
        title: h.title || "",
        pid: h.pid || "",
        platform: h.platform || ""
      },
      ratingKey: h.key,
      save: function (payload) {
        return send({
          type: OJ.Msg.EDIT_HISTORY,
          key: h.key,
          acAt: h.acAt,
          durationMs: payload.elapsedMs,
          info: payload.info,
          syncProblem: payload.syncProblem
        });
      }
    });
  }

  function activeRow(t, showPlatform) {
    var row = problemRow("item", t.status, t.key, t.url);
    var shownPlatform = t.displayPlatform || t.platform;
    var shownPid = t.displayPid || t.pid;
    var platform = showPlatform ? ((OJ.PLATFORMS[shownPlatform] || {}).name || shownPlatform) + " · " : "";
    var note = t.lastError ? OJ.i18n.t(" · 检测异常") : "";
    var subParts = [platform + shownPid, { ratingKey: t.key }, " · " + OJ.Timer.statusText(t) + note];
    if (t.lastError) subParts.push("：" + t.lastError);
    row.appendChild(problemGrow(t.title || shownPid,
      shownPid + (t.title ? " · " + t.title : ""), subParts, t.lastError || "", t.key));

    var dur = durationEl(OJ.elapsedMs(t), t.status);
    var durLine = document.createElement("div");
    durLine.className = "durLine";
    durLine.appendChild(dur);
    if (t.status !== "idle") live.push({ key: t.key, el: dur });
    var editTime = iconBtn("edit", OJ.i18n.t("编辑这条计时"), function () {
      openTimerEditor(t, dur, t.status === "running" || t.status === "paused");
    }, "blue");
    editTime.setAttribute("data-edit-active", t.key);
    durLine.appendChild(editTime);

    var ops = document.createElement("div");
    ops.className = "ops";
    renderActionBar(ops, t, null, function (spec) {
      requestTimerAction(t, spec, { flashRemove: true, flashMarkac: true });
    });
    row.appendChild(durLine);
    row.appendChild(ops);
    return row;
  }

  function histRow(h, pbMarks) {
    var row = problemRow("item hist", "ac", h.key, h.url);
    var platform = (OJ.PLATFORMS[h.platform] || {}).name || h.platform;
    var subParts = [platform + " · " + h.pid, { ratingKey: h.key }, " · " + OJ.fmtRel(h.acAt) + (h.manual ? OJ.i18n.t(" · 手动标记") : "")];
    row.appendChild(problemGrow(h.title || h.pid,
      h.pid + (h.title ? " · " + h.title : ""), subParts, undefined, h.key));

    var dur = durationEl(h.durationMs, "ac");
    if (pbMarks && pbMarks[h.key + "@" + h.acAt]) {
      dur.classList.add("isPb");
      /* durationEl 会写内联颜色，PB 绿色也要走内联才能盖住；绿色取调色盘 --ok。 */
      dur.style.color = "var(--ok)";
      dur.title = OJ.i18n.t("本题历史最快");
    }
    row.appendChild(dur);

    var ops = document.createElement("div");
    ops.className = "ops";
    var editBtn = iconBtn("edit", OJ.i18n.t("编辑这条记录"), function () {
      openHistoryEditor(h, dur);
    }, "blue");
    editBtn.setAttribute("data-edit-history", h.key);
    ops.appendChild(editBtn);
    ops.appendChild(iconBtn("trash", OJ.i18n.t("删除这条记录"), function () {
      send({ type: "removeHistory", key: h.key, acAt: h.acAt }).then(function (r) {
        flash(r && r.ok ? OJ.i18n.t("已删除记录") : OJ.i18n.t("删除失败"));
        load();
      });
    }, "danger"));
    row.appendChild(ops);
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
    if (OJP.clist && typeof OJP.clist.decorateNow === "function") OJP.clist.decorateNow(cur.key);
    $("nowState").textContent = OJ.Timer.statusText(t);
    $("nowState").dataset.status = t ? t.status : "idle";

    var status = t ? t.status : "idle";
    var nowEl = $("nowClock");
    nowEl.dataset.status = status;
    setTime(nowEl, t ? OJ.fmtDuration(OJ.elapsedMs(t)) : "--:--", durationColor(status));
    var openEl = $("nowOpen");
    if (openEl) openEl.hidden = !cur.url;
    var nowEditEl = $("nowEdit");
    if (nowEditEl) nowEditEl.hidden = !t;
    var editable = !!t && (status === "running" || status === "paused");
    nowEl.classList.toggle("editable", editable);
    nowEl.tabIndex = editable ? 0 : -1;
    if (editable) {
      nowEl.setAttribute("role", "button");
      nowEl.title = OJ.i18n.t("点击编辑当前用时");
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



  function renderHistory() {
    var idx = OJ.problemIndex(state.history);

    var active = OJ.activeTimers(state.timers);
    var activeList = $("activeList");
    activeList.textContent = "";
    $("activeHint").textContent = active.length ? OJ.i18n.t("{n} 个").replace("{n}", active.length) : "";
    if (!active.length) {
      activeList.appendChild(emptyBox(OJ.i18n.t("还没有解题计时")));
    } else {
      active.forEach(function (t) { activeList.appendChild(activeRow(t, true)); });
    }

    var list = $("histList");
    list.textContent = "";
    /* 每条 AC 一行；同题最快的一条带 PB 标记。 */
    var hist = state.history.slice(0, 40);
    $("histHint").textContent = state.history.length ? OJ.i18n.t("{n} 条").replace("{n}", state.history.length) : "";
    if (!hist.length) {
      list.appendChild(emptyBox(OJ.i18n.t("还没有记录，先去 AC 一题吧")));
      return;
    }
    var pbMarks = {};
    var seenKeys = {};
    hist.forEach(function (h) {
      if (h && !seenKeys[h.key]) {
        seenKeys[h.key] = true;
        if (idx[h.key] && idx[h.key].count > 1) {
          var best = OJ.personalBest(OJ.problemRecords(state.history, h.key));
          if (best) pbMarks[h.key + "@" + best.acAt] = true;
        }
      }
    });
    hist.forEach(function (h) { list.appendChild(histRow(h, pbMarks)); });
  }

  function renderSettings() {
    var s = state.settings;
    if ($("language")) $("language").value = OJ.i18n.preference();
    $("showPill").checked = s.showPill !== false;
    $("notify").checked = s.notify !== false;
    $("autoPause").value = String(Number(s.autoPauseMinutes) || 0);
    $("autoSync").value = String(OJ.normalizeAutoSyncMinutes(s.autoSyncMinutes));
    var sy = state.sync || OJ.SYNC_DEFAULTS;
    var gistInput = $("syncGist");
    var connected = !!sy.gistId;
    if (gistInput) {
      if (document.activeElement !== gistInput) {
        gistInput.value = connected ? (sy.gistId || "") : (state.syncDraft.gist || "");
      }
      gistInput.readOnly = connected;
      gistInput.tabIndex = connected ? -1 : 0;
      gistInput.title = connected ? OJ.i18n.t("已绑定，点击复制 Gist 链接") : "";
    }
    var tokenInput = $("syncToken");
    if (tokenInput) {
      if (connected && state.hasToken) {
        tokenInput.value = "";
        tokenInput.disabled = true;
        tokenInput.placeholder = OJ.i18n.t("已储存 Token 到本地");
      } else {
        tokenInput.disabled = OJP.syncBusy;
        if (document.activeElement !== tokenInput) tokenInput.value = state.syncDraft.token || "";
        tokenInput.placeholder = connected ? OJ.i18n.t("未找到本机 Token，请重新输入") : OJ.i18n.t("只保存在本机，不上传 GitHub");
      }
    }
    var disconnect = $("syncDisconnect");
    if (disconnect) disconnect.disabled = OJP.syncBusy || !connected;
    updateSyncOpenButton();
    if (!OJP.syncBusy) renderSyncStatus();
    renderStorageNotes();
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
    if (OJP.editing) {
      OJP.pendingRender = true;
      return;
    }
    OJP.pendingRender = false;
    live = [];
    renderNow();
    renderHistory();
    renderStats();
    renderSettings();
    try {
      var info = OJ.versionInfo(ext.runtime.getManifest());
      var ver = $("ver");
      ver.textContent = info.text;
      ver.title = OJ.i18n.t("版本 {name}").replace("{name}", info.name);
      ver.classList.toggle("test", info.isTest);
      var projectVer = $("projectVersion");
      if (projectVer) projectVer.textContent = info.text;
    } catch (e) { /* 忽略 */ }
  }

  function tick() {
    if (!live.length) return;
    var now = Date.now();
    live.forEach(function (row) {
      if (OJP.editing && row.el === OJP.editing.el) return;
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

  /* 统计页平台芯片的拖动排序：拖动时即时插入，松手后持久化；取消则恢复原位。
     “全部”始终在首位，不可拖动，也不能被插到它左侧。 */
  function chipFromEvent(event, nav) {
    var el = event.target;
    while (el && el !== nav) {
      if (el.classList && el.classList.contains("pchip")) return el;
      el = el.parentNode;
    }
    return null;
  }

  function chipByPlatform(p) {
    return document.querySelector('#statsNav .pchip[data-platform="' + p + '"]');
  }

  function currentChipOrder() {
    var nav = $("statsNav");
    if (!nav) return [];
    return Array.prototype.map.call(nav.querySelectorAll(".pchip[data-platform]"), function (el) {
      return el.getAttribute("data-platform");
    }).filter(function (p) { return p !== "all"; });
  }

  function applyChipOrder(order) {
    var nav = $("statsNav");
    if (!nav || !order) return;
    var all = nav.querySelector('.pchip[data-platform="all"]');
    order.forEach(function (p) {
      var chip = chipByPlatform(p);
      if (chip && chip !== all) nav.appendChild(chip);
    });
    if (all) nav.insertBefore(all, nav.firstChild);
  }

  function restoreChipOrder(order) {
    applyChipOrder(order);
  }

  function endChipDrag() {
    var chip = dragPlatform ? chipByPlatform(dragPlatform) : null;
    if (chip) chip.classList.remove("dragging");
    dragPlatform = null;
    dragStartOrder = null;
    dragDropped = false;
  }

  function saveChipOrder() {
    var order = currentChipOrder();
    if (!order.length) return;
    state.settings.platformOrder = order;
    saveSettings({ platformOrder: order });
  }

  function bindChipDrag(nav) {
    if (!nav || nav.getAttribute("data-drag-bound") === "1") return;
    nav.setAttribute("data-drag-bound", "1");
    nav.addEventListener("dragstart", function (event) {
      var chip = chipFromEvent(event, nav);
      if (!chip || chip.getAttribute("data-platform") === "all") { event.preventDefault(); return; }
      dragPlatform = chip.getAttribute("data-platform");
      dragStartOrder = currentChipOrder();
      dragDropped = false;
      OJP.chipDragAt = Date.now();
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
      var dragged = chipByPlatform(dragPlatform);
      if (!dragged) return;
      if (chip && chip.getAttribute("data-platform") === "all") {
        nav.insertBefore(dragged, chip.nextSibling);
        return;
      }
      if (!chip || chip === dragged) return;
      var rect = chip.getBoundingClientRect();
      var after = event.clientX > rect.left + rect.width / 2;
      nav.insertBefore(dragged, after ? chip.nextSibling : chip);
    });
    nav.addEventListener("drop", function (event) {
      if (!dragPlatform) return;
      event.preventDefault();
      dragDropped = true;
      saveChipOrder();
      endChipDrag();
    });
    nav.addEventListener("dragend", function () {
      if (!dragPlatform) return;
      if (!dragDropped) restoreChipOrder(dragStartOrder);
      endChipDrag();
    });
  }

  /* 记录页页内的 明细 / 统计 切换：单枚横向拨码开关，点击在左（明细）与右（统计）之间切换。 */
  function setHistoryMode(mode) {
    var next = mode === "stats" ? "stats" : "detail";
    var view = $("viewHistory");
    if (!view) return;
    var changed = next !== historyMode;
    historyMode = next;
    view.classList.toggle("mode-detail", next === "detail");
    view.classList.toggle("mode-stats", next === "stats");
    var toggle = $("recordMode");
    if (toggle) {
      var on = next === "stats";
      toggle.setAttribute("aria-checked", on ? "true" : "false");
      toggle.setAttribute("title", on ? OJ.i18n.t("切换到明细") : OJ.i18n.t("切换到统计"));
    }
    if (changed) {
      view.scrollTop = 0;
      var scroller = $("statsScroll");
      if (scroller) scroller.scrollTop = 0;
      var detailScroller = $("detailScroll");
      if (detailScroller) detailScroller.scrollTop = 0;
    }
  }

  function setupHistoryMode() {
    var toggle = $("recordMode");
    if (toggle) {
      toggle.addEventListener("click", function () {
        setHistoryMode(historyMode === "stats" ? "detail" : "stats");
      });
    }
    setHistoryMode(historyMode);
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
      var activeScroll = activeView && activeView.querySelector(".statsScroll");
      if (activeScroll) activeScroll.scrollTop = 0;
      var activeDetail = activeView && activeView.querySelector(".detailScroll");
      if (activeDetail) activeDetail.scrollTop = 0;
    }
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
      label.title = OJ.i18n.t("在记录页统计中显示 {name}").replace("{name}", meta.name);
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

  function buildOjAccounts() {
    var box = $("ojAccounts");

    OJ.platformOrder(state.settings).forEach(function (p) {
      var meta = OJ.PLATFORMS[p];
      var row = document.createElement("div");
      row.className = "ojAccountRow";
      row.dataset.platform = p;
      /* 行 1：图标 + 平台名 + 自动计时开关；手动平台禁用开关。 */
      var head = document.createElement("div");
      head.className = "ojAccountHead";
      head.innerHTML = OJ.gemSvg(p);
      var name = document.createElement("span");
      name.className = "ojAccountName";
      name.textContent = meta.name;
      head.appendChild(name);
      var auto = document.createElement("label");
      auto.className = "switch ojAuto";
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.id = "auto-" + p;
      cb.setAttribute("data-auto", p);
      var cbText = document.createElement("span");
      cbText.textContent = OJ.i18n.t("自动计时");
      auto.appendChild(cb);
      auto.appendChild(cbText);
      if (meta.manualOnly) {
        cb.disabled = true;
        auto.title = OJ.i18n.t("该平台只支持手动开始与手动标记");
      } else {
        auto.title = OJ.i18n.t("进入题目页时自动开始计时");
      }
      head.appendChild(auto);
      row.appendChild(head);
      /* 行 2：账号输入；手动平台保留空占位，保证各平台行等高。 */
      var body = document.createElement("div");
      body.className = "ojAccountBody";
      if (!meta.manualOnly && !meta.noAccount) {
        var handle = document.createElement("div");
        handle.className = "ojHandle";
        var caption = document.createElement("span");
        caption.textContent = meta.accountLabel;
        caption.id = "handleLabel-" + p;
        var input = document.createElement("input");
        input.type = "text";
        input.id = "handle-" + p;
        input.setAttribute("data-handle", p);
        input.setAttribute("aria-labelledby", caption.id);
        input.autocomplete = "off";
        input.spellcheck = false;
        input.placeholder = handlePlaceholder(p);
        handle.appendChild(caption);
        handle.appendChild(input);
        body.appendChild(handle);
      } else {
        body.setAttribute("aria-hidden", "true");
      }
      row.appendChild(body);
      /* 行 3：提示；没有提示的平台同样保留占位，保证三段结构一致。 */
      var hint = document.createElement("p");
      hint.className = "formNote ojAccountHint";
      if (meta.hint) {
        hint.textContent = meta.hint;
      } else {
        hint.setAttribute("aria-hidden", "true");
      }
      row.appendChild(hint);
      box.appendChild(row);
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

  function saveSettings(patch) {
    state.settings = OJ.mergeSettings(Object.assign({}, state.settings, patch));
    return OJ.Msg.send({ type: OJ.Msg.SETTINGS_SAVE, settings: patch }).then(function (r) {
      if (r && r.ok && r.settings) state.settings = r.settings;
      if (r && r.ok) flash(OJ.i18n.t("已保存"));
      return r;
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
    flash(OJ.i18n.t("已导出诊断信息"));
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
    var editBtn = $("nowEdit");
    if (editBtn) {
      editBtn.innerHTML = OJ.Icons.action("edit");
      editBtn.addEventListener("click", function () {
        var cur = state.ui && state.ui.current;
        var t = cur && state.timers[cur.key];
        if (!t) return;
        openTimerEditor(t, editBtn, t.status === "running" || t.status === "paused");
      });
    }
    function editNow() {
      var cur = state.ui && state.ui.current;
      var t = cur && state.timers[cur.key];
      if (!t || (t.status !== "running" && t.status !== "paused")) return;
      openTimerEditor(t, clock, true);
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
    setUpdateStatus(OJ.i18n.t("检查中…"), null);
    fetchLatestRelease(0).then(function (data) {
      var tag = data && typeof data.tag_name === "string" ? data.tag_name : "";
      if (!tag) { var relErr = new Error("bad release"); relErr.code = "bad-release"; throw relErr; }
      var published = data && typeof data.published_at === "string" ? data.published_at : "";
      var url = data && typeof data.html_url === "string" ? data.html_url : "";
      if (url.indexOf(REPO_URL + "/releases/") !== 0) url = RELEASES_URL;
      var result = OJ.updateCheckStatus(info.version, info.name, tag, published);
      if (result.kind === "invalid") { var verErr = new Error("bad version"); verErr.code = "bad-version"; throw verErr; }
      setUpdateStatus(result.text, result.newer ? { label: OJ.i18n.t("查看更新"), url: url } : null);
    }).catch(function (err) {
      var code = err && err.code ? String(err.code) : "";
      var text = OJ.i18n.t("检查失败，请稍后重试");
      if (code === "timeout") text = OJ.i18n.t("检查失败：请求超时");
      else if (code === "network") text = OJ.i18n.t("检查失败：网络不可达");
      else if (code === "http-403" || code === "http-429") text = OJ.i18n.t("检查失败：GitHub 拒绝访问（{code}）").replace("{code}", code.slice(5));
      else if (code.indexOf("http-") === 0) text = OJ.i18n.t("检查失败：HTTP {code}").replace("{code}", code.slice(5));
      else if (code === "bad-release") text = OJ.i18n.t("检查失败：未找到发布信息");
      else if (code === "bad-version") text = OJ.i18n.t("检查失败：版本信息异常");
      if (typeof console !== "undefined" && console.warn) console.warn("[OJ Timer] 检查更新失败", err);
      setUpdateStatus(text, { label: OJ.i18n.t("打开 Releases"), url: RELEASES_URL });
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
    var language = $("language");
    if (language) language.addEventListener("change", function () {
      var sel = this;
      var nextPref = OJ.i18n.normalizePreference(sel.value);
      flushSave();
      saveSettings({ language: nextPref }).then(function (r) {
        if (r && r.ok) {
          OJ.i18n.setPreference(nextPref);
          location.reload();
        } else {
          sel.value = OJ.i18n.preference();
        }
      }).catch(function () { sel.value = OJ.i18n.preference(); });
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
          renderStats();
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
    $("historyCapArchive").addEventListener("click", archiveOldRecords);
    $("exportSettings").addEventListener("click", exportSettings);
    $("copySettings").addEventListener("click", copySettings);
    $("exportAnalysis").addEventListener("click", exportAnalysisData);
    $("copyAnalysis").addEventListener("click", copyAnalysisData);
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
      copyText(url).then(function (ok) { flash(ok ? OJ.i18n.t("已复制 Gist 链接") : OJ.i18n.t("复制失败")); });
    });
    $("syncToken").addEventListener("input", rememberSyncDraft);
    $("syncGist").addEventListener("input", rememberSyncDraft);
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
    window.addEventListener("pagehide", function () {
      flushSave();
      rememberSyncDraft();
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    OJ.i18n.init().then(initPopup);
  });

  function initPopup() {
    OJ.i18n.apply(document);
    buildOjToggles();
    bindTimeEditor();
    buildOjAccounts();
    var logo = $("brandLogo");
    if (logo) logo.innerHTML = OJ.Icons.tile("hourglass", 24);
    var gems = document.querySelectorAll("[data-gem]");
    for (var gi = 0; gi < gems.length; gi++) {
      gems[gi].innerHTML = OJ.gemSvg(gems[gi].getAttribute("data-gem"));
    }
    setupTabs();
    setupHistoryMode();
    bindNow();
    bind();
    OJ.readSyncDraft().then(function (draft) {
      if (!state.syncDraft.token && !state.syncDraft.gist) {
        state.syncDraft = draft || { token: "", gist: "" };
      }
      load(true);
    });
    setInterval(tick, 500);
    ext.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local") return;
      if (changes.settings) {
        var nextPref = OJ.i18n.normalizePreference((changes.settings.newValue || {}).language);
        if (nextPref !== OJ.i18n.preference()) {
          location.reload();
          return;
        }
      }
      if (changes.timers || changes.history || changes.settings || changes.ui || changes.sync) load();
    });
  }
})();
