// The tracker's day (server/lifecycle.mjs) and how notifications are delivered (server/notifications/runner.mjs),
// played with a made-up clock: no tracker is started, nothing is read from a game and nothing is shown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLifecycle, loadTables, SCANS_AFTER_EXIT, STOP_WITHIN } from '../server/lifecycle.mjs';
import { createNotifier, HELD_MAX, REMEMBERED_DAYS } from '../server/notifications/runner.mjs';
import { defaultSettings } from '../server/notifications/notify.mjs';
import { DAY, HOUR } from '../web/scripts/lib/constants.js';

/** A tracker to play a day with: what it did is in `did`, in order. `game` is what the watch says (null: not known). */
function tracker({ game = null, damaged = false, backup = async () => 'C:\\data\\backups\\today.json', flush = async () => {},
  sleep = null } = {}) {
  const did = [], errors = damaged ? [{ source: 'data file', message: 'names.json was damaged' }] : [];
  const at = { t: 0, game, scanning: false };
  const ctx = { errorLog: { list: () => errors, add: (source, message) => errors.push({ source, message }) },
    scan: { get scanning() { return at.scanning; } }, game: { running: () => at.game }, bump: () => did.push('bump') };
  const life = createLifecycle({ ctx, log: (line) => did.push(`log: ${line}`),
    scan: () => did.push('scan'), checkGameData: () => did.push('check game data'),
    writeBackup: () => { did.push('backup'); return backup(); },
    flush: () => { did.push('flush'); return flush(); },
    exit: (code) => did.push(`exit ${code}`), now: () => at.t,
    sleep: sleep || (async (ms) => { at.t += ms; at.slept?.(); }) });
  return { life, ctx, did, at, errors, only: (what) => did.filter((x) => x === what).length };
}

test('the save is read while the game runs, a few more times after it closes, and all the time while that is not known', () => {
  const t = tracker();
  for (let i = 0; i < 3; i++) assert.equal(t.life.scanTick(), true, 'not known whether the game runs');
  t.at.game = true;
  t.life.onGame(true);
  assert.deepEqual(t.did.slice(-3), ['log: Warcraft Rumble started: reading the save', 'scan', 'bump'], 'read at once when it starts');
  for (let i = 0; i < 4; i++) assert.equal(t.life.scanTick(), true);
  const before = t.only('scan');
  t.at.game = false;
  t.life.onGame(false);
  assert.deepEqual(t.did.slice(-3), ['log: Warcraft Rumble closed: reading paused', 'check game data', 'bump'],
    'the game may have been patched: the game data is looked at');
  assert.equal(t.only('scan'), before, 'closing is no read by itself');
  const reads = Array.from({ length: SCANS_AFTER_EXIT + 4 }, () => t.life.scanTick());
  assert.deepEqual(reads, [...Array(SCANS_AFTER_EXIT).fill(true), false, false, false, false], 'the game may still write as it closes');
  // a game that was never seen running is not read for at all
  const idle = tracker({ game: false });
  assert.equal(idle.life.scanTick(), false);
  assert.equal(idle.only('scan'), 0);
});

test('a backup is written unless a data file was damaged at start, and one that fails is noted', async () => {
  const t = tracker();
  assert.equal(t.life.backupsPaused, false);
  assert.equal(await t.life.autoBackup(), 'C:\\data\\backups\\today.json');
  assert.equal(t.did.at(-1), 'log: Backup: today.json');
  // the damage must not take the place of the last good backup of the day
  const hurt = tracker({ damaged: true });
  assert.equal(hurt.life.backupsPaused, true);
  assert.equal(hurt.did[0], 'log: Automatic backups paused: a data file was damaged at start');
  assert.equal(await hurt.life.autoBackup(), null);
  assert.equal(hurt.only('backup'), 0);
  const failing = tracker({ backup: async () => { throw new Error('the disk is full'); } });
  assert.equal(await failing.life.autoBackup(), null);
  assert.deepEqual(failing.errors, [{ source: 'backup', message: 'the disk is full' }]);
});

test('stopping waits for a running read, writes the backup, waits for the writes, and ends', async () => {
  const t = tracker();
  t.at.scanning = true;
  t.at.slept = () => { if (t.at.t >= 300) t.at.scanning = false; }; // (the read is done after 300 ms)
  await t.life.shutdown('Quit from the page', 3);
  assert.deepEqual(t.did, ['log: Quit from the page', 'backup', 'log: Backup: today.json', 'flush', 'exit 3']);
  assert.equal(t.life.stopping(), true);
  // while stopping nothing more is read, and a second stop does nothing
  assert.equal(t.life.scanTick(), false);
  await t.life.shutdown('Windows is shutting down');
  assert.equal(t.only('exit 3') + t.did.filter((x) => x.startsWith('exit')).length, 2, 'it ended once');
  assert.ok(!t.did.includes('log: Windows is shutting down'));
});

test('stopping takes 15 seconds at most, whatever hangs', async () => {
  assert.equal(STOP_WITHIN, 15000);
  // a read that never ends
  const stuck = tracker();
  stuck.at.scanning = true;
  await stuck.life.shutdown('Quit');
  assert.equal(stuck.at.t, STOP_WITHIN);
  assert.deepEqual(stuck.did.slice(-3).map((x) => x.replace(/^log: Backup.*/, 'backup written')), ['backup written', 'flush', 'exit 0'],
    'the backup and the writes are still given their turn');
  // a backup and writes that never end
  const never = () => new Promise(() => {});
  const hung = tracker({ backup: never, flush: never });
  await hung.life.shutdown('Quit');
  assert.deepEqual(hung.did, ['log: Quit', 'backup', 'flush', 'exit 0']);
  assert.equal(hung.at.t, STOP_WITHIN);
  // a damaged data file: no backup on the way out either
  const hurt = tracker({ damaged: true });
  await hurt.life.shutdown('Quit');
  assert.deepEqual(hurt.did.slice(1), ['log: Quit', 'flush', 'exit 0']);
});

test('game tables that are damaged are read anew once', async () => {
  const run = async (failures) => {
    const did = [], errors = [];
    let left = failures;
    const tables = { load: async () => { did.push('load'); if (left-- > 0) throw new Error('rules.json is cut off'); } };
    const gameData = { discard: async () => did.push('discard'), firstRead: async () => did.push('read anew') };
    const result = await loadTables({ tables, gameData, errors: { add: (source, message) => errors.push([source, message]) },
      log: () => {} }).then(() => 'loaded', (e) => e.message);
    return { did, errors, result };
  };
  assert.deepEqual(await run(0), { did: ['load'], errors: [], result: 'loaded' });
  assert.deepEqual(await run(1), { did: ['load', 'discard', 'read anew', 'load'], errors: [['game data', 'rules.json is cut off']],
    result: 'loaded' });
  assert.equal((await run(2)).result, 'rules.json is cut off', 'a second failure is not hidden');
});

// Notifications. An account with minis ready to upgrade (a kind not wanted while playing, by default) and a new
// version of the tracker (a kind sent while playing too).
function notifying({ minis = 1, version = null } = {}) {
  const at = { t: Date.UTC(2026, 4, 10, 12), playing: false };
  const rules = { rarityUpgrade: [{ stars: 1, arcEnergy: 0 }], currencyIds: { arcEnergy: 'arc' }, rarities: [{ name: 'Common' },
    { name: 'Rare' }] };
  const settings = defaultSettings();
  for (const id of Object.keys(settings.types)) settings.types[id].on = id === 'upgradeReady' || id === 'appUpdate';
  const user = { notifySettings: settings, sentLog: { sent: {}, pending: [], log: [] }, notifyBaseline: false, plans: {},
    names: { accounts: {}, units: {} }, saves: 0, save: async () => { user.saves++; } };
  const units = (n) => Array.from({ length: n }, (_, i) => ({ id: `${i}`.padStart(32, 'a'), rarity: 0, stars: 5 }));
  const account = { snapshot: { currencies: [], units: units(minis) }, shop: null };
  const app = { user, tables: { minis: [], builtinUnits: {}, events: null, store: null, rules, pvp: null },
    accounts: new Map([['a'.repeat(32), account]]), scan: { lastScan: '2026-05-10T11:00:00Z' }, appUpdate: { newVersion: version } };
  const shown = [];
  const notifier = createNotifier(app, { gameRunning: async () => at.playing, now: () => at.t,
    toast: async (title, body) => { shown.push(title); return body !== 'fail'; } });
  const always = { on: true, from: '00:00', to: '23:59' };
  return { at, user, app, account, units, shown, tick: () => notifier.tick(), quiet: (on) => { settings.quiet = on ? always : { ...always,
    on: false }; } };
}

test('a notification not wanted while playing waits until the game has closed', async () => {
  const n = notifying({ version: '9.9.9' });
  n.at.playing = true;
  await n.tick();
  assert.deepEqual(n.shown, ['Tracker update available'], 'the kind wanted while playing is sent');
  assert.deepEqual(n.user.sentLog.pending.map((p) => p.type), ['upgradeReady'], 'the other waits');
  const saves = n.user.saves;
  await n.tick();
  await n.tick();
  assert.deepEqual([n.shown.length, n.user.saves], [1, saves], 'while the game runs it goes on waiting, and nothing is written');
  n.at.playing = false;
  await n.tick();
  assert.deepEqual(n.shown, ['Tracker update available', 'Ready to upgrade']);
  assert.deepEqual(n.user.sentLog.pending, []);
  await n.tick();
  assert.equal(n.shown.length, 2, 'each is sent once');
});

test('quiet hours hold every notification, and they are sent when the quiet hours end', async () => {
  const n = notifying({ version: '9.9.9' });
  n.quiet(true);
  await n.tick();
  assert.deepEqual(n.shown, []);
  assert.deepEqual(n.user.sentLog.pending.map((p) => p.type).sort(), ['appUpdate', 'upgradeReady']);
  await n.tick();
  assert.equal(n.user.sentLog.pending.length, 2, 'they are held once');
  n.quiet(false);
  await n.tick();
  assert.deepEqual(n.shown.sort(), ['Ready to upgrade', 'Tracker update available']);
  assert.deepEqual(n.user.sentLog.pending, []);
  assert.deepEqual(n.user.sentLog.log.map((l) => l.delivered), [true, true]);
  // quiet hours end while the game runs: what is wanted while playing is sent, the rest waits on
  const m = notifying({ version: '9.9.9' });
  m.quiet(true);
  await m.tick();
  m.quiet(false);
  m.at.playing = true;
  await m.tick();
  assert.deepEqual([m.shown, m.user.sentLog.pending.map((p) => p.type)], [['Tracker update available'], ['upgradeReady']]);
});

test('more than two of a kind are sent as one, and only the newest of many that wait are kept', async () => {
  const n = notifying({ minis: 3 });
  await n.tick();
  assert.deepEqual(n.shown, ['3 minis are ready to upgrade']);
  assert.match(n.user.sentLog.log[0].body, /^New mini .*, New mini .*, New mini .*\.$/);
  const two = notifying({ minis: 2 });
  await two.tick();
  assert.deepEqual(two.shown, ['Ready to upgrade', 'Ready to upgrade'], 'two are told one by one');
  // waiting ones add up over ticks and are combined when they are sent
  const held = notifying({ minis: HELD_MAX + 5 });
  held.quiet(true);
  await held.tick();
  assert.equal(held.user.sentLog.pending.length, HELD_MAX, 'the oldest give way');
  held.quiet(false);
  await held.tick();
  assert.deepEqual(held.shown, [`${HELD_MAX} minis are ready to upgrade`]);
});

test('a notification is remembered as sent for 30 days, and nothing is sent when they are turned off', async () => {
  const n = notifying();
  await n.tick();
  assert.equal(n.shown.length, 1);
  n.at.t += (REMEMBERED_DAYS - 1) * DAY;
  n.app.appUpdate.newVersion = '9.9.9'; // (something new, so the log is written and tidied)
  await n.tick();
  assert.deepEqual(n.shown, ['Ready to upgrade', 'Tracker update available'], 'the mini is not told of again');
  n.at.t += 2 * DAY + HOUR;
  n.app.appUpdate.newVersion = '10.0.0';
  await n.tick(); // (this run forgets the old key ...)
  await n.tick(); // (... and this one finds the mini due again)
  assert.equal(n.shown.filter((title) => title === 'Ready to upgrade').length, 2, 'after 30 days it may be told of again');
  const off = notifying({ version: '9.9.9' });
  off.user.notifySettings.enabled = false;
  await off.tick();
  assert.deepEqual([off.shown, off.user.saves], [[], 0]);
});

test('quitting waits for a restore that is running, and does not wait for ever when it hangs', async () => {
  const real = (ms) => new Promise((done) => { setTimeout(done, Math.min(ms, 40)); }); // (a short stop limit, as the clock stands still)
  const t = tracker({ sleep: real });
  let finish;
  t.ctx.restoring = new Promise((done) => { finish = done; });
  const stopped = t.life.shutdown('Quit');
  await new Promise((done) => { setTimeout(done, 10); });
  assert.deepEqual(t.did, ['log: Quit'], 'nothing is written while the restore runs');
  finish();
  await stopped;
  assert.deepEqual(t.did.slice(1), ['backup', 'log: Backup: today.json', 'flush', 'exit 0']);

  const hung = tracker({ sleep: real });
  hung.ctx.restoring = new Promise(() => {});
  await hung.life.shutdown('Quit');
  assert.deepEqual(hung.did.slice(-1), ['exit 0'], 'it still ends');
});
