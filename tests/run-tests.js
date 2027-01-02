/* OJ Timer — 逻辑自测（Node，无需浏览器）。
   用 vm 在假的 chrome.* 环境里加载 common.js + background.js，
   通过真实的消息入口驱动「开计时 -> 轮询 AC -> 落历史」全链路。 */
"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");

var root = path.join(__dirname, "..");
var pass = 0;
var fail = 0;

function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log("  ok   " + name);
  } else {
    fail++;
    console.log("  FAIL " + name + (extra !== undefined ? "  -> " + JSON.stringify(extra) : ""));
  }
}

function section(title) {
  console.log("\n# " + title);
}

/* ---------------- 假浏览器环境 ---------------- */

var store = { settings: {} };
var sessionStore = {};
var listener = null;
var alarmListener = null;
var tabRemovedListener = null;
var tabActivatedListener = null;
var tabUpdatedListener = null;
var activeTab = null;
var routes = {};
var tabRelay = null;
var notifications = [];
var alarms = {};

function deepCopy(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

var chrome = {
  runtime: {
    lastError: null,
    getManifest: function () { return { version: "1.0.0" }; },
    onMessage: { addListener: function (fn) { listener = fn; } },
    onInstalled: { addListener: function () {} },
    onStartup: { addListener: function () {} }
  },
  i18n: {
    getUILanguage: function () { return "zh-CN"; }
  },
  storage: {
    local: {
      get: function (defaults) {
        var out = {};
        if (typeof defaults === "string") {
          out[defaults] = deepCopy(store[defaults]);
        } else if (defaults && typeof defaults === "object") {
          Object.keys(defaults).forEach(function (k) {
            out[k] = store[k] === undefined ? deepCopy(defaults[k]) : deepCopy(store[k]);
          });
        }
        return Promise.resolve(out);
      },
      set: function (obj) {
        Object.keys(obj).forEach(function (k) { store[k] = deepCopy(obj[k]); });
        return Promise.resolve();
      }
    },
    session: {
      get: function (defaults) {
        var out = {};
        if (typeof defaults === "string") {
          out[defaults] = deepCopy(sessionStore[defaults]);
        } else if (defaults && typeof defaults === "object") {
          Object.keys(defaults).forEach(function (k) {
            out[k] = sessionStore[k] === undefined ? deepCopy(defaults[k]) : deepCopy(sessionStore[k]);
          });
        }
        return Promise.resolve(out);
      },
      set: function (obj) {
        Object.keys(obj).forEach(function (k) { sessionStore[k] = deepCopy(obj[k]); });
        return Promise.resolve();
      },
      remove: function (key) {
        (Array.isArray(key) ? key : [key]).forEach(function (k) { delete sessionStore[k]; });
        return Promise.resolve();
      }
    },
    onChanged: { addListener: function () {} }
  },
  alarms: {
    get: function (name) {
      return Promise.resolve(alarms[name] ? deepCopy(alarms[name]) : null);
    },
    create: function (name, info) {
      var period = Number(info && info.periodInMinutes) || 0;
      alarms[name] = { name: name, periodInMinutes: period, scheduledTime: Date.now() + period * 60000 };
    },
    clear: function (name) {
      delete alarms[name];
      return Promise.resolve(true);
    },
    onAlarm: { addListener: function (fn) { alarmListener = fn; } }
  },
  notifications: {
    onClicked: { addListener: function () {} },
    create: function (id, opts) { notifications.push({ id: id, opts: opts }); return Promise.resolve(id); },
    clear: function () { return Promise.resolve(true); }
  },
  tabs: {
    create: function () {},
    query: function () { return Promise.resolve(activeTab ? [activeTab] : []); },
    get: function (id) {
      return Promise.resolve(activeTab && activeTab.id === id ? activeTab : null);
    },
    onRemoved: { addListener: function (fn) { tabRemovedListener = fn; } },
    onActivated: { addListener: function (fn) { tabActivatedListener = fn; } },
    onUpdated: { addListener: function (fn) { tabUpdatedListener = fn; } },
    sendMessage: function (id, msg) {
      if (typeof tabRelay !== "function") return Promise.reject(new Error("no tab receiver"));
      try { return Promise.resolve(tabRelay(id, msg)); }
      catch (e) { return Promise.reject(e); }
    }
  },
  action: {
    setBadgeText: function () { return Promise.resolve(); },
    setBadgeBackgroundColor: function () { return Promise.resolve(); }
  }
};

/* 从清单读取后台脚本顺序，供 vm 加载与加载约定测试共用。 */
function readJsonFile(name) {
  return JSON.parse(fs.readFileSync(path.join(root, name), "utf8"));
}

function readBackgroundScripts() {
  var manifest = readJsonFile("manifest.json");
  return (manifest.background && manifest.background.scripts) || [];
}

/* 读取 scripts/package.py 的 COMMON_FILES 白名单。 */
function readPackageWhitelist() {
  var source = fs.readFileSync(path.join(root, "scripts", "package.py"), "utf8");
  var block = source.match(/COMMON_FILES\s*=\s*\[([\s\S]*?)\]/);
  if (!block) return [];
  var files = [];
  var re = /"([^"]+)"/g;
  var m;
  while ((m = re.exec(block[1]))) files.push(m[1]);
  return files;
}

/* background.js 顶部 importScripts(...) 的参数列表。 */
function readChromeImportScripts() {
  var source = fs.readFileSync(path.join(root, "background.js"), "utf8");
  var call = source.match(/importScripts\(([^)]*)\)/);
  if (!call) return [];
  var files = [];
  var re = /"([^"]+)"/g;
  var m;
  while ((m = re.exec(call[1]))) files.push(m[1]);
  return files;
}

/* popup.html 中的 <script src> 顺序。 */
function readPopupScripts() {
  var html = fs.readFileSync(path.join(root, "popup.html"), "utf8");
  var files = [];
  var re = /<script src="([^"]+)"><\/script>/g;
  var m;
  while ((m = re.exec(html))) files.push(m[1]);
  return files;
}

function readContentScripts(manifest) {
  var groups = manifest.content_scripts || [];
  if (groups.length !== 1) return [];
  return groups[0].js || [];
}

function stubFetch(url, options) {
  var handler = null;
  Object.keys(routes).forEach(function (prefix) {
    if (!handler && String(url).indexOf(prefix) === 0) handler = routes[prefix];
  });
  return Promise.resolve().then(function () {
    if (!handler) throw new Error("no route for " + url);
    return typeof handler === "function" ? handler(url, options) : handler;
  }).then(function (data) {
    var status = data && typeof data === "object" && typeof data.__httpStatus === "number" ? data.__httpStatus : 200;
    var headerMap = data && typeof data === "object" && data.__headers ? data.__headers : {};
    return {
      ok: status >= 200 && status < 300,
      status: status,
      url: url,
      headers: {
        get: function (name) {
          var key = String(name).toLowerCase();
          var found = null;
          Object.keys(headerMap).forEach(function (k) {
            if (String(k).toLowerCase() === key) found = String(headerMap[k]);
          });
          return found;
        }
      },
      json: function () { return Promise.resolve(data); },
      text: function () { return Promise.resolve(typeof data === "string" ? data : JSON.stringify(data)); }
    };
  });
}

var ctx = {
  chrome: chrome,
  fetch: stubFetch,
  URL: URL,
  URLSearchParams: URLSearchParams,
  AbortController: AbortController,
  console: console,
  setTimeout: setTimeout,
  clearTimeout: clearTimeout,
  btoa: btoa,
  atob: atob,
  __notifications: notifications
};
vm.createContext(ctx);
readBackgroundScripts().forEach(function (f) {
  var code = fs.readFileSync(path.join(root, f), "utf8");
  vm.runInContext(code, ctx, { filename: f });
});

var OJ = ctx.OJ;

function send(msg, sender) {
  return new Promise(function (resolve, reject) {
    if (!listener) return reject(new Error("listener not registered"));
    var settled = false;
    var t = setTimeout(function () {
      if (!settled) reject(new Error("timeout on " + msg.type));
    }, 4000);
    listener(msg, sender || {}, function (resp) {
      settled = true;
      clearTimeout(t);
      resolve(resp);
    });
  });
}

function setSettings(patch) {
  store.settings = Object.assign({}, store.settings, patch);
}

/* 默认关闭自动计时后，依赖“进页即开表”的老用例要显式打开。 */
function autoAll() {
  return { codeforces: true, atcoder: true, luogu: true,
    leetcode: true, nowcoder: true, acwing: true };
}

function nowSec() {
  /* 轮询接口只有秒级时间；向上取整，模拟“计时开始之后”的提交。 */
  return Math.ceil(Date.now() / 1000);
}

/* ---------------- 用例 ---------------- */

async function testParsing() {
  section("parseProblem：URL -> 统一题目标识");
  var cases = [
    ["https://codeforces.com/problemset/problem/1900/A", "codeforces"],
    ["https://codeforces.com/contest/1900/problem/A?locale=en", "codeforces"],
    ["https://codeforces.com/gym/104468/problem/B", "codeforces"],
    ["https://atcoder.jp/contests/abc350/tasks/abc350_c?lang=ja", "atcoder"],
    ["https://atcoder.jp/contests/abc350/tasks/abc350_c", "atcoder"],
    ["https://www.luogu.com.cn/problem/P1001", "luogu"],
    ["https://www.luogu.com.cn/problem/CF1900A", "codeforces"],
    ["https://leetcode.com/problems/two-sum/", "leetcode"],
    ["https://leetcode.cn/problems/two-sum/description/", "leetcode"],
    ["https://ac.nowcoder.com/acm/problem/21303", "nowcoder"],
    ["https://ac.nowcoder.com/acm/contest/142560/A", "nowcoder"],
    ["https://www.acwing.com/problem/content/1/", "acwing"]
  ];
  cases.forEach(function (c) {
    var p = OJ.parseProblem(c[0]);
    ok(c[0] + " -> " + c[1], p && p.platform === c[1] && !!p.key && !!p.pid, p);
  });

  var lc = OJ.parseProblem("https://leetcode.com/problems/two-sum/");
  ok("LeetCode 使用 slug 作为 key 和 nativeId",
    lc && lc.key === "lc:two-sum" && lc.pid === "two-sum" && lc.nativeId === "two-sum", lc);
  var lcCn = OJ.parseProblem("https://leetcode.cn/problems/two-sum/description/");
  ok("LeetCode 中英文站得到同一 key", lcCn && lc && lcCn.key === lc.key, [lc && lc.key, lcCn && lcCn.key]);

  var ncPractice = OJ.parseProblem("https://ac.nowcoder.com/acm/problem/21303");
  ok("牛客练习使用数字题目 ID",
    ncPractice && ncPractice.key === "nc:21303" && ncPractice.nativeId === "21303", ncPractice);
  var ncContest = OJ.parseProblem("https://ac.nowcoder.com/acm/contest/142560/A");
  ok("牛客竞赛 key 包含比赛和题号",
    ncContest && ncContest.key === "nc:142560:A" && ncContest.contestId === "142560" &&
    ncContest.index === "A" && ncContest.nativeId === "142560:A", ncContest);

  var aw = OJ.parseProblem("https://www.acwing.com/problem/content/1/");
  ok("AcWing 使用题目 ID",
    aw && aw.key === "aw:1" && aw.pid === "AW1" && aw.nativeId === "1", aw);

  var a = OJ.parseProblem("https://codeforces.com/problemset/problem/1900/A");
  var b = OJ.parseProblem("https://codeforces.com/contest/1900/problem/A");
  ok("同一题不同入口得到同一 key", a && b && a.key === b.key, [a && a.key, b && b.key]);

  var c1 = OJ.parseProblem("https://codeforces.com/problemset/problem/1900/A");
  var c2 = OJ.parseProblem("https://codeforces.com/problemset/problem/1900/B");
  ok("不同题目 key 不同", c1.key !== c2.key, [c1.key, c2.key]);

  ok("非题目页返回 null", OJ.parseProblem("https://codeforces.com/") === null,
    OJ.parseProblem("https://codeforces.com/"));

  section("platformFromUrl：识别题目页和非题目页");
  [
    ["https://codeforces.com/", "codeforces"],
    ["https://codeforces.com/contest/1900/submission/123", "codeforces"],
    ["https://m1.codeforces.com/", "codeforces"],
    ["https://atcoder.jp/contests/abc352/submissions", "atcoder"],
    ["https://www.luogu.com.cn/record/list", "luogu"],
    ["https://leetcode.com/problemset/", "leetcode"],
    ["https://leetcode.cn/contest/", "leetcode"],
    ["https://ac.nowcoder.com/acm/contest/142560", "nowcoder"],
    ["https://www.acwing.com/problem/", "acwing"]
  ].forEach(function (c) {
    ok(c[0] + " -> " + c[1], OJ.platformFromUrl(c[0]) === c[1], OJ.platformFromUrl(c[0]));
  });
  ok("不认识的站点返回 null", OJ.platformFromUrl("https://example.com/") === null,
    OJ.platformFromUrl("https://example.com/"));
  ok("非法 URL 返回 null", OJ.platformFromUrl("not a url") === null,
    OJ.platformFromUrl("not a url"));

  section("计时格式化");
  ok("elapsedMs 运行中", OJ.elapsedMs({ status: "running", startedAt: 1000, accumulatedMs: 500 }, 3000) === 2500);
  ok("elapsedMs 暂停后冻结", OJ.elapsedMs({ status: "paused", startedAt: null, accumulatedMs: 4200 }, 99999) === 4200);
  ok("fmtDuration 59s", OJ.fmtDuration(59000) === "00:59", OJ.fmtDuration(59000));
  ok("fmtDuration 1h2m3s", OJ.fmtDuration(3723000) === "1:02:03", OJ.fmtDuration(3723000));
  ok("elapsedMs 到上限不再增加",
    OJ.elapsedMs({ status: "running", startedAt: 1000, accumulatedMs: 0 }, 1000 + OJ.MAX_DURATION_MS + 5000) === OJ.MAX_DURATION_MS);
  ok("fmtDuration 到上限不再增加",
    OJ.fmtDuration(OJ.MAX_DURATION_MS + 5000) === "99:59:59", OJ.fmtDuration(OJ.MAX_DURATION_MS + 5000));

  section("用时输入解析");
  ok("纯秒数", OJ.parseDuration("90") === 90000, OJ.parseDuration("90"));
  ok("分:秒", OJ.parseDuration("1:30") === 90000, OJ.parseDuration("1:30"));
  ok("时:分:秒", OJ.parseDuration("1:02:03") === 3723000, OJ.parseDuration("1:02:03"));
  ok("全角冒号", OJ.parseDuration("1：02：03") === 3723000, OJ.parseDuration("1：02：03"));
  ok("零用时", OJ.parseDuration("0") === 0, OJ.parseDuration("0"));
  ok("上限 99:59:59", OJ.parseDuration("99:59:59") === OJ.MAX_DURATION_MS,
    OJ.parseDuration("99:59:59"));
  ["", " ", "1:60", "abc", "-1", "1:2:3:4", "100:00:00"].forEach(function (bad) {
    ok("拒绝非法用时 " + JSON.stringify(bad), OJ.parseDuration(bad) === null,
      OJ.parseDuration(bad));
  });
}

async function testSharedContract() {
  section("共享计时契约：五槽动作矩阵、状态与确认文案");
  function slots(timer) {
    return OJ.Timer.actionSpecs(timer).map(function (s) {
      return s.action + (s.disabled ? "!" : "");
    }).join(",");
  }

  ok("没有计时器时固定五格，只有开始可用",
    slots(null) === "start,check!,markac!,reset!,remove!", slots(null));
  ok("未开始固定五格，开始与清空可用",
    slots({ status: "idle" }) === "start,check!,markac!,reset!,remove", slots({ status: "idle" }));
  ok("运行中五格全部可用",
    slots({ status: "running" }) === "pause,check,markac,reset,remove",
    slots({ status: "running" }));
  ok("暂停时首格变继续",
    slots({ status: "paused" }) === "resume,check,markac,reset,remove",
    slots({ status: "paused" }));
  var done = OJ.Timer.actionSpecs({ status: "ac" });
  ok("完成态首格变重做，其余四格禁用",
    slots({ status: "ac" }) === "redo,check!,markac!,reset!,remove!" &&
      done[0].action === "redo" && done[0].label === "重做" && done[0].icon === "redo" &&
      done[3].label === "重置" && done[3].disabled === true, done);

  var specs = OJ.Timer.actionSpecs({ status: "running" });
  ok("动作矩阵保持五槽顺序", specs.map(function (s) { return s.action; }).join(",") ===
    "pause,check,markac,reset,remove", specs.map(function (s) { return s.action; }).join(","));
  ok("动作元数据完整", specs.every(function (s) {
    return s.label && s.title && s.icon && s.type && s.tone && OJ.Icons.action(s.icon).indexOf("<svg") === 0;
  }), specs);
  ok("打开题目图标可用", OJ.Icons.action("open").indexOf("<svg") === 0);

  var reset = OJ.Timer.actionMeta("reset", "running");
  ok("重置动作文案", reset && reset.label === "重置" && reset.icon === "reset" && reset.type === "action", reset);
  var resetAc = OJ.Timer.actionMeta("reset", "ac");
  ok("重置文案不随状态变化", resetAc && resetAc.label === "重置" && resetAc.icon === "reset", resetAc);
  var redo = OJ.Timer.actionMeta("redo", "ac");
  ok("重做动作只写重做", redo && redo.label === "重做" && redo.title === "重做" && redo.icon === "redo" && redo.type === "action", redo);
  ok("重置使用黄色而非危险色", reset && reset.danger === false && reset.tone === "yellow", reset);
  var remove = OJ.Timer.actionMeta("remove", "running");
  ok("清空是危险动作", remove && remove.label === "清空" && remove.danger === true, remove);
  var markac = OJ.Timer.actionMeta("markac", "running");
  ok("完成是成功动作", markac && markac.success === true && markac.danger === false, markac);
  ok("动作色调映射",
    OJ.Timer.actionTone("start") === "blue" && OJ.Timer.actionTone("resume") === "blue" &&
    OJ.Timer.actionTone("pause") === "amber" && OJ.Timer.actionTone("check") === "cyan" &&
    OJ.Timer.actionTone("markac") === "success" && OJ.Timer.actionTone("reset") === "yellow" &&
    OJ.Timer.actionTone("remove") === "danger" && OJ.Timer.actionTone("redo") === "purple" &&
    OJ.Timer.actionTone("nope") === "", {
    start: OJ.Timer.actionTone("start"), resume: OJ.Timer.actionTone("resume"),
    pause: OJ.Timer.actionTone("pause"), check: OJ.Timer.actionTone("check"),
    markac: OJ.Timer.actionTone("markac"), reset: OJ.Timer.actionTone("reset"),
    remove: OJ.Timer.actionTone("remove"), redo: OJ.Timer.actionTone("redo")
  });
  ok("动作色调类白名单", OJ.Timer.actionTones.join(",") === "danger,success,blue,amber,cyan,purple,yellow", OJ.Timer.actionTones);
  ok("检测走 poll 消息", OJ.Timer.actionMeta("check", "running").type === "poll");
  ok("未知动作返回 null", OJ.Timer.actionMeta("nope", "running") === null);

  ok("未开始状态文字", OJ.Timer.statusText(null) === "未开始");
  ok("计时中状态文字", OJ.Timer.statusText({ status: "running" }) === "计时中");
  ok("自动暂停状态文字", OJ.Timer.statusText({ status: "paused", pausedBy: "auto" }) === "自动暂停");
  ok("页面关闭状态文字",
    OJ.Timer.statusText({ status: "paused", pausedBy: "tab" }) === "页面已关闭，已暂停");
  ok("手动暂停状态文字", OJ.Timer.statusText({ status: "paused", pausedBy: "user" }) === "已暂停");
  ok("完成状态文字", OJ.Timer.statusText({ status: "ac" }) === "已完成");

  ok("检测无响应", OJ.Timer.describePoll(null) === "后台无响应");
  ok("检测 AC", OJ.Timer.describePoll({ state: "ac" }) === "检测到 AC，已结束计时");
  ok("检测报错", OJ.Timer.describePoll({ ok: false, error: "boom" }) === "检测出错：boom");
  ok("检测报错缺原因", OJ.Timer.describePoll({ ok: false }) === "检测出错：未知");
  ok("未配置账号使用后台文案",
    OJ.Timer.describePoll({ state: "unconfigured", message: "请填写用户名" }) === "请填写用户名");
  ok("未配置账号兜底文案",
    OJ.Timer.describePoll({ state: "unconfigured" }) === "该平台未配置账号");
  ok("检测已停止", OJ.Timer.describePoll({ state: "idle" }) === "计时器已停止");
  ok("检测暂无 AC", OJ.Timer.describePoll({ state: "pending" }) === "尚未发现 AC");
  ok("未知检测结果", OJ.Timer.describePoll({ state: "throttled" }) === "结果：throttled");

  ok("重置确认文案", OJ.Timer.confirmFor("reset").text === "当前进度将清零，重置后计时保持暂停。",
    OJ.Timer.confirmFor("reset"));
  ok("重置确认标题", OJ.Timer.confirmFor("reset").title === "重置计时？", OJ.Timer.confirmFor("reset"));
  ok("AC 确认标题", OJ.Timer.confirmFor("markac").title === "标记为 AC？");
  ok("取消计时确认标题", OJ.Timer.confirmFor("remove").title === "取消本次计时？");
  ok("完成确认文案",
    OJ.Timer.confirmFor("markac").text === "将结束计时并写入 AC 记录。");
  ok("清空确认文案", OJ.Timer.confirmFor("remove").text === "这条计时会被删除，且无法恢复。");
  ok("未知确认返回 null", OJ.Timer.confirmFor("nope") === null);

  section("共享计时契约：标题清洗与状态迁移");
  ok("去掉 Codeforces 后缀",
    OJ.cleanProblemTitle("A. Remove Smallest - Codeforces") === "A. Remove Smallest",
    OJ.cleanProblemTitle("A. Remove Smallest - Codeforces"));
  ok("去掉 Problem 前缀和 AtCoder 后缀",
    OJ.cleanProblemTitle("Problem - B. X - AtCoder") === "B. X");
  ok("去掉洛谷后缀", OJ.cleanProblemTitle("P1001 A+B - 洛谷") === "P1001 A+B");
  ok("去掉 LeetCode 后缀",
    OJ.cleanProblemTitle("1. 两数之和 - 力扣（LeetCode）") === "1. 两数之和",
    OJ.cleanProblemTitle("1. 两数之和 - 力扣（LeetCode）"));
  ok("去掉牛客后缀", OJ.cleanProblemTitle("A. 题目_牛客网") === "A. 题目",
    OJ.cleanProblemTitle("A. 题目_牛客网"));
  ok("去掉 AcWing 后缀", OJ.cleanProblemTitle("1. A+B - AcWing") === "1. A+B",
    OJ.cleanProblemTitle("1. A+B - AcWing"));
  ok("裁掉翻译插件的工具栏",
    OJ.cleanProblemTitle("A - Same Side 题解 ✕ MarkDown视图 ✕ 复制 ✕ 翻译") === "A - Same Side",
    OJ.cleanProblemTitle("A - Same Side 题解 ✕ MarkDown视图 ✕ 复制 ✕ 翻译"));
  ok("候选评分不让噪声标题胜出",
    OJ.pickProblemTitle(["A - Same Side 题解 MarkDown视图", "A - Same Side"]) === "A - Same Side",
    OJ.pickProblemTitle(["A - Same Side 题解 MarkDown视图", "A - Same Side"]));
  ok("忽略洛谷登录问候语",
    OJ.pickProblemTitle(["👋 Hi, qzx_luogu !", "B2004 对齐输出 - 洛谷"]) === "B2004 对齐输出",
    OJ.pickProblemTitle(["👋 Hi, qzx_luogu !", "B2004 对齐输出 - 洛谷"]));
  ok("标题最长 80 字", OJ.cleanProblemTitle(new Array(100).join("x")).length === 80);

  var t = OJ.Timer.create({
    key: "cf:1A", platform: "codeforces", pid: "1A", contestId: 1,
    index: "A", title: "A. Test", url: "https://codeforces.com/problemset/problem/1/A"
  }, 9, 1000);
  ok("create 写入初始状态", t.status === "running" && t.attempts === 1 &&
    t.startedAt === 1000 && t.accumulatedMs === 0 && t.tabId === 9 && t.manualAc === false, t);
  ok("duration 运行中实时累加", OJ.Timer.duration(t, 1500) === 500, OJ.Timer.duration(t, 1500));

  OJ.Timer.pause(t, 1500, "auto");
  ok("pause 冻结累计时间", t.status === "paused" && t.accumulatedMs === 500 &&
    t.startedAt === null && t.pausedBy === "auto", t);
  ok("暂停后 duration 不再增长", OJ.Timer.duration(t, 9000) === 500);

  OJ.Timer.resume(t, 2000);
  ok("resume 回到 running", t.status === "running" && t.startedAt === 2000 && t.pausedBy === null, t);

  var dur = OJ.Timer.finish(t, 3000, { manual: true });
  ok("finish 返回本次时长", dur === 1500, dur);
  ok("finish 写入完成字段", t.status === "ac" && t.durationMs === 1500 && t.acAt === 3000 &&
    t.manualAc === true && t.acSource === null && t.startedAt === null, t);
  ok("重复 finish 不再覆盖", OJ.Timer.finish(t, 4000, {}) === null && t.acAt === 3000);

  var acAttempts = t.attempts;
  OJ.Timer.begin(t, 5000);
  ok("从完成开始新一轮", t.status === "running" && t.attempts === acAttempts + 1 &&
    t.accumulatedMs === 0 && t.acAt === null && t.durationMs === null && t.manualAc === false, t);
  ok("新一轮 createdAt 重置", t.createdAt === 5000, t.createdAt);

  var t2 = OJ.Timer.create({ key: "atc:x", platform: "atcoder", pid: "x" }, null, 1000);
  OJ.Timer.finish(t2, 2000, { source: 42, checked: true });
  t2.lastState = "ac";
  ok("轮询完成记录提交编号", t2.status === "ac" && t2.manualAc === false &&
    t2.acSource === "42" && t2.lastCheckAt === 2000, t2);
  OJ.Timer.reset(t2, 3000);
  ok("reset 清零并暂停且增加尝试次数", t2.status === "paused" && t2.attempts === 2 &&
    t2.pausedBy === "user" && t2.accumulatedMs === 0 && t2.acAt === null &&
    t2.acSource === null && t2.lastState === null, t2);

  var canonical = OJ.Timer.create({
    key: "cf:canonical", platform: "codeforces", pid: "4A",
    title: "A. Watermelon", url: "https://codeforces.com/problemset/problem/4/A"
  }, 12, 1000);
  canonical.attempts = 3;
  OJ.Timer.reset(canonical, 5000);
  var canonicalSpecs = OJ.Timer.actionSpecs(canonical);
  ok("reset 严格等价于创建后暂停",
    canonical.status === "paused" && canonical.createdAt === 5000 && canonical.startedAt === null &&
    canonical.accumulatedMs === 0 && canonical.pausedBy === "user" && canonical.tabId === 12 &&
    canonical.attempts === 4 && canonical.acSource === null && canonical.lastState === null, canonical);
  ok("reset 后五键全部可用", canonicalSpecs.length === 5 &&
    canonicalSpecs.every(function (spec) { return spec.disabled === false; }), canonicalSpecs);

  var st = await OJ.readState();
  ok("readState 补齐四块默认值", st.timers && typeof st.timers === "object" &&
    Array.isArray(st.history) && st.settings && typeof st.settings === "object" &&
    st.ui && typeof st.ui === "object", st);
  ok("readState 合并设置默认值", st.settings.autoPauseMinutes === 5, st.settings.autoPauseMinutes);
  ok("默认设置包含新平台账号", typeof st.settings.leetcodeHandle === "string" &&
    typeof st.settings.nowcoderUid === "string" && typeof st.settings.acwingUid === "string", st.settings);
  ok("六平台元数据带账号字段", ["codeforces", "atcoder", "luogu", "leetcode", "nowcoder", "acwing"]
    .every(function (p) {
      var m = OJ.PLATFORMS[p];
      return m && m.short && m.accountKey && m.accountLabel && m.placeholder;
    }), OJ.PLATFORMS);

  var lcTimer = OJ.Timer.create({
    key: "lc:two-sum", platform: "leetcode", pid: "two-sum", nativeId: "two-sum"
  }, null, 1000);
  ok("create 写入 nativeId 和 AcWing 基线",
    lcTimer.nativeId === "two-sum" && lcTimer.acwingPassed === false && lcTimer.acwingBaselineAt === null,
    lcTimer);
  lcTimer.acwingPassed = true;
  lcTimer.acwingBaselineAt = 900;
  OJ.Timer.reset(lcTimer, 2000);
  ok("reset 清零并暂停且清除 AcWing 基线",
    lcTimer.status === "paused" && lcTimer.acwingPassed === false &&
    lcTimer.acwingBaselineAt === null, lcTimer);
  lcTimer.status = "idle";
  lcTimer.startedAt = null;
  lcTimer.pausedBy = null;
  lcTimer.acwingPassed = true;
  lcTimer.acwingBaselineAt = 2000;
  OJ.Timer.begin(lcTimer, 3000);
  ok("begin 清除 AcWing 基线", lcTimer.acwingPassed === false && lcTimer.acwingBaselineAt === null,
    lcTimer);

  section("非题目页监听目标");
  var wTimers = {
    "cf:1A": { status: "running" },
    "cf:1B": { status: "paused" },
    "cf:1C": { status: "ac" },
    "cf:1D": { status: "idle" }
  };
  var wUI = function (key, platform) {
    return { current: { key: key, platform: platform } };
  };
  ok("running 当前题可监听",
    OJ.watchTarget(wUI("cf:1A", "codeforces"), wTimers, "codeforces").key === "cf:1A");
  ok("paused 当前题不再监听",
    OJ.watchTarget(wUI("cf:1B", "codeforces"), wTimers, "codeforces") === null);
  ok("已关闭题目标签不监听",
    OJ.watchTarget({ current: { key: "cf:1A", platform: "codeforces", closedAt: 1 } },
      wTimers, "codeforces") === null);
  ok("平台不符不监听", OJ.watchTarget(wUI("cf:1A", "codeforces"), wTimers, "atcoder") === null);
  ok("完成态不监听", OJ.watchTarget(wUI("cf:1C", "codeforces"), wTimers, "codeforces") === null);
  ok("未开始不监听", OJ.watchTarget(wUI("cf:1D", "codeforces"), wTimers, "codeforces") === null);
  ok("没有当前题不监听", OJ.watchTarget({}, wTimers, "codeforces") === null);

  ok("动作图标生成 SVG", OJ.Icons.action("play").indexOf("<svg") === 0);
  ok("贴片图标生成 SVG", OJ.Icons.tile("hourglass", 24).indexOf('viewBox="0 0 16 16"') > 0);
  ok("消息常量覆盖旧入口与新写入口", OJ.Msg.HELLO === "hello" && OJ.Msg.START === "start" &&
    OJ.Msg.SETTINGS_SAVE === "settings:save" && OJ.Msg.HISTORY_CLEAR === undefined &&
    OJ.Msg.UI_SAVE_PILL === "ui:savePill" && OJ.Msg.EDIT_TIMER === "editTimer" &&
    OJ.Msg.EDIT_HISTORY === "editHistory");
  ok("Msg.send 暴露为函数", typeof OJ.Msg.send === "function");
  ok("STATE_DEFAULTS 暴露四块", !!OJ.STATE_DEFAULTS.timers && !!OJ.STATE_DEFAULTS.history &&
    !!OJ.STATE_DEFAULTS.settings && !!OJ.STATE_DEFAULTS.ui);
  ok("默认关闭全部 OJ", OJ.enabledPlatformIds(OJ.DEFAULT_SETTINGS).length === 0,
    OJ.enabledPlatformIds(OJ.DEFAULT_SETTINGS));
  var legacyOn = OJ.mergeSettings({ enabledPlatforms: {
    codeforces: true, atcoder: true, luogu: true,
    leetcode: true, nowcoder: true, acwing: true
  } });
  ok("已有用户开启的 OJ 保持开启", OJ.enabledPlatformIds(legacyOn).length === 6,
    OJ.enabledPlatformIds(legacyOn));
  var onlyLg = OJ.mergeSettings({ enabledPlatforms: {
    codeforces: false, atcoder: false, luogu: true,
    leetcode: false, nowcoder: false, acwing: false
  }, autoStartByPlatform: { luogu: true } });
  ok("关闭 OJ 后只保留启用项",
    JSON.stringify(OJ.enabledPlatformIds(onlyLg)) === JSON.stringify(["luogu"]),
    OJ.enabledPlatformIds(onlyLg));
  ok("关闭 OJ 后不自动开始", OJ.autoStartFor("codeforces", onlyLg) === false);
  ok("关闭 OJ 不影响启用平台", OJ.autoStartFor("luogu", onlyLg) === true);
  var summary = OJ.platformSummary([
    { platform: "codeforces" }, { platform: "codeforces" },
    { platform: "atcoder" }, { platform: "unknown" }
  ]);
  ok("记录统计按平台累计 AC", summary.codeforces.ac === 2 && summary.atcoder.ac === 1, summary);
  ok("记录统计只返回 AC 数量", summary.codeforces.active === undefined &&
    summary.atcoder.active === undefined, summary);
  ok("记录统计覆盖全部七个 OJ", Object.keys(summary).length === 7, Object.keys(summary));
  var active = OJ.activeTimers({
    "cf:idle": { key: "cf:idle", platform: "codeforces", status: "idle", createdAt: 3 },
    "cf:old": { key: "cf:old", platform: "codeforces", status: "paused", createdAt: 1 },
    "lc:new": { key: "lc:new", platform: "leetcode", status: "running", createdAt: 2 },
    "atc:ac": { key: "atc:ac", platform: "atcoder", status: "ac", createdAt: 4 }
  });
  ok("正在解题覆盖所有未完成状态并按开始时间倒序",
    active.map(function (t) { return t.key; }).join(",") === "cf:idle,lc:new,cf:old",
    active.map(function (t) { return t.key; }));
}

async function testCodeforcesAc() {
  section("Codeforces：官方 API 命中 OK 自动结束计时");
  setSettings({ enabledPlatforms: { codeforces: true } });
  setSettings({ autoStartByPlatform: autoAll() });
  setSettings({ cfHandle: "tourist", notify: true });
  delete routes["https://www.luogu.com.cn"];
  delete routes["https://kenkoooo.com"];

  var problem = {
    key: "cf:1900A",
    platform: "codeforces",
    pid: "1900A",
    contestId: 1900,
    index: "A",
    title: "A. Test Problem",
    url: "https://codeforces.com/problemset/problem/1900/A"
  };

  var hello = await send({ type: "hello", problem: problem });
  ok("hello 自动开计时", hello && hello.timer && hello.timer.status === "running", hello);

  routes["https://codeforces.com"] = {
    status: "OK",
    result: [
      { id: 11, verdict: "WRONG_ANSWER", creationTimeSeconds: nowSec(),
        problem: { contestId: 1900, index: "A" } },
      { id: 12, verdict: "OK", creationTimeSeconds: nowSec(),
        problem: { contestId: 1900, index: "A" } }
    ]
  };

  var poll = await send({ type: "poll", key: problem.key, force: true });
  ok("poll 返回 ac", poll && poll.state === "ac", poll);

  var st = await send({ type: "state", key: problem.key });
  ok("计时器状态变为 ac", st.timer && st.timer.status === "ac", st.timer);
  ok("durationMs 已冻结", st.timer && typeof st.timer.durationMs === "number" && st.timer.durationMs >= 0, st.timer && st.timer.durationMs);
  ok("历史记录写入 1 条", (store.history || []).length === 1, store.history && store.history.length);
  ok("历史记录 key 正确", (store.history || [])[0].key === problem.key, (store.history || [])[0]);
  ok("发送了 AC 通知", notifications.some(function (n) { return n.id === "ac:" + problem.key; }),
    notifications.map(function (n) { return n.id; }));

  var again = await send({ type: "hello", problem: problem });
  ok("AC 后再进页面不重新计时", again.timer && again.timer.status === "ac", again.timer);

  var idle = await send({ type: "poll", key: problem.key, force: true });
  ok("AC 后 poll 返回 idle", idle.state === "idle", idle);

  var removed = await send({ type: "action", key: problem.key, action: "remove" });
  ok("可以删除已 AC 的计时器", removed.ok === true && removed.timer === null, removed);

  var reopen = await send({ type: "hello", problem: problem });
  ok("已 AC 且计时器已删除时，重进不自动开始", reopen.timer === null, reopen);

  var manual = await send({ type: "start", problem: problem });
  ok("已 AC 题目仍可手动开始", manual.timer && manual.timer.status === "running", manual.timer);

  await new Promise(function (resolve) { setTimeout(resolve, 30); });
  var paused = await send({ type: "action", key: problem.key, action: "pause" });
  var frozen = paused.timer.accumulatedMs;
  ok("暂停后积累时间大于 0", frozen > 0, frozen);

  await new Promise(function (resolve) { setTimeout(resolve, 30); });
  routes["https://codeforces.com"] = {
    status: "OK",
    result: [{ id: 78, verdict: "OK", creationTimeSeconds: nowSec() + 2,
      problem: { contestId: 1900, index: "A" } }]
  };
  var pausedPoll = await send({ type: "poll", key: problem.key, force: true });
  ok("暂停状态也能检测 AC", pausedPoll && pausedPoll.state === "ac", pausedPoll);

  var pausedState = await send({ type: "state", key: problem.key });
  ok("暂停时 AC 直接记录当前计时", pausedState.timer && pausedState.timer.durationMs === frozen,
    { frozen: frozen, timer: pausedState.timer });
}

async function testAcBoundary() {
  section("AC 轮询：只认本轮计时开始之后、并且最新的一条");
  setSettings({ autoStartByPlatform: autoAll() });
  setSettings({ cfHandle: "tourist" });
  var problem = {
    key: "cf:1910A", platform: "codeforces", pid: "1910A",
    contestId: 1910, index: "A", title: "A. Boundary",
    url: "https://codeforces.com/problemset/problem/1910/A"
  };
  await send({ type: "hello", problem: problem });

  routes["https://codeforces.com"] = {
    status: "OK",
    result: [{ id: 40, verdict: "OK", creationTimeSeconds: nowSec() - 1,
      problem: { contestId: 1910, index: "A" } }]
  };
  var before = await send({ type: "poll", key: problem.key, force: true });
  ok("计时开始前 1 秒的 AC 不触发", before.state === "pending", before);

  routes["https://codeforces.com"] = {
    status: "OK",
    result: [
      { id: 42, verdict: "OK", creationTimeSeconds: nowSec() + 1,
        problem: { contestId: 1910, index: "A" } },
      { id: 43, verdict: "OK", creationTimeSeconds: nowSec() + 3,
        problem: { contestId: 1910, index: "A" } }
    ]
  };
  var latest = await send({ type: "poll", key: problem.key, force: true });
  var st = await send({ type: "state", key: problem.key });
  ok("开始之后有 AC 时触发", latest.state === "ac", latest);
  ok("选择最晚的一条 AC", st.timer && st.timer.acSource === "43", st.timer && st.timer.acSource);
}

async function testCodeforcesPending() {
  section("Codeforces：别的题目 AC 不算");
  setSettings({ autoStartByPlatform: autoAll() });
  var problem = {
    key: "cf:1901B", platform: "codeforces", pid: "1901B",
    contestId: 1901, index: "B", title: "B. Other",
    url: "https://codeforces.com/problemset/problem/1901/B"
  };
  await send({ type: "hello", problem: problem });
  routes["https://codeforces.com"] = {
    status: "OK",
    result: [{ id: 21, verdict: "OK", creationTimeSeconds: nowSec(),
      problem: { contestId: 1901, index: "C" } }]
  };
  var poll = await send({ type: "poll", key: problem.key, force: true });
  ok("不同 index 的 OK 不触发", poll.state === "pending", poll);

  routes["https://codeforces.com"] = {
    status: "OK",
    result: [{ id: 22, verdict: "OK", creationTimeSeconds: nowSec() - 3600,
      problem: { contestId: 1901, index: "B" } }]
  };
  var old = await send({ type: "poll", key: problem.key, force: true });
  ok("一小时前的旧 AC 不触发（不在本轮计时内）", old.state === "pending", old);

  delete routes["https://codeforces.com"];
  var err = await send({ type: "poll", key: problem.key, force: true });
  ok("网络失败返回 error 而不抛异常", err.ok === false && err.state === "error", err);

  var throttled = await send({ type: "poll", key: problem.key });
  ok("非 force 轮询被节流", throttled.state === "throttled", throttled);
}

async function testLuoguManualOnly() {
  section("洛谷：关闭自动检测，只允许手动标记 AC");
  setSettings({ enabledPlatforms: { luogu: true } });
  setSettings({ autoStartByPlatform: autoAll() });
  ok("洛谷标记为仅手动", OJ.PLATFORMS.luogu.autoCheck === false && OJ.supportsAutoCheck("luogu") === false);
  ok("其他平台仍自动检测", OJ.supportsAutoCheck("codeforces") === true && OJ.supportsAutoCheck("atcoder") === true);
  ok("manual 状态有说明文字", OJ.Timer.describePoll({ state: "manual", message: "洛谷仅支持手动标记 AC" }) === "洛谷仅支持手动标记 AC");

  var problem = {
    key: "lg:P1001", platform: "luogu", pid: "P1001", title: "A+B Problem",
    url: "https://www.luogu.com.cn/problem/P1001"
  };
  await send({ type: "hello", problem: problem });
  var st = await send({ type: "state", key: problem.key });
  var specs = OJ.Timer.actionSpecs(st.timer);
  var check = specs.filter(function (x) { return x.action === "check"; })[0];
  var mark = specs.filter(function (x) { return x.action === "markac"; })[0];
  ok("洛谷检测按钮禁用并说明原因", check && check.disabled && /手动标记/.test(check.title), check);
  ok("洛谷手动标记仍可用", mark && !mark.disabled, mark);

  routes["https://www.luogu.com.cn"] = {
    currentData: { records: { result: [{ id: 900, status: 12, submitTime: nowSec() }] } }
  };
  var poll = await send({ type: "poll", key: problem.key, force: true });
  ok("洛谷轮询直接返回 manual", poll.ok === true && poll.state === "manual", poll);
  var st2 = await send({ type: "state", key: problem.key });
  ok("洛谷轮询不会写入 AC", st2.timer.status === "running", st2.timer.status);

  var done = await send({ type: "action", key: problem.key, action: "markac" });
  ok("手动标记写入 AC 记录", done.ok && done.timer.status === "ac" && store.history[0].platform === "luogu",
    { status: done.timer && done.timer.status, hist: store.history[0] });
  delete routes["https://www.luogu.com.cn"];
}

async function testPlatformAdapters() {
  section("平台适配器分派");
  var ids = OJ.Polling.adapterIds;
  Object.keys(OJ.PLATFORMS).forEach(function (p) {
    ok("平台 " + p + " 有适配器或仅手动",
      ids.indexOf(p) >= 0 || !OJ.supportsAutoCheck(p));
  });
  var unknown = await OJ.Polling.checkPlatform({ platform: "nope" });
  ok("未知平台返回 unsupported", unknown.state === "unsupported", unknown);
  var luogu = await OJ.Polling.checkPlatform({ platform: "luogu" });
  ok("洛谷直接返回 manual", luogu.state === "manual", luogu);
}

function atcoderAcHtml(pid, id, sec) {
  var jst = new Date(sec * 1000 + 9 * 3600000).toISOString().replace("T", " ").slice(0, 19) + "+0900";
  return '<table><tbody><tr>' +
    '<td><a href="/contests/abc352/submissions/' + id + '">' + id + '</a></td>' +
    '<td><a href="/contests/abc352/tasks/' + pid + '">A</a></td>' +
    '<td><span class="label label-success">AC</span></td>' +
    '<td><time>' + jst + '</time></td>' +
    '</tr></tbody></table>';
}

async function testAtCoder() {
  section("AtCoder：kenkoooo 提交接口");
  setSettings({ enabledPlatforms: { atcoder: true } });
  setSettings({ autoStartByPlatform: autoAll() });
  setSettings({ atcoderHandle: "kenkoooo" });
  var problem = {
    key: "atc:abc350_c", platform: "atcoder", pid: "abc350_c",
    title: "C - Sort",
    url: "https://atcoder.jp/contests/abc350/tasks/abc350_c"
  };
  await send({ type: "hello", problem: problem });
  routes["https://kenkoooo.com"] = [
    { id: 1, problem_id: "abc350_d", result: "AC", epoch_second: nowSec() },
    { id: 2, problem_id: "abc350_c", result: "AC", epoch_second: nowSec() }
  ];
  var poll = await send({ type: "poll", key: problem.key, force: true });
  ok("problem_id 匹配且 AC 触发", poll.state === "ac", poll);

  var problem2 = { key: "atc:abc351_a", platform: "atcoder", pid: "abc351_a",
    title: "A", url: "https://atcoder.jp/contests/abc351/tasks/abc351_a" };
  await send({ type: "hello", problem: problem2 });
  routes["https://kenkoooo.com"] = [
    { id: 3, problem_id: "abc351_a", result: "WA", epoch_second: nowSec() }
  ];
  var pending = await send({ type: "poll", key: problem2.key, force: true });
  ok("WA 不触发 AC", pending.state === "pending", pending);

  setSettings({ atcoderHandle: "" });
  var onPage = { key: "atc:abc352_a", platform: "atcoder", pid: "abc352_a",
    contestId: "abc352", title: "A",
    url: "https://atcoder.jp/contests/abc352/tasks/abc352_a" };
  await send({ type: "hello", problem: onPage }, { tab: { id: 8 } });
  routes["https://kenkoooo.com"] = [];
  tabRelay = function (id, msg) {
    if (msg && msg.type === "relayFetch" && /submissions\/me/.test(msg.url)) {
      return { ok: true, status: 200, text: atcoderAcHtml("abc352_a", 81257635, nowSec()) };
    }
    return { ok: false };
  };
  var pageAc = await send({ type: "poll", key: onPage.key, force: true }, { tab: { id: 8 } });
  ok("AtCoder 我的提交页可绕过用户名配置", pageAc.state === "ac", pageAc);
  tabRelay = null;

  setSettings({ atcoderHandle: "kenkoooo" });
  var slow = { key: "atc:abc353_a", platform: "atcoder", pid: "abc353_a",
    title: "A", url: "https://atcoder.jp/contests/abc353/tasks/abc353_a" };
  await send({ type: "hello", problem: slow });
  var past = Date.now() - 120000;
  store.timers[slow.key].createdAt = past;
  store.timers[slow.key].startedAt = past;
  routes["https://kenkoooo.com"] = [
    { id: 9, problem_id: "abc353_a", result: "AC", epoch_second: Math.floor((Date.now() - 60000) / 1000) }
  ];
  var slowPoll = await send({ type: "poll", key: slow.key, force: true });
  var slowState = await send({ type: "state", key: slow.key });
  ok("AC 后计时停在提交时刻，不回退到开始计时之前",
    slowPoll.state === "ac" && slowState.timer.durationMs >= 55000 && slowState.timer.durationMs <= 65000,
    { state: slowPoll.state, dur: slowState.timer && slowState.timer.durationMs });
  setSettings({ atcoderHandle: "kenkoooo" });
}

async function testLeetcode() {
  section("LeetCode：GraphQL 公开 AC 与登录提交");
  setSettings({ enabledPlatforms: { leetcode: true } });
  setSettings({ autoStartByPlatform: autoAll() });
  setSettings({ leetcodeHandle: "alice" });
  var p = OJ.parseProblem("https://leetcode.com/problems/two-sum/");
  await send({ type: "hello", problem: p });
  routes["https://leetcode.com"] = function () {
    return { data: { recentAcSubmissionList: [
      { id: "9", titleSlug: "other", timestamp: nowSec() },
      { id: "10", titleSlug: "two-sum", statusDisplay: "Accepted", timestamp: nowSec() }
    ] } };
  };
  var poll = await send({ type: "poll", key: p.key, force: true });
  ok("用户名路径命中 recentAcSubmissionList", poll.state === "ac", poll);

  var p2 = OJ.parseProblem("https://leetcode.cn/problems/add-two-numbers/");
  await send({ type: "hello", problem: p2 });
  routes["https://leetcode.cn"] = function (url, options) {
    var query = JSON.parse(options.body).query;
    ok("中文站提交查询不再请求不存在的 titleSlug", query.indexOf("titleSlug") < 0, query);
    return { data: { submissionList: { submissions: [
      { id: "11", status: 10, timestamp: nowSec() }
    ] } } };
  };
  var cn = await send({ type: "poll", key: p2.key, force: true });
  ok("中文站走登录 submissionList", cn.state === "ac", cn);
  delete routes["https://leetcode.com"];
  delete routes["https://leetcode.cn"];
}

function nowcoderPracticeHtml(id, verdict, when) {
  return '<table class="table-hover"><tbody><tr>' +
    '<td><a href="/acm/contest/view-submission?submissionId=1">x</a></td>' +
    '<td><a href="/acm/problem/' + id + '">x</a></td>' +
    '<td>' + verdict + '</td><td>100</td><td>15</td><td>1024</td><td>100</td><td>C++</td>' +
    '<td>' + when + '</td></tr></tbody></table>';
}

async function testNowCoder() {
  section("牛客：练习提交列表与竞赛状态");
  setSettings({ enabledPlatforms: { nowcoder: true } });
  setSettings({ autoStartByPlatform: autoAll() });
  setSettings({ nowcoderUid: "123456" });
  var p = OJ.parseProblem("https://ac.nowcoder.com/acm/problem/21303");
  await send({ type: "hello", problem: p });
  var future = new Date(Date.now() + 1000).toISOString();
  routes["https://ac.nowcoder.com/acm/contest/profile"] =
    nowcoderPracticeHtml("21303", "答案正确", future);
  var poll = await send({ type: "poll", key: p.key, force: true });
  ok("练习答案正确触发 AC", poll.state === "ac", poll);

  var p2 = OJ.parseProblem("https://ac.nowcoder.com/acm/problem/21304");
  await send({ type: "hello", problem: p2 });
  routes["https://ac.nowcoder.com/acm/contest/profile"] =
    nowcoderPracticeHtml("21304", "答案错误", future);
  var pending = await send({ type: "poll", key: p2.key, force: true });
  ok("练习非 AC 保持 pending", pending.state === "pending", pending);

  setSettings({ nowcoderUid: "" });
  var c = OJ.parseProblem("https://ac.nowcoder.com/acm/contest/142560/A");
  await send({ type: "hello", problem: c });
  routes["https://ac.nowcoder.com/acm-heavy"] = {
    code: 0,
    data: { list: [
      { problemId: 323979, index: "B", statusName: "答案正确", submitTime: Date.now() + 1000 },
      { problemId: 323978, index: "A", statusName: "答案正确", submitTime: Date.now() + 1000 }
    ] }
  };
  var contest = await send({ type: "poll", key: c.key, force: true });
  ok("竞赛按题号匹配 AC 且不强制 UID", contest.state === "ac", contest);

  var c2 = OJ.parseProblem("https://ac.nowcoder.com/acm/contest/142561/B");
  await send({ type: "hello", problem: c2 });
  routes["https://ac.nowcoder.com/acm-heavy"] = { code: 1, msg: "failed" };
  var failed = await send({ type: "poll", key: c2.key, force: true });
  ok("竞赛接口未登录时给出可读错误",
    failed.ok === false && /登录/.test(failed.error || ""), failed);
  delete routes["https://ac.nowcoder.com/acm/contest/profile"];
  delete routes["https://ac.nowcoder.com/acm-heavy"];
}

function acwingSearchHtml(id, verdict) {
  return '<table><tbody><tr><td>' +
    '<a href="/problem/content/' + id + '/">题目</a></td><td>' + verdict +
    '</td></tr></tbody></table>';
}

async function testAcWing() {
  section("AcWing：已通过状态必须建立基线");
  setSettings({ enabledPlatforms: { acwing: true } });
  setSettings({ autoStartByPlatform: autoAll() });
  setSettings({ acwingUid: "93106" });
  var p = OJ.parseProblem("https://www.acwing.com/problem/content/1/");
  p.title = "A + B";
  await send({ type: "hello", problem: p });
  routes["https://www.acwing.com/problem/search"] = acwingSearchHtml("1", "尝试过");
  var first = await send({ type: "poll", key: p.key, force: true });
  var baseline = store.timers[p.key];
  ok("首次检测只建立基线", first.state === "pending" && baseline.acwingBaselineAt > 0 &&
    baseline.acwingPassed === false, baseline);

  routes["https://www.acwing.com/problem/search"] = acwingSearchHtml("1", "已通过这道题目");
  var second = await send({ type: "poll", key: p.key, force: true });
  ok("基线之后 false -> true 触发 AC", second.state === "ac", second);

  var p2 = OJ.parseProblem("https://www.acwing.com/problem/content/2/");
  p2.title = "C + D";
  await send({ type: "hello", problem: p2 });
  routes["https://www.acwing.com/problem/search"] = acwingSearchHtml("2", "已通过这道题目");
  var passedAtStart = await send({ type: "poll", key: p2.key, force: true });
  var again = await send({ type: "poll", key: p2.key, force: true });
  ok("开始时已通过的题目不会误判",
    passedAtStart.state === "pending" && again.state === "pending", [passedAtStart, again]);
  section("AcWing：登录态改由标签页同源代取");
  var p3 = OJ.parseProblem("https://www.acwing.com/problem/content/3/");
  p3.title = "E + F";
  await send({ type: "hello", problem: p3 }, { tab: { id: 77, active: true } });
  var relayText = acwingSearchHtml("3", "尝试过");
  var relayed = [];
  tabRelay = function (id, msg) {
    relayed.push(msg.url);
    return { ok: true, status: 200, text: relayText };
  };
  var relayFirst = await send({ type: "poll", key: p3.key, force: true });
  ok("代取请求走题目搜索页", relayed.length > 0 && /\/problem\/search\/1\//.test(relayed[0]), relayed);
  ok("代取结果建立基线", relayFirst.state === "pending" && store.timers[p3.key].acwingPassed === false,
    relayFirst);

  relayText = acwingSearchHtml("3", "已通过这道题目");
  var relaySecond = await send({ type: "poll", key: p3.key, force: true });
  ok("代取结果 false -> true 触发 AC", relaySecond.state === "ac", relaySecond);
  tabRelay = null;

  section("AcWing：页面 DOM 显示 Accepted 时直接收尾");
  ok("Accepted 文案判定为 AC", OJ.acwingJudgeStatus(" Accepted ").state === "ac");
  ok("非 Accepted 文案不判定", OJ.acwingJudgeStatus("Wrong Answer").state === "pending");
  var p4 = OJ.parseProblem("https://www.acwing.com/problem/content/4/");
  p4.title = "G + H";
  await send({ type: "hello", problem: p4 });
  var domAc = await send({ type: "acFound", key: p4.key });
  var domTimer = store.timers[p4.key];
  ok("DOM Accepted 结束计时且不算手动标记",
    domAc.state === "ac" && domTimer.status === "ac" && domTimer.manualAc === false &&
      domTimer.acSource === "acwing-dom",
    [domAc, domTimer]);

  delete routes["https://www.acwing.com/problem/search"];
}

async function testOrderAndVersion() {
  section("平台排序与测试版标识");
  var canonical = ["codeforces", "atcoder", "luogu", "leetcode", "nowcoder", "acwing", "vjudge"];
  var fresh = OJ.mergeSettings();
  ok("默认平台顺序", OJ.platformOrder(fresh).join(",") === canonical.join(","),
    OJ.platformOrder(fresh));
  ok("旧设置补齐平台顺序", OJ.platformOrder({}).join(",") === canonical.join(","),
    OJ.platformOrder({}));

  var cleaned = OJ.normalizePlatformOrder(["acwing", "nope", "acwing", "codeforces", 7]);
  ok("排序去未知和重复并补齐",
    cleaned.join(",") === "acwing,codeforces,atcoder,luogu,leetcode,nowcoder,vjudge", cleaned);
  var partial = OJ.mergeSettings({ platformOrder: ["acwing", "codeforces"] });
  ok("mergeSettings 补全部分顺序", partial.platformOrder.length === 7 &&
    partial.platformOrder[0] === "acwing" && partial.platformOrder[1] === "codeforces",
    partial.platformOrder);

  var offOrder = {
    platformOrder: ["acwing", "codeforces"],
    enabledPlatforms: {
      codeforces: true, atcoder: true, luogu: true,
      leetcode: true, nowcoder: true, acwing: false, vjudge: false
    }
  };
  ok("排序函数不按开关过滤", OJ.platformOrder(offOrder)[0] === "acwing", OJ.platformOrder(offOrder));
  ok("启用列表按排序输出", OJ.enabledPlatformIds(offOrder).join(",") ===
    "codeforces,atcoder,luogu,leetcode,nowcoder", OJ.enabledPlatformIds(offOrder));

  var stable = OJ.versionInfo({ version: "1.2.0", version_name: "1.2.0" });
  ok("正式版不带测试标签", stable.isTest === false && stable.text === "v1.2.0", stable);
  var rc = OJ.versionInfo({ version: "1.2.0", version_name: "1.2.0-rc.3" });
  ok("RC 显示完整版本号", rc.isTest === true && rc.text === "v1.2.0-rc.3", rc);
  var beta = OJ.versionInfo({ version: "1.3.0", version_name: "1.3.0-beta" });
  ok("beta 显示完整版本号", beta.isTest === true && beta.text === "v1.3.0-beta", beta);
  var fallback = OJ.versionInfo({ version: "1.2.0" });
  ok("没有 version_name 时回退版本号", fallback.isTest === false && fallback.text === "v1.2.0",
    fallback);
  var stableName = OJ.versionInfo({ version: "1.2.0", version_name: "release-1.2.0" });
  ok("release 前缀不误判测试版", stableName.isTest === false, stableName);

  section("检查更新：版本比较与文案");
  ok("v 前缀与缺段视为 0", OJ.compareVersions("v1.5", "1.5.0") === 0);
  ok("补丁升级", OJ.compareVersions("1.5.0", "v1.5.1") === -1);
  ok("次要升级", OJ.compareVersions("1.5.9", "v1.6.0") === -1);
  ok("主要升级", OJ.compareVersions("1.9.9", "v2.0.0") === -1);
  ok("四段比较", OJ.compareVersions("1.5.0.2", "1.5.0.1") === 1);
  ok("非法版本", OJ.compareVersions("abc", "1.5.0") === null);
  var updNew = OJ.updateCheckStatus("1.4.1", "1.4.1", "v1.5.0", "2026-12-06T10:00:00Z");
  ok("最新正式版更新", updNew.kind === "newer" && updNew.newer === true, updNew);
  ok("日期", updNew.text.indexOf("2026-12-06") >= 0, updNew.text);
  var updSame = OJ.updateCheckStatus("1.5.0", "1.5.0", "v1.5.0", "");
  ok("已是最新", updSame.text === "已是最新（v1.5.0）" && updSame.newer === false, updSame);
  var updRc = OJ.updateCheckStatus("1.5.0", "1.5.0-rc.1", "v1.5.0", "");
  ok("RC 遇上正式版", updRc.kind === "test-equal" && updRc.newer === true, updRc);
  var updAhead = OJ.updateCheckStatus("1.6.0", "1.6.0-rc.1", "v1.5.0", "");
  ok("RC 领先正式版", updAhead.kind === "ahead" && updAhead.newer === false, updAhead);
  var updBad = OJ.updateCheckStatus("1.5.0", "1.5.0", "latest", "");
  ok("非法 tag", updBad.kind === "invalid", updBad);
}

async function testActions() {
  section("手动操作：暂停 / 继续 / 重置 / 标记 AC");
  setSettings({ enabledPlatforms: { luogu: true } });
  setSettings({ autoStartByPlatform: autoAll() });
  var problem = { key: "lg:B2005", platform: "luogu", pid: "B2005",
    title: "C", url: "https://www.luogu.com.cn/problem/B2005" };
  await send({ type: "hello", problem: problem });

  var paused = await send({ type: "action", key: problem.key, action: "pause" });
  ok("暂停后状态 paused", paused.timer.status === "paused" && paused.timer.pausedBy === "user", paused.timer);
  ok("暂停累积时间已冻结", typeof paused.timer.accumulatedMs === "number", paused.timer.accumulatedMs);

  var resumed = await send({ type: "action", key: problem.key, action: "resume" });
  ok("继续后状态 running", resumed.timer.status === "running" && resumed.timer.startedAt > 0, resumed.timer);

  var resetRunning = await send({ type: "action", key: problem.key, action: "reset" });
  ok("运行中重置清零并暂停",
    resetRunning.ok === true && resetRunning.timer.status === "paused" &&
    resetRunning.timer.accumulatedMs === 0 && resetRunning.timer.startedAt === null &&
    resetRunning.timer.pausedBy === "user", resetRunning.timer);

  var resumedAfterReset = await send({ type: "action", key: problem.key, action: "resume" });
  ok("重置后可以继续计时",
    resumedAfterReset.timer && resumedAfterReset.timer.status === "running", resumedAfterReset.timer);

  var before = store.history.length;
  var marked = await send({ type: "action", key: problem.key, action: "markac" });
  ok("手动标记 AC", marked.timer.status === "ac" && marked.timer.manualAc === true, marked.timer);
  ok("手动标记写入历史", store.history.length === before + 1, store.history.length);

  var historyBeforeRedo = store.history.length;
  var redone = await send({ type: "action", key: problem.key, action: "redo" });
  ok("完成态重做删除计时器并回到未创建",
    redone.ok === true && redone.timer === null && !(store.timers || {})[problem.key], redone);
  ok("重做保留最近 AC 记录", store.history.length === historyBeforeRedo, store.history.length);

  var histEntry = store.history[store.history.length - 1];
  var deleted = await send({ type: "removeHistory", key: histEntry.key, acAt: histEntry.acAt });
  ok("删除单条历史", deleted.ok === true && store.history.length === before,
    { deleted: deleted, len: store.history.length });

  var deletedAgain = await send({ type: "removeHistory", key: histEntry.key, acAt: histEntry.acAt });
  ok("重复删除返回错误", deletedAgain.ok === false, deletedAgain);

  var startedAfterRedo = await send({ type: "start", problem: problem });
  ok("重做后点开始创建新计时",
    startedAfterRedo.timer && startedAfterRedo.timer.status === "running" &&
    startedAfterRedo.timer.accumulatedMs === 0, startedAfterRedo.timer);

  var pausedAfterRedo = await send({ type: "action", key: problem.key, action: "pause" });
  ok("重做后的新计时可以暂停",
    pausedAfterRedo.timer && pausedAfterRedo.timer.status === "paused", pausedAfterRedo.timer);

  var invalidRedo = await send({ type: "action", key: problem.key, action: "redo" });
  ok("非完成态不能重做", invalidRedo.ok === false, invalidRedo);

  store.ui = store.ui || {};
  store.ui.current = {
    key: problem.key, platform: problem.platform, pid: problem.pid,
    title: "保留题目", url: problem.url, tabId: 1
  };

  var removed = await send({ type: "action", key: problem.key, action: "remove" });
  ok("移除计时器", removed.ok === true && removed.timer === null, removed);
  ok("清空计时后保留当前题目",
    store.ui && store.ui.current && store.ui.current.key === problem.key &&
    store.ui.current.title === "保留题目" && !(store.timers || {})[problem.key],
    store.ui && store.ui.current);

  var missing = await send({ type: "action", key: "nope:1", action: "pause" });
  ok("不存在的 key 返回错误", missing.ok === false, missing);
}

async function testDefaultAutoStartOff() {
  section("默认设置：新安装进入题目不自动开计时，需手动开始");
  ok("默认显示悬浮胶囊", OJ.DEFAULT_SETTINGS.showPill === true);
  ok("旧设置补上显示胶囊", OJ.mergeSettings({}).showPill === true);
  ok("显式关闭显示胶囊", OJ.mergeSettings({ showPill: false }).showPill === false);
  ok("设置备份保留显示胶囊", OJ.sanitizeSettings({ showPill: false }).showPill === false);
  ok("默认关闭自动同步", OJ.DEFAULT_SETTINGS.autoSyncMinutes === 0, OJ.DEFAULT_SETTINGS.autoSyncMinutes);
  ok("默认没有安排下次同步", OJ.SYNC_DEFAULTS.nextSyncAt === 0, OJ.SYNC_DEFAULTS.nextSyncAt);
  ok("自动同步间隔 15 保留", OJ.sanitizeSettings({ autoSyncMinutes: 15 }).autoSyncMinutes === 15);
  ok("自动同步间隔非法值回落 0", OJ.sanitizeSettings({ autoSyncMinutes: 7 }).autoSyncMinutes === 0);
  ok("自动同步间隔负数回落 0", OJ.sanitizeSettings({ autoSyncMinutes: -5 }).autoSyncMinutes === 0);
  ok("自动同步间隔字符串 30 归一化", OJ.sanitizeSettings({ autoSyncMinutes: "30" }).autoSyncMinutes === 30);
  ok("旧设置缺少自动同步字段时为 0", OJ.mergeSettings({}).autoSyncMinutes === 0);
  ok("旧同步配置缺少下次时间为 0", OJ.mergeSyncConfig({}).nextSyncAt === 0);
  ok("同步配置保留合法下次时间并取整", OJ.mergeSyncConfig({ nextSyncAt: 1234.9 }).nextSyncAt === 1234);
  store.settings = {};
  store.timers = {}; store.history = []; store.ui = {};
  var problem = { key: "cf:1901A", platform: "codeforces", pid: "1901A", contestId: 1901, index: "A",
    title: "A. Default Off", url: "https://codeforces.com/problemset/problem/1901/A" };
  var hello = await send({ type: "hello", problem: problem });
  ok("默认进入题目不创建计时器", hello && hello.timer === null, hello);
  var started = await send({ type: "start", problem: problem });
  ok("手动开始后计时器运行",
    started && started.timer && started.timer.status === "running", started && started.timer);
  ok("默认设置全部平台都关闭自动计时",
    ["codeforces", "atcoder", "luogu", "leetcode", "nowcoder", "acwing", "vjudge"].every(function (p) {
      return OJ.DEFAULT_SETTINGS.autoStartByPlatform[p] === false;
    }), OJ.DEFAULT_SETTINGS.autoStartByPlatform);
  setSettings({ autoStartByPlatform: autoAll() });
}

async function testAutoStartOff() {
  section("关闭单个 OJ 的自动计时后不新建计时器");
  setSettings({ autoStartByPlatform: { codeforces: false, atcoder: true, luogu: true } });
  var problem = { key: "cf:9999Z", platform: "codeforces", pid: "9999Z",
    contestId: 9999, index: "Z", title: "Z", url: "https://codeforces.com/problemset/problem/9999/Z" };
  var hello = await send({ type: "hello", problem: problem });
  ok("Codeforces 关闭自动计时后不创建计时器", hello.timer === null, hello);
  ok("storage 中没有该计时器", !(store.timers || {})[problem.key], Object.keys(store.timers || {}));

  setSettings({ enabledPlatforms: {
    codeforces: false, atcoder: true, luogu: true,
    leetcode: true, nowcoder: true, acwing: true
  } });
  var hidden = { key: "cf:9999Y", platform: "codeforces", pid: "9999Y",
    contestId: 9999, index: "Y", title: "Y", url: "https://codeforces.com/problemset/problem/9999/Y" };
  var hiddenHello = await send({ type: "hello", problem: hidden });
  ok("关闭 OJ 入口后不自动计时", hiddenHello.timer === null, hiddenHello);
  setSettings({ enabledPlatforms: {
    codeforces: true, atcoder: true, luogu: true,
    leetcode: true, nowcoder: true, acwing: true
  } });
}

async function testDiagnosticsSnapshot() {
  section("诊断快照：脱敏、统计与错误");
  var now = 5000;
  var diag = OJ.diagnosticsSnapshot({
    settings: {
      cfHandle: "secret-handle",
      atcoderHandle: "",
      autoStartByPlatform: { codeforces: true, luogu: true },
      enabledPlatforms: { codeforces: true, luogu: true, atcoder: false },
      showPill: false,
      autoPauseMinutes: 5,
      pollSeconds: 10,
      autoSyncMinutes: 30
    },
    timers: {
      "cf:secret": {
        platform: "codeforces", status: "running", title: "Secret Title",
        url: "https://example.com/secret", pid: "secret", startedAt: 1000,
        accumulatedMs: 2000, lastError: "network https://secret.example/x"
      }
    },
    history: [
      { platform: "codeforces", title: "Secret History", url: "https://example.com/h" },
      { platform: "luogu", title: "Luogu Secret", url: "https://example.com/l" }
    ],
    sync: {
      gistId: "gist-secret",
      gistUrl: "https://gist.github.com/gist-secret",
      lastSyncAt: 4000,
      lastError: "sync failed at https://gist.github.com/gist-secret"
    },
    hasToken: true,
    manifest: { version: "1.6.1", version_name: "1.6.1" },
    browser: { name: "Chrome", version: "131.0", userAgent: "test-agent" },
    now: now
  });
  var text = JSON.stringify(diag);
  ok("诊断快照已导出", typeof OJ.diagnosticsSnapshot === "function", typeof OJ.diagnosticsSnapshot);
  ok("诊断包含自动同步间隔", diag.settings.autoSyncMinutes === 30, diag.settings.autoSyncMinutes);
  ok("诊断不包含下次同步时间", text.indexOf("nextSyncAt") < 0, text);
  ok("诊断包含扩展与浏览器", diag.extension.version === "1.6.1" &&
    diag.browser.name === "Chrome" && diag.browser.userAgent === "test-agent", diag);
  ok("诊断显示胶囊关闭", diag.settings.showPill === false, diag.settings);
  ok("诊断只标记账号是否配置", diag.settings.accountConfigured.codeforces === true &&
    !Object.prototype.hasOwnProperty.call(diag.settings, "cfHandle"), diag.settings);
  ok("诊断统计各平台 AC", diag.counts.acByPlatform.codeforces === 1 &&
    diag.counts.acByPlatform.luogu === 1 && diag.counts.acByPlatform.atcoder === 0, diag.counts);
  ok("诊断统计计时状态", diag.counts.statusCounts.running === 1 &&
    diag.counts.timers === 1, diag.counts);
  ok("诊断计时器不含题目", diag.timers.length === 1 &&
    diag.timers[0].platform === "codeforces" && diag.timers[0].status === "running" &&
    !Object.prototype.hasOwnProperty.call(diag.timers[0], "title") &&
    !Object.prototype.hasOwnProperty.call(diag.timers[0], "key"), diag.timers);
  ok("诊断包含同步错误", diag.errors.some(function (e) { return e.source === "sync"; }), diag.errors);
  ok("诊断错误隐藏链接", text.indexOf("https://") < 0 && text.indexOf("gist-secret") < 0, text);
  ok("诊断不含账号与题目", text.indexOf("secret-handle") < 0 &&
    text.indexOf("Secret Title") < 0 && text.indexOf("Secret History") < 0 &&
    text.indexOf("secret.example") < 0, text);
  ok("诊断不含 Gist 字段", !Object.prototype.hasOwnProperty.call(diag.sync, "gistId") &&
    !Object.prototype.hasOwnProperty.call(diag.sync, "gistUrl"), diag.sync);
  var repoDiag = OJ.diagnosticsSnapshot({
    sync: { provider: "repo", repo: "ocf/oj-timer-data", lastSyncAt: 4000 },
    hasToken: true,
    manifest: { version: "1.15.2", version_name: "1.15.2" },
    browser: { name: "Chrome", version: "131.0", userAgent: "test-agent" },
    now: now
  });
  ok("诊断按当前存储方式判断已连接", diag.sync.connected === true && repoDiag.sync.connected === true,
    { gist: diag.sync, repo: repoDiag.sync });
  ok("诊断不含仓库地址", JSON.stringify(repoDiag).indexOf("ocf/oj-timer-data") < 0 &&
    !Object.prototype.hasOwnProperty.call(repoDiag.sync, "repo"), repoDiag.sync);
}

async function testCurrentAndTabClose() {
  section("当前题目与单 OJ 自动计时");
  setSettings({
    enabledPlatforms: { codeforces: true, luogu: true, atcoder: false },
    autoStartByPlatform: { codeforces: true, atcoder: false, luogu: true }
  });
  var cf = { key: "cf:1902A", platform: "codeforces", pid: "1902A",
    contestId: 1902, index: "A", title: "A. Current",
    url: "https://codeforces.com/problemset/problem/1902/A" };
  var opened = await send({ type: "hello", problem: cf }, { tab: { id: 31 } });
  ok("打开题目页写入当前题目", store.ui && store.ui.current && store.ui.current.key === cf.key,
    store.ui.current);
  ok("当前题目的 tabId 正确", store.ui.current && store.ui.current.tabId === 31,
    store.ui.current);
  ok("开启自动计时的 OJ 会开计时", opened.timer && opened.timer.status === "running", opened.timer);
  ok("计时器记录 tabId", opened.timer && opened.timer.tabId === 31, opened.timer);

  await send({ type: "action", key: cf.key, action: "pause" });
  var restarted = await send({ type: "start", problem: cf });
  ok("弹窗开始保留当前页 tabId",
    restarted.timer && restarted.timer.tabId === 31 && store.ui.current &&
    store.ui.current.tabId === 31, restarted.timer);

  var atc = { key: "atc:abc352_a", platform: "atcoder", pid: "abc352_a",
    title: "A", url: "https://atcoder.jp/contests/abc352/tasks/abc352_a" };
  var off = await send({ type: "hello", problem: atc }, { tab: { id: 32 } });
  ok("单个 OJ 关自动计时后不开计时", off.timer === null, off);
  ok("关自动计时的 OJ 仍记录当前题目",
    store.ui.current && store.ui.current.key === atc.key && store.ui.current.tabId === 32,
    store.ui.current);
  ok("mergeSettings 未涉及的平台沿用默认关闭",
    OJ.autoStartFor("luogu", ctx.OJ.mergeSettings({ autoStartByPlatform: { atcoder: false } })) === false);
  ok("mergeSettings 保留显式打开的平台",
    OJ.autoStartFor("luogu", ctx.OJ.mergeSettings({
      enabledPlatforms: { luogu: true },
      autoStartByPlatform: { luogu: true }
    })) === true);

  tabRemovedListener(31);
  await new Promise(function (resolve) { setTimeout(resolve, 30); });
  var closedTimer = (store.timers || {})[cf.key];
  ok("关闭题目页暂停该页计时器", closedTimer && closedTimer.status === "paused", closedTimer);
  ok("关闭导致的暂停标记 pausedBy=tab", closedTimer && closedTimer.pausedBy === "tab", closedTimer);

  tabRemovedListener(32);
  await new Promise(function (resolve) { setTimeout(resolve, 30); });
  ok("关闭当前题目页写入 closedAt",
    store.ui.current && store.ui.current.key === atc.key && typeof store.ui.current.closedAt === "number",
    store.ui.current);
}

async function testActiveTabSync() {
  section("当前题目跟随浏览器激活标签页");
  setSettings({ autoStartByPlatform: { codeforces: true, atcoder: true, luogu: true } });
  var cfTab = {
    id: 41, active: true,
    url: "https://codeforces.com/problemset/problem/1903/A",
    title: "A. Sync - Codeforces"
  };
  activeTab = cfTab;
  await send({ type: "syncActive" });
  ok("syncActive 写入当前题目", store.ui.current && store.ui.current.key === "cf:1903A",
    store.ui.current);
  ok("同步时清理题目后缀", store.ui.current && store.ui.current.title === "A. Sync",
    store.ui.current && store.ui.current.title);

  store.ui.current.title = "A. Sync Full";
  activeTab = Object.assign({}, cfTab, { title: "A" });
  await send({ type: "syncActive" });
  ok("tab 标题只有序号时保留完整题目名", store.ui.current && store.ui.current.title === "A. Sync Full",
    store.ui.current && store.ui.current.title);

  activeTab = { id: 42, active: true, url: "https://example.com/", title: "Example" };
  await send({ type: "syncActive" });
  ok("切到非 OJ 页保留当前题目", store.ui.current && store.ui.current.key === "cf:1903A",
    store.ui.current);

  activeTab = { id: 43, active: true, url: "https://codeforces.com/", title: "Codeforces" };
  await send({ type: "syncActive" });
  ok("切到 OJ 非题目页保留当前题目", store.ui.current && store.ui.current.key === "cf:1903A",
    store.ui.current);

  activeTab = { id: 44, active: true,
    url: "https://atcoder.jp/contests/abc352/tasks/abc352_a", title: "A - AtCoder" };
  await send({ type: "syncActive" });
  ok("切到另一个题目页替换当前题目",
    store.ui.current && store.ui.current.key === "atc:abc352_a", store.ui.current);

  activeTab = cfTab;
  tabActivatedListener({ tabId: 41 });
  await new Promise(function (resolve) { setTimeout(resolve, 30); });
  ok("激活页面事件同步当前题目", store.ui.current && store.ui.current.key === "cf:1903A",
    store.ui.current);

  activeTab = Object.assign({}, cfTab, { title: "A. Renamed - Codeforces" });
  tabUpdatedListener(41, { title: activeTab.title }, activeTab);
  await new Promise(function (resolve) { setTimeout(resolve, 30); });
  ok("标题变化后更新当前题目名称", store.ui.current && store.ui.current.title === "A. Renamed",
    store.ui.current && store.ui.current.title);
}



async function testWriteChannels() {
  section("写入口：设置、胶囊位置");
  store.settings = deepCopy({ cfHandle: "old", autoStartByPlatform: { codeforces: true, atcoder: false, luogu: true } });
  store.timers = { "cf:1A": { key: "cf:1A", status: "running" } };
  store.history = [{ key: "cf:1A", acAt: 1 }, { key: "cf:1B", acAt: 2 }];
  store.ui = { current: { key: "cf:1A" }, pos: { left: 1, top: 2 } };

  var sr = await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { cfHandle: "alice", notify: false } });
  ok("settings:save 返回新设置", sr.ok === true && sr.settings.cfHandle === "alice", sr);
  ok("settings:save 保留未提交设置", sr.settings.autoStartByPlatform.atcoder === false, sr.settings.autoStartByPlatform);
  ok("settings:save 已持久化", store.settings.cfHandle === "alice" && store.settings.notify === false, store.settings);
  ok("settings:save 不动计时器", !!store.timers["cf:1A"], store.timers);

  var er = await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { enabledPlatforms: { codeforces: false } } });
  ok("settings:save 持久化 OJ 开关", er.ok && er.settings.enabledPlatforms.codeforces === false,
    er.settings && er.settings.enabledPlatforms);
  ok("settings:save 未提交的 OJ 保持默认关闭", er.settings.enabledPlatforms.atcoder === false,
    er.settings && er.settings.enabledPlatforms);
  var erAll = await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { enabledPlatforms: {
    codeforces: false, atcoder: false, luogu: false,
    leetcode: false, nowcoder: false, acwing: false
  } } });
  ok("settings:save 可关闭全部 OJ", OJ.enabledPlatformIds(erAll.settings).length === 0,
    erAll.settings && erAll.settings.enabledPlatforms);
  var erOn = await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { enabledPlatforms: {
    codeforces: true, atcoder: true, luogu: true,
    leetcode: true, nowcoder: true, acwing: true, vjudge: true
  } } });
  ok("settings:save 可重新开启全部 OJ", OJ.enabledPlatformIds(erOn.settings).length === 7,
    erOn.settings && erOn.settings.enabledPlatforms);

  var or = await send({ type: OJ.Msg.SETTINGS_SAVE, settings: {
    platformOrder: ["acwing", "codeforces", "acwing", "nope"]
  } });
  ok("settings:save 规范化平台顺序", or.ok === true && or.settings.platformOrder.join(",") ===
    "acwing,codeforces,atcoder,luogu,leetcode,nowcoder,vjudge", or.settings && or.settings.platformOrder);
  ok("settings:save 持久化平台顺序", store.settings.platformOrder[0] === "acwing" &&
    store.settings.platformOrder[1] === "codeforces", store.settings.platformOrder);
  ok("settings:save 不丢失其余平台", store.settings.platformOrder.length === 7,
    store.settings.platformOrder);

  var ur = await send({ type: OJ.Msg.UI_SAVE_PILL, pos: { left: 12.5, top: -3 } });
  ok("ui:savePill 保存位置", ur.ok === true && store.ui.pos.left === 12.5 && store.ui.pos.top === -3, ur);
  ok("ui:savePill 保留当前题目", store.ui.current && store.ui.current.key === "cf:1A", store.ui);

  var bad = await send({ type: OJ.Msg.UI_SAVE_PILL, pos: null });
  ok("ui:savePill 拒绝空位置", bad.ok === false, bad);
}

async function testTimeEditing() {
  section("编辑用时：当前计时与历史记录");

  var t = OJ.Timer.create({
    key: "cf:edit", platform: "codeforces", pid: "1900A", title: "A. Edit"
  }, null, 1000);
  OJ.Timer.setElapsed(t, 65000, 5000);
  ok("编辑运行中计时重置累计值和起点",
    t.accumulatedMs === 65000 && t.startedAt === 5000 && t.updatedAt === 5000, t);
  ok("编辑后继续走时", OJ.elapsedMs(t, 7000) === 67000, OJ.elapsedMs(t, 7000));

  OJ.Timer.pause(t, 8000, "user");
  OJ.Timer.setElapsed(t, 120000, 9000);
  ok("编辑暂停计时只改累计值",
    t.accumulatedMs === 120000 && t.startedAt === null && OJ.elapsedMs(t, 99999) === 120000, t);
  OJ.Timer.setElapsed(t, -1, 10000);
  ok("非法负数不修改计时", t.accumulatedMs === 120000, t);

  var ac = OJ.Timer.create({ key: "cf:done", platform: "codeforces", pid: "1900B" }, null, 1000);
  OJ.Timer.finish(ac, 5000, { manual: true });
  var acBefore = ac.accumulatedMs;
  OJ.Timer.setElapsed(ac, 1000, 6000);
  ok("完成态不可编辑用时", ac.accumulatedMs === acBefore, ac);

  var now = Date.now();
  store.timers = {
    "cf:edit": {
      key: "cf:edit", platform: "codeforces", pid: "1900A", title: "A. Edit",
      url: "https://codeforces.com/problemset/problem/1900/A", status: "running",
      startedAt: now - 5000, accumulatedMs: 0, createdAt: now - 60000,
      updatedAt: now - 5000, acAt: null, durationMs: null, pausedBy: null,
      attempts: 1, manualAc: false, tabId: null, lastSeenAt: now - 5000,
      lastCheckAt: 0, lastError: null
    },
    "cf:done": {
      key: "cf:done", platform: "codeforces", pid: "1900B", title: "B. Done",
      url: "https://codeforces.com/problemset/problem/1900/B", status: "ac",
      startedAt: null, accumulatedMs: 5000, createdAt: now - 70000,
      updatedAt: now - 1000, acAt: now - 1000, durationMs: 5000, pausedBy: null,
      attempts: 1, manualAc: true, tabId: null, lastSeenAt: now - 1000,
      lastCheckAt: 0, lastError: null
    }
  };
  store.history = [{
    key: "cf:edit", platform: "codeforces", pid: "1900A", title: "A. Edit",
    url: "https://codeforces.com/problemset/problem/1900/A",
    durationMs: 1000, acAt: 12345, manual: false
  }];
  store.settings = OJ.mergeSettings();
  store.ui = { current: { key: "cf:edit", platform: "codeforces", pid: "1900A" } };

  var er = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:edit", elapsedMs: 65000 });
  ok("editTimer 返回更新后的计时", er.ok === true && er.timer.accumulatedMs === 65000 &&
    er.timer.startedAt > 0, er);
  ok("editTimer 已持久化", store.timers["cf:edit"].accumulatedMs === 65000,
    store.timers["cf:edit"]);
  ok("editTimer 保留当前题目", store.ui.current && store.ui.current.key === "cf:edit", store.ui.current);

  var neg = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:edit", elapsedMs: -1 });
  ok("editTimer 拒绝负数", neg.ok === false, neg);
  var huge = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:edit", elapsedMs: OJ.MAX_DURATION_MS + 1 });
  ok("editTimer 拒绝超限", huge.ok === false, huge);
  var done = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:done", elapsedMs: 1000 });
  ok("editTimer 拒绝完成态", done.ok === false, done);
  var missing = await send({ type: OJ.Msg.EDIT_TIMER, key: "nope:1", elapsedMs: 1000 });
  ok("editTimer 缺少计时器时报错", missing.ok === false, missing);

  var hr = await send({ type: OJ.Msg.EDIT_HISTORY, key: "cf:edit", acAt: 12345, durationMs: 754000 });
  ok("editHistory 返回更新后的记录", hr.ok === true && hr.record.durationMs === 754000, hr);
  ok("editHistory 已持久化", store.history[0].durationMs === 754000, store.history[0]);
  var hbad = await send({ type: OJ.Msg.EDIT_HISTORY, key: "cf:edit", acAt: 12345, durationMs: -1 });
  ok("editHistory 拒绝负数", hbad.ok === false, hbad);
  var hmiss = await send({ type: OJ.Msg.EDIT_HISTORY, key: "cf:edit", acAt: 999, durationMs: 1000 });
  ok("editHistory 找不到记录时报错", hmiss.ok === false, hmiss);
}

async function testProblemInfoEditing() {
  section("编辑题目信息：展示覆盖与同步改绑");
  var now = Date.now();
  store.settings = OJ.mergeSettings();
  store.timers = {
    "cf:700A": {
      key: "cf:700A", platform: "codeforces", pid: "700A", title: "A. Original",
      url: "https://codeforces.com/problemset/problem/700/A", status: "running",
      startedAt: now - 4000, accumulatedMs: 1000, createdAt: now - 60000,
      updatedAt: now - 4000, acAt: null, durationMs: null, pausedBy: null,
      attempts: 1, manualAc: false, tabId: null, lastSeenAt: now - 4000,
      lastCheckAt: 0, lastError: null
    },
    "cf:700B": {
      key: "cf:700B", platform: "codeforces", pid: "700B", title: "B. Original",
      url: "https://codeforces.com/problemset/problem/700/B", status: "ac",
      startedAt: null, accumulatedMs: 2000, createdAt: now - 70000,
      updatedAt: now - 1000, acAt: now - 1000, durationMs: 2000, pausedBy: null,
      attempts: 1, manualAc: true, tabId: null, lastSeenAt: now - 1000,
      lastCheckAt: 0, lastError: null
    }
  };
  store.history = [{
    key: "cf:700A", platform: "codeforces", pid: "700A", title: "A. Original",
    url: "https://codeforces.com/problemset/problem/700/A",
    durationMs: 1000, acAt: 111, manual: false
  }];
  store.ui = { current: { key: "cf:700A", platform: "codeforces", pid: "700A", title: "A. Original" } };
  store.clistRatings = { version: 1, entries: {
    "cf:700A": { url: "https://codeforces.com/problemset/problem/700/A", rating: 1200, status: "rated", fetchedAt: 1 }
  } };

  var plain = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:700A", elapsedMs: 9000,
    info: { platform: "atcoder", pid: "abc700_a", title: "Custom  Name" }, syncProblem: false });
  ok("只改题目信息时保留真实 key 与真实平台题号",
    plain.ok === true && plain.key === "cf:700A" &&
      plain.timer.platform === "codeforces" && plain.timer.pid === "700A" &&
      plain.timer.title === "Custom Name" &&
      plain.timer.displayPlatform === "atcoder" && plain.timer.displayPid === "abc700_a" &&
      plain.timer.url === "https://codeforces.com/problemset/problem/700/A", plain);
  ok("展示修改同步到历史与当前题",
    store.history[0].platform === "atcoder" && store.history[0].pid === "abc700_a" &&
      store.history[0].title === "Custom Name" &&
      store.ui.current.key === "cf:700A" && store.ui.current.platform === "atcoder" &&
      store.ui.current.pid === "abc700_a" && store.ui.current.title === "Custom Name",
    { history: store.history[0], current: store.ui.current });
  var plainHello = await send({ type: OJ.Msg.HELLO, problem: {
    key: "cf:700A", platform: "codeforces", pid: "700A", nativeId: "700A",
    contestId: "700", index: "A", title: "A. Original",
    url: "https://codeforces.com/problemset/problem/700/A"
  } });
  ok("展示修改不回写 hello 的真实平台与题号",
    plainHello && plainHello.problem &&
      plainHello.problem.platform === "codeforces" && plainHello.problem.pid === "700A" &&
      plainHello.problem.displayPlatform === "atcoder" && plainHello.problem.displayPid === "abc700_a" &&
      plainHello.problem.title === "Custom Name", plainHello && plainHello.problem);

  var badPlatform = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:700A", elapsedMs: 9000,
    info: { platform: "nope", pid: "1A", title: "x" } });
  ok("编辑题目信息拒绝未知网站", badPlatform.ok === false && badPlatform.error === OJ.i18n.t("未知的网站"), badPlatform);
  var badPid = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:700A", elapsedMs: 9000,
    info: { platform: "codeforces", pid: "   ", title: "x" } });
  ok("编辑题目信息拒绝空题号", badPid.ok === false && badPid.error === OJ.i18n.t("题号不能为空"), badPid);
  var badRating = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:700A", elapsedMs: 9000,
    info: { platform: "codeforces", pid: "700A", title: "A. Original", rating: 0 } });
  ok("clist 评分拒绝 0", badRating.ok === false, badRating);
  var badRating2 = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:700A", elapsedMs: 9000,
    info: { platform: "codeforces", pid: "700A", title: "A. Original", rating: 1.5 } });
  ok("clist 评分拒绝小数", badRating2.ok === false, badRating2);
  var badDerive = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:700A", elapsedMs: 9000,
    info: { platform: "codeforces", pid: "not-a-pid", title: "x" }, syncProblem: true });
  ok("同步改绑拒绝无法推导的题号", badDerive.ok === false && badDerive.error === OJ.i18n.t("题号格式不正确，无法推导题目"), badDerive);
  var conflict = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:700A", elapsedMs: 9000,
    info: { platform: "codeforces", pid: "700B", title: "B" }, syncProblem: true });
  ok("同步改绑拒绝已存在计时器的目标题目",
    conflict.ok === false && conflict.error === OJ.i18n.t("目标题目已有计时器") &&
      !!store.timers["cf:700A"] && !!store.timers["cf:700B"], conflict);

  var moved = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:700A", elapsedMs: 12000,
    info: { platform: "codeforces", pid: "800A", title: "A. Moved" }, syncProblem: true });
  ok("同步改绑迁移计时器到新题号",
    moved.ok === true && moved.key === "cf:800A" && !store.timers["cf:700A"] &&
      store.timers["cf:800A"] && store.timers["cf:800A"].key === "cf:800A" &&
      store.timers["cf:800A"].platform === "codeforces" && store.timers["cf:800A"].pid === "800A" &&
      store.timers["cf:800A"].title === "A. Moved" &&
      store.timers["cf:800A"].url === "https://codeforces.com/problemset/problem/800/A" &&
      store.timers["cf:800A"].accumulatedMs === 12000, moved);
  ok("同步改绑迁移历史记录",
    store.history.length === 1 && store.history[0].key === "cf:800A" &&
      store.history[0].pid === "800A" && store.history[0].title === "A. Moved" &&
      store.history[0].durationMs === 1000, store.history);
  ok("同步改绑迁移当前题",
    store.ui.current.key === "cf:800A" && store.ui.current.pid === "800A" &&
      store.ui.current.title === "A. Moved", store.ui.current);
  ok("同步改绑搬运 clist 评分缓存",
    store.clistRatings.entries["cf:800A"] && store.clistRatings.entries["cf:800A"].rating === 1200 &&
      !store.clistRatings.entries["cf:700A"], store.clistRatings.entries);

  var rated = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:800A", elapsedMs: 12000,
    info: { platform: "codeforces", pid: "800A", title: "A. Moved", rating: 1500 }, syncProblem: false });
  ok("编辑 clist 评分为有效整数",
    rated.ok === true && store.clistRatings.entries["cf:800A"].rating === 1500 &&
      store.clistRatings.entries["cf:800A"].status === "rated" &&
      store.clistRatings.entries["cf:800A"].url === "https://codeforces.com/problemset/problem/800/A", rated);
  var unrated = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:800A", elapsedMs: 12000,
    info: { platform: "codeforces", pid: "800A", title: "A. Moved", rating: null }, syncProblem: false });
  ok("清空 clist 评分",
    unrated.ok === true && store.clistRatings.entries["cf:800A"].rating == null &&
      store.clistRatings.entries["cf:800A"].status === "unrated", unrated);

  var acEdit = await send({ type: OJ.Msg.EDIT_TIMER, key: "cf:700B", elapsedMs: 2000,
    info: { platform: "codeforces", pid: "700B", title: "B. Renamed" }, syncProblem: false });
  ok("完成态计时器仍可编辑题目信息且不改用时",
    acEdit.ok === true && acEdit.timer.title === "B. Renamed" &&
      acEdit.timer.accumulatedMs === 2000 && acEdit.timer.status === "ac", acEdit);

  store.history.push({
    key: "cf:900A", platform: "codeforces", pid: "900A", title: "A. Hist",
    url: "https://codeforces.com/problemset/problem/900/A", durationMs: 5000, acAt: 222, manual: true
  });
  var histDisplay = await send({ type: OJ.Msg.EDIT_HISTORY, key: "cf:900A", acAt: 222, durationMs: 5500,
    info: { platform: "luogu", pid: "P900", title: "Hist Edited", rating: 900 }, syncProblem: false });
  ok("历史记录可单独编辑展示信息、用时与评分",
    histDisplay.ok === true && histDisplay.key === "cf:900A" &&
      histDisplay.record.durationMs === 5500 && histDisplay.record.platform === "luogu" &&
      histDisplay.record.pid === "P900" && histDisplay.record.title === "Hist Edited" &&
      !store.timers["cf:900A"] && store.clistRatings.entries["cf:900A"] &&
      store.clistRatings.entries["cf:900A"].rating === 900, histDisplay);
  var histMoved = await send({ type: OJ.Msg.EDIT_HISTORY, key: "cf:900A", acAt: 222, durationMs: 5600,
    info: { platform: "codeforces", pid: "901A", title: "A. Hist Moved" }, syncProblem: true });
  var movedRec = store.history.filter(function (h) { return h.acAt === 222; })[0];
  ok("历史记录同步改绑迁移 key 与题目信息",
    histMoved.ok === true && histMoved.key === "cf:901A" && movedRec &&
      movedRec.key === "cf:901A" && movedRec.platform === "codeforces" &&
      movedRec.pid === "901A" && movedRec.title === "A. Hist Moved" &&
      movedRec.url === "https://codeforces.com/problemset/problem/901/A" &&
      movedRec.durationMs === 5600 && !store.history.some(function (h) { return h.key === "cf:900A"; }),
    { moved: histMoved, rec: movedRec });
  ok("历史记录改绑搬运 clist 评分缓存",
    store.clistRatings.entries["cf:901A"] && store.clistRatings.entries["cf:901A"].rating === 900 &&
      !store.clistRatings.entries["cf:900A"], store.clistRatings.entries);
}

async function testBackupImportExport() {
  section("计时数据与设置备份");
  var hasHelpers = typeof OJ.timerBackupSnapshot === "function" &&
    typeof OJ.mergeTimerBackup === "function" &&
    typeof OJ.sanitizeSettings === "function" &&
    typeof OJ.inspectBackup === "function" &&
    typeof OJ.parseBackupText === "function";
  ok("备份辅助函数已导出", hasHelpers, {
    snapshot: typeof OJ.timerBackupSnapshot,
    merge: typeof OJ.mergeTimerBackup,
    settings: typeof OJ.sanitizeSettings,
    inspect: typeof OJ.inspectBackup,
    parse: typeof OJ.parseBackupText
  });
  if (!hasHelpers) return;

  ok("备份结构检查接受计时备份",
    OJ.inspectBackup({ app: "OJ Timer", kind: "timer-data", version: 1, timers: { a: {} }, history: [] }, "timer-data").timerCount === 1);
  ok("备份结构检查拒绝类型错配",
    OJ.inspectBackup({ app: "OJ Timer", kind: "settings", settings: {} }, "timer-data").ok === false);
  ok("备份结构检查接受设置备份",
    OJ.inspectBackup({ app: "OJ Timer", kind: "settings", version: 1, settings: { cfHandle: "alice" } }, "settings").settings.cfHandle === "alice");
  ok("备份结构检查拒绝过新版本",
    OJ.inspectBackup({ app: "OJ Timer", kind: "timer-data", version: 99, timers: {}, history: [] }, "timer-data").ok === false);
  ok("备份结构检查拒绝坏计时结构",
    OJ.inspectBackup({ app: "OJ Timer", kind: "timer-data", timers: [], history: [] }, "timer-data").ok === false);
  ok("粘贴导入拒绝空文本",
    OJ.parseBackupText(" \n\t", "timer-data").error === "请粘贴备份 JSON");
  ok("粘贴导入拒绝坏 JSON",
    OJ.parseBackupText("{not json", "timer-data").error === "备份不是有效 JSON");

  var now = 1700000000000;
  var legacyInfo = OJ.inspectBackup({
    app: "OJ Timer", version: "1.3.1", exportedAt: new Date(now - 5000).toISOString(),
    history: [{
      key: "cf:legacy", platform: "codeforces", pid: "1A", title: "A. Legacy",
      durationMs: 1000, acAt: now - 1000
    }]
  }, "timer-data");
  ok("旧版 AC JSON 识别为计时备份", legacyInfo.ok === true && legacyInfo.legacy === true &&
    legacyInfo.timerCount === 0 && legacyInfo.historyCount === 1, legacyInfo);
  var legacyMerged = OJ.mergeTimerBackup({}, [], legacyInfo.payload, now);
  ok("旧版 AC JSON 可合并", legacyMerged.ok === true && legacyMerged.historyAdded === 1 &&
    legacyMerged.history[0].key === "cf:legacy", legacyMerged);

  var run = OJ.Timer.create({
    key: "cf:run", platform: "codeforces", pid: "1A", title: "A. Run",
    url: "https://codeforces.com/problemset/problem/1/A"
  }, 7, now - 60000);
  run.accumulatedMs = 2000;
  run.startedAt = now - 3000;
  run.lastSeenAt = now - 100;
  run.lastCheckAt = now - 100;
  run.lastError = "boom";
  run.acwingPassed = true;
  run.acwingBaselineAt = now - 200;
  run.acSource = "auto";
  run.lastState = "pending";
  run.lastNote = "note";
  var idle = OJ.Timer.create({ key: "cf:idle", platform: "codeforces", pid: "1B", title: "B" }, null, now - 60000);
  idle.status = "idle";
  idle.startedAt = null;
  idle.accumulatedMs = 0;
  var paused = OJ.Timer.create({ key: "cf:pause", platform: "codeforces", pid: "1C", title: "C" }, null, now - 60000);
  paused.status = "paused";
  paused.startedAt = null;
  paused.accumulatedMs = 6000;
  paused.pausedBy = "user";
  var done = OJ.Timer.create({ key: "cf:done", platform: "codeforces", pid: "1D", title: "D" }, null, now - 60000);
  done.status = "ac";
  done.startedAt = null;
  done.acAt = now - 1000;
  done.durationMs = 5000;
  var history = [{
    key: "cf:old", platform: "codeforces", pid: "1A", title: "A",
    url: "https://codeforces.com/problemset/problem/1/A",
    durationMs: 1000, acAt: now - 1000, manual: false
  }];
  var snap = OJ.timerBackupSnapshot({
    "cf:run": run, "cf:idle": idle, "cf:pause": paused, "cf:done": done
  }, history, now);
  ok("备份只导出活动计时", Object.keys(snap.timers).sort().join(",") ===
    "cf:idle,cf:pause,cf:run", Object.keys(snap.timers));
  ok("运行中计时冻结为暂停并保留用时",
    snap.timers["cf:run"].status === "paused" &&
    snap.timers["cf:run"].startedAt === null &&
    snap.timers["cf:run"].accumulatedMs === 5000 &&
    snap.timers["cf:run"].pausedBy === "backup", snap.timers["cf:run"]);
  ok("备份清理页面与检测临时字段",
    snap.timers["cf:run"].tabId === null &&
    snap.timers["cf:run"].lastError === null &&
    snap.timers["cf:run"].lastSeenAt === 0 &&
    snap.timers["cf:run"].lastCheckAt === 0 &&
    snap.timers["cf:run"].acwingPassed === false &&
    snap.timers["cf:run"].lastState === null, snap.timers["cf:run"]);
  ok("备份保留历史且不包含设置",
    snap.history.length === 1 && snap.history[0].key === "cf:old" &&
    !Object.prototype.hasOwnProperty.call(snap, "settings"), snap);

  var existingTimers = {
    "cf:run": {
      key: "cf:run", platform: "codeforces", pid: "1A", title: "本地优先",
      status: "paused", startedAt: null, accumulatedMs: 1000,
      createdAt: now - 90000, updatedAt: now - 90000, attempts: 3
    },
    "cf:same": {
      key: "cf:same", platform: "codeforces", pid: "1B", title: "同开始本地",
      status: "paused", startedAt: null, accumulatedMs: 1000,
      createdAt: now - 50000, updatedAt: now - 90000, attempts: 1
    }
  };
  var existingHistory = [{
    key: "cf:old", platform: "codeforces", pid: "1A", title: "A",
    durationMs: 1000, acAt: now - 1000
  }];
  var payload = {
    app: "OJ Timer",
    kind: "timer-data",
    version: 1,
    exportedAt: new Date(now - 5000).toISOString(),
    timers: {
      "cf:run": {
        key: "cf:run", platform: "codeforces", pid: "1A", title: "导入覆盖",
        status: "running", startedAt: now - 6000, accumulatedMs: 1000,
        createdAt: now - 50000, attempts: 1
      },
      "cf:same": {
        key: "cf:same", platform: "codeforces", pid: "1B", title: "同开始导入",
        status: "paused", startedAt: null, accumulatedMs: 7000,
        createdAt: now - 50000, attempts: 1
      },
      "cf:newrun": {
        key: "cf:newrun", platform: "atcoder", pid: "abc352_a", title: "A. New",
        status: "running", startedAt: now - 6000, accumulatedMs: 1000,
        createdAt: now - 50000, attempts: 2
      },
      "cf:newidle": {
        key: "cf:newidle", platform: "luogu", pid: "P1001", title: "P1001",
        status: "idle", startedAt: null, accumulatedMs: 0,
        createdAt: now - 50000, attempts: 1
      },
      "bad:1": { key: "bad:1", platform: "nope", pid: "1", status: "running" }
    },
    history: [
      {
        key: "cf:old", platform: "codeforces", pid: "1A", title: "A",
        durationMs: 1000, acAt: now - 1000
      },
      {
        key: "cf:new", platform: "atcoder", pid: "abc352_a", title: "A. New",
        durationMs: 3000, acAt: now - 3000
      },
      {
        key: "cf:new", platform: "atcoder", pid: "abc352_a", title: "A. New",
        durationMs: 3000, acAt: now - 3000
      },
      { key: "bad:history", platform: "nope", pid: "1", acAt: 0, durationMs: 1 }
    ]
  };
  var parsedPayload = OJ.parseBackupText("\ufeff" + JSON.stringify(payload), "timer-data");
  ok("粘贴导入接受 BOM 和新计时备份", parsedPayload.ok === true &&
    parsedPayload.timerCount === 5 && parsedPayload.historyCount === 4, parsedPayload);
  var merged = OJ.mergeTimerBackup(existingTimers, existingHistory, payload, now);
  ok("导入备份成功", merged.ok === true, merged);
  ok("导入时开始时间相同保留本地", merged.timers["cf:run"].title === "本地优先" &&
    merged.timers["cf:run"].status === "paused" &&
    merged.timers["cf:same"].title === "同开始本地", merged.timers);
  var importedRunKey = "cf:run@" + (now - 50000);
  ok("导入时开始时间不同另存为新计时", merged.timers[importedRunKey] &&
    merged.timers[importedRunKey].key === importedRunKey &&
    merged.timers[importedRunKey].title === "导入覆盖", merged.timers);
  ok("导入运行中计时转为暂停并补上差值",
    merged.timers["cf:newrun"].status === "paused" &&
    merged.timers["cf:newrun"].startedAt === null &&
    merged.timers["cf:newrun"].accumulatedMs === 2000 &&
    merged.timers["cf:newrun"].attempts === 2, merged.timers["cf:newrun"]);
  ok("导入未开始计时保持未开始",
    merged.timers["cf:newidle"].status === "idle" &&
    merged.timers["cf:newidle"].accumulatedMs === 0, merged.timers["cf:newidle"]);
  ok("导入统计计时新增/跳过/非法",
    merged.timersAdded === 3 && merged.timersSkipped === 1 &&
    merged.timersInvalid === 1, merged);
  ok("导入历史去重并按 AC 时间倒序",
    merged.history.length === 2 && merged.history[0].key === "cf:old" &&
    merged.history[1].key === "cf:new" &&
    merged.historyAdded === 1 && merged.historySkipped === 2 &&
    merged.historyInvalid === 1, merged);
  ok("导入只保留已知计时字段", !Object.prototype.hasOwnProperty.call(merged.timers["cf:newrun"], "hacked"));

  var many = [];
  for (var mi = 0; mi < 3000; mi++) {
    many.push({
      key: "cf:h" + mi, platform: "codeforces", pid: "H" + mi,
      title: "H" + mi, durationMs: 1000, acAt: now - mi * 1000
    });
  }
  var capped = OJ.mergeTimerBackup({}, many, {
    timers: {},
    history: [{
      key: "cf:hnew", platform: "codeforces", pid: "HN",
      title: "HN", durationMs: 1000, acAt: now + 1000
    }]
  }, now);
  ok("导入历史记录上限 3000", capped.ok === true && capped.history.length === 3000 &&
    capped.history[0].key === "cf:hnew", capped.history.length);
  ok("拒绝缺少 timers/history 的备份",
    OJ.mergeTimerBackup({}, [], {}, now).ok === false);
  ok("拒绝非对象备份",
    OJ.mergeTimerBackup({}, [], null, now).ok === false);

  var dirty = JSON.parse('{"cfHandle":"  alice  ","pollSeconds":1,' +
    '"autoPauseMinutes":99999,"notify":0,' +
    '"platformOrder":["luogu","nope","luogu","codeforces"],' +
    '"enabledPlatforms":{"codeforces":false},' +
    '"autoStartByPlatform":{"atcoder":false},' +
    '"__proto__":{"polluted":true},"junk":1}');
  var clean = OJ.sanitizeSettings(dirty);
  ok("设置导入修剪账号并夹取数值",
    clean.cfHandle === "alice" && clean.pollSeconds === 5 &&
    clean.autoPauseMinutes === 1440 && clean.notify === false, clean);
  ok("设置导入保留布尔开关并补齐默认值",
    clean.enabledPlatforms.codeforces === false &&
    clean.enabledPlatforms.atcoder === false &&
    clean.autoStartByPlatform.atcoder === false &&
    clean.autoStartByPlatform.codeforces === false, clean);
  ok("设置导入只保留已知字段",
    !Object.prototype.hasOwnProperty.call(clean, "junk") &&
    clean.polluted === undefined && ({}).polluted === undefined &&
    Object.keys(clean).length === Object.keys(OJ.DEFAULT_SETTINGS).length, Object.keys(clean));
  ok("设置导入规范化平台顺序",
    clean.platformOrder.join(",") === "luogu,codeforces,atcoder,leetcode,nowcoder,acwing,vjudge",
    clean.platformOrder);

  store.timers = {
    "cf:local": {
      key: "cf:local", platform: "codeforces", pid: "2A", title: "本地",
      status: "paused", startedAt: null, accumulatedMs: 1000,
      createdAt: now - 90000, updatedAt: now - 90000, attempts: 1
    }
  };
  store.history = [{
    key: "cf:local", platform: "codeforces", pid: "2A", title: "本地",
    durationMs: 1000, acAt: now - 1000
  }];
  store.settings = OJ.mergeSettings({ cfHandle: "old" });
  store.ui = {};
  var ir = await send({ type: OJ.Msg.TIMER_IMPORT, payload: payload });
  ok("timer-data:import 写入导入计时", ir.ok === true &&
    store.timers["cf:newrun"] && store.timers["cf:newrun"].status === "paused", ir);
  ok("timer-data:import 保留本地同 key", store.timers["cf:newrun"] && store.timers["cf:local"] &&
    store.timers["cf:local"].title === "本地", store.timers);
  ok("timer-data:import 写入导入历史", store.history.some(function (h) {
    return h.key === "cf:new";
  }), store.history);
  var badir = await send({ type: OJ.Msg.TIMER_IMPORT, payload: null });
  ok("timer-data:import 拒绝坏文件", badir.ok === false, badir);

  var sir = await send({ type: OJ.Msg.SETTINGS_IMPORT, settings: {
    cfHandle: " new ", pollSeconds: 1,
    enabledPlatforms: { codeforces: false }
  } });
  ok("settings:import 返回清洗后的设置", sir.ok === true &&
    sir.settings.cfHandle === "new" && sir.settings.pollSeconds === 5, sir);
  ok("settings:import 持久化设置", store.settings.cfHandle === "new" &&
    store.settings.enabledPlatforms.codeforces === false, store.settings);
  ok("settings:import 不动计时器与历史",
    store.timers["cf:local"] && store.timers["cf:newrun"] &&
    store.history.some(function (h) { return h.key === "cf:new"; }), store);
}

function testSyncResultSummary() {
  section("跨设备同步：结果摘要");
  var summary = typeof OJ.syncResultSummary === "function" ? OJ.syncResultSummary({
    created: true,
    timersAdded: 1, timersUpdated: 2, timersRemoved: 3,
    historyAdded: 4, historyCount: 5, timerCount: 6
  }) : "";
  ok("同步摘要包含新增、更新与清理",
    summary.indexOf("已创建 Gist") >= 0 &&
    summary.indexOf("新增 1 个进行中的计时器") >= 0 &&
    summary.indexOf("更新 2 个进行中的计时器") >= 0 &&
    summary.indexOf("清理 3 个已结束的计时器") >= 0, summary);
  ok("同步摘要包含最终数量", summary.indexOf("共 6 个进行中") >= 0 &&
    summary.indexOf("共 5 条 AC") >= 0, summary);
  ok("同步摘要空结果标记为已是最新",
    typeof OJ.syncResultSummary === "function" && OJ.syncResultSummary({}) === "已是最新",
    typeof OJ.syncResultSummary === "function" ? OJ.syncResultSummary({}) : "missing");
  var appliedSummary = OJ.syncResultSummary({ settingsApplied: true });
  ok("同步摘要报告已采用远端设置",
    appliedSummary.indexOf("已采用远端设置") >= 0, appliedSummary);
}

async function testGistSync() {
  section("跨设备同步：合并历史、进行中计时器与 Gist 手动同步");

  var base = { platform: "codeforces", pid: "1A", title: "A", url: "" };
  var localOnly = Object.assign({}, base, { key: "cf:1A", durationMs: 1000, acAt: 1000, updatedAt: 1000 });
  var remoteUpdate = Object.assign({}, base, { key: "cf:1A", durationMs: 2000, acAt: 1000, updatedAt: 2000 });
  var remoteNew = Object.assign({}, base, { key: "cf:1B", pid: "1B", durationMs: 3000, acAt: 2000, updatedAt: 2000 });
  var badRow = { key: "bad", platform: "nope", acAt: 1, durationMs: 1 };
  var merged = OJ.mergeSyncHistory([localOnly], [remoteUpdate, remoteNew, badRow]);
  ok("同步合并：同 key+acAt 取 updatedAt 较新",
    merged.history.length === 2 && merged.history[0].key === "cf:1B" &&
    merged.history[1].durationMs === 2000, merged);
  ok("同步合并统计新增/更新/损坏",
    merged.added === 1 && merged.updated === 1 && merged.invalid === 1, merged);

  var tomb = { key: "cf:1A", acAt: 1000, deletedAt: 2500 };
  var withTomb = OJ.mergeSyncHistory([localOnly], [remoteNew], null, [], [tomb]);
  ok("同步合并：墓碑删除旧记录并保留其余",
    withTomb.history.length === 1 && withTomb.history[0].key === "cf:1B" &&
    withTomb.deleted === 1 && withTomb.deletedHistory.length === 1, withTomb);
  var deletedFromRemote = OJ.mergeSyncHistory([localOnly], [remoteUpdate, remoteNew], null, [tomb], []);
  ok("同步合并：被墓碑删除的远端记录不计入新增或更新",
    deletedFromRemote.added === 1 && deletedFromRemote.updated === 0 &&
    deletedFromRemote.deleted === 1 && deletedFromRemote.history.length === 1 &&
    deletedFromRemote.history[0].key === "cf:1B", deletedFromRemote);
  var newerThanTomb = OJ.mergeSyncHistory([remoteUpdate], [], null, [], [
    { key: "cf:1A", acAt: 1000, deletedAt: 1500 }
  ]);
  ok("同步合并：比墓碑更新的记录保留并清掉墓碑",
    newerThanTomb.history.length === 1 && newerThanTomb.history[0].durationMs === 2000 &&
    newerThanTomb.deletedHistory.length === 0, newerThanTomb);

  var tNow = 2000000;
  var localTimers = {
    "cf:1A": { key: "cf:1A", platform: "codeforces", pid: "1A", status: "running", startedAt: 1900000, accumulatedMs: 0, updatedAt: 1900000 },
    "cf:1P": { key: "cf:1P", platform: "codeforces", pid: "1P", status: "paused", pausedBy: "user", accumulatedMs: 1000, updatedAt: 1000 },
    "cf:1C": { key: "cf:1C", platform: "codeforces", pid: "1C", status: "ac", accumulatedMs: 4000, updatedAt: 5000 }
  };
  var remoteTimers = [
    { key: "cf:1A", platform: "codeforces", pid: "1A", status: "paused", elapsedMs: 8000, updatedAt: 1900001 },
    { key: "cf:1P", platform: "codeforces", pid: "1P", status: "paused", elapsedMs: 7000, updatedAt: 5000 },
    { key: "cf:1N", platform: "atcoder", pid: "abc1_a", status: "running", elapsedMs: 3000, updatedAt: 4000 },
    { key: "bad", platform: "nope", status: "running", elapsedMs: 1 }
  ];
  var tm = OJ.mergeSyncTimers(localTimers, remoteTimers, tNow);
  ok("同步计时器：本地运行中不被远端覆盖",
    tm.timers["cf:1A"].status === "running" && tm.timers["cf:1A"].accumulatedMs === 0, tm.timers["cf:1A"]);
  ok("同步计时器：暂停快照较新才更新",
    tm.timers["cf:1P"].status === "paused" && tm.timers["cf:1P"].accumulatedMs === 7000 &&
    tm.timers["cf:1P"].pausedBy === "sync", tm.timers["cf:1P"]);
  ok("同步计时器：新增项按暂停导入",
    tm.timers["cf:1N"].status === "paused" && tm.timers["cf:1N"].pausedBy === "sync" &&
    tm.timers["cf:1N"].accumulatedMs === 3000 && tm.timers["cf:1N"].tabId === null, tm.timers["cf:1N"]);
  ok("同步计时器：AC 不被覆盖且坏记录计入 invalid",
    tm.timers["cf:1C"].status === "ac" && tm.invalid === 1, tm);
  ok("同步计时器统计新增/更新/跳过/数量",
    tm.added === 1 && tm.updated === 1 && tm.skipped === 1 && tm.count === 3, tm);

  var calls = [];
  var gistMode = "ok";
  var remotePayload = {
    app: "OJ Timer", kind: "sync", version: 1,
    current: "cf:1N",
    timers: remoteTimers,
    history: [remoteUpdate, remoteNew, badRow]
  };
  routes["https://api.github.com/gists"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({ url: url, method: method, body: opt && opt.body });
    if (url === "https://api.github.com/gists" && method === "POST") {
      return { id: "gist-new", html_url: "https://gist.github.com/u/gist-new", public: false };
    }
    if (method === "GET") {
      if (gistMode === "401") return { __httpStatus: 401 };
      if (gistMode === "404") return { __httpStatus: 404 };
      if (gistMode === "public") {
        return {
          id: "g1", public: true, html_url: "https://gist.github.com/u/g1",
          files: { "oj-timer-sync.json": { content: JSON.stringify(remotePayload) } }
        };
      }
      if (gistMode === "badjson") return { id: "g1", public: false, files: { "oj-timer-sync.json": { content: "{" } } };
      if (gistMode === "badkind") return { id: "g1", public: false, files: { "oj-timer-sync.json": { content: JSON.stringify({ app: "Other", kind: "sync" }) } } };
      if (gistMode === "badhistory") return { id: "g1", public: false, files: { "oj-timer-sync.json": { content: JSON.stringify({ app: "OJ Timer", kind: "sync", version: 4, history: "nope" }) } } };
      if (gistMode === "badsettings") return { id: "g1", public: false, files: { "oj-timer-sync.json": { content: JSON.stringify({ app: "OJ Timer", kind: "sync", version: 4, history: [], settings: "nope" }) } } };
      if (gistMode === "badclist") return { id: "g1", public: false, files: { "oj-timer-sync.json": { content: JSON.stringify({ app: "OJ Timer", kind: "sync", version: 4, history: [], clistRatings: "nope" }) } } };
      return {
        id: "g1", public: false, html_url: "https://gist.github.com/u/g1",
        files: { "oj-timer-sync.json": { content: JSON.stringify(remotePayload) } }
      };
    }
    if (method === "PATCH") return gistMode === "patch500" ? { __httpStatus: 500 } : { id: "g1" };
    return {};
  };

  store = { settings: {}, history: [localOnly], timers: deepCopy(localTimers), ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "" };
  var status0 = await send({ type: OJ.Msg.SYNC_STATUS });
  ok("同步状态：初始无本机 Token", status0.ok === true && status0.hasToken === false, status0);
  var noToken = await send({ type: OJ.Msg.SYNC_RUN });
  ok("同步缺少 Token 时提示", noToken.ok === false && /Token/.test(noToken.error), noToken);

  var created = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "" });
  ok("首次同步创建 secret gist",
    created.ok === true && created.created === true && store.sync.gistId === "gist-new" &&
    store.syncToken === "tok" && store.sync.lastError === "" && created.timerCount === 2, created);
  ok("首次同步把摘要写入本地状态",
    /已创建 Gist/.test(created.lastSummary || "") &&
    /共 2 个进行中/.test(store.sync.lastSummary || ""),
    { result: created.lastSummary, sync: store.sync.lastSummary });
  var status1 = await send({ type: OJ.Msg.SYNC_STATUS });
  ok("同步状态：保存 Token 后返回 hasToken", status1.ok === true && status1.hasToken === true, status1);
  var postCall = calls.filter(function (c) { return c.method === "POST"; })[0];
  var posted = postCall && JSON.parse(postCall.body);
  ok("创建时不发送 Token 且声明 secret",
    posted && posted.public === false && postCall.body.indexOf("tok") === -1 &&
    posted.files["oj-timer-sync.json"], posted && posted.public);
  var postedContent = posted && posted.files["oj-timer-sync.json"].content;
  var postedPayload = postedContent && JSON.parse(postedContent);
  ok("创建内容为紧凑 JSON 且包含 version 4 设置字段",
    postedContent.indexOf("\n") === -1 && postedPayload && postedPayload.version === 4 &&
    postedPayload.settings && postedPayload.settings.autoSyncMinutes === 0 &&
    postedPayload.settingsUpdatedAt === 0 && postedContent.indexOf('"timers"') !== -1,
    postedPayload && { version: postedPayload.version, settings: postedPayload.settings, settingsUpdatedAt: postedPayload.settingsUpdatedAt });
  ok("上传设置只包含已知字段，不含 Token 与同步状态",
    postedPayload && postedPayload.settings && Object.keys(postedPayload.settings).sort().join(",") ===
    Object.keys(OJ.DEFAULT_SETTINGS).sort().join(",") &&
    !Object.prototype.hasOwnProperty.call(postedPayload, "syncToken") &&
    !Object.prototype.hasOwnProperty.call(postedPayload.settings, "gistId") &&
    !Object.prototype.hasOwnProperty.call(postedPayload.settings, "lastSyncAt"),
    postedPayload && Object.keys(postedPayload.settings));
  ok("上传的 AC 记录不超过同步上限",
    JSON.parse(postedContent).history.length <= OJ.SYNC_HISTORY_LIMIT, JSON.parse(postedContent).history.length);
  ok("上传后记录 Gist 体积档位",
    store.ui.gistBudget === "ok" && store.ui.gistBytes > 0, store.ui);

  calls.length = 0;
  gistMode = "ok";
  var synced = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "https://gist.github.com/u/g1" });
  ok("已有 gist 先拉取再合并",
    synced.ok === true && synced.created === false && synced.gistId === "g1" &&
    synced.historyAdded === 1 && synced.historyUpdated === 1 &&
    synced.historyInvalid === 1 && synced.historyCount === 2, synced);
  ok("已有 gist 合并进行中计时器",
    synced.timersAdded === 1 && synced.timersUpdated === 1 &&
    synced.timersSkipped === 1 && synced.timersInvalid === 1 &&
    synced.timerCount === 3, synced);
  ok("同步把结果摘要写入本地状态",
    /新增 1 个进行中的计时器/.test(synced.lastSummary || "") &&
    /共 3 个进行中/.test(store.sync.lastSummary || "") &&
    synced.lastSummary === store.sync.lastSummary,
    { result: synced.lastSummary, sync: store.sync.lastSummary });
  ok("远端当前题目在本地无活动题时接管",
    synced.currentApplied === true && store.ui.current && store.ui.current.key === "cf:1N", store.ui.current);
  ok("本地运行中与 AC 计时器保持不变",
    store.timers["cf:1A"].status === "running" && store.timers["cf:1C"].status === "ac", store.timers);
  ok("远端旧版没有设置时保留本地设置",
    synced.settingsApplied === false && store.settings.cfHandle === "", store.settings);

  ok("合并后 PATCH 回写远端",
    calls.some(function (c) { return c.method === "PATCH"; }) &&
    store.sync.lastSyncAt > 0 && store.sync.lastError === "", store.sync);
  var patchCall = calls.filter(function (c) { return c.method === "PATCH"; })[0];
  var patched = patchCall && JSON.parse(patchCall.body);
  var patchedContent = patched && patched.files["oj-timer-sync.json"].content;
  ok("PATCH 内容包含合并后的历史与计时器",
    patchedContent.indexOf("cf:1B") !== -1 && patchedContent.indexOf("cf:1N") !== -1, patched && patchedContent.slice(0, 80));
  var patchedPayload = patchedContent && JSON.parse(patchedContent);
  ok("PATCH 内容为紧凑 JSON 且包含设置字段",
    patchedContent.indexOf("\n") === -1 && patchedPayload &&
    patchedPayload.version === 4 && patchedPayload.settings &&
    patchedPayload.settings.cfHandle === "", patchedPayload && patchedPayload.settings);

  gistMode = "401";
  var denied = await send({ type: OJ.Msg.SYNC_RUN, token: "bad", gistId: "g1" });
  ok("401 提示 Token 无效",
    denied.ok === false && denied.code === "http-401" && /Token/.test(denied.error), denied);
  gistMode = "404";
  var missing = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "gone" });
  ok("404 不静默新建 gist",
    missing.ok === false && missing.code === "gist-missing" && calls.filter(function (c) { return c.method === "POST"; }).length === 0, missing);
  gistMode = "public";
  var publicGist = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  ok("公开 Gist 照常同步而非拒绝",
    publicGist.ok === true && publicGist.created === false &&
    store.sync.gistId === "g1", publicGist);

  var invalidCases = [
    ["badjson", /JSON/],
    ["badkind", /格式不正确/],
    ["badhistory", /AC 记录/],
    ["badsettings", /设置数据格式不正确/],
    ["badclist", /难度缓存格式不正确/]
  ];
  for (var badIndex = 0; badIndex < invalidCases.length; badIndex++) {
    gistMode = invalidCases[badIndex][0];
    var badResult = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
    ok("Gist 非法数据仍按格式错误拒绝：" + gistMode,
      badResult.ok === false && badResult.code === "format" &&
      invalidCases[badIndex][1].test(badResult.error || ""), badResult);
  }

  gistMode = "patch500";
  var partial = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  ok("回写失败保留已合并本地数据",
    partial.ok === false && partial.partial === true &&
    partial.historyCount === 2 && store.history.length === 2 &&
    partial.timerCount === 3, partial);

  var disconnected = await send({ type: OJ.Msg.SYNC_DISCONNECT });
  ok("断开同步清除本机 Token 与 gist",
    disconnected.ok === true && store.syncToken === "" && store.sync.gistId === "",
    { sync: store.sync, token: store.syncToken });
  ok("断开同步清除本机摘要", store.sync.lastSummary === "", store.sync.lastSummary);
  var status2 = await send({ type: OJ.Msg.SYNC_STATUS });
  ok("同步状态：断开后无本机 Token", status2.ok === true && status2.hasToken === false, status2);
  delete routes["https://api.github.com/gists"];
}

async function testGistHistoryLimit() {
  section("跨设备同步：Gist 历史上限 3000 与 payload 字段");
  var hist = [];
  for (var i = 0; i < 3005; i++) {
    hist.push({
      key: "cf:" + (1000 + i), platform: "codeforces", pid: String(1000 + i),
      title: "P" + i, url: "https://codeforces.com/problemset/problem/1000/" + String.fromCharCode(65 + (i % 26)),
      durationMs: 1000 + i, acAt: 100000 + i, updatedAt: 200000 + i, manual: false
    });
  }
  var postedPayload = null;
  routes["https://api.github.com/gists"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    if (url === "https://api.github.com/gists" && method === "POST") {
      postedPayload = JSON.parse(JSON.parse(opt.body).files["oj-timer-sync.json"].content);
      return { id: "gist-limit", html_url: "https://gist.github.com/u/gist-limit", public: false };
    }
    return { __httpStatus: 500 };
  };
  store = { settings: {}, history: hist, timers: {}, ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "" };
  var created = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "" });
  ok("Gist 创建成功并保留本地 3005 条历史",
    created.ok === true && created.historyCount === 3000 && store.history.length === 3005,
    { result: created, local: store.history.length });
  ok("Gist 上传 history 截断为 3000 条",
    postedPayload && postedPayload.history.length === OJ.SYNC_HISTORY_LIMIT,
    postedPayload && postedPayload.history.length);
  ok("Gist payload 字段与 version 4 不变",
    postedPayload && postedPayload.app === "OJ Timer" && postedPayload.kind === "sync" &&
    postedPayload.version === OJ.SYNC_VERSION &&
    ["version", "appVersion", "exportedAt", "current", "timers", "history", "deletedHistory", "deletedTimers", "settings", "settingsUpdatedAt", "clistRatings"].every(function (k) {
      return Object.prototype.hasOwnProperty.call(postedPayload, k);
    }),
    postedPayload && Object.keys(postedPayload));
  delete routes["https://api.github.com/gists"];
}

async function testRepoApiHelpers() {
  section("仓库同步：GitHub API 封装");
  var samples = ["", "hello", "中文与 emoji 🚀", "a".repeat(1000000), "中文".repeat(100000)];
  ok("utf8ToBase64 与 UTF-8 base64 一致（ASCII/中文/长文本）",
    samples.every(function (text) {
      return ctx.utf8ToBase64(text) === Buffer.from(text, "utf8").toString("base64");
    }));

  var calls = [];
  routes["https://api.github.com/repos/"] = function (url, opt) {
    calls.push({
      url: url,
      method: (opt && opt.method) || "GET",
      headers: (opt && opt.headers) || {},
      body: opt && opt.body,
      cache: opt && opt.cache
    });
    if (url === "https://api.github.com/repos/owner/private-repo") {
      return { full_name: "owner/private-repo", default_branch: "main", private: true };
    }
    if (url === "https://api.github.com/repos/owner/public-repo") {
      return { full_name: "owner/public-repo", default_branch: "dev", private: false };
    }
    if (url === "https://api.github.com/repos/owner/missing") {
      return { __httpStatus: 404, message: "Not Found" };
    }
    if (url === "https://api.github.com/repos/owner/ratelimited") {
      return { __httpStatus: 403, message: "API rate limit exceeded" };
    }
    return { __httpStatus: 500, message: "unexpected " + url };
  };
  var priv = await ctx.readRepoMeta("tok", "owner/private-repo");
  ok("readRepoMeta 读取私有仓库元数据",
    priv.fullName === "owner/private-repo" && priv.defaultBranch === "main" && priv.private === true,
    priv);
  ok("repoRequest 带 Authorization/Accept/API 版本与 no-store",
    calls[0] && calls[0].method === "GET" &&
    calls[0].headers.Authorization === "Bearer tok" &&
    calls[0].headers.Accept === "application/vnd.github+json" &&
    calls[0].headers["X-GitHub-Api-Version"] === "2022-11-28" &&
    calls[0].cache === "no-store",
    calls[0]);
  var pub = await ctx.readRepoMeta("tok", "https://github.com/owner/public-repo.git");
  ok("readRepoMeta 读取公开仓库元数据且不拒绝",
    pub.fullName === "owner/public-repo" && pub.defaultBranch === "dev" && pub.private === false,
    pub);
  var metaErr = null;
  try { await ctx.readRepoMeta("tok", "owner/missing"); } catch (e) { metaErr = e; }
  ok("readRepoMeta 404 映射为仓库不存在",
    !!metaErr && metaErr.code === "http-404" && metaErr.message.indexOf("仓库不存在") >= 0,
    metaErr && { code: metaErr.code, message: metaErr.message });
  var rateErr = null;
  try { await ctx.readRepoMeta("tok", "owner/ratelimited"); } catch (e) { rateErr = e; }
  ok("repoHttpError 403 限流映射为 rate-limit",
    !!rateErr && rateErr.code === "rate-limit" && rateErr.message.indexOf("限流") >= 0,
    rateErr && { code: rateErr.code, message: rateErr.message });

  calls = [];
  var bigText = "x".repeat(1100000);
  routes["https://api.github.com/repos/"] = function (url, opt) {
    calls.push({ url: url, method: (opt && opt.method) || "GET", headers: (opt && opt.headers) || {} });
    if (url === "https://api.github.com/repos/owner/repo/contents/oj-timer-sync.json?ref=feature%2Fx") {
      return "文本 内容";
    }
    if (url === "https://api.github.com/repos/owner/repo/contents/missing.json?ref=main") {
      return { __httpStatus: 404, message: "Not Found" };
    }
    if (url === "https://api.github.com/repos/owner/repo/contents/big.json?ref=main") {
      return bigText;
    }
    return { __httpStatus: 500, message: "unexpected " + url };
  };
  var read = await ctx.readRepoFile("tok", "owner/repo", "feature/x", "oj-timer-sync.json");
  ok("readRepoFile 用 raw 读取并对 ref 编码",
    read.exists === true && read.text === "文本 内容" &&
    calls[0] && calls[0].headers.Accept === "application/vnd.github.raw+json" &&
    calls[0].url.indexOf("?ref=feature%2Fx") >= 0,
    { read: read, call: calls[0] });
  var missing = await ctx.readRepoFile("tok", "owner/repo", "main", "missing.json");
  ok("readRepoFile 404 返回文件不存在", missing.exists === false && missing.text === "", missing);
  var big = await ctx.readRepoFile("tok", "owner/repo", "main", "big.json");
  ok("readRepoFile 可读取超过 1MB 的 raw 文件",
    big.exists === true && big.text.length === bigText.length,
    big && big.text && big.text.length);

  calls = [];
  routes["https://api.github.com/repos/"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({
      url: url,
      method: method,
      headers: (opt && opt.headers) || {},
      body: opt && opt.body ? JSON.parse(opt.body) : null
    });
    if (url === "https://api.github.com/repos/owner/empty/git/ref/heads/main" && method === "GET") {
      return { __httpStatus: 404, message: "Not Found" };
    }
    if (url === "https://api.github.com/repos/owner/empty/contents/oj-timer-sync.json" && method === "PUT") {
      return { content: { path: "oj-timer-sync.json" }, commit: { sha: "commit-sha" } };
    }
    return { __httpStatus: 500, message: "unexpected " + method + " " + url };
  };
  var created = await ctx.writeRepoFile("tok", "owner/empty", "main", "oj-timer-sync.json", "中文内容");
  var seq = calls.map(function (c) {
    return c.method + " " + c.url.replace("https://api.github.com/repos/owner/empty", "");
  });
  ok("writeRepoFile 空分支用 Contents API 初始化仓库",
    created.commitSha === "commit-sha" &&
    seq.join("|") === "GET /git/ref/heads/main|PUT /contents/oj-timer-sync.json",
    seq);
  var putBody = calls[1] && calls[1].body;
  ok("writeRepoFile 空分支初始提交内容正确",
    !!putBody && putBody.message === "Sync OJ Timer data" &&
    putBody.content === Buffer.from("中文内容", "utf8").toString("base64") &&
    putBody.branch === "main" && !("sha" in putBody),
    putBody);

  /* GitHub 对空仓库的 GET ref 返回 409（Git Repository is empty.），与 404 一样走初始提交流程。 */
  calls = [];
  routes["https://api.github.com/repos/"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({ url: url, method: method });
    if (url === "https://api.github.com/repos/owner/empty409/git/ref/heads/main" && method === "GET") {
      return { __httpStatus: 409, message: "Git Repository is empty." };
    }
    if (url === "https://api.github.com/repos/owner/empty409/contents/oj-timer-sync.json" && method === "PUT") {
      return { commit: { sha: "commit409" } };
    }
    return { __httpStatus: 500, message: "unexpected " + method + " " + url };
  };
  var created409 = await ctx.writeRepoFile("tok", "owner/empty409", "main", "oj-timer-sync.json", "真实空仓库");
  var seq409 = calls.map(function (c) {
    return c.method + " " + c.url.replace("https://api.github.com/repos/owner/empty409", "");
  });
  ok("writeRepoFile 真实空仓库 409 也用 Contents API 初始化",
    created409.commitSha === "commit409" &&
    seq409.join("|") === "GET /git/ref/heads/main|PUT /contents/oj-timer-sync.json",
    seq409);

  calls = [];
  routes["https://api.github.com/repos/"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({
      url: url,
      method: method,
      body: opt && opt.body ? JSON.parse(opt.body) : null
    });
    if (url === "https://api.github.com/repos/owner/repo/git/ref/heads/main" && method === "GET") {
      return { object: { sha: "head-sha" } };
    }
    if (url === "https://api.github.com/repos/owner/repo/git/commits/head-sha" && method === "GET") {
      return { sha: "head-sha", tree: { sha: "base-tree" } };
    }
    if (url === "https://api.github.com/repos/owner/repo/git/blobs" && method === "POST") return { sha: "blob2" };
    if (url === "https://api.github.com/repos/owner/repo/git/trees" && method === "POST") return { sha: "tree2" };
    if (url === "https://api.github.com/repos/owner/repo/git/commits" && method === "POST") return { sha: "commit2" };
    if (url === "https://api.github.com/repos/owner/repo/git/refs/heads/main" && method === "PATCH") {
      return { object: { sha: "commit2" } };
    }
    return { __httpStatus: 500, message: "unexpected " + method + " " + url };
  };
  var updated = await ctx.writeRepoFile("tok", "owner/repo", "main", "oj-timer-sync.json", "updated");
  var seq2 = calls.map(function (c) {
    return c.method + " " + c.url.replace("https://api.github.com/repos/owner/repo", "");
  });
  ok("writeRepoFile 已有分支接到 HEAD 上",
    updated.commitSha === "commit2" &&
    seq2.join("|") === "GET /git/ref/heads/main|GET /git/commits/head-sha|POST /git/blobs|POST /git/trees|POST /git/commits|PATCH /git/refs/heads/main",
    seq2);
  var baseTree = calls[3] && calls[3].body && calls[3].body.base_tree;
  var parents = calls[4] && calls[4].body && calls[4].body.parents;
  var patchBody = calls[5] && calls[5].body;
  ok("writeRepoFile 已有分支的 tree/parents/ref 参数正确",
    baseTree === "base-tree" &&
    Array.isArray(parents) && parents.length === 1 && parents[0] === "head-sha" &&
    !!patchBody && patchBody.sha === "commit2" && patchBody.force === false,
    { baseTree: baseTree, parents: parents, patchBody: patchBody });

  calls = [];
  routes["https://api.github.com/repos/"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({ url: url, method: method });
    if (url === "https://api.github.com/repos/owner/repo/git/ref/heads/main" && method === "GET") {
      return { object: { sha: "head-sha" } };
    }
    if (url === "https://api.github.com/repos/owner/repo/git/commits/head-sha" && method === "GET") {
      return { tree: { sha: "base-tree" } };
    }
    if (url === "https://api.github.com/repos/owner/repo/git/blobs" && method === "POST") return { sha: "blob3" };
    if (url === "https://api.github.com/repos/owner/repo/git/trees" && method === "POST") return { sha: "tree3" };
    if (url === "https://api.github.com/repos/owner/repo/git/commits" && method === "POST") return { sha: "commit3" };
    if (url === "https://api.github.com/repos/owner/repo/git/refs/heads/main" && method === "PATCH") {
      return { __httpStatus: 422, message: "Update is not a fast forward" };
    }
    return { __httpStatus: 500, message: "unexpected " + method + " " + url };
  };
  var conflict = null;
  try {
    await ctx.writeRepoFile("tok", "owner/repo", "main", "oj-timer-sync.json", "conflict");
  } catch (e) {
    conflict = e;
  }
  ok("writeRepoFile 在 ref 非快进时抛出 non-fast-forward",
    !!conflict && conflict.code === "non-fast-forward" &&
    conflict.message.indexOf("远端仓库") >= 0,
    conflict && { code: conflict.code, message: conflict.message });
  delete routes["https://api.github.com/repos/"];
}

async function testRepoCreateFile() {
  section("仓库同步：空仓库首次创建同步文件");
  var calls = [];
  var uploaded = null;
  var hist = [
    { key: "cf:1A", platform: "codeforces", pid: "1A", title: "A", url: "", durationMs: 1000, acAt: 1000, updatedAt: 1000, manual: false },
    { key: "cf:1B", platform: "codeforces", pid: "1B", title: "B", url: "", durationMs: 2000, acAt: 2000, updatedAt: 2000, manual: false },
    { key: "cf:1C", platform: "codeforces", pid: "1C", title: "C", url: "", durationMs: 3000, acAt: 3000, updatedAt: 3000, manual: false }
  ];
  routes["https://api.github.com/repos/"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    var body = opt && opt.body ? JSON.parse(opt.body) : null;
    calls.push({ url: url, method: method, body: body });
    if (url === "https://api.github.com/repos/ocf/oj-timer" && method === "GET") {
      return { full_name: "ocf/oj-timer", default_branch: "main", private: false };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/contents/oj-timer-sync.json?ref=main" && method === "GET") {
      return { __httpStatus: 404, message: "Not Found" };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/ref/heads/main" && method === "GET") {
      return { __httpStatus: 404, message: "Not Found" };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/contents/oj-timer-sync.json" && method === "PUT") {
      uploaded = JSON.parse(Buffer.from(body.content, "base64").toString("utf8"));
      return { content: { path: "oj-timer-sync.json" }, commit: { sha: "commit1" } };
    }
    return { __httpStatus: 500, message: "unexpected " + method + " " + url };
  };
  store = { settings: {}, history: deepCopy(hist), timers: {}, ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "" };
  var res = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", provider: "repo", repo: "https://github.com/ocf/oj-timer" });
  var putCall = calls.filter(function (c) { return c.method === "PUT" && /\/contents\/oj-timer-sync\.json$/.test(c.url); })[0];
  ok("仓库首次同步创建同步文件",
    res.ok === true && res.createdRepo === true && res.provider === "repo" && res.repo === "ocf/oj-timer", res);
  ok("首次同步保存 provider/repo/Token",
    store.sync.provider === "repo" && store.sync.repo === "ocf/oj-timer" && store.syncToken === "tok",
    { sync: store.sync, token: store.syncToken });
  ok("首次同步用 Contents API 创建初始提交（不带 sha）",
    !!putCall && !!putCall.body && putCall.body.branch === "main" &&
    putCall.body.message === "Sync OJ Timer data" && !("sha" in putCall.body), putCall && putCall.body);
  ok("首次同步不调用 Git Data 写接口",
    !calls.some(function (c) { return c.method === "POST" && /\/git\//.test(c.url); }),
    calls.map(function (c) { return c.method + " " + c.url; }));
  ok("上传本机完整历史",
    !!uploaded && uploaded.history.length === 3 && res.historyCount === 3,
    { uploaded: uploaded && uploaded.history.length, historyCount: res.historyCount });
  ok("创建仓库摘要写入本地",
    res.lastSummary.indexOf("已创建仓库同步文件") >= 0 &&
    store.sync.lastSummary === res.lastSummary && store.sync.lastError === "", res.lastSummary);
  ok("仓库模式不写 Gist 预算字段",
    store.ui.gistBytes === undefined && store.ui.gistBudget === undefined, store.ui);
  ok("创建摘要数据含 createdRepo",
    !!store.sync.lastSummaryData && store.sync.lastSummaryData.createdRepo === true, store.sync.lastSummaryData);
  delete routes["https://api.github.com/repos/"];
}

async function testRepoHistoryBeyondLimit() {
  section("仓库同步：超过 3000 条历史不截断");
  var hist = [];
  for (var i = 0; i < 3005; i++) {
    hist.push({
      key: "cf:" + (1000 + i), platform: "codeforces", pid: String(1000 + i),
      title: "P" + i, url: "https://codeforces.com/problemset/problem/1000/" + String.fromCharCode(65 + (i % 26)),
      durationMs: 1000 + i, acAt: 100000 + i, updatedAt: 200000 + i, manual: false
    });
  }
  var remoteText = null;
  var lastBlobBody = null;
  var writeCount = 0;
  routes["https://api.github.com/repos/"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    var body = opt && opt.body ? JSON.parse(opt.body) : null;
    if (url === "https://api.github.com/repos/ocf/oj-timer" && method === "GET") {
      return { full_name: "ocf/oj-timer", default_branch: "main", private: false };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/contents/oj-timer-sync.json?ref=main" && method === "GET") {
      if (remoteText == null) return { __httpStatus: 404, message: "Not Found" };
      return remoteText;
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/contents/oj-timer-sync.json" && method === "PUT") {
      writeCount++;
      remoteText = Buffer.from(body.content, "base64").toString("utf8");
      return { commit: { sha: "commit-" + writeCount } };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/ref/heads/main" && method === "GET") {
      if (remoteText == null) return { __httpStatus: 404, message: "Not Found" };
      return { object: { sha: "head-" + writeCount } };
    }
    if (url.indexOf("https://api.github.com/repos/ocf/oj-timer/git/commits/") === 0 && method === "GET") {
      return { tree: { sha: "base-tree-" + writeCount } };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/blobs" && method === "POST") {
      lastBlobBody = body;
      return { sha: "blob-" + (writeCount + 1) };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/trees" && method === "POST") return { sha: "tree-" + (writeCount + 1) };
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/commits" && method === "POST") return { sha: "commit-" + (writeCount + 1) };
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/refs" && method === "POST") {
      writeCount++;
      remoteText = Buffer.from(lastBlobBody.content, "base64").toString("utf8");
      return { ref: body.ref, object: { sha: body.sha } };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/refs/heads/main" && method === "PATCH") {
      writeCount++;
      remoteText = Buffer.from(lastBlobBody.content, "base64").toString("utf8");
      return { object: { sha: body.sha } };
    }
    return { __httpStatus: 500, message: "unexpected " + method + " " + url };
  };
  store = { settings: {}, history: deepCopy(hist), timers: {}, ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "" };
  var created = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", provider: "repo", repo: "ocf/oj-timer" });
  var uploaded = remoteText ? JSON.parse(remoteText) : null;
  ok("仓库创建上传完整的 3005 条历史",
    created.ok === true && created.createdRepo === true && created.historyCount === 3005 &&
    !!uploaded && uploaded.history.length === 3005 && writeCount === 1,
    { result: created, uploaded: uploaded && uploaded.history.length, writeCount: writeCount });
  ok("仓库创建摘要包含云端历史总数",
    created.lastSummary.indexOf("共 3005 条 AC") >= 0, created.lastSummary);

  store = { settings: {}, history: [], timers: {}, ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "tok" };
  var second = await send({ type: OJ.Msg.SYNC_RUN, provider: "repo", repo: "ocf/oj-timer" });
  ok("第二台设备同步获得全部 3005 条历史并跳过无变化上传",
    second.ok === true && second.skippedPatch === true && second.historyCount === 3005 &&
    store.history.length === 3005 && writeCount === 1,
    { result: second, local: store.history.length, writeCount: writeCount });

  var postedGist = null;
  routes["https://api.github.com/gists"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    if (url === "https://api.github.com/gists" && method === "POST") {
      postedGist = JSON.parse(JSON.parse(opt.body).files["oj-timer-sync.json"].content);
      return { id: "gist-full", html_url: "https://gist.github.com/u/gist-full", public: false };
    }
    return { __httpStatus: 500 };
  };
  store = { settings: {}, history: deepCopy(hist), timers: {}, ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "" };
  var gistCreated = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "" });
  ok("Gist 仍按 3000 条上限上传",
    gistCreated.ok === true && !!postedGist && postedGist.history.length === 3000 && gistCreated.historyCount === 3000,
    { result: gistCreated, posted: postedGist && postedGist.history.length });
  delete routes["https://api.github.com/repos/"];
  delete routes["https://api.github.com/gists"];
}

async function testRepoLowQuotaKeepsCloud() {
  section("仓库同步：低本机配额不回写删云端历史");
  var oldQuota = chrome.storage.local.QUOTA_BYTES;
  chrome.storage.local.QUOTA_BYTES = 285715;
  try {
    var remoteHist = [];
    for (var i = 0; i < 3005; i++) {
      remoteHist.push({
        key: "cf:" + (7000 + i), platform: "codeforces", pid: String(7000 + i),
        title: "R" + i, url: "", durationMs: 500 + i, acAt: 100000 + i, updatedAt: 200000 + i, manual: false
      });
    }
    var localHist = [{
      key: "cf:999999", platform: "codeforces", pid: "999999", title: "Local", url: "",
      durationMs: 1234, acAt: 300000, updatedAt: 300000, manual: false
    }];
    var remotePayload = {
      app: "OJ Timer", kind: "sync", version: OJ.SYNC_VERSION, current: "",
      timers: [], history: remoteHist, deletedHistory: [], deletedTimers: [],
      settings: OJ.sanitizeSettings({}), settingsUpdatedAt: 0,
      clistRatings: { version: 1, entries: {} }
    };
    var remoteText = JSON.stringify(remotePayload);
    var uploaded = null;
    routes["https://api.github.com/repos/"] = function (url, opt) {
      var method = (opt && opt.method) || "GET";
      var body = opt && opt.body ? JSON.parse(opt.body) : null;
      if (url === "https://api.github.com/repos/ocf/oj-timer" && method === "GET") {
        return { full_name: "ocf/oj-timer", default_branch: "main", private: true };
      }
      if (url === "https://api.github.com/repos/ocf/oj-timer/contents/oj-timer-sync.json?ref=main" && method === "GET") {
        return remoteText;
      }
      if (url === "https://api.github.com/repos/ocf/oj-timer/git/ref/heads/main" && method === "GET") {
        return { object: { sha: "head-1" } };
      }
      if (url === "https://api.github.com/repos/ocf/oj-timer/git/commits/head-1" && method === "GET") {
        return { tree: { sha: "base-tree" } };
      }
      if (url === "https://api.github.com/repos/ocf/oj-timer/git/blobs" && method === "POST") {
        uploaded = JSON.parse(Buffer.from(body.content, "base64").toString("utf8"));
        return { sha: "blob-low" };
      }
      if (url === "https://api.github.com/repos/ocf/oj-timer/git/trees" && method === "POST") return { sha: "tree-low" };
      if (url === "https://api.github.com/repos/ocf/oj-timer/git/commits" && method === "POST") return { sha: "commit-low" };
      if (url === "https://api.github.com/repos/ocf/oj-timer/git/refs/heads/main" && method === "PATCH") {
        remoteText = JSON.stringify(uploaded);
        return { object: { sha: "commit-low" } };
      }
      return { __httpStatus: 500, message: "unexpected " + method + " " + url };
    };
    store = { settings: {}, history: deepCopy(localHist), timers: {}, ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "tok" };
    var res = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", provider: "repo", repo: "ocf/oj-timer" });
    ok("低配额本地合并只保留配额内历史",
      res.ok === true && store.history.length === 1000,
      { result: res, local: store.history.length });
    ok("低配额设备上传仍保留云端全部历史",
      !!uploaded && uploaded.history.length === 3006 &&
      uploaded.history.some(function (h) { return h.key === "cf:7000"; }) &&
      uploaded.history.some(function (h) { return h.key === "cf:10004"; }) &&
      uploaded.history.some(function (h) { return h.key === "cf:999999"; }),
      uploaded && { len: uploaded.history.length, first: uploaded.history[0] && uploaded.history[0].key });
    ok("低配额仓库同步摘要按云端 payload 计数",
      res.historyCount === 3006 && res.lastSummary.indexOf("共 3006 条 AC") >= 0,
      { historyCount: res.historyCount, summary: res.lastSummary });
  } finally {
    if (oldQuota === undefined) delete chrome.storage.local.QUOTA_BYTES;
    else chrome.storage.local.QUOTA_BYTES = oldQuota;
    delete routes["https://api.github.com/repos/"];
  }
}

async function testRepoConflictRetry() {
  section("仓库同步：写入冲突重读重试");
  function makeHistory(key, pid, acAt) {
    return { key: key, platform: "codeforces", pid: pid, title: "T" + pid, url: "", durationMs: 100, acAt: acAt, updatedAt: acAt, manual: false };
  }
  function makePayload(history) {
    return {
      app: "OJ Timer", kind: "sync", version: OJ.SYNC_VERSION, current: "",
      timers: [], history: history, deletedHistory: [], deletedTimers: [],
      settings: OJ.sanitizeSettings({}), settingsUpdatedAt: 0,
      clistRatings: { version: 1, entries: {} }
    };
  }
  var remote1 = makePayload([makeHistory("cf:2000A", "2000A", 1000)]);
  var remote2 = makePayload([makeHistory("cf:2000A", "2000A", 1000), makeHistory("cf:2000B", "2000B", 2000)]);
  var local = [makeHistory("cf:2000C", "2000C", 3000)];
  var contentsCalls = 0;
  var patchCalls = 0;
  var conflictAlways = false;
  var uploaded = null;
  routes["https://api.github.com/repos/"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    var body = opt && opt.body ? JSON.parse(opt.body) : null;
    if (url === "https://api.github.com/repos/ocf/oj-timer" && method === "GET") {
      return { full_name: "ocf/oj-timer", default_branch: "main", private: true };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/contents/oj-timer-sync.json?ref=main" && method === "GET") {
      contentsCalls++;
      return JSON.stringify(contentsCalls === 1 ? remote1 : remote2);
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/ref/heads/main" && method === "GET") {
      return { object: { sha: "head-" + patchCalls } };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/commits/head-" + patchCalls && method === "GET") {
      return { tree: { sha: "base-" + patchCalls } };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/blobs" && method === "POST") {
      uploaded = JSON.parse(Buffer.from(body.content, "base64").toString("utf8"));
      return { sha: "blob-" + (patchCalls + 1) };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/trees" && method === "POST") return { sha: "tree-" + (patchCalls + 1) };
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/commits" && method === "POST") return { sha: "commit-" + (patchCalls + 1) };
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/refs/heads/main" && method === "PATCH") {
      patchCalls++;
      if (conflictAlways || patchCalls === 1) return { __httpStatus: 422, message: "Update is not a fast forward" };
      return { object: { sha: body.sha } };
    }
    return { __httpStatus: 500, message: "unexpected " + method + " " + url };
  };
  store = { settings: {}, history: deepCopy(local), timers: {}, ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "tok" };
  var retried = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", provider: "repo", repo: "ocf/oj-timer" });
  ok("非快进冲突后重读仓库并重试成功",
    retried.ok === true && retried.provider === "repo" && retried.historyCount === 3 &&
    contentsCalls === 2 && patchCalls === 2 && store.history.length === 3,
    { result: retried, contentsCalls: contentsCalls, patchCalls: patchCalls, local: store.history.length });
  ok("重试后的上传内容包含两台设备的新记录",
    !!uploaded && ["cf:2000A", "cf:2000B", "cf:2000C"].every(function (key) {
      return uploaded.history.some(function (h) { return h.key === key; });
    }),
    uploaded && uploaded.history.map(function (h) { return h.key; }));

  contentsCalls = 0;
  patchCalls = 0;
  conflictAlways = true;
  uploaded = null;
  store = { settings: {}, history: deepCopy(local), timers: {}, ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "" };
  var failed = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", provider: "repo", repo: "ocf/oj-timer" });
  ok("重试仍冲突时返回 partial 与明确错误",
    failed.ok === false && failed.partial === true && failed.code === "non-fast-forward" &&
    failed.error.indexOf("远端仓库在同步期间被更新，请重试") >= 0 &&
    contentsCalls === 2 && patchCalls === 2,
    { result: failed, contentsCalls: contentsCalls, patchCalls: patchCalls });
  ok("冲突重试失败不绑定仓库或保存 Token",
    store.sync.provider === "gist" && store.sync.repo === "" && store.syncToken === "" &&
    store.sync.lastError.indexOf("远端仓库") >= 0,
    { sync: store.sync, token: store.syncToken });
  ok("冲突重试失败仍保留已合并本地数据",
    ["cf:2000A", "cf:2000B", "cf:2000C"].every(function (key) {
      return store.history.some(function (h) { return h.key === key; });
    }), store.history.map(function (h) { return h.key; }));
  delete routes["https://api.github.com/repos/"];
}

async function testRepoPartialFailure() {
  section("仓库同步：合并后上传失败保留本地状态");
  var remotePayload = {
    app: "OJ Timer", kind: "sync", version: OJ.SYNC_VERSION, current: "",
    timers: [], history: [{
      key: "cf:3000B", platform: "codeforces", pid: "3000B", title: "Remote", url: "",
      durationMs: 200, acAt: 2000, updatedAt: 2000, manual: false
    }], deletedHistory: [], deletedTimers: [],
    settings: OJ.sanitizeSettings({}), settingsUpdatedAt: 0,
    clistRatings: { version: 1, entries: {} }
  };
  var localPayload = [{
    key: "cf:3000A", platform: "codeforces", pid: "3000A", title: "Local", url: "",
    durationMs: 100, acAt: 1000, updatedAt: 1000, manual: false
  }];
  routes["https://api.github.com/repos/"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    if (url === "https://api.github.com/repos/ocf/oj-timer" && method === "GET") {
      return { full_name: "ocf/oj-timer", default_branch: "main", private: true };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/contents/oj-timer-sync.json?ref=main" && method === "GET") {
      return JSON.stringify(remotePayload);
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/ref/heads/main" && method === "GET") {
      return { object: { sha: "head-1" } };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/commits/head-1" && method === "GET") {
      return { tree: { sha: "base-tree" } };
    }
    if (url === "https://api.github.com/repos/ocf/oj-timer/git/blobs" && method === "POST") {
      return { __httpStatus: 500, message: "boom" };
    }
    return { __httpStatus: 500, message: "unexpected " + method + " " + url };
  };
  store = {
    settings: {}, history: deepCopy(localPayload), timers: {}, ui: {},
    sync: Object.assign(deepCopy(OJ.SYNC_DEFAULTS), { lastSummary: "旧摘要", lastSummaryData: { historyCount: 1 }, lastError: "旧错误" }),
    syncToken: ""
  };
  var res = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", provider: "repo", repo: "ocf/oj-timer" });
  ok("仓库上传失败返回 partial 并保留合并后的本地历史",
    res.ok === false && res.partial === true && res.code === "http-500" &&
    res.error.indexOf("GitHub 服务暂时不可用") >= 0 &&
    res.historyAdded === 1 && res.historyCount === 2 && store.history.length === 2,
    { result: res, local: store.history.length });
  ok("上传失败写入 lastError 但不覆盖摘要与绑定",
    store.sync.lastError.indexOf("GitHub 服务暂时不可用") >= 0 &&
    store.sync.lastSummary === "旧摘要" &&
    !!store.sync.lastSummaryData && store.sync.lastSummaryData.historyCount === 1 &&
    store.sync.provider === "gist" && store.sync.repo === "" && store.syncToken === "",
    { sync: store.sync, token: store.syncToken });
  delete routes["https://api.github.com/repos/"];
}

async function testRepoVisibilityAndErrors() {
  section("仓库同步：公开仓库与参数错误");
  var calls = [];
  var remotePayload = {
    app: "OJ Timer", kind: "sync", version: OJ.SYNC_VERSION, current: "",
    timers: [], history: [], deletedHistory: [], deletedTimers: [],
    settings: OJ.sanitizeSettings({}), settingsUpdatedAt: 0,
    clistRatings: { version: 1, entries: {} }
  };
  routes["https://api.github.com/repos/"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({ url: url, method: method });
    if (url === "https://api.github.com/repos/ocf/public-repo" && method === "GET") {
      return { full_name: "ocf/public-repo", default_branch: "main", private: false };
    }
    if (url === "https://api.github.com/repos/ocf/public-repo/contents/oj-timer-sync.json?ref=main" && method === "GET") {
      return JSON.stringify(remotePayload);
    }
    if (url === "https://api.github.com/repos/ocf/missing" && method === "GET") {
      return { __httpStatus: 404, message: "Not Found" };
    }
    return { __httpStatus: 500, message: "unexpected " + method + " " + url };
  };
  store = { settings: {}, history: [], timers: {}, ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "" };
  var pub = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", provider: "repo", repo: "ocf/public-repo" });
  ok("公开仓库照常同步且无 public-repo 拒绝",
    pub.ok === true && pub.code !== "public-repo" && pub.provider === "repo" &&
    pub.repo === "ocf/public-repo" && pub.skippedPatch === true,
    pub);
  ok("公开仓库同步成功保存 provider/repo/Token",
    store.sync.provider === "repo" && store.sync.repo === "ocf/public-repo" && store.syncToken === "tok",
    { sync: store.sync, token: store.syncToken });

  calls.length = 0;
  var badRepo = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", provider: "repo", repo: "https://github.com/../x/y" });
  ok("无效仓库地址返回 repo-invalid",
    badRepo.ok === false && badRepo.code === "repo-invalid" &&
    badRepo.error.indexOf("仓库地址格式不正确") >= 0, badRepo);
  ok("无效仓库地址不请求 GitHub", calls.length === 0, calls.length);

  var missingRepo = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", provider: "repo", repo: "" });
  ok("缺少仓库地址返回明确错误",
    missingRepo.ok === false && missingRepo.code === "repo-invalid" && calls.length === 0, missingRepo);

  store.syncToken = "";
  store.sync.provider = "gist";
  store.sync.repo = "";
  var noToken = await send({ type: OJ.Msg.SYNC_RUN, token: "", provider: "repo", repo: "ocf/oj-timer" });
  ok("缺少 Token 返回 token 错误且不请求 GitHub",
    noToken.ok === false && noToken.code === "token" &&
    noToken.error.indexOf("请先填写 GitHub Token") >= 0 && calls.length === 0, noToken);

  var missingRepoRemote = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", provider: "repo", repo: "ocf/missing" });
  ok("仓库 404 返回明确错误",
    missingRepoRemote.ok === false && missingRepoRemote.code === "http-404" &&
    missingRepoRemote.error.indexOf("仓库不存在或无权访问") >= 0, missingRepoRemote);
  ok("仓库 404 不写绑定或保存 Token",
    store.sync.provider === "gist" && store.sync.repo === "" && store.syncToken === "",
    { sync: store.sync, token: store.syncToken });
  delete routes["https://api.github.com/repos/"];
}

async function testSyncProviderDispatch() {
  section("跨设备同步：存储方式切换、自动同步与断开");
  var saved0 = {
    gistId: "g1", gistUrl: "https://gist.github.com/u/g1", repo: "ocf/oj-timer",
    lastSyncAt: 100, lastError: "err", lastSummary: "sum", lastSummaryData: { historyCount: 2 },
    nextSyncAt: 555, settingsUpdatedAt: 0
  };
  store = {
    settings: { autoSyncMinutes: 15 }, history: [], timers: {}, ui: {},
    sync: Object.assign(deepCopy(OJ.SYNC_DEFAULTS), deepCopy(saved0)), syncToken: "tok"
  };
  var switched = await send({ type: OJ.Msg.SYNC_SET_PROVIDER, provider: "repo" });
  ok("切换存储方式保存 provider 并清空共享结果",
    switched.ok === true && switched.provider === "repo" &&
    store.sync.provider === "repo" &&
    store.sync.lastSyncAt === 0 && store.sync.lastError === "" &&
    store.sync.lastSummary === "" && store.sync.lastSummaryData === null,
    { result: switched, sync: store.sync });
  ok("切换存储方式保留另一方式绑定与闹钟时间",
    store.sync.gistId === "g1" && store.sync.gistUrl === "https://gist.github.com/u/g1" &&
    store.sync.repo === "ocf/oj-timer" && store.sync.nextSyncAt === 555,
    store.sync);
  ctx.syncInFlight = true;
  var busy = await send({ type: OJ.Msg.SYNC_SET_PROVIDER, provider: "gist" });
  ok("同步进行中切换存储方式返回 busy",
    busy.ok === false && busy.code === "busy" &&
    busy.error.indexOf("同步进行中，请稍后再切换") >= 0 && store.sync.provider === "repo", busy);
  ctx.syncInFlight = false;

  store.sync.provider = "repo";
  store.sync.repo = "";
  store.sync.gistId = "g1";
  store.settings.autoSyncMinutes = 15;
  var noRepo = await ctx.autoSync();
  ok("仓库未绑定时自动同步跳过 no-repo", !!noRepo && noRepo.skipped === "no-repo", noRepo);
  store.sync.provider = "gist";
  store.sync.gistId = "";
  store.sync.repo = "ocf/oj-timer";
  var noGist = await ctx.autoSync();
  ok("Gist 未绑定时自动同步跳过 no-gist", !!noGist && noGist.skipped === "no-gist", noGist);

  store = {
    settings: {}, history: [], timers: {}, ui: {},
    sync: Object.assign(deepCopy(OJ.SYNC_DEFAULTS), {
      provider: "repo", repo: "ocf/oj-timer", gistId: "g1", gistUrl: "https://gist.github.com/u/g1",
      lastSyncAt: 100, lastError: "err", lastSummary: "sum", lastSummaryData: { historyCount: 2 }, nextSyncAt: 123
    }), syncToken: "tok"
  };
  var offRepo = await send({ type: OJ.Msg.SYNC_DISCONNECT, provider: "repo" });
  ok("断开仓库只清仓库绑定与共享状态",
    offRepo.ok === true && store.sync.provider === "repo" && store.sync.repo === "" &&
    store.sync.gistId === "g1" && store.sync.gistUrl === "https://gist.github.com/u/g1" &&
    store.sync.lastSyncAt === 0 && store.sync.lastError === "" &&
    store.sync.lastSummary === "" && store.sync.lastSummaryData === null &&
    store.sync.nextSyncAt === 0 && store.syncToken === "",
    { result: offRepo, sync: store.sync, token: store.syncToken });

  store.sync.provider = "gist";
  store.sync.repo = "ocf/oj-timer";
  store.sync.gistId = "g1";
  store.sync.gistUrl = "https://gist.github.com/u/g1";
  store.sync.lastSyncAt = 100;
  store.syncToken = "tok";
  var offGist = await send({ type: OJ.Msg.SYNC_DISCONNECT });
  ok("旧消息断开 Gist 保留仓库绑定",
    offGist.ok === true && store.sync.provider === "gist" &&
    store.sync.gistId === "" && store.sync.gistUrl === "" &&
    store.sync.repo === "ocf/oj-timer" && store.syncToken === "",
    { result: offGist, sync: store.sync, token: store.syncToken });
}

async function testClistGistSync() {
  section("跨设备同步：clist 难度缓存合并与 Gist 同步");
  var loc = {
    version: 1,
    entries: {
      "cf:1A": { url: "https://codeforces.com/problemset/problem/1/A", rating: 1500, status: "rated", fetchedAt: 100 },
      "atc:x": { url: "https://atcoder.jp/contests/x/tasks/x_a", rating: null, status: "unrated", fetchedAt: 100 },
      "lg:1": { url: "https://www.luogu.com.cn/problem/P1001", rating: 1200, status: "rated", fetchedAt: 500 }
    }
  };
  var rem = {
    version: 1,
    entries: {
      "cf:1A": { url: "https://codeforces.com/problemset/problem/1/A", rating: 1600, status: "rated", fetchedAt: 200 },
      "atc:x": { url: "https://atcoder.jp/contests/x/tasks/x_a", rating: 1400, status: "rated", fetchedAt: 100 },
      "cf:1B": { url: "https://codeforces.com/problemset/problem/1/B", rating: 1300, status: "rated", fetchedAt: 150 },
      "bad": { url: "", rating: null, status: "weird", fetchedAt: 0 }
    }
  };
  var cm = OJ.mergeSyncClistRatings(loc, rem);
  ok("同步合并难度缓存：较新胜出、同时间 rated 优先",
    cm.ratings.entries["cf:1A"].rating === 1600 &&
    cm.ratings.entries["atc:x"].rating === 1400 &&
    cm.ratings.entries["lg:1"].rating === 1200 &&
    cm.ratings.entries["cf:1B"].rating === 1300 &&
    !cm.ratings.entries.bad && cm.added === 1 && cm.updated === 2 &&
    cm.invalid === 1 && cm.localCount === 3 && cm.remoteCount === 4, cm);
  ok("同步合并难度缓存：不修改输入",
    loc.entries["cf:1A"].rating === 1500 && loc.entries["atc:x"].status === "unrated", loc);
  var oldTie = OJ.mergeSyncClistRatings(rem, {
    version: 1,
    entries: { "cf:1A": { url: "https://codeforces.com/problemset/problem/1/A", rating: 1500, status: "rated", fetchedAt: 200 } }
  });
  ok("同步合并难度缓存：同时间 rated 保留本地并跳过远端",
    oldTie.ratings.entries["cf:1A"].rating === 1600 && oldTie.skipped === 1 && oldTie.updated === 0, oldTie);
  var many = { version: 1, entries: {} };
  for (var mi = 0; mi < 5000; mi++) {
    many.entries["old:" + mi] = { url: "https://example.com/p/" + mi, rating: 1000, status: "rated", fetchedAt: mi + 1 };
  }
  var capped = OJ.mergeSyncClistRatings(many, {
    version: 1,
    entries: { "new:1": { url: "https://example.com/new", rating: 1900, status: "rated", fetchedAt: 9999999 } }
  });
  ok("同步合并难度缓存：按更新时间保留最新 5000 条",
    Object.keys(capped.ratings.entries).length === 5000 && capped.ratings.entries["new:1"] &&
    !capped.ratings.entries["old:0"] && capped.ratings.entries["old:1"], Object.keys(capped.ratings.entries).length);

  var calls = [];
  var remotePayload = {
    app: "OJ Timer", kind: "sync", version: 1, history: [], timers: [],
    clistRatings: {
      version: 1,
      entries: {
        "cf:1A": rem.entries["cf:1A"],
        "cf:1B": rem.entries["cf:1B"],
        "atc:x": rem.entries["atc:x"]
      }
    }
  };
  routes["https://api.github.com/gists"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({ url: url, method: method, body: opt && opt.body });
    if (method === "POST") return { id: "gist-new", html_url: "https://gist.github.com/u/gist-new", public: false };
    if (method === "GET") {
      return {
        id: "g1", public: false, html_url: "https://gist.github.com/u/g1",
        files: { "oj-timer-sync.json": { content: JSON.stringify(remotePayload) } }
      };
    }
    if (method === "PATCH") return { id: "g1" };
    return {};
  };
  store = {
    settings: {}, history: [], timers: {}, ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "tok",
    clistRatings: deepCopy(loc),
    clistConfig: { enabled: true, username: "alice", apiKey: "secret-key" },
    clistRuntime: { lastRequestAt: 123, backoffUntil: 0, authFailed: false, lastError: "" }
  };
  var created = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "" });
  var postCall = calls.filter(function (c) { return c.method === "POST"; })[0];
  var postedPayload = postCall && JSON.parse(postCall.body).files["oj-timer-sync.json"].content;
  var posted = postedPayload && JSON.parse(postedPayload);
  ok("创建 Gist 包含本机难度缓存且不含凭据",
    created.ok === true && posted && posted.clistRatings &&
    posted.clistRatings.entries["cf:1A"].rating === 1500 &&
    posted.clistRatings.entries["atc:x"].status === "unrated" &&
    postedPayload.indexOf("secret-key") === -1 &&
    postedPayload.indexOf("clistConfig") === -1 &&
    postedPayload.indexOf("clistRuntime") === -1,
    posted && { clist: !!posted.clistRatings, text: postedPayload && postedPayload.slice(0, 120) });

  calls.length = 0;
  var synced = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  var patchCall = calls.filter(function (c) { return c.method === "PATCH"; })[0];
  var patchPayload = patchCall && JSON.parse(patchCall.body).files["oj-timer-sync.json"].content;
  var patch = patchPayload && JSON.parse(patchPayload);
  ok("已有 Gist 合并难度缓存并回写",
    synced.ok === true && synced.clistAdded === 1 && synced.clistUpdated === 2 &&
    synced.clistInvalid === 0 &&
    store.clistRatings.entries["cf:1A"].rating === 1600 &&
    store.clistRatings.entries["atc:x"].rating === 1400 &&
    store.clistRatings.entries["lg:1"].rating === 1200 &&
    store.clistRatings.entries["cf:1B"].rating === 1300 &&
    patch && patch.clistRatings && patch.clistRatings.entries["cf:1A"].rating === 1600 &&
    patchPayload.indexOf("secret-key") === -1 && patchPayload.indexOf("clistConfig") === -1,
    synced);
  ok("同步后保留本地 clist 凭据与运行状态",
    store.clistConfig.apiKey === "secret-key" && store.clistConfig.username === "alice" &&
    store.clistRuntime.lastRequestAt === 123, { config: store.clistConfig, runtime: store.clistRuntime });

  calls.length = 0;
  remotePayload = { app: "OJ Timer", kind: "sync", version: 1, history: [], timers: [] };
  var oldSync = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  var oldPatchCall = calls.filter(function (c) { return c.method === "PATCH"; })[0];
  var oldPatch = oldPatchCall && JSON.parse(JSON.parse(oldPatchCall.body).files["oj-timer-sync.json"].content);
  ok("旧 Gist 缺少难度缓存时保留本地并补写",
    oldSync.ok === true && oldSync.clistAdded === 0 && oldSync.clistUpdated === 0 &&
    oldPatch && oldPatch.clistRatings && oldPatch.clistRatings.entries["cf:1A"].rating === 1600 &&
    store.clistRatings.entries["lg:1"].rating === 1200, oldSync);
  delete routes["https://api.github.com/gists"];
}

async function testAnalysisExportData() {
  section("导出分析数据：统计、分析结果、逐条记录与设置入口");
  ok("分析数据导出辅助函数已导出", typeof OJ.analysisExportData === "function", typeof OJ.analysisExportData);
  if (typeof OJ.analysisExportData !== "function") return;
  var now = 1700000000000;
  var hour = 3600000;
  var day = 86400000;
  var history = [
    { key: "cf:new", platform: "codeforces", pid: "1A", title: "A. New", url: "https://codeforces.com/problemset/problem/1/A", durationMs: 3600000, acAt: now - hour, updatedAt: now - hour, manual: false },
    { key: "atc:1", platform: "atcoder", pid: "abc350_c", title: "C - Sort", url: "https://atcoder.jp/contests/abc350/tasks/abc350_c", durationMs: 1800000, acAt: now - 2 * day, updatedAt: now - 2 * day, manual: false },
    { key: "cf:old", platform: "codeforces", pid: "1B", title: "B. Old", url: "https://codeforces.com/problemset/problem/1/B", durationMs: 7200000, acAt: now - 60 * day, updatedAt: now - 60 * day, manual: true },
    { key: "cf:future", platform: "codeforces", pid: "1C", title: "Future", durationMs: 1000, acAt: now + hour, updatedAt: now }
  ];
  var ratings = { version: 1, entries: {
    "cf:new": { url: "https://codeforces.com/problemset/problem/1/A", rating: 1600, status: "rated", fetchedAt: now },
    "atc:1": { url: "https://atcoder.jp/contests/abc350/tasks/abc350_c", rating: null, status: "unrated", fetchedAt: now },
    "cf:old": { url: "https://codeforces.com/problemset/problem/1/B", rating: 1500, status: "rated", fetchedAt: now }
  } };
  var p7 = OJ.analysisExportData(history, ratings, { minutes: 10080, now: now, appVersion: "1.12.0" });
  ok("分析数据导出格式与范围元数据",
    p7.app === "OJ Timer" && p7.kind === "analysis-data" && p7.version === 1 && p7.appVersion === "1.12.0" &&
    p7.exportedAt === new Date(now).toISOString() && p7.range.minutes === 10080 &&
    p7.range.from === new Date(now - 7 * day).toISOString() && p7.range.to === p7.exportedAt &&
    Object.keys(p7).sort().join(",") === "analysis,app,appVersion,exportedAt,kind,range,records,stats,version", p7);
  ok("分析数据导出只含窗口内记录并附带难度评分",
    p7.records.length === 2 && p7.records[0].key === "cf:new" && p7.records[0].rating === 1600 &&
    p7.records[1].key === "atc:1" && p7.records[1].rating === null &&
    p7.records[0].acAt === new Date(now - hour).toISOString() && p7.records[0].acAtMs === now - hour &&
    p7.records[0].durationMs === 3600000 && p7.records[0].manual === false &&
    p7.records[0].title === "A. New" && p7.records[0].url === "https://codeforces.com/problemset/problem/1/A" &&
    Object.keys(p7.records[0]).sort().join(",") === "acAt,acAtMs,durationMs,key,manual,pid,platform,rating,title,updatedAt,url", p7.records);
  ok("分析数据导出统计只反映所选时间窗且不含空分桶",
    p7.stats.acs === 2 && p7.stats.problems === 2 && p7.stats.totalMs === 5400000 && p7.stats.avgMs === 2700000 &&
    p7.stats.byPlatform.length === 2 &&
    p7.stats.buckets.length > 0 && p7.stats.buckets.every(function (b) { return b.count > 0 || b.ms > 0; }) &&
    p7.stats.buckets.reduce(function (n, b) { return n + b.count; }, 0) === 2 &&
    Object.keys(p7.stats).sort().join(",") === "acs,avgMs,buckets,byPlatform,problems,totalMs,unit", p7.stats);
  var a7 = p7.analysis || {};
  ok("分析数据导出包含预计算的数据分析",
    a7.activeDays === 2 && a7.avgAcsPerActiveDay === 1 && a7.avgMsPerActiveDay === 2700000 &&
    a7.firstAcAt === new Date(now - 2 * day).toISOString() && a7.lastAcAt === new Date(now - hour).toISOString() &&
    Array.isArray(a7.platforms) && a7.platforms.length === 2 &&
    a7.platforms[0].platform === "codeforces" && a7.platforms[0].acs === 1 && a7.platforms[0].sharePct === 50 &&
    a7.platforms[0].totalMs === 3600000 && a7.platforms[0].avgMs === 3600000 &&
    a7.platforms[1].platform === "atcoder" && a7.platforms[1].sharePct === 50 && a7.platforms[1].avgMs === 1800000 &&
    a7.difficulty.rated === 1 && a7.difficulty.unrated === 1 && a7.difficulty.avgRating === 1600 &&
    a7.difficulty.tiers.length === 1 && a7.difficulty.tiers[0].tier === "blue" && a7.difficulty.tiers[0].count === 1 &&
    a7.highlights.fastest.key === "atc:1" && a7.highlights.slowest.key === "cf:new" &&
    a7.highlights.busiestBucket.count === 1 && a7.highlights.busiestDay.count === 1 &&
    a7.highlights.topPlatform.platform === "codeforces", a7);
  var pAll = OJ.analysisExportData(history, ratings, { minutes: null, now: now });
  ok("分析数据导出全部时间范围包含旧记录并排除未来记录",
    pAll.range.minutes === null && pAll.range.from === null && pAll.records.length === 3 &&
    pAll.records[2].key === "cf:old" && pAll.records[2].rating === 1500 && pAll.stats.acs === 3 &&
    pAll.stats.buckets.every(function (b) { return b.count > 0 || b.ms > 0; }) &&
    pAll.analysis.activeDays === 3 && pAll.analysis.difficulty.rated === 2 && pAll.analysis.difficulty.avgRating === 1550 &&
    pAll.analysis.highlights.slowest.key === "cf:old", pAll.range);
  var text = JSON.stringify(p7);
  ok("分析数据导出不含提示词、设置或凭据字段",
    !/"(prompt|instructions|settings|apiKey|token)"/i.test(text) &&
    !Object.prototype.hasOwnProperty.call(p7, "prompt") && !Object.prototype.hasOwnProperty.call(p7, "settings"), text);

  var readFile = function (name) { return fs.readFileSync(path.join(root, name), "utf8"); };
  var popupHtml = readFile("popup.html");
  var backupJs = readFile("popup-backup.js");
  var popupJsSrc = readFile("popup.js");
  var analysisSelect = /<select id="analysisExportSince"[^>]*>([\s\S]*?)<\/select>/.exec(popupHtml);
  var analysisOptionsHtml = analysisSelect ? analysisSelect[1] : "";
  var optionRe = /<option value="(10080|20160|43200|86400|129600|262800|525600|all)"/g;
  var options = [];
  var om;
  while ((om = optionRe.exec(analysisOptionsHtml))) options.push(om[1]);
  ok("分析数据导出提供独立时间范围下拉",
    popupHtml.indexOf('id="analysisExportSince"') >= 0 &&
    options.join(",") === "10080,20160,43200,86400,129600,262800,525600,all" &&
    /<option value="10080" selected/.test(analysisOptionsHtml), options);
  ok("分析数据导出入口与按钮接线完整",
    ["导出分析数据", "下载分析数据", "复制分析数据", "60 天", "90 天"].every(function (key) {
      return popupHtml.indexOf('data-i18n="' + key + '"') >= 0;
    }) &&
    popupHtml.indexOf('id="exportAnalysis"') >= 0 && popupHtml.indexOf('id="copyAnalysis"') >= 0 &&
    backupJs.indexOf("OJ.analysisExportData") >= 0 && backupJs.indexOf("clistRatings") >= 0 &&
    backupJs.indexOf("oj-timer-analysis-") >= 0 &&
    popupJsSrc.indexOf('$("exportAnalysis").addEventListener("click", exportAnalysisData)') >= 0 &&
    popupJsSrc.indexOf('$("copyAnalysis").addEventListener("click", copyAnalysisData)') >= 0);
}

async function testAutoSyncAlarm() {
  section("自动同步闹钟");
  alarms = {};
  store = { settings: {}, history: [], timers: {}, ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "" };
  await new Promise(function (resolve) { setTimeout(resolve, 0); });

  var before = Date.now();
  var saved = await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { autoSyncMinutes: 15 } });
  ok("保存 15 分钟设置成功", saved.ok === true && store.settings.autoSyncMinutes === 15, saved);
  ok("创建 15 分钟自动同步闹钟",
    alarms["oj-sync"] && alarms["oj-sync"].periodInMinutes === 15, alarms["oj-sync"]);
  ok("安排约 15 分钟后的下次同步",
    store.sync.nextSyncAt >= before + 14 * 60000 &&
    store.sync.nextSyncAt <= Date.now() + 15 * 60000 + 5000, store.sync.nextSyncAt);

  var scheduled = alarms["oj-sync"].scheduledTime;
  await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { autoSyncMinutes: 15 } });
  ok("同周期重复保存不重置闹钟", alarms["oj-sync"].scheduledTime === scheduled, alarms["oj-sync"]);

  await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { autoSyncMinutes: 30 } });
  ok("改间隔会重建闹钟", alarms["oj-sync"].periodInMinutes === 30 &&
    alarms["oj-sync"].scheduledTime > scheduled, alarms["oj-sync"]);

  await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { autoSyncMinutes: 0 } });
  ok("关闭自动同步会清除闹钟", !alarms["oj-sync"], alarms["oj-sync"]);
  ok("关闭自动同步会清空下次时间", store.sync.nextSyncAt === 0, store.sync.nextSyncAt);

  var imported = await send({ type: OJ.Msg.SETTINGS_IMPORT, settings: { autoSyncMinutes: 5 } });
  ok("导入 5 分钟设置后创建闹钟", imported.ok === true &&
    alarms["oj-sync"] && alarms["oj-sync"].periodInMinutes === 5, alarms["oj-sync"]);

  store.sync.nextSyncAt = 123;
  alarms["oj-sync"] = { name: "oj-sync", periodInMinutes: 5, scheduledTime: 456 };
  await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { autoSyncMinutes: 5 } });
  ok("已有闹钟时用 scheduledTime 校准下次时间", store.sync.nextSyncAt === 456, store.sync.nextSyncAt);
}

async function testAutoGistSync() {
  section("自动同步执行");
  alarms = {};
  var calls = [];
  var slowPatch = false;
  routes["https://api.github.com/gists"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({ url: url, method: method, body: opt && opt.body });
    if (method === "GET") {
      return { id: "g1", public: false, html_url: "https://gist.github.com/u/g1",
        files: { "oj-timer-sync.json": { content: JSON.stringify({ app: "OJ Timer", kind: "sync", version: 1, timers: [], history: [] }) } } };
    }
    if (method === "PATCH") {
      if (slowPatch) return new Promise(function (resolve) { setTimeout(function () { resolve({ id: "g1" }); }, 20); });
      return { id: "g1" };
    }
    return {};
  };

  store = { settings: { autoSyncMinutes: 15 }, history: [], timers: {}, ui: {},
    sync: { gistId: "g1", gistUrl: "", lastSyncAt: 0, lastError: "keep", lastSummary: "", nextSyncAt: 0 },
    syncToken: "" };
  calls.length = 0;
  var skippedToken = await alarmListener({ name: "oj-sync" });
  ok("无 Token 时自动同步跳过", skippedToken && skippedToken.skipped === "no-token", skippedToken);
  ok("无 Token 跳过不请求 GitHub", calls.length === 0, calls);
  ok("无 Token 跳过不写 lastError", store.sync.lastError === "keep", store.sync.lastError);

  store.sync.gistId = "";
  calls.length = 0;
  var skippedGist = await alarmListener({ name: "oj-sync" });
  ok("无 Gist 时自动同步跳过", skippedGist && skippedGist.skipped === "no-gist", skippedGist);
  ok("无 Gist 跳过不请求 GitHub", calls.length === 0, calls);

  store.sync.gistId = "g1";
  store.syncToken = "tok";
  store.settings.autoSyncMinutes = 0;
  calls.length = 0;
  var disabled = await alarmListener({ name: "oj-sync" });
  ok("关闭时自动同步跳过", disabled && disabled.skipped === "disabled", disabled);
  ok("关闭时自动同步不请求 GitHub", calls.length === 0, calls);

  store.settings.autoSyncMinutes = 15;
  store.sync.nextSyncAt = 0;
  calls.length = 0;
  var auto = await alarmListener({ name: "oj-sync" });
  ok("有 Token 和 Gist 时自动同步执行", auto && auto.ok === true, auto);
  ok("自动同步 PATCH 回写", calls.some(function (c) { return c.method === "PATCH"; }), calls);
  ok("自动同步更新 lastSyncAt", store.sync.lastSyncAt > 0, store.sync.lastSyncAt);
  ok("自动同步刷新 nextSyncAt", store.sync.nextSyncAt > Date.now() + 14 * 60000, store.sync.nextSyncAt);
  var patch = calls.filter(function (c) { return c.method === "PATCH"; })[0];
  ok("PATCH 内容不含 nextSyncAt", patch && patch.body.indexOf("nextSyncAt") === -1, patch && patch.body);

  store.syncToken = "tok";
  store.sync.nextSyncAt = 1000;
  store.settings.autoSyncMinutes = 15;
  var manual = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  ok("手动同步成功", manual && manual.ok === true, manual);
  ok("手动同步重新安排下一次", store.sync.nextSyncAt > Date.now() + 14 * 60000, store.sync.nextSyncAt);
  ok("手动同步刷新闹钟周期", alarms["oj-sync"] && alarms["oj-sync"].periodInMinutes === 15, alarms["oj-sync"]);

  slowPatch = true;
  calls.length = 0;
  var first = send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  var second = send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  var pair = await Promise.all([first, second]);
  var busy = pair.filter(function (r) { return r && r.code === "busy"; });
  ok("并发同步只有一个执行", pair.filter(function (r) { return r && r.ok === true; }).length === 1, pair);
  ok("并发同步另一个返回 busy", busy.length === 1 && /同步正在进行中/.test(busy[0].error), pair);
  ok("并发 busy 不产生第二次 PATCH",
    calls.filter(function (c) { return c.method === "PATCH"; }).length === 1, calls);
  slowPatch = false;

  delete routes["https://api.github.com/gists"];
}

async function testSyncDropsTimerAcceptedElsewhere() {
  section("跨设备同步：远端 AC 后清理本地旧计时器");
  var stale = {
    key: "cf:1A", platform: "codeforces", pid: "1A", title: "A", url: "",
    status: "running", startedAt: 1000, accumulatedMs: 0,
    createdAt: 1000, updatedAt: 1000, attempts: 1
  };
  var retry = {
    key: "cf:1B", platform: "codeforces", pid: "1B", title: "B", url: "",
    status: "running", startedAt: 3000, accumulatedMs: 0,
    createdAt: 3000, updatedAt: 3000, attempts: 1
  };
  var remoteHistory = [
    { key: "cf:1A", platform: "codeforces", pid: "1A", title: "A", durationMs: 2000, acAt: 2000, updatedAt: 2000 },
    { key: "cf:1B", platform: "codeforces", pid: "1B", title: "B", durationMs: 2000, acAt: 2000, updatedAt: 2000 },
    { key: "cf:1C", platform: "codeforces", pid: "1C", title: "C", durationMs: 2000, acAt: 2000, updatedAt: 2000 }
  ];
  var remoteStale = {
    key: "cf:1C", platform: "codeforces", pid: "1C", title: "C",
    status: "paused", elapsedMs: 1500, createdAt: 1000, updatedAt: 1000
  };
  var remotePayload = {
    app: "OJ Timer", kind: "sync", version: 2, current: "",
    timers: [remoteStale], history: remoteHistory, deletedHistory: []
  };
  store = {
    settings: {}, history: [], timers: { "cf:1A": stale, "cf:1B": retry },
    ui: {}, sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "tok", deletedHistory: []
  };
  routes["https://api.github.com/gists"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    if (method === "GET") {
      return {
        id: "g1", public: false, html_url: "https://gist.github.com/u/g1",
        files: { "oj-timer-sync.json": { content: JSON.stringify(remotePayload) } }
      };
    }
    if (method === "PATCH") return { id: "g1" };
    return {};
  };
  var synced = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  ok("远端 AC 清理 AC 之前开始的本地计时器",
    !store.timers["cf:1A"] && store.history.some(function (h) { return h.key === "cf:1A"; }),
    store.timers);
  ok("远端 AC 不清理 AC 之后重新开始的计时器",
    store.timers["cf:1B"] && store.timers["cf:1B"].status === "running", store.timers);
  ok("远端残留的旧计时器同样被清理",
    !store.timers["cf:1C"], store.timers);
  ok("同步统计报告清理数量与最终活动计时器数",
    synced.timersRemoved === 2 && synced.timerCount === 1, synced);
  delete routes["https://api.github.com/gists"];
}

async function testGistSyncAliasCleanup() {
  section("跨设备同步：远端别名计时器并入本地已完成题");
  var doneA = {
    key: "cf:2187A", platform: "codeforces", pid: "2187A", contestId: "2187",
    index: "A", nativeId: "2187A", title: "A. Restricted Sorting", status: "ac",
    accumulatedMs: 5540000, durationMs: 5540000, acAt: 5550000, createdAt: 1000, updatedAt: 5550000
  };
  var doneHistory = {
    key: "cf:2187A", platform: "codeforces", pid: "2187A",
    title: "A. Restricted Sorting", durationMs: 5540000, acAt: 5550000, updatedAt: 5550000
  };
  var aliasStore = {
    v: 1, listAt: 0, contests: {}, probs: {},
    map: { "cf:2188C": "cf:2187A" }
  };
  var remoteC = {
    key: "cf:2188C", platform: "codeforces", pid: "2188C",
    title: "C. Restricted Sorting", status: "paused", accumulatedMs: 3200000,
    createdAt: 900, updatedAt: 900
  };
  var remotePayload = {
    app: "OJ Timer", kind: "sync", version: 2, current: "cf:2188C",
    timers: [remoteC], history: [], deletedHistory: []
  };
  var calls = [];
  routes["https://api.github.com/gists"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({ method: method, body: opt && opt.body });
    if (method === "GET") {
      return {
        id: "g1", public: false, html_url: "https://gist.github.com/u/g1",
        files: { "oj-timer-sync.json": { content: JSON.stringify(remotePayload) } }
      };
    }
    if (method === "PATCH") return { id: "g1" };
    return {};
  };

  /* 绕过消息入口直接跑自动同步，模拟闹钟在 aliasState 尚未加载时唤醒。 */
  ctx.aliasState = null;
  ctx.aliasLoading = null;
  ctx.aliasReconciled = false;
  store = {
    settings: { autoSyncMinutes: 15 }, history: [doneHistory],
    timers: { "cf:2187A": doneA },
    ui: { current: { key: "cf:2187A", platform: "codeforces", pid: "2187A", title: "A. Restricted Sorting" } },
    sync: Object.assign({}, deepCopy(OJ.SYNC_DEFAULTS), { gistId: "g1" }),
    syncToken: "tok", deletedHistory: [], ojAlias: deepCopy(aliasStore)
  };
  calls.length = 0;
  var auto = await ctx.autoGistSync();
  ok("自动同步在未加载别名表时也能加载并完成", auto && auto.ok === true, auto);
  ok("远端别名计时器并入本地已完成题后不再残留",
    !store.timers["cf:2188C"] && store.timers["cf:2187A"] &&
    store.timers["cf:2187A"].status === "ac" && store.timers["cf:2187A"].accumulatedMs === 5540000,
    store.timers);
  ok("别名合并统计与最终进行中数量正确",
    auto && auto.timersRemoved === 1 && auto.timerCount === 0, auto);
  ok("别名远端当前题不会覆盖本地已完成题",
    store.ui.current && store.ui.current.key === "cf:2187A" && auto.currentApplied === false,
    { current: store.ui.current, currentApplied: auto && auto.currentApplied });
  var patch = calls.filter(function (c) { return c.method === "PATCH"; })[0];
  var content = patch && JSON.parse(patch.body).files["oj-timer-sync.json"].content;
  ok("回写内容不再包含别名计时器",
    content && content.indexOf("cf:2188C") === -1 && content.indexOf("cf:2187A") !== -1,
    content && content.slice(0, 200));
  ok("同步后别名表已加载并标记为已对齐",
    ctx.aliasCanonical("cf:2188C") === "cf:2187A" && ctx.aliasReconciled === true,
    { canonical: ctx.aliasCanonical("cf:2188C"), reconciled: ctx.aliasReconciled });

  section("跨设备同步：别名计时器不会在已 AC 的历史下复活");
  ctx.aliasState = null;
  ctx.aliasLoading = null;
  ctx.aliasReconciled = false;
  store = {
    settings: { autoSyncMinutes: 15 }, history: [deepCopy(doneHistory)], timers: {},
    ui: {}, sync: Object.assign({}, deepCopy(OJ.SYNC_DEFAULTS), { gistId: "g1" }),
    syncToken: "tok", deletedHistory: [], ojAlias: deepCopy(aliasStore)
  };
  calls.length = 0;
  var revived = await ctx.autoGistSync();
  ok("别名计时器在本地 AC 之后被清理",
    revived && revived.ok === true && Object.keys(store.timers).length === 0,
    { result: revived, timers: store.timers });
  ok("清理统计报告该别名计时器",
    revived && revived.timersRemoved === 1 && revived.timerCount === 0, revived);
  ok("历史记录保持 canonical key",
    store.history.length === 1 && store.history[0].key === "cf:2187A", store.history);

  ctx.aliasState = ctx.aliasNormalize(null);
  ctx.aliasLoading = null;
  ctx.aliasReconciled = false;
  delete store.ojAlias;
  delete routes["https://api.github.com/gists"];
}

async function testTimerTombstoneSync() {
  section("跨设备同步：计时器删除墓碑与别名迁移");
  var now0 = 9000;
  var activeBase = {
    platform: "codeforces", pid: "3000A", contestId: "3000", index: "A",
    nativeId: "3000A", title: "A. Old", url: "", status: "paused",
    accumulatedMs: 100, createdAt: 1000, updatedAt: 2000
  };
  var staleTimer = Object.assign({}, activeBase, { key: "cf:3000A" });
  var tm = OJ.mergeSyncTimers({ "cf:3000A": deepCopy(staleTimer) }, [], now0, [], [{ key: "cf:3000A", deletedAt: 3000 }]);
  ok("远端墓碑能清掉本地更旧的活动计时器",
    !tm.timers["cf:3000A"] && tm.removed === 1 && tm.deletedTimers.length === 1 &&
    tm.deletedTimers[0].key === "cf:3000A", tm);
  var tmRemote = OJ.mergeSyncTimers({}, [staleTimer], now0, [{ key: "cf:3000A", deletedAt: 3000 }], []);
  ok("远端更旧的活动计时器不会越过本地墓碑复活",
    !tmRemote.timers["cf:3000A"] && tmRemote.removed === 1 && tmRemote.deletedTimers.length === 1, tmRemote);
  var freshTimer = Object.assign({}, staleTimer, { createdAt: 4000, updatedAt: 4000, elapsedMs: 100 });
  var tmFresh = OJ.mergeSyncTimers({}, [freshTimer], now0, [{ key: "cf:3000A", deletedAt: 3000 }], []);
  ok("墓碑之后重新开始的计时器保留并清掉旧墓碑",
    tmFresh.timers["cf:3000A"] && tmFresh.timers["cf:3000A"].status === "paused" &&
    tmFresh.deletedTimers.length === 0 && tmFresh.added === 1 && tmFresh.removed === 0, tmFresh);

  var localTimer = deepCopy(staleTimer);
  var calls = [];
  var remotePayload = {
    app: "OJ Timer", kind: "sync", version: 4, current: "cf:3000a",
    timers: [{
      key: "cf:3000a", platform: "codeforces", pid: "3000a", contestId: "3000",
      index: "a", nativeId: "3000a", title: "A. Old", url: "",
      status: "paused", elapsedMs: 100, createdAt: 1000, updatedAt: 1000
    }],
    history: [], deletedHistory: [], deletedTimers: []
  };
  routes["https://api.github.com/gists"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({ method: method, body: opt && opt.body });
    if (method === "GET") {
      return {
        id: "g1", public: false, html_url: "https://gist.github.com/u/g1",
        files: { "oj-timer-sync.json": { content: JSON.stringify(remotePayload) } }
      };
    }
    if (method === "PATCH") return { id: "g1" };
    return {};
  };
  ctx.aliasState = ctx.aliasNormalize(null);
  ctx.aliasLoading = null;
  ctx.aliasReconciled = true;
  store = {
    settings: {}, history: [], timers: { "cf:3000A": localTimer }, ui: {},
    sync: Object.assign({}, deepCopy(OJ.SYNC_DEFAULTS), { gistId: "g1" }),
    syncToken: "tok", deletedHistory: [], deletedTimers: [], ojAlias: deepCopy(ctx.aliasState)
  };
  var removed = await send({ type: "action", key: "cf:3000A", action: "remove" });
  ok("删除活动计时器时写入 canonical 墓碑",
    removed.ok === true && !store.timers["cf:3000A"] &&
    (store.deletedTimers || []).length === 1 &&
    store.deletedTimers[0].key === "cf:3000A" && store.deletedTimers[0].deletedAt > 0,
    { removed: removed, timers: store.timers, deletedTimers: store.deletedTimers });
  calls.length = 0;
  var synced = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  ok("同步不会让远端别名旧 key 的计时器复活",
    synced.ok === true && !store.timers["cf:3000a"] && !store.timers["cf:3000A"] &&
    synced.timersRemoved === 1 && synced.timerCount === 0, { synced: synced, timers: store.timers });
  ok("别名墓碑迁移到 canonical key 并保持删除时间",
    (store.deletedTimers || []).length === 1 && store.deletedTimers[0].key === "cf:3000A" &&
    ctx.aliasCanonical("cf:3000a") === "cf:3000A",
    { deletedTimers: store.deletedTimers, canonical: ctx.aliasCanonical("cf:3000a") });
  var patchCall = calls.filter(function (c) { return c.method === "PATCH"; })[0];
  var patchContent = patchCall && JSON.parse(patchCall.body).files["oj-timer-sync.json"].content;
  var patchedPayload = patchContent && JSON.parse(patchContent);
  ok("同步回写包含墓碑且不含已删除计时器",
    patchedPayload && patchedPayload.timers.length === 0 &&
    patchedPayload.deletedTimers.some(function (d) { return d.key === "cf:3000A"; }) &&
    patchContent.indexOf("cf:3000a") === -1,
    patchedPayload && { timers: patchedPayload.timers, deletedTimers: patchedPayload.deletedTimers });

  var tombAt = store.deletedTimers[0].deletedAt;
  remotePayload = {
    app: "OJ Timer", kind: "sync", version: 4, current: "",
    timers: [{
      key: "cf:3000A", platform: "codeforces", pid: "3000A", contestId: "3000",
      index: "A", nativeId: "3000A", title: "A. Old", url: "",
      status: "paused", elapsedMs: 2000, createdAt: tombAt + 1000, updatedAt: tombAt + 1000
    }],
    history: [], deletedHistory: [], deletedTimers: []
  };
  calls.length = 0;
  var restarted = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  ok("墓碑之后重新开始的尝试会保留并清掉墓碑",
    restarted.ok === true && store.timers["cf:3000A"] &&
    store.timers["cf:3000A"].status === "paused" &&
    (store.deletedTimers || []).length === 0 && restarted.timerCount === 1,
    { restarted: restarted, timers: store.timers, deletedTimers: store.deletedTimers });

  section("跨设备同步：内容没有语义变化时不重复 PATCH");
  calls.length = 0;
  var postedPayload = null;
  routes["https://api.github.com/gists"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({ method: method, body: opt && opt.body });
    if (method === "POST") return { id: "g-new", public: false, html_url: "https://gist.github.com/u/g-new" };
    if (method === "GET") {
      return {
        id: "g-new", public: false, html_url: "https://gist.github.com/u/g-new",
        files: { "oj-timer-sync.json": { content: JSON.stringify(postedPayload) } }
      };
    }
    if (method === "PATCH") return { id: "g-new" };
    return {};
  };
  ctx.aliasState = ctx.aliasNormalize(null);
  ctx.aliasLoading = null;
  ctx.aliasReconciled = true;
  var pausedTimer = {
    key: "cf:3100B", platform: "codeforces", pid: "3100B", contestId: "3100",
    index: "B", nativeId: "3100B", title: "B. Sync", url: "https://codeforces.com/problemset/problem/3100/B",
    status: "paused", pausedBy: "sync", accumulatedMs: 1000, createdAt: 1000, updatedAt: 1000,
    attempts: 1, manualAc: false
  };
  store = {
    settings: {}, history: [], timers: { "cf:3100B": pausedTimer }, ui: {},
    sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "tok", deletedHistory: [], deletedTimers: [],
    ojAlias: deepCopy(ctx.aliasState)
  };
  var created = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "" });
  var postCall = calls.filter(function (c) { return c.method === "POST"; })[0];
  var postedBody = postCall && JSON.parse(postCall.body);
  postedPayload = postedBody && JSON.parse(postedBody.files["oj-timer-sync.json"].content);
  ok("创建 Gist 后会得到自己的同步内容",
    created.ok === true && created.created === true && postedPayload &&
    postedPayload.timers.length === 1 && postedPayload.timers[0].key === "cf:3100B",
    { created: created, posted: postedPayload });
  calls.length = 0;
  var noop = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g-new" });
  ok("GET 内容与合并结果语义相同则跳过 PATCH",
    noop.ok === true && noop.skippedPatch === true &&
    calls.filter(function (c) { return c.method === "GET"; }).length === 1 &&
    calls.filter(function (c) { return c.method === "PATCH"; }).length === 0,
    { noop: noop, calls: calls.map(function (c) { return c.method; }) });

  ctx.aliasState = ctx.aliasNormalize(null);
  ctx.aliasLoading = null;
  ctx.aliasReconciled = false;
  delete store.ojAlias;
  delete routes["https://api.github.com/gists"];
}

async function testDeletedHistorySync() {
  section("跨设备同步：删除 AC 后不会被远端历史复活");
  var base = { platform: "codeforces", pid: "2000A", title: "Gone", url: "https://codeforces.com/problemset/problem/2000/A" };
  var gone = Object.assign({}, base, { key: "cf:2000A", durationMs: 1000, acAt: 1000, updatedAt: 1000 });
  var keep = Object.assign({}, base, {
    pid: "2001B", title: "Keep", key: "cf:2001B",
    url: "https://codeforces.com/problemset/problem/2001/B", durationMs: 2000, acAt: 2000, updatedAt: 2000
  });
  store = {
    settings: {}, history: [gone, keep], timers: {}, ui: {},
    sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: "tok", deletedHistory: []
  };

  var removed = await send({ type: "removeHistory", key: gone.key, acAt: gone.acAt });
  ok("删除 AC 时写入本地墓碑",
    removed.ok === true && store.history.length === 1 &&
    (store.deletedHistory || []).some(function (d) { return d.key === gone.key && d.acAt === gone.acAt; }),
    { removed: removed, deletedHistory: store.deletedHistory });

  var calls = [];
  var remotePayload = {
    app: "OJ Timer", kind: "sync", version: 2, current: "", timers: [],
    history: [gone, keep], deletedHistory: []
  };
  routes["https://api.github.com/gists"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({ method: method, body: opt && opt.body });
    if (method === "GET") {
      return {
        id: "g1", public: false, html_url: "https://gist.github.com/u/g1",
        files: { "oj-timer-sync.json": { content: JSON.stringify(remotePayload) } }
      };
    }
    if (method === "PATCH") return { id: "g1" };
    return {};
  };

  var synced = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  ok("同步后本地不复活已删除的 AC",
    synced.ok === true && store.history.length === 1 && store.history[0].key === keep.key &&
    (store.deletedHistory || []).some(function (d) { return d.key === gone.key && d.acAt === gone.acAt; }),
    { synced: synced, history: store.history, deletedHistory: store.deletedHistory });
  ok("同步后只报告删除，不报告新增",
    synced.historyAdded === 0 && synced.historyDeleted === 1, synced);

  var patch = calls.filter(function (c) { return c.method === "PATCH"; })[0];
  var body = patch && JSON.parse(patch.body);
  var content = body && body.files["oj-timer-sync.json"].content;
  var uploaded = content && JSON.parse(content);
  ok("同步上传包含墓碑的 version 4 数据",
    uploaded && uploaded.version === 4 && uploaded.history.length === 1 &&
    uploaded.history[0].key === keep.key &&
    uploaded.deletedHistory.length === 1 && uploaded.deletedHistory[0].key === gone.key,
    uploaded || content);

  delete routes["https://api.github.com/gists"];
}

async function testGistSettingsSync() {
  section("跨设备同步：设置同步与最近修改时间");
  alarms = {};
  store = {
    settings: {}, history: [], timers: {}, ui: {},
    sync: deepCopy(OJ.SYNC_DEFAULTS), syncToken: ""
  };

  await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { cfHandle: "alice" } });
  var firstStamp = store.sync.settingsUpdatedAt;
  ok("保存设置会记录设置更新时间",
    firstStamp > 0 && store.settings.cfHandle === "alice",
    { stamp: firstStamp, handle: store.settings.cfHandle });
  await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { cfHandle: "alice" } });
  ok("保存相同设置不刷新更新时间",
    store.sync.settingsUpdatedAt === firstStamp,
    { before: firstStamp, after: store.sync.settingsUpdatedAt });
  store.sync.settingsUpdatedAt = 100;
  await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { cfHandle: "bob" } });
  ok("修改设置刷新更新时间",
    store.sync.settingsUpdatedAt > 100 && store.settings.cfHandle === "bob",
    store.sync.settingsUpdatedAt);
  store.sync.settingsUpdatedAt = 200;
  await send({ type: OJ.Msg.SETTINGS_IMPORT, settings: { cfHandle: "carol" } });
  ok("导入设置刷新更新时间",
    store.sync.settingsUpdatedAt > 200 && store.settings.cfHandle === "carol",
    store.sync.settingsUpdatedAt);
  var importStamp = store.sync.settingsUpdatedAt;
  await send({ type: OJ.Msg.SETTINGS_IMPORT, settings: { cfHandle: "carol" } });
  ok("导入相同设置不刷新更新时间",
    store.sync.settingsUpdatedAt === importStamp,
    { before: importStamp, after: store.sync.settingsUpdatedAt });

  var calls = [];
  var remotePayload = {
    app: "OJ Timer", kind: "sync", version: 4, current: "",
    timers: [], history: [], deletedHistory: [],
    settings: {
      cfHandle: "remote-handle", autoSyncMinutes: 30, notify: false,
      enabledPlatforms: { codeforces: true, luogu: true }
    },
    settingsUpdatedAt: 5000
  };
  routes["https://api.github.com/gists"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({ method: method, body: opt && opt.body });
    if (method === "GET") {
      return {
        id: "g1", public: false, html_url: "https://gist.github.com/u/g1",
        files: { "oj-timer-sync.json": { content: JSON.stringify(remotePayload) } }
      };
    }
    if (method === "PATCH") return { id: "g1" };
    return {};
  };

  store.settings = OJ.mergeSettings({ cfHandle: "local-handle", autoSyncMinutes: 0 });
  store.sync.gistId = "g1";
  store.syncToken = "tok";
  store.sync.settingsUpdatedAt = 1000;
  calls.length = 0;
  var synced = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  ok("远端较新的设置覆盖本地设置",
    synced.ok === true && synced.settingsApplied === true &&
    store.settings.cfHandle === "remote-handle" &&
    store.settings.autoSyncMinutes === 30 && store.settings.notify === false &&
    store.settings.enabledPlatforms.codeforces === true &&
    store.settings.enabledPlatforms.atcoder === false, synced);
  ok("采用远端设置时同步更新时间并在摘要中提示",
    store.sync.settingsUpdatedAt === 5000 &&
    synced.lastSummary.indexOf("已采用远端设置") >= 0,
    { stamp: store.sync.settingsUpdatedAt, summary: synced.lastSummary });
  var patchCall = calls.filter(function (c) { return c.method === "PATCH"; })[0];
  var patchBody = patchCall && JSON.parse(patchCall.body);
  var patchContent = patchBody && patchBody.files["oj-timer-sync.json"].content;
  var patchedSettings = patchContent && JSON.parse(patchContent);
  ok("回写包含采用的远端设置与时间戳",
    patchedSettings && patchedSettings.version === 4 &&
    patchedSettings.settingsUpdatedAt === 5000 &&
    patchedSettings.settings.cfHandle === "remote-handle" &&
    patchedSettings.settings.autoSyncMinutes === 30, patchedSettings && patchedSettings.settings);

  remotePayload.settings = { cfHandle: "stale-handle", autoSyncMinutes: 60 };
  remotePayload.settingsUpdatedAt = 4000;
  store.settings = OJ.mergeSettings({ cfHandle: "new-local", pollSeconds: 30 });
  store.sync.settingsUpdatedAt = 6000;
  calls.length = 0;
  var localWin = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  ok("远端设置较旧时保留本地设置",
    localWin.ok === true && localWin.settingsApplied === false &&
    store.settings.cfHandle === "new-local" &&
    store.settings.autoSyncMinutes === 0 &&
    store.sync.settingsUpdatedAt === 6000 &&
    localWin.lastSummary.indexOf("已采用远端设置") < 0, localWin);
  patchCall = calls.filter(function (c) { return c.method === "PATCH"; })[0];
  patchBody = patchCall && JSON.parse(patchCall.body);
  patchContent = patchBody && patchBody.files["oj-timer-sync.json"].content;
  patchedSettings = patchContent && JSON.parse(patchContent);
  ok("本地设置较新时回写本地设置与时间戳",
    patchedSettings && patchedSettings.settingsUpdatedAt === 6000 &&
    patchedSettings.settings.cfHandle === "new-local" &&
    patchedSettings.settings.pollSeconds === 30,
    patchedSettings && patchedSettings.settings);

  remotePayload.settings = [];
  remotePayload.settingsUpdatedAt = 9000;
  var beforeBad = JSON.stringify(store.settings);
  var badSettings = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  ok("远端设置格式非法时拒绝同步且不改本地设置",
    badSettings.ok === false && badSettings.code === "format" &&
    JSON.stringify(store.settings) === beforeBad &&
    store.sync.settingsUpdatedAt === 6000,
    badSettings);

  delete routes["https://api.github.com/gists"];
}

function testSyncPayloadMigration() {
  section("跨设备同步：同步数据版本迁移");
  ok("导出同步版本迁移与向前兼容辅助函数",
    typeof OJ.syncPayloadVersion === "function" &&
    typeof OJ.migrateSyncPayload === "function" &&
    typeof OJ.applySyncCompat === "function");
  if (typeof OJ.syncPayloadVersion !== "function" || typeof OJ.migrateSyncPayload !== "function") return;

  ok("同步版本号按正整数读取，缺失或非法按 1",
    OJ.syncPayloadVersion(null) === 1 &&
    OJ.syncPayloadVersion({}) === 1 &&
    OJ.syncPayloadVersion({ version: 0 }) === 1 &&
    OJ.syncPayloadVersion({ version: "bad" }) === 1 &&
    OJ.syncPayloadVersion({ version: "5.9" }) === 5 &&
    OJ.syncPayloadVersion({ version: 3 }) === 3,
    { empty: OJ.syncPayloadVersion({}), decimal: OJ.syncPayloadVersion({ version: "5.9" }) });

  var v1 = { app: "OJ Timer", kind: "sync", version: 1, current: "", timers: [], history: [] };
  var m1 = OJ.migrateSyncPayload(v1);
  ok("v1 迁移补齐删除历史与计时器墓碑",
    m1 !== v1 && m1.version === OJ.SYNC_VERSION &&
    Array.isArray(m1.deletedHistory) && m1.deletedHistory.length === 0 &&
    Array.isArray(m1.deletedTimers) && m1.deletedTimers.length === 0 &&
    v1.deletedHistory === undefined && v1.deletedTimers === undefined,
    { migrated: m1, original: v1 });

  var v2 = {
    app: "OJ Timer", kind: "sync", version: 2, current: "", timers: [], history: [],
    deletedHistory: [{ key: "cf:1A", acAt: 1, deletedAt: 2 }]
  };
  var m2 = OJ.migrateSyncPayload(v2);
  ok("v2 迁移保留已有删除历史并补计时器墓碑",
    m2 !== v2 && m2.version === OJ.SYNC_VERSION &&
    m2.deletedHistory.length === 1 && m2.deletedHistory[0].key === "cf:1A" &&
    Array.isArray(m2.deletedTimers) && m2.deletedTimers.length === 0 &&
    v2.deletedTimers === undefined, m2);

  var v3 = {
    app: "OJ Timer", kind: "sync", version: 3, current: "", timers: [], history: [],
    deletedHistory: [], deletedTimers: [{ key: "cf:2A", deletedAt: 3 }]
  };
  var m3 = OJ.migrateSyncPayload(v3);
  ok("v3 迁移保留已有计时器墓碑并升级到当前版本",
    m3 !== v3 && m3.version === OJ.SYNC_VERSION &&
    m3.deletedTimers.length === 1 && m3.deletedTimers[0].key === "cf:2A" &&
    Array.isArray(m3.deletedHistory), m3);

  var v4 = {
    app: "OJ Timer", kind: "sync", version: 4, current: "", timers: [], history: [],
    deletedHistory: [], deletedTimers: [], futureField: { a: 1 }
  };
  var m4 = OJ.migrateSyncPayload(v4);
  ok("v4 原样返回并保留未知字段",
    m4 === v4 && m4.version === 4 && m4.futureField.a === 1, m4);

  var v5 = {
    app: "OJ Timer", kind: "sync", version: 5, current: "", timers: [], history: [],
    deletedHistory: [], deletedTimers: [], futureField: { a: 2 }
  };
  var m5 = OJ.migrateSyncPayload(v5);
  ok("未来版本原样返回并保留版本号与未知字段",
    m5 === v5 && m5.version === 5 && m5.futureField.a === 2, m5);
}

async function testGistSyncForwardCompat() {
  section("跨设备同步：高版本数据与未知字段向前兼容");
  ctx.aliasState = ctx.aliasNormalize(null);
  ctx.aliasLoading = null;
  ctx.aliasReconciled = true;

  var calls = [];
  var remotePayload = {
    app: "OJ Timer", kind: "sync", version: 5, current: "",
    timers: [{
      key: "cf:4000A", platform: "codeforces", pid: "4000A", contestId: "4000", index: "A",
      title: "A. Future", url: "", status: "paused", elapsedMs: 100,
      createdAt: 4000, updatedAt: 5000, futureTimerField: { kept: true }
    }],
    history: [{
      key: "cf:4000A", platform: "codeforces", pid: "4000A", title: "A. Future", url: "",
      durationMs: 100, acAt: 3000, updatedAt: 3000, futureHistoryField: "keep"
    }],
    deletedHistory: [{
      key: "cf:4999Z", acAt: 100, deletedAt: 200, futureDeletedHistoryField: "keep"
    }],
    deletedTimers: [{
      key: "cf:4998Z", deletedAt: 200, futureDeletedTimerField: "keep"
    }],
    settings: {
      cfHandle: "future-handle", futureSetting: "keep"
    },
    settingsUpdatedAt: 5000,
    clistRatings: {
      version: 2, futureClistField: "keep",
      entries: {
        "cf:4000A": {
          url: "https://codeforces.com/problemset/problem/4000/A",
          rating: 1800, status: "rated", fetchedAt: 6000, futureEntryField: "keep"
        }
      }
    },
    futureTopField: { kept: true }
  };
  routes["https://api.github.com/gists"] = function (url, opt) {
    var method = (opt && opt.method) || "GET";
    calls.push({ method: method, body: opt && opt.body });
    if (method === "GET") {
      return {
        id: "g1", public: false, html_url: "https://gist.github.com/u/g1",
        files: { "oj-timer-sync.json": { content: JSON.stringify(remotePayload) } }
      };
    }
    if (method === "PATCH") return { id: "g1" };
    return {};
  };
  store = {
    settings: OJ.mergeSettings({ cfHandle: "local-handle" }),
    history: [], timers: {}, ui: {},
    sync: Object.assign({}, deepCopy(OJ.SYNC_DEFAULTS), { gistId: "g1", settingsUpdatedAt: 1000 }),
    syncToken: "tok", deletedHistory: [], deletedTimers: [],
    clistRatings: { version: 1, entries: {} },
    ojAlias: deepCopy(ctx.aliasState)
  };
  var synced = await send({ type: OJ.Msg.SYNC_RUN, token: "tok", gistId: "g1" });
  ok("远端数据版本高于当前版本时仍能合并同步而不报版本过新",
    synced.ok === true && !/版本过新/.test(synced.error || ""), synced);
  ok("高版本远端计时器仍按已知字段导入",
    store.timers["cf:4000A"] && store.timers["cf:4000A"].status === "paused" &&
    store.timers["cf:4000A"].accumulatedMs === 100, store.timers["cf:4000A"]);
  ok("高版本远端设置仍按已知字段采用",
    store.settings.cfHandle === "future-handle", store.settings);
  ok("高版本远端 clist 评分仍按已知字段合并",
    store.clistRatings && store.clistRatings.entries &&
    store.clistRatings.entries["cf:4000A"] &&
    store.clistRatings.entries["cf:4000A"].rating === 1800, store.clistRatings);

  var patch = calls.filter(function (c) { return c.method === "PATCH"; })[0];
  var content = patch && JSON.parse(patch.body).files["oj-timer-sync.json"].content;
  var uploaded = content && JSON.parse(content);
  ok("回写高版本同步文件时不降级版本号",
    uploaded && uploaded.version === 5, uploaded && uploaded.version);
  ok("回写时保留顶层与设置中的未知字段",
    uploaded && uploaded.futureTopField && uploaded.futureTopField.kept === true &&
    uploaded.settings && uploaded.settings.futureSetting === "keep",
    uploaded && { top: uploaded.futureTopField, settings: uploaded.settings });
  ok("回写时保留 clist 顶层、entries 与版本相关未知字段",
    uploaded && uploaded.clistRatings && uploaded.clistRatings.version === 2 &&
    uploaded.clistRatings.futureClistField === "keep" &&
    uploaded.clistRatings.entries["cf:4000A"] &&
    uploaded.clistRatings.entries["cf:4000A"].futureEntryField === "keep",
    uploaded && uploaded.clistRatings);
  var upTimer = uploaded && uploaded.timers && uploaded.timers.filter(function (t) { return t.key === "cf:4000A"; })[0];
  var upHist = uploaded && uploaded.history && uploaded.history.filter(function (h) { return h.key === "cf:4000A"; })[0];
  var upDelHist = uploaded && uploaded.deletedHistory && uploaded.deletedHistory.filter(function (d) { return d.key === "cf:4999Z"; })[0];
  var upDelTimer = uploaded && uploaded.deletedTimers && uploaded.deletedTimers.filter(function (d) { return d.key === "cf:4998Z"; })[0];
  ok("回写时保留计时器、历史与删除墓碑上的未知字段",
    upTimer && upTimer.futureTimerField && upTimer.futureTimerField.kept === true &&
    upHist && upHist.futureHistoryField === "keep" &&
    upDelHist && upDelHist.futureDeletedHistoryField === "keep" &&
    upDelTimer && upDelTimer.futureDeletedTimerField === "keep",
    { timer: upTimer, history: upHist, deletedHistory: upDelHist, deletedTimers: upDelTimer });
  ok("未知字段不写入本地计时器、历史或设置状态",
    store.timers["cf:4000A"] && store.timers["cf:4000A"].futureTimerField === undefined &&
    store.history.every(function (h) { return h.futureHistoryField === undefined; }) &&
    store.settings.futureSetting === undefined,
    { timer: store.timers["cf:4000A"], settings: store.settings });
  delete routes["https://api.github.com/gists"];
}

async function testPollConcurrency() {
  section("同一计时器并发检测只发一次请求");
  var key = "cf:concurrent";
  store.timers = {};
  store.timers[key] = {
    key: key, platform: "codeforces", pid: "1905A", contestId: 1905, index: "A",
    title: "A. Concurrent", url: "https://codeforces.com/problemset/problem/1905/A",
    status: "running", pausedBy: null, startedAt: Date.now() - 1000, accumulatedMs: 0,
    createdAt: Date.now() - 60000, lastCheckAt: 0
  };
  store.history = [];
  store.settings = Object.assign({}, OJ.mergeSettings(), { cfHandle: "alice" });
  store.ui = {};
  var calls = 0;
  routes["https://codeforces.com"] = function () {
    calls++;
    return { status: "OK", result: [] };
  };
  var results = await Promise.all([
    send({ type: "poll", key: key, force: true }),
    send({ type: "poll", key: key, force: true })
  ]);
  ok("并发 poll 都返回 pending",
    results.every(function (r) { return r && r.state === "pending"; }), results);
  ok("并发 poll 只发一次网络请求", calls === 1, calls);
  delete routes["https://codeforces.com"];
}

async function testTickSkipsClosedCurrent() {
  section("已关闭的当前题不再自动轮询");
  var key = "cf:closed";
  store.timers = {};
  store.timers[key] = {
    key: key, platform: "codeforces", pid: "1904A", contestId: 1904, index: "A",
    title: "A. Closed", url: "https://codeforces.com/problemset/problem/1904/A",
    status: "paused", pausedBy: "tab", startedAt: null, accumulatedMs: 1000,
    createdAt: Date.now() - 60000, lastCheckAt: 0
  };
  store.history = [];
  store.settings = Object.assign({}, OJ.mergeSettings(), { cfHandle: "alice" });
  store.ui = { current: { key: key, platform: "codeforces", tabId: 99, closedAt: Date.now() } };
  var calls = 0;
  routes["https://codeforces.com"] = function () {
    calls++;
    return { status: "OK", result: [] };
  };
  alarmListener({ name: "oj-poll" });
  await new Promise(function (resolve) { setTimeout(resolve, 100); });
  ok("关闭的当前题不会触发后台请求", calls === 0, calls);
  delete routes["https://codeforces.com"];
}

/* ---------------- 统计纯函数 ---------------- */

var STATS_T0 = new Date(2026, 11, 14, 12, 0, 0).getTime();

function testStatsFor() {
  var T0 = STATS_T0;
  section("统计纯函数：聚合");
  var stHist = [
    { key: "cf:1A", platform: "codeforces", durationMs: 600000, acAt: T0 - 3600 * 1000 },
    { key: "cf:2A", platform: "codeforces", durationMs: 1200000, acAt: T0 - 26 * 3600 * 1000 },
    { key: "lg:1", platform: "luogu", durationMs: 300000, acAt: T0 - 24 * 3600 * 1000 }
  ];
  var st = OJ.statsFor(stHist, { platform: null, minutes: 10080, now: T0 });
  ok("AC 次数 3", st.acs === 3, st.acs);
  ok("独立题目 3", st.problems === 3, st.problems);
  ok("总用时 2100000", st.totalMs === 2100000, st.totalMs);
  ok("平均 700000", st.avgMs === 700000, st.avgMs);
  ok("连续 2 天（今天 + 昨天）", st.streakDays === 2, st.streakDays);
  ok("7 天 7 个桶", st.buckets.length === 7 && st.unit === "day", st.unit);
  ok("末桶是今天 1 条、标签 12/14", st.buckets[6].count === 1 && st.buckets[6].label === "12/14", st.buckets[6]);
  ok("前一桶是昨天 2 条", st.buckets[5].count === 2 && st.buckets[5].label === "12/13", st.buckets[5]);
  ok("平台分布按次数降序", st.byPlatform[0].platform === "codeforces" && st.byPlatform[0].acs === 2, st.byPlatform);
  var empty = OJ.statsFor([], { platform: null, minutes: 10080, now: T0 });
  ok("空历史平均 0、连续 0", empty.acs === 0 && empty.avgMs === 0 && empty.streakDays === 0, empty);
  var hourly = OJ.statsFor(stHist, { platform: null, minutes: 1440, now: T0 });
  ok("24 小时 24 个桶、末桶标签 12时", hourly.buckets.length === 24 && hourly.buckets[23].label === "12时", hourly.buckets[23]);
  ok("24 小时窗口内只有 1 条", hourly.acs === 1, hourly.acs);
  var monthly = OJ.statsFor(stHist, { platform: null, minutes: 525600, now: T0 });
  ok("1 年 12 个桶、末桶 12月", monthly.buckets.length === 12 && monthly.buckets[11].label === "12月", monthly.buckets[11]);
  ok("非数字用时按 0 计入", OJ.statsFor([{ key: "x", platform: "luogu", durationMs: undefined, acAt: T0 - 1000 }], { platform: null, minutes: 10080, now: T0 }).totalMs === 0);
  var onlyLuogu = OJ.statsFor(stHist, { platform: "luogu", minutes: 10080, now: T0 });
  ok("平台过滤后只剩 1 条", onlyLuogu.acs === 1 && onlyLuogu.byPlatform.length === 1, onlyLuogu);
}


function testProblemHistory() {
  var T0 = STATS_T0;
  section("统计纯函数：同题索引与 PB");
  var same = [
    { key: "cf:1900A", title: "A", url: "u", platform: "codeforces", durationMs: 900000, acAt: T0 - 3 * 86400000 },
    { key: "cf:1900A", title: "A", url: "u", platform: "codeforces", durationMs: 300000, acAt: T0 - 2 * 86400000 },
    { key: "cf:1900A", title: "A", url: "u", platform: "codeforces", durationMs: 300000, acAt: T0 - 86400000 },
    { key: "cf:1900A", title: "A", url: "u", platform: "codeforces", durationMs: undefined, acAt: T0 - 4000 }
  ];
  var idx = OJ.problemIndex(same);
  ok("problemIndex 计数 4", idx["cf:1900A"] && idx["cf:1900A"].count === 4, idx["cf:1900A"]);
  ok("problemIndex best 取最小用时", idx["cf:1900A"].best.acAt === T0 - 2 * 86400000, idx["cf:1900A"].best);
  ok("problemIndex latest 取最新一条", idx["cf:1900A"].latest.acAt === T0 - 4000, idx["cf:1900A"].latest);
  var recs = OJ.problemRecords(same, "cf:1900A");
  ok("problemRecords 4 条且降序", recs.length === 4 && recs[0].acAt === T0 - 4000 && recs[3].acAt === T0 - 3 * 86400000, recs.map(function (r) { return r.acAt; }));
  ok("并列 PB 取较早一次", OJ.personalBest(recs).acAt === T0 - 2 * 86400000, OJ.personalBest(recs));
  ok("全部缺失用时返回 null", OJ.personalBest([{ key: "x", acAt: T0 }]) === null, OJ.personalBest([{ key: "x", acAt: T0 }]));
  ok("未知 key 返回空数组", OJ.problemRecords(same, "cf:none").length === 0);
}

function testStatsPure() {
  var T0 = STATS_T0;
  section("统计纯函数：分桶与时间窗");
  ok("24 小时 = 24 个小时桶", JSON.stringify(OJ.bucketPlan(1440)) === JSON.stringify({ unit: "hour", count: 24 }), OJ.bucketPlan(1440));
  ok("7 天 = 7 个日桶", JSON.stringify(OJ.bucketPlan(10080)) === JSON.stringify({ unit: "day", count: 7 }), OJ.bucketPlan(10080));
  ok("3 个月 = 13 个周桶", JSON.stringify(OJ.bucketPlan(129600)) === JSON.stringify({ unit: "week", count: 13 }), OJ.bucketPlan(129600));
  ok("半年 = 26 个周桶", JSON.stringify(OJ.bucketPlan(262800)) === JSON.stringify({ unit: "week", count: 26 }), OJ.bucketPlan(262800));
  ok("1 年 = 12 个月桶", JSON.stringify(OJ.bucketPlan(525600)) === JSON.stringify({ unit: "month", count: 12 }), OJ.bucketPlan(525600));
  ok("全部 = 24 个月桶", JSON.stringify(OJ.bucketPlan(null)) === JSON.stringify({ unit: "month", count: 24 }), OJ.bucketPlan(null));
  var winHist = [
    { key: "cf:1A", platform: "codeforces", durationMs: 600000, acAt: T0 - 3600 * 1000 },
    { key: "lg:2", platform: "luogu", durationMs: 600000, acAt: T0 - 8 * 24 * 3600 * 1000 },
    { key: "lg:3", platform: "luogu", durationMs: 600000, acAt: T0 + 1000 }
  ];
  ok("7 天内只命中 1 条（8 天前与未来记录都排除）", OJ.historyInWindow(winHist, { minutes: 10080, now: T0 }).length === 1, OJ.historyInWindow(winHist, { minutes: 10080, now: T0 }).length);
  ok("平台过滤只剩 luogu 1 条", OJ.historyInWindow(winHist, { platform: "luogu", minutes: null, now: T0 }).length === 1, OJ.historyInWindow(winHist, { platform: "luogu", minutes: null, now: T0 }).length);
  ok("全部窗口仍不含未来记录", OJ.historyInWindow(winHist, { minutes: null, now: T0 }).length === 2, OJ.historyInWindow(winHist, { minutes: null, now: T0 }).length);
}


function testCapacity() {
  section("容量策略");
  ok("10MB 配额推出 36700 条", OJ.localHistoryLimit(10 * 1024 * 1024) === 36700, OJ.localHistoryLimit(10 * 1024 * 1024));
  ok("配额缺失按 10MB", OJ.localHistoryLimit(undefined) === 36700, OJ.localHistoryLimit(undefined));
  ok("5MB 配额按比例缩小", OJ.localHistoryLimit(5 * 1024 * 1024) === Math.floor(5 * 1024 * 1024 * 0.7 / 200), OJ.localHistoryLimit(5 * 1024 * 1024));
  ok("80% 触发提醒", OJ.gistBudgetState(560000, 700000) === "warn");
  ok("100% 强提示", OJ.gistBudgetState(700000, 700000) === "full");
  ok("超出预算仍是 full", OJ.gistBudgetState(900000, 700000) === "full");
  ok("远低于预算正常", OJ.gistBudgetState(100000, 700000) === "ok");
  ok("UTF-8 字节数与 Buffer 一致", OJ.gistPayloadBytes({ t: "题-abc", n: 12 }) === Buffer.byteLength(JSON.stringify({ t: "题-abc", n: 12 }), "utf8"));
}

async function testSyncDraft() {
  section("同步输入草稿");
  var draft = await OJ.readSyncDraft();
  ok("无草稿时返回空", draft.token === "" && draft.gist === "", draft);
  var okSave = await OJ.saveSyncDraft({ token: " ghp_abc ", gist: "https://gist.github.com/abc" });
  ok("保存草稿成功", okSave === true, okSave);
  var got = await OJ.readSyncDraft();
  ok("读回 Token 原文", got.token === " ghp_abc ", got);
  ok("读回 Gist 原文", got.gist === "https://gist.github.com/abc", got);
  ok("草稿不写入 local 主存储", store.syncDraft === undefined, store.syncDraft);
  await OJ.saveSyncDraft({ token: "x", gist: "" });
  var got2 = await OJ.readSyncDraft();
  ok("覆盖草稿", got2.token === "x" && got2.gist === "", got2);
  var okClear = await OJ.clearSyncDraft();
  var got3 = await OJ.readSyncDraft();
  ok("清空草稿", okClear === true && got3.token === "" && got3.gist === "", got3);
}

async function testSyncProviderConfig() {
  section("跨设备同步：存储方式配置与仓库草稿");
  var hasProvider = typeof OJ.normalizeSyncProvider === "function";
  var hasRepo = typeof OJ.normalizeSyncRepo === "function";
  ok("同步存储方式归一化函数可用", hasProvider && hasRepo);
  if (hasProvider) {
    ok("存储方式缺省或非法回退 gist",
      OJ.normalizeSyncProvider(undefined) === "gist" &&
      OJ.normalizeSyncProvider(null) === "gist" &&
      OJ.normalizeSyncProvider("") === "gist" &&
      OJ.normalizeSyncProvider("bogus") === "gist" &&
      OJ.normalizeSyncProvider("gist") === "gist",
      OJ.normalizeSyncProvider("bogus"));
    ok("存储方式识别 repo（忽略大小写与空白）",
      OJ.normalizeSyncProvider("repo") === "repo" &&
      OJ.normalizeSyncProvider(" REPO ") === "repo",
      OJ.normalizeSyncProvider(" REPO "));
  }
  if (hasRepo) {
    [
      ["ocf/oj-timer", "ocf/oj-timer"],
      ["https://github.com/ocf/oj-timer", "ocf/oj-timer"],
      ["https://github.com/ocf/oj-timer.git", "ocf/oj-timer"],
      ["git@github.com:ocf/oj-timer.git", "ocf/oj-timer"],
      ["https://github.com/ocf/oj-timer/", "ocf/oj-timer"],
      ["https://github.com/ocf/oj-timer?tab=readme", "ocf/oj-timer"]
    ].forEach(function (pair) {
      var got = OJ.normalizeSyncRepo(pair[0]);
      ok("仓库地址归一化 " + pair[0], got === pair[1], got);
    });
    ["../x/y", "owner/repo/extra", "", "   ", "owner/", "bad owner/repo", "owner/..", "/owner/repo"].forEach(function (bad) {
      var got = OJ.normalizeSyncRepo(bad);
      ok("非法仓库地址拒绝 " + JSON.stringify(bad), got === "", got);
    });
  }
  ok("同步配置默认含 provider 与 repo",
    OJ.SYNC_DEFAULTS && OJ.SYNC_DEFAULTS.provider === "gist" && OJ.SYNC_DEFAULTS.repo === "",
    OJ.SYNC_DEFAULTS);
  var cfg = OJ.mergeSyncConfig({ provider: "repo", repo: "https://github.com/ocf/oj-timer.git", gistId: "g1" });
  ok("同步配置保留并归一化仓库字段",
    cfg.provider === "repo" && cfg.repo === "ocf/oj-timer" && cfg.gistId === "g1", cfg);
  var oldCfg = OJ.mergeSyncConfig({ gistId: "old" });
  ok("旧同步配置缺省补 provider 与 repo",
    oldCfg.provider === "gist" && oldCfg.repo === "" && oldCfg.gistId === "old", oldCfg);
  var badCfg = OJ.mergeSyncConfig({ provider: "ftp", repo: "../x/y" });
  ok("非法同步配置回退默认值",
    badCfg.provider === "gist" && badCfg.repo === "", badCfg);
  ok("同步配置消息常量存在", OJ.Msg.SYNC_SET_PROVIDER === "sync:setProvider", OJ.Msg.SYNC_SET_PROVIDER);

  var d0 = await OJ.readSyncDraft();
  ok("默认草稿含空 repo",
    d0.token === "" && d0.gist === "" && d0.repo === "", d0);
  await OJ.saveSyncDraft({ token: "t", gist: "g", repo: "o/r" });
  var d1 = await OJ.readSyncDraft();
  ok("保存并读回仓库草稿",
    d1.token === "t" && d1.gist === "g" && d1.repo === "o/r", d1);
  sessionStore.syncDraft = { token: "t", gist: "g" };
  var d2 = await OJ.readSyncDraft();
  ok("旧草稿缺 repo 时回退空串",
    d2.token === "t" && d2.gist === "g" && d2.repo === "", d2);
  await OJ.clearSyncDraft();
  var d3 = await OJ.readSyncDraft();
  ok("清空仓库草稿后回到空对象",
    d3.token === "" && d3.gist === "" && d3.repo === "", d3);

  var repoSum = OJ.syncResultSummary({ createdRepo: true, historyCount: 3 });
  ok("仓库同步摘要使用创建仓库文案",
    repoSum.indexOf("已创建仓库同步文件") >= 0 && repoSum.indexOf("共 3 条 AC") >= 0, repoSum);
  var gistSum = OJ.syncResultSummary({ created: true });
  ok("Gist 创建摘要保持原文案",
    gistSum.indexOf("已创建 Gist") >= 0 && gistSum.indexOf("已创建仓库同步文件") < 0, gistSum);
  ok("摘要数据与配置保留 createdRepo 布尔",
    OJ.syncResultSummaryData({ createdRepo: true, historyCount: 3 }).createdRepo === true &&
    OJ.mergeSyncConfig({ lastSummaryData: { createdRepo: true } }).lastSummaryData.createdRepo === true);
  await OJ.clearSyncDraft();
}

function testFirefoxScrollbar() {
  section("Firefox 弹窗自定义滚动条");
  var src = fs.readFileSync(path.join(root, "popup-scrollbar.js"), "utf8");
  function makeScrollbar(support) {
    var ctx = { window: { CSS: { supports: function () { return support; } } } };
    vm.runInNewContext(src, ctx);
    return ctx.window.OJScrollbar;
  }
  var chrome = makeScrollbar(true);
  ok("Chrome 支持 ::-webkit-scrollbar 时不启用自绘", chrome.enabled === false && typeof chrome.metrics === "function" && typeof chrome.offset === "function");
  var chromeNoCss = { window: {} };
  vm.runInNewContext(src, chromeNoCss);
  ok("缺少 CSS.supports 时默认启用自绘", chromeNoCss.window.OJScrollbar.enabled === true);
  var firefox = makeScrollbar(false);
  ok("Firefox 不支持 ::-webkit-scrollbar 时启用自绘", firefox.enabled === true);
  ok("自绘滚动条覆盖设置、记录、时间轨道与备份输入框",
    src.indexOf("\"#viewSettings, #detailScroll, #statsScroll, .timeRail, .backupText\"") >= 0);
  var m = firefox.metrics(300, 200, 400);
  ok("可见时按比例计算滑块与行程", m.visible === true && m.thumbHeight === 150 && m.travel === 150, m);
  var hidden = firefox.metrics(300, 200, 200);
  ok("不溢出时隐藏滑块", hidden.visible === false && hidden.thumbHeight === 0 && hidden.travel === 0, hidden);
  var min = firefox.metrics(300, 100, 1000);
  ok("最小滑块 48px", min.visible === true && min.thumbHeight === 48 && min.travel === 252, min);
  var cap = firefox.metrics(100, 50, 55);
  ok("滑块不超过轨道", cap.visible === true && cap.thumbHeight === 91 && cap.travel === 9, cap);
  ok("滑块偏移按比例映射并钳制",
    firefox.offset(0, 200, 100) === 0 &&
    firefox.offset(100, 200, 100) === 50 &&
    firefox.offset(999, 200, 100) === 100 &&
    firefox.offset(-5, 200, 100) === 0 &&
    firefox.offset(10, 0, 100) === 0 &&
    firefox.offset(10, 200, 0) === 0);
}

function testScriptLoadingContracts() {
  section("脚本加载约定");
  var manifest = readJsonFile("manifest.json");
  var packageFiles = readPackageWhitelist();
  var backgroundScripts = readBackgroundScripts();
  var chromeDeps = readChromeImportScripts();
  var popupScripts = readPopupScripts();
  var contentScripts = readContentScripts(manifest);
  var runtimeModules = fs.readdirSync(root).filter(function (name) {
    return /\.js$/.test(name) && /^(common-|background-|popup-)/.test(name);
  });
  var commonModules = runtimeModules.filter(function (name) { return /^common-/.test(name); }).sort();
  var backgroundModules = runtimeModules.filter(function (name) { return /^background-/.test(name); }).sort();
  var popupModules = runtimeModules.filter(function (name) { return /^popup-/.test(name); }).sort();
  function unique(list) {
    return list.filter(function (item, index) { return list.indexOf(item) === index; });
  }
  function isPrefix(list, prefix) {
    if (list.length < prefix.length) return false;
    for (var i = 0; i < prefix.length; i++) {
      if (list[i] !== prefix[i]) return false;
    }
    return true;
  }
  function allExistAndPackaged(files) {
    return files.every(function (f) {
      return fs.existsSync(path.join(root, f)) && packageFiles.indexOf(f) >= 0;
    });
  }
  ok("所有入口引用的脚本都存在且在打包白名单中",
    allExistAndPackaged(backgroundScripts) && allExistAndPackaged(chromeDeps) &&
    allExistAndPackaged(popupScripts) && allExistAndPackaged(contentScripts) &&
    allExistAndPackaged(commonModules) && allExistAndPackaged(backgroundModules) &&
    allExistAndPackaged(popupModules));
  ok("Chrome background importScripts 等于 background.scripts 去掉末尾 background.js",
    backgroundScripts.length > 0 && backgroundScripts[backgroundScripts.length - 1] === "background.js" &&
    JSON.stringify(chromeDeps) === JSON.stringify(backgroundScripts.slice(0, -1)),
    { chromeDeps: chromeDeps, backgroundScripts: backgroundScripts });
  var expectedCommon = ["common.js"].concat(commonModules);
  ok("后台脚本以 common 开头、background.js 收尾",
    isPrefix(backgroundScripts, expectedCommon) &&
    backgroundScripts[backgroundScripts.length - 1] === "background.js" &&
    backgroundModules.every(function (name) { return backgroundScripts.indexOf(name) >= 0; }) &&
    unique(backgroundScripts).length === backgroundScripts.length,
    backgroundScripts);
  ok("弹窗脚本顺序为 common → popup.js → popup-*",
    isPrefix(popupScripts, expectedCommon) &&
    popupScripts[expectedCommon.length] === "popup.js" &&
    popupModules.every(function (name, index) {
      return popupScripts[expectedCommon.length + 1 + index] === name;
    }) &&
    popupScripts.length === expectedCommon.length + 1 + popupModules.length,
    popupScripts);
  var expectedContent = expectedCommon.concat(fs.existsSync(path.join(root, "content-ui.js")) ? ["content-ui.js"] : [], ["content.js"]);
  ok("内容脚本顺序为 common → content-ui.js → content.js",
    JSON.stringify(contentScripts) === JSON.stringify(expectedContent),
    contentScripts);
}

function testBrowserManifests() {
  section("浏览器清单");
  var manifest = readJsonFile("manifest.json");
  ok("仓库根 manifest.json 是 Chrome/Firefox 共用清单",
    manifest.background && typeof manifest.background.service_worker === "string" &&
    Array.isArray(manifest.background.scripts) &&
    manifest.background.scripts.indexOf("background.js") >= 0 &&
    manifest.browser_specific_settings && manifest.browser_specific_settings.gecko &&
    typeof manifest.browser_specific_settings.gecko.id === "string");
  ok("共用清单不含 Firefox 会警告的 version_name，保留最低版本字段",
    !("version_name" in manifest) &&
    typeof manifest.minimum_chrome_version === "string");
  var dataPermissions = manifest.browser_specific_settings && manifest.browser_specific_settings.gecko &&
    manifest.browser_specific_settings.gecko.data_collection_permissions &&
    manifest.browser_specific_settings.gecko.data_collection_permissions.required;
  ok("Firefox 数据收集声明覆盖 OJ 查询与 GitHub 同步",
    Array.isArray(dataPermissions) &&
    ["personallyIdentifyingInfo", "browsingActivity", "authenticationInfo"].every(function (name) {
      return dataPermissions.indexOf(name) >= 0;
    }));
  var versionName = fs.existsSync(path.join(root, "version-name.txt"))
    ? fs.readFileSync(path.join(root, "version-name.txt"), "utf8").trim()
    : "";
  ok("version-name.txt 提供完整版本且核心版本与清单一致",
    versionName.length > 0 && versionName.split("-")[0] === manifest.version,
    versionName);
  ok("不再保留拆分的浏览器清单文件",
    !fs.existsSync(path.join(root, "manifest.chrome.json")) &&
    !fs.existsSync(path.join(root, "manifest.firefox.json")));
  var signingSources = [
    ".github/scripts/amo-sign.mjs",
    ".github/scripts/amo_attach_xpi.py",
    "scripts/package.py"
  ].map(function (name) {
    return fs.readFileSync(path.join(root, name), "utf8");
  }).join("\n");
  ok("打包与签名脚本不再引用拆分清单名",
    signingSources.indexOf("manifest.chrome.json") < 0 &&
    signingSources.indexOf("manifest.firefox.json") < 0);
  var packageSource = fs.readFileSync(path.join(root, "scripts", "package.py"), "utf8");
  ok("打包时按目标浏览器移除对方专用字段",
    packageSource.indexOf('background.pop("scripts", None)') >= 0 &&
    packageSource.indexOf('manifest.pop("browser_specific_settings", None)') >= 0 &&
    packageSource.indexOf('background.pop("service_worker", None)') >= 0 &&
    packageSource.indexOf('manifest.pop("version_name", None)') >= 0 &&
    packageSource.indexOf('manifest.pop("minimum_chrome_version", None)') >= 0 &&
    packageSource.indexOf('VERSION_NAME_FILE = "version-name.txt"') >= 0 &&
    packageSource.indexOf('manifest["version_name"] = version_name()') >= 0);
}

async function testEdgeUploadGuards() {
  section("Edge 商店自动提交守卫");
  var http = require("http");
  var os = require("os");
  var childProcess = require("child_process");

  var uploaderSource = fs.readFileSync(path.join(root, ".github/scripts/edge-upload.mjs"), "utf8");
  ok("Edge 上传默认不上传：EDGE_UPLOAD 必须严格等于 on",
    /=== "on"/.test(uploaderSource) &&
    uploaderSource.indexOf("EDGE_UPLOAD 不是 on") >= 0);
  ok("Edge 上传默认只留草稿，发布与试运行需显式参数",
    uploaderSource.indexOf('API_PREFIX = "/v1/products/"') >= 0 &&
    uploaderSource.indexOf("/submissions/draft/package") >= 0 &&
    uploaderSource.indexOf("publishSubmission(API_BASE + basePath + \"/submissions\"") >= 0 &&
    uploaderSource.indexOf('args.includes("--publish")') >= 0 &&
    uploaderSource.indexOf("--dry-run") >= 0 &&
    uploaderSource.indexOf("--check") >= 0 &&
    /if \(!publish\)/.test(uploaderSource));
  ok("Edge 上传说明接口不支持新建产品与元数据", /no API for creating a product/.test(uploaderSource));

  var workflowSource = fs.readFileSync(path.join(root, ".github/workflows/edge-upload.yml"), "utf8");
  ok("Edge workflow 仅手动触发并读取仓库变量",
    workflowSource.indexOf("workflow_dispatch:") >= 0 &&
    workflowSource.indexOf("\n  push:") < 0 &&
    workflowSource.indexOf("vars.EDGE_UPLOAD") >= 0 &&
    workflowSource.indexOf("secrets.EDGE_API_KEY") >= 0);
  ok("Edge workflow 提供只发布既有草稿的入口",
    workflowSource.indexOf("publish_only:") >= 0 &&
    workflowSource.indexOf("--publish-only") >= 0);
  var releaseSource = fs.readFileSync(path.join(root, ".github/workflows/release.yml"), "utf8");
  var releaseStep = releaseSource.indexOf("提交 Edge 商店（正式版自动，RC 跳过）");
  ok("正式版流水线在创建 Release 后自动提交 Edge 且跳过 RC",
    releaseSource.indexOf("创建 GitHub Release") >= 0 &&
    releaseStep > releaseSource.indexOf("创建 GitHub Release") &&
    releaseSource.indexOf("vars.EDGE_UPLOAD == 'on'") >= 0 &&
    releaseSource.indexOf("!contains(github.ref_name, '-rc.')") >= 0 &&
    releaseSource.indexOf("edge-upload.mjs dist/oj-timer-*-chrome.zip --publish") >= 0 &&
    releaseSource.indexOf("EDGE_API_KEY") >= 0 &&
    releaseSource.indexOf("EDGE_CLIENT_ID") >= 0 &&
    releaseSource.indexOf("EDGE_PRODUCT_ID") >= 0);

  var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oj-edge-test-"));
  var zipPath = path.join(tmp, "edge-package.zip");
  fs.writeFileSync(zipPath, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("package")]));
  var uploads = [];
  var gets = [];
  var operations = { "upload-operation-id": 2, "publish-operation-id": 1 };
  var uploadStatus = { code: 202, body: {} };
  // 产品还没有草稿提交时，真实接口把 Location 指向草稿提交本身而不是 operations。
  var uploadLocation = "";
  // 真实发布接口同样给过无法 GET 的 Location（`/products/{id}/{operationId}`）。
  var publishLocation = "";
  var failedPublishBody = null;
  var probeStatus = 404;
  var server = http.createServer(function (req, res) {
    // 一次性读完整请求体：子进程上传大包时会分块发送，事件式收集在本测试
    // 的同步等待期间不可靠。
    (function handle() {
      var url = req.url || "";
      if (req.method === "GET") gets.push(url);
      var opMatch = url.match(/\/operations\/([^/?]+)$/);
      if (req.method === "GET" && url.indexOf("00000000-0000-0000-0000-000000000000") >= 0) {
        res.writeHead(probeStatus, { "Content-Type": "application/json" });
        res.end(JSON.stringify(probeStatus === 404 ? { statusCode: 404, message: "Resource not found" } : { statusCode: probeStatus, message: "Unauthorized" }));
        return;
      }
      if (req.method === "GET" && opMatch) {
        var name = opMatch[1];
        if (name === "publish-operation-id" && failedPublishBody) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(failedPublishBody));
          return;
        }
        if ((operations[name] || 0) > 1) {
          operations[name] -= 1;
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ status: "InProgress" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "Succeeded" }));
        return;
      }
      if (req.method === "POST" && /\/submissions\/draft\/package$/.test(url)) {
        uploads.push({
          kind: "package",
          path: url,
          auth: req.headers.authorization,
          clientId: req.headers["x-clientid"],
          contentType: req.headers["content-type"],
          bytes: Number(req.headers["content-length"] || 0)
        });
        res.writeHead(uploadStatus.code, { Location: uploadLocation || (url + "/operations/upload-operation-id"), "Content-Type": "application/json" });
        res.end(JSON.stringify(uploadStatus.body));
        return;
      }
      if (req.method === "POST" && /\/submissions$/.test(url)) {
        uploads.push({ kind: "publish", path: url });
        // 发布的 Location 指向 /submissions/operations/<id>，与草稿上传不同。
        res.writeHead(202, { Location: publishLocation || (url + "/operations/publish-operation-id"), "Content-Type": "application/json" });
        res.end("{}");
        return;
      }
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ statusCode: 404, message: "Resource not found" }));
    })();
  });
  await new Promise(function (resolve) { server.listen(0, "127.0.0.1", resolve); });
  var base = "http://127.0.0.1:" + server.address().port;
  // 必须异步启动子进程：spawnSync 会阻塞本进程的事件循环，托管在其中的
  // 假服务器就永远接不到请求，子进程只能超时。
  function runUploader(env, args) {
    var merged = Object.assign({
      PATH: process.env.PATH,
      EDGE_API_BASE: base,
      EDGE_POLL_MS: "0",
      EDGE_TIMEOUT_MS: "2000",
      EDGE_PRODUCT_ID: "product-1",
      EDGE_CLIENT_ID: "client-1",
      EDGE_API_KEY: "test-key"
    }, env || {});
    return new Promise(function (resolve) {
      var child = childProcess.spawn(process.execPath, [path.join(root, ".github/scripts/edge-upload.mjs")].concat(args || [zipPath]), {
        env: merged,
        stdio: ["ignore", "pipe", "pipe"]
      });
      var out = "";
      var timer = setTimeout(function () { child.kill(); }, 20000);
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", function (chunk) { out += chunk; });
      child.stderr.on("data", function (chunk) { out += chunk; });
      child.on("error", function (err) {
        clearTimeout(timer);
        resolve({ code: -1, out: out + String(err && err.message) });
      });
      child.on("close", function (code) {
        clearTimeout(timer);
        resolve({ code: code, out: out });
      });
    });
  }
  try {
    var offRun = await runUploader({ EDGE_UPLOAD: "off" });
    ok("EDGE_UPLOAD 未开启时完全不发起请求", offRun.code === 0 && uploads.length === 0 && /skipped:/.test(offRun.out));

    var emptyRun = await runUploader({ EDGE_UPLOAD: "" });
    ok("EDGE_UPLOAD 为空时同样跳过", emptyRun.code === 0 && uploads.length === 0);

    var missingKey = await runUploader({ EDGE_UPLOAD: "on", EDGE_API_KEY: "" });
    ok("缺少凭据时跳过而不是失败", missingKey.code === 0 && uploads.length === 0 && /缺少 EDGE_API_KEY/.test(missingKey.out));

    var dryRun = await runUploader({ EDGE_UPLOAD: "on" }, [zipPath, "--dry-run"]);
    ok("dry-run 不发起任何请求", dryRun.code === 0 && uploads.length === 0 && /dry-run:/.test(dryRun.out));

    var uploadOnly = await runUploader({ EDGE_UPLOAD: "on" });
    ok("默认只上传草稿、不提交发布",
      uploadOnly.code === 0 &&
      uploads.length === 1 &&
      uploads[0].kind === "package" &&
      uploads[0].auth === "ApiKey test-key" &&
      uploads[0].clientId === "client-1" &&
      uploads[0].contentType === "application/zip" &&
      uploads[0].bytes > 8 &&
      uploads[0].path.indexOf("/product-1/submissions/draft/package") >= 0 &&
      /草稿已上传但未发布/.test(uploadOnly.out));

    uploads.length = 0;
    uploadLocation = "/v1/products/product-1/submissions/draft/1bcdedd2-8f11-4317-b09a-c3ba8f993217";
    var draftLocationRun = await runUploader({ EDGE_UPLOAD: "on" });
    ok("上传返回草稿提交地址时按已上传处理，不再轮询不存在的操作",
      draftLocationRun.code === 0 &&
      uploads.length === 1 &&
      uploads[0].kind === "package" &&
      /上传已受理并进入草稿提交/.test(draftLocationRun.out) &&
      /草稿已上传但未发布/.test(draftLocationRun.out));
    uploadLocation = "";

    uploads.length = 0;
    // 真实接口的 Location 只放操作 ID（不带路径），必须按文档拼出 operations 地址。
    uploadLocation = "upload-operation-id";
    gets.length = 0;
    var bareUploadRun = await runUploader({ EDGE_UPLOAD: "on" });
    ok("上传 Location 只给操作 ID 时按文档路径轮询",
      bareUploadRun.code === 0 &&
      uploads.length === 1 &&
      /草稿已上传但未发布/.test(bareUploadRun.out) &&
      gets.indexOf("/v1/products/product-1/submissions/draft/package/operations/upload-operation-id") >= 0);
    uploadLocation = "";

    uploads.length = 0;
    uploadStatus = { code: 410, body: { message: "deprecated" } };
    var gone = await runUploader({ EDGE_UPLOAD: "on" });
    ok("接口返回 410 时给出可操作的提示",
      gone.code === 1 &&
      /上传失败：HTTP 410/.test(gone.out) &&
      /Publish API v1\.1/.test(gone.out));
    uploadStatus = { code: 202, body: {} };

    uploads.length = 0;
    probeStatus = 404;
    var probeOk = await runUploader({}, ["--check"]);
    ok("--check 零写入探测凭据，认证通过时返回 404 也算可用",
      probeOk.code === 0 &&
      uploads.length === 0 &&
      /凭据可用/.test(probeOk.out));

    probeStatus = 401;
    var probeBad = await runUploader({}, ["--check"]);
    ok("--check 遇到 401 时报凭据被拒绝",
      probeBad.code === 1 &&
      uploads.length === 0 &&
      /凭据被拒绝/.test(probeBad.out));
    probeStatus = 404;

    uploads.length = 0;
    operations["upload-operation-id"] = 2;
    operations["publish-operation-id"] = 2;
    var publishRun = await runUploader({ EDGE_UPLOAD: "on" }, [zipPath, "--publish"]);
    ok("--publish 时先上传草稿再提交发布",
      publishRun.code === 0 &&
      uploads.length === 2 &&
      uploads[0].kind === "package" &&
      uploads[1].kind === "publish" &&
      uploads[1].path === "/v1/products/product-1/submissions" &&
      /已提交 Edge 商店发布/.test(publishRun.out) &&
      operations["upload-operation-id"] === 1 &&
      operations["publish-operation-id"] === 1);

    uploads.length = 0;
    publishLocation = "publish-operation-id";
    gets.length = 0;
    var barePublishRun = await runUploader({ EDGE_UPLOAD: "on" }, ["--publish-only"]);
    ok("发布 Location 只给操作 ID 时按文档路径轮询",
      barePublishRun.code === 0 &&
      uploads.length === 1 &&
      uploads[0].kind === "publish" &&
      /已提交 Edge 商店发布/.test(barePublishRun.out) &&
      gets.indexOf("/v1/products/product-1/submissions/operations/publish-operation-id") >= 0);

    uploads.length = 0;
    publishLocation = "/v1/products/product-1/50c375a3-6051-4832-a234-fb2cb6e07e75";
    var unresolvedPublish = await runUploader({ EDGE_UPLOAD: "on", EDGE_UNRESOLVED_GRACE_MS: "0" }, ["--publish-only"]);
    ok("发布 Location 不是 operations 资源时按已受理处理",
      unresolvedPublish.code === 0 &&
      uploads.length === 1 &&
      uploads[0].kind === "publish" &&
      /持续 404/.test(unresolvedPublish.out) &&
      /已提交 Edge 商店发布/.test(unresolvedPublish.out));
    publishLocation = "";

    uploads.length = 0;
    operations["publish-operation-id"] = 2;
    var publishOnlyRun = await runUploader({ EDGE_UPLOAD: "on" }, ["--publish-only"]);
    ok("--publish-only 跳过上传，只提交已有草稿发布",
      publishOnlyRun.code === 0 &&
      uploads.length === 1 &&
      uploads[0].kind === "publish" &&
      uploads[0].path === "/v1/products/product-1/submissions" &&
      /跳过上传，直接提交已有草稿发布/.test(publishOnlyRun.out) &&
      /已提交 Edge 商店发布/.test(publishOnlyRun.out));

    failedPublishBody = {
      status: "Failed",
      errorCode: "InProgressSubmission",
      message: "Can't publish extension as your extension submission is in progress. Please try again later."
    };
    uploads.length = 0;
    var inProgressPublish = await runUploader({ EDGE_UPLOAD: "on" }, [zipPath, "--publish"]);
    ok("已有提交审核中时保留草稿并按已知情况成功退出",
      inProgressPublish.code === 0 &&
      uploads.length === 2 &&
      uploads[1].kind === "publish" &&
      /InProgressSubmission/.test(inProgressPublish.out) &&
      /publish_only/.test(inProgressPublish.out));
    uploads.length = 0;
    var inProgressOnly = await runUploader({ EDGE_UPLOAD: "on" }, ["--publish-only"]);
    ok("--publish-only 遇到已有提交审核中时同样提示草稿待补发",
      inProgressOnly.code === 0 &&
      uploads.length === 1 &&
      uploads[0].kind === "publish" &&
      /InProgressSubmission/.test(inProgressOnly.out) &&
      /publish_only/.test(inProgressOnly.out));
    failedPublishBody = null;
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function testAmoSignGuards() {
  section("AMO listed 自动提交守卫");
  var http = require("http");
  var os = require("os");
  var childProcess = require("child_process");

  var signerSource = fs.readFileSync(path.join(root, ".github/scripts/amo-sign.mjs"), "utf8");
  ok("AMO 签名默认提交 listed，并先检查版本与公开上架状态",
    /process\.env\.AMO_CHANNEL \|\| "listed"/.test(signerSource) &&
    signerSource.indexOf("skipped:version-exists") >= 0 &&
    signerSource.indexOf("skipped:not-listed") >= 0 &&
    signerSource.indexOf(".amo-sign-status") >= 0);

  var manifest = readJsonFile("manifest.json");
  var version = manifest.version;
  var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oj-amo-test-"));
  var moduleDir = path.join(tmp, "web-ext-module");
  var stubDir = path.join(moduleDir, "node_modules", "web-ext");
  fs.mkdirSync(path.join(stubDir, "util"), { recursive: true });
  fs.writeFileSync(path.join(moduleDir, "package.json"), JSON.stringify({ name: "oj-timer-test", private: true }));
  fs.writeFileSync(path.join(stubDir, "package.json"), JSON.stringify({
    name: "web-ext",
    version: "8.0.0",
    type: "module",
    exports: { "./util/submit-addon": "./util/submit-addon.mjs" }
  }));
  fs.writeFileSync(path.join(stubDir, "util", "submit-addon.mjs"), [
    'import { writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    "export class JwtApiAuth {}",
    "export async function signAddon(options) {",
    "  writeFileSync(process.env.AMO_TEST_CAPTURE, JSON.stringify(options));",
    '  writeFileSync(join(options.downloadDir, "stub.xpi"), "signed");',
    '  return { downloadedFiles: ["stub.xpi"] };',
    "}"
  ].join("\n"));
  var xpiPath = path.join(tmp, "unsigned.zip");
  fs.writeFileSync(xpiPath, "zip");
  var state = { versionStatus: 404, addonStatus: 401 };
  var server = http.createServer(function (req, res) {
    req.resume();
    if (/\/versions\/[^/]+\/$/.test(req.url || "")) {
      res.writeHead(state.versionStatus, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ version: version }));
      return;
    }
    if (/\/addons\/addon\/[^/]+\/$/.test(req.url || "")) {
      res.writeHead(state.addonStatus, { "Content-Type": "application/json" });
      res.end("{}");
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end("{}");
  });
  await new Promise(function (resolve) { server.listen(0, "127.0.0.1", resolve); });
  var port = server.address().port;
  var script = path.join(root, ".github", "scripts", "amo-sign.mjs");

  function runSigner(name) {
    var outDir = path.join(tmp, "out-" + name);
    var capture = path.join(tmp, "capture-" + name + ".json");
    return new Promise(function (resolve) {
      childProcess.execFile(process.execPath, [script, xpiPath, outDir, "0"], {
        cwd: root,
        env: Object.assign({}, process.env, {
          AMO_API_BASE: "http://127.0.0.1:" + port + "/api/v5/",
          AMO_JWT_ISSUER: "issuer",
          AMO_JWT_SECRET: "secret",
          WEB_EXT_MODULE_DIR: moduleDir,
          AMO_TEST_CAPTURE: capture
        })
      }, function (error, stdout, stderr) {
        var statusFile = path.join(outDir, ".amo-sign-status");
        resolve({
          code: error ? error.code : 0,
          stdout: String(stdout || ""),
          stderr: String(stderr || ""),
          status: fs.existsSync(statusFile) ? fs.readFileSync(statusFile, "utf8").trim() : "",
          capture: fs.existsSync(capture) ? JSON.parse(fs.readFileSync(capture, "utf8")) : null,
          outDir: outDir
        });
      });
    });
  }

  try {
    state.versionStatus = 200;
    state.addonStatus = 401;
    var existing = await runSigner("existing");
    ok("AMO 已有同版本时跳过提交，不加载 web-ext",
      existing.code === 0 && existing.status === "skipped:version-exists" &&
      existing.capture === null && existing.stdout.indexOf("跳过自动提交") >= 0);

    state.versionStatus = 404;
    state.addonStatus = 401;
    var unlisted = await runSigner("unlisted");
    ok("add-on 尚未公开上架时跳过提交",
      unlisted.code === 0 && unlisted.status === "skipped:not-listed" &&
      unlisted.capture === null && unlisted.stdout.indexOf("尚未公开上架") >= 0);

    state.versionStatus = 404;
    state.addonStatus = 200;
    var listed = await runSigner("listed");
    ok("已公开上架的 add-on 以 listed 频道提交并产出 xpi",
      listed.code === 0 && listed.status === "signed" && listed.capture !== null &&
      listed.capture.channel === "listed" &&
      fs.existsSync(path.join(listed.outDir, "oj-timer-" + version + "-firefox.xpi")));
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function testCapsuleRecordsRefresh() {
  section("胶囊本题记录面板重绘");
  var uiCtx = { OJ: { i18n: { t: function (key) { return key; }, tp: function (key, n, params) { return key; } } } };
  vm.runInNewContext(fs.readFileSync(path.join(root, "content-ui.js"), "utf8"), uiCtx, { filename: "content-ui.js" });
  var ui = uiCtx.OJ.ContentUI;

  function FakeElement(id) {
    this.id = id || "";
    this.children = [];
    this._text = "";
    this.className = "";
    this.hidden = false;
    this.disabled = false;
    this.title = "";
    this.attributes = {};
    this.listeners = {};
    var classSet = {};
    this.classList = {
      add: function (name) { classSet[name] = true; },
      remove: function (name) { delete classSet[name]; },
      contains: function (name) { return !!classSet[name]; },
      toggle: function (name, force) {
        var on = force === undefined ? !classSet[name] : !!force;
        if (on) classSet[name] = true; else delete classSet[name];
        return on;
      }
    };
    this.style = {
      setProperty: function (name, value) { this[name] = value; },
      removeProperty: function (name) { delete this[name]; }
    };
    this.offsetHeight = 200;
    this.offsetWidth = 188;
  }
  Object.defineProperty(FakeElement.prototype, "textContent", {
    get: function () { return this._text; },
    set: function (v) { this._text = String(v); this.children = []; }
  });
  FakeElement.prototype.addEventListener = function (type, fn) {
    (this.listeners[type] = this.listeners[type] || []).push(fn);
  };
  FakeElement.prototype.appendChild = function (child) {
    this.children.push(child);
    return child;
  };
  FakeElement.prototype.setAttribute = function (name, value) {
    this.attributes[name] = String(value);
  };
  FakeElement.prototype.getBoundingClientRect = function () {
    if (this.id === "records") {
      return { left: 0, top: 0, right: 188, bottom: 200, width: 188, height: 200 };
    }
    return { left: 100, top: 100, right: 288, bottom: 180, width: 188, height: 80 };
  };
  FakeElement.prototype.attachShadow = function () { return shadow; };
  FakeElement.prototype.closest = function () { return null; };

  var elements = {};
  var re = /id="([^"]+)"/g;
  var m;
  while ((m = re.exec(ui.HTML))) {
    elements[m[1]] = new FakeElement(m[1]);
  }
  var shadow = {
    innerHTML: "",
    getElementById: function (id) { return elements[id] || null; },
    addEventListener: function () {}
  };
  var document = {
    readyState: "complete",
    title: "Test Problem",
    hidden: false,
    documentElement: { innerHTML: "", appendChild: function () {} },
    createElement: function () { return new FakeElement(""); },
    querySelector: function () { return null; },
    addEventListener: function () {}
  };
  var currentHistory = [
    { key: "codeforces:1900:A", title: "Test Problem", acAt: 1000, durationMs: 60000 },
    { key: "codeforces:1900:A", title: "Test Problem", acAt: 2000, durationMs: 50000 },
    { key: "codeforces:1900:B", title: "Other Problem", acAt: 3000, durationMs: 70000 }
  ];
  var storageListener = null;
  var problem = {
    key: "codeforces:1900:A",
    platform: "codeforces",
    pid: "A",
    title: "Test Problem",
    nativeId: null,
    url: "https://codeforces.com/problemset/problem/1900/A"
  };
  var OJ = {
    parseProblem: function () { return problem; },
    platformFromUrl: function () { return "codeforces"; },
    pickProblemTitle: function (raw) { return raw.filter(Boolean)[0] || ""; },
    supportsAutoCheck: function () { return false; },
    problemRecords: function (history, key) {
      return history.filter(function (rec) { return rec.key === key; });
    },
    personalBest: function (recs) { return recs[0] || null; },
    fmtRel: function () { return "刚刚"; },
    i18n: {
      apply: function () {},
      locale: function () { return "zh-CN"; },
      setPreference: function () { return "zh-CN"; },
      t: function (key, params) {
        return String(key).replace(/\{(\w+)\}/g, function (m, k) {
          return params && params[k] != null ? params[k] : m;
        });
      },
      tp: function (key, n, params) {
        var out = {};
        if (params) Object.keys(params).forEach(function (k) { out[k] = params[k]; });
        if (out.n == null) out.n = n;
        return this.t(key, out);
      }
    },
    fmtDuration: function () { return "1:00"; },
    elapsedMs: function () { return 0; },
    readState: function () {
      return Promise.resolve({ settings: {}, ui: {}, timers: {}, history: currentHistory });
    },
    mergeSettings: function (s) { return s || {}; },
    DEFAULT_SETTINGS: {},
    PLATFORMS: { codeforces: { name: "Codeforces", short: "CF" } },
    ContentUI: { CSS: ui.CSS, HTML: ui.HTML },
    Icons: { action: function () { return ""; } },
    Timer: {
      actionTones: ["start", "pause", "check", "done", "redo", "reset", "remove"],
      actionSpecs: function () {
        return [1, 2, 3, 4, 5].map(function () {
          return { disabled: false, tone: "start", icon: "play", title: "开始" };
        });
      },
      actionTone: function () { return "start"; },
      confirmFor: function () { return null; },
      describePoll: function () { return ""; }
    },
    Msg: {
      RELAY_FETCH: "RELAY_FETCH",
      START: "START",
      ACTION: "ACTION",
      POLL: "POLL",
      HELLO: "HELLO",
      AC_FOUND: "AC_FOUND",
      UI_SAVE_PILL: "UI_SAVE_PILL",
      send: function () { return Promise.resolve({ timer: null }); }
    },
    ext: {
      runtime: { id: "test-extension", onMessage: { addListener: function () {} } },
      storage: { onChanged: { addListener: function (fn) { storageListener = fn; } } }
    }
  };
  var location = { href: problem.url, origin: "https://codeforces.com" };
  var context = {
    OJ: OJ,
    document: document,
    location: location,
    window: {
      location: location,
      innerWidth: 1000,
      innerHeight: 800,
      addEventListener: function () {},
      removeEventListener: function () {}
    },
    setTimeout: function () { return 1; },
    clearTimeout: function () {},
    setInterval: function () { return 1; },
    clearInterval: function () {},
    console: console,
    URL: URL,
    URLSearchParams: URLSearchParams
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, "content.js"), "utf8"), context, { filename: "content.js" });

  async function flush() {
    await Promise.resolve();
    await Promise.resolve();
    await new Promise(function (resolve) { setImmediate(resolve); });
  }
  await flush();
  ok("胶囊记录存储监听已注册", typeof storageListener === "function");

  var screen = elements.screen;
  var keydown = screen && screen.listeners.keydown && screen.listeners.keydown[0];
  ok("胶囊记录入口注册键盘打开事件", typeof keydown === "function");
  if (keydown) keydown({ key: "Enter", preventDefault: function () {} });
  await flush();

  var head = elements.recordsHead;
  var list = elements.recordsList;
  ok("打开面板渲染标题、题号与两条本人记录",
    head.children.length === 3 && list.children.length === 2,
    { head: head.children.length, list: list.children.length });

  currentHistory = currentHistory.concat([
    { key: "codeforces:1900:A", title: "Test Problem", acAt: 4000, durationMs: 40000 }
  ]);
  if (storageListener) storageListener({ history: { newValue: currentHistory } }, "local");
  await flush();
  ok("history 更新后重绘不重复堆叠",
    head.children.length === 3 && list.children.length === 3,
    { head: head.children.length, list: list.children.length });
  if (storageListener) storageListener({ history: { newValue: currentHistory } }, "local");
  await flush();
  ok("连续 history 更新仍保持单份标题与记录",
    head.children.length === 3 && list.children.length === 3,
    { head: head.children.length, list: list.children.length });

  currentHistory = [currentHistory[0]];
  if (storageListener) storageListener({ history: { newValue: currentHistory } }, "local");
  await flush();
  ok("history 删除后记录行同步减少",
    head.children.length === 3 && list.children.length === 1,
    { head: head.children.length, list: list.children.length });
}

function testRecordLimitNotices() {
  section("记录容量与同步条数提示");
  var readFile = function (name) { return fs.readFileSync(path.join(root, name), "utf8"); };
  ok("mergeSync 结果给出保留记录的最旧时间", typeof OJ.mergeSyncHistory === "function");
  var acAt = 1700000000000;
  var many = [];
  for (var i = 0; i < 3005; i++) {
    many.push({ key: "cf:" + i, platform: "codeforces", pid: String(i), title: "t" + i, url: "https://codeforces.com/problemset/problem/1/" + i, durationMs: 60000, acAt: acAt - i * 1000, updatedAt: acAt - i * 1000, manual: false });
  }
  var merged = OJ.mergeSyncHistory(many, [], null, [], []);
  ok("同步只保留最近 3000 条并给出最旧一条时间",
    merged.history.length === OJ.SYNC_HISTORY_LIMIT && merged.oldestAcAt === acAt - 2999 * 1000,
    { len: merged.history.length, oldest: merged.oldestAcAt });
  var shortMerged = OJ.mergeSyncHistory(many.slice(0, 10), [], null, [], []);
  ok("记录未超过上限时报告条数与最旧时间", shortMerged.oldestAcAt === acAt - 9 * 1000, shortMerged);
  var db = OJ.syncHistoryInfo(many, [], null, [], []);
  ok("syncHistoryInfo 报告总数、同步条数与被截断条数",
    db.total === 3005 && db.synced === OJ.SYNC_HISTORY_LIMIT && db.dropped === 5 && db.limit === OJ.SYNC_HISTORY_LIMIT,
    db);

  var popupSync = readFile("popup-sync.js");
  var popupBackup = readFile("popup-backup.js");
  ok("设置页提示本机记录容量并提供归档入口",
    /function renderHistoryCapacityNote/.test(popupSync) && /historyCapNote/.test(popupSync) &&
    /function archiveOldRecords/.test(popupBackup) && /kind: "history-archive"/.test(popupBackup) &&
    /historyCapArchive/.test(readFile("popup.js")));
  var capFn = (popupSync.match(/function renderHistoryCapacityNote\(\)[\s\S]*?\n  \}/) || [""])[0];
  ok("容量警告只在超过上限时显示且与归档按钮同显",
    /var over = total > limit/.test(capFn) && /historyCapRow/.test(capFn) && /row\.hidden = !over/.test(capFn) &&
    !/0\.8/.test(capFn) && !/接近/.test(capFn) && !/total >= limit/.test(capFn));
  ok("设置页提示同步条数上限", /function renderSyncLimitNote/.test(popupSync) && /syncLimitNote/.test(popupSync) && /syncHistoryInfo/.test(popupSync));
  var html = readFile("popup.html");
  var archiveBlock = (html.match(/<div class="capRow" id="historyCapRow" hidden>[\s\S]*?<\/div>/) || [""])[0];
  var timerActions = (html.match(/<div class="dataActions">\s*<button[^>]*id="exportTimers"[\s\S]*?<\/div>/) || [""])[0];
  ok("计时与记录区提供容量提示与归档按钮",
    /id="historyCapNote"/.test(html) && /id="historyCapArchive"/.test(html) && /id="syncLimitNote"/.test(html) &&
    /id="historyCapNote"/.test(archiveBlock) && /id="historyCapArchive"/.test(archiveBlock) &&
    !/historyCapArchive/.test(timerActions));
  var popupCss = readFile("popup.css");
  ok("容量提示与归档按钮横向并排",
    /\.capRow \{ display: flex; gap: 6px; align-items: center; \}/.test(popupCss) &&
    /\.capRow \.btn \{[^}]*flex: 0 0 auto/.test(popupCss));
  ok("容量行 hidden 时真正隐藏归档按钮",
    /\.capRow\[hidden\] \{ display: none; \}/.test(popupCss));
  var i18n = readFile("common-i18n.js");
  ok("容量与同步提示文案有英文",
    /本机已存 \{n\} 条 AC 记录，已超过同步与备份保留上限 \{limit\} 条/.test(i18n) &&
    /同步只包含最近 \{n\} 条 AC 记录/.test(i18n) && /归档旧记录/.test(i18n));
}

function testEdgePreviewContracts() {
  section("边界界面预览");
  var readFile = function (name) { return fs.readFileSync(path.join(root, name), "utf8"); };
  var preview = readFile("tests/preview.html");
  var script = readFile("scripts/edge_previews.py");
  var guide = readFile("docs/edge-previews.md");
  var edgeStart = preview.indexOf("var EDGE_SCENARIOS = ");
  var edgeOpen = preview.indexOf("{", edgeStart);
  var edgeDepth = 0;
  var edgeEnd = -1;
  for (var ei = edgeOpen; edgeStart >= 0 && ei >= 0 && ei < preview.length; ei++) {
    var edgeCh = preview.charAt(ei);
    if (edgeCh === "{") edgeDepth++;
    else if (edgeCh === "}") {
      edgeDepth--;
      if (edgeDepth === 0) { edgeEnd = ei + 1; break; }
    }
  }
  var fixtures = {};
  try { fixtures = vm.runInNewContext("(" + (edgeEnd > 0 ? preview.slice(edgeOpen, edgeEnd) : "{}") + ")"); } catch (err) { fixtures = {}; }
  var fixtureKeys = Object.keys(fixtures);
  ok("预览页定义了边界夹具", fixtureKeys.length > 0 && !!fixtures["gist-3005"] && !!fixtures["repo-3005"] && !!fixtures["records-stats-platform-3005"], fixtureKeys);

  var scriptBlockMatch = script.match(/SCENARIOS = \[([\s\S]*?)\n\]\n/);
  var scriptBlock = scriptBlockMatch ? scriptBlockMatch[1] : "";
  var names = (scriptBlock.match(/"name":\s*"[^"]+"/g) || []).map(function (s) { return s.match(/"([^"]+)"$/)[1]; });
  var edges = (scriptBlock.match(/"edge":\s*"[^"]+"/g) || []).map(function (s) { return s.match(/"([^"]+)"$/)[1]; });
  var seen = {};
  var duplicated = names.filter(function (n) { if (seen[n]) return true; seen[n] = true; return false; });
  ok("边界截图场景名不重复", names.length > 0 && duplicated.length === 0, duplicated);
  ok("截图场景引用的夹具都存在", edges.every(function (e) { return !!fixtures[e]; }),
    edges.filter(function (e) { return !fixtures[e]; }));
  ok("每个边界夹具都有对应截图", fixtureKeys.every(function (k) { return edges.indexOf(k) >= 0; }),
    fixtureKeys.filter(function (k) { return edges.indexOf(k) < 0; }));
  ok("边界截图文档列出全部场景", names.every(function (n) { return guide.indexOf("`" + n + "`") >= 0; }),
    names.filter(function (n) { return guide.indexOf("`" + n + "`") < 0; }));
  ok("预览页的 edgetest 会执行边界断言",
    /params\.get\("edgetest"\)/.test(preview) && /function runEdgeUiTest\(\)/.test(preview) &&
    /EDGE_UI_PASS/.test(preview) && /EDGE_UI_FAIL/.test(preview));
  ok("截图脚本左对齐并传入当前版本",
    /"doc": "1"/.test(script) && /"edgetest": "1"/.test(script) &&
    /read_version\(\)/.test(script) && /version-name\.txt/.test(script));
  ok("边界截图文档说明运行命令与输出目录",
    /python scripts\/edge_previews\.py/.test(guide) && /dist\/edge-previews\//.test(guide));
  ok("项目文档链接边界界面截图说明",
    /edge-previews\.md/.test(readFile("docs/README.md")) &&
    /scripts\/edge_previews\.py/.test(readFile("CONTRIBUTING.md")) &&
    /scripts\/edge_previews\.py/.test(readFile("docs/versioning.md")) &&
    /docs\/edge-previews\.md/.test(readFile("AGENTS.md")));
  var previewPill = readFile("tests/preview-pill.html");
  var previewServer = readFile("scripts/preview_server.py");
  ok("预览页在 file:// 下提示改用本地 HTTP 服务",
    /location\.protocol === "file:"/.test(preview) && /预览页加载失败/.test(preview) &&
    /location\.protocol === "file:"/.test(previewPill) && /胶囊预览加载失败/.test(previewPill) &&
    /scripts\/preview_server\.py/.test(preview) && /scripts\/preview_server\.py/.test(previewPill));
  ok("本地预览服务器可启动 HTTP 服务",
    /ThreadingHTTPServer/.test(previewServer) && /SimpleHTTPRequestHandler/.test(previewServer) &&
    /Cache-Control/.test(previewServer) && /tests\/preview\.html/.test(previewServer) &&
    /tests\/preview-pill\.html/.test(previewServer));
  ok("文档说明预览页需要本地 HTTP 服务",
    /scripts\/preview_server\.py/.test(readFile("docs/edge-previews.md")) &&
    /scripts\/preview_server\.py/.test(readFile("CONTRIBUTING.md")) &&
    /scripts\/preview_server\.py/.test(readFile("README.md")) &&
    /scripts\/preview_server\.py/.test(readFile("README.en.md")) &&
    /scripts\/preview_server\.py/.test(readFile("AGENTS.md")));
}

function testUiCssContracts() {
  section("界面样式约定");
  var popupCss = fs.readFileSync(path.join(root, "popup.css"), "utf8");
  var contentJs = ["content-ui.js", "content.js"].map(function (name) {
    return fs.readFileSync(path.join(root, name), "utf8");
  }).join("\n");
  var popupJs = readPopupScripts().map(function (name) {
    return fs.readFileSync(path.join(root, name), "utf8");
  }).join("\n");
  var popupHtml = fs.readFileSync(path.join(root, "popup.html"), "utf8");
  ok("黄按钮文字白色、阴影深棕",
    /\.btn\.yellow, \.ic\.yellow \{[^}]*--tone-text: #f2f2f2;[^}]*--tone-shadow: #4d3a0a;/.test(popupCss) &&
    /\.ic\.yellow, \.cbtn\.yellow \{[^}]*--tone-text: #f2f2f2;[^}]*--tone-shadow: #4d3a0a;/.test(contentJs));
  var hoverRule = popupCss.match(/\.field input\[type=text\]:hover[\s\S]*?\n\}/);
  ok("输入框与下拉框统一 hover 黑描边",
    /\.field input\[type=text\]:hover:not\(:disabled\):not\(\[readonly\]\):not\(:focus\)/.test(popupCss) &&
    /\.field select:hover:not\(:disabled\):not\(:focus\)/.test(popupCss) &&
    /\.backupText:hover:not\(:disabled\):not\(\[readonly\]\):not\(:focus\)/.test(popupCss) &&
    hoverRule && /outline: 2px solid var\(--edge\);/.test(hoverRule[0]) &&
    !/var\(--hi\)/.test(hoverRule[0]));
  var labelBlocks = popupHtml.match(/<label\b[^>]*>[\s\S]*?<\/label>/g) || [];
  ok("hover 描边控件不由 label 触发 hover",
    labelBlocks.every(function (block) {
      var inputs = block.match(/<input\b[^>]*>/g) || [];
      return !/<select\b/.test(block) && !/<textarea\b/.test(block) &&
        inputs.every(function (input) { return /type="checkbox"/.test(input); });
    }) &&
    !/<label\b[^>]*\bfor=/.test(popupHtml) &&
    !/document\.createElement\("label"\);\s*label\.className = "ojHandle"/.test(popupJs));
  ok("胶囊时间 hover/按下/键盘焦点描边紧贴边框且按下不改内部阴影",
    /\.screen:hover \{ outline: 2px solid var\(--edge\); outline-offset: 0; \}/.test(contentJs) &&
    /\.screen:active \{ outline: 2px solid #413f54; outline-offset: 0; \}/.test(contentJs) &&
    !/\.screen:active \{[^}]*box-shadow/.test(contentJs) &&
    /\.screen \{[^}]*box-shadow: var\(--bevel-sunken\);/.test(contentJs) &&
    !/--bevel-pressed/.test(contentJs) &&
    /\.screen:focus-visible \{ outline: 2px solid #413f54; outline-offset: 0; \}/.test(contentJs));
  ok("胶囊气泡与确认框同胶囊等宽",
    /\.pill \{[^}]*width: 188px; max-width: 300px;/.test(contentJs) &&
    /\.toast \{[^}]*right: -2px;[^}]*width: 188px;[^}]*overflow-wrap: anywhere;[^}]*pointer-events: none;[^}]*\}/.test(contentJs) &&
    !/\.toast \{[^}]*white-space: nowrap;/.test(contentJs) &&
    /\.confirm \{[^}]*right: -2px;[^}]*width: 188px;[^}]*overflow-wrap: anywhere;[^}]*\}/.test(contentJs) &&
    !/\.confirm \{[^}]*max-width: 300px;/.test(contentJs) &&
    /\.recordsPanel \{[^}]*right: -2px;[^}]*width: 188px;/.test(contentJs));
  ok("平台账号行 2px 分割线且不裁掉最后一行",
    /\.ojAccountRow \{[^}]*border-bottom: 2px solid var\(--lo\);/.test(popupCss) &&
    popupCss.indexOf(".ojAccountRow:last-child") < 0);
  ok("平台账号行按内容自适应，不再保留空占位",
    popupJs.indexOf("body.setAttribute(\"aria-hidden\", \"true\")") < 0 &&
    popupJs.indexOf("hint.setAttribute(\"aria-hidden\", \"true\")") < 0 &&
    /if \(!meta\.manualOnly && !meta\.noAccount\) \{[\s\S]*?row\.appendChild\(body\)/.test(popupJs) &&
    /if \(meta\.hint\) \{[\s\S]*?hint\.textContent = meta\.hint;[\s\S]*?row\.appendChild\(hint\)/.test(popupJs) &&
    popupJs.indexOf("保证各平台行等高") < 0 &&
    popupJs.indexOf("保证三段结构一致") < 0 &&
    !/\.ojAccountBody \{[^}]*min-height/.test(popupCss) &&
    !/\.ojAccountHint \{[^}]*min-height/.test(popupCss));
  ok("语言选择框宽度足以容纳自动选项",
    /#language \{ width: 176px; \}/.test(popupCss));
  ok("主导航只保留当前/记录/设置",
    (popupHtml.match(/<button class="tab[^"]*"[^>]*data-view="/g) || []).length === 3 &&
    popupHtml.indexOf('<button class="tab active" type="button" role="tab" data-view="now"') >= 0 &&
    popupHtml.indexOf('<button class="tab" type="button" role="tab" data-view="history"') >= 0 &&
    popupHtml.indexOf('<button class="tab" type="button" role="tab" data-view="settings"') >= 0 &&
    popupHtml.indexOf('data-view="stats"') < 0 &&
    popupHtml.indexOf('id="viewStats"') < 0 &&
    popupHtml.indexOf('id="statsHint"') < 0);
  ok("记录页头部是单枚拨码开关且默认明细",
    popupHtml.indexOf('<section class="view mode-detail" id="viewHistory" data-view="history"') >= 0 &&
    popupHtml.indexOf('<button class="modeSwitch" id="recordMode" type="button" role="switch" aria-checked="false" aria-label="显示统计视图" title="切换到统计" data-i18n-aria-label="显示统计视图" data-i18n-title="切换到统计">') >= 0 &&
    popupHtml.indexOf('<span class="modeKnob" aria-hidden="true"></span>') >= 0 &&
    popupHtml.indexOf('<span class="modeLabel modeLabelDetail" aria-hidden="true" data-i18n="明细">明细</span>') >= 0 &&
    popupHtml.indexOf('<span class="modeLabel modeLabelStats" aria-hidden="true" data-i18n="统计">统计</span>') >= 0 &&
    (popupHtml.match(/id="recordMode"/g) || []).length === 1 &&
    popupHtml.indexOf('modeSeg') < 0 &&
    popupHtml.indexOf('modeBtn') < 0 &&
    popupHtml.indexOf('data-history-mode') < 0 &&
    popupHtml.indexOf('id="historyHint"') < 0 &&
    popupHtml.indexOf('<h2><span class="statusMark" aria-hidden="true"></span><span data-i18n="记录">记录</span></h2>') >= 0 &&
    popupHtml.indexOf('<div class="detailScroll detailOnly" id="detailScroll">') >= 0 &&
    popupHtml.indexOf('id="detailScroll"') > popupHtml.indexOf('id="recordMode"') &&
    popupHtml.indexOf('id="detailScroll"') < popupHtml.indexOf('<div id="activeList"') &&
    (popupHtml.match(/<div class="sectionHead detailOnly">/g) || []).length === 2 &&
    popupHtml.indexOf('<div id="activeList" class="list history detailOnly"></div>') >= 0 &&
    popupHtml.indexOf('<div id="histList" class="list history detailOnly"></div>') >= 0 &&
    popupHtml.indexOf('<div class="statsNav statsOnly" id="statsNav" role="tablist" aria-label="统计平台切换" data-i18n-aria-label="统计平台切换"></div>') >= 0 &&
    popupHtml.indexOf('<div class="statsScroll statsOnly" id="statsScroll">') >= 0);
  ok("记录页模式样式与显隐规则",
    /\.modeSwitch \{[^}]*width: 96px;[^}]*height: 32px;[^}]*margin: 0 0 0 auto;[^}]*background: #2b5a84;[^}]*border: 2px solid #f2f2f2;[^}]*box-shadow: inset 0 4px 0 #283a4e;[^}]*font: 600 12px\/1 var\(--font\);[^}]*transition: background-color 180ms ease, box-shadow 180ms ease;/.test(popupCss) &&
    /\.modeSwitch\[aria-checked="true"\] \{[^}]*background: #5e3a8e;[^}]*box-shadow: inset 0 4px 0 #382b4a;/.test(popupCss) &&
    popupCss.indexOf(".modeSwitch:hover { background: #326b9d; }") >= 0 &&
    popupCss.indexOf('.modeSwitch[aria-checked="true"]:hover { background: #7b4fb4; }') >= 0 &&
    /\.modeKnob \{[^}]*top: 2px;[^}]*left: 3px;[^}]*width: 40px;[^}]*height: 24px;[^}]*transition: transform 180ms cubic-bezier\(0\.23, 1, 0\.32, 1\);/.test(popupCss) &&
    popupCss.indexOf('.modeSwitch[aria-checked="true"] .modeKnob { transform: translateX(46px); }') >= 0 &&
    /\.modeLabel \{[^}]*top: 2px;[^}]*width: 46px;[^}]*height: 24px;[^}]*line-height: 24px;[^}]*text-shadow: 0 1px 0 #283a4e;[^}]*transition: color 180ms ease, text-shadow 180ms ease;/.test(popupCss) &&
    popupCss.indexOf(".modeLabelDetail { left: 0; }") >= 0 &&
    popupCss.indexOf(".modeLabelStats { left: 46px; }") >= 0 &&
    popupCss.indexOf('.modeSwitch[aria-checked="true"] .modeLabel { text-shadow: 0 1px 0 #382b4a; }') >= 0 &&
    /\.modeSwitch\[aria-checked="false"\] \.modeLabelDetail,\s*\.modeSwitch\[aria-checked="true"\] \.modeLabelStats \{/.test(popupCss) &&
    popupCss.indexOf("#viewHistory .viewHead { align-items: center; }") >= 0 &&
    /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.modeSwitch,[\s\S]*?\.modeKnob,[\s\S]*?\.modeLabel \{ transition: none; \}/.test(popupCss) &&
    popupCss.indexOf(".modeSeg") < 0 &&
    popupCss.indexOf(".modeBtn") < 0 &&
    /#viewHistory\.mode-detail,\s*#viewHistory\.mode-stats \{[^}]*gap: 0;[^}]*overflow: hidden;[^}]*padding-right: 0;/.test(popupCss) &&
    /\.detailScroll \{[^}]*flex: 1 1 auto;[^}]*min-height: 0;[^}]*display: flex;[^}]*flex-direction: column;[^}]*gap: 5px;[^}]*padding: 0 3px 0 0;[^}]*overflow-y: auto;/.test(popupCss) &&
    popupCss.indexOf(".detailScroll > * { flex-shrink: 0; }") >= 0 &&
    popupCss.indexOf("#viewHistory.mode-detail .statsOnly { display: none; }") >= 0 &&
    popupCss.indexOf("#viewHistory.mode-stats .detailOnly { display: none !important; }") >= 0 &&
    popupCss.indexOf("#viewStats") < 0);
  ok("英文模式标签适配 96px 拨码开关",
    popupCss.indexOf('html[lang="en"] .modeLabel { font-size: 11px; letter-spacing: 0; }') >= 0);
  ok("统计滚动区与平台芯片栏留 5px 间隙且顶部内缩 4px",
    /\.statsScroll \{[^}]*gap: 5px;[^}]*margin-top: 5px;[^}]*padding: 4px 3px 0 0;[^}]*overflow-y: auto;/.test(popupCss) &&
    /\.statsSince \{[^}]*margin-top: 0;/.test(popupCss));
  ok("记录页模式脚本切换显隐、重置两滚动区并保留统计选择",
    popupJs.indexOf('var historyMode = "detail";') >= 0 &&
    popupJs.indexOf("HISTORY_HINTS") < 0 &&
    popupJs.indexOf("historyHint") < 0 &&
    popupJs.indexOf('var detailScroller = $("detailScroll");') >= 0 &&
    popupJs.indexOf('if (detailScroller) detailScroller.scrollTop = 0;') >= 0 &&
    popupJs.indexOf('activeView.querySelector(".detailScroll")') >= 0 &&
    popupJs.indexOf('function setHistoryMode(mode) {') >= 0 &&
    popupJs.indexOf('function setupHistoryMode() {') >= 0 &&
    popupJs.indexOf('view.classList.toggle("mode-detail", next === "detail");') >= 0 &&
    popupJs.indexOf('view.classList.toggle("mode-stats", next === "stats");') >= 0 &&
    popupJs.indexOf('var toggle = $("recordMode");') >= 0 &&
    popupJs.indexOf('toggle.setAttribute("aria-checked", on ? "true" : "false");') >= 0 &&
    popupJs.indexOf('toggle.setAttribute("title", on ? OJ.i18n.t("切换到明细") : OJ.i18n.t("切换到统计"));') >= 0 &&
    popupJs.indexOf('toggle.addEventListener("click", function () {') >= 0 &&
    popupJs.indexOf('setHistoryMode(historyMode === "stats" ? "detail" : "stats");') >= 0 &&
    popupJs.indexOf('buttons[i].setAttribute("aria-pressed"') < 0 &&
    popupJs.indexOf('setupTabs();') >= 0 &&
    popupJs.indexOf('setupTabs();') < popupJs.indexOf('setupHistoryMode();') &&
    popupJs.indexOf('label.title = OJ.i18n.t("在记录页统计中显示 {name}").replace("{name}", meta.name);') >= 0 &&
    popupJs.indexOf('$("statsHint")') < 0);
  var firefoxBlock = popupCss.match(/@supports not selector\(::-webkit-scrollbar\) \{\s*html \{ width: 372px;[^}]*\}\s*body \{ width: 372px; padding: 8px;[^}]*\}\s*\}/);
  ok("Firefox 弹窗在圆角外壳内保留 8px 安全边距", !!firefoxBlock);
  ok("Firefox 弹窗安全边距保留扩展背景（非透明）", !!firefoxBlock && !/background:\s*transparent/.test(firefoxBlock[0]));
  var firefoxScrollbarBlock = popupCss.match(/@supports not selector\(::-webkit-scrollbar\) \{\s*\.view,\s*\.timeRail \{\s*scrollbar-width: auto;\s*scrollbar-color: #cbccd4 #9a9fb4;\s*\}\s*\}/);
  ok("Firefox 滚动条轨道使用规范槽色 #9a9fb4",
    !!firefoxScrollbarBlock &&
    popupCss.indexOf("scrollbar-color: #cbccd4 #878fa5") < 0);
  ok("Firefox 弹窗使用常显的 18px 自绘滚动条",
    popupCss.indexOf(".fxScrollTarget { scrollbar-width: none; }") >= 0 &&
    /\.fxScrollTarget\.hasFxScrollbar\.view,\s*\.fxScrollTarget\.hasFxScrollbar\.detailScroll,\s*\.fxScrollTarget\.hasFxScrollbar\.statsScroll \{ padding-right: 21px; \}/.test(popupCss) &&
    popupCss.indexOf(".fxScrollTarget.hasFxScrollbar.backupText { padding-right: 24px; }") >= 0 &&
    /\.fxScrollbar \{[^}]*width: 18px;[^}]*background-color: #cbccd4;/.test(popupCss) &&
    /\.fxScrollbar\.isOn \{ display: block; \}/.test(popupCss) &&
    /\.fxScrollThumb \{[^}]*min-height: 48px;[^}]*background-color: #878fa5;[^}]*border: 2px solid #413f54;/.test(popupCss));
  ok("Firefox 自绘滚动条脚本随弹窗加载",
    popupHtml.indexOf('<script src="popup-scrollbar.js"></script>') >= 0);
  ok("同步输入框内容写入会话草稿并在成功/断开后清理",
    popupJs.indexOf('syncDraft: { token: "", gist: "", repo: "" }') >= 0 &&
    popupJs.indexOf("function rememberSyncDraft()") >= 0 &&
    popupJs.indexOf("OJ.readSyncDraft()") >= 0 &&
    popupJs.indexOf("OJ.saveSyncDraft(state.syncDraft)") >= 0 &&
    popupJs.indexOf("OJ.clearSyncDraft()") >= 0 &&
    popupJs.indexOf('$("syncToken").addEventListener("input", rememberSyncDraft);') >= 0 &&
    popupJs.indexOf('$("syncGist").addEventListener("input", rememberSyncDraft);') >= 0 &&
    popupJs.indexOf('$("syncRepo").addEventListener("input", rememberSyncDraft);') >= 0 &&
    popupJs.indexOf('$("syncProvider").addEventListener("change", setSyncProvider);') >= 0 &&
    popupJs.indexOf("function setSyncProvider()") >= 0 &&
    popupJs.indexOf("function renderSyncUi()") >= 0 &&
    popupJs.indexOf('window.addEventListener("pagehide", function () {') >= 0);
  var popupSyncJs = fs.readFileSync(path.join(root, "popup-sync.js"), "utf8");
  ok("设置页提供云端存储方式与仓库同步行",
    popupHtml.indexOf('id="syncProvider"') >= 0 &&
    popupHtml.indexOf('id="syncGistRow"') >= 0 &&
    popupHtml.indexOf('id="syncRepoRow"') >= 0 &&
    popupHtml.indexOf('id="syncRepo"') >= 0 &&
    popupHtml.indexOf('id="syncOpenRepo"') >= 0 &&
    popupHtml.indexOf('id="syncGistNote"') >= 0 &&
    popupHtml.indexOf('id="syncRepoNote"') >= 0 &&
    !/id="syncGistRow"[^>]*\bhidden\b/.test(popupHtml) &&
    /id="syncRepoRow"[^>]*\bhidden\b/.test(popupHtml) &&
    /id="syncRepoNote"[^>]*\bhidden\b/.test(popupHtml) &&
    popupCss.indexOf("#syncGistRow[hidden]") >= 0 &&
    popupCss.indexOf("#syncRepoRow[hidden]") >= 0 &&
    popupCss.indexOf("#syncGistNote[hidden]") >= 0 &&
    popupCss.indexOf("#syncRepoNote[hidden]") >= 0 &&
    popupHtml.indexOf("公开") >= 0 &&
    !/必须私有|必须使用私有|必须保持 secret/.test(popupHtml));
  ok("同步界面按存储方式发送仓库与 Gist 参数",
    popupSyncJs.indexOf("OJ.Msg.SYNC_SET_PROVIDER") >= 0 &&
    popupSyncJs.indexOf("provider: state.sync.provider") >= 0 &&
    popupSyncJs.indexOf("repo: repo") >= 0 &&
    popupSyncJs.indexOf("provider: provider") >= 0 &&
    popupSyncJs.indexOf("OJP.setSyncProvider = setSyncProvider;") >= 0 &&
    popupSyncJs.indexOf("OJP.renderSyncUi = renderSyncUi;") >= 0);
  var selectStyleBlock = popupCss.match(/\.field select,\s*\.statsSince select \{([^}]*)\}/);
  ok("三个下拉框统一使用旧统计页下拉框样式",
    !!selectStyleBlock &&
    /height: 24px;/.test(selectStyleBlock[1]) &&
    /padding: 0 4px;/.test(selectStyleBlock[1]) &&
    /font: 600 11px\/1 var\(--font\);/.test(selectStyleBlock[1]) &&
    /background-color: var\(--recess\);/.test(selectStyleBlock[1]) &&
    /border: 2px solid var\(--rim\);/.test(selectStyleBlock[1]) &&
    !/appearance: none;/.test(selectStyleBlock[1]) &&
    !/background-image:/.test(selectStyleBlock[1]) &&
    !/background-size: 7px 5px;/.test(popupCss));
}
function hasHan(text) {
  return /[\u3400-\u9fff]/.test(text);
}
function placeholdersOf(text) {
  var out = [];
  var re = /\{([A-Za-z0-9_]+)\}/g;
  var m;
  while ((m = re.exec(text))) {
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  return out.sort().join(",");
}

function testI18nResources() {
  section("中英文 i18n 资源与清单");
  var manifest = readJsonFile("manifest.json");
  ok("清单默认语言为 en，名称与描述走 _locales",
    manifest.default_locale === "en" &&
    manifest.name === "__MSG_extensionName__" &&
    manifest.description === "__MSG_extensionDescription__", {
    default_locale: manifest.default_locale, name: manifest.name, description: manifest.description
  });
  var enPath = path.join(root, "_locales", "en", "messages.json");
  var zhPath = path.join(root, "_locales", "zh_CN", "messages.json");
  var enMessages = fs.existsSync(enPath) ? JSON.parse(fs.readFileSync(enPath, "utf8")) : null;
  var zhMessages = fs.existsSync(zhPath) ? JSON.parse(fs.readFileSync(zhPath, "utf8")) : null;
  ok("en/zh_CN 消息文件存在且包含名称与描述",
    !!enMessages && !!zhMessages &&
    ["extensionName", "extensionDescription"].every(function (key) {
      return enMessages[key] && typeof enMessages[key].message === "string" && enMessages[key].message.length > 0 &&
        zhMessages[key] && typeof zhMessages[key].message === "string" && zhMessages[key].message.length > 0;
    }));
  ok("英文消息不含中文",
    !!enMessages && !hasHan(enMessages.extensionName.message) && !hasHan(enMessages.extensionDescription.message));
  /* Chrome Web Store 拒绝 locale 描述超过 132 个字符，打包前就必须拦住。 */
  ok("商店描述不超过 132 字符",
    !!enMessages && !!zhMessages &&
    enMessages.extensionDescription.message.length <= 132 &&
    zhMessages.extensionDescription.message.length <= 132,
    { en: enMessages && enMessages.extensionDescription.message.length, zh: zhMessages && zhMessages.extensionDescription.message.length });
  var packageFiles = readPackageWhitelist();
  ok("打包白名单包含 i18n 脚本与 _locales",
    packageFiles.indexOf("common-i18n.js") >= 0 &&
    packageFiles.indexOf("_locales/en/messages.json") >= 0 &&
    packageFiles.indexOf("_locales/zh_CN/messages.json") >= 0);
}

async function testI18nRuntime() {
  section("中英文 i18n 运行期");
  var sourceFiles = fs.readdirSync(root).filter(function (name) {
    return /\.js$/.test(name) &&
      (/^(common|background|content|popup)/.test(name) || name === "polling.js");
  });
  var enCtx = {
    chrome: {
      runtime: { getManifest: function () { return { version: "1.0.0" }; } },
      i18n: { getUILanguage: function () { return "en"; } }
    },
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout
  };
  vm.createContext(enCtx);
  ["common.js", "common-backup.js", "common-i18n.js", "common-timer.js"].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), enCtx, { filename: f });
  });
  var en = enCtx.OJ.i18n;
  var OJEn = enCtx.OJ;
  ok("默认语言设置为 auto，设置归一化只接受 auto/en/zh-CN",
    OJEn.DEFAULT_SETTINGS.language === "auto" &&
    OJEn.mergeSettings({ language: "en" }).language === "en" &&
    OJEn.mergeSettings({ language: "zh-CN" }).language === "zh-CN" &&
    OJEn.mergeSettings({ language: "bad" }).language === "auto" &&
    OJEn.mergeSettings({ language: "zh-TW" }).language === "auto", {
      def: OJEn.DEFAULT_SETTINGS.language
    });
  ok("英文环境 locale 为 en", en.locale() === "en", en.locale());
  ok("英文下返回英文翻译与占位符替换",
    en.t("开始") === "Start" &&
    en.t("发现新版本 {tag}", { tag: "v2.0.0" }) === "New version v2.0.0" &&
    en.t("检测出错：{error}", { error: "boom" }) === "Check failed: boom", {
      start: en.t("开始"), update: en.t("发现新版本 {tag}", { tag: "v2.0.0" })
    });
  ok("英文单复数按数量选择",
    en.tp("还有 {n} 条更早记录", 1, { n: 1 }) === "1 more earlier record" &&
    en.tp("还有 {n} 条更早记录", 2, { n: 2 }) === "2 more earlier records", [
      en.tp("还有 {n} 条更早记录", 1, { n: 1 }), en.tp("还有 {n} 条更早记录", 2, { n: 2 })
    ]);
  var enPlatforms = enCtx.OJ.PLATFORMS;
  ok("英文平台元数据本地化且 ID 不变",
    enPlatforms.luogu.name === "Luogu" &&
    enPlatforms.nowcoder.name === "NowCoder" &&
    enPlatforms.nowcoder.short === "NC" &&
    enPlatforms.codeforces.accountLabel === "Username", {
      luogu: enPlatforms.luogu && enPlatforms.luogu.name,
      nowcoder: enPlatforms.nowcoder && enPlatforms.nowcoder.name,
      short: enPlatforms.nowcoder && enPlatforms.nowcoder.short,
      cfLabel: enPlatforms.codeforces && enPlatforms.codeforces.accountLabel
    });
  ok("中文环境保持中文文案与平台名",
    OJ.i18n.locale() === "zh-CN" &&
    OJ.i18n.t("开始") === "开始" &&
    OJ.i18n.tp("还有 {n} 条更早记录", 1, { n: 1 }) === "还有 1 条更早记录" &&
    OJ.PLATFORMS.luogu.name === "洛谷" && OJ.PLATFORMS.nowcoder.short === "牛客", {
      locale: OJ.i18n.locale(), luogu: OJ.PLATFORMS.luogu.name
    });

  enCtx.chrome.storage = {
    local: {
      get: function () { return Promise.resolve({ settings: { language: "zh-CN" } }); }
    }
  };
  await en.init();
  ok("init 读取手动语言设置并切换界面语言",
    en.preference() === "zh-CN" && en.locale() === "zh-CN" &&
    en.t("开始") === "开始" && OJEn.PLATFORMS.luogu.name === "洛谷" &&
    OJEn.PLATFORMS.nowcoder.short === "牛客", {
      pref: en.preference(), locale: en.locale(), luogu: OJEn.PLATFORMS.luogu.name
    });
  en.setPreference("en");
  ok("手动切到 English 时文案与平台名恢复英文",
    en.preference() === "en" && en.locale() === "en" &&
    en.t("开始") === "Start" && OJEn.PLATFORMS.luogu.name === "Luogu" &&
    OJEn.PLATFORMS.nowcoder.short === "NC" && OJEn.PLATFORMS.nowcoder.name === "NowCoder", {
      pref: en.preference(), locale: en.locale(), luogu: OJEn.PLATFORMS.luogu.name
    });
  en.setPreference("zh-CN");
  ok("手动切回简体中文时平台名可从英文恢复中文",
    en.locale() === "zh-CN" && OJEn.PLATFORMS.luogu.name === "洛谷" &&
    OJEn.PLATFORMS.nowcoder.short === "牛客" && OJEn.PLATFORMS.nowcoder.name === "牛客", {
      lo: OJEn.PLATFORMS.luogu.name, nc: OJEn.PLATFORMS.nowcoder.name
    });
  en.setPreference("auto");
  ok("自动模式跟随浏览器语言并保留可逆平台名",
    en.preference() === "auto" && en.locale() === "en" &&
    en.t("开始") === "Start" && OJEn.PLATFORMS.luogu.name === "Luogu", {
      pref: en.preference(), locale: en.locale()
    });

  var dict = en.EN || {};
  var dictKeys = Object.keys(dict);
  var badValue = dictKeys.filter(function (key) { return hasHan(String(dict[key])); });
  ok("英文字典值不残留中文", badValue.length === 0, badValue);
  var badPlaceholder = [];
  dictKeys.forEach(function (key) {
    var base = key.replace(/_(one|other)$/, "");
    var basePlaceholders = placeholdersOf(base);
    var valuePlaceholders = placeholdersOf(String(dict[key]));
    if (basePlaceholders !== valuePlaceholders) badPlaceholder.push(key + " => " + dict[key]);
  });
  ok("英文字典占位符与原文一致", badPlaceholder.length === 0, badPlaceholder);

  var missing = [];
  sourceFiles.forEach(function (name) {
    var src = fs.readFileSync(path.join(root, name), "utf8");
    var re = /(?:OJ\.i18n\.(?:t|tp)|tr|trSync)\(\s*"((?:[^"\\]|\\.)*)"/g;
    var m;
    while ((m = re.exec(src))) {
      var key = m[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\");
      if (!(key in dict) && !((key + "_one") in dict) && !((key + "_other") in dict)) {
        missing.push(name + ": " + key);
      }
    }
  });
  var popupHtml = fs.readFileSync(path.join(root, "popup.html"), "utf8");
  ["popup.html", "content-ui.js"].forEach(function (name) {
    var source = fs.readFileSync(path.join(root, name), "utf8");
    var attrRe = /data-i18n(?:-[a-z-]+)?="([^"]+)"/g;
    var am;
    while ((am = attrRe.exec(source))) {
      var attrKey = am[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
      if (!(attrKey in dict)) missing.push(name + ": " + attrKey);
    }
  });
  ok("运行期 t()/tr() 与 popup/content-ui data-i18n 的键都有英文翻译", missing.length === 0, missing);
  ok("设置页提供语言选择，语言名称用自身语言显示",
    /<select id="language"/.test(popupHtml) &&
    /<option value="auto"[^>]*data-i18n="自动"/.test(popupHtml) &&
    /<option value="en">English<\/option>/.test(popupHtml) &&
    /<option value="zh-CN">简体中文<\/option>/.test(popupHtml), "language select");
}

async function testLanguageSetting() {
  section("界面语言设置与后台持久化");
  var r1 = await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { language: "en" } });
  ok("保存英文设置后运行期切到英文",
    r1 && r1.ok && r1.settings && r1.settings.language === "en" &&
    store.settings.language === "en" && OJ.i18n.locale() === "en" &&
    OJ.i18n.t("开始") === "Start" && OJ.PLATFORMS.luogu.name === "Luogu", {
      res: r1 && r1.settings && r1.settings.language, locale: OJ.i18n.locale()
    });
  var r2 = await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { language: "zh-CN" } });
  ok("保存中文设置后运行期切回中文",
    r2 && r2.ok && r2.settings.language === "zh-CN" &&
    store.settings.language === "zh-CN" && OJ.i18n.locale() === "zh-CN" &&
    OJ.i18n.t("开始") === "开始" && OJ.PLATFORMS.luogu.name === "洛谷", {
      locale: OJ.i18n.locale(), luogu: OJ.PLATFORMS.luogu.name
    });
  var r3 = await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { language: "auto" } });
  ok("保存自动设置后跟随浏览器语言",
    r3 && r3.ok && r3.settings.language === "auto" &&
    store.settings.language === "auto" && OJ.i18n.preference() === "auto" &&
    OJ.i18n.locale() === "zh-CN", { pref: OJ.i18n.preference(), locale: OJ.i18n.locale() });
  var r4 = await send({ type: OJ.Msg.SETTINGS_SAVE, settings: { language: "fr-FR" } });
  ok("非法语言设置归一化为 auto",
    r4 && r4.ok && r4.settings.language === "auto" &&
    store.settings.language === "auto" && OJ.i18n.preference() === "auto", {
      lang: r4 && r4.settings && r4.settings.language
    });
  ok("设置清洗保留合法语言并回退 auto",
    OJ.sanitizeSettings({ language: "zh-CN" }).language === "zh-CN" &&
    OJ.sanitizeSettings({ language: "fr-FR" }).language === "auto");
}

function waitForClist(fn, timeoutMs) {
  var start = Date.now();
  return new Promise(function (resolve) {
    (function check() {
      var value;
      try { value = fn(); } catch (e) { value = false; }
      if (value) return resolve(value);
      if (Date.now() - start >= (timeoutMs || 1000)) return resolve(false);
      setTimeout(check, 5);
    })();
  });
}

async function testClistDifficulty() {
  section("clist 难度");
  function reset() {
    delete store.clistConfig;
    delete store.clistRatings;
    delete store.clistRuntime;
    delete routes["https://clist.by/"];
  }
  function runtimeDefaults() {
    store.clistRuntime = { lastRequestAt: 0, backoffUntil: 0, authFailed: false, lastError: "" };
  }
  function validUrl(n) {
    return "https://codeforces.com/problemset/problem/" + n + "/A";
  }
  function queryParam(url, name) {
    var query = String(url || "").split("?")[1] || "";
    var parts = query.split("&");
    for (var i = 0; i < parts.length; i++) {
      var at = parts[i].indexOf("=");
      var key = at < 0 ? parts[i] : parts[i].slice(0, at);
      if (key === name) return decodeURIComponent(at < 0 ? "" : parts[i].slice(at + 1));
    }
    return "";
  }
  function regexAccepts(pattern, cases) {
    try {
      var re = new RegExp(pattern);
      return cases.every(function (entry) { return re.test(entry[0]) === entry[1]; });
    } catch (e) {
      return false;
    }
  }
  ok("clist 难度档位边界与颜色分级",
    OJ.difficultyTier(100) === "diff-gray" &&
    OJ.difficultyTier(1199) === "diff-gray" &&
    OJ.difficultyTier(1200) === "diff-green" &&
    OJ.difficultyTier(1399) === "diff-green" &&
    OJ.difficultyTier(1400) === "diff-cyan" &&
    OJ.difficultyTier(1599) === "diff-cyan" &&
    OJ.difficultyTier(1600) === "diff-blue" &&
    OJ.difficultyTier(1899) === "diff-blue" &&
    OJ.difficultyTier(1900) === "diff-purple" &&
    OJ.difficultyTier(2099) === "diff-purple" &&
    OJ.difficultyTier(2100) === "diff-orange" &&
    OJ.difficultyTier(2399) === "diff-orange" &&
    OJ.difficultyTier(2400) === "diff-red" &&
    OJ.difficultyTier(0) === "" && OJ.difficultyTier(-1) === "" &&
    OJ.difficultyTier(NaN) === "" && OJ.difficultyTier(Infinity) === "" &&
    OJ.difficultyTier("abc") === "", {
      gray: OJ.difficultyTier(1199), green: OJ.difficultyTier(1200),
      cyan: OJ.difficultyTier(1400), blue: OJ.difficultyTier(1600),
      purple: OJ.difficultyTier(1900), orange: OJ.difficultyTier(2100),
      red: OJ.difficultyTier(2400)
    });
  ok("clist 消息常量存在",
    OJ.Msg.CLIST_GET === "clist:get" &&
    OJ.Msg.CLIST_SAVE === "clist:save" &&
    OJ.Msg.CLIST_CLEAR_CREDENTIALS === "clist:clearCredentials" &&
    OJ.Msg.CLIST_CLEAR_CACHE === "clist:clearCache" &&
    OJ.Msg.CLIST_ENSURE === "clist:ensure", OJ.Msg);

  reset();
  var g0 = await send({ type: "clist:get" });
  ok("clist:get 默认关闭且返回安全摘要",
    g0 && g0.ok === true && g0.enabled === false && g0.username === "" &&
    g0.hasApiKey === false && g0.cache && g0.cache.rated === 0 && g0.cache.unrated === 0 &&
    g0.runtime && g0.runtime.authFailed === false && g0.runtime.backoffUntil === 0 &&
    g0.runtime.lastError === "" && g0.apiKey === undefined, g0);
  var saved = await send({ type: "clist:save", enabled: true, username: " alice ", apiKey: " secret " });
  ok("clist:save 清洗凭据并返回安全摘要，不写入设置",
    saved && saved.ok && saved.enabled === true && saved.username === "alice" &&
    saved.hasApiKey === true && saved.apiKey === undefined &&
    store.clistConfig.apiKey === "secret" && !("clistConfig" in store.settings) &&
    JSON.stringify(store.settings).indexOf("secret") < 0, { saved: saved, config: store.clistConfig });
  var keep = await send({ type: "clist:save", username: "bob", apiKey: "" });
  ok("clist:save 空 API Key 保持原值",
    keep && keep.ok && keep.username === "bob" && keep.hasApiKey === true &&
    store.clistConfig.apiKey === "secret", { keep: keep, config: store.clistConfig });

  reset();
  await send({ type: "clist:save", enabled: true, username: "alice", apiKey: "secret" });
  runtimeDefaults();
  var calls = [];
  routes["https://clist.by/"] = function (url, options) {
    calls.push({ url: url, options: options });
    return { objects: [{ url: "https://codeforces.com/contest/1/problem/A", rating: 1600 }] };
  };
  var e1 = await send({ type: "clist:ensure", items: [
    { key: "cf:2B", url: validUrl(1) },
    { key: "cf:1A", url: validUrl(1) },
    { key: "cf:1A", url: validUrl(1) },
    { key: "bad", url: "https://example.com/problem/1" }
  ] });
  var got = await waitForClist(function () {
    return store.clistRatings && store.clistRatings.entries && store.clistRatings.entries["cf:1A"];
  }, 1500);
  ok("clist:ensure 校验 key/URL 且只排队一条",
    e1 && e1.ok && e1.queued === 1 && calls.length === 1 && got, { e1: e1, calls: calls.length });
  var reqUrl = (calls[0] && calls[0].url) || "";
  var regexText = queryParam(reqUrl, "url__regex");
  var cfRegex = null;
  try { cfRegex = new RegExp(regexText); } catch (e) { cfRegex = null; }
  ok("clist codeforces 请求使用 contest/problemset/gym 交替正则与 ApiKey 头",
    reqUrl.indexOf("https://clist.by/api/v4/problem/?") === 0 &&
    queryParam(reqUrl, "archive_url__regex") === "" &&
    !!cfRegex &&
    cfRegex.test("https://codeforces.com/contest/1/problem/A") &&
    cfRegex.test("https://codeforces.com/problemset/problem/1/A") &&
    cfRegex.test("https://codeforces.com/gym/1/problem/A") &&
    !cfRegex.test("https://codeforces.com/problemset/problem/2/A") &&
    calls[0].options.headers.Authorization === "ApiKey alice:secret" &&
    calls[0].options.credentials === "omit",
    { reqUrl: reqUrl, regexText: regexText, headers: calls[0] && calls[0].options.headers });
  ok("clist 响应写入 rated 缓存",
    got && got.status === "rated" && got.rating === 1600 && got.url === validUrl(1), got);

  runtimeDefaults();
  var before = calls.length;
  var e2 = await send({ type: "clist:ensure", items: [{ key: "cf:1A", url: validUrl(1) }] });
  await new Promise(function (resolve) { setTimeout(resolve, 30); });
  ok("clist rated 缓存命中不重复请求", e2 && e2.ok && e2.queued === 0 && calls.length === before, { e2: e2, calls: calls.length });

  routes["https://clist.by/"] = function (url, options) {
    calls.push({ url: url, options: options });
    return { objects: [] };
  };
  runtimeDefaults();
  var beforeU = calls.length;
  var u1 = await send({ type: "clist:ensure", items: [{ key: "cf:2A", url: validUrl(2) }] });
  var gotU = await waitForClist(function () {
    return store.clistRatings.entries["cf:2A"];
  }, 1500);
  ok("clist 空响应记为 unrated",
    u1 && u1.queued === 1 && gotU && gotU.status === "unrated" && gotU.rating === null, gotU);
  runtimeDefaults();
  var u2 = await send({ type: "clist:ensure", items: [{ key: "cf:2A", url: validUrl(2) }] });
  await new Promise(function (resolve) { setTimeout(resolve, 30); });
  ok("clist 未过期 unrated 不重复请求", u2.queued === 0 && calls.length === beforeU + 1, { u2: u2, calls: calls.length - beforeU });
  store.clistRatings.entries["cf:2A"].fetchedAt = Date.now() - 7 * 24 * 3600 * 1000 - 1000;
  routes["https://clist.by/"] = function (url, options) {
    calls.push({ url: url, options: options });
    return { objects: [{ url: validUrl(2), rating: 1300 }] };
  };
  runtimeDefaults();
  var u3 = await send({ type: "clist:ensure", items: [{ key: "cf:2A", url: validUrl(2) }] });
  var gotU2 = await waitForClist(function () {
    return store.clistRatings.entries["cf:2A"] && store.clistRatings.entries["cf:2A"].status === "rated";
  }, 1500);
  ok("clist 过期 unrated 重新查询并更新",
    u3 && u3.queued === 1 && gotU2 && store.clistRatings.entries["cf:2A"].rating === 1300,
    store.clistRatings.entries["cf:2A"]);

  reset();
  await send({ type: "clist:save", enabled: true, username: "alice", apiKey: "secret" });
  runtimeDefaults();
  calls = [];
  routes["https://clist.by/"] = function (url, options) {
    calls.push({ url: url, options: options });
    return { objects: [{
      url: "https://www.luogu.com.cn/problem/P9659?contestId=134300",
      archive_url: "https://www.luogu.com.cn/problem/P9659",
      rating: 1966
    }] };
  };
  var eL = await send({ type: "clist:ensure", items: [
    { key: "lg:P9659", url: "https://www.luogu.com.cn/problem/P9659" }
  ] });
  var gotL = await waitForClist(function () {
    return store.clistRatings && store.clistRatings.entries && store.clistRatings.entries["lg:P9659"];
  }, 1500);
  var luoguUrl = (calls[0] && calls[0].url) || "";
  ok("clist luogu 使用 archive_url 查询并命中带查询串的对象",
    eL && eL.queued === 1 && gotL && gotL.status === "rated" && gotL.rating === 1966 &&
    gotL.url === "https://www.luogu.com.cn/problem/P9659" &&
    queryParam(luoguUrl, "url__regex") === "" &&
    regexAccepts(queryParam(luoguUrl, "archive_url__regex"), [
      ["https://www.luogu.com.cn/problem/P9659", true],
      ["https://luogu.com.cn/problem/P9659", true],
      ["https://www.luogu.com.cn/problem/P1046", false]
    ]),
    { eL: eL, gotL: gotL, reqUrl: luoguUrl, regex: queryParam(luoguUrl, "archive_url__regex") });

  reset();
  await send({ type: "clist:save", enabled: true, username: "alice", apiKey: "secret" });
  runtimeDefaults();
  calls = [];
  routes["https://clist.by/"] = function (url, options) {
    calls.push({ url: url, options: options });
    return { objects: [{
      url: null,
      archive_url: "https://leetcode.com/problems/two-sum/",
      slug: "two-sum",
      rating: 1200
    }] };
  };
  var eC = await send({ type: "clist:ensure", items: [
    { key: "lc:two-sum", url: "https://leetcode.com/problems/two-sum/" }
  ] });
  var gotC = await waitForClist(function () {
    return store.clistRatings && store.clistRatings.entries && store.clistRatings.entries["lc:two-sum"];
  }, 1500);
  var lcUrl = (calls[0] && calls[0].url) || "";
  ok("clist leetcode 使用 archive_url 查询并忽略 url=null",
    eC && eC.queued === 1 && gotC && gotC.status === "rated" && gotC.rating === 1200 &&
    queryParam(lcUrl, "url__regex") === "" &&
    regexAccepts(queryParam(lcUrl, "archive_url__regex"), [
      ["https://leetcode.com/problems/two-sum", true],
      ["https://www.leetcode.com/problems/two-sum/", true],
      ["https://leetcode.com/problems/another", false]
    ]),
    { eC: eC, gotC: gotC, reqUrl: lcUrl, regex: queryParam(lcUrl, "archive_url__regex") });

  runtimeDefaults();
  calls = [];
  routes["https://clist.by/"] = function (url, options) {
    calls.push({ url: url, options: options });
    return { objects: [{
      url: null,
      archive_url: "https://leetcode.com/problems/add-two-numbers/",
      slug: "add-two-numbers",
      rating: 1300
    }] };
  };
  var eCn = await send({ type: "clist:ensure", items: [
    { key: "lc:add-two-numbers", url: "https://leetcode.cn/problems/add-two-numbers/" }
  ] });
  var gotCn = await waitForClist(function () {
    return store.clistRatings && store.clistRatings.entries && store.clistRatings.entries["lc:add-two-numbers"];
  }, 1500);
  var lcCnUrl = (calls[0] && calls[0].url) || "";
  ok("clist leetcode.cn 映射到 leetcode.com 查询",
    eCn && eCn.queued === 1 && gotCn && gotCn.status === "rated" && gotCn.rating === 1300 &&
    gotCn.url === "https://leetcode.cn/problems/add-two-numbers/" &&
    regexAccepts(queryParam(lcCnUrl, "archive_url__regex"), [
      ["https://leetcode.com/problems/add-two-numbers", true],
      ["https://leetcode.cn/problems/add-two-numbers", false]
    ]),
    { eCn: eCn, gotCn: gotCn, reqUrl: lcCnUrl, regex: queryParam(lcCnUrl, "archive_url__regex") });

  reset();
  await send({ type: "clist:save", enabled: true, username: "alice", apiKey: "secret" });
  runtimeDefaults();
  calls = [];
  routes["https://clist.by/"] = function (url, options) {
    calls.push({ url: url, options: options });
    return { __httpStatus: 429, __headers: { "Retry-After": "120" } };
  };
  var r429 = await send({ type: "clist:ensure", items: [{ key: "cf:5A", url: validUrl(5) }] });
  var hit429 = await waitForClist(function () {
    return store.clistRuntime && store.clistRuntime.lastError === "http_429";
  }, 1000);
  var rt = store.clistRuntime || {};
  ok("clist 429 按 Retry-After 退避且不写缓存",
    r429 && r429.queued === 1 && hit429 &&
    rt.backoffUntil - Date.now() > 100000 && rt.backoffUntil - Date.now() <= 125000 &&
    rt.authFailed === false &&
    !(store.clistRatings && store.clistRatings.entries && store.clistRatings.entries["cf:5A"]), rt);
  var c429 = calls.length;
  var rBlocked = await send({ type: "clist:ensure", items: [{ key: "cf:6A", url: validUrl(6) }] });
  await new Promise(function (resolve) { setTimeout(resolve, 20); });
  ok("clist 退避期间 ensure 不入队不发请求",
    rBlocked && rBlocked.ok && rBlocked.queued === 0 && calls.length === c429, { rBlocked: rBlocked, calls: calls.length });

  runtimeDefaults();
  routes["https://clist.by/"] = function (url, options) {
    calls.push({ url: url, options: options });
    return { __httpStatus: 429 };
  };
  await send({ type: "clist:ensure", items: [{ key: "cf:6A", url: validUrl(6) }] });
  var hit429b = await waitForClist(function () {
    return store.clistRuntime && store.clistRuntime.lastError === "http_429";
  }, 1000);
  ok("clist 429 缺少 Retry-After 时默认退避约 60 秒",
    hit429b && store.clistRuntime.backoffUntil - Date.now() > 50000 &&
    store.clistRuntime.backoffUntil - Date.now() <= 65000, store.clistRuntime);

  runtimeDefaults();
  var pre401 = calls.length;
  routes["https://clist.by/"] = function (url, options) {
    calls.push({ url: url, options: options });
    return { __httpStatus: 401 };
  };
  var r401 = await send({ type: "clist:ensure", items: [{ key: "cf:7A", url: validUrl(7) }] });
  var hit401 = await waitForClist(function () {
    return store.clistRuntime && store.clistRuntime.authFailed === true;
  }, 1000);
  ok("clist 401 停止队列并标记认证失败",
    r401 && r401.queued === 1 && hit401 && store.clistRuntime.lastError === "http_401" &&
    calls.length === pre401 + 1 &&
    !(store.clistRatings && store.clistRatings.entries && store.clistRatings.entries["cf:7A"]), store.clistRuntime);
  var c401 = calls.length;
  var r401b = await send({ type: "clist:ensure", items: [{ key: "cf:8A", url: validUrl(8) }] });
  await new Promise(function (resolve) { setTimeout(resolve, 20); });
  ok("clist 认证失败后 ensure 不入队", r401b.queued === 0 && calls.length === c401, r401b);
  store.clistRuntime.lastRequestAt = 12345;
  store.clistRuntime.backoffUntil = 67890;
  var rs = await send({ type: "clist:save", username: "alice", apiKey: "" });
  ok("clist 显式保存重置认证失败但保留限速时间",
    rs && rs.ok && store.clistConfig.apiKey === "secret" &&
    store.clistRuntime.authFailed === false && store.clistRuntime.lastError === "" &&
    store.clistRuntime.lastRequestAt === 12345 && store.clistRuntime.backoffUntil === 67890, store.clistRuntime);

  runtimeDefaults();
  routes["https://clist.by/"] = function (url, options) {
    calls.push({ url: url, options: options });
    return { __httpStatus: 500 };
  };
  await send({ type: "clist:ensure", items: [{ key: "cf:9A", url: validUrl(9) }] });
  var hit500 = await waitForClist(function () {
    return store.clistRuntime && store.clistRuntime.lastError === "http_500";
  }, 1000);
  ok("clist 5xx 退避且不写缓存",
    hit500 && store.clistRuntime.backoffUntil - Date.now() > 50000 &&
    !(store.clistRatings && store.clistRatings.entries && store.clistRatings.entries["cf:9A"]), store.clistRuntime);

  reset();
  await send({ type: "clist:save", enabled: true, username: "alice", apiKey: "secret" });
  var clock = 1000000000;
  var oldDate = ctx.Date || Date;
  ctx.Date = { now: function () { return clock; }, parse: Date.parse };
  try {
    runtimeDefaults();
    calls = [];
    var active = 0;
    var maxActive = 0;
    routes["https://clist.by/"] = function (url, options) {
      var started = clock;
      calls.push({ url: url, options: options, started: started });
      active++;
      if (active > maxActive) maxActive = active;
      clock += 8000;
      return new Promise(function (resolve) {
        setTimeout(function () {
          active--;
          resolve({ objects: [
            { url: validUrl(3), rating: 1500 },
            { url: validUrl(4), rating: 1500 }
          ] });
        }, 5);
      });
    };
    var eSp = await send({ type: "clist:ensure", items: [
      { key: "cf:3A", url: validUrl(3) },
      { key: "cf:4A", url: validUrl(4) }
    ] });
    var done = await waitForClist(function () {
      var entries = store.clistRatings && store.clistRatings.entries;
      return entries && entries["cf:3A"] && entries["cf:4A"];
    }, 1500);
    ok("clist 单飞且两次请求起点间隔至少 8000ms",
      eSp && eSp.queued === 2 && done && calls.length === 2 && maxActive === 1 &&
      calls[1].started - calls[0].started === 8000 &&
      store.clistRuntime.lastRequestAt === calls[1].started,
      { eSp: eSp, calls: calls.length, maxActive: maxActive,
        starts: calls.map(function (c) { return c.started; }),
        last: store.clistRuntime && store.clistRuntime.lastRequestAt });
  } finally {
    ctx.Date = oldDate;
  }

  reset();
  await send({ type: "clist:save", enabled: true, username: "alice", apiKey: "secret" });
  runtimeDefaults();
  store.clistRatings = { version: 1, entries: { "cf:1A": { url: validUrl(1), rating: 1600, status: "rated", fetchedAt: 1 } } };
  var cc = await send({ type: "clist:clearCache" });
  ok("clist:clearCache 清空评分缓存但保留凭据",
    cc && cc.ok && cc.cache.rated === 0 && cc.cache.unrated === 0 &&
    store.clistConfig.apiKey === "secret" && Object.keys(store.clistRatings.entries).length === 0,
    { cc: cc, config: store.clistConfig });
  store.clistRatings.entries["cf:1A"] = { url: validUrl(1), rating: 1600, status: "rated", fetchedAt: 1 };
  store.clistRuntime = { lastRequestAt: 11111, backoffUntil: 22222, authFailed: true, lastError: "http_401" };
  var cd = await send({ type: "clist:clearCredentials" });
  ok("clist:clearCredentials 清凭据并关闭但保留缓存与限速时间",
    cd && cd.ok && cd.enabled === false && cd.username === "" && cd.hasApiKey === false &&
    store.clistConfig.enabled === false && store.clistConfig.username === "" && store.clistConfig.apiKey === "" &&
    store.clistRatings.entries["cf:1A"].rating === 1600 &&
    store.clistRuntime.lastRequestAt === 11111 && store.clistRuntime.backoffUntil === 22222 &&
    store.clistRuntime.authFailed === false, { cd: cd, config: store.clistConfig, runtime: store.clistRuntime });

  reset();
  await send({ type: "clist:save", enabled: true, username: "alice", apiKey: "secret" });
  runtimeDefaults();
  store.clistRatings = { version: 1, entries: {} };
  for (var ci = 0; ci < 5000; ci++) {
    store.clistRatings.entries["old:" + ci] = { url: "https://example.com/" + ci, rating: 1200, status: "rated", fetchedAt: ci + 1 };
  }
  routes["https://clist.by/"] = function () {
    return { objects: [{ url: validUrl(10), rating: 1500 }] };
  };
  await send({ type: "clist:ensure", items: [{ key: "cf:10A", url: validUrl(10) }] });
  var gotLim = await waitForClist(function () {
    return store.clistRatings && store.clistRatings.entries && store.clistRatings.entries["cf:10A"];
  }, 1500);
  ok("clist 缓存超过 5000 条时淘汰最旧条目",
    gotLim && Object.keys(store.clistRatings.entries).length === 5000 &&
    !store.clistRatings.entries["old:0"] && !!store.clistRatings.entries["old:1"],
    { count: Object.keys(store.clistRatings.entries).length, hasOld0: !!store.clistRatings.entries["old:0"] });

  var pc1 = OJ.parseClistCredential("alice:secret", "");
  var pc2 = OJ.parseClistCredential("ApiKey alice:secret", "");
  var pc3 = OJ.parseClistCredential("Authorization: ApiKey alice:secret", "");
  var pc4 = OJ.parseClistCredential("alice:se:cret", "");
  var pc5 = OJ.parseClistCredential(" rawkey ", "alice");
  var pc6 = OJ.parseClistCredential("rawkey", "");
  var pc7 = OJ.parseClistCredential("alice:", "");
  var pc8 = OJ.parseClistCredential("   ", "alice");
  ok("clist 凭据解析支持整段粘贴与裸 Key 沿用用户名",
    pc1.ok && pc1.username === "alice" && pc1.apiKey === "secret" && pc1.empty === false &&
    pc2.ok && pc2.username === "alice" && pc2.apiKey === "secret" &&
    pc3.ok && pc3.username === "alice" && pc3.apiKey === "secret" &&
    pc4.ok && pc4.username === "alice" && pc4.apiKey === "se:cret" &&
    pc5.ok && pc5.username === "alice" && pc5.apiKey === "rawkey" &&
    !pc6.ok && pc6.error === "need_username" &&
    !pc7.ok && pc7.error === "missing_key" &&
    pc8.ok && pc8.empty === true,
    { pc1: pc1, pc2: pc2, pc3: pc3, pc4: pc4, pc5: pc5, pc6: pc6, pc7: pc7, pc8: pc8 });
  reset();
}

function testClistUiContracts() {
  section("clist 难度界面与隐私约定");
  var readFile = function (name) { return fs.readFileSync(path.join(root, name), "utf8"); };
  var html = readFile("popup.html");
  var css = readFile("popup.css");
  var clistJs = readFile("popup-clist.js");
  var manifest = readJsonFile("manifest.json");
  var ids = ["clistEnabled", "clistCredential", "clistSave", "clistClearCredentials", "clistClearCache", "clistStatus", "nowRatingSep", "nowRating"];
  ok("clist 设置区与当前题评分占位存在", ids.every(function (id) { return new RegExp('id="' + id + '"').test(html); }) && html.indexOf("popup-clist.js") >= 0);
  var credInput = (html.match(/<input[^>]*id="clistCredential"[^>]*>/) || [""])[0];
  ok("clist 凭据为单个密码框且不回填", /type="password"/.test(credInput) && /autocomplete="off"/.test(credInput) && !/\bvalue=/.test(credInput) && /aria-labelledby="clistCredLabel"/.test(credInput) && !/id="clistUsername"/.test(html) && !/id="clistApiKey"/.test(html));
  ok("clist 凭据输入框用 aria-labelledby 关联标题", /<div class="field">\s*<span id="clistCredLabel"/.test(html));
  ok("clist 设置区块文案走 i18n", ["clist 难度", "启用 clist 难度标注", "clist 凭据", "保存", "清除凭据", "清除缓存"].every(function (key) { return html.indexOf('data-i18n="' + key + '"') >= 0; }) && html.indexOf('data-i18n-placeholder="粘贴 用户名:API Key"') >= 0);
  ok("clist 凭据保存后锁定、清除凭据后解锁", /credEl\.disabled\s*=\s*!!s\.hasApiKey/.test(clistJs) && /saveEl\.disabled\s*=\s*!!s\.hasApiKey/.test(clistJs) && /清除凭据后可重新设置/.test(clistJs) && /if\s*\(clist\.summary && clist\.summary\.hasApiKey\)\s*return;/.test(clistJs) && html.indexOf("保存后锁定，更换时先点「清除凭据」。") >= 0);
  ok("clist 弹窗只通过消息访问后台且不弹原生确认", !/\bfetch\s*\(/.test(clistJs) && clistJs.indexOf("clist.by") < 0 && !/\bconfirm\s*\(/.test(clistJs) && /OJ\.Msg\.CLIST_/.test(clistJs) && /parseClistCredential/.test(clistJs) && /setInterval\(ensureVisible,\s*10000\)/.test(clistJs) && /storage\.onChanged\.addListener/.test(clistJs));
  ok("clist 状态逐行显示并按行着色", /createElement\("span"\)/.test(clistJs) && /statusLine/.test(clistJs) && !/textContent\s*=\s*lines\.join/.test(clistJs) && /\.backupStatus \.statusLine\s*\{[^}]*display:\s*block/.test(css) && ["ok", "warn", "error"].every(function (tone) { return new RegExp('\\.backupStatus \\.statusLine\\[data-tone="' + tone + '"\\]').test(css); }));
  var tiers = ["gray", "green", "cyan", "blue", "purple", "orange", "red"];
  var tierShadows = { gray: "#30323f", green: "#218544", cyan: "#0284c7", blue: "#356494", purple: "#5a189a", orange: "#a8550c", red: "#912424" };
  var diffShadows = {};
  tiers.forEach(function (tier) {
    var m = css.match(new RegExp("\\.diffRating\\.diff-" + tier + "\\s*\\{[^}]*text-shadow:\\s*0 2px 0 (#[0-9a-fA-F]{6})"));
    diffShadows[tier] = m ? m[1].toLowerCase() : "";
  });
  ok("clist 仅评分使用白字与档位色 Y 轴阴影，标题保持原样",
    /\.diffRating\s*\{[^}]*display:\s*inline-block/.test(css) &&
    /\.diffRating\s*\{[^}]*font-weight:\s*800/.test(css) &&
    /\.diffRating\s*\{[^}]*padding:\s*0;/.test(css) &&
    /\.diffRating\s*\{[^}]*color:\s*#fcfcfc/i.test(css) &&
    /\.diffRating\s*\{[^}]*text-shadow:\s*0 2px 0 #30323f/i.test(css) &&
    !/\.diffRating\s*\{[^}]*background:/i.test(css) &&
    !/\-webkit-text-stroke/.test(css) && !/paint-order/.test(css) &&
    /\.diffRating\[hidden\]\s*\{\s*display:\s*none/.test(css) &&
    /\.diffRatingWrap\[hidden\]\s*\{\s*display:\s*none/.test(css) &&
    tiers.every(function (tier) { return diffShadows[tier] === tierShadows[tier]; }) &&
    !/\.nowTitle\.diff-/.test(css) && !/\.item \.title\.diff-/.test(css) &&
    !/decorateTitle/.test(clistJs) &&
    /span\.classList\.add\(tier\)/.test(clistJs) &&
    !/el\.classList\.add\(tier\)/.test(clistJs) &&
    /diffRatingWrap/.test(clistJs) && /diffRatingWrap/.test(readFile("popup.js")),
    { diffShadows: diffShadows });
  var statsJs = readFile("popup-stats.js");
  ok("统计页最近 AC 与明细一样展示 clist 评分", /statsRecentRow[\s\S]*\{ ratingKey: rec\.key \}[\s\S]*rec\.key\)\);/.test(statsJs) && /#statsRecent \.item\[data-key\]/.test(clistJs), { statsRecent: (statsJs.match(/function statsRecentRow[\s\S]*?return row;/) || [""])[0] });
  ok("clist 域名权限与运行文件已登记", Array.isArray(manifest.host_permissions) && manifest.host_permissions.indexOf("https://clist.by/*") >= 0 && manifest.background.scripts.indexOf("background-difficulty.js") >= 0);
  var whitelist = readPackageWhitelist();
  ok("clist 运行脚本进入打包白名单", whitelist.indexOf("background-difficulty.js") >= 0 && whitelist.indexOf("popup-clist.js") >= 0);
  ok("clist 凭据与运行态不进入备份、同步、诊断模块", ["common-backup.js", "background-sync.js", "background-store.js", "popup-backup.js", "popup-sync.js"].every(function (name) { return !/apiKey|clistConfig|clistRuntime/i.test(readFile(name)); }));
}

/* ---------------- 文档版本面 ---------------- */

async function testVjudgeAlias() {
  section("vjudge 平台：题号归一到源站");
  var vjCases = [
    ["https://vjudge.net/problem/CodeForces-1000A", "codeforces", "cf:1000A"],
    ["https://vjudge.net/problem/Gym-100001A", "codeforces", "cf:100001A"],
    ["https://vjudge.net/problem/AtCoder-abc123_a", "atcoder", "atc:abc123_a"],
    ["https://vjudge.net/problem/Luogu-P1001", "luogu", "lg:P1001"],
    ["https://vjudge.net/problem/NowCoder-12345", "nowcoder", "nc:12345"],
    ["https://vjudge.net/problem/AcWing-1", "acwing", "aw:1"],
    ["https://vjudge.net/problem/HDU-1000", "vjudge", "hdu:1000"],
    ["https://vjudge.net/problem/POJ-1000", "vjudge", "poj:1000"]
  ];
  vjCases.forEach(function (row) {
    var p = OJ.parseProblem(row[0]);
    ok("vjudge 解析 " + row[0].slice(row[0].lastIndexOf("/") + 1),
      p && p.platform === row[1] && p.key === row[2] && p.host === "vjudge", p);
  });
  var vjCf = OJ.parseProblem("https://vjudge.net/problem/CodeForces-1000A");
  var cfPage = OJ.parseProblem("https://codeforces.com/problemset/problem/1000/A");
  ok("vjudge 页面与原站页面共用同一个 key", vjCf && cfPage && vjCf.key === cfPage.key, [vjCf, cfPage]);
  var vjHdu = OJ.parseProblem("https://vjudge.net/problem/HDU-1000");
  ok("未支持的源站仍挂在 vjudge 下并保留源站前缀",
    vjHdu && vjHdu.platform === "vjudge" && vjHdu.key === "hdu:1000" && vjHdu.origin === "HDU", vjHdu);
  ok("vjudge 站点识别为 vjudge 平台",
    OJ.platformFromUrl("https://vjudge.net/problem/HDU-1000") === "vjudge");
  ok("vjudge 平台元数据带 VJ 短名且无账号输入",
    OJ.PLATFORMS.vjudge && OJ.PLATFORMS.vjudge.short === "VJ" &&
      OJ.PLATFORMS.vjudge.noAccount === true && OJ.PLATFORMS.vjudge.autoCheck === false,
    OJ.PLATFORMS.vjudge);
  ok("vjudge 走手动标记 AC", OJ.supportsAutoCheck("vjudge") === false);
  ok("vjudge 竞赛页不是题目页", OJ.parseProblem("https://vjudge.net/contest/12345#problem/A") === null);
  ok("vjudge 无题号的 slug 返回 null", OJ.parseProblem("https://vjudge.net/problem/HDU") === null);

  section("Codeforces：Div1/Div2 同题合并为同一计时器");
  routes["https://codeforces.com/api/contest.list"] = { status: "OK", result: [
    { id: 2287, name: "Round 1136 (Div. 1)", startTimeSeconds: 1700000000, phase: "FINISHED" },
    { id: 2288, name: "Round 1136 (Div. 2)", startTimeSeconds: 1700000000, phase: "FINISHED" },
    { id: 4000, name: "Unrelated Round", startTimeSeconds: 1800000000, phase: "FINISHED" }
  ] };
  routes["https://codeforces.com/api/contest.standings"] = function (url) {
    if (String(url).indexOf("contestId=2287") >= 0) {
      return { status: "OK", result: { problems: [
        { contestId: 2287, index: "A1", name: "Shared Task" },
        { contestId: 2287, index: "B", name: "Div1 Only" }
      ] } };
    }
    if (String(url).indexOf("contestId=2288") >= 0) {
      return { status: "OK", result: { problems: [
        { contestId: 2288, index: "B1", name: "Shared Task" },
        { contestId: 2288, index: "D", name: "Div2 Only" }
      ] } };
    }
    return { status: "OK", result: { problems: [] } };
  };

  ctx.aliasState = null;
  ctx.aliasLoading = null;
  delete store.ojAlias;
  ok("别名表为空时 key 原样返回", ctx.aliasCanonical("cf:2288B1") === "cf:2288B1");
  var changed = await ctx.aliasResolveGroup(2288);
  ok("同开始时间赛事按题名配对出别名",
    changed === true && ctx.aliasCanonical("cf:2288B1") === "cf:2287A1",
    { changed: changed, got: ctx.aliasCanonical("cf:2288B1") });
  ok("没有同名题的题目不产生别名", ctx.aliasCanonical("cf:2288D") === "cf:2288D");
  ok("别名表写入 storage.local",
    store.ojAlias && store.ojAlias.map && store.ojAlias.map["cf:2288B1"] === "cf:2287A1",
    store.ojAlias && store.ojAlias.map);

  store.timers = { "cf:2288B1": { key: "cf:2288B1", platform: "codeforces",
    status: "paused", elapsedMs: 60000, createdAt: 1 } };
  store.history = [{ key: "cf:2288B1", platform: "codeforces", pid: "2288B1",
    title: "B1. Shared Task", durationMs: 60000, acAt: 1000, updatedAt: 1000 }];
  store.deletedHistory = [];
  store.ui = { current: { key: "cf:2288B1", platform: "codeforces", pid: "2288B1" } };
  await ctx.aliasMergeRecords();
  ok("计时器搬到大号位 key",
    !!store.timers["cf:2287A1"] && !store.timers["cf:2288B1"], Object.keys(store.timers));
  ok("历史记录改挂同一个 key",
    store.history.length === 1 && store.history[0].key === "cf:2287A1", store.history);
  ok("当前题同步换 key", store.ui.current.key === "cf:2287A1", store.ui.current);

  store.timers = {
    "cf:2288B1": { key: "cf:2288B1", platform: "codeforces", status: "paused", elapsedMs: 1000, createdAt: 1 },
    "cf:2287A1": { key: "cf:2287A1", platform: "codeforces", status: "paused", elapsedMs: 9000, createdAt: 2 }
  };
  store.history = [];
  await ctx.aliasMergeRecords();
  ok("两处都有计时器时保留用时更长的一条",
    store.timers["cf:2287A1"] && store.timers["cf:2287A1"].elapsedMs === 9000 &&
      !store.timers["cf:2288B1"], store.timers);

  setSettings({ enabledPlatforms: { codeforces: true }, autoStartByPlatform: autoAll(), cfHandle: "" });
  store.timers = {};
  store.history = [];
  var aliasHello = await send({ type: "hello", problem: { key: "cf:2288B1", platform: "codeforces",
    pid: "2288B1", contestId: 2288, index: "B1", title: "B1", url: "https://codeforces.com/problemset/problem/2288/B1" } });
  ok("hello 直接使用 canonical key", aliasHello && aliasHello.key === "cf:2287A1", aliasHello);
  ok("计时器写在 canonical key 下", !!store.timers["cf:2287A1"] && !store.timers["cf:2288B1"],
    Object.keys(store.timers));

  section("标题统一成源站样式");
  ok("vjudge 标题去掉 - Virtual Judge 与源站题号",
    OJ.normalizeProblemTitle("Restricted Sorting - CodeForces 2188C - Virtual Judge", "codeforces", "C") === "C. Restricted Sorting",
    OJ.normalizeProblemTitle("Restricted Sorting - CodeForces 2188C - Virtual Judge", "codeforces", "C"));
  ok("已带题号的源站标题保持不变",
    OJ.normalizeProblemTitle("C. Restricted Sorting - Codeforces", "codeforces", "C") === "C. Restricted Sorting");
  ok("旧版本叠出来的重复题号前缀会被收敛",
    OJ.normalizeProblemTitle("A. D. Ooowl", "codeforces", "A") === "A. Ooowl" &&
      OJ.normalizeProblemTitle("A. A. Watermelon", "codeforces", "A") === "A. Watermelon",
    OJ.normalizeProblemTitle("A. D. Ooowl", "codeforces", "A"));
  ok("非 Codeforces 标题不补题号",
    OJ.normalizeProblemTitle("A. Watermelon - AtCoder abc123_a - Virtual Judge", "atcoder", "abc123_a") === "A. Watermelon",
    OJ.normalizeProblemTitle("A. Watermelon - AtCoder abc123_a - Virtual Judge", "atcoder", "abc123_a"));

  section("同题去重与旧 key 收尾");
  ctx.aliasState = ctx.aliasNormalize(null);
  ctx.aliasReconciled = false;
  store.timers = {
    "cf:2188C": { key: "cf:2188C", platform: "codeforces", pid: "2188C", title: "C. Restricted Sorting",
      status: "paused", elapsedMs: 120000, createdAt: 1 },
    "cf:2188c": { key: "cf:2188c", platform: "codeforces", pid: "2188c",
      title: "Restricted Sorting - CodeForces 2188C - Virtual Judge", status: "paused", elapsedMs: 1000, createdAt: 2 }
  };
  store.history = [{ key: "cf:2188c", platform: "codeforces", pid: "2188c",
    title: "Restricted Sorting - CodeForces 2188C - Virtual Judge", durationMs: 1000, acAt: 5000, updatedAt: 5000 }];
  store.deletedHistory = [];
  store.ui = { current: { key: "cf:2188c", platform: "codeforces", pid: "2188c" } };
  await ctx.aliasReconcile();
  ok("同一平台同一题号的重复计时器合并成一条",
    Object.keys(store.timers).length === 1 && !!store.timers["cf:2188C"], Object.keys(store.timers));
  ok("合并时保留用时更长的计时器", store.timers["cf:2188C"].elapsedMs === 120000, store.timers["cf:2188C"]);
  ok("被合并的 key 记进别名表", ctx.aliasCanonical("cf:2188c") === "cf:2188C", ctx.aliasCanonical("cf:2188c"));
  ok("历史记录改挂并统一标题",
    store.history.length === 1 && store.history[0].key === "cf:2188C" &&
      store.history[0].title === "C. Restricted Sorting", store.history);
  setSettings({ enabledPlatforms: { codeforces: true }, autoStartByPlatform: autoAll(), cfHandle: "" });
  ctx.aliasReconciled = true;
  store.timers = { "cf:2188c": { key: "cf:2188c", platform: "codeforces", pid: "2188C",
    title: "Restricted Sorting - CodeForces 2188C - Virtual Judge", status: "paused", elapsedMs: 5000, createdAt: 1 } };
  store.history = [];
  var staleResume = await send({ type: "action", key: "cf:2188C", action: "resume" });
  ok("旧 key 上的暂停计时仍能继续",
    staleResume && staleResume.ok === true && staleResume.timer && staleResume.timer.status === "running",
    staleResume);

  store.timers = { "cf:2188c": { key: "cf:2188c", platform: "codeforces", pid: "2188C",
    title: "Restricted Sorting - CodeForces 2188C - Virtual Judge", status: "paused", elapsedMs: 5000, createdAt: 1 } };
  store.history = [];
  var staleHello = await send({ type: "hello", problem: { key: "cf:2188C", platform: "codeforces",
    pid: "2188C", contestId: 2188, index: "C", title: "C. Restricted Sorting",
    url: "https://codeforces.com/problemset/problem/2188/C" } });
  ok("旧 key 上的计时器被接管而不是新建一条",
    Object.keys(store.timers).length === 1 && !!store.timers["cf:2188C"] &&
      store.timers["cf:2188C"].title === "C. Restricted Sorting" &&
      staleHello && staleHello.key === "cf:2188C",
    { keys: Object.keys(store.timers), hello: staleHello });

  store.timers = { "cf:2188C": { key: "cf:2188C", platform: "codeforces", pid: "2188C",
    title: "C. Restricted Sorting", status: "paused", elapsedMs: 5000, createdAt: 1 } };
  var staleRemove = await send({ type: "action", key: "cf:2188c", action: "remove" });
  ok("用旧 key 删除也能删掉 canonical 计时器",
    staleRemove && staleRemove.ok === true && Object.keys(store.timers).length === 0,
    { res: staleRemove, keys: Object.keys(store.timers) });


  section("旧版叠前缀错名数据会被修复");
  ctx.aliasState = ctx.aliasNormalize({ map: { "cf:2304D": "cf:2302A" } });
  ctx.aliasReconciled = false;
  store.timers = { "cf:2302A": { key: "cf:2302A", platform: "codeforces", pid: "2302A",
    contestId: "2302", index: "A", nativeId: "2302A", title: "A. D. Ooowl",
    status: "paused", elapsedMs: 60000, createdAt: 1 } };
  store.history = [{ key: "cf:2302A", platform: "codeforces", pid: "2302A",
    title: "A. D. Ooowl", durationMs: 60000, acAt: 5000, updatedAt: 5000 }];
  store.deletedHistory = [];
  store.ui = { current: { key: "cf:2302A", platform: "codeforces", pid: "2302A", title: "A. D. Ooowl" } };
  await ctx.aliasReconcile();
  ok("计时器里保存的重复前缀被修掉", store.timers["cf:2302A"].title === "A. Ooowl", store.timers["cf:2302A"]);
  ok("历史记录里保存的重复前缀被修掉", store.history[0].title === "A. Ooowl", store.history[0]);
  ok("当前题标题一并修正", store.ui.current.title === "A. Ooowl", store.ui.current);

  section("跨赛同题：别名出的 AC 也能检测到");
  Object.keys(routes).forEach(function (k) {
    if (String(k).indexOf("https://codeforces.com") === 0) delete routes[k];
  });
  ctx.aliasState = ctx.aliasNormalize({ map: { "cf:2304D": "cf:2302A" } });
  ctx.aliasReconciled = true;
  setSettings({ enabledPlatforms: { codeforces: true }, autoStartByPlatform: autoAll(), cfHandle: "tester" });
  store.timers = { "cf:2302A": { key: "cf:2302A", platform: "codeforces", pid: "2302A",
    contestId: "2302", index: "A", nativeId: "2302A", title: "A. Ooowl",
    status: "paused", elapsedMs: 60000, createdAt: 1000 } };
  store.history = [];
  store.deletedHistory = [];
  store.ui = { current: { key: "cf:2302A", platform: "codeforces", pid: "2302A", title: "A. Ooowl" } };
  routes["https://codeforces.com/api/user.status"] = {
    status: "OK",
    result: [{ id: 403308019, verdict: "OK", creationTimeSeconds: nowSec() + 3,
      problem: { contestId: 2304, index: "D", name: "Ooowl" } }]
  };
  var aliasAc = await send({ type: "poll", key: "cf:2302A", force: true });
  ok("canonical 计时器能识别到别名题目的 AC", aliasAc.state === "ac", aliasAc);
  ok("别名题目 AC 记到 canonical key 且保留标题",
    store.history.length === 1 && store.history[0].key === "cf:2302A" &&
      store.history[0].title === "A. Ooowl", store.history);

  section("别名页面不覆盖 canonical 标题与题号");
  store.timers = { "cf:2302A": { key: "cf:2302A", platform: "codeforces", pid: "2302A",
    contestId: "2302", index: "A", nativeId: "2302A", title: "A. Ooowl",
    status: "paused", elapsedMs: 60000, createdAt: 1000 } };
  store.history = [];
  var variantHello = await send({ type: "hello", problem: { key: "cf:2304D", platform: "codeforces",
    pid: "2304D", contestId: 2304, index: "D", nativeId: "2304D", title: "D. Ooowl",
    url: "https://codeforces.com/problemset/problem/2304/D" } });
  ok("访问别名页面接管计时器但不改 canonical 标题",
    variantHello && variantHello.key === "cf:2302A" &&
      store.timers["cf:2302A"].title === "A. Ooowl" &&
      store.timers["cf:2302A"].pid === "2302A",
    { res: variantHello, timer: store.timers["cf:2302A"] });
  ok("hello 响应带回 canonical 题目信息供内容脚本对齐",
    variantHello && variantHello.problem && variantHello.problem.title === "A. Ooowl" &&
      variantHello.problem.pid === "2302A" && variantHello.problem.index === "A",
    variantHello && variantHello.problem);
  ok("当前题沿用 canonical 题号与标题",
    store.ui && store.ui.current && store.ui.current.pid === "2302A" &&
      store.ui.current.title === "A. Ooowl", store.ui && store.ui.current);

  store.timers = { "cf:2304D": { key: "cf:2304D", platform: "codeforces", pid: "2304D",
    contestId: "2304", index: "D", nativeId: "2304D", title: "D. Ooowl",
    status: "paused", elapsedMs: 30000, createdAt: 2000 } };
  store.history = [];
  ctx.aliasReconciled = false;
  await ctx.aliasReconcile();
  ok("旧 key 计时器搬入 canonical 后题号和标题也对齐",
    !!store.timers["cf:2302A"] && !store.timers["cf:2304D"] &&
      store.timers["cf:2302A"].pid === "2302A" &&
      store.timers["cf:2302A"].title === "A. Ooowl", store.timers);
}

async function testCrossSiteAlias() {
  section("洛谷远程题页与源站共用题号");
  var lgCf = OJ.parseProblem("https://www.luogu.com.cn/problem/CF1000A");
  var cf1000 = OJ.parseProblem("https://codeforces.com/problemset/problem/1000/A");
  ok("洛谷 CF 远程题反推 Codeforces key",
    lgCf && lgCf.platform === "codeforces" && lgCf.key === "cf:1000A" &&
      lgCf.pid === "1000A" && lgCf.contestId === "1000" && lgCf.index === "A" &&
      lgCf.nativeId === "1000A" && lgCf.host === "luogu" &&
      lgCf.url === "https://www.luogu.com.cn/problem/CF1000A", lgCf);
  ok("洛谷 CF 远程题与 Codeforces 原站共用 key", lgCf && cf1000 && lgCf.key === cf1000.key);
  var lgCfLower = OJ.parseProblem("https://www.luogu.com.cn/problem/cf1000a");
  ok("洛谷 CF 远程题号大小写不敏感", lgCfLower && lgCfLower.key === "cf:1000A", lgCfLower);
  var lgAt = OJ.parseProblem("https://www.luogu.com.cn/problem/AT_ABC123_A");
  var atPage = OJ.parseProblem("https://atcoder.jp/contests/abc123/tasks/abc123_a");
  ok("洛谷 AtCoder 远程题反推 AtCoder key（题号小写）",
    lgAt && lgAt.platform === "atcoder" && lgAt.key === "atc:abc123_a" &&
      lgAt.pid === "abc123_a" && lgAt.contestId === "abc123" && lgAt.host === "luogu", lgAt);
  ok("洛谷 AtCoder 远程题与 AtCoder 原站共用 key", lgAt && atPage && lgAt.key === atPage.key);
  var atUpper = OJ.parseProblem("https://atcoder.jp/contests/abc123/tasks/ABC123_A");
  ok("AtCoder 题号统一小写",
    atUpper && atUpper.key === "atc:abc123_a" && atUpper.pid === "abc123_a", atUpper);
  var vjAtUpper = OJ.parseProblem("https://vjudge.net/problem/AtCoder-ABC123_A");
  ok("vjudge AtCoder 题号统一小写",
    vjAtUpper && vjAtUpper.key === "atc:abc123_a" && vjAtUpper.pid === "abc123_a", vjAtUpper);
  var lgLocal = OJ.parseProblem("https://www.luogu.com.cn/problem/P1001");
  ok("洛谷本地题仍挂在 luogu 平台",
    lgLocal && lgLocal.platform === "luogu" && lgLocal.key === "lg:P1001" && !lgLocal.host, lgLocal);
  var lgOther = OJ.parseProblem("https://www.luogu.com.cn/problem/SP1234");
  ok("未支持的远程题号仍挂在 luogu 平台",
    lgOther && lgOther.platform === "luogu" && lgOther.key === "lg:SP1234", lgOther);

  section("跨站标题归一");
  var cfTitle = OJ.normalizeProblemTitle("CF1000A Theatre Square - 洛谷", "codeforces", "A");
  ok("洛谷 CF 远程题标题剥掉源题号再套索引前缀", cfTitle === "A. Theatre Square", cfTitle);
  var atTitle = OJ.normalizeProblemTitle("AT_abc123_a A - Something - 洛谷", "atcoder", null);
  ok("洛谷 AtCoder 远程题标题剥掉源题号", atTitle === "A - Something", atTitle);
  var plainTitle = OJ.normalizeProblemTitle("Theatre Square", "codeforces", "A");
  ok("普通 Codeforces 标题仍按索引加前缀", plainTitle === "A. Theatre Square", plainTitle);

  section("洛谷远程题：旧 lg: 记录静态迁移到源站 key");
  ctx.aliasState = null;
  ctx.aliasLoading = null;
  delete store.ojAlias;
  ok("静态归一：旧 luogu key 直接归到源站 key",
    ctx.aliasCanonical("lg:CF1000A") === "cf:1000A" &&
      ctx.aliasCanonical("lg:AT_ABC123_A") === "atc:abc123_a",
    [ctx.aliasCanonical("lg:CF1000A"), ctx.aliasCanonical("lg:AT_ABC123_A")]);
  ok("静态归一：cf 索引大写、atc 题号小写",
    ctx.aliasCanonical("cf:1000a") === "cf:1000A" &&
      ctx.aliasCanonical("atc:ABC123_A") === "atc:abc123_a");
  ctx.aliasState = ctx.aliasNormalize({ map: { "cf:6001A": "cf:6002A", "cf:6002A": "cf:6003A" } });
  ok("别名链解析到最终 canonical", ctx.aliasCanonical("cf:6001A") === "cf:6003A",
    ctx.aliasCanonical("cf:6001A"));

  ctx.aliasState = ctx.aliasNormalize(null);
  ctx.aliasReconciled = false;
  setSettings({ enabledPlatforms: { codeforces: true, atcoder: true }, autoStartByPlatform: autoAll() });
  store.timers = {
    "lg:CF1000A": { key: "lg:CF1000A", platform: "luogu", pid: "CF1000A",
      title: "CF1000A 剧院广场", status: "paused", accumulatedMs: 60000, createdAt: 1,
      url: "https://www.luogu.com.cn/problem/CF1000A" },
    "lg:AT_ABC123_A": { key: "lg:AT_ABC123_A", platform: "luogu", pid: "AT_ABC123_A",
      title: "AT_ABC123_A A - Something", status: "paused", accumulatedMs: 30000, createdAt: 2,
      url: "https://www.luogu.com.cn/problem/AT_ABC123_A" }
  };
  store.history = [{ key: "lg:CF1000A", platform: "luogu", pid: "CF1000A",
    title: "CF1000A 剧院广场", durationMs: 60000, acAt: 1000, updatedAt: 1000 }];
  store.deletedHistory = [];
  store.ui = { current: { key: "lg:AT_ABC123_A", platform: "luogu", pid: "AT_ABC123_A",
    title: "AT_ABC123_A A - Something" } };
  await ctx.aliasReconcile();
  var migratedCf = store.timers["cf:1000A"];
  ok("旧洛谷 CF 计时器搬到源站 key 并改成源站平台与题号",
    !!migratedCf && !store.timers["lg:CF1000A"] &&
      migratedCf.platform === "codeforces" && migratedCf.pid === "1000A" &&
      migratedCf.contestId === "1000" && migratedCf.index === "A" &&
      migratedCf.nativeId === "1000A" && migratedCf.title === "A. 剧院广场",
    migratedCf);
  var migratedAt = store.timers["atc:abc123_a"];
  ok("旧洛谷 AtCoder 计时器搬到源站 key 并统一平台字段",
    !!migratedAt && !store.timers["lg:AT_ABC123_A"] &&
      migratedAt.platform === "atcoder" && migratedAt.pid === "abc123_a" &&
      migratedAt.contestId === "abc123" && migratedAt.index === null &&
      migratedAt.title === "A - Something", migratedAt);
  ok("旧洛谷历史记录改挂源站 key",
    store.history.length === 1 && store.history[0].key === "cf:1000A", store.history);
  ok("旧洛谷当前题改挂源站 key 并对齐题号",
    store.ui.current.key === "atc:abc123_a" && store.ui.current.platform === "atcoder" &&
      store.ui.current.pid === "abc123_a", store.ui.current);
  ok("静态别名关系写进 storage.local",
    store.ojAlias && store.ojAlias.map &&
      store.ojAlias.map["lg:CF1000A"] === "cf:1000A" &&
      store.ojAlias.map["lg:AT_ABC123_A"] === "atc:abc123_a",
    store.ojAlias && store.ojAlias.map);

  section("洛谷远程题页 hello 与标题保护");
  Object.keys(routes).forEach(function (k) { delete routes[k]; });
  ctx.aliasState = ctx.aliasNormalize(null);
  ctx.aliasReconciled = true;
  store.timers = { "cf:1000A": { key: "cf:1000A", platform: "codeforces", pid: "1000A",
    contestId: "1000", index: "A", nativeId: "1000A", title: "A. Theatre Square",
    status: "paused", elapsedMs: 5000, createdAt: 1 } };
  store.history = [];
  store.deletedHistory = [];
  store.ui = {};
  var lgMirror = OJ.parseProblem("https://www.luogu.com.cn/problem/CF1000A");
  lgMirror.title = OJ.normalizeProblemTitle("CF1000A 剧院广场", "codeforces", "A");
  var mirrorHello = await send({ type: "hello", problem: lgMirror });
  ok("洛谷远程题 hello 归到源站 key 且不覆盖源站已有标题",
    mirrorHello && mirrorHello.key === "cf:1000A" &&
      store.timers["cf:1000A"].title === "A. Theatre Square" &&
      store.timers["cf:1000A"].platform === "codeforces" &&
      !store.timers["lg:CF1000A"],
    { res: mirrorHello, timers: store.timers });

  store.timers = {};
  store.history = [];
  var lgAtProblem = OJ.parseProblem("https://www.luogu.com.cn/problem/AT_ABC123_A");
  lgAtProblem.title = OJ.normalizeProblemTitle("AT_ABC123_A A - Something", "atcoder", null);
  var atHello = await send({ type: "hello", problem: lgAtProblem });
  ok("洛谷 AtCoder 远程题 hello 在源站 key 下建计时器",
    atHello && atHello.key === "atc:abc123_a" &&
      !!store.timers["atc:abc123_a"] && store.timers["atc:abc123_a"].platform === "atcoder" &&
      store.timers["atc:abc123_a"].title === "A - Something",
    { res: atHello, timers: store.timers });

  section("洛谷远程题与源站重复计时器合并");
  ctx.aliasState = ctx.aliasNormalize(null);
  ctx.aliasReconciled = false;
  store.timers = {
    "lg:CF1000A": { key: "lg:CF1000A", platform: "luogu", pid: "CF1000A",
      title: "A. 剧院广场", status: "paused", accumulatedMs: 9000, createdAt: 1 },
    "cf:1000A": { key: "cf:1000A", platform: "codeforces", pid: "1000A",
      contestId: "1000", index: "A", nativeId: "1000A",
      title: "A. Theatre Square", status: "paused", accumulatedMs: 3000, createdAt: 2 }
  };
  store.history = [];
  store.deletedHistory = [];
  store.ui = {};
  await ctx.aliasReconcile();
  ok("旧洛谷与源站计时器合并保留用时长的且不覆盖源站标题",
    Object.keys(store.timers).length === 1 && !!store.timers["cf:1000A"] &&
      store.timers["cf:1000A"].accumulatedMs === 9000 &&
      store.timers["cf:1000A"].title === "A. Theatre Square",
    store.timers);

  section("Codeforces 跨赛同题：题名忽略大小写与标点");
  Object.keys(routes).forEach(function (k) { delete routes[k]; });
  routes["https://codeforces.com/api/contest.list"] = { status: "OK", result: [
    { id: 5001, name: "Round 42 (Div. 1)", startTimeSeconds: 1900000000, phase: "FINISHED" },
    { id: 5002, name: "Round 42 (Div. 2)", startTimeSeconds: 1900000000, phase: "FINISHED" }
  ] };
  routes["https://codeforces.com/api/contest.standings"] = function (url) {
    if (String(url).indexOf("contestId=5001") >= 0) {
      return { status: "OK", result: { problems: [
        { contestId: 5001, index: "A", name: "Shared Task!" },
        { contestId: 5001, index: "B", name: "Only One" }
      ] } };
    }
    return { status: "OK", result: { problems: [
      { contestId: 5002, index: "A", name: "shared   task" },
      { contestId: 5002, index: "C", name: "Another Name" }
    ] } };
  };
  ctx.aliasState = null;
  ctx.aliasLoading = null;
  delete store.ojAlias;
  var merged = await ctx.aliasResolveGroup(5002);
  ok("题名忽略大小写/空白/标点后配对成功",
    merged === true && ctx.aliasCanonical("cf:5002A") === "cf:5001A",
    { merged: merged, got: ctx.aliasCanonical("cf:5002A") });
  ok("不同题名不会误合并", ctx.aliasCanonical("cf:5002C") === "cf:5002C");
}

function testDocVersionSingleSource() {
  section("文档版本面：版本号只来自 manifest.json 与 version-name.txt");
  var readText = function (name) { return fs.readFileSync(path.join(root, name), "utf8"); };
  var core = JSON.parse(readText("manifest.json")).version;
  var full = readText("version-name.txt").trim();

  var rules = [
    ["README.md", /oj-timer-1\./, "zip/xpi 文件名写死版本"],
    ["README.en.md", /oj-timer-1\./, "zip/xpi 文件名写死版本"],
    ["store/README.md", /oj-timer-1\./, "zip/xpi 文件名写死版本"],
    ["store/README.md", /version_name=1\./, "写死 version_name"],
    ["store/build_assets.py", /VERSION\s*=\s*"1\./, "写死 VERSION"],
    ["tests/preview.html", /versionName:\s*"1\./, "写死预览版本"],
    ["tests/preview.html", /version:\s*"1\.\d+\.\d+"/, "写死 mock 清单版本"],
    ["popup.html", /id="ver">v1\./, "写死标题栏版本"],
    ["popup.html", /id="projectVersion">v1\./, "写死项目版本"]
  ];
  var hits = [];
  rules.forEach(function (rule) {
    if (rule[1].test(readText(rule[0]))) hits.push(rule[0] + "：" + rule[2]);
  });
  ok("版本面文件不写死版本号", hits.length === 0, hits);

  var buildAssets = readText("store/build_assets.py");
  ok("商店素材版本从仓库清单派生",
    /manifest\.json/.test(buildAssets) && /version-name\.txt/.test(buildAssets) &&
    !/VERSION\s*=\s*"1\./.test(buildAssets));

  var preview = readText("tests/preview.html");
  ok("预览页版本由查询参数注入",
    /URLSearchParams/.test(preview) && /get\("version"\)/.test(preview));

  var statusFile = path.join(root, "docs", "status.md");
  var status = fs.existsSync(statusFile) ? fs.readFileSync(statusFile, "utf8") : "";
  ok("docs/status.md 记录当前核心版本与完整版本",
    status.indexOf(core) >= 0 && status.indexOf(full) >= 0);

  ok("AGENTS.md 与 versioning.md 指向 docs/status.md",
    /docs\/status\.md/.test(readText("AGENTS.md")) &&
    /status\.md/.test(readText("docs/versioning.md")));
}

(async function main() {
  await testParsing();
  await testSharedContract();
  await testOrderAndVersion();
  await testCodeforcesAc();
  await testAcBoundary();
  await testCodeforcesPending();
  await testLuoguManualOnly();
  await testPlatformAdapters();
  await testAtCoder();
  await testLeetcode();
  await testNowCoder();
  await testAcWing();
  await testActions();
  await testDefaultAutoStartOff();
  await testAutoStartOff();
  await testDiagnosticsSnapshot();
  await testCurrentAndTabClose();
  await testActiveTabSync();
  await testWriteChannels();
  await testTimeEditing();
  await testProblemInfoEditing();
  await testBackupImportExport();
  testSyncResultSummary();
  await testGistSync();
  await testGistHistoryLimit();
  await testRepoApiHelpers();
  await testRepoCreateFile();
  await testRepoHistoryBeyondLimit();
  await testRepoLowQuotaKeepsCloud();
  await testRepoConflictRetry();
  await testRepoPartialFailure();
  await testRepoVisibilityAndErrors();
  await testSyncProviderDispatch();
  await testClistGistSync();
  await testAnalysisExportData();
  await testAutoSyncAlarm();
  await testAutoGistSync();
  await testSyncDropsTimerAcceptedElsewhere();
  await testGistSyncAliasCleanup();
  await testTimerTombstoneSync();
  await testDeletedHistorySync();
  await testGistSettingsSync();
  await testSyncPayloadMigration();
  await testGistSyncForwardCompat();
  await testPollConcurrency();
  await testTickSkipsClosedCurrent();
  await testStatsPure();
  await testProblemHistory();
  await testStatsFor();
  testCapacity();
  await testAmoSignGuards();
  await testEdgeUploadGuards();
  testBrowserManifests();
  testI18nResources();
  await testI18nRuntime();
  await testLanguageSetting();
  testScriptLoadingContracts();
  await testSyncDraft();
  await testSyncProviderConfig();
  testFirefoxScrollbar();
  await testCapsuleRecordsRefresh();
  await testClistDifficulty();
  testClistUiContracts();
  testRecordLimitNotices();
  testEdgePreviewContracts();
  testUiCssContracts();
  await testVjudgeAlias();
  await testCrossSiteAlias();
  testDocVersionSingleSource();

  console.log("\n" + (fail === 0 ? "全部通过" : "存在失败") + "：pass=" + pass + " fail=" + fail);
  process.exit(fail === 0 ? 0 : 1);
})();
