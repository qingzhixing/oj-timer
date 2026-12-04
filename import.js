/* OJ Timer — 独立导入页。弹窗会在系统文件选择器出现时被销毁，所以这里必须是普通标签页。 */
(function () {
  "use strict";

  var ext = OJ.ext;
  var params = new URLSearchParams(window.location.search);
  var kind = params.get("kind") === "settings" ? "settings" : "timer-data";
  var isTimer = kind === "timer-data";
  var selected = null;
  var busy = false;

  function $(id) { return document.getElementById(id); }

  function setStatus(message, tone) {
    var el = $("importStatus");
    if (!message) {
      el.hidden = true;
      el.textContent = "";
      el.removeAttribute("data-tone");
      return;
    }
    el.hidden = false;
    el.textContent = message;
    if (tone) el.setAttribute("data-tone", tone);
    else el.removeAttribute("data-tone");
  }

  function formatDate(value) {
    if (!value) return "未标注";
    var d = new Date(value);
    if (!isFinite(d.getTime())) return "未标注";
    return d.toLocaleString("zh-CN", { hour12: false });
  }

  function formatSize(bytes) {
    if (!bytes) return "0 B";
    if (bytes < 1024) return bytes + " B";
    return (bytes / 1024).toFixed(1) + " KB";
  }

  function addMetaRow(label, value) {
    var row = document.createElement("div");
    row.className = "importMetaRow";
    var key = document.createElement("span");
    key.textContent = label;
    var val = document.createElement("span");
    val.textContent = value;
    row.appendChild(key);
    row.appendChild(val);
    $("importMeta").appendChild(row);
  }

  function clearSelection() {
    selected = null;
    $("confirmBtn").disabled = true;
    $("confirmBtn").textContent = "确认导入";
    $("importMeta").hidden = true;
    $("importMeta").textContent = "";
    $("fileName").hidden = true;
    $("fileName").textContent = "";
    $("dropTitle").textContent = "选择备份文件";
    $("dropZone").classList.remove("is-done");
    setStatus("");
  }

  function renderMeta(info, file) {
    $("importMeta").textContent = "";
    $("importMeta").hidden = false;
    addMetaRow("备份类型", isTimer ? "计时数据" : "设置");
    addMetaRow("导出时间", formatDate(info.exportedAt));
    if (isTimer) {
      addMetaRow("计时", info.timerCount + " 条");
      addMetaRow("AC 记录", info.historyCount + " 条");
    } else {
      addMetaRow("内容", "账号、平台开关与计时选项");
    }
    addMetaRow("文件", file.name + " · " + formatSize(file.size));
    $("fileName").hidden = false;
    $("fileName").textContent = file.name;
  }

  function showFileError(file, message) {
    clearSelection();
    $("fileName").hidden = false;
    $("fileName").textContent = file ? file.name : "";
    $("dropTitle").textContent = "重新选择备份";
    setStatus(message, "error");
  }

  function inspectText(text, file) {
    var payload;
    try {
      payload = JSON.parse(String(text).replace(/^\ufeff/, ""));
    } catch (e) {
      showFileError(file, "备份文件不是有效 JSON");
      return;
    }
    var info = OJ.inspectBackup(payload, kind);
    if (!info.ok) {
      showFileError(file, info.error);
      return;
    }
    selected = { payload: payload, info: info, file: file };
    $("dropTitle").textContent = "已选择备份";
    renderMeta(info, file);
    $("confirmBtn").disabled = false;
    $("confirmBtn").textContent = "确认导入";
    setStatus(isTimer ? "将按题目合并到本地计时数据。" : "将覆盖当前设置，计时和 AC 记录不变。", "info");
  }

  function readFile(file) {
    if (!file || busy) return;
    if (!/\.json$/i.test(file.name) && file.type !== "application/json") {
      showFileError(file, "请选择 .json 备份文件");
      return;
    }
    clearSelection();
    $("fileName").hidden = false;
    $("fileName").textContent = "正在读取 " + file.name + " …";
    $("dropTitle").textContent = "正在读取备份";
    var reader = new FileReader();
    reader.onload = function () {
      if (typeof reader.result !== "string") {
        showFileError(file, "读取备份失败");
        return;
      }
      inspectText(reader.result, file);
    };
    reader.onerror = function () { showFileError(file, "读取备份失败"); };
    reader.readAsText(file);
  }

  function failImport(message) {
    busy = false;
    $("confirmBtn").disabled = false;
    $("confirmBtn").textContent = "重试导入";
    $("closeBtn").disabled = false;
    setStatus(message, "error");
  }

  function applyImport() {
    if (!selected || busy) return;
    busy = true;
    var job = selected;
    var btn = $("confirmBtn");
    btn.disabled = true;
    btn.textContent = "正在导入…";
    $("closeBtn").disabled = true;
    setStatus("正在写入存储…", "info");
    var message = isTimer
      ? { type: OJ.Msg.TIMER_IMPORT, payload: job.payload }
      : { type: OJ.Msg.SETTINGS_IMPORT, settings: job.info.settings };
    OJ.Msg.send(message).then(function (r) {
      if (!r || !r.ok) {
        failImport(r && r.error ? "导入失败：" + r.error : "导入失败");
        return;
      }
      busy = false;
      $("closeBtn").disabled = false;
      selected = null;
      btn.disabled = true;
      btn.textContent = "导入完成";
      $("dropTitle").textContent = "导入完成";
      $("dropZone").classList.add("is-done");
      $("importMeta").hidden = true;
      $("fileName").hidden = true;
      if (isTimer) {
        var skipped = (r.timersSkipped || 0) + (r.timersInvalid || 0) +
          (r.historySkipped || 0) + (r.historyInvalid || 0);
        var text = "已导入 " + (r.timersAdded || 0) + " 条计时、" + (r.historyAdded || 0) + " 条 AC 记录";
        if (skipped) text += "，跳过 " + skipped + " 条";
        setStatus(text + "。", "ok");
      } else {
        setStatus("设置已覆盖；计时和 AC 记录未改变。", "ok");
      }
      $("closeBtn").focus();
    }).catch(function () {
      failImport("导入失败，请重试");
    });
  }

  function removeTab(tab) {
    try {
      if (tab && tab.id != null && ext.tabs.remove) ext.tabs.remove(tab.id);
      else window.close();
    } catch (e) {
      window.close();
    }
  }

  function closePage() {
    try {
      var got = ext.tabs.getCurrent(removeTab);
      if (got && typeof got.then === "function") {
        got.then(removeTab).catch(function () { window.close(); });
      }
    } catch (e) {
      window.close();
    }
  }

  function wireDrop() {
    var zone = $("dropZone");
    zone.addEventListener("click", function () {
      if (!busy) $("fileInput").click();
    });
    zone.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (!busy) $("fileInput").click();
      }
    });
    ["dragenter", "dragover"].forEach(function (name) {
      zone.addEventListener(name, function (event) {
        event.preventDefault();
        if (!busy) zone.setAttribute("data-drag", "true");
      });
    });
    ["dragleave", "dragend"].forEach(function (name) {
      zone.addEventListener(name, function (event) {
        event.preventDefault();
        zone.removeAttribute("data-drag");
      });
    });
    zone.addEventListener("drop", function (event) {
      event.preventDefault();
      zone.removeAttribute("data-drag");
      if (busy) return;
      var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) readFile(file);
    });
  }

  function init() {
    document.title = (isTimer ? "导入计时数据" : "导入设置") + " · OJ Timer";
    $("importTitle").textContent = isTimer ? "导入计时数据" : "导入设置";
    $("importIntro").textContent = isTimer
      ? "选择由 OJ Timer 导出的计时数据备份。导入会按题目合并：本地已有的计时优先，运行中的计时会转为暂停，AC 记录去重后保留最近 500 条。"
      : "选择由 OJ Timer 导出的设置备份。导入会用备份中的账号、平台开关与计时选项覆盖当前设置；计时和 AC 记录不受影响。";
    $("importNote").textContent = "文件只在本机解析，不会上传。";
    var manifest = ext.runtime.getManifest ? ext.runtime.getManifest() : null;
    $("importVersion").textContent = "v" + ((manifest && (manifest.version_name || manifest.version)) || "1.3.1");

    $("fileInput").addEventListener("change", function () {
      var file = this.files && this.files[0];
      this.value = "";
      readFile(file);
    });
    $("confirmBtn").addEventListener("click", applyImport);
    $("closeBtn").addEventListener("click", closePage);
    wireDrop();
  }

  init();
})();
