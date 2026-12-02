// The software the build pins, read from the files that hold the pins (so nothing is kept in step by hand): Node.js,
// Python and its packages, and the WebView2 libraries. check-pins.mjs asks what newer versions there are.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const pin = (file, re) => {
  const m = re.exec(read(file));
  if (!m) throw new Error(`no pin found in ${file}`);
  return m[1];
};

/** [{ what, file, version }]: each pin, and the file it is in. */
export function readPins() {
  const python = read('tools/fetch-python.mjs');
  return [
    { what: 'Node.js', file: '.github/workflows/release.yml', version: pin('.github/workflows/release.yml', /node-version: '([\d.]+)'/) },
    { what: 'Python', file: 'tools/fetch-python.mjs', version: pin('tools/fetch-python.mjs', /const VERSION = '([\d.]+)'/) },
    ...[...python.matchAll(/'([A-Za-z0-9_.-]+)==([\d.]+)'/g)].map((m) => ({ what: m[1], file: 'tools/fetch-python.mjs', version: m[2] })),
    { what: 'WebView2 libraries', file: 'tools/fetch-webview2.ps1', version: pin('tools/fetch-webview2.ps1', /\$version = '([\d.]+)'/) },
  ];
}
