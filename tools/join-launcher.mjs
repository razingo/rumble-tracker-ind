// Joins the launcher and its parts into one file. An exe (a Node.js single executable) starts from one script and can
// require nothing but Node's own modules, so tools/build-release.mjs embeds what this makes. From source the parts are
// ordinary CommonJS files: desktop/launcher.cjs requires them by path ('./launcher/folder.cjs'), and so do the tests.
//
// Only requires written as require('./…') or require('../…') with the path in quotes are followed. Each part is put
// into the file as a function and runs when it is first required, as a file would.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const LOCAL = /\brequire\((['"])(\.\.?\/[^'"]+)\1\)/g;

/** The text of `entry` with every file it requires by path, and those they require, in it. */
export function joinLauncher(entry) {
  const root = path.dirname(path.resolve(entry));
  const parts = new Map(); // name (its path from the entry's folder) -> source
  /** A file's source, with its requires by path turned into requires of parts. */
  function read(file) {
    const from = path.dirname(file);
    return readFileSync(file, 'utf8').replace(LOCAL, (_, quote, to) => {
      const target = path.resolve(from, to);
      const name = path.relative(root, target).split(path.sep).join('/');
      if (!parts.has(name)) {
        parts.set(name, null); // (a part that requires this one meanwhile finds it on the list)
        parts.set(name, read(target));
      }
      return `__part(${JSON.stringify(name)})`;
    });
  }
  const main = read(path.resolve(entry));
  if (!parts.size) return main;
  const functions = [...parts].map(([name, source]) =>
    `${JSON.stringify(name)}: function (module, exports, require) {\n${source}\n},`);
  return `'use strict';
// Put together by tools/join-launcher.mjs: the launcher's parts first, then desktop/${path.basename(entry)}.
const __parts = {
${functions.join('\n')}
};
const __loaded = {};
function __part(name) {
  if (!__loaded[name]) {
    __loaded[name] = { exports: {} };
    __parts[name](__loaded[name], __loaded[name].exports, require);
  }
  return __loaded[name].exports;
}

${main}`;
}
