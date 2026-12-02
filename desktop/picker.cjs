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
  notWhole: 'Give the whole path of a folder, such as D:\\Games.',
  network: 'Pick a folder on this PC. A network folder can\'t be used.',
  noFolder: 'There is no folder {path}.',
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

/** Why a typed path can't be a folder here (not whole, or on the network), as a sentence, or null. */
const wholeProblem = (dir) => {
  if (!/^([A-Za-z]:)?[\\/]/.test(dir)) return WORDS.notWhole;
  return /^[\\/]{2}/.test(dir) ? WORDS.network : null;
};

/** What the launcher's picker is handed (RT_PICKER), as JSON. */
const pickerForScripts = () => JSON.stringify({ notShown: NOT_SHOWN, badName: BAD_NAME, nameMax: NAME_MAX, places: PLACES,
  words: WORDS });

module.exports = { NOT_SHOWN, BAD_NAME, NAME_MAX, PLACES, WORDS, say, wholeProblem, pickerForScripts };
