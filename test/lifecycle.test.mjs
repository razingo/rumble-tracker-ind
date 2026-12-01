import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile, readFile, readdir } from 'node:fs/promises';
import { flushWrites } from '../server/store.mjs';
import { host } from '../server/host.mjs';
import { createTrackerUpdate, CHECK_AGAIN_MS } from '../server/update/tracker-update.mjs';
import { testContext } from './helpers.mjs';

const app = { version: '9.9.9', zip: 'RumbleTracker-9.9.9-win-x64.zip', zipSha256: 'a'.repeat(64), exeSha256: 'b'.repeat(64) };
const until = async (fn) => { for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 10)); };

// An update that GitHub answers with `found` (a release, or an error to throw); the download is handed in too.
const tracker = (ctx, { found = { version: '9.9.9', app }, ...more } = {}) => {
  const calls = { latest: 0 };
  const update = createTrackerUpdate(ctx, { applyDelay: 0, ...more, latest: async () => {
    calls.latest++;
    await new Promise((r) => setTimeout(r, 30));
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
  let news = 0, found = { version: '9.9.9', app };
  const { update, calls } = tracker(ctx, { found: () => found, onNews: () => news++ });
  await Promise.all([update.check(), update.check(), update.check()]);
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

test('a damaged user file is moved aside and reported; the rest loads', async (t) => {
  const { ctx, cleanup } = await testContext({ files: { 'plans.json': '{"broken": ',
    'names.json': { accounts: { a: 'Main' }, units: {} } } });
  t.after(cleanup); // (also when the test fails)
  assert.deepEqual(ctx.user.plans, {});
  assert.equal(ctx.user.names.accounts.a, 'Main');
  assert.equal(ctx.errorLog.list()[0].source, 'data file');
  assert.ok((await readdir(ctx.paths.DATA)).some((n) => n.startsWith('plans.json.corrupt-')));
});

test('a user file that holds something else than the tracker keeps in it is moved aside too', async (t) => {
  const { ctx, cleanup } = await testContext({ files: { 'names.json': 'null', 'plans.json': '[1]', 'armies.json': '7',
    'talents.json': { a: { u: [1] } }, 'notified.json': { sent: { k: '2026-01-01T00:00:00.000Z' } } } });
  t.after(cleanup); // (also when the test fails)
  assert.deepEqual([ctx.user.names, ctx.user.plans, ctx.user.armies], [{ accounts: {}, units: {} }, {}, {}]);
  assert.deepEqual(ctx.user.talents, { a: { u: [1] } }, 'a whole file is read as it is');
  // a part that is only missing is filled in, and the file kept
  assert.deepEqual(ctx.user.sentLog, { sent: { k: '2026-01-01T00:00:00.000Z' }, log: [], pending: [] });
  assert.equal(ctx.user.notifyBaseline, false);
  const moved = (await readdir(ctx.paths.DATA)).filter((n) => n.includes('.corrupt-')).map((n) => n.split('.corrupt-')[0]).sort();
  assert.deepEqual(moved, ['armies.json', 'names.json', 'plans.json']);
  assert.equal(ctx.errorLog.list().length, 3);
});

test('what a file holds for one account that is something else is dropped, and the other accounts stay', async (t) => {
  const army = { id: 'x', name: 'Rush', leader: null, minis: [null, null, null, null, null, null], talents: {}, tags: [] };
  const { ctx, cleanup } = await testContext({ files: { 'armies.json': { a: 7, b: [army] }, 'grid_history.json': { a: [1] },
    'progress.json': { a: 'text', b: { days: [] } }, 'talents.json': { a: [1], b: { u: [0] } } } });
  t.after(cleanup); // (also when the test fails)
  assert.deepEqual(ctx.user.armies, { b: [army] });
  assert.deepEqual([ctx.user.gridHistory, ctx.user.progress, ctx.user.talents], [{ a: [] }, { b: { days: [] } }, { b: { u: [0] } }]);
  assert.equal(ctx.errorLog.list().filter((e) => e.source === 'data file').length, 4);
  // the files are written as they are now, and each as it was is kept beside it
  await flushWrites();
  assert.deepEqual(JSON.parse(await readFile(path.join(ctx.paths.DATA, 'armies.json'), 'utf8')), { b: [army] });
  const kept = (await readdir(ctx.paths.DATA)).filter((n) => n.includes('.corrupt-'));
  assert.deepEqual(kept.map((n) => n.split('.corrupt-')[0]).sort(), ['armies.json', 'grid_history.json', 'progress.json', 'talents.json']);
  const copy = kept.find((n) => n.startsWith('armies.json'));
  assert.deepEqual(JSON.parse(await readFile(path.join(ctx.paths.DATA, copy), 'utf8')), { a: 7, b: [army] });
  assert.match(ctx.errorLog.list().find((e) => e.message.startsWith('armies.json')).message, /kept as armies\.json\.corrupt-/);
  // the same after a restore: repair() says which were changed
  ctx.user.plans.a = 7;
  assert.deepEqual(ctx.user.repair(), { dropped: ['plans'], corrected: [] });
  assert.deepEqual(ctx.user.plans, {});
});

test('of a list, only the entries that are something else are dropped', async (t) => {
  const army = (i) => ({ id: `x${i}`, name: `Army ${i}`, leader: null, minis: [null, null, null, null, null, null], talents: {},
    tags: [] });
  const grid = { seen: 't', refresh: 'r', items: [] };
  const { ctx, cleanup } = await testContext({ files: {
    'armies.json': { a: [army(1), null, army(2), 'text'] },
    'grid_history.json': { a: [grid, { seen: 't2' }] },
    'pvp_history.json': { a: [{ t: '1' }, 7] },
    'progress.json': { a: { first: null, days: [{ day: '2026-01-01' }, 7] }, b: { first: null } } } });
  t.after(cleanup); // (also when the test fails)
  assert.deepEqual(ctx.user.armies, { a: [army(1), army(2)] });
  // (the entries that stay get the ID that entries of an older tracker lack)
  const [seen] = ctx.user.gridHistory.a, [reading] = ctx.user.pvpHistory.a;
  assert.deepEqual([ctx.user.gridHistory, ctx.user.pvpHistory], [{ a: [{ ...grid, id: seen.id }] }, { a: [{ t: '1', id: reading.id }] }]);
  assert.ok(seen.id && reading.id && seen.id !== reading.id);
  // (a progress without its days has an empty list of them, and that is nothing to report)
  assert.deepEqual(ctx.user.progress, { a: { first: null, days: [{ day: '2026-01-01' }] }, b: { first: null, days: [] } });
  const told = ctx.errorLog.list().filter((e) => e.source === 'data file').map((e) => e.message);
  assert.equal(told.length, 4);
  assert.match(told.find((m) => m.startsWith('armies.json')), /2 entries of its list were left out; the rest is as it was/);
  assert.match(told.find((m) => m.startsWith('pvp_history.json')), /One entry of its list was left out/);
});

test('damaged game tables throw, so the caller can have them read again', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  await writeFile(path.join(ctx.paths.STATIC, 'rules.json'), '{nope');
  await assert.rejects(ctx.tables.load(), /rules\.json is not valid JSON/);
});
