/* OJ Timer — 共享计时模型与动作描述（common.js 之后加载，挂到 OJ）。 */
(function () {
  "use strict";

  var PLATFORMS = OJ.PLATFORMS;
  var supportsAutoCheck = OJ.supportsAutoCheck;
  var elapsedMs = OJ.elapsedMs;
  var MAX_DURATION_MS = OJ.MAX_DURATION_MS;

  /* ---------------- 共享计时模型 ---------------- */

  /**
   * 计时器记录；形状与 background 写入 storage.timers[key] 的记录一致。
   * @typedef {Object} TimerRecord
   * @property {string} key
   * @property {string} platform
   * @property {string} pid
   * @property {?number} contestId
   * @property {?string} index
   * @property {string} title
   * @property {string} url
   * @property {"idle"|"running"|"paused"|"ac"} status
   * @property {?number} startedAt
   * @property {number} accumulatedMs
   * @property {number} createdAt
   * @property {number} updatedAt
   * @property {?number} acAt
   * @property {?number} durationMs
   * @property {?string} pausedBy
   * @property {number} attempts
   * @property {boolean} manualAc
   * @property {?number} tabId
   * @property {number} lastSeenAt
   * @property {number} lastCheckAt
   * @property {?string} lastError
   * @property {?string} acSource
   * @property {?string} lastState
   * @property {?string} lastNote
   */

  /**
   * 按钮动作描述；popup 与 content 只负责按 surface 渲染。
   * @typedef {Object} ActionSpec
   * @property {string} action
   * @property {"start"|"action"|"poll"} type
   * @property {string} label
   * @property {string} title
   * @property {string} icon
   * @property {boolean} danger
   * @property {boolean} success
   * @property {string} tone
   */

  var TIMER_STATUS = { IDLE: "idle", RUNNING: "running", PAUSED: "paused", AC: "ac" };

  /** @param {Object} p @param {?number} tabId @param {number=} now @returns {TimerRecord} */
  function timerCreate(p, tabId, now) {
    p = p || {};
    now = now == null ? Date.now() : now;
    return {
      key: p.key,
      platform: p.platform,
      pid: p.pid,
      nativeId: p.nativeId == null ? null : String(p.nativeId),
      contestId: p.contestId || null,
      index: p.index || null,
      title: p.title || "",
      url: p.url || "",
      status: "running",
      startedAt: now,
      accumulatedMs: 0,
      createdAt: now,
      updatedAt: now,
      acAt: null,
      durationMs: null,
      pausedBy: null,
      attempts: 1,
      manualAc: false,
      tabId: tabId == null ? null : tabId,
      lastSeenAt: now,
      lastCheckAt: 0,
      lastError: null,
      acwingPassed: false,
      acwingBaselineAt: null
    };
  }

  function timerBegin(t, now) {
    if (!t) return null;
    now = now == null ? Date.now() : now;
    if (t.status === "paused") {
      t.status = "running";
      t.startedAt = now;
      t.pausedBy = null;
    } else if (t.status === "idle" || t.status === "ac") {
      var wasAc = t.status === "ac";
      t.status = "running";
      t.startedAt = now;
      t.accumulatedMs = 0;
      t.createdAt = now;
      t.acAt = null;
      t.durationMs = null;
      t.acSource = null;
      t.pausedBy = null;
      t.lastCheckAt = 0;
      t.lastError = null;
      t.manualAc = false;
      t.acwingPassed = false;
      t.acwingBaselineAt = null;
      if (wasAc) t.attempts = (t.attempts || 1) + 1;
    } else if (t.status === "running" && !t.startedAt) {
      t.startedAt = now;
    }
    t.updatedAt = now;
    return t;
  }

  function timerPause(t, now, by) {
    if (!t || t.status !== "running") return t;
    now = now == null ? Date.now() : now;
    t.accumulatedMs = elapsedMs(t, now);
    t.startedAt = null;
    t.status = "paused";
    t.pausedBy = by || "user";
    t.updatedAt = now;
    return t;
  }

  function timerResume(t, now) {
    if (!t || t.status !== "paused") return t;
    now = now == null ? Date.now() : now;
    t.status = "running";
    t.startedAt = now;
    t.pausedBy = null;
    t.updatedAt = now;
    return t;
  }

  function timerReset(t, now) {
    if (!t) return null;
    now = now == null ? Date.now() : now;
    /* 重置严格等价于“创建计时器后立即暂停”：保留题目与标签页，开始新一轮尝试。 */
    var fresh = timerCreate(t, t.tabId, now);
    fresh.attempts = (t.attempts || 1) + 1;
    fresh.acSource = null;
    fresh.lastState = null;
    timerPause(fresh, now, "user");
    Object.keys(fresh).forEach(function (key) { t[key] = fresh[key]; });
    t.acSource = null;
    t.lastState = null;
    return t;
  }

  function timerFinish(t, now, options) {
    if (!t || t.status === "ac") return null;
    now = now == null ? Date.now() : now;
    options = options || {};
    var dur = elapsedMs(t, now);
    t.status = "ac";
    t.startedAt = null;
    t.accumulatedMs = dur;
    t.durationMs = dur;
    t.acAt = now;
    t.pausedBy = null;
    t.manualAc = !!options.manual;
    t.acSource = options.source == null || options.source === "" ? null : String(options.source);
    if (options.checked) {
      t.lastCheckAt = now;
      t.lastError = null;
    }
    t.updatedAt = now;
    return dur;
  }

  /** 改写当前计时用时；只允许运行中/暂停中的计时器。
   * running 以 now 为新起点继续走，paused 只冻结累计值。
   * @param {Object} t @param {number} ms @param {number=} now @returns {Object} */
  function timerSetElapsed(t, ms, now) {
    if (!t || (t.status !== "running" && t.status !== "paused")) return t;
    now = now == null ? Date.now() : now;
    var value = Number(ms);
    if (!isFinite(value) || value < 0) return t;
    t.accumulatedMs = Math.min(MAX_DURATION_MS, Math.floor(value));
    t.startedAt = t.status === "running" ? now : null;
    t.updatedAt = now;
    return t;
  }

  function timerDuration(t, now) {
    return elapsedMs(t, now);
  }

  var ACTION_META = {
    start: { type: "start", label: "开始", title: "开始计时", icon: "play", tone: "blue" },
    pause: { type: "action", label: "暂停", title: "暂停计时", icon: "pause", tone: "amber" },
    resume: { type: "action", label: "继续", title: "继续计时", icon: "play", tone: "blue" },
    check: { type: "poll", label: "检测", title: "检测是否 AC", icon: "search", tone: "cyan" },
    markac: { type: "action", label: "完成", title: "手动标记为 AC", icon: "check", success: true, tone: "success" },
    reset: { type: "action", label: "重置", title: "重置计时", icon: "reset", tone: "yellow" },
    redo: { type: "action", label: "重做", title: "重做", icon: "redo", tone: "purple" },
    remove: { type: "action", label: "清空", title: "取消本次计时", icon: "trash", danger: true, tone: "danger" }
  };

  /* 渲染层按白名单切换 class；顺序与样式表里的 tone 定义保持一致。 */
  var ACTION_TONES = ["danger", "success", "blue", "amber", "cyan", "purple", "yellow"];

  /** @param {string} action @returns {?ActionSpec} */
  function actionMeta(action) {
    var base = ACTION_META[action];
    if (!base) return null;
    var out = {
      action: action,
      type: base.type,
      label: OJ.i18n.t(base.label),
      title: OJ.i18n.t(base.title),
      icon: base.icon,
      tone: actionTone(action),
      danger: !!base.danger,
      success: !!base.success
    };
    return out;
  }

  /** 动作色调：开始/继续 blue、暂停 amber、检测 cyan、完成 success、重置 yellow、清空 danger、重做 purple。 @param {string} action @returns {string} */
  function actionTone(action) {
    var base = ACTION_META[action];
    if (!base) return "";
    if (base.tone) return base.tone;
    if (base.danger) return "danger";
    if (base.success) return "success";
    return "";
  }

  /** 五槽固定动作矩阵；当前状态不可用的动作只标 disabled，不隐藏也不换位。
   * @param {TimerRecord=} t @returns {ActionSpec[]} */
  function timerSpecs(t) {
    var status = t && t.status ? t.status : "idle";
    /* 完成态首格是重做：回到未创建并保留最近 AC 记录，而不是执行重置。 */
    var toggle = status === "running" ? "pause" :
      status === "paused" ? "resume" : status === "ac" ? "redo" : "start";
    var manualOnly = !!(t && !supportsAutoCheck(t.platform));
    var disabled = {
      start: status === "ac",
      check: !t || status === "idle" || status === "ac" || manualOnly,
      markac: !t || status === "idle" || status === "ac",
      reset: !t || status === "idle" || status === "ac",
      remove: !t || status === "ac"
    };
    return [toggle, "check", "markac", "reset", "remove"].map(function (action) {
      var spec = actionMeta(action);
      spec.disabled = !!disabled[action];
      if (action === "check" && manualOnly) {
        spec.title = OJ.i18n.t("{platform} 仅支持手动标记 AC", { platform: (PLATFORMS[t.platform] && PLATFORMS[t.platform].name) || OJ.i18n.t("该平台") });
      }
      return spec;
    });
  }

  function timerStatusText(t) {
    if (!t || t.status === "idle") return OJ.i18n.t("未开始");
    if (t.status === "running") return OJ.i18n.t("计时中");
    if (t.status === "ac") return OJ.i18n.t("已完成");
    if (t.status === "paused") {
      if (t.pausedBy === "auto") return OJ.i18n.t("自动暂停");
      if (t.pausedBy === "tab") return OJ.i18n.t("页面已关闭，已暂停");
      return OJ.i18n.t("已暂停");
    }
    return OJ.i18n.t("未开始");
  }

  function describePoll(res) {
    if (!res) return OJ.i18n.t("后台无响应");
    if (res.state === "ac") return OJ.i18n.t("检测到 AC，已结束计时");
    if (res.ok === false) return OJ.i18n.t("检测出错：{error}", { error: res.error || OJ.i18n.t("未知") });
    if (res.state === "unconfigured") return res.message || OJ.i18n.t("该平台未配置账号");
    if (res.state === "manual") return res.message || OJ.i18n.t("该平台仅支持手动标记 AC");
    if (res.state === "idle") return OJ.i18n.t("计时器已停止");
    if (res.state === "pending") return OJ.i18n.t("尚未发现 AC");
    return OJ.i18n.t("结果：{state}", { state: res.state });
  }

  var CONFIRM_TITLE = {
    reset: "重置计时？",
    markac: "标记为 AC？",
    remove: "取消本次计时？"
  };

  var CONFIRM_TEXT = {
    reset: "当前进度将清零，重置后计时保持暂停。",
    markac: "将结束计时并写入 AC 记录。",
    remove: "这条计时会被删除，且无法恢复。",
  };

  function confirmFor(action) {
    if (!CONFIRM_TEXT[action]) return null;
    return {
      action: action,
      title: OJ.i18n.t(CONFIRM_TITLE[action] || "确认操作"),
      text: OJ.i18n.t(CONFIRM_TEXT[action]),
      confirmLabel: OJ.i18n.t("确认"),
      cancelLabel: OJ.i18n.t("取消")
    };
  }

  var Timer = {
    STATUS: TIMER_STATUS,
    create: timerCreate,
    begin: timerBegin,
    pause: timerPause,
    resume: timerResume,
    reset: timerReset,
    finish: timerFinish,
    setElapsed: timerSetElapsed,
    duration: timerDuration,
    actionSpecs: timerSpecs,
    actionMeta: actionMeta,
    actionTone: actionTone,
    actionTones: ACTION_TONES,
    statusText: timerStatusText,
    describePoll: describePoll,
    confirmFor: confirmFor
  };

  OJ.Timer = Timer;
})();
