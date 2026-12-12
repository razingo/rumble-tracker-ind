// What a folder picker of the tracker's lists, allows and says, in one place. There are three, each drawn its own
// way: the page's (web/scripts/folder-picker.js), the page of links shown while the game is not found
// (server/gamedata.mjs), both with the server naming the folders (server/folders.mjs), and the one of the launcher's
// first question (desktop/popup.ps1), which lists them itself as there is no server yet and is handed this (RT_PICKER).
// It is with the launcher's files because the launcher needs it first, and it uses nothing of Node's.
'use strict';

// Windows' own folders at the top of a disk, which nobody keeps a game or the tracker in (whatever their letters' case)
const NOT_SHOWN = '^(\\$.*|System Volume Information|Recovery|Config\\.Msi)$';
// What Windows does not take in a folder's name, and how long a new folder's name may be
const BAD_NAME = '[\\\\/:*?"<>|\\u0000-\\u001f]|^\\.{1,2}$|[. ]$';
const NAME_MAX = 100;
// How long the folder the player picks may be. The tracker makes RumbleTracker in it, and below that its own files: the
// deepest is in the Python the exe carries (\RumbleTracker\app\python-<12 characters>\ and 79 more, 118 in all), so
// 130 is kept below the folder. Windows' own tools stop at 260 characters with the end mark, so 259 is the most a path
// may be.
const BELOW_HOME = 130;
const HOME_MAX = 259 - BELOW_HOME;

// The user's own folders, one click away from anywhere, in this order: what each is called, the name Windows notes
// it under (HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders), and the folder it is in a
// user's folder unless it was moved.
const PLACES = [
  { name: 'Desktop', key: 'Desktop', usual: 'Desktop' },
  { name: 'Documents', key: 'Personal', usual: 'Documents' },
  { name: 'Downloads', key: '{374DE290-123F-4565-9164-39C4925E467B}', usual: 'Downloads' },
  { name: 'Pictures', key: 'My Pictures', usual: 'Pictures' },
  { name: 'Music', key: 'My Music', usual: 'Music' },
  { name: 'Videos', key: 'My Video', usual: 'Videos' },
];

// The words on a picker, and what it says when something can't be done ({...} is filled in, see say)
const WORDS = {
  disks: 'This PC',
  up: 'Up',
  empty: 'There are no folders in this one.',
  newName: 'Name of a new folder',
  make: 'New folder',
  use: 'Use this folder',
  cancel: 'Cancel',
  notWhole: 'Give the whole path of a folder, starting with its drive, such as D:\\Games.',
  network: 'Pick a folder on this PC. A network folder can\'t be used.',
  noFolder: 'There is no folder {path}.',
  tooLong: 'That folder\'s path is {n} characters long, and {max} is the most. The tracker\'s files need room below it, '
    + 'and Windows stops at 260. Pick a shorter place, such as D:\\Games.',
  cloud: 'This folder is in OneDrive. OneDrive syncs every change the tracker makes, which can slow it down and make a '
    + 'save fail while OneDrive has the file. A folder outside OneDrive, such as D:\\Games, works better.',
  cantLook: 'Windows does not let the tracker open {path}. Pick another folder.',
  openFirst: 'Open the folder the new one goes into first.',
  noName: 'Give the new folder a name.',
  longName: 'A folder\'s name can have {max} characters at most.',
  badName: 'A folder\'s name can\'t have \\ / : * ? " < > | in it, or end with a dot or a space.',
  exists: 'There is a {name} in that folder already.',
  cantMake: 'The folder could not be made there. Pick another place for it.',
};

/** One of the WORDS with its {...} filled in from `values`. */
const say = (words, values = {}) => words.replace(/\{(\w+)\}/g, (all, name) => (name in values ? String(values[name]) : all));

/** Why a typed path can't be a folder here (not whole, with no drive, or on the network), as a sentence, or null. */
const wholeProblem = (dir) => {
  if (/^[\\/]{2}/.test(dir)) return WORDS.network;
  return /^[A-Za-z]:[\\/]/.test(dir) ? null : WORDS.notWhole;
};

/**
 * Why the folder the tracker's files go in is too deep for them (a sentence), or null. A slash at its end is no
 * character.
 */
const lengthProblem = (dir) => {
  const n = String(dir).replace(/[\\/]+$/, '').length;
  return n > HOME_MAX ? say(WORDS.tooLong, { n, max: HOME_MAX }) : null;
};

/** The note for a folder inside OneDrive (where `env` says OneDrive is), or null. */
const cloudNote = (dir, env = process.env) => {
  const whole = (p) => String(p).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
  const at = whole(dir);
  const roots = [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].filter(Boolean).map(whole);
  return roots.some((r) => at === r || at.startsWith(`${r}\\`)) ? WORDS.cloud : null;
};

/** What the launcher's picker is handed (RT_PICKER), as JSON. */
const pickerForScripts = (env = process.env) => JSON.stringify({ notShown: NOT_SHOWN, badName: BAD_NAME, nameMax: NAME_MAX,
  homeMax: HOME_MAX, cloudRoots: [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].filter(Boolean), places: PLACES,
  words: WORDS });

module.exports = { NOT_SHOWN, BAD_NAME, NAME_MAX, BELOW_HOME, HOME_MAX, PLACES, WORDS, say, wholeProblem, lengthProblem, cloudNote,
  pickerForScripts };
