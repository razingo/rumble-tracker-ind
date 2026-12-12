// Updating the tracker itself (server/update/tracker-update.mjs): checking GitHub for a new version, Later, and
// Download now through to the launcher's install.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { host } from '../server/host.mjs';
import { createTrackerUpdate, updateSources, CHECK_AGAIN_MS, AFTER_FAILURE_MS, LATER_MS } from '../server/update/tracker-update.mjs';
import { GITHUB } from '../server/update/appupdate.mjs';
import { RELEASE_KEY } from '../server/update/signature.mjs';
import { testContext, until } from './helpers.mjs';

const app = { version: '9.9.9', zip: 'RumbleTracker-9.9.9-win-x64.zip', zipSha256: 'a'.repeat(64), exeSha256: 'b'.repeat(64) };

// An update that GitHub answers with `found` (a release, or an error to throw); the download is handed in too.
// With `gate` (a promise), GitHub answers only once it is resolved.
const tracker = (ctx, { found = { version: '9.9.9', app }, gate, ...more } = {}) => {
  const calls = { latest: 0 };
  const update = createTrackerUpdate(ctx, { applyDelay: 0, proxy: async () => null, ...more, latest: async () => {
    calls.latest++;
    await gate;
    if (found instanceof Error) throw found;
    return typeof found === 'function' ? found() : found;
  } });
  return { update, calls };
};

test('Download now downloads, has the launcher install, then stops', async (t) => {
  const { ctx, cleanup } = await testContext({ standalone: true });
  t.after(cleanup); // (also when the test fails)
  ctx.official = true;
  const stops = [];
  const download = async (a, dir, { onProgress }) => {
    onProgress(5, 10);
    return path.join(dir, 'new.exe');
  };
  const { update } = tracker(ctx, { shutdown: (r) => stops.push(r), download });
  await update.check();
  const installed = [];
  host.attach({ options: {}, applyUpdate: async (u) => { installed.push(u); } });
  assert.deepEqual(await update.start(), [200, { ok: true }]);
  await until(() => stops.length);
  assert.equal(installed[0].version, '9.9.9');
  assert.match(installed[0].exe, /new\.exe$/);
  assert.deepEqual(update.view(), { version: '9.9.9', auto: true, manual: null, state: 'restarting', error: null, later: false,
    done: 5, total: 10 });
  assert.deepEqual(stops, ['App update: restarting as 9.9.9']);
});

test('a failed install is shown, and Download now refuses when there is nothing to install', async (t) => {
  const { ctx, cleanup } = await testContext({ standalone: true });
  t.after(cleanup); // (also when the test fails)
  const { update } = tracker(ctx, { shutdown: () => assert.fail('must not stop'), download: async () => 'x.exe' });
  assert.equal((await update.start())[0], 409);
  await update.check();
  assert.equal((await update.start())[0], 409, 'an exe built by hand does not replace itself');
  assert.equal(update.view().auto, false);
  ctx.official = true;
  host.attach({ options: {}, applyUpdate: async () => { throw new Error('The program file could not be replaced (EPERM).'); } });
  await update.start();
  await until(() => update.view().state === 'failed');
  assert.match(update.view().error, /EPERM/);
  assert.equal(ctx.errorLog.list().length, 1);
});

test('a newer version found after a failed download starts afresh, so it can be downloaded', async (t) => {
  const { ctx, cleanup } = await testContext({ standalone: true });
  t.after(cleanup); // (also when the test fails)
  ctx.official = true;
  let release = { version: '9.9.9', app };
  const { update } = tracker(ctx, { found: () => release, download: async () => { throw new Error('Checksum mismatch.'); } });
  await update.check();
  await update.start();
  await until(() => update.view().state === 'failed');
  await update.check();
  assert.equal(update.view().state, 'failed', 'the same version still says it failed');
  await update.later();
  release = { version: '9.9.10', app: { ...app, version: '9.9.10' } };
  await update.check();
  assert.deepEqual(update.view(), { version: '9.9.10', auto: true, manual: null, state: null, error: null, later: false, done: 0,
    total: 0 },
    'not "The update didn\'t work", and not put off: Later was for the version before');
});

test('Later hides the pop-up for a day, also after a restart, or until a newer version', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  let at = Date.UTC(2026, 11, 1, 12);
  const { update } = tracker(ctx, { now: () => at });
  assert.equal(update.view(), null, 'nothing found yet');
  await update.check();
  assert.equal(update.view().later, false);
  await update.later();
  assert.equal(update.view().later, true);
  assert.equal(update.newVersion, '9.9.9');
  // a restart: a new tracker reads Later from the data folder
  const again = tracker(ctx, { now: () => at }).update;
  await again.check();
  assert.equal(again.view().later, true, 'kept across a restart');
  at += LATER_MS + 1;
  assert.equal(again.view().later, false, 'back after a day');
  // a newer version is shown at once
  at -= LATER_MS;
  const newer = tracker(ctx, { now: () => at, found: { version: '9.9.10', app: { ...app, version: '9.9.10' } } }).update;
  await newer.check();
  assert.equal(newer.view().later, false);
});

test('a failed download can be tried again, and a download can be cancelled', async (t) => {
  const { ctx, cleanup } = await testContext({ standalone: true });
  t.after(cleanup); // (also when the test fails)
  ctx.official = true;
  let tries = 0;
  const signals = [];
  const download = async (a, dir, { signal }) => {
    tries++;
    signals.push(signal);
    if (tries === 1) throw new Error('The download stopped before it finished.');
    // the second waits until it is cancelled
    await new Promise((resolve, reject) => signal.addEventListener('abort',
      () => reject(Object.assign(new Error('The download was cancelled.'), { kind: 'cancelled' }))));
    return 'never';
  };
  const { update } = tracker(ctx, { download, shutdown: () => assert.fail('must not stop') });
  await update.check();
  assert.equal(update.cancel()[0], 409, 'nothing to cancel yet');
  await update.start();
  await until(() => update.view().state === 'failed');
  // Try again
  assert.deepEqual(await update.start(), [200, { ok: true }]);
  assert.equal(update.view().state, 'downloading');
  assert.deepEqual(update.cancel(), [200, { ok: true }]);
  await until(() => update.view().state === null);
  assert.equal(update.view().error, null, 'a cancelled download is no error');
  assert.equal(ctx.errorLog.list().length, 1, 'only the failed one is a problem');
  assert.equal(tries, 2);
});

test('Try again looks at the release again, so files put right under the same version are the ones downloaded', async (t) => {
  const { ctx, cleanup } = await testContext({ standalone: true });
  t.after(cleanup); // (also when the test fails)
  ctx.official = true;
  let release = { version: '9.9.9', app };
  const got = [];
  const download = async (a) => {
    got.push(a.exeSha256);
    if (got.length === 1) throw new Error('The new version did not start.');
    return 'x.exe';
  };
  const { update, calls } = tracker(ctx, { found: () => release, download, shutdown: () => {} });
  host.attach({ options: {}, applyUpdate: async () => {} });
  await update.check();
  await update.start();
  await until(() => update.view().state === 'failed');
  release = { version: '9.9.9', app: { ...app, exeSha256: 'c'.repeat(64) } };
  const before = calls.latest;
  await update.start();
  assert.equal(calls.latest, before + 1, 'GitHub is asked once more');
  await until(() => got.length === 2);
  assert.deepEqual(got, ['b'.repeat(64), 'c'.repeat(64)]);
});

test('the new version stays offered from GitHub Releases, saying why it can\'t be installed here', async (t) => {
  const { ctx, cleanup } = await testContext({ standalone: true });
  t.after(cleanup); // (also when the test fails)
  ctx.official = true;
  const { update } = tracker(ctx, { found: { version: '9.9.9', app: null, manual: 'unsigned' } });
  await update.check();
  assert.equal(update.view().auto, false);
  assert.match(update.view().manual, /isn't signed with the tracker's release key/);
  assert.equal((await update.start())[0], 409);
  ctx.official = false;
  assert.equal(update.view().manual, null, 'an exe built by hand is not told why');
});

test('after a failed check the page\'s checks wait half an hour, and a busy GitHub\'s wait is kept', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  let at = Date.UTC(2026, 11, 1, 12);
  let found = Object.assign(new Error('This PC couldn\'t reach GitHub.'), { kind: 'offline' });
  const { update, calls } = tracker(ctx, { now: () => at, found: () => { if (found instanceof Error) throw found; return found; } });
  await update.checkIfDue();
  at += CHECK_AGAIN_MS + 1;
  await update.checkIfDue();
  assert.equal(calls.latest, 1, 'the window opening again does not ask again so soon');
  await update.check();
  assert.equal(calls.latest, 2, 'the daily check still asks');
  at += AFTER_FAILURE_MS + 1;
  await update.checkIfDue();
  assert.equal(calls.latest, 3);
  // GitHub busy for two hours: no check at all until then
  found = Object.assign(new Error('GitHub is busy.'), { kind: 'busy', retryAfter: 2 * 3600_000 });
  at += AFTER_FAILURE_MS + 1;
  await update.check();
  assert.equal(calls.latest, 4);
  await update.check();
  at += AFTER_FAILURE_MS + 1;
  await update.checkIfDue();
  assert.equal(calls.latest, 4, 'nothing asked while GitHub said to wait');
  at += 2 * 3600_000;
  found = { version: '9.9.9', app };
  await update.check();
  assert.equal(calls.latest, 5);
  assert.equal(update.settingsView().updateCheckError, null);
});

test('only a test build can be pointed at a stand-in for GitHub', () => {
  const env = { RUMBLE_TEST_GITHUB: 'http://127.0.0.1:9999', RUMBLE_TEST_KEY: 'nowhere.pem' };
  assert.deepEqual(updateSources({ testBuild: false }, env), { sources: GITHUB, key: RELEASE_KEY });
  assert.deepEqual(updateSources({ testBuild: true }, env).sources,
    { api: 'http://127.0.0.1:9999', site: 'http://127.0.0.1:9999' });
  // and only at this PC
  assert.deepEqual(updateSources({ testBuild: true }, { RUMBLE_TEST_GITHUB: 'https://example.com' }).sources, GITHUB);
});

test('checks for a new version run one at a time and announce a newer one once', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  let news = 0, found = { version: '9.9.9', app }, release;
  const gate = new Promise((r) => { release = r; }); // the first check lasts until all three were asked for
  const { update, calls } = tracker(ctx, { found: () => found, onNews: () => news++, gate });
  const checks = [update.check(), update.check(), update.check()];
  release();
  await Promise.all(checks);
  assert.equal(calls.latest, 1);
  assert.equal(update.newVersion, '9.9.9');
  assert.equal(news, 1);
  await update.check();
  assert.equal(calls.latest, 2);
  assert.equal(news, 1); // already announced
  // this version or an older one is no news
  found = { version: ctx.appVersion, app: null };
  await update.check();
  assert.equal(update.view(), null);
});

test('the page\'s check when its window opens waits a few minutes after the last', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  let at = Date.UTC(2026, 11, 1, 12);
  const { update, calls } = tracker(ctx, { now: () => at });
  await update.checkIfDue();
  await update.checkIfDue();
  assert.equal(calls.latest, 1);
  at += CHECK_AGAIN_MS + 1;
  await update.checkIfDue();
  assert.equal(calls.latest, 2);
  assert.deepEqual(update.settingsView(), { lastUpdateCheck: new Date(at).toISOString(), updateCheckError: null });
});

test('no check for a new version when that is turned off, or GitHub does not answer', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  let found = { version: '9.9.9', app };
  const { update, calls } = tracker(ctx, { found: () => found });
  await update.check();
  ctx.user.appSettings.checkUpdates = false;
  await update.check();
  assert.equal(calls.latest, 1);
  assert.equal(update.view(), null, 'what was found before is forgotten');
  ctx.user.appSettings.checkUpdates = true;
  found = new Error('offline');
  const offline = tracker(ctx, { found });
  await offline.update.check();
  assert.equal(offline.calls.latest, 1);
  assert.equal(offline.update.settingsView().updateCheckError, 'offline');
  assert.equal(ctx.errorLog.list().length, 0, 'being offline is not a problem to report');
});

test('an update writes the new notices next to the exe first, and notices that cannot be written do not stop it', async (t) => {
  const { ctx, cleanup } = await testContext({ standalone: true });
  t.after(cleanup);
  ctx.official = true;
  const exeDir = path.join(ctx.paths.DATA, 'where-the-exe-is');
  const download = async (a, dir) => {
    await mkdir(path.join(dir, 'notices'), { recursive: true });
    await writeFile(path.join(dir, 'notices', 'NOTICE.md'), 'notice of 9.9.9');
    return path.join(dir, 'new.exe');
  };
  const stops = [];
  const { update } = tracker(ctx, { shutdown: (r) => stops.push(r), download, exeDir });
  await update.check();
  let seenWhenSwapped = null;
  host.attach({ options: {}, applyUpdate: async () => { seenWhenSwapped = await readFile(path.join(exeDir, 'NOTICE.md'), 'utf8'); } });
  await update.start();
  await until(() => stops.length);
  assert.equal(seenWhenSwapped, 'notice of 9.9.9');
  // the exe's folder cannot be written to: the update goes on all the same
  const blocked = path.join(ctx.paths.DATA, 'a-file');
  await writeFile(blocked, 'x');
  const again = tracker(ctx, { shutdown: (r) => stops.push(r), download, exeDir: path.join(blocked, 'inside') });
  await again.update.check();
  const installed = [];
  host.attach({ options: {}, applyUpdate: async (u) => { installed.push(u); } });
  await again.update.start();
  await until(() => installed.length);
  assert.equal(installed.length, 1);
});
