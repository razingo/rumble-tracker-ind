// The tracker's folder: where it is, the note of that, and what the launcher copies and removes when the folder is
// first picked or changed. A part of the launcher (desktop/launcher.cjs) that the tests load by itself, and the server
// too (server/storage.mjs), so it uses only fs and path.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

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

// A backup is one JSON file of this format (server/backup.mjs), with what the player entered and the history the save
// can't give back. PROFILE is what it holds, each in a file of that name in the data folder; the server keeps them
// under these names too (BACKUP_KEYS in server/userdata.mjs).
const BACKUP_FORMAT = 'rumble-tracker-backup';
const PROFILE = ['names', 'talents', 'army', 'armies', 'drafts', 'grid_history', 'pvp_history', 'notifications', 'plans',
  'progress', 'settings'];
// What the tracker makes again by itself: in its folder, and in the data folder.
const REMADE_HOME = ['app', 'webview2'];
const REMADE_DATA = ['gamedata', 'gamedata-build', 'state', 'update'];

/** The profile data in a data folder as a backup (server/backup.mjs), or null when there is none. */
function profileBackup(data, now = new Date()) {
  const files = {};
  for (const key of PROFILE) {
    try {
      const value = JSON.parse(fs.readFileSync(path.join(data, `${key}.json`), 'utf8'));
      if (value && typeof value === 'object') files[key] = value;
    } catch {
      // not there, or not readable
    }
  }
  if (!Object.keys(files).length) return null;
  // the version of what the files hold (server/migrations.mjs): data without a note of it is version 1
  let schema = 1;
  try {
    const noted = JSON.parse(fs.readFileSync(path.join(data, 'schema.json'), 'utf8')).schema;
    if (Number.isInteger(noted) && noted >= 1) schema = noted;
  } catch {
    // no note
  }
  return { format: BACKUP_FORMAT, version: 1, schema, created: now.toISOString(), data: files };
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
 * are whole paths, and of what it lists to remove only whole paths inside a folder named as the tracker's own count,
 * as when uninstalling (desktop/uninstall.ps1). Anything else is left out, so a note that names no folder is asked
 * about like a first start, and nothing outside the tracker's folders is ever removed.
 */
function soundNote(note) {
  if (!note || typeof note !== 'object' || Array.isArray(note)) return {};
  const whole = (p) => typeof p === 'string' && path.isAbsolute(p);
  const own = (p) => whole(p) && path.dirname(path.resolve(p)).toLowerCase().split(path.sep).includes(FOLDER_NAME.toLowerCase());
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
const notWhole = (home) => (path.isAbsolute(home) ? null : 'Give the whole path of a folder, such as D:\\Games.');
/** It can't be, or be in, the folder of the note that says where the tracker's folder is. */
const holdsNote = (home, noteDir) => (samePath(home, noteDir) || inside(home, noteDir)
  ? 'That folder holds the note of where the tracker\'s files are. Pick another.' : null);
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
    return `The tracker can't write to that folder (${e.code || e.message}).`;
  }
  return null;
}
/** Why the tracker's folder can't be `home`, or null: it must be a folder the tracker can write to. */
const homeProblem = (home, noteDir) => notWhole(home) || holdsNote(home, noteDir) || cantWrite(home);

module.exports = {
  FOLDER_NAME, homeIn, samePath, inside, readNote, writeNote, measure, remove, inUse, reachable, notThere, dropEmpty,
  PROFILE, REMADE_HOME, REMADE_DATA, profileBackup, PRE_EXISTING, takeOver, movePairs, moveList, copyEntry, copyAll,
  dropCopies, roomFor, clearOld, tidyOld, stillToClear, soundNote, madeFor, dropShells, notWhole, holdsNote, cantWrite,
  homeProblem, BACKUP_FORMAT,
};
