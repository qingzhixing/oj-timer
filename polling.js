/* OJ Timer — 多平台 AC 轮询适配器。
   只负责网络请求与提交匹配，不读写 storage，也不改计时状态。 */
/* global OJ */
(function () {
  "use strict";

  var cleanText = OJ.cleanText;

  function request(url, opts, timeoutMs) {
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs || 15000) : null;
    var init = Object.assign({ cache: "no-store", credentials: "omit" }, opts || {});
    if (controller) init.signal = controller.signal;
    function done() { if (timer) clearTimeout(timer); }
    return fetch(url, init).then(function (res) {
      done();
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res;
    }, function (err) {
      done();
      throw err;
    });
  }

  function fetchJson(url, opts, timeoutMs) {
    return request(url, opts, timeoutMs).then(function (res) { return res.json(); });
  }

  function fetchText(url, opts, timeoutMs) {
    return request(url, opts, timeoutMs).then(function (res) { return res.text(); });
  }

  /* 背景页的跨站 fetch 不带站点登录 Cookie；让当前标签页的 content script 同源代取。 */
  function relayFetch(t, url, headers) {
    try {
      if (!t || t.tabId == null) return Promise.resolve(null);
      var tabs = OJ.ext && OJ.ext.tabs;
      if (!tabs || typeof tabs.sendMessage !== "function") return Promise.resolve(null);
      return Promise.resolve(tabs.sendMessage(t.tabId, {
        type: OJ.Msg.RELAY_FETCH,
        url: url,
        headers: headers || {}
      })).then(function (res) {
        if (!res || res.ok !== true || typeof res.text !== "string") return null;
        return res;
      }, function () { return null; });
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  /* 平台自动检测入口：新增平台时先加 PLATFORMS，再在这里注册适配器。 */
  var ADAPTERS = {
    codeforces: checkCodeforces,
    atcoder: checkAtCoder,
    luogu: luoguManual,
    leetcode: checkLeetcode,
    nowcoder: checkNowCoder,
    acwing: checkAcWing
  };

  /* 洛谷风控会拦截检测请求；只保留手动“完成”标记 AC。 */
  function luoguManual() {
    return Promise.resolve({ state: "manual", message: OJ.i18n.t("洛谷仅支持手动标记 AC") });
  }

  function checkPlatform(t, s) {
    var adapter = ADAPTERS[t.platform];
    if (!adapter) return Promise.resolve({ state: "unsupported" });
    return adapter(t, s);
  }

  /* 同一道题的别名 key（canonical 与挂在它名下的其它比赛题号）都算匹配。 */
  function cfProblemMatches(t, problem) {
    var contestId = String(problem.contestId == null ? "" : problem.contestId);
    var index = String(problem.index == null ? "" : problem.index).toUpperCase();
    if (!contestId || !index) return false;
    if (contestId === String(t.contestId) && index === String(t.index || "").toUpperCase()) return true;
    if (t.pid && String(t.pid).toUpperCase() === (contestId + index)) return true;
    var keys = t.aliasKeys || [];
    var want = ("cf:" + contestId + index).toUpperCase();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i]).toUpperCase() === want) return true;
    }
    return false;
  }

  /* Codeforces 官方 API：user.status 取最新 40 条提交，匹配 contestId + index 的 OK。 */
  async function checkCodeforces(t, s) {
    var handle = (s.cfHandle || "").trim();
    if (!handle) return { state: "unconfigured", message: OJ.i18n.t("未填写 Codeforces 用户名") };
    var url = "https://codeforces.com/api/user.status?handle=" + encodeURIComponent(handle) + "&from=1&count=40";
    var data = await fetchJson(url);
    if (!data || data.status !== "OK") throw new Error((data && data.comment) || OJ.i18n.t("Codeforces API 返回异常"));
    var since = t.createdAt || Date.now();
    var subs = data.result || [];
    var best = null;
    for (var i = 0; i < subs.length; i++) {
      var sub = subs[i];
      if (!sub.problem) continue;
      if (!cfProblemMatches(t, sub.problem)) continue;
      if (!sub.creationTimeSeconds) continue;
      var at = sub.creationTimeSeconds * 1000;
      if (at < since) continue;
      if (sub.verdict !== "OK") continue;
      if (!best || at > best.at) best = { state: "ac", at: at, submissionId: sub.id };
    }
    return best || { state: "pending" };
  }

  function atcoderTimeMs(text) {
    var m = String(text || "").match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\s*([+-])(\d{2}):?(\d{2}))?/);
    if (!m) return 0;
    var ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    if (m[7]) {
      var off = (+m[8] * 60 + +m[9]) * 60000;
      ms -= m[7] === "+" ? off : -off;
    } else {
      ms -= 9 * 3600000;
    }
    return ms;
  }

  /* 解析 AtCoder 我的提交页：每行同时含题目和提交链接，状态列显示 AC。 */
  function atcoderSubmissionsFromHtml(html) {
    var out = [];
    var rows = String(html || "").split(/<tr\b/i);
    for (var i = 1; i < rows.length; i++) {
      var row = rows[i].split(/<\/tr>/i)[0];
      var task = row.match(/\/contests\/[^/"']+\/tasks\/([^/"'?#]+)/);
      if (!task) continue;
      var sub = row.match(/\/contests\/[^/"']+\/submissions\/(\d+)/);
      if (!sub) continue;
      if (!/label-success/i.test(row) && !/>\s*AC\s*</i.test(row)) continue;
      var at = atcoderTimeMs(row);
      if (!at) continue;
      out.push({
        id: Number(sub[1]) || sub[1],
        problem_id: decodeURIComponent(task[1]),
        result: "AC",
        epoch_second: Math.floor(at / 1000)
      });
    }
    return out;
  }

  function atcoderMatch(list, t, since) {
    var best = null;
    for (var i = 0; i < (list || []).length; i++) {
      var sub = list[i];
      if (String(sub.problem_id) !== String(t.pid)) continue;
      if (sub.result !== "AC") continue;
      var at = sub.epoch_second ? sub.epoch_second * 1000 : 0;
      if (!at || at < since) continue;
      if (!best || at > best.at) best = { state: "ac", at: at, submissionId: sub.id };
    }
    return best;
  }

  /* 登录后的“我的提交”页能立即看到本题 AC，且不依赖用户名配置。 */
  async function relayAtCoder(t, since) {
    var contest = t.contestId || String(t.pid || "").replace(/_[^_]+$/, "");
    if (!contest || !t.pid) return null;
    var url = "https://atcoder.jp/contests/" + encodeURIComponent(contest) +
              "/submissions/me?f.Task=" + encodeURIComponent(t.pid) + "&f.Status=AC";
    var relay = await relayFetch(t, url, {});
    if (!relay) return null;
    if (/<title>[^<]*(?:sign in|login)/i.test(relay.text) || /action="\/login"/i.test(relay.text)) {
      return { state: "login" };
    }
    var hit = atcoderMatch(atcoderSubmissionsFromHtml(relay.text), t, since);
    return hit || { state: "pending" };
  }

  /* AtCoder：优先读当前标签页的“我的提交”，再回退 AtCoder Problems (kenkoooo) 接口。 */
  async function checkAtCoder(t, s) {
    var since = t.createdAt || Date.now();
    var page = await relayAtCoder(t, since);
    if (page && page.state === "ac") return page;
    if (page && page.state === "login") {
      throw new Error(OJ.i18n.t("AtCoder 未登录：请先在浏览器登录 AtCoder 再试"));
    }

    var handle = (s.atcoderHandle || "").trim();
    if (!handle) return { state: "unconfigured", message: OJ.i18n.t("未填写 AtCoder 用户名") };

    var from = Math.floor((since - 60000) / 1000);
    var url = "https://kenkoooo.com/atcoder/atcoder-api/v3/user/submissions?user=" +
              encodeURIComponent(handle) + "&from_second=" + from;
    var subs;
    try { subs = await fetchJson(url); }
    catch (e) {
      if (page) return { state: "pending" };
      throw e;
    }
    if (!Array.isArray(subs)) {
      if (page) return { state: "pending" };
      throw new Error(OJ.i18n.t("AtCoder API 返回异常"));
    }
    var best = atcoderMatch(subs, t, since);
    if (best) return best;
    return page && page.state === "pending" ? page : { state: "pending" };
  }

  /* ---------- 新增平台：LeetCode / 牛客 / AcWing ---------- */

  /* 兼容秒、毫秒、ISO 日期和“3 分钟前”这类相对时间。 */
  function timeMs(value) {
    var text = cleanText(value);
    if (!text) return 0;
    var rel = text.match(/^(\d+)\s*(秒|分钟|小时|天)前$/);
    if (rel) {
      var mult = rel[2] === "秒" ? 1000 : rel[2] === "分钟" ? 60000 : rel[2] === "小时" ? 3600000 : 86400000;
      return Date.now() - Number(rel[1]) * mult;
    }
    var n = Number(text);
    if (!isNaN(n) && n > 0) {
      if (n > 1e12) return n;
      if (n > 1e9) return n * 1000;
      return n;
    }
    var ts = Date.parse(text);
    if (isNaN(ts)) ts = Date.parse(text.replace(/-/g, "/"));
    return isNaN(ts) ? 0 : ts;
  }

  function bestHit(hit, next) {
    if (!next) return hit;
    if (!hit || next.at > hit.at) return next;
    return hit;
  }

  var LEETCODE_RECENT = "query($username:String!,$limit:Int!){" +
    "recentAcSubmissionList(username:$username,limit:$limit){id title titleSlug timestamp}}";
  var LEETCODE_SUBMISSIONS = "query($slug:String!){" +
    "submissionList(questionSlug:$slug,offset:0,limit:20){submissions{id status statusDisplay timestamp}}}";

  async function leetcodeQuery(host, query, variables) {
    var data = await fetchJson(host + "/graphql/", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "Referer": host + "/" },
      body: JSON.stringify({ query: query, variables: variables || {} })
    });
    if (!data || data.errors) {
      var msg = data && data.errors && data.errors[0] && data.errors[0].message;
      throw new Error(msg || OJ.i18n.t("LeetCode 接口返回异常"));
    }
    return data.data || {};
  }

  function leetcodePick(list, t, since) {
    var slug = String(t.nativeId || t.pid || "");
    var hit = null;
    for (var i = 0; i < (list || []).length; i++) {
      var sub = list[i];
      if (!sub) continue;
      if (sub.titleSlug && String(sub.titleSlug) !== slug) continue;
      var accepted = Number(sub.status) === 10 ||
        /^accepted$/i.test(String(sub.statusDisplay || ""));
      if (!accepted) continue;
      var at = Number(sub.timestamp) * 1000;
      if (!at || at < since) continue;
      hit = bestHit(hit, { state: "ac", at: at, submissionId: sub.id });
    }
    return hit;
  }

  /* 有用户名时走公开的 recentAcSubmissionList；否则用登录 Cookie 查 submissionList。 */
  async function checkLeetcode(t, s) {
    var handle = (s.leetcodeHandle || "").trim();
    var host = "https://leetcode.com";
    try {
      if (/leetcode\.cn$/i.test(new URL(t.url).hostname)) host = "https://leetcode.cn";
    } catch (e) { /* 保留默认域名 */ }
    var since = t.createdAt || Date.now();

    if (host === "https://leetcode.com" && handle) {
      var recent = await leetcodeQuery(host, LEETCODE_RECENT, { username: handle, limit: 20 });
      var hit = leetcodePick(recent.recentAcSubmissionList, t, since);
      return hit || { state: "pending" };
    }

    var data = await leetcodeQuery(host, LEETCODE_SUBMISSIONS, { slug: t.nativeId || t.pid });
    var subs = data.submissionList && data.submissionList.submissions;
    var found = leetcodePick(subs, t, since);
    return found || { state: "pending" };
  }

  function nowcoderRows(html) {
    var rows = [];
    var rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    var m;
    while ((m = rowRe.exec(html))) {
      var row = m[1];
      var pidm = row.match(/\/acm\/problem\/(\d+)/);
      if (!pidm) continue;
      var cells = [];
      var cellRe = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
      var cm;
      while ((cm = cellRe.exec(row))) cells.push(cleanText(cm[1].replace(/<[^>]*>/g, " ")));
      rows.push({
        problemId: pidm[1],
        verdict: cells[2] || "",
        accepted: /答案正确|Accepted|^AC$/i.test(cells[2] || ""),
        at: timeMs(cells[8] || "")
      });
    }
    return rows;
  }

  function nowcoderListOf(node, depth) {
    if (!node || depth > 6) return null;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) {
        var it = node[i];
        if (it && typeof it === "object" &&
            (it.problemId != null || it.problem_id != null || it.verdict != null || it.statusName != null)) {
          return node;
        }
      }
      return null;
    }
    if (typeof node !== "object") return null;
    var keys = ["data", "list", "records", "statusList", "submissions", "rows", "result"];
    for (var k = 0; k < keys.length; k++) {
      if (node[keys[k]] == null) continue;
      var found = nowcoderListOf(node[keys[k]], depth + 1);
      if (found) return found;
    }
    return null;
  }

  function nowcoderVerdict(row) {
    return cleanText(row.statusName || row.verdict || row.result || row.status || "");
  }

  function nowcoderContestPick(list, t, since) {
    var hit = null;
    for (var i = 0; i < (list || []).length; i++) {
      var row = list[i];
      if (!row) continue;
      var pid = row.problemId != null ? row.problemId : row.problem_id;
      var index = row.index || row.problemIndex || row.problem_index;
      var numericNative = /^\d+$/.test(String(t.nativeId || ""));
      if (numericNative) {
        if (!pid || String(pid) !== String(t.nativeId)) continue;
      } else if (t.index) {
        if (!index || String(index).toUpperCase() !== String(t.index).toUpperCase()) continue;
      } else if (!pid || String(pid) !== String(t.nativeId || "")) {
        continue;
      }
      if (!/答案正确|Accepted|^AC$/i.test(nowcoderVerdict(row))) continue;
      var at = timeMs(row.submitTime || row.submit_time || row.createdAt || row.time);
      if (!at || at < since) continue;
      hit = bestHit(hit, { state: "ac", at: at, submissionId: row.submissionId || row.id || null });
    }
    return hit;
  }

  async function checkNowCoder(t, s) {
    var since = t.createdAt || Date.now();

    if (t.contestId) {
      var contestUrl = "https://ac.nowcoder.com/acm-heavy/acm/contest/status-list?contestId=" +
        encodeURIComponent(t.contestId) + "&page=1&pageSize=50&onlyMy=1";
      var data = await fetchJson(contestUrl, {
        credentials: "include",
        headers: { "Referer": "https://ac.nowcoder.com/acm/contest/" + t.contestId + "/" }
      });
      if (!data || Number(data.code) !== 0) {
        throw new Error(OJ.i18n.t("牛客竞赛状态接口不可用（请先在浏览器登录牛客并加入比赛）"));
      }
      var list = nowcoderListOf(data, 0);
      if (!list) throw new Error(OJ.i18n.t("牛客竞赛返回内容无法解析"));
      return nowcoderContestPick(list, t, since) || { state: "pending" };
    }

    var uid = (s.nowcoderUid || "").trim();
    if (!uid) return { state: "unconfigured", message: OJ.i18n.t("未填写牛客 UID") };
    if (!/^\d+$/.test(uid)) throw new Error(OJ.i18n.t("牛客 UID 必须是纯数字（个人主页链接里的数字）"));

    var url = "https://ac.nowcoder.com/acm/contest/profile/" + encodeURIComponent(uid) +
      "/practice-coding?pageSize=50&search=&statusTypeFilter=-1&languageCategoryFilter=-1&orderType=DESC&page=1";
    var html = await fetchText(url, {
      credentials: "include",
      headers: { "Referer": "https://ac.nowcoder.com/" }
    });
    var rows = nowcoderRows(html);
    if (!rows.length) {
      if (/登录|login/i.test(html)) throw new Error(OJ.i18n.t("牛客提交列表需要登录（请先在浏览器登录牛客）"));
      if (!/table-hover/i.test(html)) throw new Error(OJ.i18n.t("牛客返回页面无法解析（可能需要登录）"));
      return { state: "pending" };
    }
    var nativeId = String(t.nativeId || String(t.pid).replace(/^NC/, ""));
    var hit = null;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (String(row.problemId) !== nativeId) continue;
      if (!row.accepted) continue;
      if (!row.at || row.at < since) continue;
      hit = bestHit(hit, { state: "ac", at: row.at });
    }
    return hit || { state: "pending" };
  }

  function acwingRowPassed(html, nativeId) {
    var rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    var m;
    while ((m = rowRe.exec(html))) {
      var row = m[1];
      var link = row.match(/\/problem\/content\/(\d+)\//);
      if (!link || link[1] !== String(nativeId)) continue;
      if (/已通过这道题目|已通过/.test(row)) return true;
      if (/尝试过|未通过|尚未通过/.test(row)) return false;
    }
    return null;
  }

  function acwingPagePassed(html) {
    if (/已通过这道题目|已通过/.test(html)) return true;
    if (/尝试过|未通过|尚未通过/.test(html)) return false;
    return null;
  }

  /* 后台的跨站请求不带 AcWing 登录 Cookie；优先让题目页同源代取，失败再回退直连。 */
  async function acwingHtml(t, url) {
    var relayed = await relayFetch(t, url);
    if (relayed && typeof relayed.text === "string") return relayed.text;
    return fetchText(url, {
      credentials: "include",
      headers: { "Referer": "https://www.acwing.com/problem/" }
    });
  }

  /* AcWing 没有带时间戳的公开提交接口，只能用题目页/题库的“已通过”状态；
     因此必须建立基线，只把开始计时后 false → true 的变化算作 AC。 */
  async function checkAcWing(t, s) {
    var nativeId = String(t.nativeId || String(t.pid).replace(/^AW/, ""));
    var passed = null;
    var term = cleanText(t.title || "");
    if (term) {
      try {
        var html = await acwingHtml(t, "https://www.acwing.com/problem/search/1/?search_content=" + encodeURIComponent(term));
        passed = acwingRowPassed(html, nativeId);
      } catch (e) { passed = null; }
    }
    if (passed === null) {
      try {
        var page = await acwingHtml(t, t.url);
        passed = acwingPagePassed(page);
      } catch (e) { passed = null; }
    }
    if (passed === null) throw new Error(OJ.i18n.t("AcWing 需要先在浏览器登录，且题目需在公开题库中"));

    var since = t.createdAt || Date.now();
    if (!t.acwingBaselineAt || t.acwingBaselineAt < since) {
      return { state: "pending", acwingPassed: passed, acwingBaseline: true };
    }
    if (!t.acwingPassed && passed) {
      return { state: "ac", at: Date.now(), acwingPassed: true };
    }
    return { state: "pending", acwingPassed: passed };
  }

  OJ.Polling = {
    request: request,
    fetchJson: fetchJson,
    fetchText: fetchText,
    checkPlatform: checkPlatform,
    adapterIds: Object.keys(ADAPTERS).slice(),
    checkCodeforces: checkCodeforces,
    checkAtCoder: checkAtCoder,
    checkLeetcode: checkLeetcode,
    checkNowCoder: checkNowCoder,
    checkAcWing: checkAcWing
  };
})();
