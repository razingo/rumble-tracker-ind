// Updating the exe (server/update/appupdate.mjs): the latest release on GitHub, reading the downloaded zip, and
// writing the new program only when its checksums match. Also the download size limit (server/download.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { deflateRawSync, crc32 } from 'node:zlib';
import { latestAppOf, latestRelease, zipUrl, zipEntry, downloadUpdate, sha256 as sha } from '../server/update/appupdate.mjs';
import { readLimited } from '../server/download.mjs';
import { scratchDir } from './helpers.mjs';

/** A zip like tools/build-release.mjs writes (deflate; `stored` names are kept uncompressed). */
function zip(entries, stored = []) {
  const local = [], central = [];
  let pos = 0;
  for (const [name, buf] of entries) {
    const n = Buffer.from(name);
    const method = stored.includes(name) ? 0 : 8;
    const comp = method ? deflateRawSync(buf) : buf;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc32(buf), 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(buf.length, 22);
    lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc32(buf), 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(buf.length, 24);
    ch.writeUInt16LE(n.length, 28);
    ch.writeUInt32LE(pos, 42);
    local.push(lh, n, comp);
    central.push(ch, n);
    pos += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(pos, 16);
  return Buffer.concat([...local, cd, end]);
}

const exe = Buffer.from('MZ fake program '.repeat(500));
const zipBuf = zip([['RumbleTracker-0.4.0-win-x64/README.md', Buffer.from('readme')],
  ['RumbleTracker-0.4.0-win-x64/RumbleTracker.exe', exe]]);
const app = { version: '0.4.0', zip: 'RumbleTracker-0.4.0-win-x64.zip', zipSha256: sha(zipBuf), exeSha256: sha(exe) };
const serve = (buf, status = 200) => async () => new Response(buf, { status });

test('release info must be complete and consistent', () => {
  assert.deepEqual(latestAppOf(app), app);
  assert.equal(latestAppOf(null), null);
  assert.equal(latestAppOf({ ...app, version: '0.4' }), null);
  assert.equal(latestAppOf({ ...app, zip: '../evil.zip' }), null);
  assert.equal(latestAppOf({ ...app, zip: 'RumbleTracker-0.5.0-win-x64.zip' }), null);
  assert.equal(latestAppOf({ ...app, exeSha256: 'abc' }), null);
  assert.equal(zipUrl(app), 'https://github.com/razingo/rumble-tracker-ind/releases/download/v0.4.0/RumbleTracker-0.4.0-win-x64.zip');
});

test('the latest release comes from GitHub, with its checksums when it lists them', async () => {
  const files = 'https://github.com/razingo/rumble-tracker-ind/releases/download/v0.4.0/';
  const sums = `${app.zipSha256}  ${app.zip}\n${app.exeSha256} *RumbleTracker.exe\n`;
  const github = (assets, tag = 'v0.4.0') => async (url) => (String(url).includes('api.github.com')
    ? new Response(JSON.stringify({ tag_name: tag, assets })) : new Response(sums));
  const listed = [{ name: 'SHA256SUMS.txt', browser_download_url: `${files}SHA256SUMS.txt` }];
  assert.deepEqual(await latestRelease({ fetchImpl: github(listed) }), { version: '0.4.0', app });
  // no checksum file, or one that is not among this repository's release files: the version only
  assert.deepEqual(await latestRelease({ fetchImpl: github([]) }), { version: '0.4.0', app: null });
  const elsewhere = [{ name: 'SHA256SUMS.txt', browser_download_url: 'https://example.com/SHA256SUMS.txt' }];
  assert.deepEqual(await latestRelease({ fetchImpl: github(elsewhere) }), { version: '0.4.0', app: null });
  await assert.rejects(latestRelease({ fetchImpl: github(listed, 'nightly') }), /no version number/);
  await assert.rejects(latestRelease({ fetchImpl: async () => new Response('', { status: 403 }) }),
    (e) => /^GitHub couldn't be reached just now\./.test(e.message) && e.cause.message === 'GitHub answered 403');
});

test('without a connection, the check and the download say so in plain words, with why kept for the log', async () => {
  const offline = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(latestRelease({ fetchImpl: offline }), (e) =>
    /^GitHub couldn't be reached \(no internet connection\?\)/.test(e.message) && e.cause.message === 'fetch failed');
  await assert.rejects(downloadUpdate(app, 'unused', { fetchImpl: offline }), /The download couldn't reach GitHub/);
});

test('checksums that can\'t be read still offer the new version, to get from GitHub Releases', async () => {
  const release = { tag_name: 'v9.9.9', assets: [{ name: 'SHA256SUMS.txt',
    browser_download_url: 'https://github.com/razingo/rumble-tracker-ind/releases/download/v9.9.9/SHA256SUMS.txt' }] };
  const lost = async (url) => {
    if (String(url).includes('api.github.com')) return new Response(JSON.stringify(release));
    throw new TypeError('fetch failed');
  };
  assert.deepEqual(await latestRelease({ fetchImpl: lost }), { version: '9.9.9', app: null });
  // a sign-in page in place of GitHub's answer
  const page = async () => new Response('<html>Sign in to the network</html>');
  await assert.rejects(latestRelease({ fetchImpl: page }), /GitHub couldn't be reached just now/);
});

test('an answer of null in place of a release says so in plain words', async () => {
  const empty = async () => new Response('null');
  await assert.rejects(latestRelease({ fetchImpl: empty }), (e) => /^The latest release could not be read/.test(e.message)
    && !/Cannot read/.test(e.message));
});

test('a download cut on the way says so, and a full disk says so', async (t) => {
  const cut = async () => new Response(new ReadableStream({ start(c) { c.error(new TypeError('terminated')); } }));
  await assert.rejects(downloadUpdate(app, 'unused', { fetchImpl: cut }), (e) =>
    /^The download stopped before it finished/.test(e.message) && e.cause.message === 'terminated');
  const { dir, cleanup } = scratchDir('rumble-full-');
  t.after(cleanup);
  // (the folder to write to is a file: it can't be made, as on a full or read-only disk)
  const blocked = path.join(dir, 'update');
  await writeFile(blocked, 'x');
  await assert.rejects(downloadUpdate(app, path.join(blocked, 'inner'), { fetchImpl: serve(zipBuf) }),
    /couldn't be saved on this PC/);
});

test('reads both deflated and stored zip entries', () => {
  assert.deepEqual(zipEntry(zipBuf, 'RumbleTracker.exe'), exe);
  assert.deepEqual(zipEntry(zip([['a/RumbleTracker.exe', exe]], ['a/RumbleTracker.exe']), 'RumbleTracker.exe'), exe);
  assert.throws(() => zipEntry(zipBuf, 'other.exe'), /was damaged, so it was not installed/);
  assert.throws(() => zipEntry(Buffer.from('not a zip at all, just some text here'), 'x'), /not a zip/);
});

test('a small zip that inflates to far more than an exe can be is not inflated', () => {
  // (200 MB of zeros is a few hundred KB deflated)
  const bomb = zip([['RumbleTracker.exe', Buffer.alloc(201 * 1024 * 1024)]]);
  assert.ok(bomb.length < 2 * 1024 * 1024);
  assert.throws(() => zipEntry(bomb, 'RumbleTracker.exe'), /was damaged, so it was not installed/);
});

test('writes the download only when both checksums match', async (t) => {
  const { dir, cleanup } = scratchDir('rumble-update-');
  t.after(cleanup);
  const target = path.join(dir, 'update');
  const file = await downloadUpdate(app, target, { fetchImpl: serve(zipBuf) });
  assert.equal(path.basename(file), 'RumbleTracker-0.4.0.exe');
  assert.deepEqual(await readFile(file), exe);
  await assert.rejects(downloadUpdate({ ...app, zipSha256: sha(Buffer.from('x')) }, target,
    { fetchImpl: serve(zipBuf) }), /was damaged, so it was not installed/);
  await assert.rejects(downloadUpdate({ ...app, exeSha256: sha(Buffer.from('x')) }, target,
    { fetchImpl: serve(zipBuf) }), /was damaged/);
  await assert.rejects(downloadUpdate(app, target, { fetchImpl: serve(zipBuf, 404) }),
    (e) => /^The download failed\. Try again/.test(e.message) && e.cause.message === 'GitHub answered 404');
  // A failed download leaves the earlier one alone.
  assert.deepEqual(await readdir(target), ['RumbleTracker-0.4.0.exe']);
});

test('a download stops once it passes its limit', async () => {
  await assert.rejects(readLimited(new Response(Buffer.alloc(10)), 5, 'Too large.'), /Too large/);
  // announced as too large: refused before reading
  await assert.rejects(readLimited(new Response(Buffer.alloc(10), { headers: { 'content-length': '10' } }), 5, 'Too large.'),
    /Too large/);
  assert.equal((await readLimited(new Response(Buffer.alloc(5)), 5, 'Too large.')).length, 5);
});

test('download progress is reported while the zip streams in', async () => {
  const chunks = [Buffer.alloc(100), Buffer.alloc(150)];
  const body = new ReadableStream({ start(c) {
    for (const x of chunks) c.enqueue(x);
    c.close();
  } });
  const seen = [];
  const fetchImpl = async () => ({ ok: true, status: 200, headers: new Headers({ 'content-length': '250' }), body });
  // The bytes aren't a valid zip, so progress comes first and then the checksum check fails.
  await assert.rejects(downloadUpdate(app, 'unused', { fetchImpl, onProgress: (d, t) => seen.push([d, t]) }), /damaged/);
  assert.deepEqual(seen, [[100, 250], [250, 250]]);
});
