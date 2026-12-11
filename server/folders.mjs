// The folders of this PC, for picking one on the page (web/scripts/folder-picker.js) and on the page shown while the
// game is not found (gamedata.mjs). Only folders are named, never the files in them. What is listed, what a new
// folder may be called and what is said are the pickers' rules (desktop/picker.cjs), which the launcher's own picker
// keeps to as well.
import path from 'node:path';
import { readdir, mkdir } from 'node:fs/promises';
import picker from '../desktop/picker.cjs';

const { WORDS, say } = picker;
const NOT_SHOWN = new RegExp(picker.NOT_SHOWN, 'i');
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const BAD_NAME = new RegExp(picker.BAD_NAME);
export const FOLDER_NAME_MAX = picker.NAME_MAX;

/**
 * What the picker shows for `dir`: { path, parent, folders: [{ name, path }], places: [{ name, path }] }, the folders
 * by name, and what the tracker's own folder would meet in it: `notes` has a sentence each for OneDrive and for a path
 * too deep for the tracker's files, or null (`system.env` is where OneDrive is told, the environment unless a test
 * gives one). An empty `dir` gives the disks, with an empty path and no parent; a disk's parent is that list (''). The
 * places are the user's own folders to go to from anywhere (Desktop, Documents, Downloads, ...). `system` is the
 * platform, for its roots() and places(). Throws with a sentence for the user when the folder can't be listed.
 */
export async function listFolders(dir, system) {
  const given = String(dir || '').trim();
  const places = await system.places();
  if (!given) {
    return { path: '', parent: null, folders: (await system.roots()).map((root) => ({ name: root, path: root })), places,
      notes: { cloud: null, tooLong: null } };
  }
  const why = picker.wholeProblem(given);
  if (why) throw new Error(why);
  const at = path.resolve(given);
  let entries;
  try {
    entries = await readdir(at, { withFileTypes: true });
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') throw new Error(say(WORDS.noFolder, { path: at }));
    throw new Error(say(WORDS.cantLook, { path: at, why: e.code || e.message }));
  }
  // (a link to a folder is left out: Windows keeps some at the top of a disk that lead nowhere a user may go)
  const names = entries.filter((e) => e.isDirectory() && !NOT_SHOWN.test(e.name)).map((e) => e.name).sort(byName.compare);
  const up = path.dirname(at);
  const notes = { cloud: picker.cloudNote(at, system.env || process.env), tooLong: picker.lengthProblem(at) };
  return { path: at, parent: up === at ? '' : up, folders: names.map((name) => ({ name, path: path.join(at, name) })), places, notes };
}

/** Makes a folder named `name` in `dir` and returns its path. Throws with a sentence for the user when it can't. */
export async function makeFolder(dir, name) {
  const given = String(dir || '').trim(), wanted = String(name || '').trim();
  if (!given || !path.isAbsolute(given)) throw new Error(WORDS.openFirst);
  const problem = picker.wholeProblem(given);
  if (problem) throw new Error(problem);
  if (!wanted) throw new Error(WORDS.noName);
  if (wanted.length > FOLDER_NAME_MAX) throw new Error(say(WORDS.longName, { max: FOLDER_NAME_MAX }));
  if (BAD_NAME.test(wanted)) throw new Error(WORDS.badName);
  const made = path.join(path.resolve(given), wanted);
  try {
    await mkdir(made);
  } catch (e) {
    if (e.code === 'EEXIST') throw new Error(say(WORDS.exists, { name: wanted }));
    throw new Error(say(WORDS.cantMake, { why: e.code || e.message }));
  }
  return made;
}
