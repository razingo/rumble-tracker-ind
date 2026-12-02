// Recent changes in words (web/scripts/lib/change-text.js), and a currency change named as of when it happened: noted
// with the change by the scan, or worked out from the schedule for one noted before (server/state.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeText } from '../web/scripts/lib/change-text.js';
import { createScanner } from '../server/scan/scanner.mjs';
import { buildState } from '../server/state.mjs';
import { testContext, unitsValue, currenciesValue, hexId } from './helpers.mjs';
import { DAY } from '../web/scripts/lib/constants.js';

const ACC = hexId(1, 1);

test('each kind of change in words', () => {
  const words = { who: 'Footmen', rarityName: (n) => ['Common', 'Rare', 'Epic'][n] };
  assert.equal(changeText({ type: 'unit_new' }, words), 'Footmen joined your collection');
  assert.equal(changeText({ type: 'unit_xp', gained: 1200, from: { level: 3 }, to: { level: 4 } }, words),
    'Footmen +1,200 XP → XP level 4');
  assert.equal(changeText({ type: 'unit_rarity', to: 2 }, words), 'Footmen upgraded to Epic');
  assert.equal(changeText({ type: 'currency', id: 'abcdef0123', name: 'Arthas Reforged tickets', delta: 40, to: 1040 }, words),
    'Arthas Reforged tickets +40 (now 1,040)');
  assert.equal(changeText({ type: 'currency', id: 'abcdef0123', delta: -5, to: 0 }, words), 'Currency abcdef01 -5 (now 0)');
});

test('a ticket change keeps the name of the event it was earned in, after the next event takes the slot', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  const TICKETS = hexId(7, 7);
  const now = new Date(2026, 10, 18, 12).getTime(); // (a day of its own: the same every time)
  t.mock.timers.enable({ apis: ['Date'], now });
  // an event that ran until yesterday, and one that runs from tomorrow, both on one ticket slot
  const run = (id, from, days) => ({ id, name: id, saveId: id, currency: 'slot1',
    schedule: { kind: 'once', start: new Date(from).toISOString(), end: new Date(from + days * DAY).toISOString() } });
  ctx.tables.events = { events: [run('Arthas', now - 5 * DAY, 6)], currencies: { slot1: TICKETS }, currencyNames: {} };
  const save = (balance) => ({ [ACC]: { units: unitsValue([{ a: 1, b: 2, xp: 0 }]),
    currencies: currenciesValue([{ a: 7, b: 7, balance }]) } });
  let next = save(0);
  const { scan } = createScanner(ctx, { readPrefs: async () => next });
  await scan();
  next = save(40);
  await scan();
  assert.equal(ctx.accounts.get(ACC).events.at(-1).name, 'Arthas tickets', 'noted with the change');
  // the next event takes the slot: the change still says Arthas
  ctx.tables.events.events = [run('Arthas', now - 7 * DAY, 6), run('Onyxia', now - DAY, 6)];
  Object.assign(ctx.user, { talents: {}, army: {} });
  const shown = buildState(ctx, ACC).events.filter((e) => e.type === 'currency');
  assert.equal(shown.at(-1).name, 'Arthas tickets');
  // a change noted before changes kept their name: named by the schedule as of when it happened
  delete ctx.accounts.get(ACC).events.at(-1).name;
  ctx.accounts.get(ACC).events.at(-1).t = new Date(now - 4 * DAY).toISOString();
  assert.equal(buildState(ctx, ACC).events.filter((e) => e.type === 'currency').at(-1).name, 'Arthas tickets');
});

test('what goes away or down is said so', () => {
  const words = { who: 'Footmen', rarityName: (n) => ['Common', 'Rare', 'Epic'][n] };
  assert.equal(changeText({ type: 'unit_gone' }, words), 'Footmen is no longer in your collection');
  assert.equal(changeText({ type: 'unit_xp', gained: -300, from: { level: 4 }, to: { level: 4 } }, words), 'Footmen lost 300 XP');
  assert.equal(changeText({ type: 'unit_rarity', from: 2, to: 1 }, words), 'Footmen rarity went down to Rare');
  assert.equal(changeText({ type: 'unit_talent', from: 2, to: 1 }, words), 'Footmen talents went down to 1');
  assert.equal(changeText({ type: 'currency', id: 'x', name: 'Gold', from: 5000, to: null, gone: true }, words), 'Gold gone (was 5,000)');
  assert.equal(changeText({ type: 'currency', id: 'x', name: 'Gold', from: null, to: 50, back: true }, words),
    'Gold back in your save (now 50)');
});
