// The licence texts of the tracker and of what the exe carries, for Settings to show. In the exe they are in the app's
// files (licences/, packed by tools/build-release.mjs from the list in tools/release-parts.mjs, so they are the ones of
// this version). From source there is no such folder: the notice and the licences the repository holds are shown.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const MAX_FILE = 512 * 1024; // (the longest licence is a few dozen KB)
// where the repository holds them, by the name the exe's list gives them
const FROM_SOURCE = [['NOTICE.md', 'NOTICE.md'], ['LICENSE.txt', 'LICENSE'], ['THIRD-PARTY-NOTICES/Node.js-LICENSE.txt',
  'desktop/node-LICENSE.txt'], ['THIRD-PARTY-NOTICES/Font-LilitaOne-OFL.txt', 'web/fonts/OFL-LilitaOne.txt'],
['THIRD-PARTY-NOTICES/Font-Nunito-OFL.txt', 'web/fonts/OFL-Nunito.txt']];

/** The names first the tracker's own, then the others in plain order. */
const order = (names) => [...names].sort((a, b) => {
  const rank = (n) => (n === 'NOTICE.md' ? 0 : n === 'LICENSE.txt' ? 1 : 2);
  return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);
});

async function walk(dir, prefix = '') {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.isDirectory()) out.push(...await walk(path.join(dir, e.name), `${prefix}${e.name}/`));
    else if (e.isFile()) out.push(`${prefix}${e.name}`);
  }
  return out;
}

/** The licence texts as [{ name, text }]: the notice first, then the tracker's licence, then each component's. */
export async function readLicences(root) {
  const folder = path.join(root, 'licences');
  const found = await walk(folder).catch(() => null);
  const list = found ? order(found).map((name) => [name, path.join(folder, ...name.split('/'))])
    : FROM_SOURCE.map(([name, rel]) => [name, path.join(root, ...rel.split('/'))]);
  const out = [];
  for (const [name, file] of list) {
    const text = await readFile(file, 'utf8').catch(() => null);
    if (text !== null) out.push({ name, text: text.slice(0, MAX_FILE) });
  }
  return out;
}
