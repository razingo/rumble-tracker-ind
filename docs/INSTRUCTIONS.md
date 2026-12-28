# Player guide

How to use the Rumble Collection Tracker: what each tab shows and what you can do there. To install it, see the
[README](../README.md).

While the game runs, the tracker reads your progress from the game's saved data on your PC every few seconds. Play a
battle, upgrade a mini or buy something, and it shows up within a few seconds. You don't need to keep the window in
front of you: the tracker can keep running in the tray, and the window catches up whenever you open it. What happens
in the background (reading the save, backups, updates) is explained in [How the tracker works](HOW-IT-WORKS.md).

- [The top bar](#the-top-bar)
- [Collection](#collection)
- [Army](#army)
- [Armory](#armory)
- [G.R.I.D.](#grid)
- [Calendar](#calendar)
- [PvP](#pvp)
- [Progress](#progress)
- [Settings](#settings)
- [Windows blocked it?](#windows-blocked-it)
- [Report a problem](#report-a-problem)
- [Backup](#backup)
- [Tips](#tips)

## The top bar

The top bar stays visible on every tab. Its first row has the tabs and, on the right, the account. If more than one
Warcraft Rumble account has played on this PC, pick one there, and type a name in the box next to it (such as "Main")
to tell them apart. The name stays on your PC.

The second row holds the buttons and the status, from left to right:

| | |
|---|---|
| **☕ Buy me a coffee** | A voluntary way to support the tracker, which is free and stays free. Opens in your browser. |
| Status | *Live · last read 5 seconds ago* means the tracker is reading your save. *Game closed* means Warcraft Rumble isn't running, so the save can't change and the tracker waits for the game to start. Anything else is covered in [Tips](#tips). |
| **🐞 Report a problem** | Report a bug ([below](#report-a-problem)). A red dot means the tracker noticed an error. |
| **⚙ Settings** | Start with Windows, what closing the window does, checking for new versions, the game's folder, the tracker's own folder, notifications and uninstalling ([below](#settings)) |
| **Backup** | Save or restore everything you entered ([below](#backup)) |
| **⏻ Quit** | Only in `RumbleTracker.exe` (from source there is no button: stop it with Ctrl+C in the terminal). Stops the tracker. Closing the window keeps it running in the tray or quits it, as you chose in **⚙ Settings**. |

## Collection

![The Collection tab](screenshots/collection.webp)

Your whole collection at a glance. **Recent changes** at the top lists XP gained, upgrades and currency changes as
they happen, newest first; scroll inside the box for older ones, up to 25. Below it are your currencies as the game
saved them: coins, Arc Energy, upgrade cores and Valor. Event tickets are on the Calendar tab, and Big Red Buttons,
Rare-O-Matics and Tinker's Gems on the G.R.I.D. tab.

The summary cards count the minis you own, the upgrades that are ready now and your open talent slots. The upgrades card
also says how many of them you can pay for, since each needs enough stars, Arc Energy and cores. They also
show how much Arc Energy and how many cores every mini still needs to reach Legendary, and how much Valor the Diamond
slots need. **Closest to next step** picks the minis nearest to their next level and their next rarity, with what's
still missing.

On the cards, small flags say what needs you: **Upgrade ready** when a mini can be upgraded now, **Talent slot open** when a
slot is free to fill in the G.R.I.D., **Check talents**, a Wildcard icon on a leader whose army has a Wildcard slot,
and a Boost icon on one whose army has a Boost slot. Hover a flag to read it in full.

Further down, filter the grid of minis by name (type a part of it in the *Name* box), type (units, leaders, spells, and
*Not in game data yet* while you have one that isn't in the tracker's game data yet), faction and traits (*Clear
filters* puts them all back, also when you reach it with the keyboard), and use *Show* (owned, or owned + not owned) and
*Sort*. A trait you picked that the game data no longer has is dropped by itself, so it can't hide every mini.
*Neutral* holds the minis of no faction, and those of a faction the tracker doesn't know yet. With *Owned + not
owned*, a line says that your minis come first and the ones you don't own after them, greyed out. A grid with nothing to
show says why and what to clear. Click a mini for its details: level, XP, stars and rarity, the next upgrade and its cost, traits and
talents, and its stats, which the slider shows at any level. The details open in a side panel: with the keyboard, Tab
stays inside it, Esc closes it and the focus goes back to the mini you opened it from, also if the page was drawn again
meanwhile. When a list inside the panel is open, Esc closes only the list. A slider you are dragging keeps its place
when the page refreshes.

A leader's details also hold its **Army slots**: the leader's own slot on top, then the top and bottom rows. Copy each
slot's type and tier (Bronze to Diamond) and the Boost (⚡ on the last slot) from the game's Army screen: the Army tab plays minis at the levels these give, and the Valor count above comes from them.

Two things need you now and then:

- **Talents.** The save only says *how many* talents a mini has, not which ones. Tick the ones you picked in the mini's
  details; *Talents to check* counts the minis still waiting for that, and those with more ticked than they have (as
  after restoring an older backup), and their cards say **Check talents**.
- **Not in game data yet** appears when your save has a mini the tracker can't name yet, usually a brand-new one right
  after a patch. It gets its name by itself once the tracker has read the new game data; until then you can pick
  which mini it is.

## Army

![The Army tab](screenshots/army.webp)

Build an army of a leader and six minis from your collection, and see each mini at the level it would play at in its
slot. Pick the leader first, then click a mini in the lists below the board, or drag it onto a slot. Drag a mini
from one slot to another to swap them; click it on the board, or drag it back to the lists, to take it out. While you
drag, the page scrolls when you near its top or bottom edge. Search the lists, filter them by type, faction and
trait, and sort them. Right-click a mini in the lists, or on the board (with the keyboard: Shift+F10), for its details.

Each slot shows the mini's level, its talent and the slot's type, from the leader's army slots (see
[Collection](#collection)); click the talent to pick another. The **Boost** slot gives the mini there full XP level.
The average gold cost and average level sit at the top of the board, and its hints, such as a mini that misses a
slot's bonus, beside it.

Save the army with *Save as new* (*Save* once it has been saved) or *Save as copy*, start over with *New*, empty the
board with *Clear army* and remove a saved army with *Delete*. Give it a description and tags such as "pvp" or
"event". *Copy code* gives the game's army code to paste into Warcraft Rumble, and *Import code* loads one, for
example from a friend or a guide. An imported army may hold minis you don't own: they are listed beside the board
and have no level. A mini that isn't in the tracker's game data yet (after a patch, before the tracker has read
the game again) can't go into a code: *Copy code* says which it left out, and *Import code* says how many it couldn't read.
*Import code* also tells you when the box is empty (*Paste an army code first.*), when the code looks cut off (copy
the whole code from the game's Army screen) and when it holds two codes (paste one at a time).
The army you're editing is kept automatically, even if you close the window.

A slot with a question mark holds a mini that isn't in the tracker's game data yet, as can happen with an army from a
backup or an Armory file made after a game patch the tracker has not read. It stays in the army when you save, and
shows as the mini it is once the game data is read again. Click the slot to take it out.

## Armory

![The Armory tab](screenshots/armory.webp)

All your saved armies as cards, with their leader, minis and levels. Search by name, description, tag or mini, or click
a tag to filter. Names, descriptions and tags can be edited right on the card. **Edit** opens the army on the Army tab,
**Copy code** copies its army code and **Delete** removes it.

**Export armory** saves all the armies of this account to one file, with their minis, talents, names, descriptions and
tags. The file is named after the account and the day (`rumble-armory-<account>-<day>.json`), so two accounts exported
on the same day don't get the same name. **Import armory…** adds the armies from such a file, also on another PC, for
another account or from a friend. Armies you already have are skipped (one whose description or tags differ counts as
new), and the Armory holds up to 50. An army with no leader is skipped, and the message says how many. A file from a
newer tracker is refused (*Update the tracker and try again*), and so is one too big to be an Armory file. The search
and tags you set stay when you come back to the tab, also after the page is loaded again, and are cleared after an
import so the new armies show.

## G.R.I.D.

![The G.R.I.D. tab](screenshots/grid.webp)

The G.R.I.D. shop from your save: when it refreshes, your Big Red Buttons, Rare-O-Matics and Tinker's Gems, and the
current 3×3 grid with prices, your level of each mini and what you've bought. While the game is closed the tab shows
the grid it last saved, and says so.

The game won't offer a mini again until a number of other minis have been offered: 12 for minis, more for leaders.
**On cooldown** shows, on each mini, how many more must show up first. The tracker works this out from the grids it
has seen, so the list gets more complete the longer it runs: it says *Based on the last N grids, since* a date, *so the
list may be incomplete at first*, and each mini says when it was first seen. **Can be offered** lists the minis that can show up next,
and **Grids seen** the last 30 grids, each offer ringed in the rarity it came at. A **?** there is a mini that isn't in
the tracker's game data yet; it still counts for the cooldowns.

## Calendar

![The Calendar tab](screenshots/calendar.webp)

Events and the shop.

The game has three ticket balances that events take turns using. **Event tickets** at the top names each after the
event using it now and lists the events that use it next. Tickets reset when an event ends, so a balance no event is
using shows as a hyphen.

**Running now** lists the events the game says are on, with how long they last and your tickets. Click **Rewards** on an
event to open its **rewards** and see what each step costs and the event's challenges. Click a reward to see the cheapest way to it,
Ctrl+click to add more (Enter and Space work too), and *Clear* to start over. *Notify me when I have enough tickets*
sets your picks as the event's **reward goal**, and the tracker notifies you once you have the tickets (with *Enough
tickets for a reward goal* on in Settings → Notifications). The button says how many tickets that is. An event has one
goal: its rewards open on the goal's, with a *Goal* line and *Remove* at the top, and with other rewards picked the
button reads *Replace goal*. If a game update changed the price, the line says so (*the price changed from 25*), and if
the reward is gone it says *no longer in the game*. A reward you can claim for free has no goal to set. A goal lasts
while that run of the event does: when the event comes back, set it again.

Under the event list, a line says when the tracker last read the game's events (*Game events last read: 5 minutes
ago*). The countdowns count down by themselves every half minute, and an event that has ended leaves *Running now* at
once. Under a minute left shows as *under 1 min*.

**Shop offers**, a section of its own under *Running now*, has today's daily offers and the special offers from your
save, with prices and when they reset.

Further down:

1. **Dungeons, raids & sieges**: this week's dungeon faction, dungeon, and raid or siege, and the next ones.
2. **Coming up**, marked *Next 60 days*: the events that start within the next 60 days, and *+N more in the next 60
   days* when only some fit.
3. A **timeline** of 35 days with today in the middle. Events that overlap each get a row of their own. A gold column
   marks the day when most events start and end (18:00 UTC on a Wednesday, shown in your own time, so it can be a
   different day for you). Drag the slider above it to look up to 4 months back or ahead; *Today* brings it back. The
   tab remembers the day you moved it to, the reward picks and the account, also after the page is loaded again.
4. **How events repeat**.

## PvP

![The PvP tab](screenshots/pvp.webp)

The PvP season, your rank and your matches. **Rank** shows your honor and how much is left to the next rank;
**Season** has the end date and the maps; **Modifiers** the three in play now and the next ones (they change every 3
days).

**Wins and losses** has this season's record, today's and your current streak. The game doesn't save match results, so
the tracker works them out from changes in honor and Victory Points. Matches played while it isn't running still
count once it sees the change. A result is marked *estimated* when a change fits more than one combination of wins and
losses. When no combination explains a change, it is flagged *No reason found* under **Honor this season**, where you
can mark it as a *Win* or a *Loss* yourself (*Undo* takes that back). Until you play your first match of a new
season, your save still holds last season's numbers: the record and the matches are then last season's, with its
name on them.

**Win rate** shows your record while each modifier was active; hover a point in its chart for the day and the result
after that match (such as *100% after 1 match*). Click modifiers to see only the matches played while
all of them were active, and *Show all* to clear the choice; the record and the chart follow.

Victory Road gets two panels. One shows your Victory Points and the next reward: every finished match adds some, a
win more. The other, at the bottom, lists every reward and the points it needs. Victory Road resets when the season
ends, so claim its rewards in the game before then. **Season-end rewards** shows what your current rank pays when
the season ends, and what the next rank would pay.

**Past seasons** lists every earlier season the tracker saw, with its wins and losses, your rank at the end and the
Victory Points you reached, and how many of its changes have no reason found. Click one to see its honor, matches
(which you can mark as a *Win* or a *Loss* there too) and win rate, and *Back to this season* to close it.

## Progress

![The Progress tab](screenshots/progress.webp)

How fast you're growing, from one point per day of history. The tab shows the coins and Arc Energy you earn per day,
the stars you put into minis and the levels you gain per week. **All minis Legendary** works out what every mini you
own still needs to reach Legendary and, at your current pace, when you'd be done. Charts show your income and total
level over time.

History starts the day you first run the tracker. Daily income comes from the game's own lifetime totals, so days you
play without the tracker still count, and so does a week with your PC off. Rates appear after 12 hours, charts after
two days.

A chart with a long total is not cut off, a stretch of days with no change shows one label instead of many, and
hovering a dot tells its day and value. Days the tracker did not run on show as a faint band in the charts, labeled with what came in over them. The best day
and the average leave them out, since what came in is spread over several days.

## Settings

![The Settings dialog](screenshots/settings.webp)

Click **⚙ Settings**.

**Start with Windows** starts the tracker in the tray when you sign in to Windows, without opening a window, so
notifications arrive without starting it yourself. Windows has its own switch for this in *Settings → Apps → Startup*.
When it is off there, the box here is unticked and says so, with a button that opens Windows' page; ticking the box
turns it on again. It needs `RumbleTracker.exe` in a folder of your own, not a temporary folder.

**When I close the window** decides what the window's close button does: *Keep running in the tray*, *Quit the
tracker*, or *Ask me*. With *Ask me*, the first close asks (*Cancel* keeps the window open), and your answer becomes
the setting. Both settings are only in `RumbleTracker.exe`.

**Check for new versions** has the tracker ask GitHub whether a newer version is out, when the tracker starts, when its window comes into
view, and once a day. The line under it says when it last looked, or why the last look did not work (no
connection, GitHub busy, or a network sign-in page in the way).

**Warcraft Rumble's folder** shows where the tracker reads its game data from. Leave it empty unless that is wrong,
for example after moving the game by hand: then give the folder that holds `WarcraftRumble.exe` and the `Data` folder.
Typing a folder does nothing yet: press **Enter** or **Use**, which shows beside the field once the text differs from
what is saved. Closing Settings drops what was typed. The tracker uses the folder right away.

**The tracker's folder** shows where the tracker keeps everything: your data, what it reads from the game and its
own program files. The first start asks where to put it. To move it, pick another folder with **Browse…** or type
one, such as `D:\Games`, and press **Enter** or **Move** (typing alone moves nothing): the tracker asks once, makes a
folder named `RumbleTracker` in it, closes, moves its files there and starts again. The folder must be on this PC, not
a network folder, a `RumbleTracker` folder already in it must be empty, and its path can be 129 characters long at most,
as the tracker's files need room below it (Windows stops at 260). A folder in OneDrive works, but the picker says it is
better outside it. While it moves, the window waits: if the tracker has not restarted after 30 seconds, or has not come
back after 10 minutes, the window says so and where your files are. If the move can't be done, the files stay where they
were and the tracker says why. It is only in `RumbleTracker.exe`.

**Browse…** beside each of the two folders lists the folders of your PC to click through: a click opens a folder,
*↑ Up* goes back, Desktop, Documents, Downloads and your other own folders are one click away, and *New folder*
makes one in the folder that is open. *Use this folder* applies the open one at once, as if you had typed it and pressed
Enter (typed text in the field is not used). The folder button beside each of the two folders opens it in Explorer, or
says that the folder is gone.

**Licences**, under *About*, shows the licence texts of the tracker and of what it carries (Node.js, WebView2, the
two fonts and the Python that reads the game's images). They are inside the exe, so they are there however you got it,
and an update from inside the tracker puts the new version's copies next to the exe.

**Accounts no longer in the game** shows only when the tracker keeps names, armies, goals or history for an
account the game on this PC no longer has. *Remove saved data for this account…* removes all of it, after writing a
backup first, so *Backup → Restore an automatic backup* can bring it back.

**Uninstall the tracker…**, at the bottom, removes the tracker from this PC: it stops, then deletes
`RumbleTracker.exe`, its data and backups, the game data it read, the Start menu shortcut and Start with Windows.
It ends with a message that says everything was removed, or lists what is left (a file another program had open) and
where the details are. It asks first: **Uninstall, keep a backup** saves your names, talents, army slots, armies, goals, notification and G.R.I.D. history, other history and settings to a
file where you choose (*Backup → Import backup* in a new tracker brings them back), and **Uninstall everything** keeps nothing.

### Notifications

Pick the Windows notifications you want: the free gift, the daily shop reset, a new G.R.I.D., events starting or
ending soon, a new dungeon faction, dungeon or raid/siege, a mini ready to upgrade, enough tickets for a reward goal,
the PvP season ending (time to claim your Victory Road rewards), new PvP modifiers and a new tracker version. Clicking
one opens the tracker on the tab it is about, also when the window was closed or the tracker was not running. Times in
them and on the page follow your PC's settings: a PC set to a 24-hour clock shows 24-hour times. When your PC's time
zone changes, for example on a trip, quiet hours and the times in new notifications follow within half an hour.

These start **off**: *Daily shop offers reset*, *Dungeon faction, dungeon or raid/siege changes* and *PvP modifiers
change*. Tick them if you want them. All the others start on.

- *For* sends them for all accounts or just one. An account that isn't on this PC (after restoring a backup from
  another PC) shows as *not on this PC*: nothing is sent for it until it is back.
- For an event or the PvP season ending, set how many hours before the end the notification comes. It starts at 3
  hours for an event and 48 hours for the PvP season, and can be set from 1 to 72. A box that is empty or holds
  something else than a whole number is not saved: it says so and keeps the old number.
- The tracker tells you only about what is new. Something that started or came due more than 3 hours ago, while the
  tracker was not running (the PC was off, say), is not announced afterwards.
- Types left unticked under *Also while playing* wait while Warcraft Rumble is running, and are sent once the game
  has closed.
- During *Quiet hours*, notifications are held until the quiet hours end. The start and the end can't be the same time:
  to get all notifications, switch quiet hours off. At most 20 held notifications wait, for
  quiet hours or for the game to close; if more pile up, the oldest give way.
- A held notification is dropped when it's no longer true by then: an event that has ended, a mini you have upgraded
  meanwhile, a reward goal you can no longer afford. "Ends in …" counts the time left when it's sent.
- When three or more of one kind are due at once, they come as one notification that says how many there are and names
  the first three.

**Sent notifications** lists the last 20 notifications sent. A note after one says what happened to it: *(not
delivered)* means Windows didn't show it, *(Windows refused it)* that Windows refused it three times and the tracker gave
up, and *(expired, event ended)* that it waited so long that what it told of was over. A notification that was shown
but is no longer true, such as one that says an event ends soon, is taken off the screen when the event ends. A repeat of
one you did not close replaces the old one instead of piling up.

**Send a test notification** checks that Windows shows them. If nothing appears, make sure notifications for *Rumble
Collection Tracker* (or *Windows PowerShell*, when running from source) are allowed in Windows' *Settings → System →
Notifications*. Notifications only arrive while the tracker runs, and the tray is enough. After a start, they wait up to 90 seconds
for the tracker to set up its name and icon in Windows, then go as they are.

## Windows blocked it?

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
helps every other player too, and you are welcome to mention it in an issue. The README has the same steps, and how to
check your download against the published checksums.

## Report a problem

![Report a problem](screenshots/report.webp)

Found a bug, or something's wrong or missing? Click **🐞 Report a problem**, describe it and click **Open on GitHub**.
Your browser opens a new issue, already filled in, which you check and submit there. That needs a free GitHub account;
*Copy report* copies the same text if you'd rather send it another way.

A screenshot often helps. In the exe, click **Take a screenshot** (or press **Win+Shift+S**), select an area, and paste
it into the issue on GitHub with **Ctrl+V**. Without the exe, press **Win+Shift+S** and paste it the same way.

*Add the details below* includes a one-line summary, the time of the report, the tracker's version, the game build, the
game-data status, what this PC is like (the kind of folder the exe is in, such as Downloads or OneDrive, the WebView2
version, whether the game was found and is running, free disk space, the language setting, the settings you changed
and when the last check for a new version was) and the recent errors, newest first, each with whether it is still
happening. Your Windows user name, full folder paths, account IDs and other personal details are left out, and your
collection and save data are never included. Open *Details that would be added* to see exactly what's sent. If the
description is too long for the link, your text is shortened first and the report says so; *Copy report* always has
all of it. *Clear errors* empties the list of recent errors and removes the red dot.

Please attach the tracker's log if you can. **Open the log folder** (in the exe) opens the folder with `tracker.log`;
drag that file into the issue on GitHub. It has no account names, and it also keeps the errors from before the last
restart.

## Backup

**Backup → Export backup** saves everything you entered into one file: account and mini names, talents, army slots,
saved armies, the army you're editing, reward goals and settings, plus the G.R.I.D., PvP and progress history.
**Import backup…** restores it, also on another PC. What the tracker reads from the game, like levels and currencies,
isn't in it, because it comes back from your save by itself.

The tracker also backs up by itself when it starts, every 24 hours and when it stops. It keeps one backup per day for
the most recent days ([how many](HOW-IT-WORKS.md#backups)), listed under **Backup → Restore an automatic backup** with
the time each was saved; click one to restore it.

A restore can be undone. Just before it, the tracker keeps what you had, so the message after a restore offers **Undo
restore**, and **Backup → Undo the last restore** does the same later, even after the tracker was closed. Only the
last restore can be undone; after an undo, **Redo restore** puts the restore back. The message after each says which
data you have now: green arrows turning forward for a restore, amber arrows turning back for an undo.

## Tips

| You see | What to do |
|---|---|
| *The game was updated to …* | Right after a patch, the tracker reads its game data again from your game install, in the background; the banner goes when that is done, and the minis the patch added have their names. |
| *The tracker was updated* | A new version of the tracker reads its game data again from your game install, in the background; the banner goes when that is done. |
| *Warcraft Rumble was not found on this PC* (at the start) | The game is installed but Windows has no entry for it, as with a copied folder. Type its folder, the one that holds `WarcraftRumble.exe`, into the field and press *Use this folder*, or find it with *Browse…*. It can be changed later in **⚙ Settings**. |
| A dialog about a new version | *Download now* downloads it with a progress bar, checks that it is the published release, signed with the tracker's key, and restarts the tracker with it, keeping your data. *Cancel* or Esc stops the download. If it fails or arrives damaged, *Try again* has another go, or get it from *Open GitHub Releases*. If the new version can't start, the one you had keeps running and says why. *Later* hides the pop-up for a day, also after a restart, or until a newer version is out. A release that isn't signed with the tracker's key is never installed by the tracker: the dialog says so and offers *Open GitHub Releases*. |
| *Others can change this folder* | Other Windows users of this PC can change the files in the tracker's folder (as in the root of a drive), or it is on a removable drive. As the tracker runs its program from there, it is safer in a folder only you can change, such as the one it suggests. *Pick another folder* moves it there, and the tracker restarts. *Use it anyway* keeps it, and the tracker doesn't ask again for that folder. |
| *The tracker can't find Warcraft Rumble* (banner) | The game's folder the tracker uses holds no game, often after moving the game. Give the folder that holds `WarcraftRumble.exe` in **⚙ Settings** under *Warcraft Rumble's folder*. |
| The first start stopped trying | Reading the game data failed three times in a row. Close the game or finish its update, then click *Try again*, or *Quit* to try later. |
| *The tracker has stopped* | The tracker was stopped. Start `RumbleTracker.exe` again. |
| *This window lost the tracker* (banner) | The tracker this window belonged to was stopped or replaced. Close the window, then open the tracker again from its tray icon or the Start menu. |
| *The game data has no version* (banner) | The tracker's game data doesn't say which game version it was read from, so it reads it again from your game install; the banner goes when that is done. |
| A damaged data file, under *Report a problem* | The tracker moved it aside (`<name>.corrupt-<date>` in the data folder) and started without it. Restore the last good backup from **Backup → Restore an automatic backup**. |
| *No Rumble data found on this PC* | Start Warcraft Rumble on this PC at least once and log in. The tracker reads what the game saved here. |
| The status says the save couldn't be read | The game was usually saving at that moment, and it clears within a few seconds. If it stays, please [report it](#report-a-problem). |
| No window | Click the tracker's icon in the tray (the taskbar's notification area; click **^** if it's hidden), or start `RumbleTracker.exe` again. |
| *The window needs Microsoft Edge WebView2* | The tracker's window needs WebView2, which is missing or broken on this PC. Follow the steps in the message to get it from Microsoft (online or with the offline installer), then start `RumbleTracker.exe` again. |
| *Your Microsoft Edge WebView2 is too old* | The window needs version 111 or newer. Update it with the steps in the message, then start the tracker again. |
| *This browser is too old for the tracker* (banner) | Update Microsoft Edge WebView2, or the browser you opened the page in, to version 111 or newer. |
| *Rumble Collection Tracker can't run on this PC* (in Notepad) | Windows PowerShell is locked down (Constrained Language mode, AppLocker or a code integrity policy) or can't start, usually on work or school PCs. Ask the PC's administrator, or use another PC. |
| *Rumble Collection Tracker could not show its question* (in Notepad) | Windows did not show the question of where to keep the files. Restart the PC and start `RumbleTracker.exe` again; if it keeps happening, report it on GitHub. |
| *Keep RumbleTracker.exe in a folder you will not clean up* | The exe runs from a temporary folder or from inside a zip, so Start with Windows, the Start menu shortcut and notification clicks are not set up. Copy `RumbleTracker.exe` to a folder such as `D:\Games\RumbleTracker` and start it from there. |
| `RumbleTracker.exe` is missing, and `RumbleTracker.exe.old` is next to it | An update was cut off between its two steps. Rename `RumbleTracker.exe.old` to `RumbleTracker.exe` and start it; the update is offered again. |
| *Turned off in Windows' Startup settings* (in Settings) | Windows' own switch for the tracker, in *Settings → Apps → Startup*, is off. Tick *Start with Windows* to turn it on again, or use *Open Startup settings*. |
| *That folder's path is … characters long, and 129 is the most* | The tracker's files need room below its folder, and Windows stops at 260 characters. Pick a shorter place, such as `D:\Games`. |
| *This folder is in OneDrive* | OneDrive syncs every change, which can slow the tracker down and make a save fail while OneDrive has the file. A folder outside OneDrive, such as `D:\Games`, works better. |
| *… is not the game's folder* | The folder must hold `WarcraftRumble.exe` and the `Data` folder, as the game's own folder does. |
| *… is already running. Quit it from the tray first* | Another version, or a copy in another folder, is running. Right-click its tray icon, *Quit the tracker*, then start the one you want. A version before 0.7.17 may belong to another Windows user of this PC: if you don't see its icon, that user has to quit it. |
