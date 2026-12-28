// Scans: snapshots, events, history and saving, with a made-up save instead of the registry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { createScanner, FAILS_BEFORE_ERROR } from '../server/scan/scanner.mjs';
import { recordProgress, logGrid, recordPvp, MAX_PVP_LOG } from '../server/scan/history.mjs';
import { flushWrites } from '../server/store.mjs';
import { embedded } from '../web/scripts/lib/protobuf.js';
import { testContext, unitsValue, currenciesValue, pvpValue, hexId, RULES, string } from './helpers.mjs';

// (an id whose first half is past 32 bits, which the save's reader must keep whole)
const BIG_ACC = hexId(0x0100000000, 0xff00);
const save = ({ xp = 0, gold = 100, pvp } = {}) => ({
  [BIG_ACC]: { units: unitsValue([{ a: 0xa, b: 0xb, level: 3, xp, xpNeeded: 10, xpLevel: 1 }]),
    currencies: currenciesValue([{ a: 1, b: 2, balance: gold }]), ...(pvp ? { pvp: pvpValue(pvp) } : {}) },
});
const readJsonFile = async (p) => JSON.parse(await readFile(p, 'utf8'));

test('a scan stores snapshots, events, progress and PvP readings, and bumps the revision', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  let next = save({ pvp: { honor: 1000, vp: 0 } });
  const { scan } = createScanner(ctx, { readPrefs: async () => next });
  const rev0 = ctx.rev;
  await scan();
  assert.ok(ctx.rev > rev0);
  const acc = ctx.accounts.get(BIG_ACC);
  assert.equal(acc.snapshot.units[0].level, 3);
  assert.equal(ctx.scan.lastScan !== null, true);
  assert.equal(ctx.user.pvpHistory[BIG_ACC][0].start, true);
  // The second scan has XP gained, gold spent and a PvP win.
  next = save({ xp: 5, gold: 40, pvp: { honor: 1030, vp: 160 } });
  await scan();
  assert.deepEqual(acc.events.map((e) => e.type).sort(), ['currency', 'unit_xp']);
  assert.equal(ctx.user.pvpHistory[BIG_ACC].at(-1).wins, 1);
  await flushWrites();
  const onDisk = await readJsonFile(path.join(ctx.paths.STATE, `${BIG_ACC}.json`));
  assert.equal(onDisk.snapshot.currencies[0].balance, 40);
  assert.equal(onDisk.pvpLog, undefined);
  assert.equal((await readJsonFile(path.join(ctx.paths.DATA, 'pvp_history.json')))[BIG_ACC].length, 2);
  assert.ok((await readJsonFile(path.join(ctx.paths.DATA, 'progress.json')))[BIG_ACC]);
  // nothing changed, so no new revision
  const rev = ctx.rev;
  await scan();
  assert.equal(ctx.rev, rev);
});

test('a PvP log from an older version moves to pvp_history.json', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  const old = [{ t: '2026-01-01T00:00:00.000Z', season: 'x', honor: 1, vp: 0, start: true }];
  await writeFile(path.join(ctx.paths.STATE, `${BIG_ACC}.json`), JSON.stringify({ snapshot: null, events: [], pvpLog: old }));
  const { scan } = createScanner(ctx, { readPrefs: async () => save() });
  await scan();
  await flushWrites();
  const { id } = ctx.user.pvpHistory[BIG_ACC][0];
  assert.ok(id, 'the entries get the ID that those of an older tracker lack');
  assert.deepEqual(ctx.user.pvpHistory[BIG_ACC], [{ ...old[0], id }]);
  assert.equal(ctx.accounts.get(BIG_ACC).pvpLog, undefined);
  assert.deepEqual((await readJsonFile(path.join(ctx.paths.DATA, 'pvp_history.json')))[BIG_ACC], [{ ...old[0], id }]);
});

test('read failures are reported only when they persist', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  let fail = true;
  const { scan } = createScanner(ctx, { readPrefs: async () => {
    if (fail) throw new Error('key busy');
    return save();
  } });
  for (let i = 1; i < FAILS_BEFORE_ERROR; i++) {
    await scan();
    assert.equal(ctx.scan.lastError, null);
  }
  await scan();
  assert.match(ctx.scan.lastError,
    /Couldn't read the game's save\. This is usually brief and goes away by itself\. If it keeps happening, use Report a problem/);
  assert.match(ctx.scan.lastErrorLog, /key busy/);
  assert.equal(ctx.errorLog.list().length, 1);
  fail = false;
  await scan();
  assert.equal(ctx.scan.lastError, null);
});

test('a damaged account value keeps the last snapshot', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  let next = save();
  const { scan } = createScanner(ctx, { readPrefs: async () => next });
  await scan();
  next = { [BIG_ACC]: { units: Buffer.from([0x0b]), currencies: Buffer.alloc(0) } };
  await scan();
  assert.equal(ctx.accounts.get(BIG_ACC).snapshot.units.length, 1);
});

test('an account file that holds something else is moved aside, and one account never stops another', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  const OTHER = hexId(0x0200000000, 0xff00);
  for (const [id, text] of [[BIG_ACC, 'null'], [OTHER, '{"snapshot":7,"events":"x"}']]) {
    await writeFile(path.join(ctx.paths.STATE, `${id}.json`), text);
  }
  const both = { ...save(), [OTHER]: save()[BIG_ACC] };
  const { scan } = createScanner(ctx, { readPrefs: async () => both });
  await scan();
  assert.deepEqual([ctx.accounts.get(BIG_ACC).snapshot.units.length, ctx.accounts.get(OTHER).events], [1, []]);
  assert.equal(ctx.errorLog.list().filter((e) => e.source === 'data file').length, 2);
  // an account that can't be updated is reported once it keeps failing; the other is read all the same
  ctx.user.progress = null; // (what stops the first account's update)
  const failing = createScanner(ctx, { readPrefs: async () => ({ [BIG_ACC]: save({ xp: 5 })[BIG_ACC], [OTHER]: both[OTHER] }) });
  for (let i = 0; i < FAILS_BEFORE_ERROR; i++) await failing.scan(); // (does not throw)
  assert.match(ctx.scan.lastError, /Couldn't update/);
});

test('a history file that can\'t be written does not stop the scan, and is written by a later one', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  const { scan } = createScanner(ctx, { readPrefs: async () => save({ pvp: { honor: 1000, vp: 0 } }) });
  const real = ctx.user.save, saved = [];
  ctx.user.save = async () => { throw new Error('ENOSPC: no space left'); };
  for (let i = 0; i < FAILS_BEFORE_ERROR; i++) await scan(); // (does not throw: the tracker starts with a full disk)
  assert.match(ctx.scan.lastError, /Couldn't save the history\. This is usually brief and goes away by itself\. If it keeps happening/);
  assert.equal(ctx.errorLog.list().at(-1).source, 'saving the history');
  // nothing changes in the save any more: what was not written is all the same
  ctx.user.save = async (key) => { saved.push(key); return real(key); };
  await scan();
  assert.deepEqual(saved.sort(), ['progress', 'pvpHistory']);
  assert.equal(ctx.scan.lastError, null);
});

test('an account file that can\'t be written is written by a later scan, though nothing changed', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  let next = save();
  const { scan } = createScanner(ctx, { readPrefs: async () => next });
  const file = path.join(ctx.paths.STATE, `${BIG_ACC}.json`);
  await scan();
  await flushWrites();
  // (a folder where the file goes: it can't be written)
  await rm(file);
  await mkdir(file);
  next = save({ xp: 5 });
  const rev = ctx.rev;
  await scan();
  assert.equal(ctx.accounts.get(BIG_ACC).snapshot.units[0].xp, 5, 'the account is read all the same');
  assert.ok(ctx.rev > rev, 'and the page is told of the change');
  await rm(file, { recursive: true });
  await scan(); // the same save as before
  await flushWrites();
  assert.equal((await readJsonFile(file)).snapshot.units[0].xp, 5);
});

test('the game build is the newest any account names, whichever is listed last', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  const commerce = (build) => embedded(1, string(3, `${build}.dp-live`));
  const OTHER = hexId(0x0200000000, 0xff00);
  // (the second account was not played since the patch)
  const prefs = { [BIG_ACC]: { ...save()[BIG_ACC], commerce: commerce('16.2.0.120000') },
    [OTHER]: { commerce: commerce('16.1.9.119999') } };
  const { scan } = createScanner(ctx, { readPrefs: async () => prefs });
  await scan();
  assert.equal(ctx.scan.gameBuild, '16.2.0.120000');
});

test('one scan at a time', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  let reads = 0, release;
  const gate = new Promise((r) => { release = r; }); // the first read lasts until all three scans were asked for
  const { scan } = createScanner(ctx, { readPrefs: async () => {
    reads++;
    await gate;
    return save();
  } });
  const scans = [scan(), scan(), scan()];
  release();
  await Promise.all(scans);
  assert.equal(reads, 1);
});

test('keeps one progress sample a day and skips unchanged ones', () => {
  const progress = {};
  const snap = { units: [{ level: 3, xpLevel: 1, rarity: 0, stars: 2 }], currencies: [{ id: 'g', balance: 5, lifetime: 9 }] };
  const day = Date.parse('2026-03-01T12:00:00');
  assert.equal(recordProgress(progress, 'a', snap, day, RULES), true);
  assert.equal(recordProgress(progress, 'a', snap, day + 60000, RULES), false);
  assert.equal(recordProgress(progress, 'a', { ...snap, currencies: [{ id: 'g', balance: 6, lifetime: 10 }] }, day + 120000, RULES), true);
  assert.equal(progress.a.days.length, 1);
  assert.equal(recordProgress(progress, 'a', snap, day + 86400000, RULES), true);
  assert.equal(progress.a.days.length, 2);
});

test('a day that begins again, as after a flight west, counts for the last day in Progress until it is past', () => {
  const progress = {};
  const snap = (balance) => ({ units: [], currencies: [{ id: 'g', balance, lifetime: balance }] });
  const at = (text) => Date.parse(text);
  recordProgress(progress, 'a', snap(1), at('2026-03-03T01:00:00'), RULES);
  // (the PC is set to a zone where it is still the day before)
  assert.equal(recordProgress(progress, 'a', snap(2), at('2026-03-02T19:00:00'), RULES), true);
  assert.deepEqual(progress.a.days.map((d) => [d.day, d.cur.g[0]]), [['2026-03-03', 2]]);
  assert.equal(recordProgress(progress, 'a', snap(2), at('2026-03-02T19:01:00'), RULES), false, 'nothing new, nothing written');
  recordProgress(progress, 'a', snap(3), at('2026-03-03T09:00:00'), RULES);
  recordProgress(progress, 'a', snap(4), at('2026-03-04T09:00:00'), RULES);
  assert.deepEqual(progress.a.days.map((d) => [d.day, d.cur.g[0]]), [['2026-03-03', 3], ['2026-03-04', 4]]);
  // (a clock that was a year ahead once does not hold up the days that follow)
  recordProgress(progress, 'b', snap(1), at('2027-03-03T09:00:00'), RULES);
  recordProgress(progress, 'b', snap(2), at('2026-03-05T09:00:00'), RULES);
  assert.deepEqual(progress.b.days.map((d) => d.day), ['2027-03-03', '2026-03-05']);
});

test('logs the G.R.I.D. when its refresh time or items change', () => {
  const h = {};
  const grid = (refresh, minis) => ({ refresh, rows: [minis.map((m) => ({ mini: m, rarity: 1 }))] });
  assert.equal(logGrid(h, 'a', grid('t1', ['x', 'y']), 'now'), true);
  assert.equal(logGrid(h, 'a', grid('t1', ['x']), 'now'), false); // one bought: same grid
  assert.equal(logGrid(h, 'a', grid('t1', ['x', 'z']), 'now'), true); // reset
  assert.equal(logGrid(h, 'a', grid('t2', ['x', 'z']), 'now'), true);
  assert.equal(h.a.length, 3);
});

test('a shop or PvP part that can\'t be read changes nothing, and is reported once it keeps failing', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  // (bytes that are no message the game writes, as after a patch that changed how the shop is saved)
  const broken = Buffer.from([0xff, 0xff, 0xff]);
  let next = save();
  const { scan } = createScanner(ctx, { readPrefs: async () => next });
  await scan();
  const before = JSON.stringify(ctx.accounts.get(BIG_ACC).activeEvents ?? null);
  next = { [BIG_ACC]: { ...save()[BIG_ACC], store: broken, pvp: broken } };
  await scan();
  assert.equal(ctx.scan.lastError, null, 'once may be the game saving just then');
  assert.equal(JSON.stringify(ctx.accounts.get(BIG_ACC).activeEvents ?? null), before, 'nothing of a part that failed is taken');
  for (let i = 1; i < FAILS_BEFORE_ERROR; i++) await scan();
  assert.match(ctx.scan.lastError, /Couldn't read (the shop|PvP) of /);
  assert.deepEqual(ctx.errorLog.list().map((e) => e.source).sort(), ['reading PvP', 'reading the shop']);
  // read again: the problem is gone
  next = save();
  await scan();
  assert.equal(ctx.scan.lastError, null);
});

test('the PvP log keeps each season whole, up to its limit, however many seasons follow', () => {
  const history = {};
  const acc = { pvp: null };
  let t = Date.UTC(2026, 0, 1);
  const read = (season, i) => recordPvp(history, 'a', acc, { season, honor: 1000 + i, honor2: 0, vp: i },
    new Date(t += 60000).toISOString(), {});
  for (let i = 0; i < 5; i++) read('old', i);
  for (let i = 0; i < MAX_PVP_LOG + 3; i++) read('new', i);
  const by = (s) => history.a.filter((e) => e.season === s).length;
  assert.deepEqual([by('old'), by('new')], [5, MAX_PVP_LOG], 'the older season stays; the newer one keeps its newest readings');
  assert.equal(history.a.filter((e) => e.season === 'new')[0].vp, 3);
});

test('a collection value that gives no mini is a failed read, and keeps the last snapshot', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  let next = save();
  const { scan } = createScanner(ctx, { readPrefs: async () => next });
  await scan();
  next = { [BIG_ACC]: { ...save()[BIG_ACC], units: Buffer.from([0x18, 0x01]) } }; // (a field, but no unit in it)
  for (let i = 0; i < FAILS_BEFORE_ERROR; i++) await scan();
  assert.equal(ctx.accounts.get(BIG_ACC).snapshot.units.length, 1);
  assert.match(ctx.scan.lastError, /Couldn't read/);
});

test('a save whose entries the tracker reads none of says the tracker may need an update', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  const renamed = Object.defineProperty({}, 'unmatched', { value: [BIG_ACC] });
  let next = renamed;
  const { scan } = createScanner(ctx, { readPrefs: async () => next });
  for (let i = 0; i < FAILS_BEFORE_ERROR - 1; i++) await scan();
  assert.equal(ctx.scan.lastError, null, 'not at once');
  await scan();
  assert.equal(ctx.scan.lastError, 'The game\'s save looks different, the tracker may need an update.');
  next = save();
  await scan();
  assert.equal(ctx.scan.lastError, null);
});

test('the failures of an account the save no longer has are forgotten', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  let next = { [BIG_ACC]: { ...save()[BIG_ACC], units: Buffer.from([0xff]) } };
  const { scan } = createScanner(ctx, { readPrefs: async () => next });
  for (let i = 0; i < FAILS_BEFORE_ERROR; i++) await scan();
  assert.ok(ctx.scan.lastError);
  next = {};
  await scan();
  assert.equal(ctx.scan.lastError, null);
});

test('a change no event is about is saved too, and a step that throws leaves the account as it was', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  const units = (xpNeeded) => unitsValue([{ a: 0xa, b: 0xb, level: 3, xp: 0, xpNeeded, xpLevel: 1 }]);
  let next = { [BIG_ACC]: { ...save()[BIG_ACC], units: units(10) } };
  const { scan } = createScanner(ctx, { readPrefs: async () => next });
  await scan();
  next = { [BIG_ACC]: { ...save()[BIG_ACC], units: units(12) } };
  await scan();
  await flushWrites();
  const onDisk = await readJsonFile(path.join(ctx.paths.STATE, `${BIG_ACC}.json`));
  assert.equal(onDisk.snapshot.units[0].xpNeeded, 12);
  assert.equal(onDisk.events.length, 0, 'no event for it');
  // a history step that throws: the snapshot stays the last one, so the next read finds the change again
  const record = ctx.user.recordProgress;
  ctx.user.recordProgress = () => { throw new Error('broken'); };
  next = save({ xp: 5 });
  await scan();
  assert.equal(ctx.accounts.get(BIG_ACC).snapshot.units[0].xp, 0);
  ctx.user.recordProgress = record;
  await scan();
  assert.equal(ctx.accounts.get(BIG_ACC).snapshot.units[0].xp, 5);
  assert.equal(ctx.accounts.get(BIG_ACC).events.at(-1).type, 'unit_xp');
});

test('while the game runs, progress and PvP history are written at most once a minute, and all of it on flush', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  const at = { t: 0 };
  ctx.game = { running: () => true };
  let next = save({ pvp: { honor: 1000, vp: 0 } });
  const scanner = createScanner(ctx, { readPrefs: async () => next, now: () => at.t });
  const writes = [];
  const saveFile = ctx.user.save;
  ctx.user.save = (key) => { writes.push(key); return saveFile(key); };
  at.t = 120000;
  await scanner.scan();
  assert.ok(writes.includes('progress') && writes.includes('pvpHistory'), 'the first read writes');
  writes.length = 0;
  at.t += 10000;
  next = save({ gold: 50, pvp: { honor: 1030, vp: 160 } });
  await scanner.scan();
  assert.deepEqual(writes, [], 'ten seconds later they wait');
  await scanner.flush();
  assert.deepEqual(writes.sort(), ['progress', 'pvpHistory']);
  writes.length = 0;
  next = save({ gold: 60, pvp: { honor: 1060, vp: 320 } });
  at.t += 60000;
  await scanner.scan();
  assert.deepEqual(writes.sort(), ['progress', 'pvpHistory'], 'a minute after the last write they go');
});

test('nothing is read while a restore runs', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  let reads = 0;
  const { scan } = createScanner(ctx, { readPrefs: async () => { reads++; return save(); } });
  ctx.restoring = Promise.resolve();
  assert.equal(await scan(), false);
  ctx.restoring = null;
  assert.equal(await scan(), true);
  assert.equal(reads, 1);
});
