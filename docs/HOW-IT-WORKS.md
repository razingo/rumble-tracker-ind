# How the tracker works

What Rumble Collection Tracker does in the background, and what it stores where. For using it, see the
[player guide](INSTRUCTIONS.md); for installing it, the [README](../README.md).

## Reading the game

Warcraft Rumble keeps its save in the Windows registry. The tracker only **reads** it; it never changes it. The tracker's
own few registry reads (the folders Windows keeps for you, Start with Windows) go through `reg.exe` run in UTF-8, so
names with accents or other alphabets come out as they are.

- While the game runs, the tracker reads the save every 5 seconds.
- When the game closes, it reads it a few more times over the next 30 seconds (the game may still be saving), then
  stops until the game starts again. The status at the top says *Game closed* meanwhile.
- In `RumbleTracker.exe`, the tray icon checks every 2 seconds whether the game runs. From source, a small background
  PowerShell process does the same.

Each read is compared with the previous one: changes (XP, upgrades, currencies, shop, PvP honor and Victory Points)
are added to the history. Nothing is sent anywhere.

The page asks for the tracker's state with `lean=1`, which leaves out the season's PvP log (the biggest part of it, so
the answer is about half the size). The PvP tab gets the log from its own request, `/api/pvp/season`, once for each change of the save. The
Collection tab writes to the page only the parts that changed. The page's countdowns and "5 minutes ago" texts run on one half-minute tick, which also
runs when the window is shown again.

## The window

The window shows the tracker's page with Microsoft Edge WebView2, version 111 or newer. It comes with Windows 11 and is
on most Windows 10 PCs. It shows only the tracker's own page; links to other sites open in your default browser. If
WebView2 isn't installed, is too old or can't run, a small window explains how to get it from Microsoft. The tracker
doesn't install it, open the page in your browser or stay in the tray: closing that window stops it, and once WebView2
is installed you start it again. The exe carries the WebView2 loader for x64 and for ARM64 processors. The window opens
at 1440 x 900, or as large as the screen's working area where that is smaller. The window's own WebView2 data (cache, zoom) is kept apart from your browser's, in `webview2` in the tracker's folder.
As the window only ever shows the tracker, the browser's own tools are off in it: no developer tools (F12), no saved
form entries or passwords, no browser keys, and right-click shows a menu only in text fields, for copy and paste. F5
still reloads the page.

The window opens the page at `http://127.0.0.1:<port>/` with a key made at each start in its address. The server turns
it into a cookie and the page's requests carry it; the API, every write (the buttons of the first-start page too) and the
folder browser answer nothing without it, so another program on the PC can't use the tracker as if it were the page. This also means the page in an ordinary browser tab, opened by hand while the exe
runs, shows but gets no data. (From source, with `npm start`, there is no key and a browser tab works.)

A second start asks without the key whether a tracker answers: it is told the repository, the version and two short
hashes, of the Windows user's profile folder and of the exe's path (never a name or a path). It hands over only to a
tracker of the same user, version and exe; another user's tracker is passed by, and the next free port is used.

Every address is checked before anything else reads it. One that isn't a valid address gets a 400, so a website
can't fill *Report a problem* with text of its own. A file name Windows would read as another file (with `::$DATA`,
or ending in a dot or a space) gets a 404, only plain files are served, every answer carries the same security
headers, and a request that takes too long is ended.

## The tray icon

What closing the window does is your choice in **⚙ Settings**: keep running in the tray, so notifications still
arrive, or quit. Until you choose, closing the window asks in the window (*Cancel* keeps it open), and your answer is
saved there. Left-click the icon to bring the window back (an open one comes to the front, as it does when you start
the exe again); right-click for *Open tracker*, *Open the tracker's folder* and *Quit the tracker*. *Quit the tracker*, **⏻ Quit** on the page
and Windows signing out or shutting down all stop it the same way: it finishes a read in progress, writes the day's
backup and saves everything first. While it stops, the page saves nothing more and says so, and starting the exe in
that time waits for it to end, then opens a fresh window.

## Backups

**Automatic backups** are written to `data\backups` in the tracker's folder:

- when the tracker starts, every 24 hours while it runs, and when it stops;
- one file per day (a later backup on the same day replaces it);
- only the 7 most recent days are kept (the older files are deleted).

They hold everything you entered (names, talents, army slots, armies, the army being edited, reward goals, settings)
and the history the save can't give back (G.R.I.D., PvP and progress). Restore one from **Backup → Restore an automatic backup** on the page.
*Export backup* saves the same content to a file of your choice; *Import backup…* restores such a file.

Just before any restore, what you had is written to `data\backups\rumble-tracker-backup-before-restore.json`, which
the next restore replaces. *Undo restore* restores that file (keeping what it replaces the same way, so an undo can be
undone too). The day's automatic backup can't do this: it is written again with the restored data when the tracker
stops. Two restores never run at once (the second is told to wait), and one that fails part-way puts back what you had.
While a restore runs, saves, reads of the game and notifications wait for it. A backup that would restore nothing, or
one from a newer tracker, is refused before anything is written, and the message after a restore or an undo says which
data you have now.

Every file the tracker writes is written to a temporary name, flushed to the disk and then renamed into place, so a crash
or a power cut leaves the old file or the new one, never an empty one. A backup that can't be written leaves no
temporary file behind. A save that Windows refuses for a moment (a virus scanner holding the file) is tried again,
and a change that can't be saved is undone in the tracker too, so the page never shows what is not on the disk. The
long history files are written compact, and while the game runs the progress and PvP history are written at most once
a minute. Files that older versions wrote and no longer use are deleted at start.

If a data file is damaged when the tracker starts, it is moved aside (`<name>.corrupt-<date>`) and the tracker starts
without it. A file that is whole but holds something else in places (one changed by hand) keeps all but those places,
and a copy of it as it was stays beside it under the same kind of name. Automatic backups pause until the next start,
so the damage doesn't replace a good backup: restore the last good one.

Tracker 0.7.13 took the G.R.I.D. history for damaged at each start, while it was fine, and set it aside as
`grid_history.json.corrupt-<date>`. From 0.7.14 the first start brings those G.R.I.D.s back, without the ones already
there, and renames each copy it read to `grid_history.json.brought-back-<date>`.

An entry of yours that is whole but not as the tracker keeps it (a saved army with more than six minis, or with text
where its tags belong) is put right the way it is when you save it: what can be kept of it stays. The file as it was
is kept beside it too, and *Report a problem* says how many entries were put right. A backup you restore is treated
the same, and the message after it names the parts that were put right.

When a new version of the tracker changes how it keeps your data, it first writes the data as it was to
`data\backups\rumble-tracker-backup-before-data-v<number>.json`. That file is kept for 90 days and then deleted at a start; *Import
backup…* reads it like any other backup.

## Game data updates

The tracker reads its game data from the Warcraft Rumble installed on this PC. The game's files are only read, and
nothing is downloaded.

- **The first time it starts**, there is nothing to show yet, so the window has a loading bar until the data is read
  (about a minute). If the game isn't found, the window asks for its folder, to type or to find with *Browse…*. A
  read that fails is tried again every 15 seconds; after three failures in a row the window stops trying and offers
  *Try again* and *Quit*.
- **After a game patch**, the tracker sees that the installed game is another version than the one its data was read
  from, and reads the data again in the background, at low priority. It looks at start, when the game closes and
  every half hour. The tracker stays usable on the old data meanwhile; the new data replaces it only once it is
  complete, and an open window loads it by itself. If the read fails, the old data stays and the tracker tries again
  after an hour or more (at the next check that is an hour past the failure, about an hour and a half).
- **After a tracker update** that reads something more or differently, only the parts that changed are read again,
  the same way; all of them when the tracker's own starting tables changed. A banner says *The tracker was updated*
  meanwhile.
- A read that hangs is stopped after 10 minutes, and quitting the tracker stops one in progress. Either way the
  data the tracker had stays as it was.
- New data is loaded and checked before it takes the old one's place. If the tracker was stopped in the middle of
  that swap, the next start puts back whichever of the two is whole. A read that keeps failing is noted once under
  *Report a problem*, and a read that finds few of its images fails.
- A name from the game's files becomes a file name only when it can't lead out of its folder, and a game file is
  never read past its own size, so a damaged or odd game file is skipped rather than followed.
- If the game's folder the tracker uses holds no game (the game was moved or removed), a banner says so: give the
  right folder in **⚙ Settings**. A mini whose picture is missing shows a plain shield.

## App updates

At start, when its window comes into view and once a day the tracker asks GitHub for the latest release of its
repository. The request carries nothing about you, goes through the PC's proxy when Windows has one set, and the check
can be turned off in **⚙ Settings**. A check that fails waits half an hour before the next one, and when GitHub is
busy, as long as GitHub asks. Settings says why in plain words: no connection, GitHub busy, or a network that showed
its own page (a hotel's sign-in page, say) in place of GitHub's answer.

Each release carries `SHA256SUMS.txt`, the checksums of its zip and exe, and `SHA256SUMS.txt.sig`, a signature of that
file made with the tracker's release key. The key never leaves the maintainer's PC; the tracker has its public half
built in. A download is installed only when the signature is the release key's and the zip and the exe match the
checksums, so a release someone else put up, or files changed on the way, are never installed. A release without a
valid signature is still shown as a new version, with *Open GitHub Releases* and the reason in place of *Download
now*.

When there's a newer version, a dialog offers:

- **Download now**: the tracker downloads the release with a progress bar, checks it, and has the exe replaced and
  restarted, keeping your data. *Cancel* (or Esc) stops the download. A download that fails, stops coming for a
  minute or arrives damaged says so, with *Try again*, which looks at the release once more first, and *Open GitHub
  Releases*. The exe is checked against its checksum once more just before it is copied into place, and one that
  changed on the disk meanwhile is not installed. If the new version doesn't start, the previous one is put back and
  keeps running, and says why: at once when the new one ends, after a minute at the most when it hangs. The exe being
  replaced is the one Windows says is running now, also after it was moved or renamed meanwhile, and a leftover
  `.new` file from an earlier try is removed first. After the swap the new exe's size is checked, and if it is not whole
  the old one is put back.
- **Later**: hides the dialog for a day, also across restarts, or until a newer version is out.

The dialog waits while the tracker looks at its own folder after a start, and asks about it when it has to (see
[Files and folders](#files-and-folders)), so the two don't come at once.

An exe you built yourself gets the dialog without *Download now*: it opens GitHub Releases instead, and the exe is
never replaced by a released one.

## Notifications

Notifications are checked every 30 seconds while the tracker runs (in the tray is enough); each is sent once. The
first time the tracker has read your save, what is already due is only recorded, so you don't get a burst of old
notifications. Pick them in **⚙ Settings**. Every half hour the tracker asks Windows for the PC's time zone, so quiet
hours, the times in new notifications and the day of a backup or a Progress entry follow when it changes. If a day
begins again after a flight west, backups and Progress entries count for the later day until that day has passed. If
Windows doesn't answer, the tracker keeps the zone it has.

A notification is written down as sent before Windows is asked to show it, so a sign-out in between can't show it
twice. Each toast carries a tag, its key (or a hash of it when it is longer than the 64 characters Windows takes), so a
repeat replaces the old toast instead of stacking up, and an expiry: the end of what it tells of, or a day after it was
sent, after which Windows takes it off the screen. One held back (quiet hours, the game running) that waited past the end
of what it tells of is not sent, and *Sent notifications* lists it as expired. One Windows refuses three times while it
shows others is given up and listed as such, with a line in the log.

Clicking a toast starts the exe with a link, `rumble-tracker:open?tab=calendar`, and the tab it names is the one the
window opens. The link runs `"RumbleTracker.exe" "%1"`. Its text can come from any web page, so when the exe starts with
a link, the link is the only argument read, and only a tab name from the page's own list is taken from it: no flag can
be passed in it. The running tracker keeps the tab asked for as `showTab` in its state, with a number, and the window
opens it once, if the click is less than a minute old and it is not showing that tab already. Toasts wait up to 90
seconds after a start for the launcher to set up the name and link they are sent with.

## Windows integration (RumbleTracker.exe)

When the exe is first started, and again after an update or when it is moved, it makes sure of these for your Windows account only:

| What | Why |
|---|---|
| A Start menu shortcut *Rumble Collection Tracker* | Notifications and the window's taskbar button show the tracker's name and icon, and you can start it from the Start menu |
| The `rumble-tracker:` link type (`HKEY_CURRENT_USER\Software\Classes\rumble-tracker`) | Clicking a notification starts the exe, which opens the running tracker's window on the tab the notification is about |
| *Start with Windows*, only if you tick it in **⚙ Settings** (`…\CurrentVersion\Run`, value `RumbleCollectionTracker`) | Starts the tracker in the tray when you sign in. Windows' own switch for it (`…\Explorer\StartupApproved\Run`) is read too: when it is off there, the tracker counts it as off and clears that mark when you tick the box again |

While the shortcut and the link are as they were left, a start does not run the script again. The link is read from the
registry at every start, though, since a cleaner, another copy of the tracker or a hand can change it, and the script
runs again when it is not the command for this exe.

## Files and folders

Everything the tracker keeps is in one folder named `RumbleTracker`. The first start asks where to put it, with
`%LOCALAPPDATA%` filled in, and the tracker makes the `RumbleTracker` folder in the folder you pick. **⚙ Settings →
The tracker's folder** shows where it is and opens it. To move it, pick another folder there with **Browse…** or type
one: the tracker closes, moves its files into a `RumbleTracker` folder in it, and starts again.

A move copies everything first, then notes the new folder, and only then removes the files from where they were. So
a move that fails, or is cut off by the PC going off, leaves the files whole in one place: where they were while
they are copied, and in the new folder from then on. A move that can't be done says why, and needs the room for a
second copy until the old files go. Old files that are still in use are removed at a later start.

A tracker from before there was a choice kept your data in `%APPDATA%\RumbleTracker` and the rest in
`%LOCALAPPDATA%\RumbleTracker`. Its first start after the update asks the same question and moves both into the one
folder.

If the folder you pick on the first start already holds a `RumbleTracker` folder, the tracker uses it. Its program
files, game data and window data are made fresh, and the backups in it stay. A new tracker takes over the data it
finds there. A tracker that brings data of its own keeps its own. The backups it found go into
`data\backups\pre_existing`, so none of them has the name of one of its own, and the data it found is saved there
too as one more file (`found-<date>.json`). *Backup → Import backup…* reads all of them.

A `RumbleTracker` folder that holds anything but what the tracker keeps there (its `data`, `app`, `webview2` and `window`
folders and its exe) is not used, and neither is a network folder (`\servershare`): the first start says so and asks
again. Uninstall removes the tracker's folder with all that is in it, so it must hold nothing of anyone else's.

The tracker also runs its program from that folder, so anyone who can change the folder can change the program. When
other Windows users of the PC can write to it (as in the root of a drive like `C:\` or `E:\`, or in Public), or it is
on a removable or `subst` drive, the tracker warns: at the first start right away, and otherwise once, a few seconds
after a start. *Pick another folder* moves it (the tracker restarts to do that), *Use it anyway* keeps it and is
remembered for that folder. A folder in your own user folder, such as `%LOCALAPPDATA%`, never gets the warning.

If the folder is not there when the tracker starts (its disk is not connected, or the folder was moved, renamed or
deleted), the tracker does not make a new one by itself. It asks: try again, pick a folder, or quit. In a folder you
pick it starts empty, also when you pick the same one again, or with a tracker's files if it finds them there; files
in another place are left as they are.

The question, the warning, and a message that the tracker can't start, are shown before or beside the tracker's own
window. They open on the screen the window is on (or the one the mouse is on when no window is open), have the
tracker's look, and **Browse…** in the question opens the tracker's own folder picker: the folders of your
PC as a list to click through, with Desktop, Documents, Downloads and your other own folders one click away. If
that can't be shown, Windows' own message box and folder picker are.

What each data file holds is described in [The tracker's data files](DATA-FORMAT.md).

| Where | What |
|---|---|
| `%APPDATA%\RumbleTracker\location.json` | The note of where the tracker's folder is, and of the folders you said to use anyway after the warning. It stays here wherever the folder is |
| `data` | Your data: what you entered, the history, settings, the game data read from your game install (`gamedata`, with the reading's working files in `gamedata-build`), the game's folder if you gave one (`config.json`), automatic backups (`backups`), a downloaded update (`update`, removed once installed), the log (`tracker.log`, `tracker.previous.log`, with your user name and other personal details taken out, as in a report) and, while the tracker runs, `tracker.lock` (which tracker uses this folder and its port, so a second one started on the same folder brings the first one's window up, or says how to end it when it does not answer) |
| `data\state` | The last read of each account's save (rebuilt by the next read; not in backups) |
| `%TEMP%\RumbleTracker-launcher` | The script and the two fonts of the pop-ups the tracker shows before its window can open (the folder question, a message that it can't start), checked against the exe right before each use and written again when they differ. While the tracker starts, also `starting.lock`, so that a second start does not ask or move files too; it brings the first one's question to the front and leaves an empty file, `show`, so the first one opens its window once it runs. After a new version that could not start, `restored.txt` holds the reason until the previous version has shown it. Removed by Uninstall |
| `%TEMP%\RumbleTracker-helpers` | The small helpers the window and the Windows integration compile, each named by the checksum of its source, with a `.sha256` file beside it: a helper is loaded only when it matches that, and compiled again otherwise. Removed by Uninstall |
| `app` | The program's files, unpacked from the exe once per version (`app\<version>-<id>`), and the bundled Python, unpacked once and shared by the versions that carry the same one (`app\python-<id>`), removed once no version uses it. At each start every file is checked against its checksum, and a folder with a file gone, changed or added is unpacked again. The scripts the tracker runs (the window, the integration, Uninstall) are checked again right before each run. The first unpack of a new Python takes a while on a slow PC, and then a small pop-up says so. An unpack that fails removes what it wrote, and the pop-up says whether the disk is full or a security program blocked it |
| `window` | Only in a folder an earlier version used: its window's helpers. This version does not use it, and a move of the tracker's folder removes it |
| `RumbleTracker.exe.old`, `RumbleTracker.exe.failed` | Next to the exe, after an update. `.old` is the version before, kept until the new one says it runs; `.failed` is a new version that could not start, set aside when the old one was put back. Both are removed at the next start of a version that runs. If the exe itself is missing and `.old` is there, see *Tips* in the [player guide](INSTRUCTIONS.md#tips) |
| `webview2` | The window's WebView2 data (Microsoft Edge WebView2 shows the page). The files there are WebView2's own (cache, settings); the tracker stores nothing of yours in it, and deleting the folder only resets the window |

## Uninstalling

**⚙ Settings → Uninstall the tracker…** does it all. It asks first whether to keep a backup: **Uninstall, keep a
backup** saves the same file as *Backup → Export backup* where you choose, and nothing is uninstalled if that file
isn't saved. The tracker then stops (writing its last backup, as always), and a moment later the exe, the tracker's
folder, `%APPDATA%\RumbleTracker` and `%LOCALAPPDATA%\RumbleTracker` (whichever of them are there), the Start menu
shortcut, the `rumble-tracker:` link (`HKEY_CURRENT_USER\Software\Classes\rumble-tracker`), Start with Windows and the
notification settings Windows keeps for the tracker are removed. Next to the exe, only the files from the release zip
go (the README, license and notice files only when the release's `THIRD-PARTY-NOTICES` folder is beside the exe, as
in the zip); the folder goes too if nothing else is left in it. Of the folder you picked, only the `RumbleTracker` folder in it
is removed, and of what a move of the folder left behind, only what is in a `RumbleTracker` folder or its `data`. If
another program holds a file open so it can't be removed, the closing message lists what is left (the first 10) for you to
delete, and the details are in `%TEMP%\RumbleTracker-uninstall.log`. The shortcut, the link, Start with Windows and the
notification settings are checked after their removal, and listed if they are still there.

By hand:

1. In **⚙ Settings**, untick *Start with Windows* if you ticked it.
2. Quit the tracker.
3. Delete `RumbleTracker.exe`, the tracker's folder (**⚙ Settings** shows where it is; look before you quit),
   `%APPDATA%\RumbleTracker` and `%LOCALAPPDATA%\RumbleTracker`, and if you like `%TEMP%\RumbleTracker-launcher`
   and `%TEMP%\RumbleTracker-helpers`.
4. Delete the Start menu shortcut *Rumble Collection Tracker* (in the Start menu, right-click it → *Open file
   location*) and, if you like, the registry keys `HKEY_CURRENT_USER\Software\Classes\rumble-tracker` and
   `HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\razingo.RumbleCollectionTracker`
   (Windows adds that one once the tracker has sent a notification).

## A note for people reading the code

A check for dead code was done for version 0.8.0 and found nothing that is provably unused. The few small copies it did find (the checksum helper in the launcher, the sprite name reader of the game data builders and the short wait the server uses) were merged. The thin wrappers in the page's `units.js` and `grid.js`, and the checksum helpers that exist once as CommonJS and once as a module, are left as they are on purpose, so the next review does not need to repeat the check.
