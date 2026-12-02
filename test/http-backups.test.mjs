// The HTTP server: backups and restoring them.
// Through real requests to a tracker's server (test/tracker-server.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { until } from './helpers.mjs';
import { flushWrites } from '../server/store.mjs';
import { startTracker, ACC } from './tracker-server.mjs';

let ctx, api, base, calls, stop;
before(async () => { ({ ctx, api, base, calls, stop } = await startTracker()); });
after(() => stop());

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

test('a restore that brings settings does what a change in Settings does', async () => {
  const before = calls.checks;
  const restore = async (data) => api('POST', '/api/restore', { backup: { format: 'rumble-tracker-backup', version: 1, data } });
  await restore({ names: { accounts: {}, units: {} } });
  assert.equal(calls.checks, before, 'no settings: no check');
  await restore({ settings: { closeWindow: 'ask', checkUpdates: true } });
  // (the check is not awaited by the request; a stray one from the first restore would make this one too many)
  await until(() => calls.checks >= before + 1);
  await new Promise((done) => setTimeout(done, 50)); // (time for a second one to show itself)
  assert.equal(calls.checks, before + 1, 'a check, which also forgets a version found when they are turned off');
});
