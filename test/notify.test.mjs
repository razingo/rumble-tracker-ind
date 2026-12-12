// Which notifications are due and what they say (server/notifications/notify.mjs), their settings and quiet hours,
// and the first run of the notifier (server/notifications/runner.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueNotifications, defaultSettings, cleanSettings, inQuietHours, combined } from '../server/notifications/notify.mjs';
import { createNotifier } from '../server/notifications/runner.mjs';

const ctx = (extra = {}) => ({ now: Date.UTC(2026, 4, 6, 12), accounts: [], events: null, store: null, rules: null,
  plans: {}, settings: defaultSettings(), multi: false, ...extra });
const keys = (c) => dueNotifications(c).map((n) => n.key);

test('a new tracker version is announced', () => {
  assert.deepEqual(keys(ctx({ newVersion: '0.2.0' })), ['app-version-0.2.0']);
});

test('no update notifications when the type or all notifications are off', () => {
  const s = defaultSettings();
  s.types.appUpdate.on = false;
  assert.deepEqual(keys(ctx({ newVersion: '0.2.0', settings: s })), []);
  const all = defaultSettings();
  all.enabled = false;
  assert.deepEqual(keys(ctx({ newVersion: '0.2.0', settings: all })), []);
});

test('notification settings keep what a newer tracker added as it is, and fill in missing ones', () => {
  const s = cleanSettings({ later: 1, types: { bogus: { on: true }, appUpdate: { on: false } } });
  assert.deepEqual([s.types.bogus, s.later], [{ on: true }, 1]);
  assert.equal(s.types.appUpdate.on, false);
  assert.ok(s.types.freeGift);
});

test('quiet hours wrap past midnight', () => {
  const q = { on: true, from: '22:00', to: '07:00' };
  assert.ok(inQuietHours(q, new Date(2026, 0, 1, 23, 30)));
  assert.ok(inQuietHours(q, new Date(2026, 0, 1, 6, 59)));
  assert.ok(!inQuietHours(q, new Date(2026, 0, 1, 12, 0)));
  assert.ok(!inQuietHours({ ...q, on: false }, new Date(2026, 0, 1, 23, 30)));
});

test('notifies about the PvP season ending soon and new modifiers', () => {
  const pvp = {
    seasons: [{ id: 's1', saveId: 'x', name: 'Season 1', start: '2026-04-01T00:00:00Z', end: '2026-05-07T12:00:00Z',
      rotation: { start: '2026-04-01T00:00:00Z', periodDays: 3, sets: [['m1'], ['m2']] } }],
    ranks: [{ id: 'r0', name: 'Bronze', from: 0 }, { id: 'r1', name: 'Silver', from: 1000 }],
    modifiers: { m1: { name: 'One' }, m2: { name: 'Two' } },
  };
  const accounts = [{ id: 'a', label: 'Main', pvp: { season: 'x', honor: 1200 } }];
  // 24 hours before the end is within the default 48
  const end = dueNotifications(ctx({ pvp, accounts })).find((n) => n.type === 'pvpSeasonEnd');
  assert.equal(end.key, 'pvpEnd:s1');
  assert.match(end.title, /Season 1 ends in 24 hours/);
  assert.match(end.body, /Silver/);
  // Modifiers are off by default; on, announced in the first hours of a set.
  const s = defaultSettings();
  s.types.pvpModifiers.on = true;
  const mods = dueNotifications(ctx({ pvp, accounts, settings: s, now: Date.UTC(2026, 3, 4, 1) })).find((n) => n.type === 'pvpModifiers');
  assert.match(mods.body, /^Two, until /);
  assert.equal(mods.until, Date.UTC(2026, 3, 7), 'true until that set ends (the first set began April 1, three days each)');
  assert.equal(dueNotifications(ctx({ pvp, accounts, settings: s, now: Date.UTC(2026, 3, 5, 1) })).filter((n) =>
    n.type === 'pvpModifiers').length, 0);
  // off by default: at the very time they are announced when on, nothing comes
  assert.equal(dueNotifications(ctx({ pvp, accounts, now: Date.UTC(2026, 3, 4, 1) })).filter((n) =>
    n.type === 'pvpModifiers').length, 0);
});

test('a new G.R.I.D. is announced in the hours after it comes, until the next one', () => {
  const at = Date.UTC(2026, 4, 6, 12);
  const shopOf = (hoursAgo) => [{ id: 'a', label: 'Main', shop: { grid: { refresh: new Date(at - hoursAgo * 3600000).toISOString() } } }];
  const grid = dueNotifications(ctx({ accounts: shopOf(1) })).find((n) => n.type === 'gridRefresh');
  assert.match(grid.key, /^grid:a:/);
  assert.equal(grid.until, at - 3600000 + 24 * 3600000, 'true until the day after it came');
  assert.equal(dueNotifications(ctx({ accounts: shopOf(5) })).filter((n) => n.type === 'gridRefresh').length, 0,
    'a grid that came long ago is not announced');
});

test('a weekly rotation is announced when it changes, with the time it stays', () => {
  const at = Date.UTC(2026, 4, 6, 12);
  const rotation = (startedHoursAgo) => ({ events: [], rotations: [{ id: 'dungeon', label: 'Dungeon', periodDays: 7,
    start: new Date(at - startedHoursAgo * 3600000).toISOString(), list: ['Dire Maul', 'Stratholme'] }] });
  const now = dueNotifications(ctx({ events: rotation(1), settings: (() => { const s = defaultSettings();
    s.types.rotation.on = true; return s; })() })).find((n) => n.type === 'rotation');
  assert.equal(now.title, 'Dungeon: Dire Maul');
  assert.equal(now.until, at - 3600000 + 7 * 24 * 3600000);
  assert.match(now.key, /^rot:dungeon:/);
});

test('two runs of one event starting together are announced once, by its name', () => {
  const at = Date.UTC(2026, 4, 6, 12);
  const run = (id, start) => ({ id, name: 'Gadget Bonanza', schedule: { kind: 'once', start: new Date(start).toISOString(),
    end: new Date(start + 7 * 24 * 3600000).toISOString() } });
  const events = { events: [run('a', at - 3600000), run('b', at - 1800000)] };
  const starts = dueNotifications(ctx({ events })).filter((n) => n.type === 'eventStart');
  assert.equal(starts.length, 1);
  assert.equal(starts[0].title, 'Gadget Bonanza has started');
});

test('several of a type become one notification that names the first three', () => {
  const minis = ['Grommash', 'Drake', 'Ysera', 'Baron', 'Moonkin'].map((name) => ({ type: 'upgradeReady', title: 'x', about: name }));
  assert.deepEqual(combined('upgradeReady', minis), { type: 'upgradeReady', title: '5 minis are ready to upgrade',
    body: 'Grommash, Drake, Ysera and 2 more.' });
  assert.equal(combined('eventStart', minis.slice(0, 3)).body, 'Grommash, Drake, Ysera.');
  // without an about, the title stands in
  assert.equal(combined('rotation', [{ title: 'Raid: Onyxia' }]).body, 'Raid: Onyxia.');
});

test('an upgrade notification says which mini it is about', () => {
  const rules = { rarityUpgrade: [{ stars: 5, arcEnergy: 10 }], currencyIds: { arcEnergy: 'arc' },
    rarities: [{ name: 'Common' }, { name: 'Rare' }] };
  const accounts = [{ id: 'a', label: 'Main', currencies: [{ id: 'arc', balance: 20 }],
    units: [{ id: 'u', slug: 'drake', name: 'Drake', rarity: 0, stars: 5 }] }];
  const [n] = dueNotifications(ctx({ rules, accounts }));
  assert.equal(n.body, 'Drake can be upgraded to Rare.');
  assert.equal(n.about, 'Drake');
});

test('the first run notifies about nothing, and the run after it does, even when nothing was due at first', async () => {
  const user = { notifySettings: defaultSettings(), sentLog: { sent: {}, pending: [], log: [] }, notifyBaseline: true,
    plans: {}, names: { accounts: {}, units: {} }, save: async () => {} };
  const app = { user, tables: { minis: [], builtinUnits: {}, events: null, store: null, rules: null, pvp: null },
    accounts: new Map(), scan: { lastScan: null }, appUpdate: { newVersion: null } };
  const shown = [];
  const notifier = createNotifier(app, { gameRunning: async () => false, toast: async (title) => shown.push(title) });
  await notifier.tick(); // the save was not read yet: the first run is still to come
  assert.equal(user.notifyBaseline, true);
  app.scan.lastScan = '2026-05-06T12:00:00Z';
  await notifier.tick(); // a save without an account ends it too
  assert.equal(user.notifyBaseline, false);
  user.notifyBaseline = true;
  // (notifications are for another account, one this PC has not read: the first run still ends)
  user.notifySettings.account = 'b'.repeat(32);
  app.accounts.set('a'.repeat(32), { snapshot: { currencies: [], units: [] }, shop: null });
  await notifier.tick(); // the first run, with nothing due
  assert.equal(user.notifyBaseline, false);
  app.appUpdate.newVersion = '9.9.9';
  await notifier.tick();
  assert.deepEqual(shown, ['Tracker update available']);
});

test('a mini the game data doesn\'t have yet is named as the page names it, never by its raw key', () => {
  const rules = { rarityUpgrade: [{ stars: 1, arcEnergy: 0 }], currencyIds: { arcEnergy: 'arc' }, rarities: [{ name: 'Common' },
    { name: 'Rare' }] };
  const unit = (more) => ({ id: 'abcdef0123456789abcdef0123456789', rarity: 0, stars: 5, ...more });
  const body = (u) => dueNotifications(ctx({ rules, accounts: [{ id: 'a', label: 'Main', currencies: [], units: [u] }] }))
    .find((n) => n.type === 'upgradeReady').body;
  assert.match(body(unit({ slug: 'a-later-mini', name: null })), /^New mini abcdef01 can be upgraded/);
  assert.match(body(unit({ slug: 'footmen', name: 'Footmen' })), /^Footmen can be upgraded/);
});

test('with a warning as long as the event itself, only "has started" comes, not an "ends in" warning in the same breath', () => {
  const at = Date.UTC(2026, 4, 6, 12);
  const events = { events: [{ id: 'e', name: 'Three Days', schedule: { kind: 'once', start: new Date(at - 3600000).toISOString(),
    end: new Date(at - 3600000 + 72 * 3600000).toISOString() } }] };
  const s = defaultSettings();
  s.types.eventEnding.hoursBefore = 72;
  assert.deepEqual(dueNotifications(ctx({ events, settings: s })).map((n) => n.type), ['eventStart']);
  s.types.eventEnding.hoursBefore = 24;
  assert.deepEqual(dueNotifications(ctx({ events, settings: s })).map((n) => n.type), ['eventStart'], 'not yet within 24 hours');
  const later = dueNotifications(ctx({ events, settings: s, now: at + 60 * 3600000 })).map((n) => n.type);
  assert.deepEqual(later, ['eventEnding'], 'the warning still comes, when it is time');
});

test('a reward goal says "1 ticket", never "1 tickets"', () => {
  const at = Date.UTC(2026, 4, 6, 12);
  const events = { currencies: { tix: 'tixId' }, events: [{ id: 'e', name: 'Gold Rush', currency: 'tix', schedule: { kind: 'once',
    start: new Date(at - 86400000).toISOString(), end: new Date(at + 5 * 86400000).toISOString() } }] };
  const body = (have) => {
    const accounts = [{ id: 'a', label: 'Main', currencies: [{ id: 'tixId', balance: have }] }];
    return dueNotifications(ctx({ events, accounts, plans: { a: { e: { cost: 1, label: 'Prize' } } } }))
      .find((n) => n.type === 'planAffordable')?.body;
  };
  assert.match(body(1) ?? '', /You have 1 ticket, enough for Prize/);
  assert.match(body(5) ?? '', /You have 5 tickets, enough/);
});

test('a warning time that is blank or null in the settings file is the default, not 1 hour', () => {
  for (const blank of ['', null, 'x']) {
    assert.equal(cleanSettings({ types: { eventEnding: { hoursBefore: blank } } }).types.eventEnding.hoursBefore, 3);
  }
  assert.equal(cleanSettings({ types: { eventEnding: { hoursBefore: 5 } } }).types.eventEnding.hoursBefore, 5);
});
