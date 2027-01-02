/* OJ Timer — 后台 GitHub 仓库同步：REST / Git Data API 封装。
   与 background-sync.js 共享顶层全局作用域；只定义函数，加载期不调用后者。 */
/* global OJ */

var REPO_API = "https://api.github.com";
var REPO_TIMEOUT_MS = 30000;
var REPO_COMMIT_MESSAGE = "Sync OJ Timer data";

function repoHttpError(status, data, fallbackMessage) {
  var server = data && typeof data === "object" && typeof data.message === "string" ? data.message : "";
  var message = fallbackMessage || trSync("GitHub 请求失败（HTTP {status}）", { status: status });
  var code = "http-" + status;
  if (status === 401) {
    message = trSync("Token 无效或已过期");
  } else if (status === 403) {
    if (/rate limit/i.test(server)) {
      message = trSync("GitHub 限流，请稍后再试");
      code = "rate-limit";
    } else {
      message = trSync("Token 没有仓库读写权限，或触发了 GitHub 限流");
    }
  } else if (status === 404) {
    message = trSync("仓库不存在或无权访问");
  } else if (status === 422) {
    message = (fallbackMessage || trSync("GitHub 拒绝了仓库同步请求")) + (server ? "：" + server : "");
  } else if (status >= 500) {
    message = trSync("GitHub 服务暂时不可用（HTTP {status}）", { status: status });
  }
  return syncError(message, code);
}

async function repoRequest(method, path, token, options) {
  options = options || {};
  var timeoutMs = typeof options.timeoutMs === "number" && options.timeoutMs > 0 ? options.timeoutMs : REPO_TIMEOUT_MS;
  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, timeoutMs);
  var headers = {
    "Authorization": "Bearer " + token,
    "Accept": options.accept || (options.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json"),
    "X-GitHub-Api-Version": "2022-11-28"
  };
  var init = {
    method: String(method || "GET").toUpperCase(),
    headers: headers,
    cache: "no-store",
    signal: controller.signal
  };
  if (options.body != null) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  var res;
  try {
    res = await fetch(REPO_API + path, init);
  } catch (e) {
    if (e && e.name === "AbortError") throw syncError(trSync("GitHub 请求超时"), "timeout");
    throw syncError(trSync("网络不可达"), "network");
  } finally {
    clearTimeout(timer);
  }
  var rawText = "";
  try {
    rawText = await res.text();
  } catch (e) {
    throw syncError(trSync("读取 GitHub 响应失败"), "network");
  }
  var data = null;
  if (rawText) {
    try { data = JSON.parse(rawText); } catch (e) { data = null; }
  }
  if (!res.ok) throw repoHttpError(res.status, data, options.errorMessage);
  return options.raw ? rawText : (data || {});
}

function utf8ToBase64(text) {
  var value = String(text == null ? "" : text);
  var binary = unescape(encodeURIComponent(value));
  var chunkSize = 0x6000;
  var out = "";
  for (var i = 0; i < binary.length; i += chunkSize) {
    out += btoa(binary.slice(i, i + chunkSize));
  }
  return out;
}

function repoApiPath(repo) {
  return String(repo).split("/").map(function (part) { return encodeURIComponent(part); }).join("/");
}

function repoBranchPath(branch) {
  return String(branch || "main").split("/").map(function (part) { return encodeURIComponent(part); }).join("/");
}

async function readRepoMeta(token, repo) {
  var full = OJ.normalizeSyncRepo(repo);
  if (!full) throw syncError(trSync("仓库地址格式不正确"), "repo-invalid");
  var data = await repoRequest("GET", "/repos/" + repoApiPath(full), token);
  if (!data || typeof data.full_name !== "string" || !data.full_name) {
    throw syncError(trSync("GitHub 没有返回仓库信息"), "format");
  }
  return {
    fullName: data.full_name,
    defaultBranch: typeof data.default_branch === "string" && data.default_branch ? data.default_branch : "main",
    private: data.private === true
  };
}

async function readRepoFile(token, repo, branch, path) {
  var full = OJ.normalizeSyncRepo(repo);
  if (!full) throw syncError(trSync("仓库地址格式不正确"), "repo-invalid");
  var url = "/repos/" + repoApiPath(full) + "/contents/" + encodeURIComponent(path) +
    "?ref=" + encodeURIComponent(branch || "main");
  try {
    var text = await repoRequest("GET", url, token, {
      raw: true,
      accept: "application/vnd.github.raw+json"
    });
    return { exists: true, text: typeof text === "string" ? text : "" };
  } catch (e) {
    if (e && e.code === "http-404") return { exists: false, text: "" };
    throw e;
  }
}

async function writeRepoFile(token, repo, branch, path, text, options) {
  options = options || {};
  var full = OJ.normalizeSyncRepo(repo);
  if (!full) throw syncError(trSync("仓库地址格式不正确"), "repo-invalid");
  var branchName = branch || "main";
  var base = "/repos/" + repoApiPath(full);
  var headSha = "";
  try {
    var ref = await repoRequest("GET", base + "/git/ref/heads/" + repoBranchPath(branchName), token);
    headSha = ref && ref.object && typeof ref.object.sha === "string" ? ref.object.sha : "";
    if (!headSha) throw syncError(trSync("GitHub 没有返回提交信息"), "format");
  } catch (e) {
    /* 空仓库调用 GET ref 时 GitHub 返回 409（Git Repository is empty.），ref 不存在返回 404。 */
    if (e && (e.code === "http-404" || e.code === "http-409")) {
      headSha = "";
    } else {
      throw e;
    }
  }
  if (!headSha) {
    /* 空仓库的 Git Data API 也拒绝写入（POST /git/blobs 返回 409），
       所以用 Contents API 创建第一个提交并建立分支。 */
    var created = await repoRequest("PUT", base + "/contents/" + encodeURIComponent(path), token, {
      body: {
        message: options.message || REPO_COMMIT_MESSAGE,
        content: utf8ToBase64(text),
        branch: branchName
      }
    });
    var initialSha = created && created.commit && typeof created.commit.sha === "string" ? created.commit.sha : "";
    if (!initialSha) throw syncError(trSync("GitHub 没有返回提交信息"), "format");
    return { commitSha: initialSha };
  }
  var commit = await repoRequest("GET", base + "/git/commits/" + encodeURIComponent(headSha), token);
  var baseTree = commit && commit.tree && typeof commit.tree.sha === "string" ? commit.tree.sha : "";
  if (!baseTree) throw syncError(trSync("GitHub 没有返回提交信息"), "format");
  var blob = await repoRequest("POST", base + "/git/blobs", token, {
    body: { content: utf8ToBase64(text), encoding: "base64" }
  });
  var blobSha = blob && typeof blob.sha === "string" ? blob.sha : "";
  if (!blobSha) throw syncError(trSync("GitHub 没有返回文件内容"), "format");
  var treePayload = {
    tree: [{ path: path, mode: "100644", type: "blob", sha: blobSha }]
  };
  treePayload.base_tree = baseTree;
  var tree = await repoRequest("POST", base + "/git/trees", token, { body: treePayload });
  var treeSha = tree && typeof tree.sha === "string" ? tree.sha : "";
  if (!treeSha) throw syncError(trSync("GitHub 没有返回文件内容"), "format");
  var commitPayload = {
    message: options.message || REPO_COMMIT_MESSAGE,
    tree: treeSha,
    parents: [headSha]
  };
  var newCommit = await repoRequest("POST", base + "/git/commits", token, { body: commitPayload });
  var commitSha = newCommit && typeof newCommit.sha === "string" ? newCommit.sha : "";
  if (!commitSha) throw syncError(trSync("GitHub 没有返回提交信息"), "format");
  try {
    await repoRequest("PATCH", base + "/git/refs/heads/" + repoBranchPath(branchName), token, {
      body: { sha: commitSha, force: false }
    });
  } catch (e) {
    if (e && e.code === "http-422") {
      throw syncError(trSync("远端仓库在同步期间被更新，请重试"), "non-fast-forward");
    }
    throw e;
  }
  return { commitSha: commitSha };
}

function repoSyncMessages() {
  return {
    empty: trSync("仓库同步文件是空的"),
    invalidJson: trSync("仓库同步文件不是有效 JSON"),
    format: trSync("仓库同步文件格式不正确"),
    settings: trSync("仓库设置数据格式不正确"),
    history: trSync("仓库同步文件缺少 AC 记录"),
    deletedHistory: trSync("仓库同步文件删除记录格式不正确"),
    deletedTimers: trSync("仓库同步文件已删除计时器格式不正确"),
    timers: trSync("仓库计时器数据格式不正确"),
    current: trSync("仓库当前题目数据格式不正确"),
    clist: trSync("仓库难度缓存格式不正确")
  };
}

function repoEmptyRemote() {
  return {
    app: "OJ Timer", kind: "sync", version: OJ.SYNC_VERSION, current: "",
    timers: [], history: [], deletedHistory: [], deletedTimers: [],
    settings: {}, settingsUpdatedAt: 0, clistRatings: { version: 1, entries: {} }
  };
}

function repoResultStats(merged) {
  return Object.assign({}, merged.stats, { historyCount: merged.payload.history.length });
}

async function repoWriteLastError(err) {
  var message = String((err && err.message) || err || trSync("同步失败")).slice(0, 300);
  try {
    await withStore(function (s) { s.sync.lastError = message; });
  } catch (e) { /* 保留原始错误 */ }
}

async function syncExistingRepo(token, repoInput) {
  var meta;
  var file;
  try {
    meta = await readRepoMeta(token, repoInput);
    file = await readRepoFile(token, meta.fullName, meta.defaultBranch, OJ.SYNC_FILE);
  } catch (e) {
    return syncFailure(e);
  }

  /* 仓库里还没有同步文件：上传本机配额内的完整历史。 */
  if (!file.exists) {
    var clistRatings = null;
    try { clistRatings = await clistSyncSnapshot(); } catch (e) { clistRatings = null; }
    var state = await readState();
    var localLimit = OJ.localHistoryLimit(localQuotaBytes());
    var localHistory = isFinite(localLimit)
      ? state.history.slice(0, Math.max(0, Math.floor(localLimit)))
      : state.history.slice();
    var createPayload = buildSyncPayload(state, clistRatings, { history: localHistory });
    try {
      await writeRepoFile(token, meta.fullName, meta.defaultBranch, OJ.SYNC_FILE, JSON.stringify(createPayload));
    } catch (e) {
      return syncFailure(e);
    }
    try { await saveSyncToken(token); } catch (e) { return syncFailure(e); }
    var nowCreated = Date.now();
    var createdResult = {
      ok: true, provider: "repo", repo: meta.fullName, createdRepo: true, skippedPatch: false,
      lastSyncAt: nowCreated, historyCount: createPayload.history.length, remoteCount: 0,
      historyAdded: 0, historyUpdated: 0, historySkipped: 0, historyInvalid: 0, historyDeleted: 0,
      timersAdded: 0, timersUpdated: 0, timersSkipped: 0, timersInvalid: 0, timersRemoved: 0,
      clistAdded: 0, clistUpdated: 0, clistSkipped: 0, clistInvalid: 0,
      timerCount: createPayload.timers.length,
      clistCount: Object.keys(createPayload.clistRatings.entries).length,
      currentApplied: false, settingsApplied: false
    };
    createdResult.lastSummary = OJ.syncResultSummary(createdResult);
    createdResult.lastSummaryData = OJ.syncResultSummaryData(createdResult);
    await withStore(function (st) {
      st.sync.provider = "repo";
      st.sync.repo = meta.fullName;
      st.sync.lastSyncAt = nowCreated;
      st.sync.lastError = "";
      st.sync.lastSummary = createdResult.lastSummary;
      st.sync.lastSummaryData = createdResult.lastSummaryData;
    });
    return createdResult;
  }

  var remote;
  try {
    remote = parseSyncPayloadText(file.text, repoSyncMessages()).payload;
  } catch (e) {
    return syncFailure(e);
  }

  var merged = null;
  var skippedPatch = false;
  var currentMeta = meta;
  for (var attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      /* 非快进冲突后重新读取仓库文件与最新 HEAD，再合并重试。 */
      try {
        currentMeta = await readRepoMeta(token, repoInput);
        var refreshed = await readRepoFile(token, currentMeta.fullName, currentMeta.defaultBranch, OJ.SYNC_FILE);
        remote = refreshed.exists ? parseSyncPayloadText(refreshed.text, repoSyncMessages()).payload : repoEmptyRemote();
      } catch (e) {
        if (merged) {
          await repoWriteLastError(e);
          return Object.assign({
            ok: false, partial: true,
            error: String((e && e.message) || e || trSync("同步失败")),
            code: (e && e.code) || "sync"
          }, repoResultStats(merged));
        }
        return syncFailure(e);
      }
    }
    try {
      merged = await applyRemoteSync(remote, {
        historyLimit: Infinity,
        localHistoryLimit: OJ.localHistoryLimit(localQuotaBytes()),
        provider: "repo"
      });
      merged.payload = OJ.applySyncCompat(remote, merged.payload, merged.aliasCanonical);
    } catch (e) {
      return syncFailure(e);
    }
    if (merged.aliasChanged) {
      try { await aliasPersist(); } catch (e) { /* 缓存写失败不影响同步 */ }
    }
    aliasReconciled = true;
    try {
      skippedPatch = OJ.syncPayloadDigest(remote) === OJ.syncPayloadDigest(merged.payload);
    } catch (e) { skippedPatch = false; }
    if (skippedPatch) break;
    try {
      await writeRepoFile(token, currentMeta.fullName, currentMeta.defaultBranch, OJ.SYNC_FILE, JSON.stringify(merged.payload));
      break;
    } catch (e) {
      if (e && e.code === "non-fast-forward" && attempt === 0) continue;
      await repoWriteLastError(e);
      return Object.assign({
        ok: false, partial: true,
        error: String((e && e.message) || e || trSync("同步失败")),
        code: (e && e.code) || "sync"
      }, repoResultStats(merged));
    }
  }

  var stats = repoResultStats(merged);
  try { await saveSyncToken(token); } catch (e) { return syncFailure(e); }
  var now = Date.now();
  var result = Object.assign({
    ok: true, provider: "repo", repo: currentMeta.fullName, createdRepo: false,
    skippedPatch: skippedPatch, lastSyncAt: now
  }, stats);
  result.lastSummary = OJ.syncResultSummary(result);
  result.lastSummaryData = OJ.syncResultSummaryData(result);
  await withStore(function (s) {
    s.sync.provider = "repo";
    s.sync.repo = currentMeta.fullName;
    s.sync.lastSyncAt = now;
    s.sync.lastError = "";
    s.sync.lastSummary = result.lastSummary;
    s.sync.lastSummaryData = result.lastSummaryData;
  });
  return result;
}
