// Notifications that wait (quiet hours, or the game running) go out true (server/notifications/runner.mjs with
// notify.mjs's fresh): one past the time it was true for is dropped, and a countdown in a title is counted again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings, fresh } from '../server/notifications/notify.mjs';
import { createNotifier } from '../server/notifications/runner.mjs';

const HOUR = 3600000;
const at = (day, h, m = 0) => new Date(2026, 4, day, h, m).getTime();
const end = at(7, 1); // the event ends at 01:00, local time

/** A notifier with quiet hours `from`-`to`, one event ending at `end`, and its clock and the toasts shown. */
function notifier(from, to, gameRunning = async () => false, sender = null) {
  const settings = defaultSettings();
  settings.quiet = { on: true, from, to };
  const events = { events: [{ id: 'ev', name: 'Some Event',
    schedule: { kind: 'once', start: new Date(end - 3 * 24 * HOUR).toISOString(), end: new Date(end).toISOString() } }] };
  const user = { notifySettings: settings, sentLog: { sent: {}, pending: [], log: [] }, notifyBaseline: false,
    plans: {}, names: { accounts: {}, units: {} }, save: async () => {} };
  const ctx = { user, tables: { minis: [], builtinUnits: {}, events, store: null, rules: null, pvp: null },
    accounts: new Map(), scan: { lastScan: 'x' }, appUpdate: { newVersion: null } };
  const clock = { now: at(6, 23, 30) };
  const shown = [];
  const n = createNotifier(ctx, { gameRunning, now: () => clock.now,
    toast: sender || (async (title, body) => { shown.push(title); return true; }) });
  return { n, clock, shown, user };
}

test('a notification held in quiet hours past the end of what it tells of is not sent', async () => {
  const { n, clock, shown, user } = notifier('23:00', '08:00');
  await n.tick();
  assert.deepEqual(user.sentLog.pending.map((p) => p.type), ['eventEnding'], 'held at 23:30');
  clock.now = at(7, 8);
  await n.tick();
  assert.deepEqual(shown, [], 'not "ends in 2 hours" at 8:00, seven hours after it ended');
  assert.deepEqual(user.sentLog.pending, []);
});

test('one held while still true goes out with the time left as it is then', async () => {
  const { n, clock, shown } = notifier('23:00', '00:30');
  await n.tick();
  clock.now = at(7, 0, 30);
  await n.tick();
  assert.deepEqual(shown, ['Some Event ends in 30 minutes']);
});

test('a held "ready to upgrade" that is no longer due (upgraded meanwhile) is not sent; a damaged entry is skipped', async () => {
  const { n, clock, shown, user } = notifier('01:00', '02:00'); // (quiet hours long over)
  clock.now = at(5, 12);
  user.sentLog.pending = [null, 7, { type: 'upgradeReady', key: 'up:acc:u1:2', title: 'Ready to upgrade', body: 'x' },
    { type: 'eventStart', key: 'evStart:ev:1', title: 'Some Event has started', body: 'y', until: end }];
  await n.tick();
  assert.deepEqual(shown, ['Some Event has started'], 'the upgrade no longer due is dropped, the start still goes');
  assert.deepEqual(user.sentLog.pending, []);
});

test('a held notification with a countdown but nothing to count it in is left out, and the others go', async () => {
  const { n, clock, shown, user } = notifier('01:00', '02:00');
  clock.now = at(5, 12);
  user.sentLog.pending = [{ type: 'eventEnding', key: 'a', title: 'Ends in 1 hour', body: 'x', until: end, ends: end },
    { type: 'eventStart', key: 'evStart:ev:1', title: 'Some Event has started', body: 'y', until: end }];
  await n.tick();
  assert.deepEqual(shown, ['Some Event has started']);
  assert.deepEqual(user.sentLog.pending, []);
});

test('fresh: true until a time, with a countdown worked out at the time asked', () => {
  const n = { type: 'eventEnding', title: 'x', template: 'It ends in {left}', until: 100 * HOUR, ends: 100 * HOUR };
  assert.equal(fresh(n, 99 * HOUR).title, 'It ends in 1 hour');
  assert.equal(fresh(n, 100 * HOUR), null);
  const always = { type: 'upgradeReady', title: 'Ready to upgrade' };
  assert.equal(fresh(always, 1e15), always, 'one that is always true is as it is');
});

test('a notification Windows did not show is tried again, told of once, and counted as sent only when it shows', async () => {
  const settings = defaultSettings();
  const events = { events: [{ id: 'ev', name: 'Some Event',
    schedule: { kind: 'once', start: new Date(end - 3 * 24 * HOUR).toISOString(), end: new Date(end).toISOString() } }] };
  const user = { notifySettings: settings, sentLog: { sent: {}, pending: [], log: [] }, notifyBaseline: false,
    plans: {}, names: { accounts: {}, units: {} }, save: async () => {} };
  const told = [];
  const ctx = { user, tables: { minis: [], builtinUnits: {}, events, store: null, rules: null, pvp: null },
    accounts: new Map(), scan: { lastScan: 'x' }, appUpdate: { newVersion: null }, errorLog: { add: (...a) => told.push(a) } };
  let works = false;
  const shown = [];
  const n = createNotifier(ctx, { gameRunning: async () => false, now: () => at(6, 23, 30),
    toast: async (title) => { if (works) shown.push(title); return works; } });
  await n.tick();
  await n.tick();
  assert.deepEqual(shown, []);
  assert.equal(user.sentLog.pending.length, 1, 'it waits for the next check');
  assert.equal(told.length, 1, 'and is told of once');
  assert.deepEqual(user.sentLog.log.map((l) => l.delivered), [false]);
  works = true;
  await n.tick();
  assert.equal(shown.length, 1);
  assert.deepEqual(user.sentLog.pending, []);
  await n.tick();
  assert.equal(shown.length, 1, 'and not again');
});

test('a check made while one is still going joins it: the waiting list is written once, and the next check runs anew', async () => {
  let release, asked = 0;
  const gate = new Promise((done) => { release = done; });
  const { n, clock, shown } = notifier('01:00', '02:00', () => {
    asked++;
    return gate.then(() => false);
  });
  clock.now = at(6, 23, 30);
  const first = n.tick(), second = n.tick();
  assert.equal(first, second, 'the same check');
  release(true);
  await first;
  assert.equal(asked, 1);
  assert.equal(shown.length, 1);
  const later = n.tick();
  assert.notEqual(later, first, 'once it is over, a check starts a new one');
  await later;
});

test('one held in quiet hours is not sent when its kind was turned off meanwhile', async () => {
  const { n, clock, shown, user } = notifier('23:00', '00:30');
  await n.tick();
  assert.deepEqual(user.sentLog.pending.map((p) => p.type), ['eventEnding'], 'held at 23:30');
  user.notifySettings.types.eventEnding.on = false;
  clock.now = at(7, 0, 45);
  await n.tick();
  assert.deepEqual(shown, []);
  assert.deepEqual(user.sentLog.pending, []);
});

test('after 3 failures in a row Windows is asked only once an hour, until a notification shows again', async () => {
  const settings = defaultSettings();
  const events = { events: [{ id: 'ev', name: 'Some Event',
    schedule: { kind: 'once', start: new Date(end - 3 * 24 * HOUR).toISOString(), end: new Date(end).toISOString() } }] };
  const user = { notifySettings: settings, sentLog: { sent: {}, pending: [], log: [] }, notifyBaseline: false,
    plans: {}, names: { accounts: {}, units: {} }, save: async () => {} };
  const ctx = { user, tables: { minis: [], builtinUnits: {}, events, store: null, rules: null, pvp: null },
    accounts: new Map(), scan: { lastScan: 'x' }, appUpdate: { newVersion: null }, errorLog: { add: () => {} } };
  let now = at(6, 23, 30), works = false, asked = 0;
  const n = createNotifier(ctx, { gameRunning: async () => false, now: () => now,
    toast: async () => { asked++; return works; } });
  const check = async (later = 30000) => {
    now += later;
    await n.tick();
  };
  for (let i = 0; i < 6; i++) await check();
  assert.equal(asked, 3, 'three checks, then none for an hour');
  assert.equal(user.sentLog.pending.length, 1, 'it still waits');
  await check(HOUR);
  assert.equal(asked, 4, 'once, an hour later');
  await check();
  assert.equal(asked, 4);
  // the test button always asks, and one that shows brings the usual checks back
  works = true;
  assert.equal(await n.test(), true);
  await check();
  assert.equal(asked, 6, 'the waiting one went at once');
  assert.deepEqual(user.sentLog.pending, []);
});

test('a warning held past the end of its event is not sent, and Recent lists it as expired', async () => {
  const { n, clock, shown, user } = notifier('23:00', '08:00');
  await n.tick();
  clock.now = at(7, 8);
  await n.tick();
  assert.deepEqual(shown, []);
  const [entry] = user.sentLog.log;
  assert.equal(entry.type, 'eventEnding');
  assert.equal(entry.delivered, false);
  assert.equal(entry.expired, true, 'marked as expired, so Settings can say the event ended');
  assert.equal(user.sentLog.log.length, 1);
  await n.tick();
  assert.equal(user.sentLog.log.length, 1, 'and noted once');
});

test('every toast is given a tag of its key, and an expiry at the end of what it tells of (a day for one with no end)', async () => {
  const settings = defaultSettings();
  const events = { events: [{ id: 'ev', name: 'Some Event',
    schedule: { kind: 'once', start: new Date(end - 3 * 24 * HOUR).toISOString(), end: new Date(end).toISOString() } }] };
  const user = { notifySettings: settings, sentLog: { sent: {}, pending: [], log: [] }, notifyBaseline: false,
    plans: {}, names: { accounts: {}, units: {} }, save: async () => {} };
  const ctx = { user, tables: { minis: [], builtinUnits: {}, events, store: null, rules: null, pvp: null },
    accounts: new Map(), scan: { lastScan: 'x' }, appUpdate: { newVersion: '9.9.9' } };
  const now = at(6, 23, 30);
  const seen = [];
  const n = createNotifier(ctx, { gameRunning: async () => false, now: () => now,
    toast: async (title, body, options) => { seen.push({ title, options }); return true; } });
  await n.tick();
  const ending = seen.find((s) => s.title.includes('ends in'));
  assert.deepEqual(ending.options, { tag: `evEnd:ev:${end}`, expires: end, tab: 'calendar' });
  const update = seen.find((s) => s.title === 'Tracker update available');
  assert.deepEqual(update.options, { tag: 'app-version-9.9.9', expires: now + 24 * HOUR, tab: '' });
});

test('a notification is written down as sent before its toast is shown, so a sign-out meanwhile cannot repeat it', async () => {
  const saves = [];
  let user;
  const order = [];
  const made = notifier('01:00', '02:00', async () => false, async () => {
    order.push(saves.slice());
    return true;
  });
  user = made.user;
  user.save = async () => { saves.push(Object.keys(user.sentLog.sent).length); };
  await made.n.tick();
  assert.deepEqual(order, [[1]], 'one save, with the key in it, was done by the time the toast was asked for');
});

test('each kind of toast opens the tab it is about', async () => {
  const seen = [];
  const { n } = notifier('01:00', '02:00', async () => false, async (title, body, options) => {
    seen.push([title, options.tab]);
    return true;
  });
  await n.tick();
  assert.deepEqual(seen, [['Some Event ends in 2 hours', 'calendar']]);
});

test('a toast Windows keeps refusing while it shows others is given up after 3 tries, and logged', async () => {
  const settings = defaultSettings();
  const events = { events: [{ id: 'ev', name: 'Some Event',
    schedule: { kind: 'once', start: new Date(end - 3 * 24 * HOUR).toISOString(), end: new Date(end).toISOString() } }] };
  const user = { notifySettings: settings, sentLog: { sent: {}, pending: [], log: [] }, notifyBaseline: false,
    plans: {}, names: { accounts: {}, units: {} }, save: async () => {} };
  const told = [];
  const ctx = { user, tables: { minis: [], builtinUnits: {}, events, store: null, rules: null, pvp: null },
    accounts: new Map(), scan: { lastScan: 'x' }, appUpdate: { newVersion: null }, errorLog: { add: (...a) => told.push(a) } };
  let now = at(6, 23, 30);
  const n = createNotifier(ctx, { gameRunning: async () => false, now: () => now,
    toast: async (title) => !title.includes('Some Event') });
  for (let i = 0; i < 3; i++) {
    await n.tick();
    now += 30000;
    await n.test(); // (Windows shows this one: so it is the other that it refuses)
  }
  assert.deepEqual(user.sentLog.pending, [], 'no longer kept for another try');
  assert.equal(user.sentLog.log.filter((l) => l.gaveUp).length, 1);
  assert.ok(told.some((t) => /gave up/i.test(t[1])), 'and said in the error log');
});

test('toasts wait while the name and link are being set up, for 90 seconds at most, then go anyway', async () => {
  const settings = defaultSettings();
  const user = { notifySettings: settings, sentLog: { sent: {}, pending: [], log: [] }, notifyBaseline: false,
    plans: {}, names: { accounts: {}, units: {} }, save: async () => {} };
  const ctx = { user, tables: { minis: [], builtinUnits: {}, events: null, store: null, rules: null, pvp: null },
    accounts: new Map(), scan: { lastScan: 'x' }, appUpdate: { newVersion: '3.0.0' } };
  let now = at(6, 12), settingUp = true;
  const shown = [];
  const n = createNotifier(ctx, { gameRunning: async () => false, now: () => now, settingUp: () => settingUp,
    toast: async (title) => { shown.push(title); return true; } });
  await n.tick();
  assert.deepEqual(shown, [], 'held while the setup runs');
  assert.equal(user.sentLog.pending.length, 1);
  now += 60 * 1000;
  await n.tick();
  assert.deepEqual(shown, [], 'still held a minute in');
  settingUp = false;
  await n.tick();
  assert.deepEqual(shown, ['Tracker update available'], 'sent once the setup is done');
  // and a setup that never ends does not hold them for ever
  const second = createNotifier({ ...ctx, user: { ...user, sentLog: { sent: {}, pending: [], log: [] } } },
    { gameRunning: async () => false, now: () => now, settingUp: () => true, toast: async (t) => { shown.push(`2:${t}`); return true; } });
  await second.tick();
  assert.equal(shown.length, 1, 'held at first');
  now += 91 * 1000;
  await second.tick();
  assert.deepEqual(shown.slice(1), ['2:Tracker update available'], 'sent after 90 seconds');
});
