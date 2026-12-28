# Changelog

What changed in each release of Rumble Collection Tracker. The release workflow copies a version's section into its
GitHub release notes.

## 0.8.1

- **For players:** Lists and cards load smaller portraits, so the pages need less memory. When your PC's time zone
  changes, for example on a trip, quiet hours and the times in new notifications follow within half an hour, without a
  restart.
- Portraits: lists, cards and army slots show portraits of 128 pixels. The leader's slot in the Army tab and the side
  panel of a mini keep the large ones. The small ones are made from your game's files in the background after the
  update. Until they are ready, or if the game isn't installed, the large ones are shown as before.
- Time zone: the tracker asks Windows for the PC's time zone every half hour. Before, it kept the one it started with.
- Icons: the icons of currencies, faction pairs, Leader and Wildcard are smaller files without empty margins, so a few
  of them look slightly larger.
- Backup menu: every automatic backup is listed with the date and time it was saved, today's too.
- PvP: the tab no longer stays empty when an account's last match was in a season older than the game data has.
- Armory: on an army's card, screen readers now read the names of the minis and talents from their pictures.
- Tests: the tests of the window, tray and Windows integration are split into two files that run side by side.

## 0.8.0

- **For players:** Clicking a notification now opens the tab it is about, and a notification that is no longer true goes
  away by itself. The Calendar counts down on its own, shows the day most events start and end, and says when the game's
  events were last read. Pages are lighter and faster, errors say what to do next, and the licences, the problem report
  and the release page are clearer.
- Notifications: a click opens the tab the notification is about, also when the window was closed or the tracker was not
  running. A repeat of a notification replaces the old one, and one about an event that ends is taken off the screen at
  its end. A notification held back past the end of its event is not sent, and *Sent notifications* lists it as
  expired. One Windows refuses three times is given up and listed so. The hours-before box and the quiet hours say what
  is wrong with what you typed and keep the old value. Times in notifications and on the page follow your PC's own 12 or 24-hour
  setting.
- Calendar and planners: the Calendar counts down every half minute without flicker, and an ended event leaves *Running
  now* at once. Overlapping events in the timeline get a lane each, a gold column marks Wednesday 18:00 UTC in your own
  time, *Coming up* says *+N more in the next 60 days*, and a line says when the game's events were last read. A
  reward goal says how many tickets it needs, says when the price changed or the reward is gone, and a free reward has
  no goal to set. An event that this version of the tracker can't run is left out, with one line in the problem
  report, instead of stopping the tab. The G.R.I.D. says how many grids its cooldown list is based on, and says when the
  game is closed and the grid is the last saved one. The Collection summary says how many ready upgrades you can pay for.
- Charts and filters: wide totals are no longer cut off, a flat stretch of honor shows one label, a gap in the history
  looks like a gap, and hovering a dot tells its day and value. The Collection grid has a name search, drops a
  trait you picked that the game data no longer has, and says what *Owned + not owned* does. A currency, change or rank
  the tracker does not know yet shows as new instead of breaking the page. The side panel goes back to the right mini
  on Esc, also after the page refreshed.
- Settings and Armory: an account name used by another account is refused, Settings opens showing the value that is
  saved, and a folder typed into a field survives the box being closed and opened. Moving the tracker's files to the
  folder they are in says so. Armory files get a name with the account and the day, a file from a newer tracker or a
  file too big for the Armory is refused with a reason, and an import says how many armies had no leader. The army code
  box says when it is empty, cut off or holds two codes. The Calendar's day, reward picks and account, the Armory's
  search and tags, and the scroll place of each tab are kept when you come back.
- Looks and wording: a popup never covers the tabs, text and bars follow high contrast, reduced motion and printing,
  charts stay readable at about 1100 pixels, and keyboard users get the flags, the Calendar bars and the drawer. Slots,
  tiles and empty lists say what they are and what to do. The tray item is named *Open the tracker's folder*, the
  Rewards button says *Hide* while its rewards are open, the update and WebView2 messages say what to do next, and
  *The tracker isn't responding* became *The tracker has stopped*. A damaged file, a first start that fails and Cancel
  on the first-run folder question each say what happened and what to do.
- Speed: the page asks for a state without the PvP log (about half the size), writes the Collection only where
  something changed, paints the cards with less work, loads pictures only when they come into view, and runs its
  countdowns on one half-minute tick.
- Reports and licences: *Report a problem* has a summary line, the kind of folder the exe is in, the WebView2 version,
  and the errors newest first with whether each is still happening; a report that is too long for the link is
  shortened and says so. **Open the log folder** opens the folder with `tracker.log`, which now notes the errors and the
  starts. Settings has an About card with *Licences*, which shows the licences of the tracker and what it carries, kept
  inside the exe and next to it after an update. The release page lists the steps, what stays when you update and what
  to do when Windows blocks the exe. The guide has a *Windows blocked it?* section, and the README the same steps.
- Tests and CI: the checks now run once for a pull request, an exe build is tried on every pull request and on main,
  the release waits for the tests of the exact commit, the style check also covers modules and long trailing comments,
  and a flaky launcher test is fixed. `npm run check` runs the tests and the style check together. Fixtures and test
  helpers are shared, and the code has a few duplicate helpers less.

## 0.7.18

- Folders: typing a folder in Settings does nothing until you press Enter or *Move* / *Use*, so leaving the field never
  moves your files by accident. A folder that is too deep for the tracker's files (129 characters at most) or in OneDrive
  is said so at once, in the page's picker and the first-start picker. The game's folder must hold `WarcraftRumble.exe`
  and `Data`. After a move, the window says if the tracker did not restart or did not come back.
- Names with accents or other alphabets in the Windows folders list are read correctly.
- Start with Windows that Windows' own Startup settings turned off shows as off, with a button to its page.
- An exe run from a temporary folder or from inside a zip says so, and does not set up the shortcut, the link or Start
  with Windows, which would break when the folder is cleaned.
- Updates and uninstalls act on the exe that is running now, also after it was moved. A cut-off update leaves no stale
  `.new` file, and a new exe that is not whole is put back. Uninstall ends with a message of what was removed or what is
  left. A running game of another Windows user no longer counts.
- Sign-out gives the tracker 15 seconds to save, with a reason Windows shows. Windows 10 before 2004 gets the dark title bar.
- An exe that cannot keep its compiled helpers says so, and the window opens a little slower.

## 0.7.17

- The window opens on every screen and folder: on a small or scaled screen it is never larger than the screen, and it
  opens where the mouse is. A tracker folder with brackets in its name no longer stops the window.
- ARM PCs (Windows 11): the window loads the ARM64 WebView2 loader. Not tried on a real ARM PC. The README now lists
  the supported systems.
- A WebView2 older than 111 gets a window saying how to update it, also with the offline installer, and an old
  browser gets a banner on every tab.
- Locked-down PCs (PowerShell in Constrained Language mode or not starting) are told so in Notepad instead of nothing
  happening. A message that Windows can't show also opens in Notepad.
- Starting while another version, or a copy from another folder, is running says so, and another Windows user's tracker
  is no longer taken for yours.
- Notifications that Windows refuses are tried once an hour after three failures. Errors in the window, the game
  watcher and the Windows integration are logged as one readable line.

## 0.7.16

- The page recovers: a request the tracker does not answer in time gives up after 15 seconds and says so, and the page
  keeps asking. The game data is tried three times at start. A part of a tab that can't be drawn says so, and is tried
  again at the next refresh.
- When the window loses its tracker (it was stopped, or another tracker took its place), a banner says so and how to
  get it back, and the page stops asking a tracker that refuses it.
- The Army tab never loses work: an army that can't be saved says so, tries again, and offers *Try again*; one not
  saved when the window closed is offered back at the next start. Save keeps the minis placed while it was on its way,
  and a drag is no longer cut short by a game read.
- Two windows share one Army: saving over an army changed in another window asks first (*Save over it*, *Save as a
  copy* or *Cancel*), a card in the Armory changes only the field you edited, and a restore drops the army being
  edited in every window. *New*, *Edit*, a pick in *Saved armies* and *Import code* ask before they replace an army
  with unsaved changes.
- The folder picker and a past PvP season show the answer to the last click, and an open past season follows a
  restore.
- Game data: the page loads the new tables whenever the tracker does, and after three failures says to press F5. The
  tables all come from one game version. Game data with no version is read again, and a failed read is said even when
  the data is not old.

## 0.7.15

- Starting: when the tracker's port is taken in the moment it starts (by another program, or a second start at the same
  time), it shows the tracker that now runs or moves to the next free port, instead of quietly ending. Closing the
  window during the first read follows your setting, and a part of the start that fails is noted in *Report a problem*
  while the rest keeps running.
- Stopping: once the tracker begins to stop, changes from the page are refused with a plain message instead of being
  lost, its timers stop, and a round of notifications or a game-data read is finished before the last backup.
  Starting the exe while the tracker is still closing waits for it to end, then opens a fresh window.
- Quit: *Quit* on the page says so when the tracker did not stop, and points to the tray menu. With *Ask me*, a *Quit*
  that can't be saved keeps the window open and says why, and a close pressed before the page has loaded waits for it.
- The window: one minimized while maximized comes back maximized, and is brought to the front without a flicker where
  Windows allows it. A request to show the window while its program restarts is kept. *Open data folder* says when the
  folder is gone.
- Report a problem: the page sends at most 30 errors an hour, and *Clear errors* starts the count again. After *Take a
  screenshot* the dialog always comes back once you have selected an area, and stays out of the picture.
- An error nothing caught is noted in *Report a problem*, and the tracker keeps running. A server failure while it runs
  stops it the normal way, with its backup.

## 0.7.14

- Signed updates: each release's checksums are signed with the tracker's own release key, which is never on GitHub,
  and the tracker installs a new version only when that signature is right. A release without it is shown with
  *Open GitHub Releases* instead.
- The update dialog: *Cancel* or Esc stops a download, and *Try again* looks at the release once more before it
  downloads again. *Later* hides the dialog for a day, also after a restart, or until a newer version is out. If the
  new version can't start, the one you had is back at once, and says why. The check goes through your proxy, waits
  half an hour after a failure, and says when GitHub is busy, you are offline or a network sign-in page is in the way.
- G.R.I.D. history: 0.7.13 took every G.R.I.D. it had logged for a wrong one and set the whole history aside at each
  start. That is fixed, and the G.R.I.D.s that were set aside are brought back from the copies in the data folder.
- A warning for folders others can change: when the tracker's folder is one other Windows users of this PC can change,
  or on a network, subst or removable drive, the tracker says so and offers *Pick another folder* or *Use it anyway*.
  The answer is kept for that folder.
- Pop-ups open on the screen the tracker's window is on, one at a time, and the "please wait" one shows only when the
  wait is long enough to see it. The update dialog waits for the folder warning.
- The program's files: the launcher checks each script against the exe right before it runs it, every unpacked file is
  checked, and a folder with a file too many is unpacked again. Python is unpacked once and shared by the versions.
  The compiled window helpers are kept in your own temporary folder and checked before use.
- The window: developer tools, autofill, password saving and the browser's own keys are off, the right-click menu is
  there only in text fields, and F5 still reloads.
- The local server: an address that isn't plain is refused before anything reads it, names Windows reads as another
  file are not served, only plain files are, every answer carries security headers, and slow requests time out.
- The problem report and `tracker.log` leave out your Windows user name in every form a path can have.
- Game data: a name from the game becomes a file name only when it can't lead out of its folder, and the game's files
  are never read past their size.
- Releases you can check: the exe, the zip and the checksums are attested by the release workflow, and the verify
  command in the README names the tag and the workflow. The build uses the Node.js version pinned in `.node-version`,
  the same commit builds the same exe and zip, and a build that stops halfway leaves the last one as it was.
- Uninstall removes only what a moved folder left behind, and says what it could not remove.

## 0.7.13

- Safer saves: a save that Windows refuses for a moment (a virus scanner holding the file) is tried again, and a change
  that can't be saved is undone in memory too, so the page never shows what is not on the disk. The close-window and
  new-version settings are written in one go, and a setting of the wrong kind is refused. Data from a newer tracker is
  used as it is and never cleaned or written over, and settings a newer tracker added are kept.
- Safer restores: a backup that would restore nothing, or one from a newer tracker, is refused before the undo copy is
  written. A backup that is gone, damaged or locked says which. Saves, reads and notifications wait while a restore
  runs. History entries that are not as the tracker writes them are left out, at load and on restore. A restore and
  its undo say which data you have now, with arrows that turn green and clockwise for a restore and amber and back for
  its undo.
- Backups: a missing daily backup is written within the hour, and automatic backups pause only while a damaged file
  was moved aside. The long history files are written compact, and old leftover files are deleted at start.
- One tracker per data folder: the running tracker keeps `tracker.lock` in its data folder. A second tracker on the same
  folder brings the first one's window up, or says how to end it when it does not answer. A port that is slow to
  answer is asked again for 10 seconds before it is taken for another program's.
- Game data: a read the tracker stopped in the middle of is put right at the next start, and new data is loaded and
  checked before it takes the old one's place. The first start stops after three failed reads and offers Try again
  and Quit, and its error page no longer flickers. A read that keeps failing is noted once, as one line. A banner says
  when the game's folder holds no game. A missing picture shows a plain shield. A read that finds few of its images
  fails, a script that runs too long is stopped, and a read that was cut short is done again.
- The save reader: a part of the save that holds something but gives no mini is a failed read, and the last snapshot
  stays. Registry values are read strictly, numbers stop at 10 bytes, negative numbers read as negative, and unknown
  groups are skipped. A save the tracker reads nothing of says the tracker may need an update. While the game runs,
  progress and PvP history are written at most once a minute, and a read is applied whole or not at all.
- Recent changes: minis and currencies that go away, and XP, rarity and talents that go down, are said so. A currency
  that comes back is not counted as earned.
- Armies: a mini is in an army only once, and talents are kept only for the minis in it. Importing into full saved
  armies adds nothing and says how many did not fit, and an account that already has more than 50 keeps them. An
  army that differs only in its talents counts as one already saved.
- Reward goals: a goal has at most 50 rewards, is over once its event is gone from the game data, and can't be set
  before the events are read.
- Names: hidden characters (zero-width and text direction marks) are left out, a name is cut between whole characters,
  and a name of only spaces is refused.
- Settings has a section for accounts the game no longer has on this PC, where what the tracker keeps for one can be
  removed. A backup is written first.
- Numbers: on Progress, days the tracker did not run on are a faint band with what came in over them, and the best day
  and the average leave them out. Minis owned counts only minis of the game data, minis you don't own follow the Sort,
  the talent price groups its digits ("5,000 Coins"), daily tickets left count only the resets still to come, and a
  number that is not a real number shows as a dash.
- PvP: the match search gives up when a change is too big instead of hanging, an unknown season counts as an old one,
  and a modifier set ends with its season. The first match of a season is worked out as before.
- Fixed: unknown accounts are refused with a clear code, every refusal has a code, an unknown API address answers in
  JSON, a notification that stays due is not told of again, and the Calendar no longer stops when the events table is
  missing.

## 0.7.12

- Fixed: the port setting did not work in 0.7.11. `RUMBLE_PORT` was read wrongly and ignored, so the exe always used
  the first free port from 8765. It is a whole number from 1 to 65535 again, and anything else is ignored. The code
  that reads it now has its own tests. The exe also drops `RUMBLE_DATA_DIR` and `RUMBLE_ISSUES_REPO` from its
  environment, as only a run from source uses them.
- Fixed: quitting, updating and signing out wait for a restore that is running, so a restore can no longer be cut
  short. A notification you turned off while it was held back is not sent. An event ID must be letters, digits, dashes
  and underscores (up to 80), the army answer returns what was stored, a settings change that fails puts Start with
  Windows back as it was, and the problem list keeps at most 10 entries from any one source.
- Safer: the unpacked program files are checked against their checksums at each start (the bundled Python by size
  only), and a file changed on the disk since is unpacked again. The helper DLLs the window and the integration
  compile are removed at each start, so only what that start compiled is loaded. An update that unzips to more than
  200 MB is refused. The first-start page now has the same security headers as the rest. The integration script runs
  from its file, not from a command line, and the uninstall takes a junction out as a link instead of deleting what it
  points to, then says in a log in the temporary folder what it could not remove.
- Faster to open: the server listens before the first read of the saves, so a window that opens early gets the page
  at once, and a port that is taken now says so plainly. The Start menu shortcut and the link type are written only
  when the exe or its version is new, not at every start. The request path is cleaned once at the front.
- Keyboard and screen readers: the drawer gives the focus back to the card that opened it, even after the page was
  redrawn. A dialog is named by its heading and a dangerous one opens on Cancel. The update pop-up waits while another
  dialog is open and its bar is a real progress bar. Cards are made of text, the bars are left to the sentence under
  them, the army strip says its slots in one sentence, and each chart carries its numbers in a sentence. The Army tab
  says a mini's details open with Shift+F10. A tab that no longer exists falls back to Collection.
- Fixed: two quick tier or boost clicks on the Army tab are both saved, one after the other. The Restore confirmation
  is marked as the dangerous button it is.
- Looks: one focus ring and one hover rule for the whole page, and the two hard-coded button colours are tokens.
  "Isn't in the tracker's game data yet" is worded the same everywhere.
- Build and release: the release waits only for the push run of the tests for the tagged commit. Downloads have
  timeouts, the jobs stop after 30 minutes, a missing file in the WebView2 package is named, and Dependabot also
  watches the npm packages. SELF-BUILD.md says which Node.js is for building and which for the tests.
- Tests: the routes for page errors, clearing the problem list and the test notification are tested. A real start of the
  server, the message for a taken port, a junction in the uninstall, a changed file in the unpacked app and an oversized
  unzip are tested. Three tests that read the clock use a set day, two backup tests start with none, and the chart and
  Start with Windows tests sit with their parts.
- Docs: the README lists `RUMBLE_GAMEDATA`, `RUMBLE_BUNDLES` and `RUMBLE_WORK` and all six test helpers, and the guide
  describes the checks at each start.

## 0.7.11

- Safer: the window's key now covers the first-start page and the folder browser too. Every write, and the browse
  page, answers only requests that carry it. What stays open is the launcher's look at the port, which now says only the
  version and where to report problems, and its "show your window" call.
- Safer: the Python package the exe carries as source is no longer built with pip's own tools. Its file from PyPI is
  checked against the SHA-256 listed in `tools/python-source.txt` and the package folder is copied. A cached helper DLL
  that no longer loads is deleted and compiled again in memory, and the tracker's link type is registered as just the
  exe, with nothing from the link passed on.
- Fixed: a new version is written next to the exe as `RumbleTracker.exe.new`, flushed, and then renamed in, so a power
  cut or a full disk can't leave half an exe. A failed unpack removes what it wrote and sweeps the old attempts, and its
  pop-up says whether the disk is full or a security program blocked the files.
- Fixed: two restores can't run at once (the second is told to wait) and one that fails part-way puts back what you
  had. Notifications share one running check instead of starting a second one over it. Backups keep the newest seven
  days by name, so a clock that jumps ahead can't delete good ones, and the one just written is never removed. A goal
  can be set only for an event the game data has, and the note about moving the tracker's folder is flushed to the disk
  before the restart.
- Setting the port: the exe reads `RUMBLE_PORT` only, as a whole number from 1 to 65535. From source `PORT` works too.
  The switches only the tests use are dropped from the exe's environment.
- Keyboard and screen readers: the Backup menu is a plain list of buttons that opens and closes, not a menu that
  promises arrow keys. A past PvP season opens with a real button, a focused card gets the gold ring, a reward in the
  tree is named, and the messages under the buttons are announced. A talent that is not ticked as owned says so in its
  tip, the Rewards button's tip says Hide while its rewards are open (its name stays Rewards), the army search says it
  searches by name, and the account list says "1 mini".
- Looks: one rule gives every tab the same column, one class hides text for screen readers, the six rules that forced
  the talent icon with `!important` are gone, disabled fields look disabled, the pickers in the filter bar open over
  the cards under them, and the three near-identical border colours are one.
- Tests: dragging on the Army tab, the command Start with Windows registers and the chart's parts are tested, two
  waits for a set time wait for a turn of the event loop instead, and the check for long dashes reads the files git
  tracks. The Backup line of the guide says the 7 most recent days are kept.
- Cleaned up: comments that were out of date (the port range, the launcher's log, the unpack pop-up) are corrected and
  a test ties the launcher's repository name to the page's.

## 0.7.10

- Safer: in the exe the window is opened with a key made at each start, which becomes a cookie, and the tracker's API
  answers only requests that carry it, so another program on the PC can no longer use it as if it were the page. The
  window's address is now `http://127.0.0.1:<port>/`, and the view settings kept per address start over once. A page
  opened by hand in a browser while the exe runs shows but gets no data.
- Safer: the release's signing is a job of its own that runs nothing from the repository, and the Node.js it builds with
  and the Python packages the exe carries are checked against pinned SHA-256s. A new folder made on a network path is
  refused, and Uninstall removes the README, license and notice files next to the exe only where the release's notices
  folder is there with them.
- Fixed: an update is written from the same bytes that were checked, and an unpacked program folder with a file gone or
  cut short is unpacked again at the next start. A backup that fails to write leaves no temporary file, two backups at
  the same moment no longer share one, and files are flushed to the disk before they are swapped in, so a power cut
  can't leave an empty one. A notification with a control character or a half emoji is cleaned instead of being
  refused and tried again for ever.
- Fixed: the status line says so when the tracker does not answer at the first load, instead of staying on
  "Connecting". The update banner and the guide say the retry comes in about an hour and a half, and a failed update no
  longer says it can download and install it now. A goal that can't be saved says so.
- Keyboard and clarity: Esc closes the Backup menu and gives the focus back to its button, and a click outside it closes
  it. Esc on the "Backup restored" message no longer undoes the restore; OK comes first. A leader's slots are named
  "Leader slot" or by their type for screen readers, Save for a mini that is not named yet stays off until a mini is
  picked, and buttons do not light up on hover when they are off. The Report a problem button says what its red dot
  means, and the Upgrade ready tip says what it needs.
- Tests: a fixed army code written out byte by byte checks both ways, the restore tests read the files back, the check
  that a settings restore does one update check waits for a second one to show, and the launcher's first port is tested
  against the page's.
- Cleaned up: an account's `lastChange` time, saved but never read, is no longer written. Comments that described a
  removed install ID, a backup on uninstall and a way of naming a PvP entry that does not exist are corrected, and the
  notification settings use the one account ID rule.

## 0.7.9

- Fixed: one damaged notification waiting in the log no longer stops all the others from being sent.
- Safer: the first start no longer uses a `RumbleTracker` folder that holds files of someone else's (Uninstall removes
  that folder with everything in it), and the uninstall script works out a path in full before it decides what to
  remove. A network folder is refused for the tracker's files and for the game. The downloaded update is checked
  against its checksum again right before it is installed, and every post to the tracker must come from its own page.
- Clearer: reading the save says so when Windows refuses it instead of showing an empty tracker, a reply from GitHub
  with no release says so in plain words, and the game-data builder names the files it could not read and stops when
  most of them fail.
- Page: the tier buttons and the lock in a leader's army slots are named for screen readers, the status line is only
  rewritten when it changes, a mini the tracker does not know yet has the same name in an army code message as
  elsewhere, and the two owned-skin marks in a reward tree are worded alike.
- Tests: the check that no tab imports another tab could not fail and now can, a test says all the workflows use the
  pinned Node.js, and the account id and date helper that several tests wrote for themselves are shared.
- Cleaned up: the window program no longer sends a "ready" line nobody read, two comments that described how things
  used to be are corrected, and two exports that only a test used are private.

## 0.7.8

- Fixed: a notification that Windows did not show is no longer counted as sent. It is tried again at the next check and
  told of once in Report a problem. A save the tracker can't read now says so in plain words.
- Keyboard and screen readers: the mini's side panel takes the focus when it opens, keeps Tab inside it and gives the
  focus back to the mini when it closes. The tabs and their pages are marked as such, a problem with the save is read
  out when it appears, and the icons on buttons are skipped by screen readers.
- Looks: the menu, the talent pop-up and the trait picker are drawn from one recipe, hovering over a talent option now
  shows, and hover tints, shadows and layers come from named values.
- Words: "UPG" reads "Upgrade ready", the Collection's list of minis to name is "Not in game data yet", and a PvP change
  with no matching wins and losses is flagged "No reason found". A request the tracker could not answer says where to
  look. The guide follows.
- Faster: only the tab you are looking at is drawn when the tracker's data changes. A tab you open is drawn then.
- Groundwork: the first-start page, the armory file and the Army tab's shared parts and dragging each have a file of their
  own, the four copies of the code that loads a game table are one, and a test fails if a tab imports another tab.
- Tests: every test uses one fake network and one page setup, waits for what it needs instead of a fixed time, and the
  Windows toast, the monthly check of pinned software, the page's tabs and the side panel's focus are tested.

## 0.7.7

- Fixed: switching accounts on the Calendar no longer carries an open reward tree and its picks over. A goal can only
  be set on the account you are looking at.
- Fixed: a file the tracker can't read (locked by another program) is no longer reported as "no such file", and a game
  data builder that fails to load is written to the problem list instead of passing silently.
- Fields that had no name now have one for screen readers and a tooltip: the Armory and Army pool searches, the trait
  search, the level slider, the warning hours and the quiet hours.
- Looks: a button that can't be used yet looks that way everywhere (Copy report included), tier buttons, PvP tiles and
  plan rows answer the mouse, and corner sizes and font sizes follow a short list.
- Words: no long dashes anywhere (date ranges read "Nov 2 to Dec 6"), the Collection's "New minis" filter is "Not in
  game data yet", and the update check is described the same way in the app and in the guides. The guide now covers the
  card flags, the Army right-click, Clear filters and the top bar in its real order.
- Groundwork: the unused "merge two installs" code and the two files it wrote (device.json and changes.json) are gone;
  an existing pair can be deleted. The server asks the launcher one question about a new tracker folder instead of
  using eight of its helpers, and the tabs share a small file of page parts instead of importing each other.
- Tests for the page's file server, the Collection summary and Needs list, the Army pools, the trait picker and the
  dialogs, a test that every field has a name, and one that fails on a long dash.

## 0.7.6

- Fixed: a mini the tracker's game data doesn't have yet can no longer break the Army or the G.R.I.D. tab. It shows
  under Needs your input and is named by what the game calls it.
- Fixed: the update was not offered when the release had no checksum file, and a failed download said little. The
  update now installs either way, and every failure says what happened in plain words: no connection, a download that
  stopped, a full disk, a damaged file.
- Fixed: a held notification is checked again before it goes out, and one that is no longer true is dropped.
- No more raw errors: whatever goes wrong inside the tracker, a folder move included, is said plainly, with the detail
  kept in the problem list. No HTTP numbers are shown.
- Leaders you don't own are greyed out like the other minis you don't own.
- Dialogs wear the same steel frame as the panels, the dangerous ones are red, and their buttons sit at the right with
  the main one last.
- The first-start page wears the app's frame, its links look like buttons, and its progress bar moves without
  reloading the page.
- Words: the first question says "Use this folder" and "Quit", combined notification titles read as sentences, and
  the message for taken ports and for a PvP win rate with no matches is clearer.
- Groundwork: tests for the G.R.I.D., rotation and event notifications, for a talent tick that can't be saved, and
  for the first-start page; page tests close their page when they finish.

## 0.7.5

- Fixed: a notification held for quiet hours (or while you play) went out as it was worded when it was found, so in
  the morning you could get "Some Event ends in 2 hours" hours after it ended. A held notification now goes out only
  while it's still true, and "ends in …" counts the time left when it's sent.
- Fixed: with a past PvP season open, picking a modifier in its Win rate also filtered this season's, and was kept as
  this season's filter. Each season now has its own.
- Without an internet connection, Settings and the update pop-up no longer say "fetch failed", and a folder move that
  fails no longer shows Windows' own error text: both say what happened and what to do.
- Minis you don't own, with Show: Owned + not owned, are the same cards as yours, greyed out, and their details say
  Not owned with nothing to tick.
- Army: the leader's portrait fills its slot, the minis that miss a slot's bonus are one short list, "Pick a leader
  first" shows once, and the Leaders list's filters sit on two rows.
- Smaller things: a new account's PvP tab says once that it fills in as you play, Progress writes "<1" for an income
  under 1 a day, the Backup menu shows where you point, the account's name in the header stays quiet until you use
  it, and more buttons have tooltips.
- Groundwork: a test that waits for something now fails when it never happens, and the Army's Save and Save as copy,
  the PvP match list and the game file IDs have tests.

## 0.7.4

- The Army board is smaller, with its hints and help in a column beside it, so the board and the lists of minis fit
  on the screen together more often.
- While you drag a mini, the page scrolls when you near the top or bottom edge of the window, so a mini low in the
  lists can be dragged up onto the board.

## 0.7.3

- Fixed: a talent ticked in a mini's side panel could untick itself on screen, and ticking a second one then lost the
  first. Since 0.6.33 a talent save didn't tell the page that something changed. Every save now does, from one place,
  and a test checks each one.
- Fixed: a "New minis" filter left pressed after that mini got its name (or on another account) hid every mini with no
  pressed button in sight. A choice without a button now filters nothing, and a damaged stored filter no longer stops
  the Collection from drawing.
- Collection cards: Wildcard and Boost are small icons, so a leader's three flags fit; filter chips with nothing behind
  them are dimmed.
- Empty screens say what's empty: Progress writes "No coins earned in these 7 days" instead of a flat 0-to-1 chart and
  marks no row "slowest" without a date, an idle ticket balance shows "-", and empty army slots say to pick a leader.
- A fourth polish round: the update banner lines up with the panels, empty description and tag boxes on Armory cards
  stay quiet until used, a reward tree's prices line up and its challenges sit close to their steps, the Backup menu
  shows each backup's time, Settings' scrollbars are thin, and moving with the keyboard shows one gold ring.
- Clearer words: errors from reading game data, the exe's update, the folder picker and Import backup say what to do,
  with the detail in the log. After Undo restore the message reads "Restore undone" and offers Redo restore. More
  buttons have tooltips, and the guide names the Rewards button.
- Groundwork: tests for uninstalling (never without the backup it promised), the Armory's saves, the update pop-up and
  the Collection's order; the server tests split by topic; rules written once instead of several times.

## 0.7.2

- New: a restore can be undone. Just before a restore the tracker keeps what you had, so the message after it offers
  Undo restore, and Backup → Undo the last restore does the same later, even after the tracker was closed.
- The side panel's army slots fit: the leader's slot has its own row, slot types show their full name, the tier
  buttons sit on one line, and the Boost is a small ⚡ beside the type, so every slot is as tall as the others.
- Fixed: with more talents ticked than the game says were bought, the side panel said to tick more. It says to
  untick now, and a tick can be taken off even when the game says none were bought.
- Fixed: a slot type that couldn't be saved stayed picked in the side panel. It goes back to the saved one.
- A third polish round: the army's hints and help sit in one box, Rewards on an event card looks like a button, the
  reward path's buttons stay on its title line, Grids seen is larger and in two columns, the pools' sort sits by the
  search, "(optional)" in Report a problem stays beside its question, and a cleared Armory name comes back.
- Clearer words: the goal notification names its event, start-up and update errors say what to do next, the status
  bar no longer shows save-reading jargon, and more buttons have tooltips. The guide describes reward goals as they
  work since 0.7.1.
- Groundwork: a leader's army board in the game data is matched by a tested rule that can't give one leader
  another's slots, and new page tests cover the Calendar's goals, the G.R.I.D.'s history and the side panel.

## 0.7.1

- Fixed: a reward goal vanished from view once its reward tree was closed, and picking other rewards replaced it
  without a word. A tree with a goal now opens on the goal's rewards, its header names the goal with a Remove button,
  and the button for other rewards reads "Replace goal".
- Fixed: "daily offers reset at … your time" was an hour off while daylight saving is on. It is worked out from
  today's date now.
- Fixed: after a game patch, a mini the game data doesn't have yet showed as an XP boost in the G.R.I.D.'s history
  and wasn't counted in the cooldowns. It shows as "?" with its name, and counts.
- A second polish round: the leader's card has a bigger portrait, G.R.I.D. prices line up and its cooldown panel
  fills the board's height, section headers share one style, Closest to next step shows only the list with something
  in it, dungeon titles line up, description boxes are one line until you type, Settings' checkboxes are gold, and
  chart numbers sit beside their line.
- Clearer words: the Armory import, the not-owned notes and error messages say what happened and what to do, and
  more buttons have tooltips.
- Groundwork: the tests no longer depend on timing, and the guide's pictures are retaken.

## 0.7.0

- A polish round. The PvP tab's cards have the same frame as every other card, Recent changes shows whole rows,
  Progress charts are readable (and a flat line shows one number), numbers in tables line up, Calendar dates break
  only at the dash, PvP's coming modifiers sit in columns, a past season's whole row opens it, and "How events repeat"
  reads in two columns.
- The words on screen are said one way throughout: a mini the game data lacks "isn't in the tracker's game data yet",
  Pick rather than Choose, Ready to upgrade, Legendary, estimated, 3-2, times as your time with UTC after, and
  "Pick 1 of N" for a choice reward on every tab. MAX, BOOST, the card flags, tier buttons, slot heads, costs, the rank
  bar and the window's own buttons have tooltips; the middle one says Restore down when the window is maximized.
- Fixed: Settings said notifications not wanted while playing are skipped. They wait and arrive once the game closes,
  and the note now says so. "Talents to tick" is now "Talents to check", as it also counts too many ticks.
- Fixed: after restoring a backup from another PC, notifications could be for an account this PC doesn't have, and
  nothing was sent while Settings showed all accounts. Settings now shows that account as not on this PC.
- Fixed: clicking Browse… twice while the disks were still being listed asked twice whether to move the tracker's
  files, and a restore could be undone by a save of the army being edited that was still waiting.
- Groundwork: the tests are tidied (each rule tested once, files named for what they test, no fixed waits), and the
  guide's pictures are retaken.

## 0.6.38

- Rewards read the same on every tab. The Star tome is "Modest Star Point Tome" on the PvP tab and in reward trees
  alike, choices lose their trailing "!", and amounts are written one way: "Coins ×500", "×500" under a picture, and
  none for a single item. The game data is read again once after the update.
- Fixed: Recent changes named ticket changes after whichever event used the slot now, so tickets earned in one event
  later read as "Event tickets" or as the next event's. Each change now keeps the name it had.
- A mini the game data doesn't know yet is called "New mini" and the start of its ID everywhere, notifications
  included. Progress charts write their dates as "Nov 19" like the other charts, and a few counts get their thousands
  commas.
- Groundwork inside the tracker: stale code left by the recent changes is removed, and the docs are brought up to date,
  with the G.R.I.D. and PvP pictures in the guide retaken.

## 0.6.37

- New: **Past seasons** on the PvP tab lists every earlier season the tracker saw, with your wins and losses, rank at
  the end and Victory Points. Open one to see its honor, matches and win rate. The tracker now keeps each season's
  PvP readings instead of only the latest season's worth.
- Fixed: until your first match of a new season, the PvP tab showed last season's record without saying so, and asked
  you to mark an unexplained change "listed below" without listing it. The record and matches now carry their
  season's name, and the change can be marked.
- Fixed: the G.R.I.D. showed a leader's level without its Leader slot bonus, lower than on its Collection card.
- Fixed: a talent tick that couldn't be saved stayed ticked in the side panel. It now goes back.
- Fixed: an event the game runs outside its usual dates showed no tickets on its Calendar card.
- Fixed: after its window program had stopped three times, however far apart, the tracker gave up on it and was left
  without its tray icon. Only stops in quick succession make it give up now.

## 0.6.36

- Fixed: after a week or more with the PC off, Progress said no Arc Energy was earned and showed "no income yet". The
  pace now counts the time away too, from the game's lifetime totals. A pace that isn't known yet says so.
- The Collection's "to all legendary" tile now takes off what you already have, as Progress's "Still needed" does.
- Fixed: after a game patch that changes how the shop or PvP is saved, the G.R.I.D., running events and PvP stopped
  updating without a word. Now a part of the save that can't be read three scans in a row shows under Report a
  problem, and a part is taken whole or not at all.
- Copy code names the minis it had to leave out (ones your game data doesn't know yet) instead of quietly making a
  shorter army. Import code keeps the minis it knows and says how many it couldn't read.
- Fixed: importing an Armory file counted minis left out of armies it skipped as already there or over the limit.
- Groundwork inside the tracker: the player's data files are one table the launcher and the tracker both read, and a
  backup made on uninstall is built the same way as any other. Nothing on disk changes.

## 0.6.35

- Fixed: after a download of an update failed, a newer version found while the tracker kept running showed the old
  error and sent you to GitHub. It can now be downloaded with *Download now*.
- Fixed: the account list counted one mini fewer than the Collection (the one every player owns). An account named
  something starting with "Account …" now shows its name in the name box.
- Fixed: a reward goal never ended, so a monthly event such as the Darkmoon Faire showed last month's goal as set and
  could notify about it again. A goal now lasts for the run of the event it was set in. "Goal set" shows only for the
  rewards you picked, not for others that cost the same (goals set before this version match by cost until they end).
- A problem report too long for a link now leaves out the oldest errors whole, instead of leaving parts of them behind.
- Groundwork inside the tracker: the update, an account as the page and notifications show it, and the tracker's
  settings are each one part with tests. A change of several settings is kept whole or not at all.

## 0.6.34

- The Collection now also flags a mini with more talents ticked than it owns (as after restoring an older backup),
  not only one with too few.
- Groundwork inside the tracker: a mini's level in an army slot, a unit's talents, the upgrade curve and the risky
  steps of reading the game data (like the talents' order) are each worked out in one place, with tests. After the
  update the tracker reads two of the game's tables (rules and minis) again once; nothing else looks different.

## 0.6.33

- Fixed: a leader whose army slots held a tier past the game's last (as a restored backup could) showed no slots in its
  side panel. Such a tier now reads as the last one.
- On the Army tab, a mini clicked in the lists goes onto the board once a leader is picked, as dragging one already
  did; before that, "Pick a leader first" says why nothing happens.
- Groundwork inside the tracker: a leader's army slots, filtering minis, the moves on the army board and the limit of
  50 saved armies are each decided in one place, with tests. Nothing else looks different.

## 0.6.32

- Fixed: two steps of reading the game data that draw some of the same pictures (event rewards and PvP rewards, for
  one) no longer run at the same time, so one can't write a picture while the other writes it too.
- Groundwork inside the tracker: whether the game runs, the PvP tab's season rules, the release build and the order
  in which the tracker starts (with going back to the previous version after an update that fails to start) each
  became a part with tests. Nothing looks different.

## 0.6.31

- A notification of a kind you don't want while playing now waits and comes once Warcraft Rumble has closed. Before,
  one that came due during a game was never sent.
- Importing an Armory file keeps a mini the tracker's game data doesn't list yet (the file may be from a PC with a
  newer game patch), as restoring a backup does. Saving an army keeps such a mini too. If an import has to leave a
  name out, it says how many.
- Starting the tracker a second time while it reads the game data for the first time brings its window forward.
- Closing the window no longer asks the tracker for all its settings first, so "Ask me" can't be skipped on a busy
  PC.
- Groundwork inside the tracker: when the save is read, backups, stopping, the army being edited, closing the window
  and the loading pages' server each became a part with tests. Nothing looks different.

## 0.6.30

- Fixed: when two events share a ticket balance and both run, the notifications "Enough tickets for a reward goal"
  and "An event ends soon" count the tickets only for the event that has them, as the Calendar does. Before, the
  earlier event could be told of with the later one's tickets.
- A mini the tracker doesn't know yet (one a patch added) is now told of when it is ready to upgrade, named as the
  page names it.
- Groundwork inside the tracker: the rules the page and the notifications share are in one place, what the Calendar,
  the G.R.I.D., Progress and the planner show is worked out apart from drawing it, and each step of reading the game
  data is described once. All of it has tests now. Nothing looks different.

## 0.6.29

- Fixed: a folder with letters outside English in its name (ł, ä and the like), picked at the first start, is now
  used as it is named. Before, the tracker could read the name back wrong.
- The folder picker of the first start now works like the one in Settings: a number in a name counts as a number
  ("games 2" comes before "games 10"), and it says why a folder can't be opened or made.
- Groundwork inside the tracker: its colors, fonts and text sizes, and the rules of its folder pickers, are each
  written in one place that the page, the pop-ups and the window all use. Nothing looks different.

## 0.6.28

- Groundwork inside the tracker: finding its folder at a start (the first question of where the files go, a folder
  that is not there, a move asked for in Settings and what it leaves behind) is now one part with tests, and so are
  the tracker's own pop-ups. Nothing you see changes.

## 0.6.27

- Groundwork inside the tracker: every tab now saves a change and brings the page up to date the same way, in one
  place, with tests. Two small things follow from it: after a PvP result that could not be saved the page no longer
  reads everything again, and setting a reward goal on the Calendar reads the tracker's state like any other change.

## 0.6.26

- Fixed: an army that holds a mini your game data does not know yet (from a backup made after a later game patch)
  lost that mini when you saved it again. It now stays, and the Army tab and the Armory show its slot with a question
  mark and say so.

## 0.6.25

- Fixed: a backup, or a data file changed by hand, that held a saved army without its minis, or with something else
  where its tags or talents belong, was taken as it was, and the Armory and Army tabs stopped drawing. Such entries
  are now put right when a backup is restored and when the tracker starts, the same way as when you save: what can
  be kept of an army stays. A file that had to be put right is kept as it was beside it, and *Report a problem* says
  so. A mini your game data does not know yet is kept.

## 0.6.24

- Groundwork inside the tracker: the launcher's log (which file a start writes to, keeping the previous log, and
  leaving your Windows user name out of its lines) is a part of its own, with tests. Nothing changes on screen.

## 0.6.23

- Groundwork inside the tracker: how the launcher keeps the window and tray icon's program running, and hears what
  it reports, is a part of its own, with tests. Nothing changes on screen.

## 0.6.22

- Groundwork inside the tracker: how the launcher keeps to one tracker at a time (finding a running tracker or a
  free port, handing over to the one that runs, and holding a second start back while a first one is still under
  way) is a part of its own, with tests. Nothing changes on screen.

## 0.6.21

- Groundwork inside the tracker: what the launcher does with the program's own files (unpacking them at a version's
  first start, replacing the exe on an update, and putting the previous version back when a new one can't start) is
  a part of its own, with tests. Nothing changes on screen.

## 0.6.20

- New: the first start's question of where the tracker keeps its files has the tracker's own folder picker behind
  **Browse…**, in place of Windows': the folders as a list to click through, with Desktop, Documents, Downloads and
  your other own folders one click away, and a way to make a new folder.
- Every pop-up now has the same look as the page: the ones shown before the window opens, the page shown while the
  game data is read or the game is not found, and the tray icon's menu use its colors, buttons and fonts.
- Fixed: the page shown after quitting the tracker, and while its files are moved or it is removed, had its backdrop
  in pieces, repeated down the window.

## 0.6.19

- New: a folder picker in the tracker's own look. **Browse…** beside *Warcraft Rumble's folder* and *The tracker's
  folder* in Settings lists the folders of your PC to click through, with Desktop, Documents, Downloads and your other
  own folders one click away, and can make a new folder. A path no longer has to be typed or pasted. The page that
  asks for the game's folder when the game is not found has it too.

## 0.6.18

- Fixed: moving the tracker's folder in Settings could stop with *The files were not moved* (ENOENT) when the
  window was still closing and writing one of its own files. The tracker now moves the files all the same.
- Groundwork inside the tracker: what the launcher does with the tracker's folder is a part of its own, and the
  tracker itself uses the same rules for a folder you pick. Nothing else changes on screen.

## 0.6.17

- Groundwork inside the tracker: one place now keeps your spot when a tab is drawn again (the keyboard focus,
  how far a list is scrolled, which sections are open), instead of each tab doing it by itself. Nothing changes on
  screen.

## 0.6.16

- Fixed: starting a new version could stop with *Could not unpack the tracker's files* (EPERM) when a virus scanner
  was still looking at the files just unpacked. The tracker now waits for it.

## 0.6.15

- Groundwork inside the tracker: each PvP result in the history can be read as one complete record (season, honor,
  Victory Points, wins and losses, and how sure the tracker is of them). Nothing changes on screen.

## 0.6.14

- Groundwork inside the tracker: everything it asks of Windows (reading the save, whether the game runs,
  notifications, Start with Windows, opening a folder) now goes through one place. Nothing changes on screen.

## 0.6.13

- Groundwork inside the tracker: it now tells apart the data that is about you and your game accounts from the
  data that belongs to this PC (window and notification settings, the army being edited). Nothing changes on screen.

## 0.6.12

- Groundwork inside the tracker: it now notes which of your entries changed and when (names, talents, army slots,
  saved armies, reward goals), and the Army and Armory tabs save one army at a time instead of the whole list.
  Nothing changes on screen.

## 0.6.11

- Groundwork inside the tracker: saved armies, PvP results and G.R.I.D.s in the history get IDs that stay unique across
  PCs. Your data is brought up to date at the first start, and a backup of it as it was is kept in `data\backups`.

## 0.6.10

- Groundwork inside the tracker: your data files now carry a version number, so a later version can change how it
  keeps your data safely. If it ever does, the data as it was is kept as a backup file first.
- New for contributors: `docs/DATA-FORMAT.md` describes the data files.

## 0.6.9

- Groundwork inside the tracker: everything that changes your data now goes through one place. Nothing changes on
  screen.

## 0.6.8

- Collection: a leader's card lights up under the mouse like the other cards.

## 0.6.7

- Collection: a card reached with the keyboard keeps its focus ring while the mouse is over it.

## 0.6.6

- Small cleanup inside the page; nothing changes on screen.

## 0.6.5

- Small cleanup inside the page; nothing changes on screen.

## 0.6.4

- Small cleanup inside the page; nothing changes on screen.

## 0.6.3

- The Settings button's tip also names the tracker's folder.
- Armory → Import armory…: the message for a file that is not an Armory reads the same wherever it comes from.

## 0.6.2

- Backup → Import backup…: a file that holds no backup at all now says so, instead of doing nothing.

## 0.6.1

- Calendar: live changes keep showing after the timeline slider was used; they used to wait for a click somewhere
  else.
- After this update the tracker reads a small part of its game data again once, in the background (the page's own
  art and the card frames); it takes a few seconds.

## 0.6.0

- The additional data and its part of Settings are gone, and the download is about 10 MB smaller. What was already
  extracted stays on the disk until you uninstall the tracker or delete the `rdmodule` folder in its data folder.

## 0.5.2

- Live changes keep showing after you pick from a list, such as the Army tab's sort; only the first one showed, and
  the rest waited for a click somewhere else.
- "Which mini is this?": what you chose stays chosen when the page refreshes before you press Save, in the
  Collection tab and in the mini's side panel.

## 0.5.1

- Switching accounts or restoring a backup while the page refreshes no longer shows an error for a moment, or goes
  back to the account shown before.
- Esc closes a window that is open over a mini's side panel first, then the panel. On the Army tab, Esc closes the
  side panel and leaves an open talent list for the next Esc.
- Live changes show right after you pick from a list, such as the Army tab's sort; they used to wait for a click
  somewhere else.
- The additional data shows as out of date after this update: two of its steps changed. Its content stays the same.

## 0.5.0

- Switching to another account shows it at once; it used to show only after a click somewhere else.
- Settings and Report a problem: Enter in a field no longer closes the window. In Settings it saves the field, and
  you see whether that worked, such as when a folder you typed is not the game's.
- Collection: with a mini's side panel and the traits list both open, Esc closes the side panel first.

## 0.4.13

- Army: the keyboard keeps its place on a slot when its mini is removed, as before 0.4.12.
- Settings: the keyboard keeps its place on a setting after it is changed.
- Esc in the traits list puts the keyboard back on the Traits button.

## 0.4.12

- The keyboard also keeps its place on the Army tab's filters above the lists of leaders and minis, and in the
  Armory: on its tag filters, a card's buttons and its tag box.
- Restoring a backup says so when a part of it could only be restored in part, and names that part.
- PvP: a Win, Loss or Undo that could not be saved can be clicked again right away.

## 0.4.11

- A file of yours with a few unusable entries in a list (saved armies, G.R.I.D. history, PvP history, progress), as
  after a change by hand, keeps the rest of that list: only those entries are left out. In 0.4.10 the whole list for
  that account went. The file as it was is kept beside it as `<name>.corrupt-<date>`.
- Calendar: the countdowns keep counting after the timeline slider was used; they used to stand still until you
  clicked somewhere else.
- The keyboard keeps its place when a tab refreshes or a button is pressed: on the Collection's filters, planner and
  cards, in a mini's side panel, on the G.R.I.D. tab and on the PvP tab.
- Collection: the Recent changes list stays where you scrolled it.

## 0.4.10

- Army: the lists of leaders and minis stay where you scrolled them when you add or remove a mini, and the keyboard
  keeps its place on the card or slot.
- A file of yours that holds something unusable for one account, as after a backup changed by hand, no longer stops
  that account's page from showing. That part is left out and noted under Report a problem; the other accounts stay.

## 0.4.9

- G.R.I.D.: the "Can be offered" list no longer closes by itself after a few seconds.
- Calendar: the keyboard keeps its place in a reward tree when the tab refreshes, and after a reward is picked or a
  goal is set.
- With more than one account, the game's version is the newest any of them names. An account not played since a
  game patch could keep the "game was updated" note from showing.
- A change in the save shows on the page at once, also when it could not be written to the disk just then.
- After a tracker update, a reward picture that events and PvP share could go missing until the next game patch.
- Report a problem: a report no longer mentions a screenshot taken for an earlier one.
- Uninstalling and the tracker's start check every folder that the note of where its files are lists, not only the
  first.
- From source in a browser: a tab's name typed into the address after # opens that tab.

## 0.4.8

- Restoring a backup says which parts it left out, and says so plainly when nothing in the backup could be restored
  (it used to read "Restored .").
- The tracker checks the note of where its folder is before it uses it. A note that was changed by hand can no
  longer have files removed outside the tracker's own folders, and one that names no usable folder has the tracker
  ask where its files go, as at a first start.
- An account's data that could not be saved, as on a full disk, is saved at the next read of the save.
- Moving the tracker's folder in Settings no longer fails with an odd message when that note is damaged.
- Calendar: a rotation that does not last whole weeks is given in days. None is like that today.

## 0.4.7

- Fixed: a data folder that could not be written to, as on a full disk, could stop the tracker from starting. The
  tracker now starts, says that it could not save the history, and saves it once it can.
- Restoring a backup that was edited by hand leaves out a part that holds something else than the tracker keeps in
  it, instead of taking it as it is.
- The rdmodule's data shows as out of date when the tracker's game data names the minis differently, not only after
  a game patch or a tracker update.
- The error log names what went wrong when an account can't be updated or the history can't be saved.
- An event that starts at midnight UTC would have been shown at 18:00. No event does today.
- A newer version of one of the Python packages the exe carries (archspec 0.2.8).
- After this update the tracker reads its game data again once, in the background; it takes a minute or two. The
  rdmodule's data shows as out of date once.

## 0.4.6

- Collection: the flag on a card that can be upgraded reads UPG and has the same width on every card.
- Fixed: a data file that holds something else than the tracker keeps in it, as after a hand edit or disk damage,
  could stop the tracker from starting. Such a file is now moved aside like a damaged one, and the tracker starts
  without it.
- An account whose data can't be updated no longer stops the other accounts from being read.
- A shop offer that the game gives no amount no longer stops the shop's game data from being read.
- After this update the tracker reads the tables of its game data again once, in the background; it takes under a
  minute, and the pictures stay as they are. The rdmodule's data shows as out of date once.

## 0.4.5

- Fixed: a game patch that set a PvP match's Victory Points to zero would have frozen the tracker. Such a change now
  shows as unexplained on the PvP tab.
- The tracker does a little less work at each start: a helper for its Start menu shortcut is prepared once per
  version, no longer every time.
- The rdmodule: a Neutral leader's faction shows its icon on the menu.
- Building from source installs the same version of Pillow as the released exe carries.
- After this update the tracker reads the tables of its game data again once, in the background; it takes under a
  minute, and the pictures stay as they are. The rdmodule's data shows as out of date once.

## 0.4.4

- Fixed: a damaged `config.json` (the file that holds the game's folder when you gave one by hand) stopped the
  tracker from starting. It now counts as "no folder given", and the tracker looks for the game.
- The window opens and reloads faster: pictures and scripts it already has are no longer sent again.
- A tracker's folder with `[` or `]` in its name no longer slows down every start.
- The side panel no longer says "Not saved" when you close it right after a change that was saved.
- Deleting an army in the Armory, sending a test notification and clearing the errors in Report a problem now
  say so when the tracker does not answer.
- A check for a newer game that can't read the game's version file, as while the game is being patched, no longer
  shows as an error in Report a problem.
- A first move of an old install's files that fails also removes the empty folders it made for the place you
  picked.
- The rdmodule's data: a picture step that fails says so at once, not after 30 minutes, and a picture that can't
  be saved is reported. A damaged extraction counts as not extracted.
- The rdmodule: one error no longer freezes it.

## 0.4.3

- Moving the tracker's folder is safer. Everything is copied first, and the old files are removed only once the
  copy is whole, so a move that fails or is cut off leaves your files complete in one place. A move that can't be
  done says why. Old files that are still in use are removed at a later start.
- If the folder you pick on the first start already holds a RumbleTracker folder, the tracker uses it. A tracker
  that brings data of its own keeps its own; the backups and data it found there are kept in
  `data\backups\pre_existing`, where Backup → Import backup reads them.
- If the tracker's folder is not there at the start (its disk is not connected, or it was moved or renamed), the
  tracker asks what to do and no longer starts empty: try again, pick a folder, or quit.
- Starting the tracker a second time while it is still starting no longer asks or moves anything twice. The first
  one's question comes to the front, and its window opens once it runs.
- If a new version can't start, the previous one is started again and says why.
- Messages shown before the window opens: a long one scrolls, Copy copies its text, and a message with several
  choices has a button for each.
- Settings: the tracker's folder can't be moved while the game data is being read.
- Uninstall also removes old files that a move had left to remove later.
- Reading the game data again: the army boards are always made from the minis just read.
- The window's title bar no longer takes a little more memory each time it is redrawn.

## 0.4.2

- Uninstall asks whether to keep a backup. "Uninstall, keep a backup" saves your names, armies, goals, history
  and settings to a file where you choose, and Backup → Import backup in a new tracker brings them back. If the
  file isn't saved, nothing is uninstalled.
- Uninstall also removes what earlier versions left in `%APPDATA%` and `%LOCALAPPDATA%`, wherever the tracker's
  folder is now.
- Uninstall no longer shows a PowerShell window while it removes the files.

## 0.4.1

- Fixed: after updating to 0.4.0 the tracker did not open. It was waiting for an answer to the question of where
  to keep its files, in a window that could not be seen. If you have 0.4.0, the tracker can't update itself:
  download this version and put its `RumbleTracker.exe` in place of yours. Nothing was moved, so your data is as
  it was.
- The window has a title bar of its own, in the tracker's look, with its own buttons to minimize, maximize and
  close. Resizing by the edges and snapping work as before.
- The pop-ups the tracker shows before its window opens (where to keep the files, moving them, a message that it
  can't start) have the tracker's look too.

## 0.4.0

- You choose where the tracker keeps its files. Everything is now in one folder named RumbleTracker: your data,
  what is read from the game and the program's own files. The first start asks where to put it, and the tracker
  makes its RumbleTracker folder in the folder you pick.
- After this update the tracker asks that question once, then moves the files it has from `%APPDATA%` and
  `%LOCALAPPDATA%` into the one folder.
- Settings: "The tracker's folder" shows where the files are and moves them. Type another folder, and the tracker
  closes, moves its files there and starts again.
- Settings: a button beside each folder opens it in Explorer.
- Uninstall removes only the tracker's own RumbleTracker folder, never what else is in the folder you picked.
- Pop-ups: the title and the close button stay on top while the rest scrolls, and every pop-up has the look of
  Settings.
- The tracker no longer shares its data with the earlier tracker that had a browser window, and no longer asks
  that one to quit.

## 0.3.8

- Settings: each section is in a box of its own under a gold title, so they are easier to tell apart. Uninstall
  stands out in orange.

## 0.3.7

- After an update the tracker reads again only the parts of its game data that the update changed, and the parts
  that depend on them only when they came out different. Most updates now take a few seconds instead of a minute.
- The same goes for the rdmodule's data: an update that changes one part no longer draws everything again.
- A read of the game data that was cut off, such as by the PC turning off, is noticed and done again in full.
- After this update the tracker reads its game data again once, in the background; it takes about a minute. The
  rdmodule's data shows as out of date once.

## 0.3.6

- The rdmodule: back on the menu after a run, the leader's card shows the talent picked now, not the last run's.
- The rdmodule: with Arthas, poison and fire eating at an enemy no longer count as hits for Soulshatter.
- The rdmodule: a dragon tower's fire no longer shows the witch doctor's curse on the mini it hits.

## 0.3.5

- The rdmodule: with Arthas's Necrotic Plague, Soulshatter works on poisoned enemies only, no longer on burning ones.
- The rdmodule: an enemy stops showing as poisoned once the poison has worn off.
- After this update the tracker reads its game data again once, in the background; it takes about a minute.

## 0.3.4

- The rdmodule: enemies that are poisoned are tinted green and show the poison effect; burning ones stay orange. The
  Fire Elemental sets enemies on fire instead of poisoning them.
- In a narrow browser window the page keeps its layout and scrolls sideways, instead of rearranging some tabs.
- The rdmodule's data shows as out of date once after this update.

## 0.3.3

- Army: a Cenarion leader's army has a green board of its own.
- Army: an army with a leader you don't own, from an imported code or armory, keeps its board: the slots have their
  types and minis can be added.
- Calendar: Anniversary, Cenarion Festival, the PC launch and Winds of Change have their own colors.
- Calendar: shop offer titles no longer keep part of their name in capitals.
- Collection: a not-owned mini of two factions shows both.
- Fixed: on the Army tab, a faction filter chosen earlier could hide every mini once its button was gone.
- After this update the tracker reads most of its game data again once, in the background; it takes about a minute.

## 0.3.2

- Calendar: shop offers for cores and the Modest Star Tome show their pictures.
- Army: the lists show a faction filter only for factions that have a mini in them.
- Fixed: on a PC where Warcraft Rumble was never played, no notification was ever sent.
- Fixed: a faction filter chosen earlier could stay on, without its button, while the game data was read again.
- After this update the tracker reads the shop's part of its game data again once, in the background.

## 0.3.1

- Calendar: shop offers for cores, the Modest Star Tome and Arc Energy show their names instead of "{cores}" and
  "{energy}", and Arc Energy and discounted mini offers show their price.
- Calendar: events show their own ticket icons, also Anniversary, Cenarion Festival, the PC launch and Winds of Change.
- Collection and Army have a Neutral faction filter, for minis of no faction (the Kobold Miner) and of a faction the
  tracker doesn't know yet.
- Army: a mini you don't own, from an imported code or armory, can be taken off the board.
- A mini's details show both factions of a two-faction mini.
- Fixed: on a new install, the first notification could be lost.
- Fixed: the rdmodule did not open when its last data update had failed.
- Fixed: an Armory edit that could not be saved still changed the army on the Army tab.
- After this update the tracker reads its game data again once, in the background; it takes about a minute.

## 0.3.0

- The rdmodule's effects are drawn with their own random numbers, so each effect comes out the same whichever
  effects are drawn before it. The effects look a little different from before, and the rdmodule's data shows as out
  of date once after this update.
- Fixed: the progress line in Settings stopped moving when you closed Settings and opened it again.
- The player guide now says that a new mini gets its name once the new game data is read.

## 0.2.0

- A mini that a game patch adds now shows up by itself, with its name, art and stats, once the game's files have it.
  It no longer waits for a new version of the tracker. Army codes with the new mini work too.
- The level and upgrade rules (XP per level, what each rarity costs, talent slots and prices) are now read from your
  game install like the rest of the game data, so they follow a patch.
- After this update the tracker reads its game data again once, in the background; it takes about a minute.
- Fixed: the G.R.I.D. tab could show "Refreshes in NaNm".
- Fixed: restoring a backup with damaged notification settings could stop notifications until the next start.
- Fixed: the Modest tome had no picture in shop offers and PvP rewards.
- The PvP tab names its modifier change by the current season, and no longer guesses a rank when the game data has
  no season-end rewards.

## 0.1.4

- After this update the tracker reads its game data again once, in the background; it takes about a minute.
- Settings shows the folder in use and the last check for a new version right after you change a setting, without
  reopening it.
- Housekeeping in the scripts that read the game data; what they read is unchanged.

## 0.1.3

- The tracker now looks for a new version whenever its window opens, not only once a day, so the update pop-up shows
  up sooner.
- Settings says when the tracker last looked for a new version, or why that did not work.
- Keyboard: the Left and Right arrow keys move between the tabs, and the tag box shows when it has the focus.
- The problem report no longer replaces ordinary words that happen to match your Windows user name.

## 0.1.2

- Fixed: when reading the game data failed, the banner repeated itself. It now gives the reason once.
- Fixed: with the game not found, the tracker could log an error every half hour and show a red dot on Report a
  problem.
- If a game patch leaves the tracker with broken game data (no minis, no events), that read is refused and the data
  you had stays.
- New game data now takes the old data's place more safely: the old data is only removed once the new one is there.
- A game folder changed in Settings while the game data is being read is picked up as soon as that read ends.

## 0.1.1

- After this update the tracker reads its images again once, in the background; it takes under a minute.
- Fixed: after a tracker update, the banner said the game was updated. It now says the tracker was.
- When the game data can't be read, the tracker says why, instead of only naming the step that failed.
- A game folder changed in Settings is used right away, without restarting the tracker.
- Quitting the tracker also stops a read of the game data that is in progress, and a read that hangs is stopped after
  10 minutes.
- The log (`tracker.log`) no longer holds your Windows user name.
- The zip now carries the licenses of everything the exe contains.

## 0.1.0

- After a tracker update, only the parts of the game data that changed are read again, not all of it.
- Reading the game data and the additional data is faster and much lighter on memory and disk.
- Armory: the tag filters stay below the search bar, on the left.
- The banner now says when the tracker, not the game, was updated and is reading part of its data again.

## 0.0.2

- Fixed: cards showed a plain pale border instead of their faction frames, and the army boards and wood backgrounds
  were missing. The tracker now reads this art from your game install with the rest of its game data. After updating,
  it reads the game data once more in the background, and the frames appear when that is done.

## 0.0.1

The first version of the tracker that reads its game data from your own game install.

- Names, stats, events, shop offers and all images come from the Warcraft Rumble installed on your PC. The first start
  reads them behind a loading bar, which takes about a minute.
- After a game patch the tracker reads the new game data by itself, in the background, while you keep using it.
- If the game isn't found, the loading window asks for its folder. It can be changed later in Settings.
- Once a day the tracker asks GitHub whether a newer version is out and offers it in a pop-up. This can be turned off
  in Settings.
