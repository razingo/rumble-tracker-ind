// The HTTP server: what only the exe does, its settings, and folders.
// Through real requests to a tracker's server (test/tracker-server.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, mkdir, rm } from 'node:fs/promises';
import { createRoutes } from '../server/http/routes.mjs';
import { cleanAppSettings } from '../server/userdata.mjs';
import { until, scratchDir, testContext } from './helpers.mjs';
import look from '../desktop/look.cjs';
import picker from '../desktop/picker.cjs';
import { startTracker } from './tracker-server.mjs';

let ctx, api, base, calls, github, stop;
before(async () => { ({ ctx, api, base, calls, github, stop } = await startTracker()); });
after(() => stop());

test('turns Start with Windows on and off', async () => {
  assert.equal((await api('GET', '/api/settings')).body.startWithWindows, false);
  assert.equal((await api('POST', '/api/settings', { startWithWindows: true })).body.startWithWindows, true);
  assert.equal(calls.autostart, true);
  assert.equal((await api('POST', '/api/settings', { startWithWindows: false })).body.startWithWindows, false);
  assert.equal(calls.autostart, false);
});

test('saves what closing the window does', async () => {
  assert.equal((await api('GET', '/api/settings')).body.closeWindow, 'ask');
  assert.equal((await api('POST', '/api/settings', { closeWindow: 'tray' })).body.closeWindow, 'tray');
  assert.equal(ctx.user.appSettings.closeWindow, 'tray');
  assert.equal((await api('POST', '/api/settings', { closeWindow: 'later' })).status, 400);
  // a saved choice that isn't one any more falls back to asking
  assert.deepEqual(cleanAppSettings({ closeWindow: 'later' }), { closeWindow: 'ask', checkUpdates: true });
  assert.deepEqual(cleanAppSettings(undefined), { closeWindow: 'ask', checkUpdates: true });
});

test('turns the check for new versions off and on', async () => {
  github.version = '9.9.9';
  await ctx.appUpdate.check();
  assert.equal((await api('GET', '/api/state')).body.update.version, '9.9.9');
  assert.equal((await api('GET', '/api/settings')).body.checkUpdates, true);
  assert.equal((await api('POST', '/api/settings', { checkUpdates: false })).body.checkUpdates, false);
  assert.equal(ctx.user.appSettings.checkUpdates, false);
  // (the check is not awaited by the request, so it is waited for)
  await until(async () => (await api('GET', '/api/state')).body.update === null);
  assert.equal((await api('GET', '/api/state')).body.update, null, 'a check follows at once, which forgets the version found');
  const before = calls.checks;
  assert.equal((await api('POST', '/api/settings', { checkUpdates: true })).body.checkUpdates, true);
  await until(() => calls.checks === before + 1);
  assert.equal(calls.checks, before + 1, 'and GitHub is asked again');
  github.version = '1.0.0';
  await ctx.appUpdate.check();
});

test('the page asks for a check when its window comes into view, at most every few minutes', async () => {
  const before = calls.checks;
  github.now += 10 * 60000;
  assert.equal((await api('POST', '/api/update/check', {})).status, 200);
  assert.equal(calls.checks, before + 1);
  await api('POST', '/api/update/check', {});
  assert.equal(calls.checks, before + 1, 'not again so soon');
  github.now += 10 * 60000;
  github.error = 'GitHub answered 503.';
  await api('POST', '/api/update/check', {});
  assert.equal(calls.checks, before + 2);
  const s = (await api('GET', '/api/settings')).body;
  assert.equal(s.lastUpdateCheck, new Date(github.now).toISOString());
  assert.equal(s.updateCheckError, 'GitHub answered 503.');
  github.error = null;
});

test('running from source, there are no routes that act on the exe', async () => {
  const source = await testContext();
  try {
    const routes = createRoutes(source.ctx, {});
    const exeOnly = ['quit', 'update', 'screenshot', 'show-window', 'uninstall'].map((r) => `POST /api/${r}`);
    assert.deepEqual(exeOnly.filter((r) => routes.has(r)), []);
    assert.ok(routes.has('POST /api/update/later'), 'Later is there too: the pop-up opens GitHub Releases from source');
  } finally {
    await source.cleanup();
  }
});

test('in the exe, Download now needs a version found, Later shows in the state, and Quit stops the tracker', async () => {
  assert.equal((await api('POST', '/api/update', {})).status, 409, 'nothing to install yet');
  github.version = '9.9.9';
  await ctx.appUpdate.check();
  await api('POST', '/api/update/later', {});
  assert.equal((await api('GET', '/api/state')).body.update.later, true);
  github.version = '1.0.0';
  await ctx.appUpdate.check();
  assert.equal((await api('POST', '/api/quit', {})).status, 200);
  assert.deepEqual(calls.quit, ['Quit from the page']);
});

test("Take a screenshot in Report a problem asks the launcher for Windows' snipping overlay, once, and answers at once", async () => {
  const { host } = await import('../server/host.mjs');
  let taken = 0;
  host.attach({ options: {}, takeScreenshot: () => taken++ });
  const answer = await api('POST', '/api/screenshot', {});
  assert.deepEqual([answer.status, answer.body], [200, { ok: true }]);
  assert.equal(taken, 1);
});

test("the exe's window is shown on request, and the tracker uninstalls", async () => {
  const { host } = await import('../server/host.mjs');
  let shown = 0, uninstalled = 0;
  host.attach({ options: {}, showWindow: () => shown++, uninstall: () => uninstalled++ });
  // the exe started again: the running tracker shows its window
  assert.equal((await api('POST', '/api/show-window', {})).status, 200);
  assert.equal(shown, 1);
  // Uninstall in Settings, once the answer has reached the page
  assert.equal((await api('POST', '/api/uninstall', {})).status, 200);
  assert.equal(uninstalled, 1);
});

test("the tracker's folder: a move from Settings is noted, then the tracker restarts; a folder is opened only by its kind", async () => {
  const { host } = await import('../server/host.mjs');
  const { writeFile } = await import('node:fs/promises');
  const scratch = scratchDir('rt-http-storage-');
  const dir = scratch.dir;
  const storage = { folder: path.join(dir, 'now', 'RumbleTracker'), note: path.join(dir, 'roaming', 'location.json') };
  await mkdir(path.join(storage.folder, 'data'), { recursive: true });
  await mkdir(path.dirname(storage.note), { recursive: true });
  await writeFile(storage.note, JSON.stringify({ folder: storage.folder }));
  let restarted = 0;
  const reading = ctx.gameData;
  try {
    // where the folder is set by the one who started the tracker, there is no choice
    host.attach({ options: {}, restart: () => restarted++ });
    assert.equal((await api('GET', '/api/settings')).body.storageFolder, null);
    assert.match((await api('POST', '/api/storage', { folder: path.join(dir, 'games') })).body.error,
      /Only RumbleTracker\.exe can move its folder/);
    host.attach({ options: { storage }, restart: () => restarted++ });
    assert.equal((await api('GET', '/api/settings')).body.storageFolder, storage.folder);
    // not while the game data is read, nor to a folder that will not do
    ctx.gameData = { ...reading, reading: true };
    assert.match((await api('POST', '/api/storage', { folder: path.join(dir, 'games') })).body.error, /game data is being read/);
    ctx.gameData = { ...reading, reading: false };
    assert.match((await api('POST', '/api/storage', { folder: 'games' })).body.error, /whole path/);
    assert.equal(restarted, 0);
    const moved = await api('POST', '/api/storage', { folder: path.join(dir, 'games') });
    assert.deepEqual([moved.status, moved.body.folder], [200, path.join(dir, 'games', 'RumbleTracker')]);
    assert.deepEqual(JSON.parse(await readFile(storage.note, 'utf8')), { folder: storage.folder, moveTo: moved.body.folder,
      made: [moved.body.folder, path.join(dir, 'games')] });
    assert.equal(restarted, 1);
    // (a folder of a kind that is known would open in Explorer, so only the refusal is tried)
    assert.equal((await api('POST', '/api/open-folder', { which: path.join(dir, 'games') })).status, 400);
    assert.equal((await api('POST', '/api/open-folder', {})).status, 400);
    // a folder that is gone is said, not handed to Explorer (which would open another folder in its place)
    host.attach({ options: { storage: { ...storage, folder: path.join(dir, 'gone') } } });
    const gone = await api('POST', '/api/open-folder', { which: 'storage' });
    assert.deepEqual([gone.status, gone.body.error], [404, `That folder is gone: ${path.join(dir, 'gone')}`]);
    // and the game's folder the same, as the page's button for it would otherwise open Explorer at another folder
    calls.gameFolder = path.join(dir, 'game gone');
    const noGame = await api('POST', '/api/open-folder', { which: 'game' });
    assert.deepEqual([noGame.status, noGame.body.error], [404, `That folder is gone: ${path.join(dir, 'game gone')}`]);
  } finally {
    calls.gameFolder = '';
    ctx.gameData = reading;
    host.attach({ options: {} });
    scratch.cleanup();
  }
});

test('the page\'s look is a style sheet written from the one place that has it', async () => {
  const r = await fetch(`${base}/styles/look.css`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/css/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(await r.text(), look.lookCss());
});

test('the folders for the page\'s folder picker, and a new one', async () => {
  const dir = path.join(ctx.paths.DATA, 'picker');
  await mkdir(path.join(dir, 'Games'), { recursive: true });
  try {
    const disks = (await api('GET', '/api/folders')).body;
    assert.equal(disks.path, '');
    assert.deepEqual(disks.words, picker.WORDS, 'with the words on the picker, the same on every picker');
    assert.ok(disks.folders.length > 0, 'the disks are listed');
    const listed = await api('GET', `/api/folders?dir=${encodeURIComponent(dir)}`);
    assert.deepEqual([listed.status, listed.body.folders], [200, [{ name: 'Games', path: path.join(dir, 'Games') }]]);
    const made = await api('POST', '/api/folders', { dir, name: 'Rumble' });
    assert.deepEqual([made.status, made.body.path], [200, path.join(dir, 'Rumble')]);
    assert.match((await api('POST', '/api/folders', { dir, name: 'Rumble' })).body.error, /already/);
    assert.match((await api('GET', '/api/folders?dir=Games')).body.error, /whole path/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a notification click that names a tab is passed to the page, and any other name is not', async () => {
  const { host } = await import('../server/host.mjs');
  host.attach({ options: {}, showWindow: () => {} });
  const seen = async () => (await api('GET', '/api/state')).body.showTab;
  const before = await seen();
  await api('POST', '/api/show-window', { tab: 'nothing' });
  await api('POST', '/api/show-window', { tab: '../x' });
  assert.deepEqual(await seen(), before, 'a name the page has no tab for changes nothing');
  assert.equal((await api('POST', '/api/show-window', { tab: 'calendar' })).status, 200);
  const first = await seen();
  assert.equal(first.tab, 'calendar');
  await api('POST', '/api/show-window', { tab: 'calendar' });
  assert.equal((await seen()).n, first.n + 1, 'asked again: the page sees a new request');
});
