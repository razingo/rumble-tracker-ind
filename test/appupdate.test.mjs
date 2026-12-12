// Updating the exe (server/update/appupdate.mjs): the latest release on GitHub and its signed checksums, the proxy,
// reading the downloaded zip, and writing the new program only when its checksums match. Also the download size
// limit (server/download.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { deflateRawSync, crc32 } from 'node:zlib';
import { generateKeyPairSync, sign } from 'node:crypto';
import { latestAppOf, latestRelease, zipUrl, zipEntry, exeInZip, downloadUpdate, installNotices, checkSpace, versionOfTag, MANUAL,
  sha256 as sha } from '../server/update/appupdate.mjs';
import { signatureText } from '../server/update/signature.mjs';
import { proxyFromEnv, proxyFromWindows, proxyHost, useProxy } from '../server/update/proxy.mjs';
import { internetSettingsOf } from '../server/platform/windows/proxy.mjs';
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
const answerWith = (buf, status = 200) => async () => new Response(buf, { status });
// (no disk is short of space in these tests, unless one says so)
const dl = (a, dir, opts = {}) => downloadUpdate(a, dir, { free: async () => null, ...opts });

// A release key of the tests' own, and a GitHub that answers with a release signed by it
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const KEY = publicKey.export({ type: 'spki', format: 'pem' });
const FILES = 'https://github.com/razingo/rumble-tracker-ind/releases/download/v0.4.0/';
const SUMS = `${app.zipSha256}  ${app.zip}\n${app.exeSha256} *RumbleTracker.exe\n`;
const signOf = (text, key = privateKey) => signatureText(sign(null, Buffer.from(text), key));
const listed = [{ name: 'SHA256SUMS.txt', browser_download_url: `${FILES}SHA256SUMS.txt` },
  { name: 'SHA256SUMS.txt.sig', browser_download_url: `${FILES}SHA256SUMS.txt.sig` }];
function github({ assets = listed, tag = 'v0.4.0', sums = SUMS, sig = signOf(SUMS), headers = {} } = {}) {
  const seen = [];
  const fetchImpl = async (url, options = {}) => {
    seen.push({ url: String(url), headers: options.headers || {} });
    if (String(url).includes('api.github.com')) {
      if (options.headers?.['if-none-match'] === '"same"') return new Response(null, { status: 304 });
      return new Response(JSON.stringify({ tag_name: tag, assets }), { headers: { etag: '"same"', ...headers } });
    }
    if (String(url).endsWith('.sig')) return new Response(sig);
    return new Response(sums);
  };
  return { fetchImpl, seen };
}
const latest = (gh, more = {}) => latestRelease({ fetchImpl: gh.fetchImpl, key: KEY, ...more });

test('release info must be complete and consistent', () => {
  assert.deepEqual(latestAppOf(app), app);
  assert.equal(latestAppOf(null), null);
  assert.equal(latestAppOf({ ...app, version: '0.4' }), null);
  assert.equal(latestAppOf({ ...app, zip: '../evil.zip' }), null);
  assert.equal(latestAppOf({ ...app, zip: 'RumbleTracker-0.5.0-win-x64.zip' }), null);
  assert.equal(latestAppOf({ ...app, exeSha256: 'abc' }), null);
  assert.equal(zipUrl(app), 'https://github.com/razingo/rumble-tracker-ind/releases/download/v0.4.0/RumbleTracker-0.4.0-win-x64.zip');
});

test('the latest release comes from GitHub, installable only with checksums signed by the release key', async () => {
  assert.deepEqual(await latest(github()), { version: '0.4.0', app, manual: null, etag: '"same"' });
  // no checksum file, or one that is not among this repository's release files: the version only
  assert.equal((await latest(github({ assets: [] }))).manual, 'no-sums');
  const elsewhere = [{ name: 'SHA256SUMS.txt', browser_download_url: 'https://example.com/SHA256SUMS.txt' }, listed[1]];
  assert.equal((await latest(github({ assets: elsewhere }))).manual, 'no-sums');
  // checksums without a signature, signed with another key, or a signature copied from other checksums
  const unsigned = await latest(github({ assets: [listed[0]] }));
  assert.deepEqual([unsigned.app, unsigned.manual], [null, 'unsigned']);
  assert.equal((await latest(github({ sig: signOf(SUMS, generateKeyPairSync('ed25519').privateKey) }))).manual, 'unsigned');
  const other = SUMS.replace(app.exeSha256, 'c'.repeat(64));
  assert.equal((await latest(github({ sums: other, sig: signOf(SUMS) }))).manual, 'unsigned');
  assert.equal((await latest(github({ sig: 'not a signature' }))).manual, 'unsigned');
  // and the tracker's own key is not the tests' one
  assert.equal((await latestRelease({ fetchImpl: github().fetchImpl })).manual, 'unsigned');
});

test('a tag is read by its three numbers', async () => {
  assert.equal(versionOfTag('v0.7.14'), '0.7.14');
  assert.equal(versionOfTag('0.7.14'), '0.7.14');
  assert.equal(versionOfTag(' v0.7.14-fix '), '0.7.14');
  assert.equal(versionOfTag('nightly'), null);
  assert.equal(versionOfTag('v0.7'), null);
  assert.equal((await latest(github({ tag: 'v0.4.0-fix' }))).version, '0.4.0');
  await assert.rejects(latest(github({ tag: 'nightly' })), /no version number/);
});

test('an unchanged release is asked for with its tag, and the answer before is kept', async () => {
  const gh = github();
  const first = await latest(gh);
  const again = await latest(gh, { etag: first.etag, previous: first });
  assert.deepEqual(again, first);
  assert.equal(gh.seen.at(-1).headers['if-none-match'], '"same"');
});

test('each way a check fails says what went wrong', async () => {
  const offline = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(latestRelease({ fetchImpl: offline }), (e) => e.kind === 'offline'
    && /^This PC couldn't reach GitHub/.test(e.message) && e.cause.message === 'fetch failed');
  // busy: the wait GitHub asks for, in minutes
  const busy = (status, headers) => async () => new Response('', { status, headers });
  await assert.rejects(latestRelease({ fetchImpl: busy(429, { 'retry-after': '600' }) }), (e) => e.kind === 'busy'
    && e.retryAfter === 600_000 && /about 10 minutes/.test(e.message));
  const reset = String(Math.round(Date.now() / 1000) + 2 * 3600);
  await assert.rejects(latestRelease({ fetchImpl: busy(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }) }),
    (e) => e.kind === 'busy' && /about 2 hours/.test(e.message));
  await assert.rejects(latestRelease({ fetchImpl: busy(503) }), (e) => e.kind === 'busy' && /about 30 minutes/.test(e.message));
  // a sign-in page in place of GitHub's answer, also one that goes on for ever
  await assert.rejects(latestRelease({ fetchImpl: answerWith('<html>Sign in to the network</html>') }),
    (e) => e.kind === 'portal' && /showed its own page/.test(e.message));
  const endless = async () => new Response(new ReadableStream({ pull(c) { c.enqueue(Buffer.alloc(64 * 1024, 60)); } }));
  await assert.rejects(latestRelease({ fetchImpl: endless }), (e) => e.kind === 'portal');
  await assert.rejects(latestRelease({ fetchImpl: answerWith('null') }), (e) => /^The latest release could not be read/.test(e.message)
    && !/Cannot read/.test(e.message));
});

test('checksums that can\'t be read still offer the new version, to get from GitHub Releases', async () => {
  const gh = github();
  const lost = async (url, options) => {
    if (String(url).includes('api.github.com')) return gh.fetchImpl(url, options);
    throw new TypeError('fetch failed');
  };
  const r = await latestRelease({ fetchImpl: lost, key: KEY });
  assert.deepEqual([r.version, r.app, r.manual], ['0.4.0', null, 'sums-unreached']);
  assert.ok(MANUAL['sums-unreached'] && MANUAL.unsigned && MANUAL['no-sums']);
});

test('the proxy comes from the environment first, then from Windows\' own setting', async () => {
  assert.deepEqual(proxyFromEnv({ https_proxy: 'http://p:8080' }),
    { HTTP_PROXY: 'http://p:8080', HTTPS_PROXY: 'http://p:8080', NO_PROXY: '' });
  assert.equal(proxyFromEnv({}), null);
  assert.deepEqual(proxyFromWindows({ enabled: true, server: 'proxy.corp:3128', bypass: '<local>;*.corp' }),
    { HTTP_PROXY: 'http://proxy.corp:3128', HTTPS_PROXY: 'http://proxy.corp:3128', NO_PROXY: 'localhost,127.0.0.1,::1,.corp' });
  assert.deepEqual(proxyFromWindows({ enabled: true, server: 'http=a:1;https=b:2', bypass: '' }),
    { HTTP_PROXY: 'http://a:1', HTTPS_PROXY: 'http://b:2', NO_PROXY: '' });
  assert.equal(proxyFromWindows({ enabled: false, server: 'a:1' }), null);
  // as reg query lists the key
  const listed = ['HKEY_CURRENT_USER\\x', '    ProxyEnable    REG_DWORD    0x1', '    ProxyServer    REG_SZ    a:1',
    '    ProxyOverride    REG_SZ    <local>', ''].join('\r\n');
  assert.deepEqual(internetSettingsOf(listed), { enabled: true, server: 'a:1', bypass: '<local>' });
  assert.equal(internetSettingsOf('    ProxyEnable    REG_DWORD    0x0\r\n').enabled, false);
  assert.equal(proxyHost({ HTTPS_PROXY: 'http://user:secret@p:8080' }), 'p:8080', 'no password in the log');
  const set = [];
  const said = [];
  const used = await useProxy({ env: {}, readWindows: async () => ({ enabled: true, server: 'p:1' }), set: (p) => set.push(p),
    say: (l) => said.push(l) });
  assert.equal(used.HTTPS_PROXY, 'http://p:1');
  assert.equal(set.length, 1);
  assert.match(said[0], /proxy at p:1/);
  assert.equal(await useProxy({ env: { HTTPS_PROXY: 'http://e:2' }, readWindows: async () => { throw new Error('x'); },
    set: () => {}, say: () => {} }).then((p) => p.HTTPS_PROXY), 'http://e:2');
  assert.equal(await useProxy({ env: {}, readWindows: async () => { throw new Error('x'); }, set: () => {} }), null);
});

test('without a connection, the download says so in plain words', async () => {
  const offline = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(dl(app, 'unused', { fetchImpl: offline }), /The download couldn't reach GitHub/);
});

test('a download cut on the way says so, and a full disk says so', async (t) => {
  const cut = async () => new Response(new ReadableStream({ start(c) { c.error(new TypeError('terminated')); } }));
  await assert.rejects(dl(app, 'unused', { fetchImpl: cut }), (e) =>
    /^The download stopped before it finished/.test(e.message) && e.cause.message === 'terminated');
  const { dir, cleanup } = scratchDir('rumble-full-');
  t.after(cleanup);
  // (the folder to write to is a file: it can't be made, as on a full or read-only disk)
  const blocked = path.join(dir, 'update');
  await writeFile(blocked, 'x');
  await assert.rejects(dl(app, path.join(blocked, 'inner'), { fetchImpl: answerWith(zipBuf) }), /couldn't be saved on this PC/);
});

test('a disk short of space is said before anything is downloaded', async () => {
  let asked = 0;
  const fetchImpl = async () => { asked++; return new Response(zipBuf); };
  await assert.rejects(downloadUpdate(app, 'D:\\data\\update', { fetchImpl, free: async () => 10 * 1024 * 1024 }),
    (e) => e.kind === 'space' && /not enough free space on D:\\ for the update/.test(e.message));
  assert.equal(asked, 0);
  await checkSpace(['x'], async () => 500 * 1024 * 1024);
});

test('a download with no bytes for a while stops, and one that keeps coming slowly finishes', async () => {
  const stalled = async (url, { signal }) => new Response(new ReadableStream({ start(c) {
    c.enqueue(Buffer.alloc(10));
    signal.addEventListener('abort', () => c.error(signal.reason));
  } }));
  await assert.rejects(dl(app, 'unused', { fetchImpl: stalled, idleMs: 30 }), /stalled: nothing came/);
  // 6 pieces 20 ms apart: longer than the 30 ms clock in all, but never 30 ms without bytes
  const slow = async () => new Response(new ReadableStream({ async start(c) {
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 20));
      c.enqueue(zipBuf.subarray(Math.floor(i * zipBuf.length / 6), Math.floor((i + 1) * zipBuf.length / 6)));
    }
    c.close();
  } }));
  const { dir, cleanup } = scratchDir('rumble-slow-');
  try {
    assert.ok(await dl(app, dir, { fetchImpl: slow, idleMs: 30 }));
  } finally {
    cleanup();
  }
});

test('Cancel stops the download', async () => {
  const stop = new AbortController();
  const hangs = async (url, { signal }) => new Response(new ReadableStream({ start(c) {
    c.enqueue(Buffer.alloc(10));
    setTimeout(() => stop.abort(), 5);
    signal.addEventListener('abort', () => c.error(signal.reason));
  } }));
  await assert.rejects(dl(app, 'unused', { fetchImpl: hangs, signal: stop.signal }),
    (e) => e.kind === 'cancelled' && e.message === 'The download was cancelled.');
});

test('reads the exe at its exact place in the zip, deflated or stored', () => {
  const at = exeInZip(app);
  assert.equal(at, 'RumbleTracker-0.4.0-win-x64/RumbleTracker.exe');
  assert.deepEqual(zipEntry(zipBuf, at), exe);
  assert.deepEqual(zipEntry(zip([[at, exe]], [at]), at), exe);
  // an exe somewhere else in the zip is not the one
  const nested = zip([['x/RumbleTracker-0.4.0-win-x64/RumbleTracker.exe', Buffer.from('other')], [at, exe]]);
  assert.deepEqual(zipEntry(nested, at), exe);
  assert.throws(() => zipEntry(zipBuf, 'other.exe'), /was damaged, so it was not installed/);
  assert.throws(() => zipEntry(Buffer.from('not a zip at all, just some text here'), 'x'), /not a zip/);
});

test('a zip with offsets past its end or a cut directory is "damaged", never a raw error', () => {
  const at = exeInZip(app);
  const bad = (change) => {
    const z = Buffer.from(zipBuf);
    change(z);
    return () => zipEntry(z, at);
  };
  const end = zipBuf.length - 22;
  const cd = zipBuf.readUInt32LE(end + 16);
  for (const breakIt of [
    (z) => z.writeUInt32LE(z.length + 100, end + 16), // the directory past the end
    // zip64 size on the exe's entry (after the README's)
    (z) => z.writeUInt32LE(0xffffffff, cd + 46 + z.readUInt16LE(cd + 28) + 20),
    // the exe's own header past the end
    (z) => z.writeUInt32LE(z.length + 5, cd + 46 + z.readUInt16LE(cd + 28) + 42),
  ]) {
    assert.throws(bad(breakIt), (e) => /was damaged, so it was not installed/.test(e.message) && !(e instanceof RangeError));
  }
  assert.throws(() => zipEntry(zipBuf.subarray(0, zipBuf.length - 30), at), /damaged|not a zip/);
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
  const file = await dl(app, target, { fetchImpl: answerWith(zipBuf) });
  assert.equal(path.basename(file), 'RumbleTracker-0.4.0.exe');
  assert.deepEqual(await readFile(file), exe);
  await assert.rejects(dl({ ...app, zipSha256: sha(Buffer.from('x')) }, target,
    { fetchImpl: answerWith(zipBuf) }), /was damaged, so it was not installed/);
  await assert.rejects(dl({ ...app, exeSha256: sha(Buffer.from('x')) }, target,
    { fetchImpl: answerWith(zipBuf) }), /was damaged/);
  await assert.rejects(dl(app, target, { fetchImpl: answerWith(zipBuf, 404) }),
    (e) => /^The download failed\. Try again/.test(e.message) && e.cause.message === 'GitHub answered 404');
  // A failed download leaves the earlier one alone.
  // (the zip's README is kept for installNotices)
  assert.deepEqual(await readdir(target), ['notices', 'RumbleTracker-0.4.0.exe']);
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
  await assert.rejects(dl(app, 'unused', { fetchImpl, onProgress: (d, t) => seen.push([d, t]) }), /damaged/);
  assert.deepEqual(seen, [[100, 250], [250, 250]]);
});

// ---- the notices an update brings along ----
const FOLDER = 'RumbleTracker-0.4.0-win-x64';
const withNotices = zip([[`${FOLDER}/README.md`, Buffer.from('new readme')], [`${FOLDER}/LICENSE.txt`, Buffer.from('MIT new')],
  [`${FOLDER}/NOTICE.md`, Buffer.from('notice new')], [`${FOLDER}/THIRD-PARTY-NOTICES/Node.js-LICENSE.txt`, Buffer.from('node new')],
  [`${FOLDER}/THIRD-PARTY-NOTICES/WebView2-LICENSE.txt`, Buffer.from('wv2 new')], [`${FOLDER}/notes.txt`, Buffer.from('not a notice')],
  [`${FOLDER}/RumbleTracker.exe`, exe]]);
const appWith = { ...app, zipSha256: sha(withNotices) };

test('an update keeps the notices of the zip, and installNotices puts them next to the exe, replacing the old ones', async () => {
  const s = scratchDir();
  try {
    await dl(appWith, s.at('update'), { fetchImpl: answerWith(withNotices) });
    assert.deepEqual(s.files('update/notices'),
      ['update/notices/LICENSE.txt', 'update/notices/NOTICE.md', 'update/notices/README.md',
      'update/notices/THIRD-PARTY-NOTICES/Node.js-LICENSE.txt', 'update/notices/THIRD-PARTY-NOTICES/WebView2-LICENSE.txt']);
    // next to an exe from an old zip: its notices, a licence that is no more, and its README
    s.file('exe/NOTICE.md', 'notice old');
    s.file('exe/README.md', 'old readme');
    s.file('exe/THIRD-PARTY-NOTICES/Gone-LICENSE.txt', 'gone');
    await installNotices(s.at('update', 'notices'), s.at('exe'));
    assert.equal(s.read('exe', 'NOTICE.md'), 'notice new');
    assert.equal(s.read('exe', 'LICENSE.txt'), 'MIT new');
    assert.equal(s.read('exe', 'README.md'), 'new readme');
    assert.equal(s.read('exe', 'THIRD-PARTY-NOTICES', 'WebView2-LICENSE.txt'), 'wv2 new');
    assert.ok(!s.has('exe', 'THIRD-PARTY-NOTICES', 'Gone-LICENSE.txt'), 'a licence of something no longer carried is removed');
    // next to a lone exe, no README is made
    await installNotices(s.at('update', 'notices'), s.at('alone'));
    assert.ok(s.has('alone', 'NOTICE.md') && !s.has('alone', 'README.md'));
  } finally {
    s.cleanup();
  }
});

test('a zip without notices still updates, and installs none', async () => {
  const s = scratchDir();
  try {
    assert.ok(await dl(app, s.at('update'), { fetchImpl: answerWith(zipBuf) }));
    await installNotices(s.at('update', 'notices'), s.at('exe'));
    assert.deepEqual(s.files('exe'), []);
  } finally {
    s.cleanup();
  }
});
