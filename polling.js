/* OJ Timer — 多平台 AC 轮询适配器。
   只负责网络请求与提交匹配，不读写 storage，也不改计时状态。 */
/* global OJ */
(function () {
  "use strict";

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

  function checkPlatform(t, s) {
    if (t.platform === "codeforces") return checkCodeforces(t, s);
    if (t.platform === "atcoder") return checkAtCoder(t, s);
    if (t.platform === "luogu") return checkLuogu(t, s);
    if (t.platform === "leetcode") return checkLeetcode(t, s);
    if (t.platform === "nowcoder") return checkNowCoder(t, s);
    if (t.platform === "acwing") return checkAcWing(t, s);
    return Promise.resolve({ state: "unsupported" });
  }

  /* Codeforces 官方 API：user.status 取最新 40 条提交，匹配 contestId + index 的 OK。 */
  async function checkCodeforces(t, s) {
    var handle = (s.cfHandle || "").trim();
    if (!handle) return { state: "unconfigured", message: "未填写 Codeforces 用户名" };
    var url = "https://codeforces.com/api/user.status?handle=" + encodeURIComponent(handle) + "&from=1&count=40";
    var data = await fetchJson(url);
    if (!data || data.status !== "OK") throw new Error((data && data.comment) || "Codeforces API 返回异常");
    var since = t.createdAt || Date.now();
    var subs = data.result || [];
    var best = null;
    for (var i = 0; i < subs.length; i++) {
      var sub = subs[i];
      if (!sub.problem) continue;
      if (String(sub.problem.contestId) !== String(t.contestId)) continue;
      if (String(sub.problem.index || "").toUpperCase() !== String(t.index || "").toUpperCase()) continue;
      if (!sub.creationTimeSeconds) continue;
      var at = sub.creationTimeSeconds * 1000;
      if (at < since) continue;
      if (sub.verdict !== "OK") continue;
      if (!best || at > best.at) best = { state: "ac", at: at, submissionId: sub.id };
    }
    return best || { state: "pending" };
  }

  /* 洛谷的响应层级不固定（currentData.records.result / records.result / 直接数组），递归找提交数组。 */
  function luoguRecordsOf(node, depth) {
    if (!node || depth > 6) return null;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) {
        var it = node[i];
        if (it && (typeof it.submitTime === "number" || typeof it.status === "number")) return node;
      }
      return null;
    }
    if (typeof node !== "object") return null;
    var keys = ["result", "records", "currentData", "submissions"];
    for (var k = 0; k < keys.length; k++) {
      if (node[keys[k]]) {
        var found = luoguRecordsOf(node[keys[k]], depth + 1);
        if (found) return found;
      }
    }
    return null;
  }

  /* 洛谷 HTML 会把页面数据塞进 window._feInjection，用于 _contentOnly 失效时兜底。 */
  function luoguEmbeddedState(html) {
    if (!html || typeof html !== "string") return null;
    var m = html.match(/window\._feInjection\s*=\s*JSON\.parse\(decodeURIComponent\("([^"]+)"\)\)/);
    if (m) {
      try { return JSON.parse(decodeURIComponent(m[1])); } catch (e) { /* 继续尝试下一种 */ }
    }
    m = html.match(/window\._feInjection\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    if (m) {
      try { return JSON.parse(m[1]); } catch (e) { /* 放弃 */ }
    }
    return null;
  }

  function luoguMatch(list, t, since) {
    var best = null;
    for (var i = 0; i < list.length; i++) {
      var rec = list[i];
      if (!rec) continue;
      if (Number(rec.status) !== 12) continue;
      var when = Number(rec.submitTime) * 1000;
      if (!when || when < since) continue;
      if (rec.problem && rec.problem.pid && t.pid && String(rec.problem.pid) !== String(t.pid)) continue;
      if (!best || when > best.at) best = { state: "ac", at: when, submissionId: rec.id };
    }
    return best;
  }

  function parseLuoguText(text, t, since) {
    var data = null;
    try { data = JSON.parse(text); } catch (e) { data = luoguEmbeddedState(text); }

    if (data) {
      var list = luoguRecordsOf(data, 0) || [];
      var hit = luoguMatch(list, t, since);
      if (hit) return hit;
      var code = data.code == null ? null : Number(data.code);
      if (code !== null && code !== 200) {
        throw new Error("洛谷返回 code=" + code + (data.message ? "：" + data.message : "") + "（请先在浏览器登录洛谷再试）");
      }
      return { state: "pending" };
    }

    if (/<html|<!doctype/i.test(text)) {
      throw new Error("洛谷返回的是网页而不是 JSON（可能被风控或未登录）");
    }
    throw new Error("洛谷返回内容无法解析");
  }

  /* 洛谷：record/list 加 _contentOnly=1 返回 JSON，status 12 即 AC；
     背景页请求不带登录 Cookie，优先让洛谷标签页同源代取，失败再回退直连。 */
  async function checkLuogu(t, s) {
    var uid = (s.luoguUid || "").trim();
    if (!uid) return { state: "unconfigured", message: "未填写洛谷 UID" };
    if (!/^\d+$/.test(uid)) throw new Error("洛谷 UID 必须是纯数字（个人主页链接 luogu.com.cn/user/ 后面那段）");
    var since = t.createdAt || Date.now();
    var url = "https://www.luogu.com.cn/record/list?user=" + encodeURIComponent(uid) +
              "&pid=" + encodeURIComponent(t.pid) + "&_contentOnly=1";
    var opts = {
      credentials: "include",
      headers: { "x-luogu-type": "content-only", "Referer": "https://www.luogu.com.cn/" }
    };

    var relayError = null;
    var relay = await relayFetch(t, url, opts.headers);
    if (relay) {
      try { return parseLuoguText(relay.text, t, since); }
      catch (e) { relayError = e; }
    }

    var text;
    try { text = await fetchText(url, opts); }
    catch (e) {
      if (relayError) throw relayError;
      if (/^HTTP 401\b/.test(String(e && e.message))) {
        throw new Error("洛谷未登录：请先在浏览器登录洛谷，再点检测");
      }
      throw e;
    }
    return parseLuoguText(text, t, since);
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
      throw new Error("AtCoder 未登录：请先在浏览器登录 AtCoder 再试");
    }

    var handle = (s.atcoderHandle || "").trim();
    if (!handle) return { state: "unconfigured", message: "未填写 AtCoder 用户名" };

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
      throw new Error("AtCoder API 返回异常");
    }
    var best = atcoderMatch(subs, t, since);
    if (best) return best;
    return page && page.state === "pending" ? page : { state: "pending" };
  }

  /* ---------- 新增平台：LeetCode / 牛客 / AcWing ---------- */

  function cleanText(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  }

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
    "submissionList(questionSlug:$slug,offset:0,limit:20){submissions{id status statusDisplay timestamp titleSlug}}}";

  async function leetcodeQuery(host, query, variables) {
    var data = await fetchJson(host + "/graphql/", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "Referer": host + "/" },
      body: JSON.stringify({ query: query, variables: variables || {} })
    });
    if (!data || data.errors) {
      var msg = data && data.errors && data.errors[0] && data.errors[0].message;
      throw new Error(msg || "LeetCode 接口返回异常");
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
        throw new Error("牛客竞赛状态接口不可用（请先在浏览器登录牛客并加入比赛）");
      }
      var list = nowcoderListOf(data, 0);
      if (!list) throw new Error("牛客竞赛返回内容无法解析");
      return nowcoderContestPick(list, t, since) || { state: "pending" };
    }

    var uid = (s.nowcoderUid || "").trim();
    if (!uid) return { state: "unconfigured", message: "未填写牛客 UID" };
    if (!/^\d+$/.test(uid)) throw new Error("牛客 UID 必须是纯数字（个人主页链接里的数字）");

    var url = "https://ac.nowcoder.com/acm/contest/profile/" + encodeURIComponent(uid) +
      "/practice-coding?pageSize=50&search=&statusTypeFilter=-1&languageCategoryFilter=-1&orderType=DESC&page=1";
    var html = await fetchText(url, {
      credentials: "include",
      headers: { "Referer": "https://ac.nowcoder.com/" }
    });
    var rows = nowcoderRows(html);
    if (!rows.length) {
      if (/登录|login/i.test(html)) throw new Error("牛客提交列表需要登录（请先在浏览器登录牛客）");
      if (!/table-hover/i.test(html)) throw new Error("牛客返回页面无法解析（可能需要登录）");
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

  /* AcWing 没有带时间戳的公开提交接口，只能用题目页/题库的“已通过”状态；
     因此必须建立基线，只把开始计时后 false → true 的变化算作 AC。 */
  async function checkAcWing(t, s) {
    var nativeId = String(t.nativeId || String(t.pid).replace(/^AW/, ""));
    var passed = null;
    var term = cleanText(t.title || "");
    if (term) {
      try {
        var html = await fetchText("https://www.acwing.com/problem/search/1/?search_content=" + encodeURIComponent(term), {
          credentials: "include",
          headers: { "Referer": "https://www.acwing.com/problem/" }
        });
        passed = acwingRowPassed(html, nativeId);
      } catch (e) { passed = null; }
    }
    if (passed === null) {
      try {
        var page = await fetchText(t.url, {
          credentials: "include",
          headers: { "Referer": "https://www.acwing.com/problem/" }
        });
        passed = acwingPagePassed(page);
      } catch (e) { passed = null; }
    }
    if (passed === null) throw new Error("AcWing 需要先在浏览器登录，且题目需在公开题库中");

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
    checkCodeforces: checkCodeforces,
    checkLuogu: checkLuogu,
    checkAtCoder: checkAtCoder,
    checkLeetcode: checkLeetcode,
    checkNowCoder: checkNowCoder,
    checkAcWing: checkAcWing
  };
})();
