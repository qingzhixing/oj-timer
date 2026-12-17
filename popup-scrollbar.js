/* Firefox 弹窗的原生滚动条是 overlay 且自动隐藏，常细到几乎看不见。
   这里仅在 Firefox 中渲染常显的 18px 按钮式滚动条，视觉与 Chrome 的
   ::-webkit-scrollbar 保持一致；Chrome/Safari 继续使用原生自定义滚动条。 */
(function () {
  "use strict";

  var TARGET_SELECTOR = "#viewSettings, #detailScroll, #statsScroll, .timeRail, .backupText";
  var BAR_WIDTH = 18;
  var MIN_THUMB = 48;

  function metrics(trackHeight, clientHeight, scrollHeight) {
    if (!(trackHeight > 0) || !(clientHeight > 0) || !(scrollHeight > clientHeight + 0.5)) {
      return { visible: false, thumbHeight: 0, travel: 0 };
    }
    var thumbHeight = Math.min(trackHeight, Math.max(MIN_THUMB, Math.round(trackHeight * clientHeight / scrollHeight)));
    return { visible: true, thumbHeight: thumbHeight, travel: Math.max(0, trackHeight - thumbHeight) };
  }

  function offset(scrollTop, maxScroll, travel) {
    if (!(maxScroll > 0) || !(travel > 0)) return 0;
    var ratio = Number(scrollTop) / maxScroll;
    if (!isFinite(ratio)) return 0;
    return Math.max(0, Math.min(travel, Math.round(ratio * travel)));
  }

  function needsCustomScrollbar() {
    if (window.CSS && typeof window.CSS.supports === "function") {
      try {
        return !window.CSS.supports("selector(::-webkit-scrollbar)");
      } catch (error) {
        return true;
      }
    }
    return true;
  }

  var enabled = needsCustomScrollbar();
  window.OJScrollbar = {
    enabled: enabled,
    metrics: metrics,
    offset: offset
  };

  if (!enabled || typeof document === "undefined") return;

  var entries = [];
  var barNodes = [];
  var resizeObserver = null;
  var scheduled = false;
  var started = false;

  function isOwnNode(node) {
    for (var i = 0; i < barNodes.length; i++) if (barNodes[i] === node) return true;
    return false;
  }

  function setOn(bar, on) {
    if (on) {
      if (!bar.classList.contains("isOn")) bar.classList.add("isOn");
    } else if (bar.classList.contains("isOn")) {
      bar.classList.remove("isOn");
    }
  }

  function setTargetReserve(target, on) {
    if (on) {
      if (!target.classList.contains("hasFxScrollbar")) target.classList.add("hasFxScrollbar");
    } else if (target.classList.contains("hasFxScrollbar")) {
      target.classList.remove("hasFxScrollbar");
    }
  }

  function updateEntry(entry) {
    var target = entry.target;
    if (!target.isConnected) {
      setOn(entry.bar, false);
      return;
    }
    var height = target.clientHeight;
    var scrollHeight = target.scrollHeight;
    var m = metrics(height, height, scrollHeight);
    if (!m.visible) {
      setOn(entry.bar, false);
      setTargetReserve(target, false);
      return;
    }
    setTargetReserve(target, true);
    height = target.clientHeight;
    scrollHeight = target.scrollHeight;
    m = metrics(height, height, scrollHeight);
    var rect = target.getBoundingClientRect();
    var maxScroll = Math.max(0, scrollHeight - height);
    entry.bar.style.left = Math.round(rect.left + target.clientLeft + target.clientWidth - BAR_WIDTH) + "px";
    entry.bar.style.top = Math.round(rect.top + target.clientTop) + "px";
    entry.bar.style.height = Math.round(height) + "px";
    entry.bar.style.zIndex = target.closest && target.closest(".modal") ? "110" : "50";
    entry.thumb.style.height = Math.round(m.thumbHeight) + "px";
    entry.thumb.style.transform = "translateY(" + offset(target.scrollTop, maxScroll, m.travel) + "px)";
    setOn(entry.bar, true);
  }

  function onBarWheel(entry, ev) {
    var delta = ev.deltaY;
    if (ev.deltaMode === 1) delta *= 16;
    else if (ev.deltaMode === 2) delta *= entry.target.clientHeight;
    entry.target.scrollTop += delta;
    ev.preventDefault();
    updateEntry(entry);
  }

  function onBarMouseDown(entry, ev) {
    if (ev.button !== 0) return;
    ev.preventDefault();
    var target = entry.target;
    var rect = entry.thumb.getBoundingClientRect();
    if (ev.clientY < rect.top || ev.clientY > rect.bottom) {
      var direction = ev.clientY < rect.top ? -1 : 1;
      target.scrollTop += direction * target.clientHeight * 0.9;
      updateEntry(entry);
      return;
    }
    var m = metrics(target.clientHeight, target.clientHeight, target.scrollHeight);
    if (!m.visible || m.travel <= 0) return;
    var startY = ev.clientY;
    var startScroll = target.scrollTop;
    var maxScroll = Math.max(0, target.scrollHeight - target.clientHeight);
    function onMove(moveEv) {
      target.scrollTop = startScroll + ((moveEv.clientY - startY) / m.travel) * maxScroll;
      updateEntry(entry);
      moveEv.preventDefault();
    }
    function stopDrag() {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", stopDrag);
      window.removeEventListener("blur", stopDrag);
    }
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", stopDrag);
    window.addEventListener("blur", stopDrag);
  }

  function createEntry(target) {
    var bar = document.createElement("div");
    bar.className = "fxScrollbar";
    bar.setAttribute("aria-hidden", "true");
    var thumb = document.createElement("div");
    thumb.className = "fxScrollThumb";
    bar.appendChild(thumb);
    document.body.appendChild(bar);
    barNodes.push(bar, thumb);
    var entry = { target: target, bar: bar, thumb: thumb };
    target.classList.add("fxScrollTarget");
    target.addEventListener("scroll", function () { updateEntry(entry); }, { passive: true });
    bar.addEventListener("mousedown", function (ev) { onBarMouseDown(entry, ev); });
    bar.addEventListener("wheel", function (ev) { onBarWheel(entry, ev); }, { passive: false });
    if (resizeObserver) resizeObserver.observe(target);
    return entry;
  }

  function refresh() {
    var targets = Array.prototype.slice.call(document.querySelectorAll(TARGET_SELECTOR));
    for (var i = entries.length - 1; i >= 0; i--) {
      var entry = entries[i];
      if (targets.indexOf(entry.target) < 0 || !entry.target.isConnected) {
        if (resizeObserver) resizeObserver.unobserve(entry.target);
        entry.target.classList.remove("fxScrollTarget");
        entry.target.classList.remove("hasFxScrollbar");
        if (entry.bar.parentNode) entry.bar.parentNode.removeChild(entry.bar);
        barNodes.splice(barNodes.indexOf(entry.bar), 1);
        barNodes.splice(barNodes.indexOf(entry.thumb), 1);
        entries.splice(i, 1);
      }
    }
    for (var j = 0; j < targets.length; j++) {
      var found = null;
      for (var k = 0; k < entries.length; k++) {
        if (entries[k].target === targets[j]) { found = entries[k]; break; }
      }
      if (!found) {
        found = createEntry(targets[j]);
        entries.push(found);
      }
      updateEntry(found);
    }
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    var run = function () {
      scheduled = false;
      refresh();
    };
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(run);
    else window.setTimeout(run, 16);
  }

  function init() {
    if (started || !document.body) return;
    started = true;
    if (typeof ResizeObserver === "function") {
      try {
        resizeObserver = new ResizeObserver(function () { schedule(); });
      } catch (error) {
        resizeObserver = null;
      }
    }
    refresh();
    if (typeof MutationObserver === "function") {
      var observer = new MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
          if (records[i].target && isOwnNode(records[i].target)) continue;
          schedule();
          return;
        }
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["hidden", "class", "style"]
      });
    }
    window.addEventListener("resize", schedule);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
