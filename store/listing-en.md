# OJ Timer Store Listing (English)

The manifest uses Chrome i18n keys (`__MSG_extensionName__` / `__MSG_extensionDescription__`, `default_locale: "en"`). In English the manifest name resolves to **OJ Timer — Competitive Programming Timer**; in Simplified Chinese it resolves to **OJ Timer — 算法竞赛刷题计时**. Use **OJ Timer — Competitive Programming Timer** as the English listing name.

- Privacy policy: https://qingzhixing.github.io/oj-timer/privacy.html#english
- Homepage / support: https://github.com/qingzhixing/oj-timer
- Issues: https://github.com/qingzhixing/oj-timer/issues
- License: MIT

## Short description (Chrome 132 characters; AMO Summary up to 250 characters)

Automatic timer for Codeforces, AtCoder, Luogu, LeetCode, Nowcoder, AcWing, Virtual Judge. Stops on AC on most platforms; Luogu and vjudge are manual. Local by default.

## Detailed description

Open a problem, press Start, and the timer runs. Get Accepted and it stops by itself.

OJ Timer adds automatic timing to problem pages on Codeforces, AtCoder, Luogu, LeetCode, Nowcoder, AcWing, and Virtual Judge. It starts when you press Start on a supported problem (auto-start is opt-in per platform), keeps the elapsed time accurate across refreshes, tab switches, and short breaks, then stops when it detects an Accepted submission and saves the result on most platforms. On Luogu, strict anti-bot checks make polling unreliable, and Virtual Judge exposes no public submission query, so you mark AC manually with the Done button. One problem shares a single timer between vjudge, Luogu remote problem pages, and its source site (old records migrate to the source key), and the same problem in the Div.1 and Div.2 editions of a Codeforces round is merged after normalizing titles. The interface follows the browser language by default: English and Simplified Chinese are bundled, and other languages fall back to English. You can also switch languages manually in Settings; options are shown in their own language.

### Features

- **Automatic timing** — recognizes the current problem and times it on demand; auto-start is opt-in per platform and off by default.
- **AC detection** — polls submission results, stops the timer on Accepted, writes a record, and shows a local notification.
- **Shared timers across sites** — vjudge and Luogu remote problem URLs (such as CF1000A and AT_abc123_a) are mapped back to the source problem so every page shares one timer, with old records migrated automatically; problems from both the Div.1 and Div.2 edition of one Codeforces round are merged by normalized title instead of being recorded twice.
- **Current problem** — a large timer card with the problem, platform, and elapsed time, plus pause, resume, check, finish, reset, and clear actions.
- **History and stats** — History shows active timers and recent AC records; edit elapsed time or delete records one at a time. Switch to Stats in the History header to summarize AC count, time, daily rhythm, and platform breakdown by OJ or overall.
- **Timer data backup** — export unfinished timers together with the latest 3000 AC records; download the JSON or copy it straight to the clipboard.
- **Settings backup** — export handles, platform switches, platform order, and timing options separately, without timer or AC data.
- **Drag-and-drop import** — drop a JSON file onto the popup or paste its contents; timer data merges by problem and start time, keeping local data for the same start time and importing a different start time as a new timer; running timers are imported as paused.
- **In-page pill** — pause/resume, check, finish, reset, and clear without opening the popup.
- **Cross-browser** — one codebase for Chrome / Edge 102+ and Firefox 140+.
- **Interface language** — follows the browser language by default, with a manual switch in Settings; English and Simplified Chinese are bundled, and other languages fall back to English.
- **Manual update check** — ask GitHub for the latest stable release from Settings; show the result and link to Releases, without downloading or installing anything automatically.
- **Optional cross-device sync** — add your own GitHub token and choose cloud storage: Gist (default) or a GitHub repository (public or private; public storage exposes synced content). Manually or on a schedule write AC records, in-progress timers, settings, and clist difficulty cache entries there; settings merge by most recent modification time, and timers arrive paused on the other device. Gist and backups keep the latest 3000 AC records; repository mode keeps the full history in the cloud while this device trims to its storage quota. Click Sync on both devices to merge. The token stays on this device. Choose 5/15/30/60 minutes in Settings (off by default); scheduled sync runs only when a token is stored and the current storage is connected. There is no developer account system.
- **Optional clist difficulty** — paste a clist credential (username:API Key) in Settings and enable the feature to show difficulty ratings for the current problem and recent records with the rating number in white and a tier-colored Y-axis hard shadow while titles stay unchanged. Off by default; after saving, the credential field locks until you clear the credentials; credentials stay on this device and are excluded from backups, sync, diagnostics, and analysis data export, while cached ratings sync with your chosen Gist or GitHub repository when you sync (without credentials). Ratings come from clist.by and may lag or be missing.
- **Analysis data export** — in Settings, choose a range of 7, 14, 30, 60, or 90 days, 6 months, 1 year, or all time (7 days by default) and download or copy a JSON file containing statistics, the precomputed analysis, and individual AC records (with cached difficulty ratings) for that range; no prompts, settings, accounts, or credentials are included, and you can hand it directly to an AI for analysis.

### Data and privacy

- No developer backend, telemetry, advertising, or analytics.
- Timers, AC records, and settings stay in local browser storage by default. Only when you click Sync or enable scheduled sync are AC records, in-progress timers, settings, and clist difficulty cache entries (problem URL, rating, status, fetch time) written to your chosen Gist or GitHub repository (public or private; public storage exposes synced content); settings merge by most recent modification time, and timers arrive paused.
- Submission checks go only to the OJ site you are already using (AtCoder uses the public kenkoooo.com API); the extension never reads your password. To merge same-named Div.1 / Div.2 problems from one Codeforces round, the background page requests public contest and problem lists from codeforces.com, sending only contest IDs — no handle, timers, or history.
- Manual or scheduled sync accesses api.github.com only when you click Sync or enable scheduled sync, using the token you entered to read and write your chosen Gist or GitHub repository. The GitHub token stays on this device and is never included in backups or sync files. Once connected with a stored token, the token field is locked; disconnect first to change it.
- Only after you enable clist difficulty and paste a credential (username:API Key) does the extension access clist.by to look up ratings; it sends only a query regex derived from the canonical problem URL (including necessary equivalent URL forms) and authentication header, never problem titles, timers, history, or other settings. The clist username and API Key stay on this device in plain text and are excluded from backups, sync, diagnostics, and analysis data export; the difficulty cache (at most 5000 entries) is also stored on this device, is written to your chosen Gist or GitHub repository when you choose to sync, and can be cleared in Settings. When you click Export analysis data, the extension generates a JSON file on this device with statistics, the precomputed analysis, AC records, and cached difficulty ratings for the chosen range for you to save or use; nothing is uploaded automatically. Disabling the feature or clearing credentials stops new requests.
- Only when you click Check for updates does the extension read a public version.json from raw.githubusercontent.com (with cdn.jsdelivr.net as a fallback); only your IP address and browser user agent are sent, no timer or settings data, and the result is not stored.
- The Firefox build declares collection of personally identifying information, browsing activity, and authentication information: submission checks send your OJ handle/UID and the problem or contest identifier only to the corresponding OJ (AtCoder uses kenkoooo.com), never to the developer or any other third party; manual or scheduled sync also writes settings containing your OJ handle/UID and platform options to your chosen Gist or GitHub repository, and sends the GitHub token you entered to api.github.com for that sync. If clist difficulty is enabled, the canonical problem URL and your clist username and API Key are sent to clist.by only to look up ratings; problem titles, timers, history, and other settings are not sent. On manual or scheduled sync, difficulty cache entries (problem URL, rating, status, fetch time) are also written to your chosen Gist or GitHub repository; the clist username and API Key are not.
- Note: Firefox's "browsing activity" category is broader than Chrome's "web browsing history" and covers visits to supported problem pages; the extension still does not collect full browsing history.
- The clipboard is written only when you click Copy export. Pasted content is received only when you deliberately paste into the import box.
- No remote code; every script ships inside the extension package.
- Full policy: https://qingzhixing.github.io/oj-timer/privacy.html#english

### About

OJ Timer is an MIT-licensed open-source project. Source code and release notes are on GitHub. If a platform changes its page layout, please open an issue.

## Category

Productivity (Chrome Web Store / Edge). Firefox AMO has no Productivity category; use **Alerts & Updates**.

## Single purpose

Time problem-solving sessions on supported competitive-programming sites and save per-problem elapsed time when an Accepted submission is detected.

## Permission justifications

| Permission | Why it is needed |
| --- | --- |
| `storage` | Save timers, AC records, and settings locally; no remote storage. |
| `alarms` | Poll submission status on a schedule and keep timers accurate while the popup is closed. |
| `notifications` | Show a local system notification when an AC is detected. |
| `clipboardWrite` | Write the backup JSON to the clipboard when the user clicks Copy export. |
| Codeforces host permissions | Recognize problems, show the in-page pill, and read submission status on Codeforces. |
| AtCoder host permission | Recognize problems, show the pill, and read submission status on AtCoder. |
| Luogu host permission | Recognize problems and show the pill on Luogu; remote CF/AT problems share timers with their source site; Luogu submissions are not polled, and local problems are marked AC manually. |
| LeetCode host permissions | Recognize problems, show the pill, and read submission status on leetcode.com and leetcode.cn. |
| Nowcoder host permission | Recognize problems, show the pill, and read submission status on Nowcoder. |
| AcWing host permissions | Recognize problems, show the pill, and read submission status on AcWing. |
| `https://vjudge.net/*` | Recognize problems and show the pill on Virtual Judge, mapping the URL back to the source problem so both share one timer; submissions are not polled, AC is marked manually. |
| `https://kenkoooo.com/*` | Read AtCoder's public submission API for AC detection. |
| `https://api.github.com/*` | Read and write the user's chosen Gist or GitHub repository only when the user clicks Sync or enables scheduled sync; no access otherwise. |
| `https://clist.by/*` | Look up problem difficulty ratings only after the user enables clist difficulty and enters credentials; no new requests when disabled, after clearing credentials, or after authentication fails. |

## Remote code

No. The extension does not load or execute remotely hosted JavaScript or WebAssembly.

## Data disclosure (Chrome Web Store / Edge questionnaire)

> All of this data is processed or stored locally by default; only a manual sync or an enabled scheduled sync writes AC records, in-progress timers, settings, and clist difficulty cache entries to the user's chosen Gist or GitHub repository (public or private), and only an enabled clist difficulty feature sends a query regex derived from the canonical problem URL (including necessary equivalent URL forms) and the clist username/API Key to clist.by to look up ratings. Only when you click Export analysis data are statistics, the precomputed analysis, AC records, and cached difficulty ratings for the chosen range generated as JSON on this device for your own use; nothing is uploaded automatically. It is not uploaded to a developer server, sold, used for advertising or credit decisions, or used for anything unrelated to the single purpose.

| Category | Involved | Explanation |
| --- | --- | --- |
| Website content | Yes | Reads the URL, title, problem ID, platform, and submission status on supported problem pages to identify the problem and detect AC. Processed locally by default; when clist difficulty is enabled, a query regex derived from the canonical problem URL (including necessary equivalent URL forms; not the title) is sent to clist.by for ratings, and the problem URL, rating, status, and fetch time are cached locally. The cache is written to the chosen Gist or GitHub repository on sync, and the problem URL may be saved in the local JSON created by Export analysis data. |
| User activity | Yes | Timer state, elapsed time, and AC records; stored locally, and written to the user's chosen Gist or GitHub repository on manual or scheduled sync. When you click Export analysis data, statistics, the precomputed analysis, and AC records for the chosen range are generated as a local JSON file. |
| Personally identifiable information | Yes | OJ handle/UID and optional clist username voluntarily entered by the user; stored locally. OJ handles are sent only to the corresponding OJ when checking submissions and are included in the user's chosen Gist or GitHub repository when settings are synced; the clist username is sent to clist.by only when clist difficulty is enabled and is excluded from backups, sync, diagnostics, and analysis data export. |
| Authentication information | Yes (optional) | Optional GitHub token and clist API Key entered by the user, both stored locally. The GitHub token is sent to api.github.com only for manual or scheduled Gist or GitHub repository sync; the clist API Key is sent to clist.by only when clist difficulty is enabled (excluded from backups, sync, diagnostics, and analysis data export). OJ passwords are never read or stored. |
| Financial and payment information | No | Not read. |
| Health information | No | Not read. |
| Location | No | Not read. |
| Personal communications | No | Email, messages, and chat contents are not read. |
| Web browsing history | No (current problem page only) | Runs only on supported problem pages and does not read history from other pages. |

- Difficulty cache entries (problem URL, rating, status, fetch time) are written to the chosen Gist or GitHub repository on sync; Analysis data export is generated locally and contains statistics, the precomputed analysis, AC records, and cached difficulty ratings for the chosen range, without accounts or credentials.
- Sold to third parties: No.
- Used for unrelated purposes: No.
- Used for creditworthiness or lending: No.
- Human review of data: No (the developer cannot access local data).
- Remote code: No.

## Reviewer test notes

1. Install the extension and open https://codeforces.com/problemset/problem/1900/A .
2. An in-page pill should appear and the timer should start. Click the OJ Timer toolbar icon to see the current problem and large timer.
3. Test Pause / Resume. Clicking Reset must open a confirmation dialog; after confirming, the timer resets to zero and stays paused.
4. In Settings, the Platform accounts section accepts a Codeforces handle. AC detection requires that account to have public submissions. No test account is required for basic timing.
5. In Settings, Export Timer Data or Export Settings downloads a JSON file; Copy Timer Data or Copy Settings writes it to the clipboard and it can be pasted into the import box. Import Timer Data also accepts a dragged JSON file. Export analysis data should download or copy statistics, analysis, and records for the chosen range without accounts or credentials.
6. Everything runs locally; no server or test account is required.

## Screenshots and artwork

Upload in this order from `store/assets/en/` (English screenshots and promo art; icons and logo are shared with the Chinese folder):

1. `screenshot-1-now-1280x800.png` — current problem and automatic timer
2. `screenshot-2-stats-1280x800.png` — stats, daily rhythm, and platform breakdown
3. `screenshot-3-backup-1280x800.png` — separate timer-data and settings backups
4. `promo-small-440x280.png` — small promo tile
5. `promo-large-1400x560.png` — large promo tile (Edge, optional)
6. `logo-edge-300x300.png` — Edge extension logo
7. `icon-128-store.png` — 128px icon with 16px transparent padding

The Chinese listing uploads the matching files from `store/assets/`.
