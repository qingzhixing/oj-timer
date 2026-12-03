/* OJ Timer — 共享工具层（background / content script / popup 共用）。
   不依赖任何构建工具，直接以 <script> / content_scripts / importScripts 加载。 */
var OJ = (function () {
  "use strict";

  var ext = (typeof browser !== "undefined" && browser && browser.runtime) ? browser : chrome;

  var DEFAULT_SETTINGS = {
    cfHandle: "",
    atcoderHandle: "",
    luoguUid: "",
    autoStart: true,
    autoPauseMinutes: 5,
    pollSeconds: 10,
    notify: true
  };

  var PLATFORMS = {
    codeforces: { id: "codeforces", name: "Codeforces", short: "CF", color: "#ef4444" },
    atcoder: { id: "atcoder", name: "AtCoder", short: "AT", color: "#0ea5e9" },
    luogu: { id: "luogu", name: "洛谷", short: "LG", color: "#22c55e" }
  };

  /* 从题目页 URL 解析出统一的题目标识；不是题目页则返回 null。 */
  function parseProblem(rawUrl) {
    var url;
    try { url = new URL(rawUrl); } catch (e) { return null; }
    if (!url) return null;
    var host = url.hostname.replace(/^www\./i, "").toLowerCase();
    var path = url.pathname;
    var m, contestId, index, pid;

    if (host === "codeforces.com" || host === "m1.codeforces.com" || host === "m2.codeforces.com") {
      m = path.match(/^\/problemset\/problem\/(\d+)\/([A-Za-z][0-9]{0,2})\/?$/) ||
          path.match(/^\/contest\/(\d+)\/problem\/([A-Za-z][0-9]{0,2})\/?$/) ||
          path.match(/^\/gym\/(\d+)\/problem\/([A-Za-z][0-9]{0,2})\/?$/);
      if (!m) return null;
      contestId = m[1];
      index = m[2].toUpperCase();
      pid = contestId + index;
      return {
        platform: "codeforces",
        key: "cf:" + pid,
        pid: pid,
        contestId: contestId,
        index: index,
        title: "",
        url: "https://codeforces.com" + path.replace(/\/$/, "")
      };
    }

    if (host === "atcoder.jp") {
      m = path.match(/^\/contests\/([^/]+)\/tasks\/([^/]+)\/?$/);
      if (!m) return null;
      pid = decodeURIComponent(m[2]);
      return {
        platform: "atcoder",
        key: "atc:" + pid,
        pid: pid,
        contestId: m[1],
        index: null,
        title: "",
        url: "https://atcoder.jp" + path
      };
    }

    if (host === "luogu.com.cn") {
      m = path.match(/^\/problem\/([A-Za-z0-9_]+)\/?$/);
      if (!m) return null;
      pid = m[1];
      return {
        platform: "luogu",
        key: "lg:" + pid,
        pid: pid,
        contestId: null,
        index: null,
        title: "",
        url: "https://www.luogu.com.cn/problem/" + pid
      };
    }

    return null;
  }

  /* 已累计毫秒数；running 时实时累加，暂停/AC 时用累计值。 */
  function elapsedMs(timer, now) {
    if (!timer) return 0;
    var base = Number(timer.accumulatedMs) || 0;
    if (timer.status === "running" && timer.startedAt) {
      base += Math.max(0, (now || Date.now()) - timer.startedAt);
    }
    return Math.max(0, base);
  }

  function pad2(n) { return n < 10 ? "0" + n : String(n); }

  function fmtDuration(ms) {
    var total = Math.floor(Math.max(0, Number(ms) || 0) / 1000);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    return h > 0 ? h + ":" + pad2(m) + ":" + pad2(s) : pad2(m) + ":" + pad2(s);
  }

  function fmtRel(ts, now) {
    if (!ts) return "";
    var diff = Math.max(0, (now || Date.now()) - ts);
    if (diff < 60 * 1000) return "刚刚";
    if (diff < 3600 * 1000) return Math.floor(diff / 60000) + " 分钟前";
    if (diff < 86400 * 1000) return Math.floor(diff / 3600000) + " 小时前";
    if (diff < 7 * 86400 * 1000) return Math.floor(diff / 86400000) + " 天前";
    var d = new Date(ts);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function isoTime(ts) {
    try { return new Date(ts).toISOString(); } catch (e) { return ""; }
  }

  function csvEscape(value) {
    var s = value == null ? "" : String(value);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function cleanText(s) {
    return String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  }

  return {
    ext: ext,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    PLATFORMS: PLATFORMS,
    parseProblem: parseProblem,
    elapsedMs: elapsedMs,
    fmtDuration: fmtDuration,
    fmtRel: fmtRel,
    isoTime: isoTime,
    csvEscape: csvEscape,
    cleanText: cleanText
  };
})();
