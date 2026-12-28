# Rumble Collection Tracker

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/razingo)

An unofficial collection, army and event tracker for **Warcraft Rumble on PC**. It reads your progress from the
game's saved data on your own PC (read-only) and shows it in a window of its own: your minis and their levels, talents
and upgrade costs, armies, the G.R.I.D. and what's on cooldown, events and reward trees, shop offers, PvP seasons,
your progress over time, and optional Windows notifications.

**Not affiliated with or endorsed by Blizzard Entertainment.** Game art and data © Blizzard Entertainment; see
[NOTICE.md](NOTICE.md).

## Download and run

You need a [supported Windows PC](#supported-systems) and Warcraft Rumble for PC installed, played at least once on it.
Nothing else to set up: no Node.js, no Python, no installer.

1. Open [Releases](https://github.com/razingo/rumble-tracker-ind/releases/latest) and download
   `RumbleTracker-<version>-win-x64.zip`, or build the exe yourself ([SELF-BUILD.md](SELF-BUILD.md)).
2. Extract the zip anywhere (for example to your Desktop) and double-click **RumbleTracker.exe**.
3. The first time, the tracker asks where to keep its files. It makes a folder named `RumbleTracker` in the folder
   you pick and keeps everything there; you can move it later in **⚙ Settings**.
4. The tracker opens in its own window. The first time, it reads its game data from your game install, with a
   loading bar (about a minute), then shows the tracker.

**The tracker needs no download for its game data.** Names, stats, events, shop offers and all images are read from
the Warcraft Rumble installed on your PC; the exe carries none of them and fetches none.

The tracker reads the game's save every few seconds, so the window updates on its own while you play. The
**[player guide](https://github.com/razingo/rumble-tracker-ind/blob/main/docs/INSTRUCTIONS.md)** walks through every tab.

### Supported systems

- Windows 10 or 11 (64-bit) on Intel or AMD PCs.
- Windows 11 on ARM PCs, where the tracker runs under Windows' x64 emulation (not tested on a real ARM PC).
- Not supported: Windows 10 on ARM, 32-bit Windows, Windows in S mode, Server Core and other editions without a
  desktop, and PCs where PowerShell is locked down (Constrained Language mode, AppLocker or a code integrity policy).

The tracker needs Windows PowerShell 5.1 (part of Windows) and Microsoft Edge WebView2 111 or newer.

### Its own window

The tracker is one program with its own window and tray icon. The window has a title bar in the tracker's look, with
its own buttons to minimize, maximize and close; it is resized by its edges and snaps as any window. The window shows
the tracker's page with Microsoft Edge WebView2, version 111 or newer. It comes with Windows 11 and is on most Windows
10 PCs, but not all (long-term servicing editions and managed or offline PCs may lack it or have an old one). It doesn't
use your browser, so your bookmarks, extensions and logins aren't touched; links to other sites open in your default
browser. Without a new enough WebView2 the tracker only explains how to get it: with the online installer, with the
offline Evergreen Standalone Installer from the same Microsoft page, or through the PC's administrator.

### The tray icon

The first time you close the window, the tracker asks whether to keep running in the tray or quit, and remembers your
answer (you can change it in **⚙ Settings**). In the tray it runs as an icon in the taskbar's notification area (click
**^** if it's hidden), so notifications still arrive. Click the icon to bring the window back, or right-click it for
*Open tracker*, *Open the tracker's folder* and *Quit the tracker*. **⏻ Quit** at the top of the page stops it too, and starting the exe again
while it runs just shows the window. To start it whenever you sign in to Windows, tick *Start with Windows* in
**⚙ Settings**.

### Windows blocked it?

The exe is not code-signed (that costs money every year), and it unpacks its own files and starts PowerShell for its
window, which is what some virus scanners are wary of. So Windows may stop it in one of three ways. None of them means
the file is harmful, and each has a fix.

1. **"Windows protected your PC" (SmartScreen).** Click **More info**, then **Run anyway**.
2. **The exe does not open, or Windows says it was blocked, after you extracted the zip.** Windows marks a downloaded
   zip as blocked, and everything extracted from it inherits that. Close the tracker, right-click the **zip**, choose
   **Properties**, tick **Unblock** at the bottom of the General tab, press **OK**, and extract the zip again. (For an
   exe you already extracted, do the same on **RumbleTracker.exe**.)
3. **The exe is gone, or Microsoft Defender says it removed a threat.** Defender sometimes quarantines a program like
   this one by mistake. Open **Windows Security**, then **Virus & threat protection**, then **Protection history**, pick
   the entry for RumbleTracker.exe and choose **Actions**, then **Restore**. So it is not removed again, add it to the
   allow-list: **Virus & threat protection settings**, **Manage settings**, **Exclusions**, **Add or remove
   exclusions**, **Add an exclusion**, then pick the RumbleTracker.exe file or the folder it is in.

On a PC run by a company or a school, the antivirus is set by the administrator: ask them to allow
`RumbleTracker.exe` by its SHA-256 (the release lists it) or its folder.

If Defender or another scanner flags a release by mistake, you can tell Microsoft it is a false positive at
https://www.microsoft.com/en-us/wdsi/filesubmission (choose that the file is safe and was detected incorrectly). That
helps every other player too, and you are welcome to mention it in an issue.

You can check that your download is the published one: each release lists the SHA-256
checksums of the zip and the exe. In PowerShell, check the zip before you extract it, then the exe; each line should
print the same value the release lists:

```powershell
(Get-FileHash .\RumbleTracker-0.7.14-win-x64.zip).Hash.ToLower()
(Get-FileHash .\RumbleTracker.exe).Hash.ToLower()
```

Releases are built by GitHub Actions from this repository's source; with the GitHub CLI you can confirm that too,
naming the release's tag:
`gh attestation verify RumbleTracker.exe --repo razingo/rumble-tracker-ind --source-ref refs/tags/v0.7.14 --signer-workflow razingo/rumble-tracker-ind/.github/workflows/release.yml`.

## Your data

| What | Where |
|---|---|
| Your own data: names you gave, armies, talents, G.R.I.D. and PvP history, progress, notification settings, and the game data read from your game install | `data` |
| Automatic backups (one a day, for the most recent days: [how many](docs/HOW-IT-WORKS.md#backups)) | `data\backups` |
| The tracker's log (`tracker.log`; attach it to a bug report: Report a problem has an Open the log folder button) | `data` |
| The program's files, unpacked from the exe on first start | `app` |
| The window's WebView2 data | `webview2` |

All of it is in one folder named `RumbleTracker`. The first start asks where to put it, with `%LOCALAPPDATA%` filled
in; the tracker makes the `RumbleTracker` folder there. **⚙ Settings → The tracker's folder** shows where it is, opens
it, and moves it: pick or type another folder and the tracker moves its files there and restarts. A small note of where the
folder is stays in `%APPDATA%\RumbleTracker`.

*Backup → Export backup* in the tracker saves everything to one JSON file, which *Import backup…* restores, also on
another PC.

### Updating

When the tracker starts, when its window comes into view, and once a day, it asks GitHub whether a newer version is
out, and offers it in a dialog. *Download now* fetches the release, checks it against the checksums published with it
and their signature, made with the tracker's own release key, replaces `RumbleTracker.exe` and restarts; if the new
version fails to start, the previous one is put back. A release without that signature is never installed by the
tracker: it sends you to GitHub Releases instead. An exe you built
yourself is only told about the new version, and is left as it is. You can also download the release and replace the
exe by hand. Either way your data stays where it is. The check can be turned off in **⚙ Settings**. The
[changelog](CHANGELOG.md) lists what changed.

### Uninstalling

**⚙ Settings → Uninstall the tracker…** removes the exe, the tracker's folder, the Start menu shortcut and Start with
Windows. It offers to keep a backup of your data first, in a file where you choose, for if you come back.
[How the tracker works](docs/HOW-IT-WORKS.md#uninstalling) has the details, including how to do it by hand, along with
everything the tracker does in the background and every place it stores something.

## Game data updates

After a game patch the tracker notices that the installed game is a newer version than its game data, and reads the
data again from your game install. It does that in the background, at low priority, while you keep using the tracker;
a banner says so, and the window picks the new data up when it is ready. It looks at start, when the game closes and
every half hour. Nothing is downloaded.

A mini that a patch adds is read with the rest, once the game's files name it.

## Privacy

- The tracker only **reads** the game's saved data (from the Windows registry). It never changes it, and it ignores
  the login tokens stored next to it.
- It sends nothing about you anywhere. Its only request to the internet asks GitHub for the tracker's latest version,
  when the tracker starts, when its window comes into view and once a day, and can be turned off in **⚙ Settings**; a
  new version is downloaded only when you click *Download now*. Both go through your proxy when Windows or the usual
  variables name one. *Report a problem* and the other links open in your own browser.
- The local page is only reachable from this PC, and only by the tracker's own page.

## Found a problem?

Click **Report a problem** in the tracker. It shows a short report with technical details (versions and recent
errors, with user names, account IDs and other personal details removed) and opens it as a pre-filled
[issue](https://github.com/razingo/rumble-tracker-ind/issues), which you can edit before you press Submit. This needs a
free GitHub account. You can also open an issue yourself with the *Bug report* template.

## Support

The tracker is free, with nothing to buy or unlock, and it stays that way. If you'd like to say thanks,
**☕ Buy me a coffee** at the top of the page is a voluntary way to support its development.

## Options

Start `RumbleTracker.exe` from a Command Prompt or a shortcut to use these:

- **No window at start** (just the tray icon): `RumbleTracker.exe --background` (what *Start with Windows* uses).
- **Port:** the tracker uses port 8765 (its window opens http://127.0.0.1:8765), or the next free port up to 8784 if
  another program has it. To
  use one specific port: `set RUMBLE_PORT=8800` before starting the exe (from source, `PORT` works too).
- **The game's folder**, if the tracker doesn't find the game: the field in **⚙ Settings**. (The exe does not read
  `RUMBLE_GAME_DIR`; that is for running from source, see [SELF-BUILD.md](SELF-BUILD.md).)

## License

The tracker's code is MIT-licensed ([LICENSE](LICENSE)). That license doesn't cover the game art and data, which belong
to Blizzard Entertainment ([NOTICE.md](NOTICE.md)). The exe contains the Node.js runtime, Microsoft's WebView2
libraries, two open-licensed fonts, and Python with the packages that read the game's images; their licenses are in
`THIRD-PARTY-NOTICES` in the zip.

## For developers

The tracker is plain Node.js (no npm packages; its tests use one, jsdom): a local server that reads the game's save and a page it serves on this
PC only. Run it from source with Node.js 22 or newer on Windows:

```
npm run build-gamedata
npm start
```

`build-gamedata` reads the game data and art from your game install into `gamedata/`; they aren't in this repository.
(Without it, `npm start` reads them itself on its first start, as the exe does.) [SELF-BUILD.md](SELF-BUILD.md)
describes it, and how the exe is built with the builder and its own Python inside. From source there's no window or
tray icon: `npm start` runs the server, and you open the address it prints in your browser. Your data goes to `data/`
in the project folder, or to the folder in `RUMBLE_DATA_DIR`.

`npm run fetch-webview2` downloads the window's WebView2 libraries into `desktop/webview2/` (a pinned version, checked
against its checksum and Microsoft's signature); the window's tests and `npm run build-release` need them.

`npm ci` gets the one package the tests use (jsdom, a page to draw into; nothing of it goes into the exe), once.
`npm test` then runs the tests, which need neither game data nor a save. `npm run check-style` checks the files against
`.editorconfig` (lines up to 140 characters and comments up to 120, a comment after code included, LF, no tabs or trailing spaces, and the PowerShell scripts in plain ASCII). `npm run check` runs both, and CI runs that.

Environment variables for development and testing:

| Variable | What it does |
|---|---|
| `RUMBLE_DATA_DIR` | The data folder, instead of `data/` (from source only: the exe does not read it) |
| `RUMBLE_PORT` | One fixed port, a whole number from 1 to 65535 (anything else is ignored, from source too; the exe does not read `PORT`); `RUMBLE_FIRST_PORT` moves the range of 20 ports the exe tries instead |
| `RUMBLE_GAME_DIR` | The game's folder, when Windows has no install entry for it |
| `RUMBLE_PYTHON` | The Python the image steps use, instead of the private one or one found on this PC |
| `RUMBLE_ISSUES_REPO` | The repository *Report a problem* opens issues in, as `owner/name` (from source only) |
| `RUMBLE_GAMEDATA`, `RUMBLE_BUNDLES`, `RUMBLE_WORK` | Set by `build-gamedata` for its step scripts (where the data is made, the game's bundles, working files); set them to run one step by hand |
| `RUMBLE_RELEASE_OUT` | Where `npm run build-release` writes, instead of `dist/release` |
| `GIT` | The Git the tools run, when it isn't in Git for Windows' usual place |

| Folder | What |
|---|---|
| `server/` | The local server. `main.mjs` puts the parts together and runs the timers; when the save is read, when a backup is written and how the tracker stops are the rules in `lifecycle.mjs`. `host.mjs` connects it to the exe's launcher when there is one. Also the shared state (`context.mjs`), game tables (`tables.mjs`), the user's files (`userdata.mjs`, `store.mjs`; their version and the steps from older ones in `migrations.mjs`; see [docs/DATA-FORMAT.md](docs/DATA-FORMAT.md)), the page's state (`state.mjs`, with an account as the page and the notifications both show it in `account-view.mjs`), the tracker's own settings and what changing them sets off (`settings.mjs`), backups (`backup.mjs`), request filtering (`guard.mjs`), what the player's entries may hold (`rules.mjs`), the problem report's details (`report.mjs`, with the facts about the PC in `report-facts.mjs`), the licence texts Settings shows (`licences.mjs`), moving the tracker's folder (`storage.mjs`, with the rules the launcher has for it), the folders of this PC for the page's folder picker (`folders.mjs`), the PC's time zone while the tracker runs (`zone.mjs`) and downloads with a size limit (`download.mjs`) |
| `server/platform/` | What the server asks of the system it runs on, listed in `index.mjs`. `windows/` does it on Windows: reading the save from the registry (`prefs.mjs`), whether the game runs (`watch.mjs`), the notification itself (`toast.mjs`), Start with Windows (`autostart.mjs`), the user's own folders such as Documents and Downloads (`places.mjs`), the proxy setting (`proxy.mjs`), the time zone (`zone.mjs`) and the Windows programs it runs (`system.mjs`). `none.mjs` stands in on a system there is no code for yet |
| `server/scan/` | Reading the save on a timer (`scanner.mjs`: each part of the save read whole, and one that keeps failing reported) and the history kept from it (`history.mjs`) |
| `server/http/` | The HTTP server and static files (`server.mjs`), the API routes (`routes.mjs`) the handlers that change the user's data (`handlers.mjs`) and the armory file (`armory.mjs`). `basics.mjs` has what the server answers at every stage, also while the game data is first read: only the tracker's own page may ask, the look and the fonts, and "show your window" |
| `server/update/` | New versions: `tracker-update.mjs` holds an update from finding it to installing it (the checks, *Later*, *Download now* and a failed download), and `appupdate.mjs` asks GitHub for the latest release and downloads and checks it, `signature.mjs` checks the signature on its checksums against the release key and `proxy.mjs` finds the proxy to go through |
| `server/game/` | The save: decoding it (`model.mjs`, with `web/scripts/lib/protobuf.js`), PvP match results (`pvp.mjs`) and the game's folder when it is given by hand (`folder.mjs`) |
| `server/notifications/` | What's due (`notify.mjs`) and sending it (`runner.mjs`, which also names the account notifications are for when it isn't on this PC, for Settings) |
| `server/gamedata.mjs` | Reading the game data from the game install: the first time behind a loading page (`first-start.mjs`), after a game patch in the background |
| `web/` | The page. `scripts/start.js` starts it, `app.js` binds and draws it and switches tabs, `data.js` asks the tracker for its state and saves what the player changed, `core.js` holds what the modules share, `units.js` the selected account's minis as the tabs ask of them (names, levels, talents, army slots), `chart.js` what the charts share, `redraw.js` keeps the player's place (focus, scroll, open sections) when a part of the page is drawn again, and each tab, dialog and menu has its own module, as have the folder picker (`folder-picker.js`), the trait filter of the Collection and the Army tab's pools (`trait-picker.js`), the small pieces the tabs share (`page-parts.js`, and `shop-table.js` for the shop data the G.R.I.D. and the Calendar both read), the army being edited and its way to the tracker (`army-draft.js`) and the page's part of closing the window (`closing.js`); the Army tab also has `army-code.js` (army codes, made and read in `lib/army-code.js`), `army-pools.js`, `army-drop.js` (dragging) and `army-parts.js` (what it shares with the Armory: the name, description and tag fields, an army's totals, saving and deleting one). `scripts/lib/` has the code the server and build tools use too: shared names and units, formatting, IDs, the protobuf reader and writer, schedules, PvP seasons (and what the PvP tab shows of the season the save names, and each past one), input limits, the reward-tree planner, how a reward is written (`reward-text.js`), a change in the save in words (`change-text.js`), when a reward goal is over and which rewards it is for (`reward-goal.js`) and the text of a problem report, shortened to fit a link (`issue-report.js`). It also has what the tracker works out apart from drawing it, each as functions of the save, the game's tables and the time: the rules about an account's game that the page and the notifications both ask (`game-rules.js`: whose tickets a balance is, a mini ready to upgrade, the free gift, the daily reset, currency names, a unit's talents and the upgrade curve), and what the Calendar, the G.R.I.D., Progress and the planner show (`calendar.js`, `shop.js`, `planning.js`, which also has what all minis Legendary still needs for Progress and the Collection), where a mini goes on an army's board, the board's moves and an army's totals (`army.js`), what each of a leader's army slots may hold and the level a mini plays at in one (`army-slots.js`, which the server keeps slots by too), filtering minis (`mini-filter.js`, for the Collection and the Army tab's pools), the Collection's order and count (`collection-order.js`), the page's scrolling while a card is dragged (`edge-scroll.js`), and what a mini's side panel says of a unit: its level's parts and the note over its talents (`mini-panel.js`). `styles/style.css` is the page's look, with the colors, fonts and sizes it shares with the pop-ups coming from `desktop/look.cjs` (the server writes them as `/styles/look.css`); `styles/art.css` adds the textures and frames from the game files |
| `gamedata/` | Game data and art (© Blizzard, see NOTICE), served as `/static/…`. Not in the repository; read from the game install |
| `desktop/` | The exe's launcher (`launcher.cjs`, with its parts in `launcher/`, which the build joins into one file), the window and tray icon (`window.ps1`, with the WebView2 libraries in `webview2/`), the pop-ups shown before the window can open (`popup.ps1`, with the page's two fonts as `LilitaOne-Regular.ttf` for titles and `Nunito-SemiBold.ttf` for text), Windows integration (`integration.ps1`), the compiling of the C# helpers these scripts share (`helpers.ps1`), Uninstall in Settings (`uninstall.ps1`) and the script that draws the icon (`make-icon.ps1`, into `web/favicon.ico`). Four files here are the one place for what several parts share: `look.cjs` has the colors, fonts and text sizes of the page, the pop-ups and the window, `picker.cjs` has what a folder picker lists, allows and says, for the page's picker and the launcher's own, `talk.cjs` has the words the window program says to its page about closing and to the launcher, and `launcher/player-files.cjs` has the table of the player's data files and how a backup of them is built, for the launcher and the server. `launcher/folder-risk.cjs` decides when the tracker's folder is one others could change |
| `tools/gamedata/` | The game-data builder: `build.mjs` describes each step once (`STEPS`: what it waits for, reads, makes and is run by) and runs them, with the table builders (their risky steps, like the talents' order and how a reward is named, in `transforms.mjs`), which leader an army board belongs to (`board-match.mjs`, for `army_boards.mjs`), the image extractors and `seed/`, the tracker's own few tables |
| `tools/` | What the exe carries (`fetch-python.mjs`, `fetch-webview2.ps1`), building the release (`build-release.mjs`, Node.js 25.5+, with `join-launcher.mjs`, which makes one file of the launcher and its parts, `pack-app.mjs`, which packs the app's files for the exe, and `release-parts.mjs`, with what goes into the exe and the zip, the exe's version details and the zip writer), the release notes from this changelog (`release-notes.mjs`) and the release page's text (`release-page.mjs`), signing a release (`sign-release.mjs`) and the checks: style (`check-style.mjs`), that two reads of the game data give the same files (`check-gamedata.mjs`) and pinned software with a newer version out (`check-pins.mjs`, which reads the pins with `pins.mjs`). `git.mjs` finds Git for the ones that need it |
| `test/` | Node's built-in test runner. `helpers.mjs` builds save values and a tracker in a temporary folder, and has `until` (wait for a condition), `freePort`, `fakePage`, `mockFetch`, `click`, `quietTimers`, `fakeGame`, `bundle` (a game bundle), `own` (a path in the repository, whatever folder the test runs from), `ACC` (the test account), `testContext` and `scratchDir`; `fake-launcher.mjs` and `fake-reg.mjs` stand in for the exe's launcher and for `reg.exe`; `tracker-server.mjs` starts a tracker's server for the HTTP tests (`http*.test.mjs`, one server per file); the tests of the page's scripts (`redraw.test.mjs` and the tab tests) draw into a jsdom page; the tests of the window, tray and Windows integration (`desktop-window.test.mjs` and `desktop.test.mjs`, which start its scripts with `desktop-scripts.mjs`) run on Windows only |
| `.github/workflows/` | `test.yml` runs the tests and the style check (`npm run check`) on pushes to `main` and on pull requests, once per change (a newer push cancels the older run), compiles the Python scripts, and builds the exe on both as a dry run; `pins.yml` runs `check-pins` once a month; `release.yml` builds a release when a `v<version>` tag is pushed, once the tests of that commit passed, attests it in a job of its own that runs nothing from the repository, and checks the Node.js, Python and Python packages it builds with against pinned SHA-256s |
| `docs/` | The player guide with its screenshots, how the tracker works in the background, and what each data file holds |

**Security.** The server listens on 127.0.0.1 only and answers only the tracker's own page: requests for another host
name, from another website, or API writes that aren't JSON are refused. An address that isn't plain is refused, only
plain files in the tracker's own folders are served, and every answer carries headers that keep other sites from
framing or sniffing it. In the exe the window is opened with a key made
at each start, which becomes a cookie, and the API answers only requests that carry it, so another program on the PC
can't use it (the launcher's own two calls, a look at the port, which says only the version, and "show your window", are
the only ones without it;
from source with `npm start` there is no key). The page runs under a strict content security
policy (only its own scripts, no inline script, network requests only to the local server), so keep page code free of
inline event handlers.

Bug reports and pull requests are welcome: [issues](https://github.com/razingo/rumble-tracker-ind/issues).
