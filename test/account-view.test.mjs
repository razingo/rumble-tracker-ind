// An account as the tracker shows it (server/account-view.mjs), for the page and the notifications alike.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountView } from '../server/account-view.mjs';
import { buildState } from '../server/state.mjs';

const MAIN = 'a'.repeat(16) + '12345678' + 'b'.repeat(8), ALT = 'c'.repeat(32), FRESH = 'd'.repeat(32);
const FOOTMEN = '1'.repeat(32), NEW = '2'.repeat(32);
const tracker = () => ({
  user: { names: { accounts: { [ALT]: 'Account …my alt' }, units: {} } },
  tables: { minis: [{ slug: 'footmen', name: 'Footmen' }, { slug: 'kobold-miner', name: 'Kobold Miner', alwaysOwned: true }],
    rules: { maxXpLevel: 20 }, builtinUnits: { [FOOTMEN]: 'footmen' } },
  accounts: new Map([
    [MAIN, { snapshot: { units: [{ id: FOOTMEN, level: 5 }, { id: NEW, level: 1 }], currencies: [{ id: 'gold', amount: 3 }] },
      events: [] }],
    [ALT, { snapshot: { units: [], currencies: [] } }],
    [FRESH, {}],
  ]),
});

test('an account\'s minis: those in the save, named, and those every player owns', () => {
  const v = accountView(tracker(), MAIN);
  assert.deepEqual(v.units.map((u) => [u.slug, u.name, !!u.synthetic]),
    [['footmen', 'Footmen', false], [null, null, false], ['kobold-miner', 'Kobold Miner', true]]);
  assert.equal(v.units[2].xpLevel, 20, 'one every player owns has no levels of its own');
  assert.deepEqual(v.currencies, [{ id: 'gold', amount: 3 }]);
  // a save that lists a mini every player owns keeps its own
  const ctx = tracker();
  ctx.tables.builtinUnits[NEW] = 'kobold-miner';
  assert.deepEqual(accountView(ctx, MAIN).units.map((u) => [u.slug, !!u.synthetic]), [['footmen', false], ['kobold-miner', false]]);
  // an account whose save was not read yet has none
  assert.deepEqual(accountView(tracker(), FRESH).units, []);
});

test('the name the player gave stays apart from the short form of the ID', () => {
  const ctx = tracker();
  assert.deepEqual([accountView(ctx, MAIN).name, accountView(ctx, MAIN).label], ['', 'Account …12345678']);
  assert.deepEqual([accountView(ctx, ALT).name, accountView(ctx, ALT).label], ['Account …my alt', 'Account …my alt'],
    'a name that looks like the short form is still the name');
});

test('the account list counts the minis as the Collection does', () => {
  const ctx = { ...tracker(), rev: 1, scan: {}, game: { running: () => null }, errorLog: { list: () => [] },
    appUpdate: { view: () => null }, gameData: {} };
  Object.assign(ctx.user, { talents: {}, army: {}, pvpHistory: {}, plans: {}, progress: {}, gridHistory: {}, armies: {},
    drafts: {} });
  const s = buildState(ctx, MAIN);
  assert.deepEqual(s.accounts.map((a) => [a.name, a.units]), [['', 3], ['Account …my alt', 1], ['', 0]]);
  assert.equal(s.units.length, s.accounts[0].units);
});
