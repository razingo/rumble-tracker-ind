// The pins the build keeps (tools/pins.mjs): each is found in the file that holds it, so the monthly check of newer
// versions (tools/check-pins.mjs) has something to compare, and a change to how a file writes its pin is noticed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { readPins, pinsOf } from '../tools/pins.mjs';
import { own } from './helpers.mjs';

test('Node.js, Python, its packages and the WebView2 libraries are each pinned to a version', () => {
  const pins = readPins();
  for (const { what, version } of pins) assert.match(version, /^\d+(\.\d+)+$/, what);
  const names = pins.map((p) => p.what);
  for (const what of ['Node.js', 'Python', 'WebView2 libraries']) assert.ok(names.includes(what), what);
  assert.ok(pins.filter((p) => p.file === 'tools/fetch-python.mjs').length > 2, 'Python and at least one of its packages');
  assert.equal(new Set(names).size, names.length, 'each once');
});

test('every workflow that sets up Node.js reads .node-version, and the test matrix has it beside the oldest supported', () => {
  const pinned = readPins().find((p) => p.what === 'Node.js').version;
  let fromFile = 0;
  for (const file of readdirSync(own('.github/workflows')).filter((f) => f.endsWith('.yml'))) {
    const text = readFileSync(own(`.github/workflows/${file}`), 'utf8');
    assert.doesNotMatch(text, /node-version: '/, `${file}: no version of its own`);
    fromFile += [...text.matchAll(/node-version-file: \.node-version/g)].length;
    // (the matrix keeps its versions written out: the required checks are named after them)
    for (const m of text.matchAll(/node: \[([^\]]*)\]/g)) assert.ok(m[1].includes(`'${pinned}'`), `${file}: the matrix has ${pinned}`);
  }
  assert.ok(fromFile >= 3, 'the workflows that set up Node.js were found');
});

test('the fetch steps leave a marker with their pins, which the build checks', () => {
  assert.deepEqual(Object.keys(pinsOf('tools/fetch-webview2.ps1')), ['WebView2 libraries']);
  assert.ok(Object.keys(pinsOf('tools/fetch-python.mjs')).includes('Python'));
  assert.match(readFileSync(own('tools/fetch-python.mjs'), 'utf8'), /PINS_MARKER\), JSON\.stringify\(pinsOf\(/);
  assert.match(readFileSync(own('tools/fetch-webview2.ps1'), 'utf8'), /'WebView2 libraries' = \$version/);
  assert.match(readFileSync(own('tools/build-release.mjs'), 'utf8'), /checkMarker\(/);
});

test('what the release downloads is held to a SHA-256: Node.js, Python\'s packages, and the signing is a job of its own', () => {
  const wanted = readPins().filter((p) => p.file === 'tools/fetch-python.mjs' && p.what !== 'Python');
  const listed = ['tools/python-wheels.txt', 'tools/python-source.txt'].map((f) => readFileSync(own(f), 'utf8')).join('\n');
  for (const { what, version } of wanted) {
    const norm = (t) => t.toLowerCase().replace(/[-_.]+/g, '-');
    const block = listed.split(/\n(?=\S)/).find((l) => norm(l).startsWith(norm(`${what}==${version} `)));
    assert.ok(block && /--hash=sha256:[0-9a-f]{64}/.test(block), `${what} ${version} has its hashes listed`);
  }
  const release = readFileSync(own('.github/workflows/release.yml'), 'utf8');
  assert.match(release, /\$want = '[0-9a-f]{64}'/, 'the node.exe is checked');
  const job = (name) => release.slice(release.indexOf(`\n  ${name}:\n`) + name.length + 5).split(/\n  \w[\w-]*:\n/)[0];
  assert.doesNotMatch(job('build'), /id-token|attestations: write/, 'the job that runs the build tools can not sign');
  assert.match(job('attest'), /id-token: write/);
  assert.doesNotMatch(job('attest'), /checkout|npm /, 'the job that signs runs nothing from the repository');
});

test('the one package published as source is copied from its hash-checked file, and no build tool runs for it', () => {
  const fetched = readFileSync(own('tools/fetch-python.mjs'), 'utf8');
  assert.match(fetched, /for \(const spec of FROM_SOURCE\) await fromSource\(spec\)/);
  assert.doesNotMatch(fetched, /install\([^)]*python-source/, 'pip does not build it');
  assert.match(readFileSync(own('tools/python-source.txt'), 'utf8'), /^tpk_ar==[\d.]+ \\\n\s+--hash=sha256:[0-9a-f]{64}/m);
});
