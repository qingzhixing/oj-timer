/* OJ Timer — 像素图标与 SVG 绘制（common.js 之后加载，挂到 OJ）。 */
(function () {
  "use strict";

  /* ---------- 像素素材：AE 风格电路芯片 12×12、5×7 点阵字（popup 与 content 共用） ---------- */
  var CHIP_CORE = {
    codeforces: { screen: "#c94b44", ink: "#fdfbff" },
    atcoder: { screen: "#3f86c5", ink: "#fdfbff" },
    luogu: { screen: "#3f9a4b", ink: "#fdfbff" },
    leetcode: { screen: "#d98a1f", ink: "#fdfbff" },
    nowcoder: { screen: "#2f8f8a", ink: "#fdfbff" },
    acwing: { screen: "#7d5bb0", ink: "#fdfbff" },
    vjudge: { screen: "#4a5568", ink: "#fdfbff" },
    other: { screen: "#77778a", ink: "#fdfbff" }
  };
  var CHIP_FRAME = "#3b3b47";
  var CHIP_MARK = {
    codeforces: "CF", atcoder: "AT", luogu: "LG",
    leetcode: "LC", nowcoder: "NC", acwing: "AW", vjudge: "VJ", other: "OJ"
  };

  /* 3×5 点阵大写字母：芯片屏幕只有 8px 宽，两个字刚好放得下。 */
  var CHIP_GLYPH = {
    C: ["111", "100", "100", "100", "111"],
    F: ["111", "100", "110", "100", "100"],
    A: ["010", "101", "111", "101", "101"],
    T: ["111", "010", "010", "010", "010"],
    L: ["100", "100", "100", "100", "111"],
    G: ["111", "100", "101", "101", "111"],
    O: ["111", "101", "101", "101", "111"],
    J: ["001", "001", "001", "101", "011"],
    N: ["101", "111", "111", "101", "101"],
    V: ["101", "101", "101", "101", "010"],
    W: ["101", "101", "111", "111", "101"]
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

  /* 侧栏四个功能页也使用同样的彩色贴片语言：彩色内面 + 白色图案，
     与 OJ 芯片并排时风格一致；不再加内层细黑框。 */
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
    stats: { color: "#3f8f94", path: "M22 21H2V3h2v16h2v-9h4v9h2v-9h4v13h2v-5h4z" },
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

  /* ---------------- 共享图标 ---------------- */

  function pixelIcon(body) {
    return '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"' +
      ' shape-rendering="crispEdges" aria-hidden="true">' + body + "</svg>";
  }

  var ACTION_PATHS = {
    search: '<path d="M22 22h-2v-2h2v2Zm-2-2h-2v-2h2v2Zm-6-2H6v-2h8v2Zm4 0h-2v-2h2v2ZM6 16H4v-2h2v2Zm10 0h-2v-2h2v2ZM4 14H2V6h2v8Zm14 0h-2V6h2v8ZM6 6H4V4h2v2Zm10 0h-2V4h2v2Zm-2-2H6V2h8v2Z"/>',
    pause: '<path d="M10 20H4V4h6v16Zm8-16v16h-6V4h6Zm-4 2v12h2V6h-2ZM6 18h2V6H6v12Z"/>',
    play: '<path d="M15 11h-2V9h2zm0 4h-2v-2h2zm-2 2h-2v-2h2zm0-8h-2V7h2zm-2-2H9V5h2zM9 21H7V3h2zm6-8h2v-2h-2zm-6 4h2v2H9z"/>',
    reset: '<path d="M16 4h2v6h-2zm-2-2h2v2h-2zm0 2h2v8h-2zM4 8H2v5h2z"/><path d="M4 6h16v2H4zm4 14H6v-6h2zm2 2H8v-2h2zm0-2H8v-8h2zm10-4h2v-5h-2z"/><path d="M20 18H4v-2h16z"/>',
    redo: '<path d="M20 8H6v2h14zM4 10h2v8H4zm2 8h6v2H6z"/><path d="M18 6h-2v6h2zm-2-2h-2v8h2zm0 8h-2v2h2z"/>',
    check: '<path d="M10 18H8v-2h2v2Zm-2-2H6v-2h2v2Zm4-2v2h-2v-2h2Zm-6 0H4v-2h2v2Zm8 0h-2v-2h2v2Zm2-2h-2v-2h2v2Zm2-2h-2V8h2v2Zm2-2h-2V6h2v2Z"/>',
    trash: '<path d="M18 22H6V20H18V22ZM9 6H15V4H17V6H22V8H20V20H18V8H6V20H4V8H2V6H7V4H9V6ZM15 4H9V2H15V4Z"/>',
    list: '<path d="M2 4h4v4H2zM8 5h14v2H8zM2 10h4v4H2zM8 11h14v2H8zM2 16h4v4H2zM8 17h14v2H8z"/>',
    open: '<path d="M13 2h9v9h-2V7h-2V5h-5V2ZM4 4h8v2H6v14h14v-6h2v8H4V4Zm9 5h2v2h-2zm-2 2h2v2h-2zm-2 2h2v2h-2z"/>',
    /* 与其余行内图标统一为 pixelarticons 的描边铅笔，避免实心笔形在小尺寸下像箭头。 */
    edit: '<path d="M18 2h-2v2h-2v2h-2v2h-2v2H8v2H6v2H4v2H2v6h6v-2h2v-2h2v-2h2v-2h2v-2h2v-2h2V8h2V6h-2V4h-2zm0 8h-2v2h-2v2h-2v2h-2v2H8v-2H6v-2h2v-2h2v-2h2V8h2V6h2v2h2zM6 16H4v4h4v-2H6z"/>'
  };

  function actionIcon(name) {
    return ACTION_PATHS[name] ? pixelIcon(ACTION_PATHS[name]) : "";
  }

  var TILE = [];
  for (var tileRow = 0; tileRow < 16; tileRow++) TILE.push("PPPPPPPPPPPPPPPP");
  var TILE_COLORS = { P: "#6b3fa0", W: "#f6f1ff" };

  var GLYPH = {
    hourglass: [
      "................",
      "...##########...",
      "...##########...",
      "....#......#....",
      "....#.####.#....",
      ".....#.##.#.....",
      "......####......",
      ".......##.......",
      ".......##.......",
      "......####......",
      ".....#.##.#.....",
      "....#.####.#....",
      "....#......#....",
      "...##########...",
      "...##########...",
      "................"
    ],
    list: [
      "................",
      "................",
      "...##..######...",
      "...##..######...",
      "................",
      "...##..######...",
      "...##..######...",
      "................",
      "...##..######...",
      "...##..######...",
      "................",
      "................",
      "................",
      "................",
      "................",
      "................"
    ],
    gear: [
      "................",
      "......####......",
      ".....#....#.....",
      "....#.#..#.#....",
      "....#......#....",
      "..#..#....#..#..",
      "..#...####...#..",
      "..#...#..#...#..",
      "..#...#..#...#..",
      "..#...####...#..",
      "..#..#....#..#..",
      "....#......#....",
      "....#.#..#.#....",
      ".....#....#.....",
      "......####......",
      "................"
    ]
  };

  function pixelRows(rows, colors) {
    var body = "";
    for (var r = 0; r < rows.length; r++) {
      var c = 0;
      while (c < rows[r].length) {
        var ch = rows[r][c];
        if (ch === ".") { c++; continue; }
        var n = 1;
        while (c + n < rows[r].length && rows[r][c + n] === ch) n++;
        var fill = colors[ch];
        if (fill) {
          body += '<rect x="' + c + '" y="' + r + '" width="' + n + '" height="1" fill="' + fill + '"/>';
        }
        c += n;
      }
    }
    return body;
  }

  function tileIcon(name, size) {
    return '<svg viewBox="0 0 16 16" width="' + size + '" height="' + size +
      '" shape-rendering="crispEdges" aria-hidden="true">' +
      pixelRows(TILE, TILE_COLORS) +
      pixelRows(GLYPH[name], { "#": TILE_COLORS.W }) + "</svg>";
  }

  var Icons = { action: actionIcon, tile: tileIcon };

  OJ.Icons = Icons;
  OJ.gemSvg = gemSvg;
  OJ.navChipSvg = navChipSvg;
  OJ.pixelSvg = pixelSvg;
})();
