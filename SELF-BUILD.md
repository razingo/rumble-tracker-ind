# Building the tracker

The exe built from this repository carries no game art or text. It reads what it needs from the Warcraft Rumble
installed on the PC it runs on; the game's files are only read, never changed.

## Build the exe

You need Windows 10 or 11 (64-bit), [Node.js](https://nodejs.org) 25.5 or newer (the release builds use the version in
`.node-version`; the tests also run on 22, the oldest the tracker supports), any
[Python](https://www.python.org/downloads/) 3 (only its pip is used) and an internet connection.

```
npm run fetch-webview2
npm run fetch-python
npm run build-release
```

The two `fetch` commands run once, and again when a pin changes. Everything they download is pinned to a version and
a SHA-256 checksum. Each leaves a `pins.json` when it is done, and the build stops if that is missing or names older
pins.

| Command | What it gets | Where |
|---|---|---|
| `fetch-webview2` | The window's WebView2 libraries (the loader for x64 and ARM64), from Microsoft's NuGet package | `desktop\webview2` |
| `fetch-python` | The private Python the exe carries: Python's embeddable package from python.org and the image packages from PyPI (about 28 MB) | `tools\gamedata\python` |

`build-release` then writes `RumbleTracker.exe` (about 124 MB), its zip and `SHA256SUMS.txt` to `dist\release`. It
takes under a minute and does not need the game. It builds in `dist\release.work` and moves the result into place only
at the end, so a build that stops halfway leaves the last one as it was.

Building the same commit twice gives the same exe and zip, byte for byte: the files go in a fixed order and the zip's
files get the commit's time. Your build's checksums still differ from a release's, because only the release workflow
marks its exe as the one that installs updates.

An exe built this way works like a released one, with one difference: when a newer version is out it tells you, and
leaves replacing the exe to you. Only exes built by this repository's release workflow replace themselves.

A release's `SHA256SUMS.txt` is signed after the workflow made the draft, with `npm run sign-release -- v<version>`,
and the tracker installs a release only when that signature is made with its release key. The key stays on the
maintainer's PC, so a build of your own can't make a release your tracker or anyone else's installs by itself.

`npm run build-release -- --test-build` (with `--version <version>` to give it another one) makes an exe for testing
the update by hand: it installs updates as a release does, but from the address in `RUMBLE_TEST_GITHUB` and checked
with the key in `RUMBLE_TEST_KEY`. `npm run sign-release -- --file <SHA256SUMS.txt>` signs a test release with a test
key (`RUMBLE_SIGNING_DIR`).

## What the exe does on a PC

It needs Warcraft Rumble for PC installed, and nothing else: no Python, and no internet connection for its game data.

- **First start:** the window shows a loading bar while the game data is read from the game install. The bar fills as
  each of the 22 steps finishes and names the ones running. This takes about a minute.
- **After a game patch:** the tracker sees that the installed game is a newer version than its data and reads the data
  again in the background, while it stays usable. It looks at start, when the game closes and every half hour.
- **After a tracker update:** if the new version reads something more or differently, only that part is read again,
  in the background.
- **Otherwise:** it starts straight away.

Reading goes easy on the PC: the programs it starts run at low priority, and only a few steps run at a time. A step
that is not done after 10 minutes is stopped, and the read is tried again later. Quitting the tracker stops a read in
progress; the data it had stays as it was.

The data is kept in `data\gamedata` in the tracker's folder, with working files in `gamedata-build` beside it. New data
replaces the old only once it is complete.

### When the game is not found

The tracker finds the game through the entry Windows keeps for installed programs. A game folder that was copied or
moved by hand has no such entry, or a wrong one. Then:

1. The loading window says the game was not found and shows a field. Type or paste the game's folder there, or find it with **Browse…**: the one
   that holds `WarcraftRumble.exe` (for example `D:\Games\Warcraft Rumble`), and press **Use this folder**. The
   tracker checks that the game's files are in it and starts reading right away.
2. Later, the folder can be changed in **⚙ Settings** under *Warcraft Rumble's folder*. Emptying the field makes the
   tracker look for the game again. A change is used right away.

The folder is kept as `gameFolder` in `data\config.json` in the tracker's folder. From source, the `RUMBLE_GAME_DIR`
environment variable does the same. The exe does not read it (it clears it when it starts, so a leftover variable cannot
change what it reads): for the exe, give the folder in Settings.

If the game is not installed at all, installing it is enough: the loading window looks again every 15 seconds.

## What is read from the game

About 800 small files, 6.5 MB: the minis' portraits in two sizes, talent and trait icons, reward and store art, PvP
and currency icons, the page's own card frames, army boards and backgrounds, and the tables behind them. Only what
the tracker shows is extracted, and a step that runs again first clears what it wrote before, so nothing unused stays
behind.

`tools\gamedata\seed\` holds the tracker's own few tables: the key it files each mini under (by the mini's save ID),
which family a two-family mini is filed under, the order it keeps talents in, a leader's fixed army slots, the colors
and names of rarities and army slots, and which of the save's currencies is which. A mini added by a game patch needs no new exe: it gets its
key from its name when the game data is read. A faction the tracker doesn't know yet is filed under Neutral until a
new version of the tracker names it. The level and upgrade rules and the army code numbers are read from the game too.

Each step of the reading has a version, made of its own script, its inputs, its settings (an image size, for
example) and the versions of the tools it uses (Python and its packages). After a new version of the tracker, only
the steps that changed run again. What each step makes is hashed: a step that uses what another makes runs again
only when that came out different from last time, and the rest of the data stays as it is. A change to one of the
starting tables counts for the steps that start from it. A new version of the game runs all of them.

## From source

```
npm start
```

Without game data yet, the tracker reads it on this first start, as the exe does; then open the address it prints.
`npm run build-gamedata` does the same reading by hand, into `gamedata\`: `-- --force` reads even when the game's
version is unchanged, and a game folder can be given, as in `npm run build-gamedata -- "D:\Games\Warcraft Rumble"`.
Both use the private Python if `fetch-python` was run, and otherwise a Python 3.11 to 3.14 on the PC, whose packages
are then downloaded on first use.

`npm run check-gamedata` checks what skipping steps relies on: it reads the game data twice, each time from nothing,
compares every file, and makes sure every file belongs to a step. It needs the game and takes about two minutes.

`npm run check-pins` lists the pinned software that has a newer version out. A workflow runs it once a month and
fails when something is behind; taking a newer version means editing its pin and checksum, then testing.

## Software from others in the exe

| What | License | Where its license file is |
|---|---|---|
| Node.js | MIT and others | `THIRD-PARTY-NOTICES` in the zip |
| WebView2 libraries | Microsoft's, BSD-style | `THIRD-PARTY-NOTICES` in the zip |
| Python | PSF | `THIRD-PARTY-NOTICES` in the zip |
| UnityPy, Pillow, lz4, Brotli, texture2ddecoder, etcpak, astc-encoder-py, archspec, fsspec, attrs, tpk_ar | each its own | `THIRD-PARTY-NOTICES` in the zip |
| Lilita One and Nunito, the page's fonts | SIL Open Font License 1.1 | `THIRD-PARTY-NOTICES` in the zip |

UnityPy's audio package (fmod_toolkit, which holds FMOD's libraries) is left out. An empty stand-in takes its place,
as nothing here reads audio through it.
