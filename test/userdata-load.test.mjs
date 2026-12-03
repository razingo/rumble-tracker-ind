// Loading the user's files (server/userdata.mjs): a damaged file or entry is moved aside or dropped and reported,
// and the rest loads. And damaged game tables (tables.load) throw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile, readFile, readdir } from 'node:fs/promises';
import { flushWrites } from '../server/store.mjs';
import { bringBackGrids } from '../server/userdata.mjs';
import { testContext } from './helpers.mjs';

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

test('G.R.I.D.s that 0.7.13 set aside come back once, in the order they were seen', async (t) => {
  const grid = (seen, mini) => ({ seen, refresh: `${seen}r`, items: [{ mini, rarity: 'e424917f' }] });
  const now = { id: 'n1', ...grid('2026-12-02T20:00:00Z', 'c') };
  const { ctx, cleanup } = await testContext({ files: {
    'grid_history.json': { a: [now], b: [] },
    // the history as 0.7.13 set it aside: older G.R.I.D.s, one also in the file, one broken, and a gone account
    'grid_history.json.corrupt-2026-12-02T20-52-10-479Z': { a: [grid('2026-11-17T22:05:27Z', 'a'), grid('2026-11-20T10:00:00Z', 'b'),
      { ...now, id: undefined }, { seen: 'x', items: 7 }], gone: [grid('2026-11-18T00:00:00Z', 'z')] },
    'grid_history.json.corrupt-2026-12-02T23-29-18-903Z': '{"broken": ' } });
  t.after(cleanup); // (also when the test fails)
  const a = ctx.user.gridHistory.a;
  assert.deepEqual(a.map((g) => g.items[0].mini), ['a', 'b', 'c'], 'in the order seen, the one in the file not twice');
  assert.ok(a.every((g) => typeof g.id === 'string' && g.id), 'each has an ID');
  assert.deepEqual([ctx.user.gridHistory.b, ctx.user.gridHistory.gone], [[], undefined]);
  await flushWrites();
  assert.equal(JSON.parse(await readFile(path.join(ctx.paths.DATA, 'grid_history.json'), 'utf8')).a.length, 3, 'saved');
  const names = (await readdir(ctx.paths.DATA)).filter((n) => n.startsWith('grid_history.json.')).sort();
  assert.deepEqual(names, ['grid_history.json.brought-back-2026-12-02T20-52-10-479Z',
    'grid_history.json.corrupt-2026-12-02T23-29-18-903Z'], 'a copy read is renamed; one that can\'t be read stays');
  // read once: the next start brings nothing back
  assert.equal(await bringBackGrids(ctx.paths.DATA, ctx.user.gridHistory), 0);
});

test('of a list, only the entries that are something else are dropped', async (t) => {
  const army = (i) => ({ id: `x${i}`, name: `Army ${i}`, leader: null, minis: [null, null, null, null, null, null], talents: {},
    tags: [] });
  const grid = { seen: 't', refresh: 'r', items: [] };
  const { ctx, cleanup } = await testContext({ files: {
    'armies.json': { a: [army(1), null, army(2), 'text'] },
    'grid_history.json': { a: [grid, { seen: 't2' }] },
    'pvp_history.json': { a: [{ t: '1', season: 's' }, 7] },
    'progress.json': { a: { first: null, days: [{ day: '2026-01-01', t: 1, cur: {} }, 7] }, b: { first: null } } } });
  t.after(cleanup); // (also when the test fails)
  assert.deepEqual(ctx.user.armies, { a: [army(1), army(2)] });
  // (the entries that stay get the ID that entries of an older tracker lack)
  const [seen] = ctx.user.gridHistory.a, [reading] = ctx.user.pvpHistory.a;
  assert.deepEqual([ctx.user.gridHistory, ctx.user.pvpHistory],
    [{ a: [{ ...grid, id: seen.id }] }, { a: [{ t: '1', season: 's', id: reading.id }] }]);
  assert.ok(seen.id && reading.id && seen.id !== reading.id);
  // (a progress without its days has an empty list of them, and that is nothing to report)
  assert.deepEqual(ctx.user.progress, { a: { first: null, days: [{ day: '2026-01-01', t: 1, cur: {} }] }, b: { first: null, days: [] } });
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
