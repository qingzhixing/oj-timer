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
    try { return new Date(Number(ts)).toLocaleString(OJ.i18n.locale() === "zh-CN" ? "zh-CN" : "en-US", { hour12: false }); }
    catch (e) { return ""; }
  }

  function nextSyncHint() {
    var minutes = OJ.normalizeAutoSyncMinutes(state.settings.autoSyncMinutes);
    if (!minutes) return "";
    var sy = state.sync || OJ.SYNC_DEFAULTS;
    if (!sy.gistId) return OJ.i18n.t("自动同步：连接 Gist 后生效");
    if (!state.hasToken) return OJ.i18n.t("自动同步：填写 Token 后生效");
    if (!sy.nextSyncAt || Number(sy.nextSyncAt) <= Date.now()) return "";
    return OJ.i18n.t("下次同步：{time}").replace("{time}", formatSyncTime(sy.nextSyncAt));
  }

  function appendNextSync(text) {
    var hint = nextSyncHint();
    return hint ? text + "\n" + hint : text;
  }

  function renderSyncStatus(tone) {
    var sy = state.sync || OJ.SYNC_DEFAULTS;
    var lines = [];
    if (sy.lastError) {
      lines.push(OJ.i18n.t("上次同步失败：{error}").replace("{error}", sy.lastError));
    } else if (sy.lastSyncAt) {
      lines.push(OJ.i18n.t("上次同步：{time}").replace("{time}", formatSyncTime(sy.lastSyncAt)));
      var summary = (sy.lastSummaryData ? OJ.syncResultSummary(sy.lastSummaryData) : "") || sy.lastSummary;
      if (summary) lines.push(OJ.i18n.t("同步信息：{summary}").replace("{summary}", summary));
    } else {
      lines.push(OJ.i18n.t("尚未同步"));
    }
    var hint = nextSyncHint();
    if (hint) lines.push(hint);
    showSyncStatus(lines.join("\n"), tone);
  }

  /* 本机记录容量：接近或超过上限时说明当前条数与覆盖范围，并提示可以归档。 */
  function renderHistoryCapacityNote() {
    var note = $("historyCapNote");
    if (!note) return;
    var total = (state.history || []).length;
    var limit = OJ.SYNC_HISTORY_LIMIT;
    var text = "";
    var tone = "";
    if (total >= limit) {
      text = OJ.i18n.t("本机已存 {n} 条 AC 记录，已达到同步与备份保留上限：更早的记录不再参与同步和备份，最近的记录写入时也可能被浏览器存储配额挤掉。可以先「归档旧记录」再清理。").replace("{n}", total);
      tone = "error";
    } else if (total >= Math.floor(limit * 0.8)) {
      text = OJ.i18n.t("本机已存 {n} 条 AC 记录，接近 {limit} 条同步上限：超出后最早的一条会逐渐不再参与同步和备份。可以先「归档旧记录」。").replace("{n}", total).replace("{limit}", limit);
      tone = "warn";
    }
    note.hidden = !text;
    note.textContent = text;
    if (tone) note.setAttribute("data-tone", tone);
    else note.removeAttribute("data-tone");
  }

  /* 同步条数：云端 Gist 只收发最近 SYNC_HISTORY_LIMIT 条，超出时说明首条记录时间。 */
  function renderSyncLimitNote() {
    var note = $("syncLimitNote");
    if (!note) return;
    var sy = state.sync || OJ.SYNC_DEFAULTS;
    var total = (state.history || []).length;
    var text = "";
    var tone = "";
    if (total > OJ.SYNC_HISTORY_LIMIT) {
      var info = OJ.syncHistoryInfo(state.history, [], null, [], []);
      text = OJ.i18n.t("同步只包含最近 {n} 条 AC 记录，更早的 {m} 条只保存在本机；需要保留请先「导出计时数据」。").replace("{n}", info.synced).replace("{m}", info.dropped);
      tone = "warn";
    } else if (sy && sy.gistId && total > OJ.SYNC_HISTORY_LIMIT * 0.8) {
      text = OJ.i18n.t("本机记录 {n} 条，接近同步上限 {limit} 条：超出后更早的记录不会进入 Gist。").replace("{n}", total).replace("{limit}", OJ.SYNC_HISTORY_LIMIT);
      tone = "warn";
    }
    note.hidden = !text;
    note.textContent = text;
    if (tone) note.setAttribute("data-tone", tone);
    else note.removeAttribute("data-tone");
  }

  function renderStorageNotes() {
    var ui = state.ui || {};
    var historyNote = $("historyFullNote");
    if (historyNote) {
      var full = ui.historyFull === true;
      historyNote.hidden = !full;
      historyNote.textContent = full
        ? OJ.i18n.t("本机 AC 记录已达浏览器存储配额上限，最早的记录被丢弃；建议先导出备份再清理旧记录。")
        : "";
      if (full) historyNote.setAttribute("data-tone", "warn");
      else historyNote.removeAttribute("data-tone");
    }
    renderHistoryCapacityNote();
    renderSyncLimitNote();
    var gistNote = $("gistBudgetNote");
    if (gistNote) {
      var level = ui.gistBudget;
      var text = "";
      if (level === "full") {
        text = OJ.i18n.t("云端 Gist 已接近 1 MB 上限：云端只保留最近 {limit} 条记录，请先导出备份，并考虑换用 GitHub 仓库同步。").replace("{limit}", OJ.SYNC_HISTORY_LIMIT);
      } else if (level === "warn") {
        text = OJ.i18n.t("云端 Gist 已用掉八成体积预算：只同步最近 {limit} 条 AC 记录，建议换用 GitHub 仓库同步。").replace("{limit}", OJ.SYNC_HISTORY_LIMIT);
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
    button.title = url ? OJ.i18n.t("在 GitHub 打开 Gist") : OJ.i18n.t("同步创建 Gist 后可打开");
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
    showSyncStatus(OJ.i18n.t("同步中…"));
    send({ type: OJ.Msg.SYNC_RUN, token: token, gistId: gistId }).then(function (res) {
      OJP.syncBusy = false;
      $("syncRun").disabled = false;
      $("syncDisconnect").disabled = !state.sync.gistId;
      updateSyncOpenButton();
      if (!res || !res.ok) {
        var msg = (res && res.error) || OJ.i18n.t("同步失败");
        if (res && res.partial) msg = OJ.i18n.t("已合并本地，但上传失败：{error}").replace("{error}", msg);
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
      showSyncStatus(appendNextSync(OJ.i18n.t("同步失败：{error}").replace("{error}", (err && err.message) || OJ.i18n.t("未知错误"))), "error");
    });
  }

  function disconnectSync() {
    if (OJP.syncBusy) return;
    OJP.syncBusy = true;
    $("syncRun").disabled = true;
    $("syncDisconnect").disabled = true;
    updateSyncOpenButton();
    showSyncStatus(OJ.i18n.t("正在断开…"));
    send({ type: OJ.Msg.SYNC_DISCONNECT }).then(function (res) {
      OJP.syncBusy = false;
      $("syncRun").disabled = false;
      if (!res || !res.ok) {
        $("syncDisconnect").disabled = !state.sync.gistId;
        updateSyncOpenButton();
        return showSyncStatus(OJ.i18n.t("断开失败"), "error");
      }
      var tokenEl = $("syncToken");
      var gistEl = $("syncGist");
      if (tokenEl) tokenEl.value = "";
      if (gistEl) gistEl.value = "";
      forgetSyncDraft();
      return load().then(function () { showSyncStatus(OJ.i18n.t("已断开：Gist 绑定与本机 Token 已清除"), "ok"); });
    }).catch(function () {
      OJP.syncBusy = false;
      $("syncRun").disabled = false;
      $("syncDisconnect").disabled = !state.sync.gistId;
      updateSyncOpenButton();
      showSyncStatus(OJ.i18n.t("断开失败"), "error");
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
