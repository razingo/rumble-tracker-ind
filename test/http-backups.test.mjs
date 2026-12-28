// The HTTP server: backups and restoring them.
// Through real requests to a tracker's server (test/tracker-server.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, rm } from 'node:fs/promises';
import { until } from './helpers.mjs';
import { flushWrites } from '../server/store.mjs';
import { startTracker, ACC } from './tracker-server.mjs';

let ctx, api, base, calls, stop;
// (a restore begins an update check and does not wait for it: a test that counts them lets the ones before it end)
const begun = [];
before(async () => {
  ({ ctx, api, base, calls, stop } = await startTracker());
  const { check } = ctx.appUpdate;
  ctx.appUpdate.check = (...args) => {
    begun.push(check(...args));
    return begun.at(-1);
  };
});
after(() => stop());
// (a test that counts the backups starts with none, whatever the tests before it wrote)
const noBackups = () => rm(ctx.paths.BACKUPS, { recursive: true, force: true });

test('a backup downloads as a file and restores; a part that holds something else comes back without it', async () => {
  ctx.user.names.accounts[ACC] = 'Main';
  ctx.user.armies[ACC] = [];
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
  // and it is the files that hold it, not only the memory: a part put in the wrong file would come back wrong
  await flushWrites();
  const onDisk = async (file) => JSON.parse(await readFile(path.join(ctx.paths.DATA, file), 'utf8'));
  assert.equal((await onDisk('names.json')).accounts[ACC], 'Main');
  assert.deepEqual((await onDisk('pvp_history.json'))[ACC], backup.data.pvp_history[ACC]);
  assert.equal((await api('POST', '/api/restore', { backup: { format: 'x' } })).status, 400);
  // a part that holds something else for an account is restored without it, and the answer says which part
  const armies = ctx.user.armies[ACC];
  const part = await api('POST', '/api/restore', { backup: { ...backup,
    data: { armies: { [ACC]: [...armies, 7] }, plans: { [ACC]: 'text' }, names: backup.data.names } } });
  assert.deepEqual([part.body.restored, part.body.incomplete], [['names', 'armies', 'plans'], ['armies', 'plans']]);
  assert.deepEqual([ctx.user.armies[ACC], ctx.user.plans[ACC]], [armies, undefined]);
  ctx.errorLog.clear(); // (the two parts left out are noted as problems)
});

test('lists automatic backups and restores one by day', async () => {
  await noBackups();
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
  await noBackups();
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

test('a restore that brings settings does what a change in Settings does', async () => {
  await Promise.all(begun);
  const before = calls.checks;
  const restore = async (data) => api('POST', '/api/restore', { backup: { format: 'rumble-tracker-backup', version: 1, data } });
  await restore({ names: { accounts: {}, units: {} } });
  assert.equal(calls.checks, before, 'no settings: no check');
  await restore({ settings: { closeWindow: 'ask', checkUpdates: true } });
  // (the check is not awaited by the request, but it is begun before the answer: a stray one from the first restore,
  // or a second from this one, would be counted by now)
  await until(() => calls.checks >= before + 1);
  assert.equal(calls.checks, before + 1, 'a check, which also forgets a version found when they are turned off');
});

test('a second restore while one runs is refused, and one that fails part-way puts back what the player had', async () => {
  ctx.user.names.accounts[ACC] = 'Mine';
  const backup = await (await fetch(`${base}/api/backup`)).json();
  backup.data.names.accounts[ACC] = 'From the file';
  // the first restore stops at its save, as a disk that is full would, and the second asks meanwhile
  const real = ctx.user.save;
  let stop, failed;
  const hold = new Promise((done) => { stop = done; });
  ctx.user.save = async (prop) => {
    await hold;
    throw new Error('disk full');
  };
  const first = api('POST', '/api/restore', { backup });
  await until(() => ctx.user.names.accounts[ACC] === 'From the file');
  const second = await api('POST', '/api/restore', { backup });
  assert.equal(second.status, 409);
  ctx.user.save = real;
  stop();
  failed = await first;
  assert.equal(failed.status, 500);
  assert.equal(ctx.user.names.accounts[ACC], 'Mine', 'the page and the files agree on what the player had');
  assert.equal((await api('POST', '/api/restore', { backup })).status, 200, 'and a restore can be made again');
  ctx.errorLog.clear();
});

test('a backup that would restore nothing, or is from a newer tracker, is refused before anything is kept', async () => {
  const { writeFile, mkdir, stat } = await import('node:fs/promises');
  const { SCHEMA } = await import('../server/migrations.mjs');
  await mkdir(ctx.paths.BACKUPS, { recursive: true });
  const undo = path.join(ctx.paths.BACKUPS, 'rumble-tracker-backup-before-restore.json');
  await writeFile(undo, '{"format":"rumble-tracker-backup","version":1,"data":{"names":{"accounts":{},"units":{}}}}');
  const before = (await stat(undo)).mtimeMs;
  const backup = (data, more = {}) => ({ backup: { format: 'rumble-tracker-backup', version: 1, data, ...more } });
  const empty = await api('POST', '/api/restore', backup({ other: {} }));
  assert.deepEqual([empty.status, empty.body.error], [400, 'This backup holds nothing the tracker could restore.']);
  const newer = await api('POST', '/api/restore', backup({ names: { accounts: {}, units: {} } }, { schema: SCHEMA + 1 }));
  assert.deepEqual([newer.status, newer.body.error],
    [400, 'This backup is from a newer version of the tracker. Update the tracker first.']);
  assert.equal((await stat(undo)).mtimeMs, before, 'the copy to undo with is as it was');
});

test('a backup file that is gone, damaged or damaged as the undo copy is each said plainly', async () => {
  const { writeFile, mkdir } = await import('node:fs/promises');
  await mkdir(ctx.paths.BACKUPS, { recursive: true });
  const gone = await api('POST', '/api/backups/restore', { day: '2001-01-01' });
  assert.deepEqual([gone.status, gone.body.error, gone.body.code], [404, 'That backup is not there any more.', 'not_found']);
  await writeFile(path.join(ctx.paths.BACKUPS, 'rumble-tracker-backup-2001-01-02.json'), '{ cut off');
  const damaged = await api('POST', '/api/backups/restore', { day: '2001-01-02' });
  assert.deepEqual([damaged.status, damaged.body.error],
    [400, 'That backup is damaged (it is not valid JSON), so it can\'t be restored.']);
  await writeFile(path.join(ctx.paths.BACKUPS, 'rumble-tracker-backup-before-restore.json'), 'nope');
  const undo = await api('POST', '/api/backups/restore', { before: true });
  assert.match(undo.body.error, /^The copy from before the last restore is damaged/);
  assert.equal(ctx.restoring, null, 'none of them leaves a restore running');
});

test('a restore that works lets the automatic backups go on again', async () => {
  ctx.dataDamaged = true;
  const res = await api('POST', '/api/restore', { backup: { format: 'rumble-tracker-backup', version: 1,
    data: { names: { accounts: {}, units: {} } } } });
  assert.equal(res.status, 200);
  assert.equal(ctx.dataDamaged, false);
});
