// The user's own folders that Explorer keeps at hand: Desktop, Documents, Downloads and so on. Windows notes where each
// is (a user can move them, and OneDrive does), so they are read from there, not guessed from the user's folder.
import path from 'node:path';
import os from 'node:os';
import { stat } from 'node:fs/promises';
import { regQuery } from './registry.mjs';
// Which they are, and in what order (the pickers' rules)
import picker from '../../../desktop/picker.cjs';

const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';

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
  return picker.PLACES.map(({ key, name, usual }) => {
    const filled = (noted.get(key.toLowerCase()) || '').replace(/%([^%]+)%/g, (all, n) => names.get(n.toLowerCase()) ?? all);
    const whole = filled && path.win32.isAbsolute(filled) && !filled.includes('%');
    return { name, path: path.win32.normalize(whole ? filled : path.win32.join(home, usual)) };
  });
}

/**
 * The places that are there or not, as [{ name, path }], read from the registry key `key` (the tests give one of
 * their own).
 */
export async function readPlaces(key = KEY, env = process.env, home = os.homedir()) {
  const r = await regQuery([key]);
  return parsePlaces(r.ok ? r.out : '', env, home);
}

let found = null; // asked of Windows once: the places don't move while the tracker runs
/** The places that are there, as [{ name, path }]. */
export function places() {
  found ||= readPlaces().then(async (all) => {
    const there = await Promise.all(all.map((p) => stat(p.path).then((s) => s.isDirectory(), () => false)));
    return all.filter((_, i) => there[i]);
  });
  return found;
}
