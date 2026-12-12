// The HTTP server: the state, the page, and saving what the player enters.
// Through real requests to a tracker's server (test/tracker-server.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { armoryFile } from '../server/http/armory.mjs';
import { FAILED } from '../server/http/server.mjs';
import { flushWrites } from '../server/store.mjs';
import { RULES, hexId } from './helpers.mjs';
import { startTracker, ACC, UNIT, OTHER } from './tracker-server.mjs';

let ctx, api, base, stop;
before(async () => { ({ ctx, api, base, stop } = await startTracker()); });
after(() => stop());

test('state, and "unchanged" for a revision the page already has', async () => {
  const s = (await api('GET', '/api/state')).body;
  assert.equal(s.account, ACC);
  assert.equal(s.units[0].slug, 'kobold-miner');
  assert.equal(s.pvpLog.length, 0); // no PvP reading in the snapshot yet
  const u = (await api('GET', `/api/state?rev=${s.rev}&for=${ACC}`)).body;
  assert.equal(u.unchanged, true);
  assert.deepEqual(Object.keys(u).sort(), ['closeWindow', 'gameRunning', 'lastError', 'lastScan', 'launcherAsking', 'problems',
    'restores', 'rev', 'showTab', 'unchanged', 'update']);
  // what closing the exe's window does comes with every answer, so the page can tell the window at once
  assert.equal(u.closeWindow, ctx.user.appSettings.closeWindow);
  assert.equal(s.closeWindow, ctx.user.appSettings.closeWindow);
  assert.equal(s.closeWindow, 'ask', 'a new install asks');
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
  // an address under /api/ the tracker doesn't have, whatever the method, is a JSON answer saying so
  for (const method of ['GET', 'POST']) {
    const none = await api(method, '/api/no-such-thing', method === 'POST' ? {} : undefined);
    assert.deepEqual([none.status, none.body.code], [404, 'not_found'], method);
  }
  // every refusal says what kind it is
  const stale = await api('POST', '/api/talents', { account: 'f'.repeat(32), unitId: ACC, picks: [] });
  assert.deepEqual([stale.status, stale.body.code], [400, 'stale'], 'an account the save does not have');
  assert.equal((await fetch(`${base}/api/armory?account=${'f'.repeat(32)}`)).status, 400, 'no export of another account');
  assert.equal(ctx.errorLog.list().length, 0); // none of these is a server error
});

test('a save that fails in the tracker is said plainly to the page; what happened goes to the problem list', async (t) => {
  const why = 'EPERM: operation not permitted, rename \'names.json.tmp\'';
  t.mock.method(ctx.user, 'setAccountName', async () => { throw new Error(why); });
  const r = await api('POST', '/api/name', { kind: 'account', id: ACC, value: 'X' });
  assert.equal(r.status, 500);
  assert.equal(r.body.error, FAILED);
  assert.ok(ctx.errorLog.list().some((e) => e.message.includes(why)));
  ctx.errorLog.clear();
});

test('saves account names and unit assignments', async () => {
  const rev = ctx.rev;
  assert.equal((await api('POST', '/api/name', { kind: 'account', id: ACC, value: ' Main ' })).status, 200);
  assert.equal(ctx.user.names.accounts[ACC], 'Main');
  assert.ok(ctx.rev > rev);
  // taken by UNIT
  assert.equal((await api('POST', '/api/name', { kind: 'unit', id: OTHER, value: 'kobold-miner' })).status, 409);
  assert.equal((await api('POST', '/api/name', { kind: 'unit', id: OTHER, value: 'nope' })).status, 400);
  assert.equal((await api('POST', '/api/name', { kind: 'unit', id: OTHER, value: 'footmen' })).status, 200);
  assert.equal((await api('POST', '/api/name', { kind: 'x', id: ACC, value: 'a' })).status, 400);
  await flushWrites();
  assert.equal(JSON.parse(await readFile(path.join(ctx.paths.DATA, 'names.json'), 'utf8')).units[OTHER], 'footmen');
});

test('an account name another account already has is refused, whatever its case', async () => {
  ctx.accounts.set(OTHER, { snapshot: null, events: [] });
  try {
    assert.equal((await api('POST', '/api/name', { kind: 'account', id: OTHER, value: 'Alt' })).status, 200);
    const r = await api('POST', '/api/name', { kind: 'account', id: ACC, value: ' alt ' });
    assert.deepEqual([r.status, r.body.error], [409, 'That name is used by another account.']);
    assert.notEqual(ctx.user.names.accounts[ACC], 'alt');
    // its own name again is no clash
    assert.equal((await api('POST', '/api/name', { kind: 'account', id: OTHER, value: 'ALT' })).status, 200);
  } finally {
    delete ctx.user.names.accounts[OTHER];
    ctx.accounts.delete(OTHER);
  }
});

test('talents, army slots, plans, drafts and saved armies are cleaned', async () => {
  assert.deepEqual((await api('POST', '/api/talents', { account: ACC, unitId: UNIT, picks: [2, 2, 7, 0] })).body.picks, [0, 2]);
  const slots = (await api('POST', '/api/army', { account: ACC, unitId: UNIT,
    slots: Array.from({ length: 7 }, (_, i) => ({ type: 'Melee', tier: 9, boost: true })) })).body.slots;
  assert.equal(slots[0].type, 'Leader');
  assert.equal(slots[1].tier, RULES.armySlots.tiers.length - 1, 'a tier past the last is the last');
  assert.deepEqual(slots.map((s) => !!s.boost), [false, false, false, false, false, false, true]);
  assert.equal((await api('POST', '/api/army', { account: ACC, unitId: UNIT, slots: [] })).status, 400);
  // no events read yet: no goal can be set
  ctx.tables.events = null;
  assert.equal((await api('POST', '/api/plans', { account: ACC, eventId: 'ev', plan: { cost: 50, label: 'x' } })).status, 400);
  ctx.tables.events = { events: [{ id: 'ev' }] };
  assert.equal((await api('POST', '/api/plans', { account: ACC, eventId: 'ev', plan: { cost: 50, label: 'x' } })).status, 200);
  assert.equal(ctx.user.plans[ACC].ev.cost, 50);
  // more rewards than a goal keeps is refused, not cut
  const many = Array.from({ length: 51 }, (_, i) => `${i}-0`);
  assert.equal((await api('POST', '/api/plans', { account: ACC, eventId: 'ev', plan: { cost: 5, label: 'x', picks: many } })).status,
    400);
  await api('POST', '/api/plans', { account: ACC, eventId: 'ev', plan: null });
  assert.equal(ctx.user.plans[ACC].ev, undefined);
  // a goal for an event the game data has none of is refused; clearing is open to any text
  ctx.tables.events = { events: [{ id: 'ev' }] };
  assert.equal((await api('POST', '/api/plans', { account: ACC, eventId: '__proto__', plan: { cost: 5, label: 'x' } })).status, 400);
  assert.equal((await api('POST', '/api/plans', { account: ACC, eventId: 'nope', plan: { cost: 5, label: 'x' } })).status, 400);
  assert.equal((await api('POST', '/api/plans', { account: ACC, eventId: 'nope', plan: null })).status, 200);
  assert.equal(Object.keys(ctx.user.plans[ACC]).length, 0);
  ctx.tables.events = null;
  // an event ID is plain: letters, digits, dashes and underscores, and no name an object already has
  for (const eventId of ['__proto__', 'constructor', 'a b', 'x'.repeat(81), '']) {
    assert.equal((await api('POST', '/api/plans', { account: ACC, eventId, plan: { cost: 5, label: 'x' } })).status, 400, eventId);
  }
  assert.equal(Object.getPrototypeOf(ctx.user.plans[ACC]), Object.prototype);
  assert.equal((await api('POST', '/api/plans', { account: ACC, eventId: 'Dark-Moon_2', plan: null })).status, 200);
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
    ['/api/armory/import', { account: ACC, file: armoryFile([{ name: 'Imported', leader: 'footmen', minis: [] }]) }],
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

test('notification settings are saved whole, and a request without them changes nothing', async () => {
  const settings = (await api('GET', '/api/notifications')).body.settings;
  settings.quiet.on = true;
  assert.equal((await api('POST', '/api/notifications', { settings })).body.settings.quiet.on, true);
  for (const body of [{}, { settings: null }, { settings: [1] }]) {
    assert.equal((await api('POST', '/api/notifications', body)).status, 400, JSON.stringify(body));
  }
  assert.equal(ctx.user.notifySettings.quiet.on, true);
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
