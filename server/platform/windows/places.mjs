// The user's own folders that Explorer keeps at hand: Desktop, Documents, Downloads and so on. Windows notes where each
// is (a user can move them, and OneDrive does), so they are read from there, not guessed from the user's folder.
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { REG } from './system.mjs';
import { SECOND } from '../../../web/scripts/lib/constants.js';

const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';
// The name Windows keeps each under, what it is called, and the folder it is in a user's folder unless moved.
const PLACES = [
  ['Desktop', 'Desktop', 'Desktop'],
  ['Personal', 'Documents', 'Documents'],
  ['{374DE290-123F-4565-9164-39C4925E467B}', 'Downloads', 'Downloads'],
  ['My Pictures', 'Pictures', 'Pictures'],
  ['My Music', 'Music', 'Music'],
  ['My Video', 'Videos', 'Videos'],
];

/**
 * The places as [{ name, path }], from what `reg query` printed for the key (its values as lines of name, type and
 * value, four spaces between them). %NAMES% in a value are filled in from `env`; a place Windows has no note of, or
 * one that is no whole path, is where it is at first, in `home`.
 */
export function parsePlaces(output, env, home) {
  const noted = new Map();
  for (const line of String(output || '').split(/\r?\n/)) {
    const [name, type, ...value] = line.trim().split('    ');
    if (type === 'REG_SZ' || type === 'REG_EXPAND_SZ') noted.set(name.toLowerCase(), value.join('    ').trim());
  }
  const names = new Map(Object.entries(env).map(([k, v]) => [k.toLowerCase(), v]));
  return PLACES.map(([key, name, usual]) => {
    const filled = (noted.get(key.toLowerCase()) || '').replace(/%([^%]+)%/g, (all, n) => names.get(n.toLowerCase()) ?? all);
    const whole = filled && path.win32.isAbsolute(filled) && !filled.includes('%');
    return { name, path: path.win32.normalize(whole ? filled : path.win32.join(home, usual)) };
  });
}

let found = null; // asked of Windows once: the places don't move while the tracker runs
/** The places that are there, as [{ name, path }]. */
export function places() {
  found ||= new Promise((resolve) => {
    execFile(REG, ['query', KEY], { windowsHide: true, timeout: 10 * SECOND }, (err, out) => resolve(err ? '' : out));
  }).then(async (out) => {
    const all = parsePlaces(out, process.env, os.homedir());
    const there = await Promise.all(all.map((p) => stat(p.path).then((s) => s.isDirectory(), () => false)));
    return all.filter((_, i) => there[i]);
  });
  return found;
}
