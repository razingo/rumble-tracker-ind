// The folders of this PC, for picking one on the page (web/scripts/folder-picker.js) and on the page shown while the
// game is not found (gamedata.mjs). Only folders are named, never the files in them.
import path from 'node:path';
import { readdir, mkdir } from 'node:fs/promises';

// Windows' own folders at the top of a disk, which nobody keeps a game or the tracker in
const NOT_SHOWN = /^(\$.*|System Volume Information|Recovery|Config\.Msi)$/i;
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
// what Windows takes in a folder's name
const BAD_NAME = /[\\/:*?"<>|\u0000-\u001f]|^\.{1,2}$|[. ]$/;
export const FOLDER_NAME_MAX = 100;

/**
 * What the picker shows for `dir`: { path, parent, folders: [{ name, path }], places: [{ name, path }] }, the folders
 * by name. An empty `dir` gives the disks, with an empty path and no parent; a disk's parent is that list (''). The
 * places are the user's own folders to go to from anywhere (Desktop, Documents, Downloads, ...). `system` is the
 * platform, for its roots() and places(). Throws with a sentence for the user when the folder can't be listed.
 */
export async function listFolders(dir, system) {
  const given = String(dir || '').trim();
  const places = await system.places();
  if (!given) {
    return { path: '', parent: null, folders: (await system.roots()).map((root) => ({ name: root, path: root })), places };
  }
  if (!path.isAbsolute(given)) throw new Error('Give the whole path of a folder, such as D:\\Games.');
  const at = path.resolve(given);
  let entries;
  try {
    entries = await readdir(at, { withFileTypes: true });
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') throw new Error(`There is no folder ${at}.`);
    throw new Error(`Windows does not let the tracker look into ${at} (${e.code || e.message}).`);
  }
  // (a link to a folder is left out: Windows keeps some at the top of a disk that lead nowhere a user may go)
  const names = entries.filter((e) => e.isDirectory() && !NOT_SHOWN.test(e.name)).map((e) => e.name).sort(byName.compare);
  const up = path.dirname(at);
  return { path: at, parent: up === at ? '' : up, folders: names.map((name) => ({ name, path: path.join(at, name) })), places };
}

/** Makes a folder named `name` in `dir` and returns its path. Throws with a sentence for the user when it can't. */
export async function makeFolder(dir, name) {
  const given = String(dir || '').trim(), wanted = String(name || '').trim();
  if (!given || !path.isAbsolute(given)) throw new Error('Open the folder the new one goes into first.');
  if (!wanted) throw new Error('Give the new folder a name.');
  if (wanted.length > FOLDER_NAME_MAX) throw new Error(`A folder's name can have ${FOLDER_NAME_MAX} characters at most.`);
  if (BAD_NAME.test(wanted)) throw new Error('A folder\'s name can\'t have \\ / : * ? " < > | in it, or end with a dot.');
  const made = path.join(path.resolve(given), wanted);
  try {
    await mkdir(made);
  } catch (e) {
    if (e.code === 'EEXIST') throw new Error(`There is a ${wanted} in that folder already.`);
    throw new Error(`The folder could not be made there (${e.code || e.message}).`);
  }
  return made;
}
