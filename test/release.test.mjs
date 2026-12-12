// The release build's parts (tools/release-parts.mjs): the zip writer, the exe's version details, the mark that
// makes it a program without a console window, and the lists of what goes into the exe and the zip. The build itself
// (tools/build-release.mjs) is not run here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync, crc32 } from 'node:zlib';
import { WEBVIEW2_LIBS, APP_FILES, builderFiles, ZIP_FILES, versionInfo, markAsGui, zip, peChecksum, setPeChecksum, peResources,
  NODE_MANIFEST_SHA256, plainOrder, LICENCE_FILES, licencePath } from '../tools/release-parts.mjs';
import { changesOf } from '../tools/release-notes.mjs';
import { createHash } from 'node:crypto';
import { TAR } from '../server/platform/windows/system.mjs';
import { EXE_NAME } from '../web/scripts/lib/constants.js';
import { windows, scratchDir } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Reads a zip back by its directory at the end: [[name, contents]]. */
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0 && end === buf.length - 22, 'the end record closes the file');
  const count = buf.readUInt16LE(end + 10);
  assert.equal(buf.readUInt16LE(end + 8), count);
  let at = buf.readUInt32LE(end + 16);
  assert.equal(at + buf.readUInt32LE(end + 12), end, 'the directory sits right before the end record');
  const out = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50);
    const [packed, size, nameLength, local] = [buf.readUInt32LE(at + 20), buf.readUInt32LE(at + 24), buf.readUInt16LE(at + 28),
      buf.readUInt32LE(at + 42)];
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
    assert.equal(buf.readUInt16LE(at + 8) & 0x0800, 0x0800, 'names are marked as UTF-8');
    // the file's own header says the same as the directory
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    assert.equal(buf.toString('utf8', local + 30, local + 30 + buf.readUInt16LE(local + 26)), name);
    assert.deepEqual([buf.readUInt32LE(local + 14), buf.readUInt32LE(local + 18), buf.readUInt32LE(local + 22)],
      [buf.readUInt32LE(at + 16), packed, size]);
    const data = inflateRawSync(buf.subarray(local + 30 + nameLength, local + 30 + nameLength + packed));
    assert.equal(data.length, size);
    assert.equal(crc32(data), buf.readUInt32LE(at + 16), `${name}: the checksum is of its contents`);
    out.push([name, data]);
    at += 46 + nameLength;
  }
  assert.equal(at, end);
  return out;
}

test('the zip writer makes a zip that reads back as what went in', () => {
  const big = Buffer.alloc(200000, 'the same line over and over\n');
  const entries = [['Folder/RumbleTracker.exe', Buffer.from([0, 1, 2, 255, 254])], ['Folder/README.md', Buffer.from('# Read me\n')],
    ['Folder/THIRD-PARTY-NOTICES/Żółw-LICENSE.txt', Buffer.from('zażółć gęślą jaźń')], ['Folder/empty.txt', Buffer.alloc(0)],
    ['Folder/big.txt', big]];
  const made = zip(entries, new Date(Date.UTC(2026, 4, 10, 13, 37, 42)));
  const back = unzip(made);
  assert.deepEqual(back.map(([name]) => name), entries.map(([name]) => name));
  for (const [i, [, data]] of back.entries()) assert.ok(data.equals(entries[i][1]), entries[i][0]);
  assert.ok(made.length < big.length / 10, 'the contents are packed');
  // the time the entries get: 10 May 2026, 13:37:42 UTC on any PC, as DOS keeps it (two-second steps)
  const first = made.readUInt32LE(made.length - 22 + 16);
  const [time, date] = [made.readUInt16LE(first + 12), made.readUInt16LE(first + 14)];
  assert.deepEqual([(date >> 9) + 1980, (date >> 5) & 15, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2], [2026, 5, 10, 13, 37,
    42]);
  assert.deepEqual(unzip(zip([])), []);
});

test('Windows reads the zip the writer makes', { skip: !windows && 'Windows only' }, () => {
  const { dir, at, read, cleanup } = scratchDir('rt-zip-');
  try {
    const file = at('made.zip');
    fs.writeFileSync(file, zip([['Top/a.txt', Buffer.from('alpha')], ['Top/Inner/b.bin', Buffer.from([1, 2, 3])]]));
    const listed = execFileSync(TAR, ['-tf', file], { encoding: 'utf8' }).trim().split(/\r?\n/);
    assert.deepEqual(listed, ['Top/a.txt', 'Top/Inner/b.bin']);
    execFileSync(TAR, ['-xf', file, '-C', dir]);
    assert.equal(read('Top', 'a.txt'), 'alpha');
    assert.deepEqual([...fs.readFileSync(at('Top', 'Inner', 'b.bin'))], [1, 2, 3]);
  } finally {
    cleanup();
  }
});

test('the exe\'s version details name the product and carry the version as numbers and as text', () => {
  const info = versionInfo('1.22.333', { ProductName: 'Rumble Collection Tracker', FileVersion: '1.22.333', CompanyName: 'razingo' });
  assert.equal(info.readUInt16LE(0), info.length, 'the whole block says how long it is');
  assert.equal(info.length % 4, 0);
  assert.equal(info.toString('utf16le', 6, 6 + 2 * 'VS_VERSION_INFO'.length), 'VS_VERSION_INFO');
  // the fixed part: its signature, then the file's and the product's version as four numbers each
  const fixed = info.indexOf(Buffer.from([0xbd, 0x04, 0xef, 0xfe]));
  assert.ok(fixed > 0 && fixed % 4 === 0, 'aligned to 32 bits');
  assert.equal(info.readUInt16LE(2), 52, 'the length of the fixed part');
  for (const at of [8, 16]) {
    assert.deepEqual([info.readUInt16LE(fixed + at + 2), info.readUInt16LE(fixed + at), info.readUInt16LE(fixed + at + 6),
      info.readUInt16LE(fixed + at + 4)], [1, 22, 333, 0]);
  }
  // the texts Windows shows, each under its name, in US English as Unicode
  const text = info.toString('utf16le');
  for (const part of ['StringFileInfo', '040904B0', 'ProductName', 'Rumble Collection Tracker', 'FileVersion', '1.22.333', 'CompanyName',
    'razingo', 'VarFileInfo', 'Translation']) assert.ok(text.includes(part), part);
  const translation = info.subarray(info.length - 4);
  assert.deepEqual([translation.readUInt16LE(0), translation.readUInt16LE(2)], [0x0409, 0x04b0]);
  // every block's own length stays inside the block around it (the first string's, for one)
  const name = info.indexOf(Buffer.from('ProductName\0', 'utf16le'));
  assert.equal(info.readUInt16LE(name - 4), 'Rumble Collection Tracker'.length + 1, 'a text\'s length is in characters, its end counted');
  assert.equal(info.readUInt16LE(name - 2), 1, 'and it is marked as text');
});

test('an exe is marked as a program without a console window, and anything else is refused', () => {
  const exe = Buffer.alloc(0x200);
  exe.writeUInt32LE(0x80, 0x3c); // where the PE header is
  exe.writeUInt32LE(0x4550, 0x80); // "PE\0\0"
  exe.writeUInt16LE(0x20b, 0x80 + 24); // a 64-bit program
  exe.writeUInt16LE(3, 0x80 + 24 + 68); // a console program, as Node is
  const before = Buffer.from(exe);
  assert.equal(markAsGui(exe), exe);
  assert.equal(exe.readUInt16LE(0x80 + 24 + 68), 2);
  before.writeUInt16LE(2, 0x80 + 24 + 68);
  assert.ok(exe.equals(before), 'nothing else is touched');
  const bit32 = Buffer.from(before);
  bit32.writeUInt16LE(0x10b, 0x80 + 24);
  assert.throws(() => markAsGui(bit32), /unexpected exe header/);
  for (const no of [Buffer.from('not a program'), Buffer.alloc(0), Buffer.alloc(0x200)]) assert.throws(() => markAsGui(no),
    /unexpected exe header/);
  const cut = Buffer.from(before.subarray(0, 0x80 + 30));
  assert.throws(() => markAsGui(cut), /unexpected exe header/, 'a header cut short');
});

test('what goes into the exe is listed, and what the lists name is in the repository', () => {
  for (const [rel, exts] of APP_FILES) {
    assert.ok(exts === null || Array.isArray(exts), rel);
    // (the WebView2 libraries are fetched before a build, and may not be here)
    if (rel.startsWith('desktop/webview2/')) continue;
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `${rel} is there`);
  }
  assert.deepEqual(WEBVIEW2_LIBS.map((lib) => `desktop/webview2/${lib}`).filter((rel) => !APP_FILES.some(([r]) => r === rel)), []);
  // every file of the launcher's that the server or the page's server-side loads is carried: an import that leaves
  // the server's and the page's folders must find its file in the exe
  const carried = (rel) => APP_FILES.some(([r, exts]) => rel === r || (rel.startsWith(`${r}/`) && (exts === null || exts.length === 0
    || exts.includes(path.extname(rel)))));
  const sources = (dir) => fs.readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.mjs')).map((e) => path.join(e.parentPath, e.name));
  for (const file of sources('server')) {
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/from '(\.\.?\/[^']+)'/g)) {
      const rel = path.relative(ROOT, path.resolve(path.dirname(file), m[1])).split(path.sep).join('/');
      if (rel.startsWith('tools/')) continue; // (the game-data builder, which builderFiles adds)
      assert.ok(carried(rel), `${rel}, which ${path.relative(ROOT, file)} loads, is in the exe`);
    }
  }
  // the game-data builder: its scripts and lists, all of its own Python, and neither its working folder nor
  // Python's leftovers
  assert.deepEqual(builderFiles(['build.mjs', 'seed', 'python', 'work', '__pycache__']), [
    ['tools/gamedata/build.mjs', ['.mjs', '.py', '.json']], ['tools/gamedata/seed', ['.mjs', '.py', '.json']],
    ['tools/gamedata/python', null]]);
});

test('the zip holds the exe, what to read, and a license for everything the exe carries', () => {
  const names = ZIP_FILES.map(([name]) => name);
  assert.equal(new Set(names).size, names.length, 'no name twice');
  assert.deepEqual(names.slice(0, 4), [EXE_NAME, 'README.md', 'LICENSE.txt', 'NOTICE.md']);
  assert.deepEqual(ZIP_FILES[0][1], { exe: true });
  for (const [name, from] of ZIP_FILES.slice(1)) {
    assert.equal(Object.keys(from).length, 1, `${name} comes from one place`);
    if (from.root && !from.root.includes('webview2')) assert.ok(fs.existsSync(path.join(ROOT, ...from.root)),
      `${from.root.join('/')} is there`);
    if (!from.root) assert.ok(name.startsWith('THIRD-PARTY-NOTICES/'), `${name} is a license of something carried`);
    if (from.package) assert.deepEqual(from.package.map((x) => typeof x), ['string', 'string']);
  }
  // Node.js, the window's libraries, the fonts, Python, and each package fetch-python installs
  const notices = names.filter((name) => name.startsWith('THIRD-PARTY-NOTICES/')).map((name) => name.slice('THIRD-PARTY-NOTICES/'.length));
  const fetched = fs.readFileSync(path.join(ROOT, 'tools', 'fetch-python.mjs'), 'utf8');
  const packages = [...fetched.matchAll(/'([A-Za-z0-9_.-]+)==[\d.]+'/g)].map((m) => m[1].toLowerCase().replace(/[-_.]+/g, ''));
  assert.ok(packages.length > 5, 'found the pinned packages in fetch-python.mjs');
  const named = (name) => notices.some((n) => n.toLowerCase().replace(/[-_.]+/g, '').startsWith(name));
  for (const name of ['nodejs', 'webview2', 'font', 'python', ...packages]) assert.ok(named(name), `a license for ${name}`);
});

test('the exe carries the licence of every component NOTICE.md lists, and the notice and licence of the tracker', () => {
  const names = LICENCE_FILES.map(([name]) => name);
  assert.ok(names.includes('NOTICE.md') && names.includes('LICENSE.txt'), 'the notice and the tracker\'s own licence');
  assert.ok(!names.includes('README.md') && !names.includes(EXE_NAME), 'neither the exe nor the README');
  assert.equal(licencePath('NOTICE.md'), 'licences/NOTICE.md');
  const notice = fs.readFileSync(path.join(ROOT, 'NOTICE.md'), 'utf8');
  const squash = (x) => x.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const has = (word) => names.some((n) => squash(n.replace(/^THIRD-PARTY-NOTICES\//, '')).startsWith(squash(word)));
  // the components NOTICE.md names, by its headings and the packages of its Python paragraph
  const python = /with these packages[^]*?\. Their licenses/.exec(notice.replace(/\s+/g, ' '))[0];
  const packages = [...python.matchAll(/(?:^|[,(] |and |: )([A-Za-z][\w.-]*) \(/g)].map((m) => m[1]);
  assert.ok(packages.length >= 10, `found the packages in NOTICE.md (${packages.join(', ')})`);
  const headings = [...notice.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  assert.ok(headings.includes('Node.js') && headings.includes('Microsoft Edge WebView2') && headings.includes('Fonts'));
  for (const word of ['Node.js', 'WebView2', 'Python', 'Font-LilitaOne', 'Font-Nunito', ...packages]) {
    assert.ok(has(word), `the exe has a licence for ${word}`);
  }
  // the fonts NOTICE.md names are the two in the page
  assert.match(notice, /Lilita One[^]*Nunito/);
});

test('uninstalling knows every file the release zip puts next to the exe', () => {
  const uninstall = fs.readFileSync(path.join(ROOT, 'desktop', 'uninstall.ps1'), 'utf8');
  const inZip = ZIP_FILES.map(([name]) => path.basename(name)).filter((name) => name !== EXE_NAME).sort();
  // in the zip of an earlier version, and still removed
  const earlier = ['three.js-LICENSE.txt', 'vgmstream-COPYING.txt'];
  const removed = [...uninstall.matchAll(/'([\w.-]+\.(?:md|txt))'/g)].map((m) => m[1]).sort();
  assert.deepEqual(removed, [...inZip, ...earlier].sort());
});

test('the exe\'s header checksum is the one Windows works out, and Node\'s manifest is the one pinned', () => {
  // (node.exe as Node.js publishes it carries its checksum: the one worked out here must match it)
  const node = fs.readFileSync(process.execPath);
  const pe = node.readUInt32LE(0x3c);
  if (windows) assert.equal(peChecksum(node), node.readUInt32LE(pe + 24 + 64));
  const copy = Buffer.from(node);
  copy.writeUInt32LE(0, pe + 24 + 64);
  copy[copy.length - 1] ^= 1; // a change anywhere changes it
  assert.equal(setPeChecksum(copy), copy);
  assert.equal(copy.readUInt32LE(pe + 24 + 64), peChecksum(copy));
  assert.notEqual(peChecksum(copy), peChecksum(node));
  assert.throws(() => peChecksum(Buffer.from('not a program')), /unexpected exe header/);
  // the manifest the release exe keeps from Node: when the Node.js the build uses changes it, this fails, so the
  // change is looked at (the build checks the exe it made too)
  const manifests = windows ? peResources(node, 24) : [];
  if (windows) assert.equal(manifests.length, 1, 'one manifest');
  const pinned = fs.readFileSync(path.join(ROOT, '.node-version'), 'utf8').trim();
  if (windows && process.versions.node === pinned) {
    assert.equal(createHash('sha256').update(manifests[0].data).digest('hex'), NODE_MANIFEST_SHA256);
    assert.match(manifests[0].data.toString('utf8'), /requestedExecutionLevel level="asInvoker"/);
  }
});

test('the build lists files in the same order on every PC', () => {
  assert.deepEqual(['b', 'B', 'a', 'Ä', 'a_b', 'a-b'].sort(plainOrder), ['B', 'a', 'a-b', 'a_b', 'b', 'Ä']);
});

test('the release notes take the version\'s section of the changelog', () => {
  const log = '# Changelog\r\n\r\n## 1.2.0\r\n\r\n- New: a thing\r\n  that wraps.\r\n\r\n## 1.1.0\r\n\r\n- Old\r\n## 1.0.0\r\n';
  assert.equal(changesOf(log, '1.2.0'), '- New: a thing\n  that wraps.\n');
  assert.equal(changesOf(log, '1.1.0'), '- Old\n');
  assert.equal(changesOf(log, '1.0.0'), '', 'a section with nothing in it');
  assert.equal(changesOf(log, '1.3.0'), null, 'no section');
  assert.equal(changesOf(log, '1.2'), null, 'only the whole version');
  const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  assert.ok(workflow.indexOf('node tools/release-notes.mjs') < workflow.indexOf('npm run build-release'),
    'taken before the build, so a tag without its section stops early');
});

test('the release attests the checksum file too, and the build checks what it made', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  assert.match(workflow, /subject-path: \|[^]*dist\/SHA256SUMS\.txt/);
  const build = fs.readFileSync(path.join(ROOT, 'tools', 'build-release.mjs'), 'utf8');
  for (const part of ['setPeChecksum(', 'NODE_MANIFEST_SHA256', 'plainOrder', 'commitTime']) assert.ok(build.includes(part), part);
});
