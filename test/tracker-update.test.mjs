// Updating the tracker itself (server/update/tracker-update.mjs): checking GitHub for a new version, Later, and
// Download now through to the launcher's install.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { host } from '../server/host.mjs';
import { createTrackerUpdate, CHECK_AGAIN_MS } from '../server/update/tracker-update.mjs';
import { testContext, until } from './helpers.mjs';

const app = { version: '9.9.9', zip: 'RumbleTracker-9.9.9-win-x64.zip', zipSha256: 'a'.repeat(64), exeSha256: 'b'.repeat(64) };

// An update that GitHub answers with `found` (a release, or an error to throw); the download is handed in too.
// With `gate` (a promise), GitHub answers only once it is resolved.
const tracker = (ctx, { found = { version: '9.9.9', app }, gate, ...more } = {}) => {
  const calls = { latest: 0 };
  const update = createTrackerUpdate(ctx, { applyDelay: 0, ...more, latest: async () => {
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
  assert.deepEqual(update.view(), { version: '9.9.9', auto: true, state: 'restarting', error: null, later: false, done: 5,
    total: 10 });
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
  update.later();
  release = { version: '9.9.10', app: { ...app, version: '9.9.10' } };
  await update.check();
  assert.deepEqual(update.view(), { version: '9.9.10', auto: true, state: null, error: null, later: false, done: 0, total: 0 },
    'not "The update didn\'t work", and not put off: Later was for the version before');
});

test('Later hides the pop-up for the version found until the tracker restarts', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  const { update } = tracker(ctx);
  assert.equal(update.view(), null, 'nothing found yet');
  await update.check();
  assert.equal(update.view().later, false);
  update.later();
  assert.equal(update.view().later, true);
  assert.equal(update.newVersion, '9.9.9');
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
