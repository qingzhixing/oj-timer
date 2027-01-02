<p align="center">
  <img src="icons/icon128.png" width="76" alt="OJ Timer icon">
</p>

<h1 align="center">OJ Timer</h1>

<p align="center">
  <strong>Competitive programming timer</strong><br>
  Start manually on problem pages · Stop automatically on Accepted · Track time per problem
</p>

<p align="center">
  <a href="README.md">简体中文</a> · English
</p>

<p align="center">
  <a href="https://github.com/qingzhixing/oj-timer/actions/workflows/ci.yml">
    <img alt="CI" src="https://github.com/qingzhixing/oj-timer/actions/workflows/ci.yml/badge.svg?branch=main">
  </a>
  <a href="https://github.com/qingzhixing/oj-timer/releases/latest">
    <img alt="Release" src="https://img.shields.io/github/v/release/qingzhixing/oj-timer?display_name=tag&sort=semver&style=flat-square&color=8a5cc4">
  </a>
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-8a5cc4?style=flat-square">
  <img alt="Chrome 102+" src="https://img.shields.io/badge/Chrome-102%2B-4285F4?style=flat-square">
  <img alt="Firefox 140+" src="https://img.shields.io/badge/Firefox-140%2B-FF7139?style=flat-square">
</p>

<p align="center">
  <a href="store/assets/en/screenshot-1-now-1280x800.png"><img src="store/assets/en/screenshot-1-now-1280x800.png" width="820" alt="OJ Timer current problem: open a problem and start the timer"></a>
</p>
<p align="center">
  <a href="store/assets/en/screenshot-2-stats-1280x800.png"><img src="store/assets/en/screenshot-2-stats-1280x800.png" width="404" alt="History stats view: AC count, daily rhythm, and platform breakdown"></a>
  <a href="store/assets/en/screenshot-3-sync-1280x800.png"><img src="store/assets/en/screenshot-3-sync-1280x800.png" width="404" alt="Settings tab: cross-device sync and analysis export"></a>
</p>
<p align="center"><sub>Store artwork: current problem, history stats, and cross-device sync. Click an image to view it full size.</sub></p>

OJ Timer is a cross-browser extension (Chrome / Edge / Firefox) that times problem pages on **Codeforces**, **AtCoder**, **Luogu**, **LeetCode**, **Nowcoder**, **AcWing**, and **Virtual Judge**. It starts manually by default; on most platforms it detects Accepted and stops automatically, saving the elapsed time per problem. On Luogu and Virtual Judge you mark AC manually. Refreshing, switching tabs, or briefly leaving the page does not lose time; one problem shares a single timer between vjudge and its source site.

Release notes are on [GitHub Releases](https://github.com/qingzhixing/oj-timer/releases); see [CHANGELOG.md](CHANGELOG.md) for stable-release highlights.

The interface follows your browser language by default: English and Simplified Chinese are bundled, and other languages fall back to English. You can also switch languages manually in Settings; options are shown in their own language.

## Features

- **Opt-in platforms**: all OJs are disabled after installation. Enable the platforms you use under Settings → OJ platforms; history, stats, and automatic timing only run for enabled platforms.
- **Automatic timing**: press Start after opening a problem, or enable "Start automatically on problem pages" per platform in Settings. Refreshing, switching tabs, and sleep do not lose time.
- **Shared timers across sites**: the same problem shares one timer between vjudge, Luogu's remote problem pages, and its source site (URLs map back to the source problem ID, and imported CF/AT remote problems on Luogu attach to the source site with old records migrated), and the same problem in both the Div.1 and Div.2 edition of a Codeforces round is merged into one record after normalizing titles (ignoring case, whitespace, punctuation, and problem-letter prefixes).
- **AC detection**: polls submission results; when Accepted is detected, stops the timer, writes a record, and shows a browser notification.
- **Current problem**: a large timer card shows the problem, platform, and elapsed time, with pause, resume, check, finish, reset, and clear actions.
- **History and stats**: History shows active timers and recent AC records; you can edit elapsed time, problem name/ID/site, and the clist rating (checking "Also update the problem bound to the timer" rebinds the timer and migrates history), or delete records. Switch History to Stats to see AC count, time, daily rhythm, platform breakdown, and recent AC by platform or overall. Timer data (timers + AC records) and settings can be exported and imported separately.
- **In-page pill**: the same quick actions appear in the bottom-right corner of problem pages without opening the popup; you can turn it off in Settings.
- **Cross-browser**: one codebase supports Chrome / Edge 102+ and Firefox 140+.
- **Manual update check**: Settings → Project → Check for updates queries the latest stable GitHub release and links to Releases; it never downloads or installs anything automatically.
- **Optional cross-device sync**: Settings → Cross-device sync lets you choose cloud storage — Gist (default, single file) or a GitHub repository (public or private; public storage exposes synced content) — and uses your own GitHub token to write AC records, in-progress timers, settings, and cached clist difficulty ratings there. Gist keeps only the latest 3000 AC records in the cloud; a repository keeps the full history in the cloud while this device trims to its storage quota. Sync is manual by default, with optional 5/15/30/60-minute intervals. Settings merge by most recent modification time, and timers restore paused on another device. The token stays on this device.
- **Optional clist difficulty (beta)**: under Settings → clist difficulty, paste your clist credential (username:API Key) and enable it to show difficulty ratings for the current problem and recent records, with the rating number in white and a tier-colored Y-axis hard shadow while titles stay unchanged. It is off by default; after saving, the credential field locks until you clear the credentials; credentials stay on this device and are excluded from backups, sync, diagnostics, and analysis data export, while cached ratings sync with your chosen cloud storage — Gist or a GitHub repository — when you sync (without credentials). Ratings come from clist.by and may lag or be missing.
- **Analysis data export**: under Settings → Export analysis data, choose a range of 7, 14, 30, 60, or 90 days, 6 months, 1 year, or all time (7 days by default) and download or copy a JSON file containing statistics, the precomputed analysis, and individual AC records (with cached difficulty ratings) for that range; no prompts, settings, accounts, or credentials are included, and you hand it to an AI yourself.
- **Feedback and diagnostics**: export diagnostics (version, platform switches, timer state, and error summaries; no handles, tokens, Gist/repository addresses, problems, or URLs), or open the GitHub issue template directly. Diagnostic files are only downloaded locally and never uploaded automatically.

## Interface

The UI follows the Minecraft mod **Applied Energistics 2** ME terminal: pale gray-blue panels, dark gray-purple hard edges, and beveled faces, with no rounded corners or blurred shadows.

The popup has three tabs:

- **Now**: the latest problem's timer card, with problem information, elapsed time, and five action buttons.
- **History**: shows active timers and recent AC records (latest 3000 AC records). Use the switch in the History header to open **Stats** with AC count, time, daily rhythm, platform breakdown, and recent AC by platform or overall.
- **Settings**: platforms, platform accounts, auto-pause when backgrounded, AC notifications, pill visibility, history management, timer data and settings backup, cross-device sync, clist difficulty, Export analysis data, feedback and diagnostics, and project information.

Problem pages also show a floating pill with pause/resume, check, finish, reset, and clear actions. Hide it in Settings if you prefer; timing and history are unaffected.

## Supported platforms

| Platform | Problem pages | Account |
| --- | --- | --- |
| [Codeforces](https://codeforces.com) | /contest/1900/problem/A, /problemset/problem/1900/A, gym | Codeforces handle |
| [AtCoder](https://atcoder.jp) | /contests/abc350/tasks/abc350_c | AtCoder handle |
| [Luogu](https://www.luogu.com.cn) | /problem/P1001 | No UID; mark AC manually with Finish |
| [LeetCode](https://leetcode.com) | /problems/two-sum/ (.com and .cn) | .com accepts a handle; .cn or empty requires login |
| [Nowcoder](https://ac.nowcoder.com) | Practice /acm/problem/21303; contest /acm/contest/142560/A | Practice: numeric UID; contests require login and participation |
| [AcWing](https://www.acwing.com) | /problem/content/1/ | Requires a logged-in browser session |
| [Virtual Judge](https://vjudge.net) | /problem/CodeForces-1000A, /problem/HDU-1000 | No account; mark AC manually with Finish |

Accounts are only used to read submission records on the corresponding platform. Without an account you can still time manually, pause, finish, and edit elapsed time; AC detection is just unavailable.

Platform entries, problem identities, account requirements, AC detection details, and cross-site alias rules are documented in [Supported platforms](docs/platforms.md).

## Install

OJ Timer is not yet listed in the Chrome Web Store. The Firefox build is available on [AMO](https://addons.mozilla.org/firefox/addon/oj-timer/) (the AMO page shows the current listed version). You can also install from [Releases](https://github.com/qingzhixing/oj-timer/releases/latest): Chrome / Edge users load the extracted zip; for Firefox the release ships an AMO-signed xpi that can be opened directly with Firefox, or an unsigned zip that can be loaded temporarily from about:debugging.

### Chrome / Edge

1. Download oj-timer-&lt;version&gt;-chrome.zip and extract it to a fixed folder.
2. Open chrome://extensions (edge://extensions on Edge) and enable Developer mode.
3. Click Load unpacked and select the folder containing manifest.json. When testing unreleased changes, run `python scripts/package.py` first, then extract and load the generated Chrome zip (its manifest has Firefox-only fields removed). Loading the repository root directly in Chrome reports `'background.scripts' requires manifest version of 2 or lower.` (it may still load, but shows a validation error).

### Firefox

1. Install the latest version directly from the [Firefox add-ons page](https://addons.mozilla.org/firefox/addon/oj-timer/), or download `oj-timer-<version>-firefox.xpi` from Releases and open it with Firefox; Mozilla-signed packages survive browser restarts. The unsigned `oj-timer-<version>-firefox.zip` can be loaded temporarily from about:debugging (below).
2. On first install, Firefox lists the data the extension can access (supported problem pages and submission records on those OJ sites); accept to enable full functionality.
3. To test unreleased changes, open about:debugging#/runtime/this-firefox and click Load Temporary Add-on; run `python scripts/package.py` first, then load the manifest.json inside the generated Firefox zip (Chrome-only fields are removed). You can also select the repository root manifest.json directly (it omits Firefox-unsupported version_name); temporary add-ons disappear after Firefox restarts.

## Quick start

1. Click the OJ Timer toolbar icon to open the popup.
2. Go to Settings → Platform accounts and choose an OJ, then enter your account; if the platform is missing, enable it under Settings → OJ platforms first.
3. Open a supported problem page; once the pill appears in the bottom-right corner, start timing.

## Usage

- **Current problem**: keeps the latest problem page open even when you switch to submissions, results, or other pages; only opening another supported problem replaces it.
- **Reset and redo**: Reset clears elapsed time to 00:00 and stays paused. Redo on a finished timer returns it to the uncreated state while keeping recent AC records; press Start to create a new timer.
- **History**: shows Active and Recent AC; cards support the five quick actions, and reset, mark AC, and clear ask for confirmation. You can edit elapsed time and delete individual records; when a problem has multiple AC records, the fastest one is green.
- **History stats**: switch to Stats in the top-right of History to summarize AC count, total time, and average time by platform or overall, see daily rhythm in a bar chart, platform breakdown, and recent AC. The time range runs from 24 hours to all time; switch back to Detail for active timers and recent AC. Stats filters only appear in Stats mode.
- **Settings**: controls platforms, auto-pause, AC notifications, pill visibility, and history management. Timer data and settings can be downloaded, copied, or imported separately; copying writes directly to the clipboard, and importing accepts a dragged JSON file or pasted content. Optional sync to a Gist or GitHub repository runs manually or at 5/15/30/60-minute intervals (off by default; switch storage in Settings). Under clist difficulty you can enable ratings and manage credentials and the cache (after saving, the credential field locks until you clear the credentials). Export analysis data downloads or copies statistics, the analysis, and records for a chosen range. The bottom shows the version, GitHub repository link, and Check for updates.
- **Backup and migration**: Timer data combines unfinished timers and the latest 3000 AC records, without settings. Settings backup contains only accounts, platform switches, platform order, and timing options. Both can be downloaded as JSON or copied to the clipboard for import; JSON files can also be dropped into the popup. Timer data merges by problem and start time: the same start time keeps local data, a different start time imports as a new timer, and running timers become paused. Settings overwrite current settings without affecting timers or AC records. Older JSON containing only AC records is still importable. Export analysis data creates a separate analysis JSON (including statistics, precomputed analysis, and individual records) and does not change backups or imports. When local records reach or approach 3000, Settings notes how many still fit and that older records no longer join Gist sync or backups, and offers Archive old records to export those separately; with GitHub repository sync, those older records still stay on this device and upload to the cloud, and the notice refers only to the backup limit.
- **Cross-device sync**: choose cloud storage (Gist or GitHub repository) and enter a GitHub token in Settings (for Gist: fine-grained Gists write access or classic `gist` scope; for a repository: Contents read/write access to that repository, or classic `repo` scope). Leave the Gist field empty to create a secret gist; for a repository enter `owner/repo` (public or private), and no repository is created automatically. After that, click Sync on both devices to merge records. Only AC records, in-progress timers, settings (accounts, platform switches and order, timing options), and clist difficulty cache entries (problem URL, rating, status, and fetch time; never credentials or runtime state) sync. Settings merge by most recent modification time, with the newer side winning. Remote timers restore paused, and a running or finished local timer for the same problem is not overwritten. Gist and backups keep the latest 3000 AC records; repository sync keeps the full history in the cloud and trims this device to its storage quota, and an upload never deletes older cloud records because of local trimming. When connected with a stored token, the token field is locked; disconnect first to change the token. Choose 5/15/30/60-minute auto-sync in Settings (off by default); it only runs when the current storage is connected and a token is stored, and manual sync resets the schedule. Tokens are not written to backups, the Gist, or repository sync files. Both Gist and repository sync work with public or private storage; public storage exposes synced content, and the UI only warns rather than blocking it.
- **clist difficulty**: after you paste a clist credential (username:API Key) and enable it in Settings, the extension sends only a query regex derived from the problem address (including necessary equivalent URL forms) and the authentication header to clist.by to show difficulty ratings for the current problem, in-progress timers, and the first 40 records. Results are cached locally; unrated problems are rechecked after 7 days, and rate limits or errors pause queries and show status. Cached ratings sync with your chosen cloud storage (Gist or GitHub repository) when you sync (the newest fetch per problem wins, at most 5000 entries); credentials and runtime state are never written. It is off by default; after saving, the credential field locks until you clear the credentials, and disabling it or clearing credentials stops new requests.
- **In-page pill**: all five buttons are always shown and stay disabled when unavailable; hide it in Settings and it returns immediately when re-enabled.

## How it works

Content scripts recognize the current problem and render the pill; background scripts maintain timer state and AC detection; the popup displays and controls them. Timers and history are stored in browser local storage.

## Privacy and permissions

OJ Timer runs no backend and collects no telemetry. Settings, timers, and history stay in local browser storage by default. Diagnostics are generated and downloaded only when you click Export diagnostics and are never uploaded automatically. Only when you click Sync or enable auto-sync are AC records, in-progress timers, settings, and clist difficulty cache entries (problem URL, rating, status, fetch time) written to your chosen Gist or GitHub repository (public or private; public storage exposes synced content; timers restore paused). The GitHub token, Gist/repository address, and sync state stay on this device and are not written to backups or sync files. The optional clist username and API Key stay on this device in plain text and are excluded from backups, sync, diagnostics, and analysis data export; cached ratings (at most 5000 entries) sync with your chosen Gist or GitHub repository when you choose to sync and can be cleared in Settings. When you click Export analysis data, the extension generates a JSON file on this device with statistics, the precomputed analysis, AC records, and cached difficulty ratings for the chosen range for you to save or give to an AI; nothing is uploaded automatically. Only after you enable clist difficulty and enter credentials does the extension send a query regex derived from the problem address (including necessary equivalent URL forms) and the authentication header to clist.by for ratings; problem titles, timers, and history are not sent.

The extension requests local storage, background alarms, notifications, clipboard write, and access to supported problem sites. The clipboard is written only when you click Copy export. Pasted text is read only when you deliberately paste it into the import box. Submission queries use your existing browser login for the corresponding platform and are sent only to that platform (AtCoder uses its public kenkoooo.com API; Luogu no longer polls submissions). Manual or scheduled sync accesses `api.github.com` with the token you entered to read and write your chosen Gist or GitHub repository (public or private), including clist difficulty cache entries; it does not access the GitHub API when neither sync mode is active. Only after you enable clist difficulty and enter credentials does the extension access `clist.by` to look up ratings; disabling the feature, clearing credentials, or an authentication failure stops new requests.

Full policy: [Privacy Policy](https://qingzhixing.github.io/oj-timer/privacy.html#english).

## Known limitations

- AtCoder AC records can lag by ten seconds or more.
- Luogu automatic detection and submission polling are disabled; use Finish in the pill to mark AC manually.
- Cross-device sync is manual by default: both devices must click Sync to merge. You can enable 5/15/30/60-minute auto-sync in Settings; auto-sync both pushes and pulls. After first connecting or changing the token, sync manually once. In-progress timers appear paused on the other device and do not resume automatically. Both Gist and GitHub repository sync (public or private) are supported. Gist and backups keep the latest 3000 AC records; repository mode keeps the full history in the cloud and trims this device to its storage quota. Public storage exposes synced content; Settings only warns and does not block it.
- LeetCode .cn and AcWing require a logged-in browser session.
- AcWing only detects a change from "not accepted" to "accepted" after timing starts.
- Data is local by default; export timer data and settings separately or sync manually (including the clist difficulty cache) before switching computers.
- clist ratings come from the third-party clist.by service and may lag or be missing; you need your own clist API Key and must follow clist's terms of service.

## Development

Requirements: Node.js 22+ and Python 3.12+. There is no npm install and no build step.

    for f in common*.js polling.js background*.js content*.js popup*.js; do node --check "$f" || exit 1; done
    node tests/run-tests.js
    python scripts/package.py

For UI preview, run `python scripts/preview_server.py`, then open tests/preview.html and tests/preview-pill.html (opening via `file://` fails because browsers block reading sibling files); see each file for state and regression test parameters, including `?lang=en`.

Versioning, prereleases, and release rules: [docs/versioning.md](docs/versioning.md).

Runtime script structure, loading order, and all entry points that must stay in sync: [docs/architecture.md](docs/architecture.md).

## Contributing

Issues and pull requests are welcome. For bugs, include the browser version, extension version, problem URL, and reproduction steps. Please open an issue before changing code. See [CONTRIBUTING.md](CONTRIBUTING.md) for development details and verification commands.

## Acknowledgements

- [MiSans](https://hyperos.mi.com/font/zh/) and [OPPO Sans](https://www.coloros.com/article/A00000074/) — interface fonts
- [pixelarticons](https://github.com/halfmage/pixelarticons) — pixel icons (MIT)
- [kenkoooo / AtCoderProblems](https://github.com/kenkoooo/AtCoderProblems) — AtCoder community submission API
- [Applied Energistics 2](https://github.com/AppliedEnergistics/Applied-Energistics-2) — UI style inspiration; unofficial
- **DeepSeek Harness** — architecture, implementation, tests, docs, and release process

## License

This project is licensed under the [MIT License](LICENSE).

Third-party font and icon licenses are in [LICENSES/](LICENSES/).
