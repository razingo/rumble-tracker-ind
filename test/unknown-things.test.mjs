// Things the game added after this version of the tracker was made, with odd tables: a schedule or rotation it can't
// read is left out and said once in the problem list, a rank, a rarity, a change, an offer or a currency it does not
// know is called by one honest word, and none of it breaks a page or the state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { occurrences, scheduleProblem, rotationProblem, rotationAt, rotationName,
  usableEvents } from '../web/scripts/lib/schedule.js';
import { currencyInfo, talentSlotsAt } from '../web/scripts/lib/game-rules.js';
import { offerTitle, offerKnown } from '../web/scripts/lib/shop.js';
import { changeText } from '../web/scripts/lib/change-text.js';
import { rankView } from '../web/scripts/lib/pvp-season.js';
import { createTables } from '../server/tables.mjs';
import { loadTables } from '../server/lifecycle.mjs';
import { createErrorLog } from '../server/report.mjs';

const DAY = 86400000;
const once = { id: 'a', name: 'Fine', currency: 'A',
  schedule: { kind: 'once', start: '2026-12-01T00:00:00Z', end: '2026-12-02T00:00:00Z' } };
const noSchedule = { id: 'b', name: 'No schedule', currency: 'A' };
const odd = { id: 'c', name: 'Odd kind', currency: 'A', schedule: { kind: 'lunar', days: 2 } };
const rotation = { id: 'r1', label: 'Good', start: '2026-01-01T00:00:00Z', periodDays: 7, list: ['x', 'y'] };
const emptyRotation = { id: 'r2', label: 'Empty', start: '2026-01-01T00:00:00Z', periodDays: 7, list: [] };
const table = { currencies: { A: 'cur-a' }, events: [once, noSchedule, odd], rotations: [rotation, emptyRotation] };

test('an event with no schedule or a kind of schedule this version does not know never runs, and never breaks anything', () => {
  assert.deepEqual(occurrences(noSchedule, 0, 4e12), []);
  assert.deepEqual(occurrences(odd, 0, 4e12), []);
  assert.equal(occurrences(once, 0, 4e12).length, 1);
  assert.equal(scheduleProblem(noSchedule.schedule), 'it has no schedule');
  assert.equal(scheduleProblem(odd.schedule), 'its kind of schedule, "lunar", is not known to this version');
  // what asks which event uses a ticket slot (the state is built with it) goes on
  const info = currencyInfo('cur-a', { events: table, rules: {}, now: Date.parse('2026-12-01T12:00:00Z') });
  assert.equal(info.name, 'Fine tickets');
});

test('a rotation with nothing in it, or no period, is a problem, and one that is kept never gives nothing', () => {
  assert.equal(rotationProblem(emptyRotation), 'its list is empty');
  assert.equal(rotationProblem({ ...rotation, periodDays: 0 }), 'its period is not a number of days');
  assert.equal(rotationProblem({ ...rotation, start: 'soon' }), 'its start is not a date');
  assert.equal(rotationProblem(rotation), null);
  assert.equal(rotationAt(emptyRotation, Date.parse('2026-03-01T00:00:00Z')).item, null, 'no throw, no made-up entry');
  assert.equal(rotationName(null), 'Unknown');
});

test('the usable part of the events: what can not run is left out, and named', () => {
  const { table: kept, skipped } = usableEvents(table);
  assert.deepEqual(kept.events.map((e) => e.id), ['a']);
  assert.deepEqual(kept.rotations.map((r) => r.id), ['r1']);
  assert.equal(kept.currencies, table.currencies, 'the rest of the table is as it was');
  assert.deepEqual(skipped.map((s) => s.name), ['No schedule', 'Odd kind', 'Empty']);
  assert.deepEqual(usableEvents(null), { table: null, skipped: [] });
});

test('the tables leave out what can not run, and the problem list says so in one line', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rumble-odd-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const GAMEDATA = path.join(dir, 'read'), STATIC = path.join(dir, 'shipped');
  await mkdir(STATIC, { recursive: true });
  for (const [name, value] of Object.entries({ 'rules.json': {}, 'minis.json': { minis: [] }, 'events.json': table,
    'gamedata.json': { gameBuild: '1' } })) await writeFile(path.join(STATIC, name), JSON.stringify(value));
  const tables = createTables({ GAMEDATA, STATIC });
  const errors = createErrorLog();
  await loadTables({ tables, gameData: null, errors });
  assert.deepEqual(tables.events.events.map((e) => e.id), ['a']);
  assert.equal(errors.list().length, 1, 'one line, not one for each');
  assert.match(errors.list()[0].message, /No schedule \(it has no schedule\).*Odd kind.*Empty \(its list is empty\)/);
  await loadTables({ tables, gameData: null, errors });
  assert.equal(errors.list().length, 1, 'a second load says the same line again, not a new one');
});

test('an offer the store table does not have is an unknown offer', () => {
  const store = { offers: { 1: { name: 'Special_X', title: 'A pack' } } };
  assert.equal(offerTitle({ offer: 9 }, store, () => ''), 'Unknown offer');
  assert.equal(offerKnown({ offer: 9 }, store), false);
  assert.equal(offerKnown({ offer: 1 }, store), true);
});

test('changes and currencies the tracker has no word for have one plain name', () => {
  const words = { who: 'Footmen', rarityName: (n) => `R${n}` };
  assert.equal(changeText({ type: 'unit_skin' }, words), 'Unknown change');
  assert.equal(changeText({ type: 'currency', id: 'abcdef0123', delta: 500, to: 1500 }, words), 'New currency +500 (now 1,500)');
});

test('a rank above the top of the data says so, and one inside it is as before', () => {
  const pvp = { ranks: [{ name: 'Low', from: 0, to: 1000 }, { name: 'Top', from: 1000, to: 2000 }] };
  assert.deepEqual(rankView(pvp, 500), { name: 'Low', beyond: false });
  assert.deepEqual(rankView(pvp, 1999), { name: 'Top', beyond: false });
  assert.deepEqual(rankView(pvp, 2000), { name: 'Rank 3 (maybe newer than the data)', beyond: true });
});

test('a rarity above the highest the tracker knows keeps its colour and the most talent slots', () => {
  const rules = { talentSlotsByRarity: [1, 2, 3, 4, 5] };
  const mini = { talents: [1, 2, 3, 4, 5, 6] };
  assert.equal(talentSlotsAt(4, mini, rules), 5);
  assert.equal(talentSlotsAt(6, mini, rules), 5, 'a rarity of the future has the slots of the highest known');
  assert.equal(talentSlotsAt(9, { talents: [1, 2] }, rules), 2, 'never more than the mini has');
});

test('a rarity above the highest colour is drawn in the highest colour, not in none', async () => {
  const { rarityColor } = await import('../web/scripts/units.js');
  assert.equal(rarityColor(2), 'var(--rarity-2, var(--rarity-4))');
  assert.equal(rarityColor(5), 'var(--rarity-5, var(--rarity-4))', 'with no --rarity-5 the browser takes the second colour');
});
