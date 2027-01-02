/* OJ Timer — popup 同步：同步草稿、Gist 与仓库状态、手动同步与断开。 */
(function () {
  "use strict";
  var OJP = window.OJP;
  var OJ = window.OJ;
  var state = OJP.state;
  var $ = OJP.$;
  var send = OJP.send;
  var flash = OJP.flash;
  var load = OJP.load;

  function currentSyncProvider() {
    return OJ.normalizeSyncProvider(state.sync && state.sync.provider);
  }

  function rememberSyncDraft() {
    var tokenEl = $("syncToken");
    var gistEl = $("syncGist");
    var repoEl = $("syncRepo");
    state.syncDraft = {
      token: tokenEl && !tokenEl.disabled ? tokenEl.value : "",
      gist: gistEl && !gistEl.readOnly ? gistEl.value : "",
      repo: repoEl && !repoEl.readOnly ? repoEl.value : ""
    };
    OJ.saveSyncDraft(state.syncDraft);
  }

  function forgetSyncDraft() {
    state.syncDraft = { token: "", gist: "", repo: "" };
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
    if (currentSyncProvider() === "repo") {
      if (!sy.repo) return OJ.i18n.t("自动同步：连接 GitHub 仓库后生效");
    } else if (!sy.gistId) {
      return OJ.i18n.t("自动同步：连接 Gist 后生效");
    }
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

  /* 本机记录容量：只有超过同步与备份保留上限时才显示警告，并把归档入口放在警告旁边；平时两者都隐藏。 */
  function renderHistoryCapacityNote() {
    var note = $("historyCapNote");
    if (!note) return;
    var total = (state.history || []).length;
    var limit = OJ.SYNC_HISTORY_LIMIT;
    var over = total > limit;
    var text = "";
    if (over) {
      if (currentSyncProvider() === "repo") {
        text = OJ.i18n.t("本机已存 {n} 条 AC 记录，已超过备份保留上限 {limit} 条：更早的记录不再进入备份，最近的记录写入时也可能被浏览器存储配额挤掉。可以先归档旧记录再清理。").replace("{n}", total).replace("{limit}", limit);
      } else {
        text = OJ.i18n.t("本机已存 {n} 条 AC 记录，已超过同步与备份保留上限 {limit} 条：更早的记录不再参与同步和备份，最近的记录写入时也可能被浏览器存储配额挤掉。可以先归档旧记录再清理。").replace("{n}", total).replace("{limit}", limit);
      }
    }
    note.hidden = !over;
    note.textContent = text;
    if (over) note.setAttribute("data-tone", "error");
    else note.removeAttribute("data-tone");
    var row = $("historyCapRow");
    if (row) row.hidden = !over;
  }

  /* 同步条数：Gist 只收发最近 SYNC_HISTORY_LIMIT 条，超出时说明首条记录时间；仓库模式云端保留完整历史。 */
  function renderSyncLimitNote() {
    var note = $("syncLimitNote");
    if (!note) return;
    if (currentSyncProvider() === "repo") {
      note.hidden = true;
      note.textContent = "";
      note.removeAttribute("data-tone");
      return;
    }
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
      if (currentSyncProvider() !== "repo") {
        if (level === "full") {
          text = OJ.i18n.t("云端 Gist 已接近 1 MB 上限：云端只保留最近 {limit} 条记录，请先导出备份，并考虑换用 GitHub 仓库同步。").replace("{limit}", OJ.SYNC_HISTORY_LIMIT);
        } else if (level === "warn") {
          text = OJ.i18n.t("云端 Gist 已用掉八成体积预算：只同步最近 {limit} 条 AC 记录，建议换用 GitHub 仓库同步。").replace("{limit}", OJ.SYNC_HISTORY_LIMIT);
        }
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

  function syncRepoUrl() {
    var sy = state.sync || OJ.SYNC_DEFAULTS;
    return sy.repo ? "https://github.com/" + sy.repo : "";
  }

  function updateSyncOpenButton() {
    var provider = currentSyncProvider();
    var gistButton = $("syncOpenGist");
    if (gistButton) {
      var gistUrl = provider === "gist" ? syncGistUrl() : "";
      gistButton.disabled = OJP.syncBusy || !gistUrl;
      gistButton.title = gistUrl ? OJ.i18n.t("在 GitHub 打开 Gist") : OJ.i18n.t("同步创建 Gist 后可打开");
      gistButton.setAttribute("aria-label", gistButton.title);
    }
    var repoButton = $("syncOpenRepo");
    if (repoButton) {
      var repoUrl = provider === "repo" ? syncRepoUrl() : "";
      repoButton.disabled = OJP.syncBusy || !repoUrl;
      repoButton.title = repoUrl ? OJ.i18n.t("在 GitHub 打开仓库") : OJ.i18n.t("同步仓库后可打开");
      repoButton.setAttribute("aria-label", repoButton.title);
    }
  }

  function renderSyncUi() {
    var sy = state.sync || OJ.SYNC_DEFAULTS;
    var provider = currentSyncProvider();
    var select = $("syncProvider");
    if (select) {
      select.value = provider;
      select.disabled = OJP.syncBusy;
    }
    var gistRow = $("syncGistRow");
    var repoRow = $("syncRepoRow");
    var gistNote = $("syncGistNote");
    var repoNote = $("syncRepoNote");
    if (gistRow) gistRow.hidden = provider !== "gist";
    if (repoRow) repoRow.hidden = provider !== "repo";
    if (gistNote) gistNote.hidden = provider !== "gist";
    if (repoNote) repoNote.hidden = provider !== "repo";
    var gistConnected = provider === "gist" && !!sy.gistId;
    var repoConnected = provider === "repo" && !!sy.repo;
    var connected = gistConnected || repoConnected;
    var gistInput = $("syncGist");
    if (gistInput) {
      if (document.activeElement !== gistInput) {
        gistInput.value = gistConnected ? (sy.gistId || "") : (state.syncDraft.gist || "");
      }
      gistInput.readOnly = gistConnected;
      gistInput.tabIndex = gistConnected ? -1 : 0;
      gistInput.title = gistConnected ? OJ.i18n.t("已绑定，点击复制 Gist 链接") : "";
    }
    var repoInput = $("syncRepo");
    if (repoInput) {
      if (document.activeElement !== repoInput) {
        repoInput.value = repoConnected ? (sy.repo || "") : (state.syncDraft.repo || "");
      }
      repoInput.readOnly = repoConnected;
      repoInput.tabIndex = repoConnected ? -1 : 0;
      repoInput.title = repoConnected ? OJ.i18n.t("已绑定，点击复制仓库链接") : "";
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
    if (disconnect) {
      disconnect.disabled = OJP.syncBusy || !connected;
      disconnect.title = provider === "repo" ? OJ.i18n.t("断开仓库同步") : OJ.i18n.t("断开 Gist 同步");
      disconnect.setAttribute("aria-label", disconnect.title);
    }
    updateSyncOpenButton();
    if (!OJP.syncBusy) renderSyncStatus();
    renderStorageNotes();
  }

  function runSync() {
    if (OJP.syncBusy) return;
    rememberSyncDraft();
    var provider = currentSyncProvider();
    var tokenEl = $("syncToken");
    var gistEl = $("syncGist");
    var repoEl = $("syncRepo");
    var token = tokenEl && !tokenEl.disabled ? tokenEl.value.trim() : "";
    var gistId = gistEl ? gistEl.value.trim() : "";
    var repo = repoEl ? repoEl.value.trim() : "";
    OJP.syncBusy = true;
    $("syncRun").disabled = true;
    $("syncDisconnect").disabled = true;
    updateSyncOpenButton();
    showSyncStatus(OJ.i18n.t("同步中…"));
    send({ type: OJ.Msg.SYNC_RUN, token: token, gistId: gistId, repo: repo, provider: state.sync.provider }).then(function (res) {
      OJP.syncBusy = false;
      $("syncRun").disabled = false;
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
      updateSyncOpenButton();
      showSyncStatus(appendNextSync(OJ.i18n.t("同步失败：{error}").replace("{error}", (err && err.message) || OJ.i18n.t("未知错误"))), "error");
    });
  }

  function disconnectSync() {
    if (OJP.syncBusy) return;
    var provider = currentSyncProvider();
    OJP.syncBusy = true;
    $("syncRun").disabled = true;
    $("syncDisconnect").disabled = true;
    updateSyncOpenButton();
    showSyncStatus(OJ.i18n.t("正在断开…"));
    send({ type: OJ.Msg.SYNC_DISCONNECT, provider: provider }).then(function (res) {
      OJP.syncBusy = false;
      $("syncRun").disabled = false;
      if (!res || !res.ok) {
        return load().then(function () { showSyncStatus(OJ.i18n.t("断开失败"), "error"); });
      }
      var tokenEl = $("syncToken");
      if (tokenEl) tokenEl.value = "";
      var currentEl = provider === "repo" ? $("syncRepo") : $("syncGist");
      if (currentEl) currentEl.value = "";
      state.syncDraft = {
        token: "",
        gist: provider === "gist" ? "" : (state.syncDraft.gist || ""),
        repo: provider === "repo" ? "" : (state.syncDraft.repo || "")
      };
      OJ.saveSyncDraft(state.syncDraft);
      return load().then(function () {
        showSyncStatus(provider === "repo" ? OJ.i18n.t("已断开：仓库绑定与本机 Token 已清除") : OJ.i18n.t("已断开：Gist 绑定与本机 Token 已清除"), "ok");
      });
    }).catch(function () {
      OJP.syncBusy = false;
      $("syncRun").disabled = false;
      renderSyncUi();
      showSyncStatus(OJ.i18n.t("断开失败"), "error");
    });
  }

  function setSyncProvider() {
    var select = $("syncProvider");
    if (!select) return;
    var previous = currentSyncProvider();
    var next = OJ.normalizeSyncProvider(select.value);
    if (next === previous) {
      renderSyncUi();
      return;
    }
    if (OJP.syncBusy) {
      select.value = previous;
      return;
    }
    rememberSyncDraft();
    OJP.syncBusy = true;
    select.disabled = true;
    $("syncRun").disabled = true;
    $("syncDisconnect").disabled = true;
    updateSyncOpenButton();
    showSyncStatus(OJ.i18n.t("正在切换存储方式…"));
    send({ type: OJ.Msg.SYNC_SET_PROVIDER, provider: next }).then(function (res) {
      OJP.syncBusy = false;
      select.disabled = false;
      $("syncRun").disabled = false;
      if (!res || !res.ok) {
        select.value = previous;
        renderSyncUi();
        showSyncStatus(appendNextSync((res && res.error) || OJ.i18n.t("同步失败")), "error");
        return;
      }
      return load().then(function () { renderSyncStatus("ok"); });
    }).catch(function (err) {
      OJP.syncBusy = false;
      select.disabled = false;
      $("syncRun").disabled = false;
      select.value = previous;
      renderSyncUi();
      showSyncStatus(appendNextSync(OJ.i18n.t("同步失败：{error}").replace("{error}", (err && err.message) || OJ.i18n.t("未知错误"))), "error");
    });
  }

  OJP.rememberSyncDraft = rememberSyncDraft;
  OJP.runSync = runSync;
  OJP.disconnectSync = disconnectSync;
  OJP.syncGistUrl = syncGistUrl;
  OJP.syncRepoUrl = syncRepoUrl;
  OJP.updateSyncOpenButton = updateSyncOpenButton;
  OJP.renderSyncStatus = renderSyncStatus;
  OJP.renderStorageNotes = renderStorageNotes;
  OJP.renderSyncUi = renderSyncUi;
  OJP.setSyncProvider = setSyncProvider;
})();