/* OJ Timer — 共享工具层（background / content script / popup 共用）。
   不依赖任何构建工具，直接以 <script> / content_scripts / importScripts 加载。 */
var OJ = (function () {
  "use strict";

  var ext = (typeof browser !== "undefined" && browser && browser.runtime) ? browser : chrome;

  var DEFAULT_SETTINGS = {
    cfHandle: "",
    atcoderHandle: "",
    luoguUid: "",
    autoStartByPlatform: { codeforces: true, atcoder: true, luogu: true },
    showNowPage: true,
    ojPages: { codeforces: true, atcoder: true, luogu: true },
    autoPauseMinutes: 5,
    pollSeconds: 10,
    notify: true
  };

  /* 深合并存储里的设置，避免旧版本缺字段时读不到默认值。 */
  function mergeSettings(raw) {
    var base = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    var src = raw && typeof raw === "object" ? raw : {};
    Object.keys(src).forEach(function (k) {
      var v = src[k];
      if (v && typeof v === "object" && !Array.isArray(v) &&
          base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) {
        Object.keys(v).forEach(function (kk) { base[k][kk] = v[kk]; });
      } else if (v !== undefined) {
        base[k] = v;
      }
    });
    return base;
  }

  /* 每个 OJ 独立决定是否在打开题目页时自动开始，没有全局总开关。 */
  function autoStartFor(platform, settings) {
    var s = settings || mergeSettings();
    var by = s.autoStartByPlatform || {};
    return by[platform] !== false;
  }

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

  /* ---------- 像素素材：AE 风格电路芯片 12×12、5×7 点阵字（popup 与 content 共用） ---------- */
  var CHIP_CORE = {
    codeforces: { screen: "#c94b44", ink: "#fdfbff" },
    atcoder: { screen: "#3f86c5", ink: "#fdfbff" },
    luogu: { screen: "#3f9a4b", ink: "#fdfbff" },
    other: { screen: "#77778a", ink: "#fdfbff" }
  };
  var CHIP_FRAME = "#3b3b47";
  var CHIP_MARK = { codeforces: "CF", atcoder: "AT", luogu: "LG", other: "OJ" };

  /* 3×5 点阵大写字母：芯片屏幕只有 8px 宽，两个字刚好放得下。 */
  var CHIP_GLYPH = {
    C: ["111", "100", "100", "100", "111"],
    F: ["111", "100", "110", "100", "100"],
    A: ["010", "101", "111", "101", "101"],
    T: ["111", "010", "010", "010", "010"],
    L: ["100", "100", "100", "100", "111"],
    G: ["111", "100", "101", "101", "111"],
    O: ["111", "101", "101", "101", "111"],
    J: ["001", "001", "001", "101", "011"]
  };

  var CHIP_ART = [
      "...e..e..e..",
      ".eeeeeeeeee.",
      ".e########e.",
      ".e########e.",
      ".e########e.",
      ".e########e.",
      ".e########e.",
      ".e########e.",
      ".e########e.",
      ".e########e.",
      ".eeeeeeeeee.",
      "...e..e..e.."
  ];

  /* 平台芯片图标：viewBox 12×12，按 24px 输出，整数倍缩放保证像素清晰。
     彩色屏幕上放白色 CF / AT / LG 字样，第一眼就能认出平台。 */
  function gemSvg(platform) {
    var core = CHIP_CORE[platform] || CHIP_CORE.other;
    var body = "";
    for (var y = 0; y < CHIP_ART.length; y++) {
      for (var x = 0; x < CHIP_ART[y].length; x++) {
        var code = CHIP_ART[y].charAt(x);
        var fill = code === "e" ? CHIP_FRAME : code === "#" ? core.screen : "";
        if (!fill) continue;
        body += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' +
          fill + '"/>';
      }
    }
    var mark = CHIP_MARK[platform] || CHIP_MARK.other;
    for (var i = 0; i < mark.length; i++) {
      var glyph = CHIP_GLYPH[mark.charAt(i)];
      if (!glyph) continue;
      for (var gy = 0; gy < glyph.length; gy++) {
        for (var gx = 0; gx < glyph[gy].length; gx++) {
          if (glyph[gy].charAt(gx) !== "1") continue;
          body += '<rect x="' + (2 + i * 4 + gx) + '" y="' + (4 + gy) +
            '" width="1" height="1" fill="' + core.ink + '"/>';
        }
      }
    }
    return '<svg viewBox="0 0 12 12" width="24" height="24" shape-rendering="crispEdges"' +
      ' aria-hidden="true">' + body + "</svg>";
  }

  /* 侧栏三个功能页也使用同样的彩色贴片语言：彩色内面 + 白色图案，
     与三个 OJ 芯片并排时风格一致；不再加内层细黑框。 */
  var NAV_CHIP = {
    now: { color: "#8a5cc4", path: "M6 2h12v2H6zM4 4h2v2H4zM2 6h2v12H2zM4 18h2v2H4zM6 20h12v2H6zM18 18h2v2h-2zM20 6h2v12h-2zM18 4h2v2h-2zM11 6h2v6h-2zM12 11h5v2h-5z" },
    history: { color: "#3f9a4b", rows: [
      ".........",
      "........#",
      ".......##",
      ".....##..",
      "##...##..",
      "##..##...",
      ".#####...",
      "..###....",
      "........."
    ] },
    settings: { color: "#a06a24", path: "M18 22H13V24H11V22H6V20H18V22ZM4 22H2V20H4V22ZM22 22H20V20H22V22ZM6 20H4V18H6V20ZM20 20H18V18H20V20ZM4 18H2V13H0V11H2V6H4V18ZM8 18H6V16H8V18ZM22 11H24V13H22V18H20V13H16V16H8V8H16V11H20V6H22V11ZM10 10V14H14V10H10ZM8 8H6V6H8V8ZM6 6H4V4H6V6ZM20 6H18V4H20V6ZM4 4H2V2H4V4ZM13 2H18V4H6V2H11V0H13V2ZM22 4H20V2H22V4Z" }
  };

  function navChipSvg(kind) {
    var spec = NAV_CHIP[kind];
    if (!spec) return "";
    var body = '<rect x="1" y="1" width="22" height="22" fill="' + spec.color + '"/>' +
      '<rect x="1" y="1" width="22" height="1" fill="#ffffff" opacity="0.16"/>';
    if (spec.path) {
      body += '<g fill="#fdfbff" transform="translate(2 2) scale(0.833333)">' +
        '<path d="' + spec.path + '"/></g>';
    } else {
      for (var y = 0; y < spec.rows.length; y++) {
        for (var x = 0; x < spec.rows[y].length; x++) {
          if (spec.rows[y].charAt(x) !== "#") continue;
          body += '<rect x="' + (3 + x * 2) + '" y="' + (3 + y * 2) +
            '" width="2" height="2" fill="#fdfbff"/>';
        }
      }
    }
    return '<svg viewBox="0 0 24 24" width="24" height="24" shape-rendering="crispEdges"' +
      ' aria-hidden="true">' + body + "</svg>";
  }

  /* 5×7 点阵字模：只覆盖界面固定文案用到的拉丁字符与数字。 */
  var PIXEL = {
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
    ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
    ".": ["00000", "00000", "00000", "00000", "00000", "00110", "00110"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
    A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
    H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
    K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"]
  };

  function attrText(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* 点阵文本 SVG：opts = { fill, shadow, shadowColor, extrude, extrudeColor,
     outline, outlineColor }。scale 必须是整数。 */
  function pixelSvg(text, scale, opts) {
    opts = opts || {};
    scale = Math.max(1, Math.round(scale || 1));
    text = String(text == null ? "" : text);
    var pad = opts.outline ? 1 : 0;
    var drop = (opts.extrude || opts.shadow) ? scale : 0;
    var w = Math.max(1, text.length * 6 - 1) * scale;
    var h = 7 * scale;
    var vbW = w + pad * 2;
    var vbH = h + pad * 2 + drop;

    function rects(p, oy) {
      var out = "";
      for (var i = 0; i < text.length; i++) {
        var rows = PIXEL[text.charAt(i)] || PIXEL[" "];
        for (var y = 0; y < 7; y++) {
          for (var x = 0; x < 5; x++) {
            if (rows[y].charAt(x) !== "1") continue;
            out += '<rect x="' + (pad + (i * 6 + x) * scale - p) +
              '" y="' + (pad + y * scale - p + oy) + '" width="' + (scale + p * 2) +
              '" height="' + (scale + p * 2) + '"/>';
          }
        }
      }
      return out;
    }

    var svg = '<svg viewBox="0 0 ' + vbW + " " + vbH + '" width="' + vbW + '" height="' + vbH +
      '" shape-rendering="crispEdges" role="img" aria-label="' + attrText(text) + '">';
    if (opts.shadow) svg += '<g fill="' + (opts.shadowColor || "#14171b") + '">' + rects(0, scale) + "</g>";
    if (opts.extrude) svg += '<g fill="' + (opts.extrudeColor || "#4a2e68") + '">' + rects(0, scale) + "</g>";
    if (pad) svg += '<g fill="' + (opts.outlineColor || "#000000") + '">' + rects(1, 0) + "</g>";
    svg += '<g fill="' + (opts.fill || "currentColor") + '">' + rects(0, 0) + "</g></svg>";
    return svg;
  }

  return {
    ext: ext,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    PLATFORMS: PLATFORMS,
    mergeSettings: mergeSettings,
    autoStartFor: autoStartFor,
    parseProblem: parseProblem,
    elapsedMs: elapsedMs,
    fmtDuration: fmtDuration,
    fmtRel: fmtRel,
    isoTime: isoTime,
    csvEscape: csvEscape,
    cleanText: cleanText,
    gemSvg: gemSvg,
    navChipSvg: navChipSvg,
    pixelSvg: pixelSvg
  };
})();
