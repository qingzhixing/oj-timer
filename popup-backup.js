/* OJ Timer — popup 备份与导出：计时/设置导出、JSON 备份导入。 */
(function () {
  "use strict";
  var OJP = window.OJP;
  var OJ = window.OJ;
  var state = OJP.state;
  var $ = OJP.$;
  var flash = OJP.flash;
  var load = OJP.load;
  var download = OJP.download;
  var copyText = OJP.copyText;
  var stamp = OJP.stamp;
  var appVersion = OJP.appVersion;

  var backupKind = null;
  var backupReturnFocus = null;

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

  OJP.exportTimerData = exportTimerData;
  OJP.copyTimerData = copyTimerData;
  OJP.exportSettings = exportSettings;
  OJP.copySettings = copySettings;
  OJP.bindBackupDrop = bindBackupDrop;
  OJP.openBackupImport = openBackupImport;
  OJP.closeBackupImport = closeBackupImport;
  OJP.previewBackupImport = previewBackupImport;
  OJP.confirmBackupImport = confirmBackupImport;
})();
