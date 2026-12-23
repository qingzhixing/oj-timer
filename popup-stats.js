/* OJ Timer — popup 记录页统计：平台芯片、时间范围、数字、柱状图、分布与最近记录。 */
(function () {
  "use strict";
  var OJP = window.OJP;
  var OJ = window.OJ;
  var state = OJP.state;
  var $ = OJP.$;
  var emptyBox = OJP.emptyBox;
  var problemRow = OJP.problemRow;
  var problemGrow = OJP.problemGrow;
  var durationEl = OJP.durationEl;
  var bindChipDrag = OJP.bindChipDrag;

  var statsPlatform = "all";
  var statsSince = 10080;
  var statsBound = false;

  /* 记录页统计视图可选平台：全部 + 已启用平台（按设置里的平台顺序）。 */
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

  /* 统计视图：平台芯片 + 时间范围 + 数字与小字行；图表与分布由后续步骤填充。 */
  function renderStats() {
    var nav = $("statsNav");
    var select = $("statsSince");
    if (!nav || !select) return;
    var ids = statsPlatformIds();
    if (ids.indexOf(statsPlatform) < 0) statsPlatform = "all";
    nav.dataset.chipCount = String(ids.length);
    nav.textContent = "";
    ids.forEach(function (p) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "pchip" + (p === statsPlatform ? " active" : "");
      chip.setAttribute("role", "tab");
      chip.setAttribute("data-platform", p);
      chip.setAttribute("aria-selected", p === statsPlatform ? "true" : "false");
      chip.tabIndex = p === statsPlatform ? 0 : -1;
      chip.id = "pchip-" + p;
      if (p === "all") {
        chip.setAttribute("aria-label", OJ.i18n.t("全部平台"));
        chip.title = OJ.i18n.t("全部平台");
        /* 与其他平台芯片同语言：灰屏 OJ 贴片 + 文字，避免只剩一位文字方块。 */
        chip.innerHTML = OJ.gemSvg("other") + '<span class="pchipLabel">' + OJ.i18n.t("全部") + '</span>';
      } else {
        var meta = OJ.PLATFORMS[p];
        chip.setAttribute("aria-label", meta.name);
        chip.title = OJ.i18n.t("{name} · 拖动排序").replace("{name}", meta.name);
        chip.draggable = true;
        chip.innerHTML = OJ.gemSvg(p) + '<span class="pchipLabel">' + meta.name + '</span>';
      }
      chip.addEventListener("click", function () {
        if (Date.now() - OJP.chipDragAt < 250) return;
        setStatsPlatform(p);
      });
      nav.appendChild(chip);
    });
    bindChipDrag(nav);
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
    $("statsSub").textContent = OJ.i18n.t("独立题目 {problems} · 当前连续 {days} 天").replace("{problems}", st.problems).replace("{days}", st.streakDays);
    renderStatsBars(st, minutes);
    renderStatsDist(st);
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
    head.textContent = OJ.i18n.t(STATS_UNIT_TEXT[st.unit] || "按天") + (minutes === null ? OJ.i18n.t(" · 最近 24 个月") : "");
    box.appendChild(head);
    var buckets = st.buckets || [];
    var max = 0;
    buckets.forEach(function (b) { if (b.count > max) max = b.count; });
    if (!max) {
      box.appendChild(emptyBox(OJ.i18n.t("这个时间窗内还没有 AC")));
      return;
    }
    var row = document.createElement("div");
    row.className = "barRow";
    buckets.forEach(function (b) {
      var bar = document.createElement("div");
      bar.className = "bar";
      bar.title = OJ.i18n.t("{label}：{count} 次 · {duration}").replace("{label}", b.label).replace("{count}", b.count).replace("{duration}", OJ.fmtDuration(b.ms));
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
    box.appendChild(statsSection(OJ.i18n.t("平台分布")));
    var max = 0;
    rows.forEach(function (r) { if (r.acs > max) max = r.acs; });
    rows.forEach(function (r) {
      var meta = OJ.PLATFORMS[r.platform];
      var line = document.createElement("div");
      line.className = "distRow";
      line.title = OJ.i18n.t("{label}：{count} 次 · {duration}").replace("{label}", meta ? meta.name : r.platform).replace("{count}", r.acs).replace("{duration}", OJ.fmtDuration(r.ms));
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
      nums.textContent = OJ.i18n.t("{count} 次 · {duration}").replace("{count}", r.acs).replace("{duration}", OJ.fmtDuration(r.ms));
      line.appendChild(nums);
      box.appendChild(line);
    });
  }


  /* 单平台时补一份「最近 AC」，复用记录页的行样式但不带编辑/删除。 */
  function statsRecentRow(rec) {
    var row = problemRow("item hist statsRecentRow", "ac", rec.key, rec.url);
    var subParts = [
      (OJ.PLATFORMS[rec.platform] ? OJ.PLATFORMS[rec.platform].name : rec.platform) +
        (rec.pid ? " · " + rec.pid : ""),
      { ratingKey: rec.key },
      " · " + OJ.fmtRel(rec.acAt, Date.now())
    ];
    row.appendChild(problemGrow(rec.title || rec.pid || rec.key,
      rec.title || "",
      subParts,
      rec.title || "", rec.key));
    row.appendChild(durationEl(rec.durationMs, "ac"));
    return row;
  }

  function renderStatsRecent(now, minutes) {
    var box = $("statsRecent");
    if (!box) return;
    box.textContent = "";
    if (statsPlatform === "all") { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(statsSection(OJ.i18n.t("最近 AC")));
    var rows = OJ.historyInWindow(state.history, {
      platform: statsPlatform,
      minutes: minutes,
      now: now
    }).slice(0, 20);
    if (!rows.length) {
      box.appendChild(emptyBox(OJ.i18n.t("这个平台在这段时间还没有 AC")));
      return;
    }
    var list = document.createElement("div");
    list.className = "list history";
    rows.forEach(function (rec) { list.appendChild(statsRecentRow(rec)); });
    box.appendChild(list);
  }

  OJP.renderStats = renderStats;
})();
