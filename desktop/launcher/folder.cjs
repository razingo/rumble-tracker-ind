// The tracker's folder: where it is, the note of that, and what the launcher copies and removes when the folder is
// first picked or changed, with its talk with the user about that (locate). A part of the launcher
// (desktop/launcher.cjs) that the tests load by itself, and the server too (server/storage.mjs), so it uses only fs
// and path: what shows a pop-up is handed in.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const playerFiles = require('./player-files.cjs');
const picker = require('../picker.cjs');
const risk = require('./folder-risk.cjs');

const FOLDER_NAME = 'RumbleTracker';

/** The folder the tracker makes for itself in the one the user picked; a folder already named so is used as it is. */
function homeIn(picked) {
  const p = path.resolve(picked);
  return path.basename(p).toLowerCase() === FOLDER_NAME.toLowerCase() ? p : path.join(p, FOLDER_NAME);
}

const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const inside = (inner, outer) => (path.resolve(inner).toLowerCase() + path.sep).startsWith(path.resolve(outer).toLowerCase() + path.sep);

function readNote(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeNote(file, note) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(note, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

/** { files, bytes } under a folder, or of a file. */
function measure(p, sum = { files: 0, bytes: 0 }) {
  try {
    const st = fs.statSync(p);
    if (!st.isDirectory()) {
      sum.files++;
      sum.bytes += st.size;
      return sum;
    }
    for (const name of fs.readdirSync(p)) measure(path.join(p, name), sum);
  } catch (e) {
    // gone since it was listed: the window's browser, still closing, writes some of its files anew. It counts nothing.
    if (e.code !== 'ENOENT') throw e;
  }
  return sum;
}

const remove = (p) => fs.rmSync(p, { recursive: true, force: true });
/** Whether a folder is there with something in it. */
function inUse(folder) {
  try {
    return fs.readdirSync(folder).length > 0;
  } catch {
    return false;
  }
}
/**
 * Whether the tracker's folder is where the note says: its data folder is there. It is not made here, so a folder
 * that is gone (its disk is not connected, or it was moved, renamed or deleted) is asked about, not started empty.
 */
const reachable = (home) => fs.existsSync(path.join(home, 'data'));

/** The folders that making `folder` would make: it and those above it that are not there, the deepest first. */
function notThere(folder) {
  const list = [];
  for (let d = path.resolve(folder); !fs.existsSync(d); d = path.dirname(d)) {
    list.push(d);
    if (path.dirname(d) === d) break;
  }
  return list;
}
/** Removes the folders of the list that are empty (the ones made for a try that did not work out). */
function dropEmpty(folders) {
  for (const d of folders) {
    try {
      fs.rmdirSync(d);
    } catch {
      // not there, or not empty
    }
  }
}

// A backup of the data folder's own files (player-files.cjs), when the launcher takes a folder over.
const { buildBackup } = playerFiles;
const BACKED_UP = playerFiles.FILES.filter((f) => f.key);
// What the tracker makes again by itself: in its folder, and in the data folder.
const REMADE_HOME = ['app', 'webview2'];
const REMADE_DATA = ['gamedata', 'gamedata-build', 'state', 'update'];

/** The profile data in a data folder as a backup (server/backup.mjs), or null when there is none. */
function profileBackup(data, now = new Date()) {
  const files = {};
  for (const { key, file } of BACKED_UP) {
    try {
      const value = JSON.parse(fs.readFileSync(path.join(data, file), 'utf8'));
      if (value && typeof value === 'object') files[key] = value;
    } catch {
      // not there, or not readable
    }
  }
  if (!Object.keys(files).length) return null;
  // the version of what the files hold (server/migrations.mjs): data without a note of it is version 1
  let schema = 1;
  try {
    schema = JSON.parse(fs.readFileSync(path.join(data, 'schema.json'), 'utf8')).schema;
  } catch {
    // no note
  }
  return buildBackup(files, now, schema);
}

const PRE_EXISTING = 'pre_existing';
/**
 * Makes a tracker's folder that was found in the picked place ready for this tracker. What a tracker makes again by
 * itself goes (the program's files, the game data, the window's data), so that all of it is fresh; the backups stay.
 * A tracker without data of its own uses the data it finds. One that brings its own (`own`) keeps only the backups
 * found there, in a folder of their own in the backups folder (PRE_EXISTING), so that none has the name of one of
 * its own. The profile data found is saved there too, as one more file that Import backup reads, and that file's
 * path is returned; the rest of the data found goes. `keepHome`: the folder is this tracker's own already (its
 * program's files and window's data are in it).
 */
function takeOver(home, own, { keepHome = false, now = new Date() } = {}) {
  const data = path.join(home, 'data');
  if (!keepHome) for (const name of REMADE_HOME) remove(path.join(home, name));
  for (const name of REMADE_DATA) remove(path.join(data, name));
  if (!own) return null;
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const backups = path.join(data, 'backups');
  const aside = path.join(backups, PRE_EXISTING);
  const found = fs.existsSync(backups) ? fs.readdirSync(backups).filter((n) => n !== PRE_EXISTING) : [];
  const backup = profileBackup(data, now);
  if (found.length || backup) fs.mkdirSync(aside, { recursive: true });
  for (const name of found) {
    // (one set aside by an earlier take-over under the same name stays too)
    const to = path.join(aside, fs.existsSync(path.join(aside, name)) ? `${stamp}-${name}` : name);
    fs.renameSync(path.join(backups, name), to);
  }
  let kept = null;
  if (backup) {
    kept = path.join(aside, `found-${stamp}.json`);
    fs.writeFileSync(kept, JSON.stringify(backup));
  }
  for (const name of fs.existsSync(data) ? fs.readdirSync(data) : []) if (name !== 'backups') remove(path.join(data, name));
  return kept;
}

/** What a move of the tracker's files takes: [from, to, which names] for each folder. */
function movePairs(move, noteDir) {
  const window = (name) => name.startsWith('webview2');
  // from before there was a choice: the data in %APPDATA%, the window's data in %LOCALAPPDATA%
  if (move.legacy) {
    return [[noteDir, path.join(move.to, 'data'), (name) => !name.startsWith('location.json')],
      [move.from, move.to, window]];
  }
  return [[path.join(move.from, 'data'), path.join(move.to, 'data'), () => true], [move.from, move.to, window]];
}

/**
 * The files and folders the pairs name, one by one: { from, to, spare, merge }. A spare one (the window's data) may
 * be left behind when it can't be copied, as the window makes it again. The backups are added to the ones already in
 * the folder they go to (`merge`).
 */
function moveList(pairs) {
  const list = [];
  pairs.forEach(([from, to, wanted], i) => {
    if (samePath(from, to) || !fs.existsSync(from)) return;
    for (const name of fs.readdirSync(from)) {
      if (wanted(name)) {
        list.push({ from: path.join(from, name), to: path.join(to, name), spare: name.startsWith('webview2'),
          merge: i === 0 && name === 'backups' });
      }
    }
  });
  return list;
}

/**
 * Copies one of the list and counts the copy. Anything already at `to` goes first, but backups (see moveList): the
 * ones found there were set aside in a folder of their own (takeOver), so ours are added beside that folder.
 */
function copyEntry(e) {
  if (e.merge && fs.existsSync(e.to)) {
    e.added = [];
    for (const name of fs.readdirSync(e.from)) {
      const [from, to] = [path.join(e.from, name), path.join(e.to, name)];
      e.added.push(to);
      fs.cpSync(from, to, { recursive: true, force: true, preserveTimestamps: true });
      const a = measure(from);
      const b = measure(to);
      if (a.files !== b.files || a.bytes !== b.bytes) throw new Error(`The copy of ${name} is not complete.`);
    }
    return;
  }
  remove(e.to);
  fs.mkdirSync(path.dirname(e.to), { recursive: true });
  fs.cpSync(e.from, e.to, { recursive: true, preserveTimestamps: true });
  const a = measure(e.from);
  const b = measure(e.to);
  if (a.files !== b.files || a.bytes !== b.bytes) throw new Error(`The copy of ${path.basename(e.from)} is not complete.`);
}

/**
 * Copies everything in the list; what it was copied from stays as it is. When one can't be copied, the copies made so
 * far are removed again and the error is thrown, so nothing is half there. Returns what a later clean-up removes: the
 * originals of what was copied.
 */
function copyAll(list) {
  const made = [];
  try {
    for (const e of list) {
      made.push(e);
      try {
        copyEntry(e);
      } catch (err) {
        if (!e.spare) throw err;
        made.pop();
        try {
          remove(e.to);
        } catch {
          // in use: the window makes what is missing in it again
        }
      }
    }
  } catch (err) {
    for (const e of made) {
      try {
        // (of backups added to a folder that was there, only the ones added go)
        for (const p of e.added || [e.to]) remove(p);
        if (e.added) dropEmpty([e.to]);
      } catch {
        // in use: it is written over by the next try
      }
    }
    throw err;
  }
  return list.map((e) => e.from);
}

/**
 * Removes what is where the list's files go: the copies of a try that was cut off or could not be finished. Of
 * backups, only the ones that are also where they come from go, so the ones found there stay.
 */
function dropCopies(list) {
  for (const e of list) {
    try {
      if (!e.merge) remove(e.to);
      else if (fs.existsSync(e.to) && fs.existsSync(e.from)) {
        for (const name of fs.readdirSync(e.from)) remove(path.join(e.to, name));
        dropEmpty([e.to]);
      }
    } catch {
      // in use: it is written over by the next try
    }
  }
}

/** The bytes the list holds, and the bytes free on the disk it goes to (null when that can't be told). */
function roomFor(list) {
  let needed = 0;
  let free = null;
  for (const e of list) needed += measure(e.from).bytes;
  if (list.length) {
    try {
      const s = fs.statfsSync(path.parse(path.resolve(list[0].to)).root);
      free = s.bavail * s.bsize;
    } catch {
      // not told
    }
  }
  return { needed, free };
}

/** Removes what a move left where the files were. Returns what could not be removed yet (in use). */
function clearOld(paths) {
  const left = [];
  for (const p of paths) {
    try {
      remove(p);
    } catch {
      // in use
    }
    if (fs.existsSync(p)) left.push(p);
  }
  return left;
}

/**
 * After a move: what the tracker makes again by itself goes from the old folder (with `window`, which an earlier
 * version kept there), and the folder itself once nothing is left in it.
 */
function tidyOld(old, kept) {
  if (samePath(old, kept)) return;
  for (const name of ['app', 'window', 'data']) {
    try {
      if (name !== 'data' || !fs.readdirSync(path.join(old, name)).length) remove(path.join(old, name));
    } catch {
      // not there, or in use
    }
  }
  try {
    fs.rmdirSync(old);
  } catch {
    // not empty: the user's own files
  }
}

/**
 * What an earlier move left to remove (a note's `clear`), without anything in the folder the files go to now: that
 * would be the new copy.
 */
const stillToClear = (clear, to) => (clear || []).filter((p) => !samePath(p, to) && !inside(p, to));

/**
 * A note as the tracker writes it, whatever the file holds (it may have been changed by hand): the folders it names
 * are whole paths, and of what it lists to remove only whole paths right in a folder named as the tracker's own, or in
 * its data folder, count, as when uninstalling (desktop/uninstall.ps1). Anything else is left out, so a note that
 * names no folder is asked about like a first start, and nothing outside the tracker's folders is ever removed.
 */
function soundNote(note) {
  if (!note || typeof note !== 'object' || Array.isArray(note)) return {};
  const whole = (p) => typeof p === 'string' && path.isAbsolute(p);
  // (what a move leaves: something right in a folder named as the tracker's, or in its data folder)
  const named = (p, name) => path.basename(p).toLowerCase() === name.toLowerCase();
  const own = (p) => {
    if (!whole(p)) return false;
    const parent = path.dirname(path.resolve(p));
    return named(parent, FOLDER_NAME) || (named(parent, 'data') && named(path.dirname(parent), FOLDER_NAME));
  };
  const out = { ...note };
  for (const key of ['folder', 'moveTo']) if (!whole(out[key])) delete out[key];
  // (a move starts from the folder the note names: only the first one, from before there was a choice, has none)
  if (!out.folder) delete out.moveTo;
  const m = out.moving;
  if (!m || typeof m !== 'object' || !whole(m.from) || !whole(m.to) || !(m.legacy || out.folder)) delete out.moving;
  // the folders made for a move: a list of whole paths
  const made = (list) => (Array.isArray(list) ? list.filter(whole) : []);
  if (made(out.made).length) out.made = made(out.made);
  else delete out.made;
  if (out.moving) {
    const { made: list, ...rest } = out.moving;
    out.moving = { ...rest, ...(made(list).length && { made: made(list) }) };
  }
  const clear = Array.isArray(out.clear) ? out.clear.filter(own) : [];
  if (clear.length) out.clear = clear;
  else delete out.clear;
  // the folders the player kept after the warning that others can change them (launcher/folder-risk.cjs)
  const kept = Array.isArray(out.riskOk) ? out.riskOk.filter(whole).slice(-5) : [];
  if (kept.length) out.riskOk = kept;
  else delete out.riskOk;
  return out;
}

/**
 * The folders made for a move: the tracker's folder there with its data folder, and those Settings made above it
 * (the note's `made`; only folders the tracker's folder is in count).
 */
function madeFor(moving) {
  const above = (moving.made || []).filter((d) => typeof d === 'string' && inside(moving.to, d) && !samePath(moving.to, d));
  return [path.join(moving.to, 'data'), moving.to, ...above];
}

/**
 * Removes the folders that held what a move left behind, once they are empty: a tracker's old data folder, and its
 * old folder. `kept` (the tracker's folder now) stays.
 */
function dropShells(gone, kept) {
  for (const p of gone) {
    let d = path.dirname(p);
    for (let i = 0; i < 2 && !samePath(d, kept); i++) {
      dropEmpty([d]);
      if (path.basename(d).toLowerCase() === FOLDER_NAME.toLowerCase()) break;
      d = path.dirname(d);
    }
  }
}

// Why a folder can't be the tracker's, each as a sentence for the user, or null. The launcher asks them all of the
// folder picked at the first start (homeProblem); Settings asks them among its own (server/storage.mjs).
/** It must be given as a whole path. */
const notWhole = (home) => picker.wholeProblem(home);
/** The folder it is made in must leave room for the tracker's own files below it (Windows stops at 260 characters). */
const tooDeep = (home) => picker.lengthProblem(path.dirname(home));
// What a folder of the tracker's holds (its data, its program's files, the window's data, the exe's own).
const OWN_FILES = new Set(['data', 'app', 'webview2', 'window', 'RumbleTracker.exe', 'RumbleTracker.exe.old',
  'RumbleTracker.exe.failed'].map((n) => n.toLowerCase()));
/**
 * A folder with a file of someone else's in it can't be the tracker's folder: Uninstall removes that folder with all
 * that is in it. An empty one is fine, and so is one that holds only what a tracker keeps there.
 */
const notOurs = (home) => {
  let names = [];
  try {
    names = fs.readdirSync(home);
  } catch {
    // not there yet
  }
  return names.some((n) => !OWN_FILES.has(n.toLowerCase()))
    ? `${home} already has files in it that are not the tracker's. Pick another folder, or empty that one.` : null;
};
/** It can't be, or be in, the folder of the note that says where the tracker's folder is. */
const holdsNote = (home, noteDir) => (samePath(home, noteDir) || inside(home, noteDir)
  ? 'The tracker uses that folder itself. Pick another.' : null);
/** The tracker must be able to write to it. The folder is made for the try, and stays when it could be written to. */
function cantWrite(home) {
  const made = notThere(home);
  try {
    fs.mkdirSync(home, { recursive: true });
    const probe = path.join(home, `.write-${process.pid}`);
    fs.writeFileSync(probe, '');
    fs.rmSync(probe);
  } catch (e) {
    dropEmpty(made); // the folders made for the try do not stay
    return 'The tracker can\'t write to that folder. Pick one in your Documents, or on another drive.';
  }
  return null;
}
/**
 * Whether the tracker's files can move into the folder `picked` (a move asked for in Settings). `current` is
 * { folder, note }: where the files are now, and the path of the launcher's note. It answers { problem } with a
 * sentence for the player, or { home, made, undo }: the tracker's folder there, the folders made to try it, and the
 * function that takes them away again when the move is not set up after all.
 */
function checkTarget(picked, current) {
  const given = String(picked || '').trim();
  if (notWhole(given)) return { problem: notWhole(given) };
  const home = homeIn(given);
  if (tooDeep(home)) return { problem: tooDeep(home) };
  const noteDir = path.dirname(current.note);
  if (samePath(home, current.folder)) return { problem: "The tracker's files are already there." };
  if (inside(home, current.folder) || inside(current.folder, home)) {
    return { problem: 'Pick a folder outside the one the files are in now.' };
  }
  if (holdsNote(home, noteDir)) return { problem: holdsNote(home, noteDir) };
  let files = [];
  try {
    files = fs.readdirSync(home);
  } catch {
    // not there yet: nothing in it
  }
  if (files.length) return { problem: `${home} already has files in it. Pick another folder, or empty that one.` };
  const made = notThere(home);
  const problem = cantWrite(home);
  if (problem) return { problem };
  return { home, made, undo: () => dropEmpty(made) };
}
/** Why the tracker's folder can't be `home`, or null: it must be a folder the tracker can write to. */
const homeProblem = (home, noteDir) => notWhole(home) || tooDeep(home) || holdsNote(home, noteDir) || notOurs(home) || cantWrite(home);

// Finding the folder at a start (locate): the launcher's talk with the user about where the files are, and the move.
// What it shows and writes is handed in, as `the`:
//   noteDir      the folder of the note (location.json), which held the data before there was a choice
//   defaultHome  the tracker's folder in the usual place, where the window's data was before there was a choice
//   suggest      the folder the question of where the files go starts in
//   ask(kind, head, text, more)  shows a pop-up and resolves to what was pressed (launcher/popup.cjs, show)
//   wait(head, text)             shows the pop-up that asks to wait, and returns { close }
//   say(line)                    a line for the log
//   useOldLog(file)              the log from before there was a choice goes on being used
//   now()                        the time (for the names of what is set aside)

/**
 * Asks where the tracker should keep its files, until the answer is a folder it can use. Resolves to the tracker's
 * own folder there, or null when the user pressed Cancel. `made` is given the folders that were made for it: the
 * tracker's own, and those above it that were not there.
 */
async function askFolder(the, existing, made = [], kept = []) {
  let folder = the.suggest;
  let problem = '';
  for (;;) {
    const text = `The tracker makes a folder of its own named ${FOLDER_NAME} `
      + 'in the folder you pick, and keeps everything in it: your data, what it reads from the game and its own program '
      + `files.${existing ? ' The files it has now are moved there.' : ''} You can change this later in Settings.`;
    const out = await the.ask('ask', 'Where should the tracker keep its files?', text,
      { RT_FOLDER: folder, RT_PROBLEM: problem });
    if (!out.startsWith('ok')) return null;
    folder = out.slice(2).trim();
    const home = folder && path.isAbsolute(folder) ? homeIn(folder) : folder;
    const missing = folder && path.isAbsolute(folder) ? notThere(home) : [];
    problem = folder ? homeProblem(home, the.noteDir) : 'Pick a folder.';
    if (!problem) {
      // (a folder others can change is warned of: the player picks another, or keeps it)
      const warning = the.risk ? await the.risk(home) : null;
      if (warning && await the.ask('message', risk.HEAD, warning, { RT_BUTTONS: risk.BUTTONS }) !== 'ok 1') {
        dropEmpty(missing);
        continue;
      }
      if (warning) kept.push(home);
      made.push(...missing);
      return home;
    }
  }
}

/**
 * Moves the tracker's files as the note says, behind a window that asks to wait: everything is copied first, then the
 * note names the new folder, and only then do the files go from where they were. So a move that fails or is cut off
 * leaves them whole in one place: where they were while copying, and in the new folder from then on (what is left of
 * the old ones is in the note's `clear`, and goes at a later start). Returns the note that holds now, and why the
 * move failed, if it did.
 */
function relocate(the, note) {
  const { moving } = note;
  const file = path.join(the.noteDir, 'location.json');
  const gb = (bytes) => (bytes / 2 ** 30).toFixed(1);
  const before = stillToClear(note.clear, moving.to);
  const kept = note.riskOk ? { riskOk: note.riskOk } : {};
  const back = moving.legacy ? {} : { folder: note.folder, ...(before.length && { clear: before }), ...kept };
  let list = [];
  // What a move that is not done leaves no trace of: the copies (also those of an earlier try that was cut off) and
  // the folders made for it. A folder in use there that is not made ready yet holds another tracker's files, not
  // copies, so nothing in it goes.
  const undo = () => {
    if (!moving.legacy || moving.prepared) dropCopies(list);
    dropEmpty(madeFor(moving));
  };
  try {
    list = moveList(movePairs(moving, the.noteDir));
    const { needed, free } = roomFor(list);
    // (the room is looked at before a folder in use there is touched)
    if (free != null && needed > free) {
      undo();
      return { note: back, failed: `The files need ${gb(needed)} GB, and only ${gb(free)} GB is free there. Pick a folder on `
        + 'a drive with more room.' };
    }
    // a folder that is in use where the files go is made ready once, before anything of ours is in it
    if (moving.legacy && !moving.prepared) {
      if (inUse(moving.to)) {
        const kept = takeOver(moving.to, true, { keepHome: samePath(moving.to, moving.from), now: the.now() });
        if (kept) the.say(`The data found in ${moving.to} was set aside as ${kept}`);
      }
      moving.prepared = true;
    }
    writeNote(file, note); // (a move cut off while copying is done again at the next start)
  } catch (e) {
    // (a file that can't be read, or a folder there that can't be made ready: the move is not begun)
    the.say(`The move to ${moving.to} could not begin: ${e.message}`);
    undo();
    return { note: back, failed: 'A file couldn\'t be read, or the new folder couldn\'t be made ready. Close other '
      + 'programs and try again, or pick another folder.' };
  }
  const waiting = the.wait('Moving the tracker\'s files', 'This can take a few minutes.');
  try {
    let old;
    try {
      old = copyAll(list);
    } catch (e) {
      the.say(`Copying the files to ${moving.to} failed: ${e.message}`);
      undo();
      // (why is in the log, above)
      return { note: back, failed: 'A file couldn\'t be copied, perhaps because another program has it open. Close '
        + 'other programs and try again.' };
    }
    // (an earlier version kept its window's helpers in the usual place: they go, wherever the files went)
    const moved = { folder: moving.to,
      clear: [...before, ...old, ...(moving.legacy ? [path.join(the.defaultHome, 'window')] : [])], ...kept };
    writeNote(file, moved);
    return { note: cleared(the, moved, moving.from) };
  } finally {
    waiting.close();
  }
}

/**
 * Removes what a move left behind (the note's `clear`), and the folders it was in once they are empty. Returns the
 * note without what is gone.
 */
function cleared(the, note, from) {
  const all = note.clear || [];
  const left = clearOld(all);
  if (from) tidyOld(from, note.folder);
  dropShells(all.filter((p) => !left.includes(p)), note.folder);
  const { clear, ...rest } = note;
  const next = left.length ? { ...rest, clear: left } : rest;
  if (left.length) the.say(`Still to remove, as they are in use: ${left.join(', ')}`);
  return next;
}

/**
 * The tracker's folder is not there (its disk is not connected, or it was moved, renamed or deleted): tries again, has
 * a folder picked (the same one again starts empty in it), or gives up (null).
 */
async function unreachable(the, folder) {
  for (;;) {
    const said = await the.ask('message', 'The tracker\'s folder can\'t be reached',
      `The tracker keeps its files in ${folder}, and that folder is not there now. If its disk is not connected, `
      + 'connect it and try again. If the folder was moved or renamed, put it back and try again.\n\n'
      + 'If you pick another folder, the tracker uses the files it finds there, or starts empty. Nothing in the old '
      + 'place is changed.',
      { RT_BUTTONS: 'Try again|Pick a folder|Quit' });
    if (said === 'ok 0') {
      if (reachable(folder)) return folder;
    } else if (said === 'ok 1') {
      const to = await askFolder(the, false);
      if (to) return to;
    } else return null;
  }
}

/**
 * Finds the tracker's folder: as noted, or asked for on the first start (and on the first start since there is a
 * choice, when the files it has are moved). A move asked for in Settings is done here, before anything uses the
 * files. Resolves to { folder }: the tracker's folder, or null when the tracker should not start, then with `stop`
 * when there is something to tell the user first.
 */
async function locate({ now = () => new Date(), ...given }) {
  const the = { now, ...given };
  const file = path.join(the.noteDir, 'location.json');
  let note = soundNote(readNote(file));
  // (a first move that was cut off goes on without the question, and has the same log)
  if (note.moving?.legacy) the.useOldLog(path.join(the.noteDir, 'tracker.log'));
  if (!note.folder && !note.moving) {
    // files from before there was a choice: the data folder was the note's own folder
    const legacy = fs.existsSync(the.noteDir) && fs.readdirSync(the.noteDir).some((n) => !n.startsWith('location.json'));
    if (legacy) the.useOldLog(path.join(the.noteDir, 'tracker.log'));
    const made = [];
    const kept = [];
    const to = await askFolder(the, legacy, made, kept);
    if (!to) {
      return { folder: null, stop: 'The tracker did not start, because no folder was picked. Nothing was made or changed. '
        + 'Start RumbleTracker.exe again to pick one.' };
    }
    // (`made`: the folders made for the pick, which go again if the move can't be done)
    if (legacy) {
      note = { moving: { legacy: true, from: the.defaultHome, to, ...(made.length && { made }) },
        ...(kept.length && { riskOk: kept }) };
    } else {
      // a tracker's folder found there is used, with what the tracker makes again by itself made fresh
      if (inUse(to)) takeOver(to, false);
      note = { folder: to, ...(kept.length && { riskOk: kept }) };
    }
  } else if (note.folder && !reachable(note.folder)) {
    const to = await unreachable(the, note.folder);
    if (!to) return { folder: null };
    if (!samePath(to, note.folder)) {
      if (inUse(to)) takeOver(to, false);
      note = { folder: to };
    }
  }
  if (note.moveTo) {
    const { moveTo, made, ...rest } = note;
    note = samePath(moveTo, note.folder) ? rest : { ...rest, moving: { from: note.folder, to: moveTo, ...(made && { made }) } };
  }
  let failed = null;
  if (note.moving) {
    const { moving } = note;
    ({ note, failed } = relocate(the, note));
    if (failed && moving.legacy) {
      // as before the question: it is asked again at the next start
      fs.rmSync(file, { force: true });
      return { folder: null, stop: `The tracker's files could not be moved to ${moving.to}. ${failed}\n\nThey are where `
        + 'they were. Start the tracker again to pick a folder.' };
    }
  } else if (note.clear) note = cleared(the, note);
  writeNote(file, note);
  if (failed) {
    the.say(`The files stay in ${note.folder}`);
    await the.ask('message', 'The files were not moved', `${failed}\n\nThey are where they were, in ${note.folder}.`);
  }
  return { folder: note.folder };
}

/**
 * After a start: warns once that the tracker's folder `home` is one others can change (launcher/folder-risk.cjs,
 * through `the.risk(home)`), unless the player kept it before. "Use it anyway" is noted, and the warning does not
 * come again for that folder. "Pick another folder" asks for one and notes the move, which a restart does. Resolves to
 * 'move' then (the launcher restarts), else to 'fine', 'kept', or 'later' (closed: it comes again at the next start).
 */
async function warnIfShared(the, home) {
  const file = path.join(the.noteDir, 'location.json');
  const note = soundNote(readNote(file));
  if (!note.folder || !samePath(note.folder, home) || note.moveTo || note.moving) return 'fine';
  if ((note.riskOk || []).some((p) => samePath(p, home))) return 'kept';
  const warning = await the.risk(home);
  if (!warning) return 'fine';
  const out = await the.ask('message', risk.HEAD, warning, { RT_BUTTONS: risk.BUTTONS });
  // (read again: a move may have been noted in Settings meanwhile)
  const now = soundNote(readNote(file));
  if (out === 'ok 1') {
    writeNote(file, { ...now, riskOk: [...(now.riskOk || []), home] });
    return 'kept';
  }
  if (out !== 'ok 0' || now.moveTo) return 'later';
  const text = `The tracker makes a folder of its own named ${FOLDER_NAME} in the folder you pick, and moves its files `
    + 'there. It restarts to do that.';
  for (let folder = the.suggest, problem = ''; ;) {
    const asked = await the.ask('ask', 'Where should the tracker keep its files?', text,
      { RT_FOLDER: folder, RT_PROBLEM: problem });
    if (!asked.startsWith('ok')) return 'later';
    folder = asked.slice(2).trim();
    const target = checkTarget(folder, { folder: home, note: file });
    if (target.problem) {
      problem = target.problem;
      continue;
    }
    const again = await the.risk(target.home);
    if (again && await the.ask('message', risk.HEAD, again, { RT_BUTTONS: risk.BUTTONS }) !== 'ok 1') {
      target.undo();
      problem = '';
      continue;
    }
    const latest = soundNote(readNote(file));
    writeNote(file, { ...latest, moveTo: target.home, ...(target.made.length && { made: target.made }),
      ...(again && { riskOk: [...(latest.riskOk || []), target.home] }) });
    return 'move';
  }
}

// What the launcher uses (FOLDER_NAME, locate, warnIfShared), and what the server uses too (server/storage.mjs):
// homeIn, and checkTarget for a move asked for in Settings. The rest is reached through locate.
module.exports = { FOLDER_NAME, locate, warnIfShared, homeIn, checkTarget, readNote };
