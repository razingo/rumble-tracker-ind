// Backups (server/backup.mjs): building one, restoring it in place, keeping one a day for a week, and settings a
// restore left broken made whole again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readdir, readFile, writeFile, rm, mkdir, utimes } from 'node:fs/promises';
import { buildBackup, restoreBackup, writeDailyBackup, listDailyBackups, writeBeforeRestore,
  beforeRestoreInfo, replaceContents } from '../server/backup.mjs';
import playerFiles from '../desktop/launcher/player-files.cjs';

const { BACKUP_FORMAT } = playerFiles;
import { backupShape } from '../server/userdata.mjs';
import { testContext, scratchDir } from './helpers.mjs';

test('backup round trip replaces contents in place and skips missing or bad keys', () => {
  const names = { accounts: { a: 'Main' }, units: {} };
  const pvp = { a: [{ t: '1', wins: 1 }] };
  const plans = { keep: true };
  const files = { names, pvp_history: pvp, plans };
  const b = JSON.parse(JSON.stringify(buildBackup(files, new Date('2026-11-19T00:00:00Z'))));
  assert.equal(b.format, BACKUP_FORMAT);
  assert.equal(b.created, '2026-11-19T00:00:00.000Z');
  names.accounts.a = 'Changed';
  pvp.b = [];
  delete b.data.plans;          // older backup without this key
  b.data.extra = { x: 1 };     // unknown keys are ignored
  const restored = restoreBackup(files, b);
  assert.deepEqual(restored.sort(), ['names', 'pvp_history']);
  assert.equal(files.names, names); // same objects: other code holds references
  assert.equal(names.accounts.a, 'Main');
  assert.deepEqual(Object.keys(pvp), ['a']);
  assert.deepEqual(plans, { keep: true });
  assert.equal(files.extra, undefined);
});

test('not a backup', () => {
  assert.equal(restoreBackup({}, null), null);
  assert.equal(restoreBackup({}, { format: 'other', data: {} }), null);
  assert.equal(restoreBackup({}, { format: BACKUP_FORMAT }), null);
  // Arrays and non-objects are never restored over an object.
  const files = { names: { accounts: {} } };
  assert.deepEqual(restoreBackup(files, { format: BACKUP_FORMAT, data: { names: [1, 2] } }), []);
  assert.deepEqual(files.names, { accounts: {} });
});

test('a part of a backup that holds something else than the tracker keeps in it is not restored', () => {
  const files = { names: { accounts: { a: 'Main' }, units: {} }, plans: { old: 1 }, notifications: {} };
  const data = { names: { accounts: 7, units: {} }, plans: { fresh: 1 }, notifications: { enabled: false } };
  assert.deepEqual(restoreBackup(files, { format: BACKUP_FORMAT, data }, backupShape), ['plans', 'notifications']);
  assert.deepEqual(files.names, { accounts: { a: 'Main' }, units: {} }, 'the names stay as they were');
  assert.deepEqual(files.plans, { fresh: 1 });
  // a part that is only missing is fine: repair() fills it in
  assert.deepEqual(restoreBackup(files, { format: BACKUP_FORMAT, data: { names: { accounts: { b: 'Alt' } } } }, backupShape), ['names']);
  // what was left out is told, so the page can say so; a part the backup does not have is not one of them
  const leftOut = [];
  assert.deepEqual(restoreBackup(files, { format: BACKUP_FORMAT, data: { names: { units: [] }, plans: 7 } }, backupShape, leftOut), []);
  assert.deepEqual(leftOut, ['names', 'plans']);
});

test('keeps one backup a day for 7 days', async (t) => {
  const { dir, cleanup } = scratchDir('rumble-daily-');
  t.after(cleanup);
  await writeFile(path.join(dir, 'keep-me.txt'), 'other files are left alone');
  const files = { names: { accounts: { a: 'Main' } } };
  for (let d = 1; d <= 9; d++) await writeDailyBackup(dir, files, { now: new Date(2026, 0, d, 12) });
  // The same day again replaces the backup instead of adding one.
  files.names.accounts.a = 'Renamed';
  const last = await writeDailyBackup(dir, files, { now: new Date(2026, 0, 9, 18) });
  const names = (await readdir(dir)).sort();
  assert.deepEqual(names, ['keep-me.txt', ...[3, 4, 5, 6, 7, 8, 9].map((d) => `rumble-tracker-backup-2026-01-0${d}.json`)]);
  const b = JSON.parse(await readFile(last, 'utf8'));
  assert.equal(b.format, BACKUP_FORMAT);
  assert.equal(b.data.names.accounts.a, 'Renamed');
});

test('settings a restored backup left broken are made whole again', async () => {
  const { ctx, cleanup } = await testContext();
  try {
    const u = ctx.user;
    // a hand-edited backup's "notifications": {}
    for (const k of Object.keys(u.notifySettings)) delete u.notifySettings[k];
    u.appSettings.closeWindow = 'nonsense';
    u.repair();
    assert.equal(u.notifySettings.enabled, true);
    assert.equal(typeof u.notifySettings.types.freeGift.on, 'boolean');
    assert.equal(u.notifySettings.quiet.from, '23:00');
    assert.equal(u.appSettings.closeWindow, 'ask');
  } finally {
    await cleanup();
  }
});

test('a backup holding a key named __proto__ does not change what kind of object the data is', () => {
  const target = { a: 1 };
  replaceContents(target, JSON.parse('{"b":2,"__proto__":{"polluted":true}}'));
  assert.deepEqual(Object.keys(target), ['b']);
  assert.equal(target.polluted, undefined);
  assert.equal(Object.getPrototypeOf(target), Object.prototype);
  assert.equal({}.polluted, undefined);
});

test('a backup that can\'t be written leaves no temporary file, and two at once do not share one', async () => {
  const s = scratchDir('rt-backup-tmp-');
  try {
    const files = { names: { accounts: {}, units: {} } };
    const when = new Date('2026-11-19T10:00:00');
    // two at the same moment both end whole
    await Promise.all([writeDailyBackup(s.dir, files, { now: when }), writeDailyBackup(s.dir, files, { now: when })]);
    assert.deepEqual(await readdir(s.dir), ['rumble-tracker-backup-2026-11-19.json']);
    // today's name taken by a folder: the rename fails, and the temporary file is not left behind
    await rm(path.join(s.dir, 'rumble-tracker-backup-2026-11-19.json'));
    await mkdir(path.join(s.dir, 'rumble-tracker-backup-2026-11-19.json', 'x'), { recursive: true });
    await assert.rejects(writeDailyBackup(s.dir, files, { now: when }));
    assert.deepEqual(await readdir(s.dir), ['rumble-tracker-backup-2026-11-19.json']);
  } finally {
    s.cleanup();
  }
});

test('a clock that jumps forward, or back, does not delete the backups that are there', async (t) => {
  const { dir, cleanup } = scratchDir('rumble-daily-clock-');
  t.after(cleanup);
  const files = { names: { accounts: {} } };
  for (let d = 1; d <= 3; d++) await writeDailyBackup(dir, files, { now: new Date(2026, 0, d, 12) });
  // a year later by the clock: the three before are the newest there are
  await writeDailyBackup(dir, files, { now: new Date(2027, 0, 1, 12) });
  assert.equal((await readdir(dir)).length, 4);
  // and a clock set back: today's backup is written and kept, though older by its name than the others
  const back = await writeDailyBackup(dir, files, { now: new Date(2025, 5, 1, 12), keepDays: 2 });
  assert.ok((await readdir(dir)).includes(path.basename(back)));
});

test('a day that begins again, as after a flight west, keeps the backup of its first time', async (t) => {
  const s = scratchDir();
  t.after(s.cleanup);
  const at = (text) => new Date(text);
  const write = (accounts, now) => writeDailyBackup(s.dir, { names: { accounts } }, { now });
  await write({ a: 'the 2nd' }, at('2026-03-02T23:00:00'));
  await write({ a: 'the 3rd' }, at('2026-03-03T01:00:00'));
  // (the PC is set to a zone where it is still the day before)
  await write({ a: 'the 2nd again' }, at('2026-03-02T12:00:00'));
  const names = () => s.files('').map((f) => [f.slice(-15, -5), JSON.parse(s.read(f)).data.names.accounts.a]);
  assert.deepEqual(names(), [['2026-03-02', 'the 2nd'], ['2026-03-03', 'the 2nd again']]);
  await write({ a: 'the 4th' }, at('2026-03-04T09:00:00'));
  assert.deepEqual(names().at(-1), ['2026-03-04', 'the 4th']);
  // (a clock that was a year ahead once does not take the backups of the days that follow)
  await write({ a: 'ahead' }, at('2027-03-04T09:00:00'));
  await write({ a: 'the 5th' }, at('2026-03-05T09:00:00'));
  assert.deepEqual(names().slice(-2), [['2026-03-05', 'the 5th'], ['2027-03-04', 'ahead']]);
});

test('an automatic backup is listed by the time it was made, also when copying gave its file a new one', async (t) => {
  const s = scratchDir();
  t.after(s.cleanup);
  // (three days in a row wherever the PC is)
  const made = [[20, 19, 40], [21, 20, 5], [22, 17, 20]].map((at) => new Date(2026, 10, ...at).toISOString());
  for (const at of made) await writeDailyBackup(s.dir, { names: { accounts: {} } }, { now: new Date(at) });
  const copied = new Date('2026-12-28T09:19:00Z');
  const names = (await readdir(s.dir)).sort();
  for (const n of names) await utimes(path.join(s.dir, n), copied, copied);
  assert.deepEqual((await listDailyBackups(s.dir)).map((b) => b.created), [...made].reverse());
  // (one that is damaged, or holds no time, is listed by its file's)
  await writeFile(path.join(s.dir, names[0]), '{ "created": "2026-');
  await writeFile(path.join(s.dir, names[1]), JSON.stringify({ created: 'some day', data: {} }));
  await writeFile(path.join(s.dir, names[2]), 'null');
  for (const n of names) await utimes(path.join(s.dir, n), copied, copied);
  assert.deepEqual((await listDailyBackups(s.dir)).map((b) => b.created), Array(3).fill(copied.toISOString()));
});

test('the copy from before a restore says when it was made, also when copying gave its file a new time', async (t) => {
  const s = scratchDir();
  t.after(s.cleanup);
  assert.equal(await beforeRestoreInfo(s.dir), null);
  const file = await writeBeforeRestore(s.dir, { names: { accounts: {} } }, new Date('2026-11-20T19:40:00Z'));
  const copied = new Date('2026-12-28T09:19:00Z');
  await utimes(file, copied, copied);
  assert.equal((await beforeRestoreInfo(s.dir)).created, '2026-11-20T19:40:00.000Z');
  await writeFile(file, 'damaged');
  await utimes(file, copied, copied);
  assert.equal((await beforeRestoreInfo(s.dir)).created, copied.toISOString());
});
