/* OJ Timer — 三平台 AC 轮询适配器。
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

  function checkPlatform(t, s) {
    if (t.platform === "codeforces") return checkCodeforces(t, s);
    if (t.platform === "atcoder") return checkAtCoder(t, s);
    if (t.platform === "luogu") return checkLuogu(t, s);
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

  /* 洛谷：record/list 加 _contentOnly=1 返回 JSON，status 12 即 AC；
     未登录/被风控时退回解析页面内嵌的 _feInjection，并把原因报成错误便于排查。 */
  async function checkLuogu(t, s) {
    var uid = (s.luoguUid || "").trim();
    if (!uid) return { state: "unconfigured", message: "未填写洛谷 UID" };
    if (!/^\d+$/.test(uid)) throw new Error("洛谷 UID 必须是纯数字（个人主页链接 luogu.com.cn/user/ 后面那段）");
    var since = t.createdAt || Date.now();
    var url = "https://www.luogu.com.cn/record/list?user=" + encodeURIComponent(uid) +
              "&pid=" + encodeURIComponent(t.pid) + "&_contentOnly=1";
    var text = await fetchText(url, {
      credentials: "include",
      headers: { "x-luogu-type": "content-only", "Referer": "https://www.luogu.com.cn/" }
    });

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

  /* AtCoder：官方无 API，用 AtCoder Problems (kenkoooo) 的公开提交接口，延迟约数秒到数分钟。 */
  async function checkAtCoder(t, s) {
    var handle = (s.atcoderHandle || "").trim();
    if (!handle) return { state: "unconfigured", message: "未填写 AtCoder 用户名" };
    var since = t.createdAt || Date.now();
    var from = Math.floor((since - 60000) / 1000);
    var url = "https://kenkoooo.com/atcoder/atcoder-api/v3/user/submissions?user=" +
              encodeURIComponent(handle) + "&from_second=" + from;
    var subs = await fetchJson(url);
    if (!Array.isArray(subs)) throw new Error("AtCoder API 返回异常");
    var best = null;
    for (var i = 0; i < subs.length; i++) {
      var sub = subs[i];
      if (sub.problem_id !== t.pid) continue;
      if (sub.result !== "AC") continue;
      var at = sub.epoch_second ? sub.epoch_second * 1000 : 0;
      if (!at || at < since) continue;
      if (!best || at > best.at) best = { state: "ac", at: at, submissionId: sub.id };
    }
    return best || { state: "pending" };
  }

  OJ.Polling = {
    request: request,
    fetchJson: fetchJson,
    fetchText: fetchText,
    checkPlatform: checkPlatform,
    checkCodeforces: checkCodeforces,
    checkLuogu: checkLuogu,
    checkAtCoder: checkAtCoder
  };
})();
