// The HTTP server and API handlers, through real requests to a server on a free port.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, mkdir, rm } from 'node:fs/promises';
import { createHttpServer } from '../server/http/server.mjs';
import { createRoutes } from '../server/http/routes.mjs';
import { addArmory, armoryFile } from '../server/http/handlers.mjs';
import { cleanArmy } from '../server/rules.mjs';
import { flushWrites } from '../server/store.mjs';
import { cleanAppSettings } from '../server/userdata.mjs';
import { testContext, hexId, RULES, freePort, until, scratchDir } from './helpers.mjs';
import look from '../desktop/look.cjs';
import picker from '../desktop/picker.cjs';
import { createTrackerUpdate } from '../server/update/tracker-update.mjs';

const ACC = hexId(1, 1), UNIT = hexId(0xa, 0xb), OTHER = hexId(0xc, 0xd);
let ctx, cleanup, server, base;
const calls = { quit: [], checks: 0, autostart: false };
// what GitHub answers the update checks with (a version, or an error), and the clock they are made by
const github = { version: '1.0.0', error: null, now: Date.now() };

const api = async (method, p, body, headers = {}) => {
  const r = await fetch(`${base}${p}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}),
    ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};

before(async () => {
  ({ ctx, cleanup } = await testContext({ standalone: true }));
  ctx.port = await freePort();
  ctx.accounts.set(ACC, { snapshot: { units: [{ id: UNIT, level: 1 }], currencies: [] }, events: [] });
  ctx.user.pvpHistory[ACC] = [{ id: 'P1', t: 'T1', season: 's', honor: 5, vp: 50, dh: 5, dv: 50, unexplained: true }];
  ctx.appUpdate = createTrackerUpdate(ctx, { now: () => github.now, latest: async () => {
    calls.checks++;
    if (github.error) throw new Error(github.error);
    return { version: github.version, app: null };
  } });
  server = createHttpServer(ctx, {
    // (what the tracker does after its answer is done at once here, so no test waits for it)
    afterAnswer: (fn) => fn(),
    shutdown: (reason) => calls.quit.push(reason),
    notifier: { test: async () => true },
    gameRunning: async () => false,
    autostart: { get: async () => calls.autostart, set: async (on) => {
      calls.autostart = on;
      return true;
    } },
  });
  await new Promise((r) => server.listen(ctx.port, '127.0.0.1', r));
  base = `http://localhost:${ctx.port}`;
});
after(async () => {
  server.close();
  await flushWrites();
  await cleanup();
});

test('state, and "unchanged" for a revision the page already has', async () => {
  const s = (await api('GET', '/api/state')).body;
  assert.equal(s.account, ACC);
  assert.equal(s.units[0].slug, 'kobold-miner');
  assert.equal(s.pvpLog.length, 0); // no PvP reading in the snapshot yet
  const u = (await api('GET', `/api/state?rev=${s.rev}&for=${ACC}`)).body;
  assert.equal(u.unchanged, true);
  assert.deepEqual(Object.keys(u).sort(), ['closeWindow', 'gameRunning', 'lastError', 'lastScan', 'problems', 'rev', 'unchanged',
    'update']);
  // what closing the exe's window does comes with every answer, so the page can tell the window at once
  assert.equal(u.closeWindow, ctx.user.appSettings.closeWindow);
  assert.equal(s.closeWindow, ctx.user.appSettings.closeWindow);
  assert.ok(['ask', 'tray', 'quit'].includes(s.closeWindow));
  // Another account or an old revision gets the full state.
  assert.equal((await api('GET', `/api/state?rev=${s.rev - 1}&for=${ACC}`)).body.unchanged, undefined);
});

test('the page, game data and refused requests', async () => {
  assert.equal((await fetch(`${base}/`)).status, 200);
  const rules = await fetch(`${base}/static/rules.json`);
  assert.equal(rules.status, 200);
  // a file the window already has is not sent again; one it has another version of is
  const again = (tag) => fetch(`${base}/static/rules.json`, { headers: { 'if-none-match': tag } });
  const same = await again(rules.headers.get('etag'));
  assert.deepEqual([same.status, await same.text()], [304, '']);
  assert.equal((await again('"other"')).status, 200);
  assert.equal((await fetch(`${base}/static/../../data/names.json`)).status, 404);
  assert.equal((await fetch(`${base}/%E0%A4%A`)).status, 400);
  assert.equal((await api('POST', '/api/name', { kind: 'account', id: ACC, value: 'x' }, { origin: 'https://evil.example' })).status, 403);
  const form = await fetch(`${base}/api/quit`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(form.status, 403);
  // a body that is JSON, but no request (the handlers read named parts)
  for (const body of ['null', '[1]', '7', '{"cut":']) {
    const r = await fetch(`${base}/api/name`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    assert.equal(r.status, 400, body);
  }
  assert.equal(ctx.errorLog.list().length, 0); // none of these is a server error
});

test('saves account names and unit assignments', async () => {
  const rev = ctx.rev;
  assert.equal((await api('POST', '/api/name', { kind: 'account', id: ACC, value: ' Main ' })).status, 200);
  assert.equal(ctx.user.names.accounts[ACC], 'Main');
  assert.ok(ctx.rev > rev);
  assert.equal((await api('POST', '/api/name', { kind: 'unit', id: OTHER, value: 'kobold-miner' })).status, 409); // taken by UNIT
  assert.equal((await api('POST', '/api/name', { kind: 'unit', id: OTHER, value: 'nope' })).status, 400);
  assert.equal((await api('POST', '/api/name', { kind: 'unit', id: OTHER, value: 'footmen' })).status, 200);
  assert.equal((await api('POST', '/api/name', { kind: 'x', id: ACC, value: 'a' })).status, 400);
  await flushWrites();
  assert.equal(JSON.parse(await readFile(path.join(ctx.paths.DATA, 'names.json'), 'utf8')).units[OTHER], 'footmen');
});

test('talents, army slots, plans, drafts and saved armies are cleaned', async () => {
  assert.deepEqual((await api('POST', '/api/talents', { account: ACC, unitId: UNIT, picks: [2, 2, 7, 0] })).body.picks, [0, 2]);
  const slots = (await api('POST', '/api/army', { account: ACC, unitId: UNIT,
    slots: Array.from({ length: 7 }, (_, i) => ({ type: 'Melee', tier: 9, boost: true })) })).body.slots;
  assert.equal(slots[0].type, 'Leader');
  assert.equal(slots[1].tier, RULES.armySlots.tiers.length - 1, 'a tier past the last is the last');
  assert.deepEqual(slots.map((s) => !!s.boost), [false, false, false, false, false, false, true]);
  assert.equal((await api('POST', '/api/army', { account: ACC, unitId: UNIT, slots: [] })).status, 400);
  assert.equal((await api('POST', '/api/plans', { account: ACC, eventId: 'ev', plan: { cost: 50, label: 'x' } })).status, 200);
  assert.equal(ctx.user.plans[ACC].ev.cost, 50);
  await api('POST', '/api/plans', { account: ACC, eventId: 'ev', plan: null });
  assert.equal(ctx.user.plans[ACC].ev, undefined);
  const rev = ctx.rev;
  assert.equal((await api('POST', '/api/draft', { account: ACC,
    draft: { name: 'D', leader: 'kobold-miner', minis: ['footmen', 'Not A Key'] } })).status, 200);
  assert.equal(ctx.rev, rev); // drafts don't bump the revision
  assert.deepEqual(ctx.user.drafts[ACC].minis.slice(0, 2), ['footmen', null]);
  const armies = (await api('POST', '/api/armies', { account: ACC, armies: [{ name: '', tags: ['a', 'A', ' b '] }] })).body.armies;
  assert.deepEqual([armies[0].name, armies[0].tags], ['Army', ['a', 'b']]);
  assert.equal((await api('POST', '/api/armies', { account: ACC, armies: Array(51).fill({}) })).status, 400);
});

test('every save of what the page shows tells the page; the army being edited does not', async () => {
  const army = { id: 'r1', name: 'R', leader: 'kobold-miner', minis: [] };
  const saves = [
    ['/api/name', { kind: 'account', id: ACC, value: 'Main' }],
    ['/api/talents', { account: ACC, unitId: UNIT, picks: [1] }],
    ['/api/army', { account: ACC, unitId: UNIT, slots: Array.from({ length: 7 }, () => ({ type: 'Melee', tier: 1 })) }],
    ['/api/plans', { account: ACC, eventId: 'rev', plan: null }],
    ['/api/armies/save', { account: ACC, army }],
    ['/api/armies/delete', { account: ACC, id: 'r1' }],
    ['/api/armory/import', { account: ACC, file: armoryFile([]) }],
    ['/api/pvp/result', { account: ACC, id: 'P1', result: null }],
    ['/api/notifications', { settings: ctx.user.notifySettings }],
  ];
  for (const [url, body] of saves) {
    const rev = ctx.rev;
    assert.equal((await api('POST', url, body)).status, 200, url);
    assert.ok(ctx.rev > rev, `${url} moves the revision, so the page fetches what it shows again`);
  }
  const rev = ctx.rev;
  await api('POST', '/api/draft', { account: ACC, draft: { name: 'D' } });
  assert.equal(ctx.rev, rev, 'the army being edited is already on the page that sent it');
});

test('saved armies are saved and deleted one by one', async () => {
  const other = 'f'.repeat(32);
  const save = (army) => api('POST', '/api/armies/save', { account: other, army });
  const first = (await save({ name: 'One', leader: 'No Such Key' })).body.army;
  assert.match(first.id, /^[0-9a-f-]{36}$/);
  assert.equal(first.leader, null);
  await save({ name: 'Two' });
  assert.equal((await save({ ...first, name: 'One again' })).body.army.id, first.id);
  assert.deepEqual(ctx.user.armies[other].map((a) => a.name), ['One again', 'Two']);
  assert.equal((await api('POST', '/api/armies/delete', { account: other, id: first.id })).status, 200);
  assert.equal((await api('POST', '/api/armies/delete', { account: other, id: first.id })).status, 200); // already gone
  assert.deepEqual(ctx.user.armies[other].map((a) => a.name), ['Two']);
  assert.equal((await api('POST', '/api/armies/delete', { account: other })).status, 400);
  assert.equal((await api('POST', '/api/armies/save', { account: other })).status, 400);
  // a full Armory takes no new army, and still saves over one of its own
  ctx.user.armies[other] = Array.from({ length: 50 }, (_, i) => ({ id: `x${i}`, name: `Army ${i}` }));
  assert.equal((await save({ name: 'One too many' })).status, 400);
  assert.equal((await save({ id: 'x3', name: 'Changed' })).status, 200);
  assert.equal(ctx.user.armies[other][3].name, 'Changed');
  delete ctx.user.armies[other];
});

test('exports the Armory and imports it, skipping armies already there', async () => {
  await api('POST', '/api/armies', { account: ACC, armies: [
    { id: 'x1', name: 'Rush', leader: 'kobold-miner', minis: ['footmen'], talents: { footmen: 1 }, description: 'Fast', tags: ['pvp'] },
  ] });
  const r = await fetch(`${base}/api/armory?account=${ACC}`);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="rumble-armory-\d{4}-\d{2}-\d{2}\.json"/);
  const file = await r.json();
  assert.equal(file.format, 'rumble-tracker-armory');
  assert.deepEqual(file.armies, [{ name: 'Rush', leader: 'kobold-miner', minis: ['footmen', null, null, null, null, null],
    talents: { footmen: 1 }, description: 'Fast', tags: ['pvp'] }]);
  let res = await api('POST', '/api/armory/import', { account: ACC, file });
  assert.deepEqual(res.body, { ok: true, added: 0, duplicates: 1, full: 0, leftOut: 0 });
  file.armies.push({ ...file.armies[0], name: 'Rush 2' });
  res = await api('POST', '/api/armory/import', { account: ACC, file });
  assert.deepEqual([res.body.added, res.body.duplicates], [1, 1]);
  const saved = ctx.user.armies[ACC];
  assert.deepEqual(saved.map((a) => a.name), ['Rush', 'Rush 2']);
  assert.notEqual(saved[1].id, saved[0].id);
  assert.equal((await api('POST', '/api/armory/import', { account: ACC, file: { armies: [] } })).status, 400);
});

test('an imported Armory is cleaned and stops at the limit, and says what it left out', () => {
  const file = armoryFile(Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, name: `A${i}`, leader: 'tirion', minis: ['a'],
    talents: {}, description: '', tags: [] })));
  const r = addArmory([], file);
  assert.deepEqual([r.added, r.duplicates, r.full, r.leftOut], [50, 0, 10, 0]);
  assert.equal(new Set(r.armies.map((a) => a.id)).size, 50);
  assert.equal(addArmory([], { format: 'other', armies: [] }), null);
  // a mini the game data here does not list is kept, as a restore keeps it: the file may be from a newer game patch
  const newer = addArmory([], armoryFile([{ id: 'n', name: 'Newer', leader: 'a-leader-from-a-later-patch',
    minis: ['a', 'a-mini-from-a-later-patch'], talents: { 'a-mini-from-a-later-patch': 2 }, description: '', tags: [] }]));
  assert.deepEqual([newer.armies[0].leader, newer.armies[0].minis.slice(0, 2), newer.armies[0].talents, newer.leftOut],
    ['a-leader-from-a-later-patch', ['a', 'a-mini-from-a-later-patch'], { 'a-mini-from-a-later-patch': 2 }, 0]);
  // what is no mini's key at all (a file changed by hand) is left out, and counted
  const edited = armoryFile([{ id: 'e', name: 'Edited', leader: 'Not A Key', minis: ['a', 'Also Bad', 7, '', null], talents: {},
    description: '', tags: [] }]);
  const cut = addArmory([], edited);
  assert.deepEqual([cut.armies[0].leader, cut.armies[0].minis.slice(0, 3), cut.leftOut], [null, ['a', null, null], 3]);
  // an army not added (already there, or past the limit) has nothing left out to tell of
  assert.equal(addArmory(cut.armies, edited).leftOut, 0);
  const full = addArmory([], file).armies;
  assert.deepEqual([addArmory(full, edited).full, addArmory(full, edited).leftOut], [1, 0]);
});

test('marks an unexplained PvP change as a win or a loss', async () => {
  assert.equal((await api('POST', '/api/pvp/result', { account: ACC, id: 'P1', result: 'win' })).status, 200);
  assert.equal(ctx.user.pvpHistory[ACC][0].wins, 1);
  assert.equal((await api('POST', '/api/pvp/result', { account: ACC, id: 'nope', result: 'win' })).status, 400);
  assert.equal((await api('POST', '/api/pvp/result', { account: ACC, id: 'P1', result: null })).status, 200);
  assert.equal(ctx.user.pvpHistory[ACC][0].wins, undefined);
  // (an entry is named by its ID only)
  assert.equal((await api('POST', '/api/pvp/result', { account: ACC, t: 'T1', result: 'loss' })).status, 400);
  assert.equal((await api('POST', '/api/pvp/result', { account: ACC, result: 'win' })).status, 400);
});

test('each PvP season the tracker saw is summed up in the state, and one season\'s matches are asked for apart', async () => {
  const state = (await api('GET', `/api/state?account=${ACC}`)).body;
  assert.deepEqual(state.pvpSeasons.map((s) => [s.season, s.unexplained]), [['s', 1]]);
  assert.deepEqual((await api('GET', `/api/pvp/season?account=${ACC}&season=s`)).body.log.map((e) => e.id), ['P1']);
  assert.deepEqual((await api('GET', `/api/pvp/season?account=${ACC}&season=other`)).body.log, []);
});

test('a backup downloads as a file and restores; a part that holds something else comes back without it', async () => {
  const r = await fetch(`${base}/api/backup`);
  assert.match(r.headers.get('content-disposition'), /rumble-tracker-backup-\d{4}-\d{2}-\d{2}\.json/);
  const backup = await r.json();
  assert.ok(backup.data.pvp_history[ACC]);
  ctx.user.names.accounts[ACC] = 'Changed';
  const res = await api('POST', '/api/restore', { backup });
  assert.equal(res.status, 200);
  assert.ok(res.body.restored.includes('pvp_history'));
  assert.equal(res.body.labels.pvp_history, 'PvP history', 'with what the page calls each part');
  assert.equal(ctx.user.names.accounts[ACC], 'Main');
  assert.deepEqual(res.body.incomplete, []);
  assert.equal((await api('POST', '/api/restore', { backup: { format: 'x' } })).status, 400);
  // a part that holds something else for an account is restored without it, and the answer says which part
  const armies = ctx.user.armies[ACC];
  const part = await api('POST', '/api/restore', { backup: { ...backup,
    data: { armies: { [ACC]: [...armies, 7] }, plans: { [ACC]: 'text' }, names: backup.data.names } } });
  assert.deepEqual([part.body.restored, part.body.incomplete], [['names', 'armies', 'plans'], ['armies', 'plans']]);
  assert.deepEqual([ctx.user.armies[ACC], ctx.user.plans[ACC]], [armies, undefined]);
  ctx.errorLog.clear(); // (the two parts left out are noted as problems)
});

test('notification settings are saved whole, and a request without them changes nothing', async () => {
  const settings = (await api('GET', '/api/notifications')).body.settings;
  settings.quiet.on = true;
  assert.equal((await api('POST', '/api/notifications', { settings })).body.settings.quiet.on, true);
  for (const body of [{}, { settings: null }, { settings: [1] }]) {
    assert.equal((await api('POST', '/api/notifications', body)).status, 400, JSON.stringify(body));
  }
  assert.equal(ctx.user.notifySettings.quiet.on, true);
});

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

test('lists automatic backups and restores one by day', async () => {
  const { writeDailyBackup } = await import('../server/backup.mjs');
  ctx.user.names.accounts[ACC] = 'Backed up';
  await writeDailyBackup(ctx.paths.BACKUPS, ctx.user.backupFiles(), { now: new Date(2026, 10, 18, 12) });
  ctx.user.names.accounts[ACC] = 'Later';
  const list = (await api('GET', '/api/backups')).body.backups;
  assert.deepEqual(list.map((b) => b.day), ['2026-11-18']);
  assert.equal((await api('POST', '/api/backups/restore', { day: '2026-11-18' })).status, 200);
  assert.equal(ctx.user.names.accounts[ACC], 'Backed up');
  assert.equal((await api('POST', '/api/backups/restore', { day: '../names' })).status, 404);
  assert.equal((await api('POST', '/api/backups/restore', { day: '2020-01-01' })).status, 404);
});

test('a restore can be undone, and the undo too, even after the daily backup is written again', async () => {
  const { writeDailyBackup } = await import('../server/backup.mjs');
  ctx.user.names.accounts[ACC] = 'Old';
  await writeDailyBackup(ctx.paths.BACKUPS, ctx.user.backupFiles(), { now: new Date(2026, 10, 18, 12) });
  ctx.user.names.accounts[ACC] = 'Entered since';
  assert.equal((await api('POST', '/api/backups/restore', { day: '2026-11-18' })).status, 200);
  assert.equal(ctx.user.names.accounts[ACC], 'Old');
  // (as when the tracker stops: today's backup now holds the restored data)
  await writeDailyBackup(ctx.paths.BACKUPS, ctx.user.backupFiles(), { now: new Date(2026, 10, 18, 13) });
  assert.ok((await api('GET', '/api/backups')).body.beforeRestore.created);
  assert.equal((await api('POST', '/api/backups/restore', { before: true })).status, 200);
  assert.equal(ctx.user.names.accounts[ACC], 'Entered since');
  assert.equal((await api('POST', '/api/backups/restore', { before: true })).status, 200);
  assert.equal(ctx.user.names.accounts[ACC], 'Old');
});

test('a file that is not a backup leaves the copy from before the last restore alone', async () => {
  const { readBeforeRestore } = await import('../server/backup.mjs');
  const before = JSON.stringify(await readBeforeRestore(ctx.paths.BACKUPS));
  assert.equal((await api('POST', '/api/restore', { backup: { format: 'x' } })).status, 400);
  assert.equal(JSON.stringify(await readBeforeRestore(ctx.paths.BACKUPS)), before);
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
  } finally {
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

test('an army keeps a mini the game data does not know, whichever way it comes in', async () => {
  const account = hexId(7, 7);
  const later = 'a-mini-from-a-later-patch';
  // an army made where the game has a newer patch than this tracker has read
  const army = { id: 'r1', name: 'Newer', leader: 'kobold-miner', minis: ['footmen', later, null, null, null, null],
    talents: { [later]: 1 }, description: '', tags: [] };
  const kept = (a) => [a.minis[1], a.talents];
  const whole = [later, { [later]: 1 }];
  try {
    // edited on the page
    assert.equal((await api('POST', '/api/draft', { account, draft: army })).status, 200);
    assert.deepEqual(kept(ctx.user.drafts[account]), whole);
    // saved, as a new army (nothing here had the mini before)
    const saved = await api('POST', '/api/armies/save', { account, army });
    assert.deepEqual([saved.status, kept(saved.body.army)], [200, whole]);
    // all armies at once, as an older page sends them
    const all = await api('POST', '/api/armies', { account, armies: [army, { ...army, id: 'r2' }] });
    assert.deepEqual(all.body.armies.map(kept), [whole, whole]);
    // imported from an Armory file
    const file = { format: 'rumble-tracker-armory', version: 1, armies: [{ ...army, name: 'From a friend' }] };
    const imported = await api('POST', '/api/armory/import', { account, file });
    assert.deepEqual([imported.body.added, imported.body.leftOut], [1, 0]);
    assert.deepEqual(kept(ctx.user.armies[account].find((a) => a.name === 'From a friend')), whole);
    // and the rulebook itself, which a restore and a load go by
    assert.deepEqual(kept(cleanArmy(army)), whole);
  } finally {
    delete ctx.user.armies[account];
    delete ctx.user.drafts[account];
  }
});

test('a restore that brings settings does what a change in Settings does', async () => {
  const before = calls.checks;
  const restore = async (data) => api('POST', '/api/restore', { backup: { format: 'rumble-tracker-backup', version: 1, data } });
  await restore({ names: { accounts: {}, units: {} } });
  assert.equal(calls.checks, before, 'no settings: no check');
  await restore({ settings: { closeWindow: 'ask', checkUpdates: true } });
  // (the check is not awaited by the request; a stray one from the first restore would make this one too many)
  await until(() => calls.checks >= before + 1);
  assert.equal(calls.checks, before + 1, 'a check, which also forgets a version found when they are turned off');
});

test('Settings is told when notifications are for an account that isn\'t on this PC', async () => {
  const settings = (await api('GET', '/api/notifications')).body.settings;
  const away = hexId(0xe, 0xe);
  await api('POST', '/api/notifications', { settings: { ...settings, account: away } });
  const told = (await api('GET', '/api/notifications')).body;
  assert.deepEqual([told.settings.account, told.away?.id], [away, away], 'kept, and named as away');
  assert.match(told.away.label, /^Account …/);
  await api('POST', '/api/notifications', { settings: { ...settings, account: ACC } });
  assert.equal((await api('GET', '/api/notifications')).body.away, null, 'an account on this PC is not away');
  await api('POST', '/api/notifications', { settings });
});
