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
    if (e && e.code === "http-404") {
      headSha = "";
    } else {
      throw e;
    }
  }
  var baseTree = "";
  if (headSha) {
    var commit = await repoRequest("GET", base + "/git/commits/" + encodeURIComponent(headSha), token);
    baseTree = commit && commit.tree && typeof commit.tree.sha === "string" ? commit.tree.sha : "";
    if (!baseTree) throw syncError(trSync("GitHub 没有返回提交信息"), "format");
  }
  var blob = await repoRequest("POST", base + "/git/blobs", token, {
    body: { content: utf8ToBase64(text), encoding: "base64" }
  });
  var blobSha = blob && typeof blob.sha === "string" ? blob.sha : "";
  if (!blobSha) throw syncError(trSync("GitHub 没有返回文件内容"), "format");
  var treePayload = {
    tree: [{ path: path, mode: "100644", type: "blob", sha: blobSha }]
  };
  if (baseTree) treePayload.base_tree = baseTree;
  var tree = await repoRequest("POST", base + "/git/trees", token, { body: treePayload });
  var treeSha = tree && typeof tree.sha === "string" ? tree.sha : "";
  if (!treeSha) throw syncError(trSync("GitHub 没有返回文件内容"), "format");
  var commitPayload = {
    message: options.message || REPO_COMMIT_MESSAGE,
    tree: treeSha
  };
  if (headSha) commitPayload.parents = [headSha];
  var newCommit = await repoRequest("POST", base + "/git/commits", token, { body: commitPayload });
  var commitSha = newCommit && typeof newCommit.sha === "string" ? newCommit.sha : "";
  if (!commitSha) throw syncError(trSync("GitHub 没有返回提交信息"), "format");
  try {
    if (headSha) {
      await repoRequest("PATCH", base + "/git/refs/heads/" + repoBranchPath(branchName), token, {
        body: { sha: commitSha, force: false }
      });
    } else {
      await repoRequest("POST", base + "/git/refs", token, {
        body: { ref: "refs/heads/" + branchName, sha: commitSha }
      });
    }
  } catch (e) {
    if (e && e.code === "http-422") {
      throw syncError(trSync("远端仓库在同步期间被更新，请重试"), "non-fast-forward");
    }
    throw e;
  }
  return { commitSha: commitSha };
}
