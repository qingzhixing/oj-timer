/* OJ Timer — popup 同步：同步草稿、Gist 状态、手动同步与断开。 */
(function () {
  "use strict";
  var OJP = window.OJP;
  var OJ = window.OJ;
  var state = OJP.state;
  var $ = OJP.$;
  var send = OJP.send;
  var flash = OJP.flash;
  var load = OJP.load;

  function rememberSyncDraft() {
    var tokenEl = $("syncToken");
    var gistEl = $("syncGist");
    state.syncDraft = {
      token: tokenEl && !tokenEl.disabled ? tokenEl.value : "",
      gist: gistEl && !gistEl.readOnly ? gistEl.value : ""
    };
    OJ.saveSyncDraft(state.syncDraft);
  }

  function forgetSyncDraft() {
    state.syncDraft = { token: "", gist: "" };
    OJ.clearSyncDraft();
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

  function renderStorageNotes() {
    var ui = state.ui || {};
    var historyNote = $("historyFullNote");
    if (historyNote) {
      var full = ui.historyFull === true;
      historyNote.hidden = !full;
      historyNote.textContent = full
        ? "本机 AC 记录已达浏览器存储配额上限，最早的记录被丢弃；建议先导出备份再清理旧记录。"
        : "";
      if (full) historyNote.setAttribute("data-tone", "warn");
      else historyNote.removeAttribute("data-tone");
    }
    var gistNote = $("gistBudgetNote");
    if (gistNote) {
      var level = ui.gistBudget;
      var text = "";
      if (level === "full") {
        text = "云端 Gist 已接近 1 MB 上限：云端只保留最近 " + OJ.SYNC_HISTORY_LIMIT +
          " 条记录，请先导出备份，并考虑换用 GitHub 仓库同步。";
      } else if (level === "warn") {
        text = "云端 Gist 已用掉八成体积预算：只同步最近 " + OJ.SYNC_HISTORY_LIMIT +
          " 条 AC 记录，建议换用 GitHub 仓库同步。";
      }
      gistNote.hidden = !text;
      gistNote.textContent = text;
      if (text) gistNote.setAttribute("data-tone", level === "full" ? "error" : "warn");
      else gistNote.removeAttribute("data-tone");
    }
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
    button.disabled = OJP.syncBusy || !url;
    button.title = url ? "在 GitHub 打开 Gist" : "同步创建 Gist 后可打开";
    button.setAttribute("aria-label", button.title);
  }

  function runSync() {
    if (OJP.syncBusy) return;
    rememberSyncDraft();
    var tokenEl = $("syncToken");
    var gistEl = $("syncGist");
    var token = tokenEl && !tokenEl.disabled ? tokenEl.value.trim() : "";
    var gistId = gistEl ? gistEl.value.trim() : "";
    OJP.syncBusy = true;
    $("syncRun").disabled = true;
    $("syncDisconnect").disabled = true;
    updateSyncOpenButton();
    showSyncStatus("同步中…");
    send({ type: OJ.Msg.SYNC_RUN, token: token, gistId: gistId }).then(function (res) {
      OJP.syncBusy = false;
      $("syncRun").disabled = false;
      $("syncDisconnect").disabled = !state.sync.gistId;
      updateSyncOpenButton();
      if (!res || !res.ok) {
        var msg = (res && res.error) || "同步失败";
        if (res && res.partial) msg = "已合并本地，但上传失败：" + msg;
        return load().then(function () { showSyncStatus(appendNextSync(msg), "error"); });
      }
      if (tokenEl) tokenEl.value = "";
      forgetSyncDraft();
      return load().then(function () { renderSyncStatus("ok"); });
    }).catch(function (err) {
      OJP.syncBusy = false;
      $("syncRun").disabled = false;
      $("syncDisconnect").disabled = !state.sync.gistId;
      updateSyncOpenButton();
      showSyncStatus(appendNextSync("同步失败：" + ((err && err.message) || "未知错误")), "error");
    });
  }

  function disconnectSync() {
    if (OJP.syncBusy) return;
    OJP.syncBusy = true;
    $("syncRun").disabled = true;
    $("syncDisconnect").disabled = true;
    updateSyncOpenButton();
    showSyncStatus("正在断开…");
    send({ type: OJ.Msg.SYNC_DISCONNECT }).then(function (res) {
      OJP.syncBusy = false;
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
      forgetSyncDraft();
      return load().then(function () { showSyncStatus("已断开：Gist 绑定与本机 Token 已清除", "ok"); });
    }).catch(function () {
      OJP.syncBusy = false;
      $("syncRun").disabled = false;
      $("syncDisconnect").disabled = !state.sync.gistId;
      updateSyncOpenButton();
      showSyncStatus("断开失败", "error");
    });
  }

  OJP.rememberSyncDraft = rememberSyncDraft;
  OJP.runSync = runSync;
  OJP.disconnectSync = disconnectSync;
  OJP.syncGistUrl = syncGistUrl;
  OJP.updateSyncOpenButton = updateSyncOpenButton;
  OJP.renderSyncStatus = renderSyncStatus;
  OJP.renderStorageNotes = renderStorageNotes;
})();
