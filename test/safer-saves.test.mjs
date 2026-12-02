// What keeps the player's files safe: a change that can't be saved is undone in memory too, data of a newer tracker is
// left as it is, history that is not as the tracker writes it is left out, the long history files are written compact,
// and copies of damaged files don't pile up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, writeFile, readdir, mkdir, utimes } from 'node:fs/promises';
import { writeJson, readJson, pruneCorrupt, CORRUPT_KEPT, flushWrites } from '../server/store.mjs';
import { buildBackup, removeLeftovers } from '../server/backup.mjs';
import { SCHEMA, giveIds } from '../server/migrations.mjs';
import { trimHistory, capSeasons, HISTORY_LIMITS } from '../server/rules.mjs';
import { logGrid } from '../server/scan/history.mjs';
import { testContext, hexId } from './helpers.mjs';

const ACC = hexId(1, 1);
const sample = (day, t = 1) => ({ day, t, cur: { gold: [10, 20] }, lv: 1, xp: 1, stars: 0, rar: [1, 0, 0], n: 1 });

test('a change that can not be saved is undone in memory too, unless another came after it', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  const u = ctx.user;
  await u.setAccountName(ACC, 'Main');
  const save = u.save;
  u.save = async () => { throw new Error('disk full'); };
  await assert.rejects(u.setAccountName(ACC, 'Other'), /disk full/);
  await assert.rejects(u.setTalents(ACC, hexId(2, 2), [1]), /disk full/);
  await assert.rejects(u.saveArmy(ACC, { name: 'Lost' }), /disk full/);
  await assert.rejects(u.setPlan(ACC, 'ev', { cost: 5 }), /disk full/);
  await assert.rejects(u.setAppSettings({ closeWindow: 'tray' }), /disk full/);
  assert.deepEqual([u.names.accounts[ACC], u.talents[ACC], u.armies[ACC], u.plans[ACC], u.appSettings.closeWindow],
    ['Main', undefined, undefined, undefined, 'ask']);
  // a change that waits for the one before it to fail is kept: the later one is what the player last did
  let fail = true;
  u.save = async (key) => {
    if (!fail) return save(key);
    fail = false;
    await new Promise((r) => setTimeout(r, 20));
    throw new Error('busy');
  };
  const first = u.setAccountName(ACC, 'First');
  const second = u.setAccountName(ACC, 'Second');
  await assert.rejects(first, /busy/);
  await second;
  assert.equal(u.names.accounts[ACC], 'Second');
});

test('the long history files are written compact, and older pretty ones still load', async (t) => {
  const pretty = JSON.stringify({ [ACC]: { first: sample('2026-01-01'), days: [sample('2026-01-01')] } }, null, 2);
  const { ctx, cleanup } = await testContext({ files: { 'progress.json': pretty } });
  t.after(cleanup);
  assert.equal(ctx.user.progress[ACC].days.length, 1);
  await ctx.user.save('progress');
  await ctx.user.save('names');
  const text = (name) => readFile(path.join(ctx.paths.DATA, name), 'utf8');
  assert.equal((await text('progress.json')).split('\n').length, 2, 'one line');
  assert.ok((await text('names.json')).includes('\n  '), 'a file the player may edit stays readable');
});

test('a G.R.I.D. as the tracker writes it passes the check at the next start', () => {
  const gridHistory = {};
  const rows = [[{ mini: 'b4b4ad108e4de308913624a0534677d8', rarity: 'e424917f7b22838e46c39ae79180b90a' },
    { xpBoost: '5ec4de04fd452ec035fcd8d8f44cf73a' }, { mini: 'c454bb31', rarity: 'e46fc707', bought: true }, {}]];
  assert.equal(logGrid(gridHistory, ACC, { refresh: '2026-12-03T18:00:00.000Z', rows }, '2026-12-02T20:52:10.535Z'), true);
  const files = { gridHistory: JSON.parse(JSON.stringify(gridHistory)) };
  assert.deepEqual(trimHistory(files), [], 'nothing is left out');
  assert.equal(files.gridHistory[ACC].length, 1);
});

test('history that is not as the tracker writes it is left out, and so is what is past the limits', () => {
  const files = {
    progress: { [ACC]: { first: { day: 'x' }, days: [sample('2026-01-01'), { ...sample('2026-01-02'), lv: 'a lot' },
      { ...sample('2026-01-03'), cur: { [`${'x'.repeat(81)}`]: [1, 2] } }, sample('2026-01-04')] } },
    gridHistory: { [ACC]: [{ seen: 't', items: [{ mini: 'a', rarity: 'e424' }, { xpBoost: '5ec4' }] },
      { seen: 't', items: [{ mini: 'a', rarity: { r: 1 } }] }] },
    pvpHistory: { [ACC]: [{ t: 't', season: 's', honor: 5 }, { t: 't', season: 's', honor: 'many' }, { t: 't', season: {} }] },
  };
  const out = trimHistory(files);
  assert.deepEqual(out, [['progress', ACC, 3], ['gridHistory', ACC, 1], ['pvpHistory', ACC, 2]]);
  assert.deepEqual(files.progress[ACC].days.map((d) => d.day), ['2026-01-01', '2026-01-04']);
  assert.equal(files.progress[ACC].first.day, '2026-01-01', 'a first sample that is wrong gives way to the oldest day');
  // the limits: days and grids keep the newest, PvP readings the newest of each season
  const many = { progress: { [ACC]: { first: null, days: Array.from({ length: 410 }, (_, i) => sample('2026-01-01', i)) } },
    gridHistory: { [ACC]: Array.from({ length: 405 }, () => ({ items: [] })) } };
  trimHistory(many);
  assert.deepEqual([many.progress[ACC].days.length, many.progress[ACC].days[0].t, many.gridHistory[ACC].length],
    [HISTORY_LIMITS.progressDays, 10, HISTORY_LIMITS.grids]);
  const seasons = capSeasons([{ season: 'a', n: 1 }, { season: 'b', n: 2 }, { season: 'a', n: 3 }, { season: 'a', n: 4 }], 2);
  assert.deepEqual(seasons.map((e) => e.n), [2, 3, 4]);
  // an entry that is no object has no ID given to it, and doesn't stop the others getting one
  const lists = { [ACC]: [null, 7, { t: 1 }] };
  assert.equal(giveIds(lists), true);
  assert.ok(lists[ACC][2].id);
});

test('a restore brings no more history than the tracker keeps, and forgets the notifications held back', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  ctx.user.sentLog.pending = [{ type: 'upgradeReady', title: 'Ready' }];
  const backup = buildBackup({ ...ctx.user.backupFiles(), pvp_history: { [ACC]: [{ t: 't', season: 's', honor: 'x' },
    { t: 't', season: 's', honor: 1 }] } });
  const r = await ctx.user.restore(backup);
  assert.deepEqual(r.incomplete, ['pvp_history']);
  assert.equal(ctx.user.pvpHistory[ACC].length, 1);
  assert.deepEqual(ctx.user.sentLog.pending, []);
  // a backup a newer tracker wrote is refused
  await assert.rejects(ctx.user.restore({ ...backup, schema: SCHEMA + 1 }), /from a newer version of the tracker/);
});

test('data a newer tracker wrote is used as it is: what this one takes for wrong is noted, not changed', async (t) => {
  const odd = { [ACC]: [{ id: 'x', name: 'Army', minis: 'not a list', talents: {} }] };
  const { ctx, cleanup } = await testContext({ files: { 'schema.json': { schema: SCHEMA + 1 }, 'armies.json': odd,
    'settings.json': { closeWindow: 'tray', later: { kept: true } } } });
  t.after(cleanup);
  assert.deepEqual(ctx.user.armies, odd);
  assert.deepEqual(JSON.parse(await readFile(path.join(ctx.paths.DATA, 'armies.json'), 'utf8')), odd, 'the file is as it was');
  const told = ctx.errorLog.list().map((e) => e.source);
  assert.ok(told.includes('data version') && told.includes('data file'));
  assert.deepEqual((await readdir(ctx.paths.DATA)).filter((n) => n.includes('.corrupt-')), [], 'no copy needed');
  // a setting this tracker doesn't know stays, also once a setting it knows is changed
  await ctx.user.setAppSetting('checkUpdates', false);
  assert.deepEqual(JSON.parse(await readFile(path.join(ctx.paths.DATA, 'settings.json'), 'utf8')),
    { later: { kept: true }, closeWindow: 'tray', checkUpdates: false });
});

test('data of an older tracker is kept as it was before anything puts it right', async (t) => {
  const armies = { [ACC]: [{ id: 'x', name: 'Army', minis: 'not a list', talents: {} }] };
  const { ctx, cleanup } = await testContext({ files: { 'armies.json': armies,
    'pvp_history.json': { [ACC]: [{ t: 't', season: 's' }] } } });
  t.after(cleanup);
  const kept = await readJson(path.join(ctx.paths.BACKUPS, `rumble-tracker-backup-before-data-v${SCHEMA}.json`));
  assert.deepEqual(kept.data.armies, armies, 'the army as it was, not as it was put right');
  assert.equal(kept.schema, 1);
  assert.deepEqual(ctx.user.armies[ACC][0].minis, [null, null, null, null, null, null]);
});

test('everything kept for an account the save no longer has can be removed', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  const u = ctx.user, other = hexId(3, 3);
  await u.setAccountName(ACC, 'Gone');
  await u.setAccountName(other, 'Stays');
  await u.setTalents(ACC, hexId(2, 2), [1]);
  await u.saveArmy(ACC, { name: 'A' });
  u.progress[ACC] = { first: null, days: [] };
  u.notifySettings.account = ACC;
  assert.deepEqual(u.accountsKept().sort(), [ACC, other].sort());
  const changed = await u.removeAccount(ACC);
  assert.deepEqual(changed.sort(), ['armies', 'names', 'notifySettings', 'progress', 'talents']);
  assert.deepEqual([u.names.accounts, u.talents[ACC], u.armies[ACC], u.progress[ACC], u.notifySettings.account],
    [{ [other]: 'Stays' }, undefined, undefined, undefined, null]);
});

test('two saved armies with one ID are both kept, the later one under a new ID', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  const kept = await ctx.user.setArmies(ACC, [{ id: 'same', name: 'A' }, { id: 'same', name: 'B' }]);
  assert.equal(kept[0].id, 'same');
  assert.notEqual(kept[1].id, 'same');
});

test('of the copies of a damaged file, the newest three are kept', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  const file = path.join(ctx.paths.DATA, 'plans.json');
  for (let i = 0; i < 5; i++) await writeFile(`${file}.corrupt-2026-01-0${i + 1}T00-00-00-000Z`, '{');
  await writeFile(file, '{ damaged');
  await ctx.readUserJson(file, {});
  const left = (await readdir(ctx.paths.DATA)).filter((n) => n.startsWith('plans.json.corrupt-')).sort();
  assert.equal(left.length, CORRUPT_KEPT);
  assert.ok(!left.includes('plans.json.corrupt-2026-01-03T00-00-00-000Z'), 'the oldest went');
  await pruneCorrupt(path.join(ctx.paths.DATA, 'none.json')); // (nothing to do is no error)
  assert.equal(ctx.dataDamaged, true, 'automatic backups pause');
});

test('what earlier versions left is deleted at start; a copy from before a data upgrade after 90 days', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  await mkdir(ctx.paths.BACKUPS, { recursive: true });
  await writeFile(path.join(ctx.paths.DATA, 'changes.json'), '{}');
  await writeFile(path.join(ctx.paths.DATA, 'device.json'), '{}');
  const old = path.join(ctx.paths.BACKUPS, 'rumble-tracker-backup-before-data-v2.json');
  const recent = path.join(ctx.paths.BACKUPS, 'rumble-tracker-backup-before-data-v3.json');
  await writeFile(old, '{}');
  await writeFile(recent, '{}');
  const longAgo = new Date(Date.now() - 91 * 24 * 3600 * 1000);
  await utimes(old, longAgo, longAgo);
  const gone = await removeLeftovers(ctx.paths.DATA, ctx.paths.BACKUPS);
  assert.deepEqual(gone.sort(), ['changes.json', 'device.json', 'rumble-tracker-backup-before-data-v2.json']);
  assert.deepEqual(await removeLeftovers(ctx.paths.DATA, ctx.paths.BACKUPS), []);
});

test('a file is written whole, compact or not', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  const p = path.join(ctx.paths.DATA, 'x.json');
  writeJson(p, { a: [1, 2] }, { compact: true });
  await flushWrites();
  assert.equal(await readFile(p, 'utf8'), '{"a":[1,2]}\n');
});
